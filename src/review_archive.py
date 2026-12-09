#!/usr/bin/env python3
"""Local review-chain ZIP backup/restore. No remote, source, HEAD or real-index writes.

Native backup includes current paper sources/assets, embedded state, immutable local
review objects and selected extra files, without Git. Legacy schema-1 archives also
preserve tracked working/index/deleted state and Git history. No credentials/config.
Restore requires an absent destination; archives are private local data, not uploads.
"""
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import uuid
import zipfile

from source_review import Review, Conflict, digest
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


def refs(r):
    return r.git("for-each-ref", "--format=%(refname) %(objectname)").decode().splitlines()


def make_index_commit(r, entries):
    tree = {}
    for mode, oid, name in entries:
        node = tree
        parts = name.split("/")
        for part in parts[:-1]:
            node = node.setdefault(part, {})
        node[parts[-1]] = (mode, oid)
    def build(node):
        rows = []
        for name, item in sorted(node.items()):
            mode, typ, oid = ("040000", "tree", build(item)) if isinstance(item, dict) else (item[0], "blob", item[1])
            rows.append(f"{mode} {typ} {oid}\t{name}".encode("utf-8") + b"\0")
        return r.git("mktree", "-z", data=b"".join(rows)).decode().strip()
    oid = r.git("commit-tree", build(tree), "-m", "Local review backup staging snapshot").decode().strip()
    r.git("update-ref", "refs/codex-backup/" + uuid.uuid4().hex[:16], oid, "0" * len(oid))
    return oid


def backup(repo, state, output, git="git", extras=()):
    r = Review(repo, state, git)
    r.assert_ready()
    # Read each generation, not just the current payload: any missing object blocks backup.
    for e in r.state["edits"].values():
        for v in e["versions"]:
            r.contents(v, "span.json")
    if r.storage == 'files':
        return backup_files(r, output, extras)
    index_rows = r.git("ls-files", "--stage", "-z")
    index_entries = []
    for row in index_rows.split(b"\0"):
        if not row:
            continue
        meta, raw_name = row.split(b"\t", 1)
        mode, oid, stage = meta.decode().split()
        name = safe_name(raw_name.decode("utf-8"))
        if stage != "0" or mode not in ("100644", "100755"):
            raise Conflict("Resolve unmerged, symlink or submodule index entries before backup")
        index_entries.append((mode, oid, name))
    head_names = {safe_name(n.decode("utf-8")) for n in r.git("ls-tree", "-rz", "--name-only", "HEAD").split(b"\0") if n}
    names = {n for _, _, n in index_entries} | head_names | {r.state_rel} | set(extras)
    for rnd in r.state["rounds"]:
        names.update(rnd["files"])
    files, absent = {}, []
    for name in sorted(names):
        p = plain_file(r.repo, name, missing=True)
        if p is None:
            absent.append(name)
        else:
            files[name] = p.read_bytes()
    if files.get(r.state_rel) != r.raw:
        raise Conflict("Review owner changed during backup")
    status = r.status()
    if any(e.get("source_match") is False for e in status["edits"].values()):
        raise Conflict("Reconcile overlapping manual changes before backing up review state")
    out = Path(output).resolve()
    if out.exists() or out.is_relative_to(r.repo):
        raise Conflict("Use an absent archive path outside the project")
    out.parent.mkdir(parents=True, exist_ok=True)
    stage_commit = make_index_commit(r, index_entries)
    all_refs = refs(r)
    head = r.git("rev-parse", "HEAD").decode().strip()
    proc = subprocess.run([git, "-C", str(r.repo), "symbolic-ref", "-q", "HEAD"], capture_output=True, env=r.env)
    head_ref = proc.stdout.decode().strip() if proc.returncode == 0 else None
    # Detached HEAD needs an explicit reachable ref too.
    if not head_ref:
        r.git("update-ref", "refs/codex-backup/" + uuid.uuid4().hex[:16], head, "0" * len(head))
        all_refs = refs(r)
    gitdir = Path(r.git("rev-parse", "--absolute-git-dir").decode().strip())
    bundle = gitdir / "codex-review" / ("backup-" + uuid.uuid4().hex + ".bundle")
    bundle.parent.mkdir(parents=True, exist_ok=True)
    r.git("bundle", "create", str(bundle), "--all")
    r.git("bundle", "verify", str(bundle))
    if (refs(r) != all_refs or r.git("ls-files", "--stage", "-z") != index_rows or
            r.git("rev-parse", "HEAD").decode().strip() != head):
        raise Conflict("Git state changed during backup; retry after edits stop")
    for name in names:
        p = plain_file(r.repo, name, missing=True)
        if (p.read_bytes() if p else None) != files.get(name):
            raise Conflict("Source changed during backup; retry after edits stop")
    omitted = [n.decode("utf-8") for n in r.git("ls-files", "--others", "--exclude-standard", "-z").split(b"\0") if n and n.decode("utf-8") not in files]
    manifest = {"schema": 1, "type": "codex-review-backup", "state": r.state_rel,
                "object_format": r.git("rev-parse", "--show-object-format").decode().strip(),
                "session": r.state["session"], "head": head, "head_ref": head_ref,
                "index_commit": stage_commit, "refs": all_refs, "absent": absent,
                "files": {n: digest(b) for n, b in files.items()}, "bundle_sha256": digest(bundle.read_bytes()),
                "omitted_untracked": omitted,
                "exclusions": "Ignored/unselected untracked files, Git config, remotes, hooks and credentials. Index contents preserved, index flags/extensions are not portable."}
    with zipfile.ZipFile(out, "x", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"))
        z.write(bundle, "history.bundle")
        for name, data in files.items():
            z.writestr("working/" + name, data)
    return {"archive": str(out), "sha256": digest(out.read_bytes()), "files": len(files),
            "omitted_untracked": omitted, "source_modified": False, "uploaded": False}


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
    if r.sidecar and plain_file(r.repo, journal, missing=True):
        names.add(journal)
    files = {name: plain_file(r.repo, name).read_bytes() for name in sorted(names)}
    conflicts = [id_ for id_, edit in r.status()['edits'].items() if edit.get('source_match') is False]
    if files[r.state_rel] != r.raw or (conflicts and not r.sidecar):
        raise Conflict('Reconcile source/review changes before backup')
    out = Path(output).resolve()
    if out.exists() or out.is_relative_to(r.repo):
        raise Conflict('Use an absent archive path outside the project')
    out.parent.mkdir(parents=True, exist_ok=True)
    manifest = {'schema': 2, 'type': 'codex-review-backup', 'state': r.state_rel,
                'session': r.state['session'], 'files': {n: digest(b) for n, b in files.items()},
                'exclusions': 'Git history/config, build outputs, request attachments, caches and unselected non-paper files.'}
    if r.sidecar:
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


def list_sources(repo):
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
            if re.search(r'(?m)^% CODEX-REVIEW-DATA ', text):
                raise Conflict('Clean export requires legacy embedded review state to be migrated first: ' + name)
            try:
                index(text)
                text = standalone(text, excerpt_source, locate_excerpt)
            except ValueError as error:
                raise Conflict('Clean export blocked by invalid block markers in ' + name + ': ' + str(error)) from error
            text = MARKER.sub('', source_text(text, sidecar=True))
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
        if m.get("schema") not in (1, 2) or m.get("type") != "codex-review-backup":
            raise Conflict("Unsupported backup format")
        if m['schema'] == 2:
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
                    (conflicts if not review.sidecar else conflicts != m.get('source_conflicts'))):
                raise Conflict('Restored review identities/source do not reconcile')
            for edit in review.state['edits'].values():
                for version in edit['versions']:
                    review.contents(version, 'span.json')
            return {'restored': str(dest), 'state': m['state'], 'edits': len(status['edits']),
                    'remotes_restored': False, 'git_required': False, 'source_conflicts': conflicts,
                    'note': 'No author decisions changed.'}
        if m.get("object_format") not in ("sha1", "sha256"):
            raise Conflict("Unsupported Git object format")
        if set(members) != {"manifest.json", "history.bundle"} | {"working/" + safe_name(n) for n in m["files"]}:
            raise Conflict("Unexpected archive members")
        for n in m["absent"]:
            safe_name(n)
        if set(m["absent"]) & set(m["files"]):
            raise Conflict("A path cannot be both present and absent")
        safe_name(m["state"])
        data = {n: z.read("working/" + n) for n in m["files"]}
        if any(digest(b) != m["files"][n] for n, b in data.items()):
            raise Conflict("Working source/state checksum mismatch")
        bundle = z.read("history.bundle")
        if digest(bundle) != m["bundle_sha256"]:
            raise Conflict("Git bundle checksum mismatch")
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
    def g(*args):
        p = subprocess.run([git, "-c", "core.longpaths=true", "-C", str(dest), *args], capture_output=True, env=env)
        if p.returncode:
            raise Conflict(p.stderr.decode("utf-8", "replace"))
        return p.stdout
    dest.mkdir(parents=True, exist_ok=False)
    g("init", "--object-format=" + m["object_format"], "-b", "restore-" + uuid.uuid4().hex[:12])
    bundle_path = dest / ".git" / "review-backup.bundle"
    bundle_path.write_bytes(bundle)
    g("bundle", "verify", str(bundle_path))
    g("fetch", "--no-write-fetch-head", str(bundle_path), "refs/*:refs/*")
    if g("for-each-ref", "--format=%(refname) %(objectname)").decode().splitlines() != m["refs"]:
        raise Conflict("Restored references differ from manifest")
    if m["head_ref"]:
        if not re.fullmatch(r"refs/heads/[^\s]+", m["head_ref"]):
            raise Conflict("Invalid restored branch")
        g("symbolic-ref", "HEAD", m["head_ref"])
    else:
        g("update-ref", "--no-deref", "HEAD", m["head"])
    if g("rev-parse", "HEAD").decode().strip() != m["head"]:
        raise Conflict("Restored HEAD differs from manifest")
    g("read-tree", m["index_commit"])
    for name, raw in data.items():
        p = dest / name
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open("xb") as f:
            f.write(raw)
    review = Review(dest, m["state"], git)
    review.assert_ready()
    status = review.status()
    if review.state["session"] != m["session"] or any(e.get("source_match") is False for e in status["edits"].values()):
        raise Conflict("Restored review identities/source do not reconcile")
    return {"restored": str(dest), "state": m["state"], "edits": len(status["edits"]),
            "omitted_untracked": m["omitted_untracked"], "remotes_restored": False,
            "note": "Staged contents restored; index flags/extensions and omitted files require separate verification. No author decisions changed."}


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
    a = p.parse_args()
    selected = json.load(sys.stdin) if a.action == 'export' and a.selection_stdin else None
    if selected is not None and (not isinstance(selected, list) or any(not isinstance(name, str) for name in selected)):
        raise Conflict('Export selection must be a list of project-relative files')
    if a.action == 'snapshot':
        review = Review(a.repo, a.state, a.git)
        review.assert_ready()
        if review.storage != 'files':
            raise Conflict('旧版 Git 审核对象请先按现有流程迁移；私有快照不会修改 Git。')
        for edit in review.state['edits'].values():
            for version in edit['versions']:
                review.contents(version, 'span.json')
        result = backup_files(review, a.output, ())
    else:
        result = (backup(a.repo, a.state, a.output, a.git, a.extra) if a.action == 'backup' else
              restore(a.archive, a.destination, a.git) if a.action == 'restore' else
              list_sources(a.repo) if a.action == 'list-export' else
              export_submission(a.repo, a.destination, a.document, a.latexmk, selected) if a.document else
              export_sources(a.repo, a.destination, a.extra, selected))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (Conflict, KeyError, ValueError, OSError, zipfile.BadZipFile) as e:
        print(json.dumps({"error": str(e)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(2)
