#!/usr/bin/env python3
"""Local review-chain ZIP backup/restore. No remote, source, HEAD or real-index writes.

Native backup includes current paper sources/assets, external state, immutable local
review objects and selected extra files, without Git history or credentials.
Restore requires an absent destination; archives are private local data, not uploads.
"""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import zipfile

from source_review import Review, Conflict, digest, EMBEDDED_REVIEW
from review_checkpoint import referenced_objects

PAPER_EXTENSIONS = {'.tex', '.bib', '.cls', '.clo', '.sty', '.bst', '.bbx', '.cbx', '.cfg', '.def', '.fd',
                    '.map', '.enc', '.tfm', '.otf', '.ttf', '.pdf', '.png', '.jpg', '.jpeg', '.eps', '.svg', '.ps',
                    '.drawio', '.csv', '.dat'}
EXCLUDED = {'.git', '.codex-review', '.latex-build', 'clean_dir', 'node_modules', '.vscode', '.semantic-researcher-overleaf'}
PLUGIN_FILES = {'texscholar-excerpt.sty', 'codex-rules.md', 'codex-review-state.md', 'agents.md'}


def safe_name(name):
    p = PurePosixPath(name)
    if (not name or p.is_absolute() or p.as_posix() != name or
            any(x in ("", ".", "..") or x.endswith((" ", ".")) or ":" in x or
                re.match(r"(?i)^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)", x)
                for x in p.parts) or
            any(x.lower() == ".git" for x in p.parts) or
            any(c in name for c in "\\\x00\r\n")):
        raise Conflict("Unsafe archive/source path: " + name)
    return name


def plain_file(root, name, missing=False):
    safe_name(name)
    p = root / name
    cur = p
    while cur != root:
        if cur.is_symlink() or (hasattr(cur, "is_junction") and cur.is_junction()):
            raise Conflict("Links/junctions are not supported: " + name)
        cur = cur.parent
    if not p.exists() and missing:
        return None
    if not p.is_file() or not p.resolve().is_relative_to(root):
        raise Conflict("Expected confined regular file: " + name)
    return p


def backup(repo, state, output, git="git", extras=()):
    r = Review(repo, state, git)
    r.assert_ready()
    # Read each generation, not just the current payload: any missing object blocks backup.
    for e in r.state["edits"].values():
        for v in e["versions"]:
            r.contents(v, "span.json")
    return backup_files(r, output, extras)


def backup_files(r, output, extras):
    """Private review snapshots and paper assets; independent of Git installation."""
    names = {r.state_rel, *extras}
    for folder, directories, leaves in os.walk(r.repo, followlinks=False):
        directories[:] = [name for name in directories if name.casefold() not in EXCLUDED]
        for name in leaves:
            p = Path(folder) / name
            if p.suffix.lower() in PAPER_EXTENSIONS:
                names.add(p.relative_to(r.repo).as_posix())
    questions = list(r.state.get('response_exceptions', []))
    for section in ('edits', 'blocks'):
        for entry in r.state.get(section, {}).values():
            questions.extend(entry.get('questions', []))
    for source in {q['file'] for q in questions}:
        path = Path(source)
        if path.suffix.lower() not in ('.tex', '.txt', '.md'):
            raise Conflict('Unsupported reviewer-question source: ' + source)
        # Archive the on-disk spelling so aliases of a collected TeX file don't create duplicate members.
        file = plain_file(r.repo, path.as_posix()).resolve()
        names.add(file.relative_to(r.repo).as_posix())
    for oid in referenced_objects(r):
        names.add('.codex-review/objects/' + oid + '.json')
    journal = '.codex-review/automatic-backup.json'
    if plain_file(r.repo, journal, missing=True):
        names.add(journal)
    files = {name: plain_file(r.repo, name).read_bytes() for name in sorted(names)}
    conflicts = [id_ for id_, edit in r.status()['edits'].items() if edit.get('source_match') is False]
    if files[r.state_rel] != r.raw:
        raise Conflict('Reconcile source/review changes before backup')
    out = Path(output).resolve()
    if out.exists() or out.is_relative_to(r.repo):
        raise Conflict('Use an absent archive path outside the project')
    out.parent.mkdir(parents=True, exist_ok=True)
    manifest = {'schema': 2, 'type': 'codex-review-backup', 'state': r.state_rel,
                'session': r.state['session'], 'files': {n: digest(b) for n, b in files.items()},
                'exclusions': 'Git history/config, build outputs, request attachments, caches and unselected non-paper files.'}
    manifest['source_conflicts'] = conflicts
    for name, raw in files.items():
        if plain_file(r.repo, name).read_bytes() != raw:
            raise Conflict('Source changed during backup; retry after edits stop')
    with zipfile.ZipFile(out, 'x', zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2).encode('utf-8'))
        for name, raw in files.items():
            z.writestr('working/' + name, raw)
    return {'archive': str(out), 'sha256': digest(out.read_bytes()), 'files': len(files),
            'source_modified': False, 'uploaded': False, 'git_required': False}


def mark_bibliographies(root, entries, groups):
    """Resolve literal bibliography dependencies against the compilation directory."""
    from document_roles import plain_tex
    available = {Path(item['file']): item for item in entries}
    for name, document in groups.items():
        if not isinstance(document, str) or any(Path(p).suffix.lower() != '.tex' or Path(p) not in available
                                                for p in (name, document)):
            raise Conflict('所选文档不在可导出清单中，请重新选择。')
        text = plain_tex(plain_file(root, name).read_text(encoding='utf-8-sig'))
        for command, argument in re.findall(
                r'\\(bibliography|bibliographystyle|addbibresource)\s*(?:\[[^]]*\]\s*)?\{([^{}\\%]+)\}', text):
            suffix = '.bst' if command == 'bibliographystyle' else '.bib'
            for value in argument.split(',') if command == 'bibliography' else [argument]:
                value = value.strip().strip('"')
                if not value:
                    continue
                if not value.lower().endswith(suffix):
                    value += suffix
                dependency = Path(os.path.normpath(Path(document).parent / value))
                if dependency in available:
                    available[dependency]['bibliography'] = True


def list_sources(repo, groups=None):
    root = Path(repo).resolve(strict=True)
    result = []
    for folder, directories, leaves in os.walk(root, followlinks=False):
        directories[:] = [name for name in directories if name.casefold() not in EXCLUDED and not (Path(folder) / name).is_symlink() and not (Path(folder) / name).is_junction()]
        for name in leaves:
            file = Path(folder) / name
            rel = file.relative_to(root).as_posix()
            if name.casefold() in PLUGIN_FILES:
                continue
            safe_name(rel)
            if file.is_symlink() or file.is_junction() or not file.is_file():
                continue
            result.append({'file':rel, 'suggested':file.suffix.lower() in PAPER_EXTENSIONS})
    if groups is not None:
        if not isinstance(groups, dict):
            raise Conflict('请选择有效的投稿文档分组。')
        mark_bibliographies(root, result, groups)
    return sorted(result, key=lambda item:item['file'].casefold())


def export_sources(repo, destination, extras=(), selected=None, captured=None):
    """Create a clean source copy; never change the working paper or review state."""
    from review_blocks import index, MARKER
    from review_checkpoint import source_text
    from review_excerpts import standalone
    root, dest = Path(repo).resolve(strict=True), Path(destination).resolve()
    if dest.exists() or dest.is_relative_to(root):
        raise Conflict('Clean export requires an absent destination outside the project')
    names = set(extras if selected is None else selected)
    if any(any(part.casefold() in EXCLUDED for part in PurePosixPath(safe_name(name)).parts) for name in names):
        raise Conflict('Clean export cannot include review state, Git data or build caches')
    if selected is None:
        for folder, directories, leaves in os.walk(root, followlinks=False):
            directories[:] = [name for name in directories if name.casefold() not in EXCLUDED]
            for name in leaves:
                file = Path(folder) / name
                if file.suffix.lower() in PAPER_EXTENSIONS:
                    names.add(file.relative_to(root).as_posix())
    names = {name for name in names if PurePosixPath(name).name.casefold() not in PLUGIN_FILES}
    if not any(Path(name).suffix.lower() == '.tex' for name in names):
        raise Conflict('Clean export requires at least one TeX source')
    originals = {name: plain_file(root, name).read_bytes() for name in sorted(names)}
    def excerpt_source(name):
        if any(part.casefold() in EXCLUDED for part in PurePosixPath(safe_name(name)).parts):
            raise Conflict('Clean export cannot read excerpts from review state, Git data or build caches')
        if name not in originals:
            originals[name] = plain_file(root, name).read_bytes()
        return originals[name].decode('utf-8-sig')
    files = {}
    anchor_review = None
    def locate_excerpt(name, text, identity):
        nonlocal anchor_review
        if anchor_review is None and (root / '.codex-review/state.json').is_file():
            anchor_review = Review(root, '.codex-review/state.json')
        return anchor_review.locate_excerpt_block(name, text, identity) if anchor_review else None
    for name in sorted(names):
        raw = originals[name]
        if Path(name).suffix.lower() == '.tex':
            text = raw.decode('utf-8-sig')
            if EMBEDDED_REVIEW.search(text):
                raise Conflict('Clean export does not support embedded review data: ' + name)
            try:
                index(text)
                text = standalone(text, excerpt_source, locate_excerpt)
            except ValueError as error:
                raise Conflict('Clean export blocked by invalid block markers in ' + name + ': ' + str(error)) from error
            text = MARKER.sub('', source_text(text))
            raw = (b'\xef\xbb\xbf' if raw.startswith(b'\xef\xbb\xbf') else b'') + text.encode('utf-8')
        files[name] = raw
    if anchor_review and anchor_review.state_path.read_bytes() != anchor_review.raw:
        raise Conflict('Excerpt positions changed during export; retry with current sources')
    for name, raw in originals.items():
        if plain_file(root, name).read_bytes() != raw:
            raise Conflict('Source changed during clean export: ' + name)
    dest.mkdir(parents=True, exist_ok=False)
    try:
        for name, raw in files.items():
            path = dest / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as stream:
                stream.write(raw)
    except OSError as error:
        raise Conflict('Partial export retained at ' + str(dest) + ': ' + str(error)) from error
    try:
        changed = [name for name, raw in originals.items()
                   if (current := plain_file(root, name, missing=True)) is None or current.read_bytes() != raw]
    except (Conflict, OSError) as error:
        raise Conflict('Copy created at ' + str(dest) + '; source recheck failed: ' + str(error)) from error
    if captured is not None:
        captured.update(originals)
        if anchor_review:
            captured[anchor_review.state_rel] = anchor_review.raw
    return {'exported': str(dest), 'files': sorted(files), 'source_modified': False, 'uploaded': False,
            'source_changed_during_export': changed,
            'note': 'Paper assets and explicitly selected extras only; review objects and state are excluded.'}


def export_submission(repo, archive, documents, latexmk, selected=None):
    """Compile the clean snapshot and package only sources/assets and final PDFs."""
    root, archive = Path(repo).resolve(strict=True), Path(archive).resolve()
    if archive.suffix.lower() != '.zip' or archive.exists() or archive.is_relative_to(root):
        raise Conflict('请选择项目外尚不存在的 ZIP 文件。')
    if not documents or len(set(documents)) != len(documents):
        raise Conflict('请选择明确且不重复的编译入口。')
    for name in documents:
        safe_name(name)
        if Path(name).suffix.lower() != '.tex' or selected is not None and name not in selected:
            raise Conflict('编译入口不在导出源码中：' + name)
    captured = {}
    dest = archive.with_suffix('')
    result = export_sources(root, dest, selected=selected, captured=captured)
    if result['source_changed_during_export']:
        raise Conflict('导出期间源码变化；已保留副本，未生成 ZIP。')
    files = set(result['files'])
    pdfs = []
    for i, name in enumerate(documents):
        source = dest / name
        out = dest / '.latex-build' / str(i)
        out.mkdir(parents=True)
        argv = [latexmk, '-pdf', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error',
                '-outdir=' + str(out), str(source)]
        proc = subprocess.run(argv, cwd=source.parent, capture_output=True)
        (out / 'compile.stdout.log').write_bytes(proc.stdout)
        (out / 'compile.stderr.log').write_bytes(proc.stderr)
        pdf = out / source.with_suffix('.pdf').name
        if proc.returncode or not pdf.is_file():
            raise Conflict('投稿 PDF 编译失败，未生成 ZIP；源码及编译日志保留在 ' + str(dest))
        # Earlier passes normally report missing citations before BibTeX runs.
        log = out / source.with_suffix('.log').name
        final_log = log.read_bytes() if log.is_file() else b''
        if (re.search(rb'(?m)^(?:LaTeX|Package \S+) Warning: There were undefined (?:references|citations)', final_log)
                or re.search(rb'Latex failed to resolve \d+ (?:reference|citation)\(s\)', proc.stdout + proc.stderr)
                or (b'Bib file(s) not found in search path:' in proc.stdout and not pdf.with_suffix('.bbl').is_file())):
            raise Conflict(name + ' 有未解析的引用或缺少文献库，未生成 ZIP。请核对所选 .bib 文件和引用键。编译日志：' + str(out))
        pdf_name = Path(name).with_suffix('.pdf').as_posix()
        (dest / pdf_name).write_bytes(pdf.read_bytes())
        files.add(pdf_name)
        pdfs.append(pdf_name)
    if any((path := plain_file(root, name, missing=True)) is None or path.read_bytes() != raw
           for name, raw in captured.items()):
        raise Conflict('编译期间源码或摘录位置变化；已保留副本，未生成 ZIP，请重新导出。')
    with zipfile.ZipFile(archive, 'x', zipfile.ZIP_DEFLATED) as z:
        for name in sorted(files):
            z.write(plain_file(dest, name), name)
    return {**result, 'exported':str(archive), 'sources':str(dest), 'files':sorted(files), 'pdfs':pdfs}


def restore(archive, destination, git="git"):
    dest = Path(destination).resolve()
    if dest.exists():
        raise Conflict("Restore destination must not exist; never restore over a live paper")
    # Validate every member and hash before creating any destination.
    with zipfile.ZipFile(archive) as z:
        members = z.namelist()
        if len(members) != len(set(n.casefold() for n in members)):
            raise Conflict("Duplicate archive names")
        m = json.loads(z.read("manifest.json"))
        if m.get("schema") != 2 or m.get("state") != ".codex-review/state.json" or m.get("type") != "codex-review-backup":
            raise Conflict("Unsupported backup format")
        if set(members) != {'manifest.json'} | {'working/' + safe_name(n) for n in m['files']}:
            raise Conflict('Unexpected archive members')
        safe_name(m['state'])
        data = {n: z.read('working/' + n) for n in m['files']}
        if any(digest(raw) != m['files'][n] for n, raw in data.items()):
            raise Conflict('Source/state/object checksum mismatch')
        dest.mkdir(parents=True, exist_ok=False)
        for name, raw in data.items():
            p = dest / name
            p.parent.mkdir(parents=True, exist_ok=True)
            with p.open('xb') as f:
                f.write(raw)
        review = Review(dest, m['state'], git)
        review.assert_ready()
        status = review.status()
        conflicts = [id_ for id_, edit in status['edits'].items() if edit.get('source_match') is False]
        if (review.state['session'] != m['session'] or
                (conflicts != m.get('source_conflicts'))):
            raise Conflict('Restored review identities/source do not reconcile')
        for edit in review.state['edits'].values():
            for version in edit['versions']:
                review.contents(version, 'span.json')
        return {'restored': str(dest), 'state': m['state'], 'edits': len(status['edits']),
                'remotes_restored': False, 'git_required': False, 'source_conflicts': conflicts,
                'note': 'No author decisions changed.'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--git", default="git")
    sub = p.add_subparsers(dest="action", required=True)
    b = sub.add_parser("backup")
    b.add_argument("--repo", required=True)
    b.add_argument("--state", required=True)
    b.add_argument("--output", required=True)
    b.add_argument("--extra", nargs="*", default=[])
    s = sub.add_parser('snapshot')
    s.add_argument('--repo', required=True)
    s.add_argument('--state', required=True)
    s.add_argument('--output', required=True)
    r = sub.add_parser("restore")
    r.add_argument("--archive", required=True)
    r.add_argument("--destination", required=True)
    e = sub.add_parser('export')
    e.add_argument('--repo', required=True)
    e.add_argument('--destination', required=True)
    e.add_argument('--extra', nargs='*', default=[])
    e.add_argument('--selection-stdin', action='store_true')
    e.add_argument('--document', action='append', default=[])
    e.add_argument('--latexmk', default='latexmk')
    l = sub.add_parser('list-export')
    l.add_argument('--repo', required=True)
    l.add_argument('--groups-stdin', action='store_true')
    a = p.parse_args()
    selected = json.load(sys.stdin) if a.action == 'export' and a.selection_stdin else None
    if selected is not None and (not isinstance(selected, list) or any(not isinstance(name, str) for name in selected)):
        raise Conflict('Export selection must be a list of project-relative files')
    if a.action in ('backup', 'snapshot'):
        result = backup(a.repo, a.state, a.output, a.git, a.extra if a.action == 'backup' else ())
    elif a.action == 'restore':
        result = restore(a.archive, a.destination, a.git)
    elif a.action == 'list-export':
        result = list_sources(a.repo, json.load(sys.stdin) if a.groups_stdin else None)
    elif a.document:
        result = export_submission(a.repo, a.destination, a.document, a.latexmk, selected)
    else:
        result = export_sources(a.repo, a.destination, a.extra, selected)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (Conflict, KeyError, ValueError, OSError, zipfile.BadZipFile) as e:
        print(json.dumps({"error": str(e)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(2)
