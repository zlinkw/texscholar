"""Read-only PDF snapshot of pending inline revisions, including uncommitted text."""
from pathlib import Path
import argparse
import json
import difflib
import gzip
import os
import re
import subprocess
import sys
import tempfile
import time
import shutil
import stat
import signal
from difflib import SequenceMatcher
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import nullcontext, contextmanager, ExitStack
from threading import Event, Lock, Thread
from types import MappingProxyType

from source_review import Review, PENDING, Conflict, WriterBusy, body, locate, digest, writer_lock_at, read_snapshot_bytes
from review_excerpts import resolve as resolve_excerpts

ASSETS = {'.tex', '.bib', '.cls', '.sty', '.bst', '.bbx', '.cbx', '.cfg', '.def', '.fd',
          '.map', '.enc', '.tfm', '.otf', '.ttf', '.pdf', '.png', '.jpg', '.jpeg', '.eps', '.svg', '.ps'}
EXCLUDED = {'.git', '.codex-review', '.latex-build', 'clean_dir', 'node_modules'}
# Mark displayed equations as units so latexdiff cannot split a command from its argument.
DIFF_OPTIONS = ('--encoding=utf8', '--no-del', '--math-markup=whole', '--graphics-markup=0', '--config', 'MINWORDSBLOCK=0')
# Standard argument-free text containers, not indivisible mathematical/float units.
PROSE_CONTAINERS = {'abstract', 'quote', 'quotation'}
HEADING_COMMANDS = {'\\' + name + star for name in
                    ('part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph')
                    for star in ('', '*')}

PREVIEW_MACROS = r'''
\usepackage{float}
\makeatletter
\newenvironment{codexreviewold}{%
  \begingroup
  \def\CRrestore{}\def\CRpage{page}%
  \def\@elt##1{\def\CRname{##1}\ifx\CRname\CRpage\else
    \edef\CRrestore{\unexpanded\expandafter{\CRrestore}\noexpand\setcounter{##1}{\number\csname c@##1\endcsname}}\fi}%
  \cl@@ckpt
  \let\label\@gobble
  % amsmath restores \label from this copy inside floats and displays.
  \let\ltx@label\@gobble
  \def\addcontentsline##1##2##3{}%
  \def\hyper@anchorstart##1{}\def\hyper@anchorend{}%
  \renewcommand{\DIFadd}[1]{{\color{red}\ifmmode ##1\else\sout{##1}\fi}}%
  \renewcommand{\DIFaddFL}[1]{\DIFadd{##1}}%
}{\par\CRrestore\endgroup}
\makeatother
\AtBeginDocument{\renewcommand{\DIFadd}[1]{{\color{blue}#1}}\renewcommand{\DIFaddFL}[1]{\DIFadd{#1}}}
'''

PREVIEW_LEGEND = r'''
\par\smallskip\noindent{\footnotesize
\textbf{Legend:} {\color{red}\sout{old}} = removed/replaced;
{\color{blue}new} = added/rewritten; same = unchanged.
Math may use color without a strike.
Original above the rule; revision below. Addition only = no corresponding original text.
\P{} = real paragraph start; type labels describe the source paragraph, not preview line breaks.\par}
\smallskip
'''


def legend_position(text):
    # Standard title commands must run before the visible legend (not inside
    # their title material). Ignore commented-out commands when locating one.
    title = re.search(r'(?m)^[ \t]*\\maketitle[ \t]*(?:%[^\r\n]*)?(?:\r?\n|$)', text)
    return title.end() if title else 0


def with_legend(text, legend=PREVIEW_LEGEND):
    position = legend_position(text)
    return text[:position] + legend + text[position:]


def display_style(value=None):
    """Only the derived review PDF uses these preferences, never paper source."""
    value = json.loads(value) if isinstance(value, str) else ({} if value is None else value)
    if not isinstance(value, dict):
        raise ValueError('审核样式必须为 JSON 对象。')
    defaults = {'removedColor': '#d32f2f', 'addedColor': '#1565c0', 'unchangedColor': '',
                'strikeDeleted': True, 'showLegend': True}
    style = {key: value.get(key, default) for key, default in defaults.items()}
    for key in ('removedColor', 'addedColor', 'unchangedColor'):
        color = style[key]
        if not (key == 'unchangedColor' and color == '') and (not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color)):
            raise ValueError('审核颜色须为 #RRGGBB 格式。')
    if type(style['strikeDeleted']) is not bool or type(style['showLegend']) is not bool:
        raise ValueError('审核删除线和图例设置必须为布尔值。')
    colors = '\n'.join('\\definecolor{codex' + key + '}{rgb}{' + ','.join(format(int(style[key][i:i + 2], 16) / 255, '.6f') for i in (1, 3, 5)) + '}'
                       for key in ('removedColor', 'addedColor', 'unchangedColor') if style[key]) + '\n'
    macros = PREVIEW_MACROS.replace(r'\color{red}', r'\color{codexremovedColor}').replace(r'\color{blue}', r'\color{codexaddedColor}')
    legend = PREVIEW_LEGEND.replace(r'\color{red}', r'\color{codexremovedColor}').replace(r'\color{blue}', r'\color{codexaddedColor}')
    if not style['strikeDeleted']:
        macros = macros.replace(r'\sout{##1}', '##1')
        legend = legend.replace(r'\sout{old}', 'old')
    if style['unchangedColor']:
        macros += '\n\\AtBeginDocument{\\color{codexunchangedColor}}\n'
    return style, colors + macros, legend if style['showLegend'] else ''


def command(args, cwd, log, cancel=None, background=False, on_started=None):
    env = {k: v for k, v in os.environ.items() if k.upper() not in
           {'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'}}
    env.update(LC_ALL='C', LC_CTYPE='C', LANG='C')
    # stdin belongs to the extension's cancellation channel, never to latexmk.
    with subprocess.Popen(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS if background and os.name == 'nt' else 0,
                          start_new_session=os.name != 'nt') as process:
        try:
            if on_started:
                on_started()
            while True:
                if cancel:
                    cancel()
                try:
                    stdout, stderr = process.communicate(timeout=0.25 if cancel else None)
                    break
                except subprocess.TimeoutExpired:
                    continue
        except BaseException:
            # Only this build's process tree is stopped when its request expires.
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True)
            else:
                os.killpg(process.pid, signal.SIGTERM)
            stdout, stderr = process.communicate()
            log.with_suffix('.stdout.log').write_bytes(stdout)
            log.with_suffix('.stderr.log').write_bytes(stderr)
            raise
    log.with_suffix('.stdout.log').write_bytes(stdout)
    log.with_suffix('.stderr.log').write_bytes(stderr)
    if process.returncode:
        output = (stdout + stderr).decode('utf-8', errors='replace')
        first_error = next((line.strip() for line in output.splitlines()
                            if line.startswith('! ') or ': LaTeX Error:' in line
                            or re.search(r':\d+: (?:Paragraph ended before |File ended while scanning use of )', line)), '')
        detail = f' {first_error}' if first_error else ''
        raise ValueError(f'审核 PDF 工具失败，退出码 {process.returncode}。{detail}\n完整日志：{log.with_suffix(".stdout.log")}；{log.with_suffix(".stderr.log")}')
    return stdout


def environment_ranges(text, containers):
    """Share the same active environment boundaries across edits and slots."""
    stack, pairs = [], []
    for action, name, start, end in environment_tokens(text, 0):
        if action == 'begin':
            stack.append((name, start, end))
        elif stack and stack[-1][0] == name:
            _, opening, inside = stack.pop()
            if name in containers:
                inside = container_body(text, inside)
            pairs.append((name, opening, inside, start, end))
    return sorted(pairs, key=lambda p: p[-1] - p[1])


def paragraph_span(text, start, end, *, containers=PROSE_CONTAINERS, ranges=None):
    """Comparison context only; presentation pairs are independently selected later."""
    begin = text.find(r'\begin{document}')
    stop = text.rfind(r'\end{document}')
    lower = begin + len(r'\begin{document}') if begin >= 0 else 0
    upper = stop if stop >= 0 else len(text)
    if not lower <= start <= end <= upper:
        raise ValueError('该项涉及导言区，原文卡片仍可审核；完整 PDF 的上下对照目前用于正文内容。')
    blanks = list(re.finditer(r'\r?\n[ \t]*\r?\n', text))
    a = max([lower] + [m.end() for m in blanks if lower <= m.end() <= start])
    b = min([upper] + [m.start() for m in blanks if end <= m.start() <= upper])
    # Keep surrounding section headings once when the heading itself is unchanged.
    first = a
    for match in re.finditer(r'(?m)^[ \t]*\\(?:section|subsection|subsubsection|paragraph|subparagraph)\*?[^\n]*\n', text[first:start]):
        a = first + match.end()
    # Blank lines inside an environment do not make a stand-alone TeX fragment.
    pairs = environment_ranges(text, containers) if ranges is None else ranges
    # A nearby blank line may belong to the preceding question's brace group.
    # Keep comparison context inside the text wrapper containing this edit.
    for name, first, _, _, last in pairs:
        if name in containers and first <= start <= end <= last:
            a, b = max(a, first), min(b, last)
    for name, first, _, _, last in pairs:
        if name in {'document', 'letter'}:
            continue
        if first < a < last or first < b < last:
            a, b = min(a, first), max(b, last)
    # Context can begin or end inside an untouched, complete neighboring group.
    # Leave that entire group in the original document and trim only context.
    line_groups = [m for m in re.finditer(r'(?m)^\{', text[lower:upper])
                   if lower + m.start() < a < start or end <= lower + m.start() < b]
    if line_groups:
        from review_blocks import safe_boundaries
        try:
            safe_groups = {lower + position for position in safe_boundaries(text[lower:upper])}
        except ValueError as error:
            raise ValueError('审核 PDF 的相邻分组结构不完整；已保留原 PDF。') from error
        for opening in line_groups:
            first = lower + opening.start()
            if first not in safe_groups or not (first < a < start or end <= first < b):
                continue
            try:
                last = group_end(text, first)
            except Conflict:
                continue
            if first < a < last <= start:
                a = last
            elif end <= first < b < last:
                b = first
    # A standalone colour declaration can wrap several otherwise independent
    # paragraphs. Keep its braces and declaration in the original document.
    openings = list(re.finditer(r'(?m)^\{\\color\{[A-Za-z]+\}[ \t]*\r?\n', text[lower:upper]))
    if openings:
        from review_blocks import safe_boundaries
        try:
            safe = safe_boundaries(text)
        except ValueError:
            safe = set()
        for opening in openings:
            first = lower + opening.start()
            previous = text[lower:first].rstrip().splitlines()
            previous = previous[-1].strip() if previous else r'\begin{document}'
            environment = re.fullmatch(r'\\begin\{([A-Za-z*]+)\}', previous)
            standalone = environment and (environment[1] == 'document' or environment[1] in containers)
            if first not in safe or '%' in previous or not (standalone or re.search(r'[.!?]$', previous)):
                continue
            try:
                last = group_end(text, first)
            except Conflict:
                continue
            inner = first + opening.end() - opening.start()
            if not re.match(r'[ \t]*(?:\r?\n|$)', text[last:]) or text[text.rfind('\n', first, last - 1) + 1:last - 1].strip():
                continue
            content = text[inner:last - 1]
            if '$' in content or any(token in content for token in (r'\(', r'\[', r'\begin', r'\verb')):
                continue
            if inner <= start <= end <= last - 1:
                a, b = max(a, inner), min(b, last - 1)
            elif last <= start and first < a < last:
                a = last
            elif end <= first and first < b < last:
                b = first
    return a, b


def delta_fragment(before, after, preamble, source_dir, out, name, latexdiff, previous=None, cancel=None):
    if cancel:
        cancel()
    old, new = source_dir / (name + '-old.tex'), source_dir / (name + '-new.tex')
    for target, text in [(old, before), (new, after)]:
        target.write_text(preamble + '\\begin{document}\n' + text + '\n\\end{document}\n', encoding='utf-8', newline='')
    reused = False
    if previous:
        previous_source = previous / source_dir.relative_to(out)
        cached = [previous_source / old.name, previous_source / new.name, previous / (name + '.stdout.log')]
        if all(p.is_file() and not p.is_symlink() and not p.is_junction() and p.resolve().is_relative_to(previous.resolve()) for p in cached) and cached[0].read_bytes() == old.read_bytes() and cached[1].read_bytes() == new.read_bytes():
            delta = cached[2].read_bytes().decode('utf-8')
            (out / (name + '.stdout.log')).write_bytes(delta.encode('utf-8'))
            reused = True
    if not reused:
        # Figures already appear in their original/proposed units; only prose needs word markup.
        delta = command([latexdiff, *DIFF_OPTIONS, str(old), str(new)],
                        source_dir, out / name, **({'cancel':cancel} if cancel else {})).decode('utf-8')
    header, marker, rest = delta.partition(r'\begin{document}')
    content, closing, _ = rest.rpartition(r'\end{document}')
    if not marker or not closing:
        raise ValueError('差异工具没有返回完整的 LaTeX 文档，已保留日志。')
    return header, content, reused


def previous_build(parent, document, source_only=False):
    navigation = parent / 'current' / (document.stem + ('-source.json' if source_only else '-review.json'))
    if not navigation.exists():
        return None
    if navigation.is_symlink() or navigation.is_junction():
        raise ValueError('审核 PDF 缓存导航不能是链接。')
    saved = json.loads(navigation.read_text(encoding='utf-8'))
    compiled = Path(saved['compiled_pdf'])
    previous = compiled.parent.parent
    if any(p.is_symlink() or p.is_junction() for p in (previous, compiled.parent, compiled)) or not compiled.resolve().is_relative_to(parent.resolve()) or previous.resolve() == parent.resolve():
        raise ValueError('上次审核 PDF 的编译缓存越出专用目录。')
    if not compiled.is_file():
        return None  # Disposable cache was removed; perform an ordinary cold build.
    return previous


def cache_tree(path, device):
    """Record regular cache entries without following links or changing flags."""
    found = {}
    def inspect(item):
        info = item.lstat()
        readonly = bool(info.st_file_attributes & stat.FILE_ATTRIBUTE_READONLY) if os.name == 'nt' else not bool(info.st_mode & stat.S_IWUSR)
        if item.is_symlink() or item.is_junction() or info.st_dev != device or readonly:
            raise ValueError('审核编译缓存包含链接、只读项或挂载异常：' + str(item))
        if item.name == '.git' or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)):
            raise ValueError('审核编译缓存包含非普通项目：' + str(item))
        found[item] = (info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns)
        if stat.S_ISDIR(info.st_mode):
            for child in item.iterdir():
                inspect(child)
    inspect(path)
    return found


def preview_variants(parent):
    """Only completed clean overlays can be restored with their own SyncTeX paths."""
    for folder in parent.iterdir():
        if not re.fullmatch(r'[0-9a-z]+-[a-z0-9_]{8}', folder.name):
            continue
        manifest = folder / 'comparison.json'
        if (folder.is_symlink() or folder.is_junction() or not folder.is_dir()
                or not (folder / 'variant.json').is_file() or manifest.is_symlink() or not manifest.is_file()):
            continue
        saved = json.loads(manifest.read_bytes())
        if saved.get('variant_digest') and saved.get('output') == str(folder):
            yield folder, saved


def variant_data(folder, saved):
    if not saved or not saved.get('variant_digest'):
        return None
    file = folder / 'variant.json'
    if file.is_symlink() or not file.is_file():
        return None
    raw = file.read_bytes()
    return json.loads(raw) if digest(raw) == saved['variant_digest'] else None


def dependencies_current(saved):
    if not saved or 'dependencies' not in saved:
        return False
    for name, stamp in saved['dependencies'].items():
        try:
            info = Path(name).stat()
        except FileNotFoundError:
            return False
        if not stat.S_ISREG(info.st_mode) or [info.st_mtime_ns, info.st_size] != stamp:
            return False
    return True


def chapter_projection(source, edits, side, headings, previous):
    """Split only between complete lines and never inside a validated edit."""
    edits = sorted(edits, key=lambda e: (e['start'], e['end']))
    cuts = sorted({source.rfind('\n', 0, h['start']) + 1 for h in headings} - {0})
    layout, lines, chunks = ReviewLayout(), [1], {}
    start = index = reused = 0
    for end in [*cuts, len(source)]:
        first = index
        while index < len(edits) and (edits[index]['start'] < end or end == len(source)):
            index += 1
        if index > first and edits[index - 1]['end'] > end:
            index = first
            continue
        text = source[start:end]
        local = [dict(e, start=e['start'] - start, end=e['end'] - start) for e in edits[first:index]]
        key = digest(json.dumps([text, [(e['id'], e['start'], e['end'], e['item'][side]) for e in local]],
                                ensure_ascii=False).encode('utf-8'))
        chunk = previous.get(key)
        if chunk is None:
            part, mapping = project_candidates(text, local, side)
            chunk = [''.join(part.parts), part.ranges, mapping]
        else:
            reused += 1
        chunks[key] = chunk
        rendered, ranges, mapping = chunk
        offset, original = layout.line - 1, lines[-1] - 1
        layout.ranges.extend((a + offset, b + offset, ids, options) for a, b, ids, options in ranges)
        layout.parts.append(rendered)
        layout.line += len(mapping) - 1
        lines[-1:] = [original + n for n in mapping]
        start = end
    return layout, lines, chunks, reused


def prune_build_cache(review, parent, document):
    """Rotate owned generations under the PDF cache lock, never review objects."""
    current = parent / 'current'
    if parent.resolve(strict=True) != parent or not parent.is_relative_to(review.repo) or (current.exists() and (not current.is_dir() or current.resolve(strict=True) != current)):
        raise ValueError('审核编译缓存根目录或发布目录异常。')
    navigation = {}
    protected = set()
    for file in [*current.glob('*-review.json'), *current.glob('*-source.json')]:
        if file.is_symlink() or file.is_junction() or not file.is_file():
            raise ValueError('审核 PDF 导航不是普通文件。')
        raw = file.read_bytes()
        compiled = Path(json.loads(raw)['compiled_pdf'])
        owner = compiled.parent.parent
        if compiled.name != 'review.pdf' or compiled.parent.name != 'pdf' or owner.parent != parent or owner == current or owner.is_symlink() or owner.is_junction():
            raise ValueError('审核 PDF 的缓存引用越出专用目录。')
        navigation[file] = raw
        protected.add(owner)
    # The visible page and either neighbour can each prepare two A/B/C alternatives.
    alternatives = {}
    for folder, saved in preview_variants(parent):
        if folder not in protected:
            alternatives.setdefault(saved['navigation'], []).append(folder)
    for folders in alternatives.values():
        protected.update(sorted(folders, key=lambda p: (p / 'comparison.json').stat().st_mtime_ns, reverse=True)[:6])
    targets = []
    for folder in parent.iterdir():
        if folder == current or folder in protected:
            continue
        if folder.is_symlink() or folder.is_junction():
            raise ValueError('审核编译缓存不能是链接。')
        if not folder.is_dir():
            continue
        metadata = folder / 'comparison.json'
        if metadata.is_symlink() or metadata.is_junction():
            raise ValueError('审核编译缓存不能是链接。')
        if not metadata.exists():
            continue  # Unknown/old unmarked data requires explicit manual cleanup.
        saved = json.loads(metadata.read_text(encoding='utf-8'))
        if not isinstance(saved, dict):
            raise ValueError('审核编译缓存归属记录无效：' + str(metadata))
        if saved.get('kind') not in ('full-paper-sentence-review', 'formal-source'):
            continue
        if not isinstance(saved.get('output'), str) or Path(saved['output']) != folder or not re.fullmatch(r'[0-9a-z]+-[a-z0-9_]{8}', folder.name):
            raise ValueError('审核编译缓存归属不明确：' + str(folder))
        if saved.get('status') == 'building' and saved.get('document') != document.relative_to(review.repo).as_posix():
            continue  # Keep another document's latest failed diagnosis until its retry.
        targets.append(('directory', folder))
    for file in (current.iterdir() if current.exists() else ()):
        if re.fullmatch(re.escape(document.stem) + r'-[a-z0-9_]{8}\.(?:pdf|synctex|json)\.tmp', file.name):
            targets.append(('file', file))
    # Preflight the complete batch, including tracked data and every descendant.
    if (review.repo / '.git').exists() and targets:
        tracked = subprocess.run([review.git_exe, '-C', str(review.repo), 'ls-files', '-z', '--',
                                  *(str(p.relative_to(review.repo)) for _, p in targets)],
                                 env=review.env, capture_output=True)
        if tracked.returncode:
            raise ValueError('无法核对编译缓存的 Git 跟踪状态，未删除：' + tracked.stderr.decode('utf-8', errors='replace').strip())
        if tracked.stdout:
            raise ValueError('审核编译缓存已被 Git 跟踪，未自动删除。')
    snapshots = []
    for kind, target in targets:
        if stat.S_ISDIR(target.lstat().st_mode) != (kind == 'directory'):
            raise ValueError('审核编译缓存清理类型不符：' + str(target))
        snapshots.append((kind, target, cache_tree(target, parent.stat().st_dev)))
    removed = []
    for kind, target, snapshot in snapshots:
        if set([*current.glob('*-review.json'), *current.glob('*-source.json')]) != set(navigation) or any(p.read_bytes() != raw for p, raw in navigation.items()):
            raise ValueError('缓存清理期间 PDF 引用已变化，停止后续删除。')
        direct_parent = parent if kind == 'directory' else current
        if target.parent != direct_parent or target.resolve(strict=True).parent != direct_parent.resolve(strict=True) or cache_tree(target, parent.stat().st_dev) != snapshot:
            raise ValueError('缓存清理目标或内容已变化，停止后续删除。')
        previous_cwd = Path.cwd()
        try:
            os.chdir(direct_parent)
            if Path.cwd().resolve(strict=True) != direct_parent.resolve(strict=True):
                raise ValueError('PARENT_CD_FAILED')
            if kind == 'directory':
                shutil.rmtree('./' + target.name)
            else:
                Path('./' + target.name).unlink()
            if target.exists():
                raise ValueError('旧审核编译缓存未完全删除：' + str(target))
            removed.append(str(target))
        finally:
            os.chdir(previous_cwd)
    return removed


def write_review_file(target, raw, previous=None):
    target.write_bytes(raw)
    if previous and previous.is_file() and not previous.is_symlink() and not previous.is_junction() and previous.read_bytes() == raw:
        stat = previous.stat()
        os.utime(target, ns=(stat.st_atime_ns, stat.st_mtime_ns))


def seed_compiler_cache(previous, out):
    """Copy the last successful auxiliary state, never mutate it or the paper."""
    if not previous:
        return
    for source in (previous / 'pdf').rglob('*'):
        if source.is_symlink() or source.is_junction():
            raise ValueError('审核 PDF 辅助缓存不能包含链接。')
        if source.parent == previous / 'pdf' and source.name in ('review.pdf', 'review.synctex.gz'):
            continue  # A new TeX pass must emit this pair together.
        target = out / 'pdf' / source.relative_to(previous / 'pdf')
        if source.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        if not source.is_file():
            raise ValueError('审核 PDF 辅助缓存不是普通文件。')
        raw = source.read_bytes()
        if source.suffix in {'.fdb_latexmk', '.fls', '.log'}:
            for old, new in [(str(previous), str(out)), (previous.as_posix(), out.as_posix())]:
                raw = raw.replace(old.encode('utf-8'), new.encode('utf-8'))
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw)
        stat = source.stat()
        os.utime(target, ns=(stat.st_atime_ns, stat.st_mtime_ns))


COMMAND = re.compile(r'\\(?:[A-Za-z@]+\*?|.)')
ENVIRONMENT = re.compile(r'\\(begin|end)\{([^{}]+)\}')


def _command(text, position):
    match = COMMAND.match(text, position)
    token = match[0] if match else '\\'
    end = position + len(token)
    if token in (r'\verb', r'\verb*') and end < len(text):
        stop = text.find(text[end], end + 1)
        if stop >= 0:
            end = stop + 1
    return token, end


def group_end(text, start, opening='{', closing='}', comments=True):
    """Read a balanced TeX/BibTeX argument, respecting escapes and comments."""
    if start >= len(text) or text[start] != opening:
        raise Conflict('Expected a literal balanced argument in reference source')
    depth, braces, quote, at = 1, 0, False, start + 1
    while at < len(text):
        char = text[at]
        if char == '\\':
            _, at = _command(text, at)
            continue
        if char == '%' and not quote and comments:
            end = text.find('\n', at)
            at = len(text) if end < 0 else end + 1
            continue
        if opening != '{':
            if char == '{': braces += 1
            elif char == '}': braces -= 1
            elif opening == '(' and char == '"' and braces == 0: quote = not quote
        if not quote and braces == 0:
            if char == opening: depth += 1
            elif char == closing:
                depth -= 1
                if depth == 0: return at + 1
        at += 1
    raise Conflict('Unclosed reference argument; source was not changed')


def skip_space(text, at):
    while at < len(text):
        if text[at].isspace(): at += 1
        elif text[at] == '%':
            end = text.find('\n', at)
            at = len(text) if end < 0 else end + 1
        else: break
    return at


def container_body(text, start):
    """Keep a bracketed title with the opening, outside any comparison."""
    bracket = skip_space(text, start)
    if text.startswith('[', bracket):
        return group_end(text, bracket, '[', ']')
    return start


def comparison_lists(fragments):
    """Keep a custom list's single-use wrapper around all compared versions."""
    wrapper, lists = None, []
    for fragment in fragments:
        start = skip_space(fragment, 0)
        if start == len(fragment):
            lists.append(fragment)
            continue
        opening = ENVIRONMENT.match(fragment, start)
        if not opening or opening[1] != 'begin' or opening[2] in ('enumerate', 'description', 'itemize'):
            return None, fragments
        first = container_body(fragment, opening.end())
        if _command(fragment, skip_space(fragment, first))[0] != r'\item':
            return None, fragments
        end = _environment_end(fragment, start)
        if skip_space(fragment, end) != len(fragment):
            return None, fragments
        closing = r'\end{' + opening[2] + '}'
        if wrapper and wrapper != (fragment[start:first], closing):
            return None, fragments
        wrapper = fragment[start:first], closing
        lists.append(fragment[:start] + r'\begin{itemize}' + fragment[first:end - len(closing)]
                     + r'\end{itemize}' + fragment[end:])
    return wrapper, lists


def heading_end(text, start):
    token, at = _command(text, start)
    if token not in HEADING_COMMANDS:
        raise Conflict('section must contain exactly one complete heading command')
    try:
        at = skip_space(text, at)
        if at < len(text) and text[at] == '[':
            at = skip_space(text, group_end(text, at, '[', ']'))
        return group_end(text, at)
    except Conflict as error:
        raise Conflict('section must contain exactly one complete heading command') from error


def environment_tokens(text, cursor):
    """Skip comments, escaped commands, inline verb and literal environments."""
    while cursor < len(text):
        if text[cursor] == '%':
            newline = text.find('\n', cursor)
            cursor = len(text) if newline < 0 else newline + 1
        elif text[cursor] == '\\':
            boundary = ENVIRONMENT.match(text, cursor)
            if boundary:
                action, name = boundary.groups()
                yield action, name, cursor, boundary.end()
                cursor = boundary.end()
                if action == 'begin' and name in {'verbatim', 'verbatim*', 'lstlisting', 'minted'}:
                    closing = r'\end{' + name + '}'
                    stop = text.find(closing, cursor)
                    if stop < 0:
                        return
                    cursor = stop + len(closing)
                    yield 'end', name, stop, cursor
            else:
                _, cursor = _command(text, cursor)
        else:
            cursor += 1


def _environment_end(text, position):
    stack = []
    for action, name, _, end in environment_tokens(text, position):
        if action == 'begin':
            stack.append(name)
        elif not stack or stack.pop() != name:
            raise ValueError('审核 PDF 的比较片段中有不匹配环境。')
        elif not stack:
            return end
    raise ValueError('审核 PDF 的比较片段中有未闭合环境：' + stack[-1])


def validate_insertion_environment(text, position, containers):
    """A comparison introduces paragraphs, so opaque environments are unsafe."""
    begin = text.find(r'\begin{document}')
    cursor = begin + len(r'\begin{document}') if begin >= 0 else 0
    stack = []
    for action, name, start, end in environment_tokens(text, cursor):
        if start >= position:
            break
        if action == 'begin':
            if name in containers and position < container_body(text, end):
                raise ValueError('空插入位置不能拆开环境标题；已保留原 PDF。')
            stack.append(name)
        elif not stack or stack.pop() != name:
            raise ValueError('空插入位置的 TeX 环境不匹配；已保留原 PDF。')
    if any(name not in containers and name != 'letter' for name in stack):
        raise ValueError('空插入位于无法安全放置比较段落的 TeX 环境；已保留原 PDF。')


def sentences(text, *, split_prose_containers=True, containers=PROSE_CONTAINERS):
    """Presentation units: sentences, complete headings and balanced environments."""
    result, start, depth, math, i = [], 0, 0, None, 0
    while i < len(text):
        char = text[i]
        if char == '%':
            newline = text.find('\n', i)
            i = len(text) if newline < 0 else newline + 1
            continue
        protected_end = None
        if depth == 0 and not math:
            opening = re.match(r'\\begin\{([^{}]+)\}', text[i:])
            if opening:
                protected_end = _environment_end(text, i)
                if split_prose_containers and opening[1] in containers:
                    if start < i:
                        result.append(text[start:i])
                    first = container_body(text, i + opening.end())
                    last = protected_end - len('\\end{' + opening[1] + '}')
                    result.append(text[i:first])
                    result.extend(sentences(text[first:last], containers=containers))
                    end = protected_end
                    while end < len(text) and text[end].isspace():
                        end += 1
                    result.append(text[last:end])
                    start, i = end, end
                    continue
            elif text.startswith(r'\[', i):
                stop = text.find(r'\]', i + 2)
                if stop < 0:
                    raise ValueError('审核 PDF 的比较片段中有未闭合的显示数学。')
                protected_end = stop + 2
            elif text.startswith('$$', i):
                stop = text.find('$$', i + 2)
                if stop < 0:
                    raise ValueError('审核 PDF 的比较片段中有未闭合的显示数学。')
                protected_end = stop + 2
            elif char == '\\' and _command(text, i)[0] in HEADING_COMMANDS:
                protected_end = heading_end(text, i)
            elif char == '\\' and _command(text, i)[0] in (r'\begingroup', r'\endgroup'):
                protected_end = _command(text, i)[1]
        if protected_end is not None:
            if start < i:
                result.append(text[start:i])
            end = protected_end
            while end < len(text) and text[end].isspace():
                end += 1
            result.append(text[i:end])
            start, i = end, end
            continue
        if char == '\\':
            token, i = _command(text, i)
            if token == r'\par' and depth == 0 and not math:
                if start < i - len(token):
                    result.append(text[start:i - len(token)])
                end = i
                while end < len(text) and text[end].isspace():
                    end += 1
                result.append(text[i - len(token):end])
                start, i = end, end
                continue
            if token in (r'\(', r'\['):
                math = token
            elif token in (r'\)', r'\]'):
                math = None
            continue
        if char == '$':
            token = '$$' if text[i:i + 2] == '$$' else '$'
            math = None if math == token else token
            i += len(token)
            continue
        if not math:
            if char == '{':
                depth += 1
            elif char == '}':
                depth -= 1
                if depth < 0:
                    raise ValueError('审核 PDF 的比较范围从未闭合分组内部开始；已保留原 PDF。')
            if depth == 0 and char in '.!?' and (i + 1 == len(text) or text[i + 1].isspace()):
                prefix = text[start:i + 1]
                abbreviation = re.search(r'(?:\b(?:e\.g|i\.e|et\s+al|Fig|Figs|Eq|Eqs|Sec|Secs|Dr|Mr|Ms|Prof|vs|etc)|\b[A-Z])\.$', prefix, re.I)
                if char != '.' or not abbreviation:
                    end = i + 1
                    while end < len(text) and text[end].isspace():
                        end += 1
                    result.append(text[start:end])
                    start, i = end, end
                    continue
        i += 1
    if depth:
        raise ValueError('审核 PDF 的比较范围未包含完整分组；已保留原 PDF。')
    if start < len(text):
        result.append(text[start:])
    return result


def _unit_spans(text, *, split_prose_containers=True, containers=PROSE_CONTAINERS):
    units, offset = [], 0
    for part in sentences(text, split_prose_containers=split_prose_containers, containers=containers):
        kind = 'environment' if re.match(r'\\begin\{|\\\[|\$\$', part.lstrip()) else 'prose'
        if part.lstrip().startswith('\\') and _command(part.lstrip(), 0)[0] in HEADING_COMMANDS:
            kind = 'heading'
        marker = re.match(r'\\(begin|end)\{([^{}]+)\}', part)
        if marker and marker[2] in containers and split_prose_containers:
            kind = 'container'
        if part.strip() in (r'\begingroup', r'\endgroup'):
            kind = 'container'
        units.append({'text': part, 'start': offset, 'end': offset + len(part), 'kind': kind})
        offset += len(part)
    return units


def _pair_units(old, new):
    if old and new and len(old) != len(new) and all(unit['kind'] == 'prose' for unit in old + new):
        # A split/merged sentence stays a valid prose pair, never swallowing a display.
        yield old, new
        return
    alignment = SequenceMatcher(None, [u['kind'] for u in old], [u['kind'] for u in new], autojunk=False)
    for kind, a, b, c, d in alignment.get_opcodes():
        if kind == 'equal':
            yield from (([x], [y]) for x, y in zip(old[a:b], new[c:d]))
        else:
            yield from (([x], []) for x in old[a:b])
            yield from (([], [y]) for y in new[c:d])


def _unit_changes(before, after, *, containers=PROSE_CONTAINERS):
    old, new = _unit_spans(before, containers=containers), _unit_spans(after, containers=containers)
    if [u['text'].strip() for u in old if u['kind'] == 'container'] != [u['text'].strip() for u in new if u['kind'] == 'container']:
        # Wrapper insertion/removal remains a balanced environment comparison.
        old, new = _unit_spans(before, split_prose_containers=False), _unit_spans(after, split_prose_containers=False)
    diff = SequenceMatcher(None, [visible_tex(u['text']).strip() for u in old], [visible_tex(u['text']).strip() for u in new], autojunk=False)
    for kind, a, b, c, d in diff.get_opcodes():
        pairs = [(old[a:b], new[c:d])] if kind == 'equal' else _pair_units(old[a:b], new[c:d])
        for first, second in pairs:
            yield {'kind': kind, 'before': ''.join(u['text'] for u in first), 'after': ''.join(u['text'] for u in second),
                   'old_span': (first[0]['start'], first[-1]['end']) if first else None,
                   'new_span': (second[0]['start'], second[-1]['end']) if second else None}


def sentence_changes(before, after):
    for unit in _unit_changes(before, after):
        yield unit['kind'], unit['before'], unit['after']


def visible_tex(text):
    """Remove comments, including comment-only lines, without inventing blank paragraphs."""
    out, i = [], 0
    while i < len(text):
        if text[i] == '\\':
            _, end = _command(text, i)
            out.append(text[i:end]); i = end
        elif text[i] == '%':
            end = text.find('\n', i)
            line = text.rfind('\n', 0, i) + 1
            if not text[line:i].strip():
                while out and out[-1] in (' ', '\t', '\r'):
                    out.pop()
                i = len(text) if end < 0 else end + 1
            else:
                i = len(text) if end < 0 else end
        else:
            out.append(text[i]); i += 1
    return ''.join(out)


def text_containers(preamble):
    """Recognize literal, argument-free wrappers containing only formatting declarations."""
    containers = set(PROSE_CONTAINERS)
    declarations = {'\\begingroup', '\\endgroup', '\\par', '\\noindent', '\\normalfont',
        '\\rmfamily', '\\sffamily', '\\ttfamily', '\\upshape', '\\itshape', '\\slshape',
        '\\scshape', '\\mdseries', '\\bfseries', '\\tiny', '\\scriptsize', '\\footnotesize',
        '\\small', '\\normalsize', '\\large', '\\Large', '\\LARGE', '\\huge', '\\Huge', '\\selectfont'}
    def formatting(code):
        at = 0
        while (at := skip_space(code, at)) < len(code):
            command, end = _command(code, at)
            if command in declarations:
                at = end
            elif command == '\\color':
                at = skip_space(code, end)
                if at < len(code) and code[at] == '[':
                    at = skip_space(code, group_end(code, at, '[', ']'))
                if at >= len(code) or code[at] != '{':
                    return False
                at = group_end(code, at)
            else:
                return False
        return True
    text, at = visible_tex(preamble), 0
    while at < len(text):
        if text[at] == '{':
            at = group_end(text, at)
            continue
        command, end = _command(text, at)
        command = command.rstrip('*')
        if command not in {'\\newenvironment', '\\renewenvironment'}:
            at = end
            continue
        at = skip_space(text, end + (end < len(text) and text[end] == '*'))
        if at >= len(text) or text[at] != '{':
            continue
        end = group_end(text, at)
        name = text[at + 1:end - 1]
        at, argument_free = skip_space(text, end), True
        while at < len(text) and text[at] == '[':
            end = group_end(text, at, '[', ']')
            argument_free = argument_free and text[at + 1:end - 1].strip() == '0'
            at = skip_space(text, end)
        codes = []
        for _ in range(2):
            if at >= len(text) or text[at] != '{':
                raise ValueError('审核 PDF 遇到未完成的环境定义：' + name)
            end = group_end(text, at)
            codes.append(text[at + 1:end - 1])
            at = skip_space(text, end)
        if argument_free and re.fullmatch(r'[A-Za-z@]+\*?', name) and all(formatting(code) for code in codes):
            containers.add(name)
        elif name not in PROSE_CONTAINERS:
            containers.discard(name)
    return containers


def presentation_type(text, start, end, old, new, *, containers=PROSE_CONTAINERS):
    """Classify source boundaries before the review renderer introduces its own \u005cpar."""
    left, right = visible_tex(text[:start]), visible_tex(text[end:])
    first, second = visible_tex(old), visible_tex(new)
    boundary = r'\n[ \t\r]*\n|\\par\b'
    # Section commands also begin new prose; a source newline alone does not.
    headings = r'\\(?:section|subsection|subsubsection|paragraph|subparagraph)\*?\{[^{}]*\}'
    headings += r'|\\(?:begin|end)\{(?:' + '|'.join(re.escape(name) for name in sorted(containers)) + r')\}'
    def begins(prefix):
        breaks = list(re.finditer(boundary + '|' + headings, prefix))
        return not prefix[breaks[-1].end() if breaks else 0:].strip()
    def ends(suffix):
        stop = re.search(boundary + '|' + headings, suffix)
        return not suffix[:stop.start() if stop else len(suffix)].strip()
    environment = re.match(r'\\begin\{([^{}]+)\}|\\\[|\$\$', (first or second).lstrip())
    if environment:
        name = environment[1] or 'equation'
        kind = 'Figure' if name.startswith('figure') else 'Table' if name.startswith('table') else 'Equation' if name in {'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'displaymath'} else 'Environment'
        return kind, False
    paragraph_start = begins(left)
    if not first.strip():
        leading = second[:len(second) - len(second.lstrip())]
        trailing = second[len(second.rstrip()):]
        new_paragraph = begins(left + leading) and ends(trailing + right)
        return ('New paragraph' if new_paragraph else 'Inline addition'), new_paragraph
    if paragraph_start and ends(right):
        return ('Paragraph rewrite' if second.strip() else 'Paragraph deletion'), True
    return 'Within paragraph', paragraph_start


def parallel_changes(before, variants, *, containers=PROSE_CONTAINERS):
    """Union actual sentence/environment changes, without tripling unchanged context."""
    changes, spans = {}, []
    for option in variants:
        position = 0
        entries = []
        for unit in _unit_changes(before, option['after'], containers=containers):
            a, b = position, position + len(unit['before'])
            position = b
            if unit['kind'] != 'equal':
                entries.append((a, b, unit['after']))
                spans.append((a, b))
        changes[option['label']] = entries
    merged = []
    for a, b in sorted(set(spans)):
        if merged and (a < merged[-1][1] or a == b == merged[-1][0]):
            merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
        else:
            merged.append((a, b))
    position = 0
    for a, b in merged:
        if a > position:
            yield {'kind': 'equal', 'before': before[position:a], 'after': before[position:a]}
        options = []
        for option in variants:
            text = before[a:b]
            for x, y, replacement in reversed(changes[option['label']]):
                if a <= x <= y <= b:
                    text = text[:x - a] + replacement + text[y - a:]
            options.append({**option, 'after': text})
        yield {'kind': 'replace', 'before': before[a:b], 'after': options[0]['after'], 'variants': options}
        position = b
    if position < len(before):
        yield {'kind': 'equal', 'before': before[position:], 'after': before[position:]}


def review_units(before, edits, offset=0, *, containers=PROSE_CONTAINERS):
    """Anchor each comparison to original content, never align a whole changed paragraph."""
    originals = [(u['start'] + len(u['text']) - len(u['text'].lstrip()),
                  u['end'] - len(u['text']) + len(u['text'].rstrip()))
                 for u in _unit_spans(before, containers=containers) if u['text'].strip()]
    windows = []
    ordered = sorted(edits, key=lambda e: (e['start'], e['end']))
    for left, right in zip(ordered, ordered[1:]):
        if right['start'] < left['end']:
            raise ValueError('审核项实际修改范围重叠：' + left['id'] + '、' + right['id'])
    for edit in ordered:
        start, end = edit['start'] - offset, edit['end'] - offset
        touched = [(a, b) for a, b in originals
                   if max(a, start) < min(b, end) or start == end and a < start < b]
        a, b = (start, end) if edit.get('whole_response') else ((touched[0][0], touched[-1][1]) if touched else (start, end))
        # Include the registered span even if it intentionally carries boundary whitespace.
        a, b = min(a, start), max(b, end)
        if windows and (a < windows[-1]['end'] or a == b == windows[-1]['start'] == windows[-1]['end']):
            previous = windows[-1]
            previous['end'] = max(previous['end'], b)
            previous['edits'].append(edit)
        else:
            windows.append({'start': a, 'end': b, 'edits': [edit]})
    cursor = 0
    for window in windows:
        a, b = window['start'], window['end']
        if cursor < a:
            text = before[cursor:a]
            yield {'kind': 'equal', 'before': text, 'after': text, 'ids': []}
        old, new = before[a:b], before[a:b]
        for edit in reversed(sorted(window['edits'], key=lambda e: (e['start'], e['end']))):
            start, end = edit['start'] - offset - a, edit['end'] - offset - a
            new = new[:start] + edit['item']['after'] + new[end:]
        # Decision scope is independent of PDF scope. Unchanged sentences are
        # emitted once; only adjacent changed prose shares a comparison pair.
        units = []
        edit = next((e for e in window['edits'] if e['item'].get('comparison_options')), window['edits'][0])
        variants = edit['item'].get('comparison_options')
        if variants:
            rendered = []
            for option in variants:
                text = old
                for peer in reversed(window['edits']):
                    start, end = peer['start'] - offset - a, peer['end'] - offset - a
                    text = text[:start] + (option['after'] if peer is edit else peer['item']['after']) + text[end:]
                rendered.append({**option, 'after': text})
            variants = rendered
        if edit.get('whole_response'):
            changes = [{'kind':'replace', 'before':old, 'after':new, **({'variants':variants} if variants else {})}]
        else:
            changes = parallel_changes(old, variants, containers=containers) if variants else _unit_changes(old, new, containers=containers)
        for unit in changes:
            if not variants and units and unit['kind'] != 'equal' and units[-1]['kind'] != 'equal':
                first, second = units[-1]['before'] + unit['before'], units[-1]['after'] + unit['after']
                parts = _unit_spans(first, containers=containers) + _unit_spans(second, containers=containers)
                if all(part['kind'] == 'prose' for part in parts) and not any(re.search(r'\n[ \t\r]*\n|\\par\b', visible_tex(text).strip()) for text in (first, second)):
                    units[-1] = {'kind': 'replace', 'before': first, 'after': second}
                    continue
            units.append(unit)
        position = a
        for unit in units:
            unit['ids'] = [] if unit['kind'] == 'equal' else list(dict.fromkeys(e['id'] for e in window['edits']))
            if variants:
                unit['variant_id'] = edit['id']
            unit['addition_only'] = not unit['before'].strip() and bool(unit['after'].strip())
            unit['deletion_only'] = bool(unit['before'].strip()) and not unit['after'].strip()
            unit['change_type'], unit['paragraph_start'] = presentation_type(before, position, position + len(unit['before']), unit['before'], unit['after'], containers=containers)
            position += len(unit['before'])
            yield unit
        cursor = b
    if cursor < len(before):
        text = before[cursor:]
        yield {'kind': 'equal', 'before': text, 'after': text, 'ids': []}


def source_graph(root, files):
    """Resolve ordinary literal include paths before diffing independent document roots."""
    from document_roles import literal_includes
    included, pending = set(), [root]
    while pending:
        rel = pending.pop()
        if rel in included:
            continue
        included.add(rel)
        text = body(files[rel].decode('utf-8-sig'))
        for ref in literal_includes(text):
            if re.search(r'[\\#$]', ref):
                continue
            name = Path(ref.strip())
            if not name.suffix:
                name = name.with_suffix('.tex')
            choices = [Path(os.path.normpath(rel.parent / name)), Path(os.path.normpath(root.parent / name))]
            pending.extend(p for p in choices if p in files and p not in included)
    return included


def line_breaks(text):
    # TeX tools on Windows can mix LF, CRLF and CR in the same fragment.
    return text.count('\n') + text.count('\r') - text.count('\r\n')


class ReviewLayout:
    """Record the lines we emit, independent of comments and visible labels."""
    def __init__(self):
        self.parts = []
        self.ranges = []
        self.line = 1

    def write(self, text):
        self.parts.append(text)
        self.line += line_breaks(text)

    def comparison(self, ids, title, old, sections, wrapper):
        # A template may peek at or consume the first token before starting
        # its body reader. Give it a nonprinting token before any paragraph.
        # Keep paragraph/page breaks off the label line: SyncTeX can otherwise
        # attribute the previous page's footer to that same source line.
        self.write(wrapper[0] + '\n' if wrapper else '\\relax\n\\par\\smallskip\\noindent\n')
        first, options = self.line, {}
        rule = '\n\\par\\nobreak\\smallskip\\noindent{\\color[rgb]{0.65,0.65,0.65}\\rule{\\linewidth}{0.3pt}}\\par\\nobreak\\smallskip\n'
        self.write((r'\item[]\noindent' if wrapper else '') + title + '\n\\par\\nobreak\n\\begin{codexreviewold}\n'
                   + old + '\n\\end{codexreviewold}' + rule)
        for index, (option, fragment) in enumerate(sections):
            if index:
                self.write(rule)
            if option:
                self.write('\\par\\smallskip\\noindent\n')
                options[self.line - first] = option
                heading = option + (' (recommended)' if index == 0 else '')
                fragment = '\\mbox{\\textbf{' + heading + '}}\n\\par\\nobreak\\smallskip\n' + fragment
            self.write(fragment + '\n')
        self.write('\\par\\smallskip\n')
        self.ranges.append((first, self.line, ids, options))
        if wrapper:
            self.write(wrapper[1] + '\n')

    def rebase(self, before, after, body_text, legend):
        """The main file gets a generated preamble and a legend after the title."""
        shift = line_breaks(after) - line_breaks(before)
        insert_line = 1 + line_breaks(before) + line_breaks(body_text[:legend_position(body_text)])
        extra = line_breaks(legend)
        self.ranges = [(a + shift + (extra if a >= insert_line else 0),
                        b + shift + (extra if b > insert_line else 0), ids, option)
                       for a, b, ids, option in self.ranges]


def reverse_source_map(original, rendered, anchors=(), preserve_header=False):
    """Map derived TeX lines back to source, never to a disposable review copy."""
    source = (original if preserve_header else body(original)).replace('\r\n', '\n')
    before, after = source.splitlines(), rendered.splitlines()
    lines = [1] * len(after)
    for kind, a, b, x, y in difflib.SequenceMatcher(None, before, after, autojunk=False).get_opcodes():
        for offset in range(y - x):
            lines[x + offset] = min(a + offset + 1, b if b > a else a + 1, max(1, len(before)))
    for first, stop, anchor in anchors:
        if not 1 <= first < stop <= len(lines) + 1:
            raise ValueError('审核对照超出排版行范围，已保留原 PDF。')
        lines[first - 1:stop - 1] = [anchor] * (stop - first)
    return {'source_digest': digest(source.encode('utf-8')), 'lines': lines}


def replayed_comparison(rows, inputs):
    """Some classes write material to another file and typeset it from there.
    Require the complete emitted block and SyncTeX positions in the same input.
    """
    matches = []
    for file, (lines, positions) in inputs.items():
        for index, row in enumerate(lines):
            if row == rows[0] and lines[index:index + len(rows)] == rows:
                if any(n in positions for n in range(index + 1, index + len(rows) + 1)):
                    matches.append((file, index + 1))
    if len(matches) > 1:
        raise ValueError('同一对照内容被模板重复排版，无法唯一定位。')
    return matches[0] if matches else None


class FormalSource:
    """Formal compilation depends on source files, not review-state availability."""
    path = Review.path

    def __init__(self, repo, state, git):
        self.repo = Path(repo).resolve(strict=True)
        self.state_rel = state
        self.state_path = self.repo / '.codex-review' / 'state.json'
        self.state = {'edits': {}}
        self.sidecar = True
        self.git_exe = git
        self.env = {key:value for key,value in os.environ.items() if not key.upper().startswith('GIT_')}
        self.env['GIT_OPTIONAL_LOCKS'] = '0'

    def writer_lock(self):
        return writer_lock_at(self.repo / '.codex-review')


def formal_source(raw):
    """Ignore only mechanical review metadata when comparing formal inputs."""
    text = raw.decode('utf-8-sig')
    return ''.join(('\r\n' if line.endswith('\r\n') else '\n' if line.endswith('\n') else '')
                   if line.startswith(('% CODEX-REVIEW-DATA ', '% CODEX-REVIEW-NEXT ')) else line
                   for line in text.splitlines(keepends=True)).encode('utf-8')


def stable_review(repo, state, git, wait_publication, check_request=lambda: None, locked=False):
    review = Review(repo, state, git)
    if review.interrupted and not locked:
        deadline = time.monotonic() + 10
        while True:
            check_request()
            try:
                with review.writer_lock():
                    review = Review(repo, state, git)
                break
            except WriterBusy:
                if not wait_publication or time.monotonic() >= deadline:
                    raise
                time.sleep(0.25)
    return review


def preview(repo, state, document, id_, version, git, latexdiff, latexmk, style=None, refresh_accepted=False, choices=None, compare_id=None, request_file=None, source_only=False, publish_lock=None, wait_publication=True, request_token=None, frozen_files=None, overlay=False, warm=None, prepare=None):
    # Forward and reverse fragments have separate inputs/logs and no shared
    # mutable state. Two workers bound local CPU/process use for personal review.
    state_path = Path(repo) / '.codex-review' / 'state.json'
    stateless = (not source_only and not id_ and str(state).replace('\\', '/') == '.codex-review/state.json'
                 and not state_path.exists() and not state_path.is_symlink() and not state_path.parent.is_symlink())
    review = FormalSource(repo, state, git) if source_only or stateless else stable_review(repo, state, git, wait_publication)
    document = review.path(str(Path(document).resolve(strict=True).relative_to(review.repo)))
    parent = document.parent / '.latex-build' / 'review-diff'
    for component in (parent.parent, parent, parent / 'current'):
        if component.is_symlink() or component.is_junction():
            raise ValueError('审核 PDF 输出目录不能是链接。')
    parent.mkdir(parents=True, exist_ok=True)
    if not parent.resolve(strict=True).is_relative_to(review.repo):
        raise ValueError('审核 PDF 输出越出论文目录。')
    if prepare and publish_lock is None:
        prepare.reserve(parent, document, review)
        publish_lock = Lock()
    with (writer_lock_at(parent) if publish_lock is None else nullcontext()), ThreadPoolExecutor(max_workers=2) as differences:
        return _preview(review, document, id_, version, latexdiff, latexmk, differences, style, refresh_accepted, choices, compare_id, request_file, source_only, parent, publish_lock, wait_publication, request_token, frozen_files, overlay, warm, prepare)


def _preview(review, document, id_, version, latexdiff, latexmk, differences, style=None, refresh_accepted=False, choices=None, compare_id=None, request_file=None, source_only=False, parent=None, publish_lock=None, wait_publication=False, request_token=None, frozen_files=None, overlay=False, warm=None, prepare=None):
    context = {'stage': '状态协调', 'file': document.relative_to(review.repo).as_posix(), 'id': '不涉及' if source_only else id_}
    try:
        return _render(review, document, id_, version, latexdiff, latexmk, differences, style, refresh_accepted, choices, compare_id, request_file, source_only, context, parent, publish_lock, wait_publication, request_token, frozen_files, overlay, warm, prepare)
    except (ValueError, OSError) as error:
        count = re.search(r'\((\d+) matches\)', str(error))
        reason = ('未找到位置；' if count[1] == '0' else '存在多个匹配；') if count else ''
        error_type = OSError if isinstance(error, OSError) else ValueError
        raise error_type(f"PDF {context['stage']}失败；文件 {context['file']}；候选 {context['id']}：{reason}{error}") from error


def _project_options(review, edit, item, label):
    options = item.get('options', [{'label': 'A', 'after': item['after'], 'reason': ''}])
    return (review.option_effect(edit, item, edit['versions'][-1], label),
            [review.option_view(edit, item, edit['versions'][-1], option) for option in options])


def snapshot_assets(repo):
    files = {}
    for folder, directories, leaves in os.walk(repo, followlinks=False):
        directories[:] = [name for name in directories if name not in EXCLUDED]
        for name in leaves:
            source = Path(folder) / name
            if source.suffix.lower() not in ASSETS:
                continue
            if source.is_symlink() or source.is_junction() or not source.resolve(strict=True).is_relative_to(repo):
                raise ValueError('差异快照不复制链接或越界路径：' + str(source))
            files[source.relative_to(repo)] = read_snapshot_bytes(source)
    return MappingProxyType(files)


def project_candidates(source, edits, side='after'):
    """Apply only validated spans. Track source lines as we copy, without a diff."""
    layout = ReviewLayout()
    cursor, original_line = 0, 1
    lines = [1]
    for edit in sorted(edits, key=lambda e: (e['start'], e['end'])):
        a, b = edit['start'], edit['end']
        if a < cursor:
            raise Conflict('候选修改范围重叠，无法生成独立预览。')
        prefix = source[cursor:a]
        layout.write(prefix)
        count = line_breaks(prefix)
        lines.extend(range(original_line + 1, original_line + count + 1))
        original_line += count
        replacement = edit['item'][side]
        first = layout.line
        layout.write(replacement)
        if replacement == source[a:b]:
            lines.extend(range(original_line + 1, original_line + 1 + layout.line - first))
        else:
            lines.extend([original_line] * (layout.line - first))
        original_line += line_breaks(source[a:b])
        lines[-1] = original_line
        stop = first + line_breaks(replacement.rstrip()) + 1
        layout.ranges.append((first, stop, [edit['id']], {}))
        cursor = b
    suffix = source[cursor:]
    layout.write(suffix)
    lines.extend(range(original_line + 1, original_line + line_breaks(suffix) + 1))
    return layout, lines


def _render(review, document, id_, version, latexdiff, latexmk, differences, style, refresh_accepted, choices, compare_id, request_file, source_only, context, parent, publish_lock, wait_publication, request_token, frozen_files, overlay, warm, prepare=None):
    relative = document.relative_to(review.repo)
    data = {'edit': {'file': relative.as_posix()}} if source_only or not id_ else review.inspect(id_, version, source=True)
    allowed = PENDING | {'accepted'} if refresh_accepted else PENDING
    if not source_only and id_:
        edit = data['edit']
        if data.get('archived'):
            fact = edit.get('accepted_fact')
            if not refresh_accepted or edit['status'] != 'accepted' or not fact or version != fact['version']:
                raise ValueError('候选或原文已经变化，请刷新原文卡片。')
            context.update(stage='候选定位', file=edit['file'])
            review.locate_edit(review.read(edit['file']), edit)
        else:
            if not data['source_match']:
                context.update(stage='候选定位', file=edit['file'])
                raise Conflict(data['conflict'])
            if version != edit['versions'][-1] or edit['status'] not in allowed:
                raise ValueError('候选或原文已经变化，请刷新原文卡片。')
    appearance, preview_macros, preview_legend = display_style(style)
    request_raw = None
    if request_file:
        request_path = Path(request_file)
        expected_parent = parent
        if request_path.parent.resolve() != expected_parent.resolve() or request_path.is_symlink() or request_path.is_junction() or not request_path.is_file():
            raise ValueError('PDF 预览选择请求不属于当前文档输出目录。')
        request_raw = request_path.read_bytes()
        request = json.loads(request_raw)
        if request_token is not None and request.get('token') != request_token:
            raise ValueError('已有更新的 PDF 请求；此旧任务未替换 PDF。')
        choices, compare_id = request['choices'], request.get('compare_id')
    choices = choices or {}
    if not isinstance(choices, dict):
        raise ValueError('PDF choices must be an ID-to-version/option object')
    context.update(stage='预览源码生成')
    if warm:
        warm()
    files = frozen_files() if frozen_files else snapshot_assets(review.repo)
    if relative not in files:
        raise ValueError('主文档没有进入源码快照，请检查文件类型与路径。')
    previous = previous_build(parent, document, source_only)
    overlay = False if source_only else overlay
    if publish_lock is None and not overlay:
        prune_build_cache(review, parent, document)
    previous_diff = None
    previous_result = None
    if previous:
        comparison = previous / 'comparison.json'
        if comparison.is_file() and not comparison.is_symlink() and not comparison.is_junction():
            previous_result = json.loads(comparison.read_text(encoding='utf-8'))
            if previous_result.get('diff_command') == [latexdiff, *DIFF_OPTIONS]:
                previous_diff = previous
    # Compare the actual snapshot inputs, not the owner's changing notes/history.
    # The renderer version and tool commands invalidate reuse after upgrades.
    normalized_files = {rel: (formal_source(raw) if source_only else (raw.decode('utf-8-sig') if review.sidecar else body(raw.decode('utf-8-sig'))).encode('utf-8')) if rel.suffix.lower() == '.tex' else raw
                        for rel, raw in files.items()}
    render_scope = source_graph(relative, files)
    from chapter_index import ChapterIndex
    chapters = review.chapter_index if isinstance(review, Review) else ChapterIndex()
    for rel in render_scope:
        source = files[rel].decode('utf-8-sig')
        chapters.update(rel.as_posix(), source if review.sidecar else body(source))
    # Keep the conservative existing graph as well: dynamic TeX can use files
    # that cannot be represented as a resolved literal include occurrence.
    occurrences = chapters.occurrences(relative.as_posix())
    render_scope |= {Path(row['file']) for row in occurrences['occurrences']}
    anchor_review = review
    external_excerpt_blocks = {}
    excerpt_files = set()
    def locate_excerpt(name, source, block_id):
        nonlocal anchor_review
        if isinstance(anchor_review, FormalSource) and anchor_review.state_path.is_file():
            anchor_review = Review(review.repo, review.state_rel, review.git_exe)
        if not getattr(anchor_review, 'state', {}).get('blocks') or block_id not in anchor_review.state.get('blocks', {}):
            return None
        block = anchor_review.state['blocks'][block_id]
        if not block.get('external'):
            return None
        try:
            row = anchor_review.block_row(source, name, block_id)
        except Conflict:
            return False
        external_excerpt_blocks.setdefault(Path(name), {})[block_id] = row
        return {**row, 'content': source[row['start']:row['end']]}
    for rel in render_scope:
        text = files[rel].decode('utf-8-sig')
        for ref in resolve_excerpts(text, lambda name: files[Path(name)].decode('utf-8-sig'), locate_excerpt):
            excerpt_files.add(Path(ref['file']))
    scope = render_scope | excerpt_files
    # Include the document graph and the assets used by the previous compilation.
    # The first build discovers actual binary/style inputs from TeX's recorder.
    bibliography = {rel for rel in files if rel.suffix.lower() in {'.bib', '.bst'}}
    tracked_files = scope | bibliography | {Path(name) for name in (previous_result or {}).get('tracked_files', [])}
    hashes = {}
    def file_versions(paths):
        for rel in paths:
            if rel in normalized_files and rel not in hashes:
                hashes[rel] = digest(normalized_files[rel])
        return {rel.as_posix(): hashes[rel] for rel in paths if rel in hashes}
    side = 'before' if overlay == 'original' else 'after'
    inputs = {'renderer': digest(Path(__file__).read_bytes()), 'document': relative.as_posix(), 'source_only': source_only, 'overlay': overlay,
              'commands': [latexdiff, *DIFF_OPTIONS, latexmk], 'style': appearance,
              'files': file_versions(tracked_files), 'items': {}, 'compare_id': compare_id}
    inputs['excerpt_blocks'] = {rel.as_posix():{identity:[row['start'],row['end']] for identity,row in blocks.items()}
                                for rel,blocks in external_excerpt_blocks.items()}
    def render_items(current):
        items, positions, conflicts = {}, {}, {}
        for item_id, edit in ([] if source_only else current.state['edits'].items()):
            if (edit['status'] in PENDING and Path(edit['file']) in scope and
                    (Path(edit['file']) in render_scope or item_id == id_)):
                current.question_links(edit.get('questions', []))
                item = current.payload(edit)
                choice = choices.get(item_id, {'version': edit['versions'][-1], 'option': 'A'})
                if choice.get('version') != edit['versions'][-1]:
                    raise ValueError('PDF 预览方案已陈旧，请刷新选择。')
                item['after'], visible_options = _project_options(current, edit, item, choice.get('option'))
                if item_id == compare_id:
                    item['comparison_options'] = visible_options
                text = files[Path(edit['file'])].decode('utf-8-sig')
                try:
                    positions[item_id] = current.locate_edit(text if current.sidecar else body(text), edit)
                except Conflict as error:
                    if item_id == id_:
                        context.update(stage='候选定位', file=edit['file'], id=item_id)
                        raise
                    conflicts[item_id] = {'file':edit['file'], 'message':str(error)}
                    continue
                items[item_id] = {'file': edit['file'], 'version': edit['versions'][-1],
                                 'payload': item, 'option': choice['option'], 'deferred': edit.get('deferred', False),
                                 'questions': edit.get('questions', [])}
                items[item_id]['span'] = list(positions[item_id])
        return items, positions, conflicts
    inputs['items'], located, inputs['conflicts'] = render_items(review)

    def start_alternatives():
        if prepare and id_ in inputs['items']:
            prepare.start(data['options'], inputs['items'][id_]['option'], choices, review.repo, review.state_rel, document,
                          id_, version, review.git_exe, latexdiff, latexmk, style, compare_id, files, publish_lock)
    context.update(stage='预览源码生成', file=relative.as_posix(), id='不涉及' if source_only else id_)
    def assert_request():
        if warm:
            warm()
        if request_file:
            try:
                unchanged = request_path.read_bytes() == request_raw
            except FileNotFoundError:
                unchanged = False
            if not unchanged:
                raise ValueError('已有更新的 PDF 请求（选择已变化）；此旧任务未替换 PDF。')
    def assert_current(locked=False):
        assert_request()
        if external_excerpt_blocks and read_snapshot_bytes(anchor_review.state_path) != anchor_review.raw:
            current_anchors = stable_review(anchor_review.repo, anchor_review.state_rel, anchor_review.git_exe, wait_publication, assert_request, locked)
            current_anchors.assert_ready()
            for rel, blocks in external_excerpt_blocks.items():
                for identity, row in blocks.items():
                    latest = current_anchors.block_row(files[rel].decode('utf-8-sig'), rel.as_posix(), identity)
                    if (latest['start'],latest['end']) != (row['start'],row['end']):
                        raise ValueError('编译期间摘录位置已变化；此旧任务未替换 PDF。')
        if not source_only:
            if isinstance(review, FormalSource):
                changed = review.state_path.exists() or review.state_path.is_symlink() or review.state_path.parent.is_symlink()
            elif read_snapshot_bytes(review.state_path) != review.raw:
                current = stable_review(review.repo, review.state_rel, review.git_exe, wait_publication, assert_request, locked)
                current.assert_ready()
                current_items, _, current_conflicts = render_items(current)
                changed = current.state['session'] != review.state['session'] or current_items != inputs['items'] or current_conflicts != inputs['conflicts']
            else:
                changed = False
            if changed:
                raise ValueError('编译期间候选发生变化；此旧任务未替换 PDF，请重新预览。')
        for rel in tracked_files:
            if rel not in files:
                continue
            raw = files[rel]
            current = (review.repo / rel).read_bytes()
            if rel.suffix.lower() == '.tex':
                normalize = formal_source if source_only else (lambda value: (value.decode('utf-8-sig') if review.sidecar else body(value.decode('utf-8-sig'))).encode('utf-8'))
                current, raw = normalize(current), normalize(raw)
            if current != raw:
                raise ValueError('编译期间源码发生变化：' + rel.as_posix() + '；此旧任务未替换 PDF。')
    if overlay:
        inputs['session'] = review.state.get('session')
        inputs['assets'] = sorted(rel.as_posix() for rel in files)
    if (previous_result and previous_result.get('inputs') == inputs and dependencies_current(previous_result)
            and (source_only or 'included_files' in previous_result)):
        if not source_only and data['edit']['file'] not in previous_result.get('included_files', []):
            raise ValueError('所选主文档没有包含该修改所在文件；请选择实际所属的手稿或回复信主文档。')
        navigation = parent / 'current' / (document.stem + ('-source.json' if source_only else '-review.json'))
        visible = navigation.with_suffix('.pdf')
        nav = json.loads(navigation.read_text(encoding='utf-8'))
        if visible.is_symlink() or visible.is_junction() or (visible.exists() and not visible.is_file()):
            raise ValueError('已有审核 PDF 不是普通文件。')
        sync = visible.with_suffix('.synctex.gz')
        if visible.is_file() and digest(visible.read_bytes()) == nav['pdf_digest'] and sync.is_file() and digest(sync.read_bytes()) == nav.get('synctex_digest'):
            assert_current()
            start_alternatives()
            return {**previous_result, 'id': id_, 'version': version, 'reused_pdf': True}

    def publish(nav, pdf_raw, sync_raw):
        current = parent / 'current'
        for component in (parent.parent, parent, current):
            if component.is_symlink() or component.is_junction():
                raise ValueError('审核 PDF 输出目录不能是链接。')
        current.mkdir(exist_ok=True)
        if not current.resolve(strict=True).is_relative_to(review.repo):
            raise ValueError('审核 PDF 输出越出论文目录。')
        visible = current / (document.stem + ('-source.pdf' if source_only else '-review.pdf'))
        if visible.is_symlink() or visible.is_junction() or (visible.exists() and not visible.is_file()):
            raise ValueError('审核 PDF 目标不是普通文件。')
        navigation = visible.with_suffix('.json')
        if navigation.is_symlink() or navigation.is_junction():
            raise ValueError('审核 PDF 导航元数据不能是链接。')
        sync = visible.with_suffix('.synctex.gz')
        if sync.is_symlink() or sync.is_junction() or (sync.exists() and not sync.is_file()):
            raise ValueError('审核 PDF 的 SyncTeX 目标不是普通文件。')
        with tempfile.NamedTemporaryFile(prefix=document.stem + '-', suffix='.pdf.tmp', dir=current, delete=False) as stream:
            stream.write(pdf_raw)
            temporary_pdf = Path(stream.name)
        with tempfile.NamedTemporaryFile(prefix=document.stem + '-', suffix='.synctex.tmp', dir=current, delete=False) as stream:
            stream.write(sync_raw)
            temporary_sync = Path(stream.name)
        with tempfile.NamedTemporaryFile(prefix=document.stem + '-', suffix='.json.tmp', dir=current, delete=False) as stream:
            stream.write(json.dumps(nav, ensure_ascii=False).encode('utf-8'))
            temporary = Path(stream.name)
        prior_metadata = {target: target.read_bytes() if target.exists() else None for target in (navigation, sync)}
        published = []
        context.update(stage='替换')
        @contextmanager
        def publication_writer():
            # Manual and automatic builds both wait for a short source transaction.
            # Keep the existing bound and recheck the request before every attempt.
            deadline = time.monotonic() + 10
            while True:
                assert_request()
                lock = review.writer_lock()
                try:
                    lock.__enter__()
                except WriterBusy:
                    if not wait_publication or time.monotonic() >= deadline:
                        raise
                    time.sleep(0.25)
                else:
                    break
            try:
                yield
            finally:
                lock.__exit__(*sys.exc_info())
        try:
            with (publish_lock if publish_lock is not None else nullcontext()), publication_writer():
                assert_current(locked=True)
                os.replace(temporary, navigation); published.append(navigation)
                os.replace(temporary_sync, sync); published.append(sync)
                os.replace(temporary_pdf, visible)
        except OSError as error:
            # A locked Windows PDF must not leave the old viewer pointing at a new
            # generation's SyncTeX files, which the next cache rotation could remove.
            for target in reversed(published):
                if prior_metadata[target] is None:
                    continue
                suffix = '.json.tmp' if target == navigation else '.synctex.tmp'
                with tempfile.NamedTemporaryFile(prefix=document.stem + '-', suffix=suffix, dir=current, delete=False) as stream:
                    stream.write(prior_metadata[target]); restore = Path(stream.name)
                os.replace(restore, target)
            raise OSError('审核 PDF 发布失败，已保留上一份 PDF 及已有定位信息：' + str(error)) from error

    visible = parent / 'current' / (document.stem + ('-source.pdf' if source_only else '-review.pdf'))
    navigation = visible.with_suffix('.json')
    seed = previous
    if overlay:
        for folder, saved in preview_variants(parent):
            if folder == previous or saved['navigation'] != str(navigation):
                continue
            # Each choice can load a different set of assets. Compare with that
            # generation's recorder, never just the last option's dependency set.
            required = scope | bibliography | {Path(p) for p in saved['tracked_files']}
            expected = file_versions(required)
            # During speculative B -> C builds the public PDF is still A. Seed
            # from the most recent completed sibling on the same source snapshot.
            if (warm and saved['inputs']['files'] == expected and saved['inputs']['renderer'] == inputs['renderer']
                    and saved['inputs']['commands'] == inputs['commands']
                    and saved['inputs']['session'] == inputs['session'] and dependencies_current(saved)
                    and (folder / 'pdf').resolve() == folder / 'pdf'
                    and (not seed or not (seed / 'comparison.json').is_file()
                         or (folder / 'comparison.json').stat().st_mtime_ns > (seed / 'comparison.json').stat().st_mtime_ns)):
                seed = folder
            if (saved['inputs'] != {**inputs, 'files': expected} or not dependencies_current(saved)
                    or data['edit']['file'] not in saved['included_files']):
                continue
            cached = variant_data(folder, saved)
            if not cached:
                continue
            nav = cached['nav']
            compiled = folder / 'pdf' / 'review.pdf'
            sync = compiled.with_suffix('.synctex.gz')
            if (nav['compiled_pdf'] != str(compiled) or nav['pdf'] != str(visible)
                    or nav['state'] != review.state_rel or nav['session'] != review.state.get('session')
                    or nav['comparison'] != str(folder / 'comparison.json')
                    or any(p.is_symlink() or p.is_junction() for p in (compiled.parent, compiled, sync))
                    or not compiled.is_file() or not sync.is_file()):
                continue
            pdf_raw, sync_raw = compiled.read_bytes(), sync.read_bytes()
            if digest(pdf_raw) != nav['pdf_digest'] or digest(sync_raw) != nav['synctex_digest']:
                continue
            tracked_files = required
            if warm:
                assert_current()
                # An older, validated hit belongs to the current page window too.
                os.utime(folder / 'comparison.json', None)
            else:
                # publish rechecks the live request, state and source under the writer.
                publish(nav, pdf_raw, sync_raw)
                start_alternatives()
            return {**saved, 'id': id_, 'version': version, 'reused_pdf': True}
    assert_request()
    if publish_lock is None and overlay:
        prune_build_cache(review, parent, document)
    out = Path(tempfile.mkdtemp(prefix=(id_ or 'clean') + '-', dir=parent))
    kind = 'formal-source' if source_only else 'full-paper-sentence-review'
    (out / 'comparison.json').write_text(json.dumps({'kind': kind, 'output': str(out),
                                                   'document': relative.as_posix(), 'status': 'building'}), encoding='utf-8')
    snapshot = out / 'source'
    working = '__texscholar_preview__' if excerpt_files else ''
    while working and any(rel.parts[0] == working for rel in files):
        working += '_'
    source_dir = snapshot / working
    projected = {Path(item['file']) for item in inputs['items'].values()} & render_scope if overlay else set()
    for rel, raw in files.items():
        destination = source_dir / rel
        destination.parent.mkdir(parents=True, exist_ok=True)
        if rel in projected:
            continue  # Written once below, with the selected text.
        write_review_file(destination, normalized_files[rel],
                          previous / 'source' / working / rel if previous else None)
    if excerpt_files:
        support = Path(__file__).with_name('texscholar-excerpt.sty')
        write_review_file(source_dir / support.name, support.read_bytes(), None)
    external_excerpts = []
    for rel in excerpt_files:
        destination = snapshot / rel
        destination.parent.mkdir(parents=True, exist_ok=True)
        text = normalized_files[rel].decode('utf-8')
        edits = [(located[item_id], inputs['items'][item_id]['payload'], review.state['edits'][item_id].get('block_id')) for item_id in located
                 if Path(inputs['items'][item_id]['file']) == rel]
        for (start, end), item, _ in sorted(edits, key=lambda pair: pair[0][0], reverse=True):
            text = text[:start] + item['after'] + text[end:]
        shifted = {}
        for block_id, row in external_excerpt_blocks.get(rel, {}).items():
            start, end = row['start'], row['end']
            left_shift = right_shift = 0
            for (a, b), item, owner in edits:
                delta = len(item['after']) - (b - a)
                if a < start < b or a < end < b:
                    raise ValueError('外置摘录边界与审核修改交叉；已保留原 PDF。')
                if b < start or b == start and (a < b or owner != block_id):
                    left_shift += delta
                if b < end or b == end and (a < b or owner == block_id):
                    right_shift += delta
            shifted[block_id] = (start + left_shift, end + right_shift)
        for block_id, (start, end) in shifted.items():
            kind = anchor_review.state['blocks'][block_id]['kind']
            marker_kind = 'paragraph' if kind == 'group' else kind
            from review_blocks import MARKER
            content = MARKER.sub('', text[start:end])
            external_excerpts.append(f'% TS-BLOCK-BEGIN id={block_id} kind={marker_kind}\n' +
                                     content + ('' if content.endswith('\n') else '\n') +
                                     f'% TS-BLOCK-END id={block_id}\n')
        destination.write_text(text, encoding='utf-8', newline='')
    if external_excerpts:
        maintenance = snapshot / '.codex-review/excerpts.tex'
        maintenance.parent.mkdir(parents=True, exist_ok=True)
        maintenance.write_text(''.join(external_excerpts), encoding='utf-8', newline='')
    main_raw = files[relative].decode('utf-8-sig')
    main_text = main_raw if review.sidecar else body(main_raw)
    preamble, marker, _ = main_text.partition(r'\begin{document}')
    if not marker:
        raise ValueError('所选文件不是可编译主文档。')
    containers = text_containers(preamble)
    if Path(data['edit']['file']) not in scope:
        raise ValueError('所选主文档没有通过普通 input/include/subfile 包含该修改文件；请选择实际主文档。动态宏包含需先核对项目结构。')
    grouped, shown = {}, []
    for id__, (start, end) in located.items():
        edit = review.state['edits'][id__]
        rel = Path(edit['file'])
        item = inputs['items'][id__]['payload']
        if rel in render_scope:
            whole_response = edit.get('scope_policy') == 'group' or edit['kind'] == 'response' and any(
                re.search(r'\n[ \t\r]*\n|\\par\b|\\begin\{(?:itemize|enumerate|description)\}', visible_tex(value))
                for value in [item['before'], item['after'], *[o['after'] for o in item.get('comparison_options', [])]])
            grouped.setdefault(rel, []).append({'id': id__, 'start': start, 'end': end, 'item': item,
                                               'block_id': edit.get('block_id'),
                                               'deferred': edit.get('deferred', False), 'whole_response': whole_response})
    prior = variant_data(previous, previous_result) if overlay else None
    prior_chunks = prior['chapters'] if prior else {}
    chunks, reused_chapters = {}, 0
    header, reused_fragments = None, 0
    layouts, projection_lines, boundaries = {}, {}, set()
    for rel, edits in grouped.items():
        context.update(file=rel.as_posix(), id=','.join(e['id'] for e in edits))
        live_raw = files[rel].decode('utf-8-sig')
        live = live_raw if review.sidecar else body(live_raw)
        if overlay:
            projection = [dict(edit) for edit in edits]
        original = live
        for edit in sorted(edits, key=lambda e: e['start'], reverse=True):
            if not edit['deferred']:
                original = original[:edit['start']] + edit['item']['before'] + original[edit['end']:]
        for edit in edits:
            edit['live_start'] = edit['start']
        for edit in edits:
            edit['start'] = edit['live_start'] + sum(len(other['item']['before']) - len(other['item']['after']) for other in edits
                                 if not other['deferred'] and other['live_start'] < edit['live_start'])
            edit['end'] = edit['start'] + len(edit['item']['before'])
        blocks = []
        spans = []
        ranges = [] if overlay else environment_ranges(original, containers)
        slot_boundaries = None
        preamble_code = visible_tex(preamble)
        for edit in sorted(edits, key=lambda e: e['start']):
            slot = False
            if review.sidecar and edit['start'] == edit['end']:
                row = review.block_row(original, rel.as_posix(), review.state['edits'][edit['id']]['block_id'])
                slot = row['kind'] == 'slot' and row['start'] == row['end'] == edit['start']
                # A separately declared, argument-free command on its own line
                # can introduce an empty response just before the line ending.
                line_start = original.rfind('\n', 0, edit['start']) + 1
                line = original[line_start:edit['start']]
                ending = re.match(r'\r?\n', original[edit['start']:])
                command_match = re.search(r'\\[A-Za-z@]+$', line)
                token = command_match.group() if command_match else ''
                definitions = list(re.finditer(r'(?m)^[ \t]*\\(?:re)?newcommand\*?\s*\{\s*' + re.escape(token) + r'\s*\}\s*([\[{])', preamble_code)) if token else []
                macro = (command_match and ending and (command_match.start() == 0 or line[command_match.start()-1] in '} \t') and
                         len(definitions) == 1 and definitions[0][1] == '{')
                if macro:
                    from review_blocks import safe_boundaries
                    if slot_boundaries is None:
                        slot_boundaries = safe_boundaries(original)
                    slot = edit['start'] + ending.end() in slot_boundaries
            if slot:
                from review_blocks import safe_boundaries
                if slot_boundaries is None:
                    slot_boundaries = safe_boundaries(original)
                if not macro and edit['start'] not in slot_boundaries:
                    raise ValueError('空插入槽不在安全的 TeX 独立行边界；已保留原 PDF。')
                validate_insertion_environment(original, edit['start'], containers)
                a = b = edit['start']
            elif overlay or edit.get('whole_response'):
                a, b = edit['start'], edit['end']
            else:
                a, b = paragraph_span(original, edit['start'], edit['end'], containers=containers, ranges=ranges)
            spans.append({'start': a, 'end': b, 'edit': edit, 'slot': slot})
        # A full response comparison belongs to its recorded source range.
        # Nearby paragraph context must not absorb that independent item.
        for span in spans:
            if span['edit'].get('whole_response'):
                continue
            for response in (s for s in spans if s['edit'].get('whole_response')):
                a, b = response['start'], response['end']
                if span['edit']['end'] <= a:
                    span['end'] = min(span['end'], a)
                elif span['edit']['start'] >= b:
                    span['start'] = max(span['start'], b)
        slots = [span['start'] for span in spans if span['slot']]
        slot_blocks = {}
        for span in spans:
            if span['slot']:
                slot_blocks.setdefault(span['start'],set()).add(span['edit']['block_id'])
        if any(len(identities) > 1 for identities in slot_blocks.values()):
            raise ValueError('空插入槽与另一审核项的实际修改范围重叠；已保留原 PDF，请核对范围。')
        container_ranges = [(opening, inside, closing, end) for name, opening, inside, closing, end in ranges
                            if name in containers] if slots or any(s['edit'].get('whole_response') for s in spans) else []
        for span in spans:
            if span['slot']:
                continue
            edit = span['edit']
            if any(edit['start'] < point < edit['end'] or
                   (edit['start'] == edit['end'] == point) for point in slots):
                raise ValueError('空插入槽与另一审核项的实际修改范围重叠；已保留原 PDF，请核对范围。')
            # Context may extend across an independent slot. Split at the safe
            # insertion boundary instead of treating context as an edit range.
            old_start, old_end = span['start'], span['end']
            span['start'] = max([span['start']] + [p for p in slots if p <= edit['start']])
            span['end'] = min([span['end']] + [p for p in slots if p >= edit['end']])
            for opening, inside, closing, end in container_ranges:
                if inside <= edit['start'] <= edit['end'] <= closing and any(
                        inside <= p <= closing and old_start <= p <= old_end for p in slots):
                    if span['start'] <= opening:
                        span['start'] = inside
                    if span['end'] >= end:
                        span['end'] = closing
                # A separate full-response span may also clip comparison context
                # inside a text wrapper. Keep that wrapper in the outer document.
                if inside <= edit['start'] <= edit['end'] <= closing:
                    if span['start'] <= opening and inside <= span['end'] <= closing:
                        span['start'] = inside
                    if inside <= span['start'] <= closing and span['end'] >= end:
                        span['end'] = closing
        if overlay:
            layout, projection_lines[rel], chunks[rel.as_posix()], hits = chapter_projection(
                live, projection, side, chapters.files[rel.as_posix()]['headings'], prior_chunks.get(rel.as_posix(), {}))
            reused_chapters += hits
            layouts[rel] = layout
            shown.extend(edit['id'] for edit in edits)
            boundaries.update(edit['id'] for edit in edits if not edit['item'][side].strip())
            write_review_file(source_dir / rel, ''.join(layout.parts).encode('utf-8'),
                              previous / 'source' / working / rel if previous else None)
            continue
        for span in sorted(spans, key=lambda s: (s['start'], not s['slot'])):
            a, b, slot, edit = span['start'], span['end'], span['slot'], span['edit']
            same_slot = blocks and slot and blocks[-1]['slot'] and a == b == blocks[-1]['start'] == blocks[-1]['end']
            if blocks and (same_slot or a <= blocks[-1]['end'] and not (slot or blocks[-1]['slot'])):
                blocks[-1]['end'] = max(blocks[-1]['end'], b); blocks[-1]['edits'].append(edit)
            else:
                blocks.append({'start': a, 'end': b, 'edits': [edit], 'slot': slot})
        layout = layouts[rel] = ReviewLayout()
        cursor = 0
        for block in blocks:
            a, b = block['start'], block['end']
            context['id'] = ','.join(edit['id'] for edit in block['edits'])
            layout.write(original[cursor:a])
            cursor = b
            for n, unit in enumerate(review_units(original[a:b], block['edits'], a, containers=containers)):
                old_sentence, new_sentence = unit['before'], unit['after']
                if unit['kind'] == 'equal':
                    layout.write(new_sentence)
                    continue
                label = ','.join(unit['ids'])
                variants = unit.get('variants')
                if variants:
                    selected_label = inputs['items'][unit['variant_id']]['option']
                    new_sentence = next(o['after'] for o in variants if o['label'] == selected_label)
                wrapper, (old_sentence, new_sentence, *alternatives) = comparison_lists(
                    [old_sentence, new_sentence] + [o['after'] for o in variants or ()])
                if variants:
                    variants = [{**o, 'after': text} for o, text in zip(variants, alternatives)]
                name = 'item-' + label + '-' + str(n)
                tasks = [differences.submit(delta_fragment, old, new, preamble, source_dir / relative.parent, out, name + '-' + side, latexdiff, previous_diff, assert_request if request_file else None)
                         for old, new, side in [(old_sentence, new_sentence, 'new'), (new_sentence, old_sentence, 'old')]]
                wait(tasks)
                errors = [task.exception() for task in tasks if task.exception() is not None]
                if errors:
                    raise errors[0]
                header, proposed, cached_new = tasks[0].result()
                _, old_marked, cached_old = tasks[1].result()
                sections = []
                if variants:
                    for option in variants:
                        variant_header, fragment, reused = delta_fragment(old_sentence, option['after'], preamble, source_dir / relative.parent, out,
                            name + '-option-' + option['label'], latexdiff, previous_diff, assert_request if request_file else None)
                        header = variant_header
                        reused_fragments += int(reused)
                        if not option['after'].strip():
                            fragment = r'\emph{Sentence/item deleted.}'
                        sections.append((option['label'], fragment))
                reused_fragments += int(cached_new) + int(cached_old)
                if unit['addition_only']:
                    old_marked = r'\emph{Addition only; no corresponding original text.}'
                if unit['deletion_only'] and not variants:
                    proposed = r'\emph{Sentence/item deleted. Remaining context continues below.}'
                # Keep changed floats next to their counterpart in this derived PDF.
                float_pattern = r'\\begin\{(figure|table)\}(?:\[[^\]]*\])?'
                sections = [(choice, re.sub(float_pattern, lambda m: '\\begin{' + m[1] + '}[H]', fragment))
                            for choice, fragment in sections or [(None, proposed)]]
                old_marked = re.sub(float_pattern, lambda m: '\\begin{' + m[1] + '}[H]', old_marked)
                questions = [q for id__ in unit['ids'] for q in review.state['edits'][id__].get('questions', [])]
                review.question_links(questions)
                question_ids = list(dict.fromkeys(q['id'] for q in questions))
                escaped = lambda text: re.sub(r'[\\{}$&#_%^~]', lambda m: {
                    '\\': r'\textbackslash{}', '{': r'\{', '}': r'\}', '$': r'\$', '&': r'\&', '#': r'\#',
                    '_': r'\_', '%': r'\%', '^': r'\textasciicircum{}', '~': r'\textasciitilde{}'}[m[0]], text)
                association = ', '.join(map(escaped, question_ids)) if question_ids else 'No linked question'
                type_label = (r'\P{} ' if unit['paragraph_start'] else '') + unit['change_type']
                selected_label = inputs['items'][unit.get('variant_id', unit['ids'][0])]['option']
                multiple = len(unit['ids']) > 1
                option_label = ' / ' + ','.join(o['label'] for o in variants) + ' (original vs ' + selected_label + ')' if variants else ' / ' + ', '.join(
                    (id__ + ':' if multiple else '') + inputs['items'][id__]['option'] for id__ in unit['ids'])
                option_label += ' / ' + ', '.join((id__ + ':' if multiple else '') + 'v' + str(review.state['edits'][id__].get('generation', len(review.state['edits'][id__]['versions']))) for id__ in unit['ids'])
                title = (r'\mbox{\textbf{[' + label + r']}}\enspace{\footnotesize ' + option_label
                         + ' | ' + type_label + ' | ' + association + '}')
                layout.comparison(unit['ids'], title, old_marked, sections, wrapper)
                shown.extend(unit['ids'])
        layout.write(original[cursor:])
        reviewed = ''.join(layout.parts)
        write_review_file(source_dir / rel, reviewed.encode('utf-8'), previous / 'source' / working / rel if previous else None)
    if header is None and not overlay and id_ and not refresh_accepted and not source_only and not any(Path(inputs['items'][item_id]['file']) in excerpt_files for item_id in located):
        raise ValueError('没有可预览的待审正文修改。')
    reviewed_main = (source_dir / relative).read_bytes().decode('utf-8')
    reviewed_header, _, reviewed_body = reviewed_main.partition(r'\begin{document}')
    derived = source_dir / relative.parent / '__codex_inline_review__.tex'
    derived_text = ('\\PassOptionsToPackage{normalem}{ulem}\n' + header + preview_macros + '\\begin{document}' + with_legend(reviewed_body, preview_legend)) if header else reviewed_main
    if excerpt_files:
        root_override = r'\TSExcerptRoot{' + '../' * (len(relative.parent.parts) + 1) + '}\n'
        derived_text = derived_text.replace(r'\begin{document}', root_override + r'\begin{document}', 1)
    if relative in layouts:
        layouts[relative].rebase(reviewed_header, derived_text.partition(r'\begin{document}')[0],
                                 reviewed_body, preview_legend if header else '')
    write_review_file(derived, derived_text.encode('utf-8'),
                      previous / derived.relative_to(out) if previous else None)
    pdf_dir = out / 'pdf'; pdf_dir.mkdir()
    seed_compiler_cache(seed, out)
    # A fresh generation needs fresh SyncTeX paths. -gt requests one
    # TeX pass, not forced BibTeX/all rules; latexmk still settles real changes.
    context.update(stage='LaTeX 编译', file=relative.as_posix(), id='不涉及' if source_only else ','.join(located) or id_)
    assert_request()
    command([latexmk, '-pdf', '-gt', '-synctex=1', '-interaction=nonstopmode', '-file-line-error', '-jobname=review',
             '-outdir=' + str(pdf_dir), str(derived)], derived.parent, out / 'compile',
            **({'cancel':assert_request, 'background':True} if warm else {'cancel':assert_request} if request_file else {}),
            **({'on_started': start_alternatives} if prepare else {}))
    pdf = pdf_dir / 'review.pdf'
    if not pdf.is_file():
        raise ValueError('编译没有生成完整审核 PDF。')
    # A chosen root must actually include the selected target; a reply is not part of the manuscript PDF.
    recorder = (pdf_dir / 'review.fls').read_text(encoding='utf-8', errors='replace')
    included, dependencies = {relative}, {}
    if external_excerpts:
        compiled = (pdf_dir / 'review.log').read_text(encoding='utf-8', errors='replace')
        used = set(re.findall(r'(?m)^TEXSCHOLAR-EXCERPT:([0-9a-f-]+)$', compiled))
        included.update(rel for rel, blocks in external_excerpt_blocks.items() if used.intersection(blocks))
    tracked_files = scope | bibliography
    for row in recorder.splitlines():
        if row.startswith('INPUT '):
            p = Path(row[6:])
            p = p if p.is_absolute() else derived.parent / p
            p = p.resolve()
            if p.is_relative_to(source_dir) and p.relative_to(source_dir) in files:
                tracked_files.add(p.relative_to(source_dir))
            if p.is_relative_to(snapshot) and p.relative_to(snapshot) in excerpt_files:
                included.add(p.relative_to(snapshot))
            if not p.is_relative_to(out) and p.is_file():
                stat = p.stat()
                dependencies[str(p)] = [stat.st_mtime_ns, stat.st_size]
    # The recorder includes file-existence probes, including chapters excluded
    # by \includeonly. SyncTeX lists the sources actually entered by TeX.
    rendered_inputs = {derived if rel == relative else source_dir / rel for rel in layouts}
    sync_inputs, positions = {}, {}
    with gzip.open(pdf_dir / 'review.synctex.gz', 'rt', encoding='utf-8') as stream:
        for row in stream:
            if not row.startswith('Input:'):
                if sync_inputs and len(row) > 1 and row[1].isdigit():
                    tag, _, record = row[1:].partition(',')
                    if tag in sync_inputs:
                        number = record.partition(':')[0].partition(',')[0]
                        if number.isdigit():
                            sync_inputs[tag].add(int(number))
                continue
            _, tag, name = row.rstrip('\r\n').split(':', 2)
            p = Path(name)
            p = (p if p.is_absolute() else derived.parent / p).resolve()
            if p.is_relative_to(source_dir):
                included.add(p.relative_to(source_dir))
            if p in rendered_inputs or (layouts and p.is_relative_to(pdf_dir) and p.is_file()):
                sync_inputs[tag] = positions.setdefault(p, set())
    captured = {}
    for path, numbers in positions.items():
        if numbers and path.is_relative_to(pdf_dir):
            lines = path.read_bytes().decode('utf-8-sig', errors='surrogateescape').splitlines()
            captured[str(path)] = ([row.rstrip(' \t') for row in lines], numbers)
    if Path(data['edit']['file']) not in included:
        raise ValueError('所选主文档没有包含该修改所在文件；请选择实际所属的手稿或回复信主文档。')
    shown = [id__ for id__ in dict.fromkeys(shown) if Path(review.state['edits'][id__]['file']) in included]
    inputs['files'] = file_versions(tracked_files)
    context.update(stage='结果协调')
    assert_current()
    pdf_raw = pdf.read_bytes()
    pdf = visible
    targets, reverse, option_targets, marks = {}, {}, {}, []
    projected_sources = []
    for rel in included:
        # The recorder also lists binary figures and fonts.
        if rel.suffix.lower() != '.tex' or rel not in files:
            continue
        tex = derived if rel == relative else source_dir / rel
        if not tex.is_file():
            continue
        content = tex.read_bytes().decode('utf-8')
        if overlay:
            projected_sources.append(content.replace('\r\n', '\n'))
        original = files[rel].decode('utf-8-sig')
        source_for_offsets = original if review.sidecar else body(original)
        if rel.as_posix() not in chapters.files:
            chapters.update(rel.as_posix(), source_for_offsets)
        anchors = {edit['id']: chapters.line_at(rel.as_posix(), edit['live_start']) for edit in grouped.get(rel, [])}
        layout_ranges = layouts[rel].ranges if rel in layouts else ()
        ranges = [(a, b, min(anchors[i] for i in ids)) for a, b, ids, _ in layout_ranges]
        if overlay and rel in projection_lines:
            numbers = projection_lines[rel]
            if rel == relative and excerpt_files:
                numbers.insert(line_breaks(reviewed_header), numbers[line_breaks(reviewed_header)])
            mapping = {'source_digest': digest(source_for_offsets.replace('\r\n', '\n').encode('utf-8')), 'lines': numbers}
        else:
            mapping = reverse_source_map(original, content, ranges, review.sidecar)
        review_lines = {}
        rows = content.splitlines()
        for first, stop, ids, options in layout_ranges:
            active = compare_id if compare_id in ids else ids[0]
            replay = None if overlay and (active in boundaries or first in positions.get(tex, ())) else replayed_comparison(
                [row.rstrip(' \t') for row in rows[first-1:stop-1]], captured)
            file, start = replay or (str(tex), first)
            if replay and file not in reverse:
                reverse[file] = {'file': str(review.repo / rel), 'source_digest': mapping['source_digest'],
                                 'lines': [None] * len(captured[file][0]), 'review_lines': {}, 'generated': True}
            if replay and reverse[file]['file'] != str(review.repo / rel):
                raise ValueError('模板中间文件对应多份源文件，无法唯一定位。')
            # SyncTeX will otherwise silently return a nearby line, possibly
            # from another page, for a block the template moved or discarded.
            recorded = positions.get(Path(file), set())
            # An empty side has no glyphs. Anchor only its margin badge
            # to the next recorded line (previous at EOF), never paint that line.
            if active in boundaries and recorded:
                start = min((n for n in recorded if n >= first), default=max(recorded))
            target_line = next((n for n in range(start, start + stop - first) if n in recorded), None) if overlay else start
            if target_line in recorded:
                for item_id in ids:
                    targets.setdefault(item_id, {'file': file, 'line': target_line})
                    if overlay:
                        marks.append({'id': item_id, 'file': file, 'start': start, 'end': start + stop - first,
                                      'deleted': item_id in boundaries and side == 'after',
                                      'inserted': item_id in boundaries and side == 'before'})
            item = inputs['items'][active]
            option = item['option']
            for offset in range(stop - first):
                if offset in options:
                    option = options[offset]
                    if start + offset in recorded:
                        option_targets.setdefault(active, {}).setdefault(option, {'file': file, 'line': start + offset})
                entry = {'id': active, 'version': item['version'], 'option': option}
                if not overlay:
                    review_lines[str(first + offset)] = entry
                if replay:
                    reverse[file]['lines'][start + offset - 1] = mapping['lines'][first + offset - 1]
                    if not overlay:
                        reverse[file]['review_lines'][str(start + offset)] = entry
        reverse[str(tex)] = {'file': str(review.repo / rel), 'review_lines': review_lines, **mapping}
    sync_raw = (pdf_dir / 'review.synctex.gz').read_bytes()
    nav = {'pdf': str(pdf), 'document': str(document), 'state': review.state_rel, 'pdf_digest': digest(pdf_raw), 'synctex_digest': digest(sync_raw),
           'session': review.state.get('session'), 'comparison': str(out / 'comparison.json'),
           'reverse': reverse, 'compiled_pdf': str(pdf_dir / 'review.pdf'), 'targets': targets,
           'versions': {id__: review.state['edits'][id__]['versions'][-1] for id__ in shown},
           'options': {id__: inputs['items'][id__]['option'] for id__ in shown}, 'compare_id': compare_id, 'option_targets': option_targets}
    nav['conflicts'] = inputs['conflicts']
    if overlay:
        nav['repo'] = str(review.repo)
        nav['marks'] = marks
        nav['anchorText'] = 'original' if side == 'before' else 'revised'
        nav['quotes'] = {i: inputs['items'][i]['payload'][side] for i in shown}
        if compare_id in targets:
            options = inputs['items'][compare_id]['payload']['comparison_options']
            option_targets[compare_id] = {v['label']: targets[compare_id] for v in options}
    result = {'pdf': str(pdf), 'navigation': str(navigation), 'output': str(out), 'id': id_, 'version': version, 'kind': kind, 'shown_ids': shown,
              'reused_fragments': reused_fragments, 'reused_auxiliary': previous is not None, 'diff_command': [latexdiff, *DIFF_OPTIONS],
              'inputs': inputs, 'dependencies': dependencies, 'tracked_files': [p.as_posix() for p in tracked_files],
              'included_files': [p.as_posix() for p in included], 'reused_pdf': False}
    if inputs['conflicts']:
        result['warning'] = 'PDF 已更新；定位冲突项 ' + '、'.join(inputs['conflicts']) + ' 保留当前正文，未展示其候选。'
    unmapped = [i for i in shown if i not in targets]
    if overlay and unmapped:
        # Only literal text unique in the projected source can be checked in the
        # rendered document. Never borrow a SyncTeX line from another paragraph.
        def unique_source(quote):
            if not quote:
                return False
            seen = False
            for text in projected_sources:
                at = text.find(quote)
                if at >= 0:
                    if seen or text.find(quote, at + 1) >= 0:
                        return False
                    seen = True
            return seen
        nav['text_targets'] = [i for i in unmapped if unique_source(nav['quotes'][i].strip().replace('\r\n', '\n'))]
        unmapped = [i for i in unmapped if i not in nav['text_targets']]
    if unmapped:
        warning = '没有可核对的 SyncTeX 位置或唯一原文，已停用这些候选的跳转：' + '、'.join(unmapped)
        result['warning'] = '\n'.join(filter(None, (result.get('warning'), warning)))
    if overlay:
        raw = json.dumps({'nav': nav, 'chapters': chunks}, ensure_ascii=False).encode('utf-8')
        result['variant_digest'] = digest(raw)
        result['reused_chapters'] = reused_chapters
    if not warm:
        publish(nav, pdf_raw, sync_raw)
    else:
        assert_request()
    # Readers in a sibling build must see a complete manifest or the building marker.
    manifest = out / 'comparison.tmp'
    manifest.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(manifest, out / 'comparison.json')
    if overlay:
        (out / 'variant.json').write_bytes(raw)
    if publish_lock is None:
        try:
            result['removed_cache'] = prune_build_cache(review, parent, document)
        except (ValueError, OSError) as error:
            result['warning'] = 'PDF 已更新；旧编译缓存清理停止：' + str(error)
    return result


def preview_batch(repo, state, jobs, git, latexdiff, latexmk, style=None, choices=None, overlay=False, prepare=None):
    """Keep the existing cache lock while isolated generations compile concurrently."""
    repo = Path(repo).resolve(strict=True)
    publish_lock = Lock()
    snapshot_lock = Lock()
    captured, capture_error = None, None
    def batch_files():
        nonlocal captured, capture_error
        with snapshot_lock:
            if capture_error is not None:
                raise capture_error
            if captured is None:
                try:
                    captured = snapshot_assets(repo)
                except (ValueError, OSError) as error:
                    capture_error = error
                    raise
            return captured
    def run(job):
        started = time.monotonic()
        try:
            result = preview(repo, state, job['document'], job.get('id', ''), job.get('version', ''),
                             git, latexdiff, latexmk, style=style, choices=choices,
                             source_only=job['source_only'], publish_lock=publish_lock, frozen_files=batch_files, overlay=overlay,
                             prepare=prepare if job is priority else None)
            return {'document': job['document'], 'source_only': job['source_only'], 'result': result, 'started': started, 'finished': time.monotonic()}
        except (ValueError, OSError) as error:
            return {'document': job['document'], 'source_only': job['source_only'], 'error': str(error), 'started': started, 'finished': time.monotonic()}
    groups, results, keys = {}, [None] * len(jobs), set()
    for index, job in enumerate(jobs):
        try:
            document = Path(job['document']).resolve(strict=True)
            if not document.is_relative_to(repo):
                raise ValueError('PDF 文档越出论文目录。')
            key = (document, job['source_only'])
            if key in keys:
                raise ValueError('PDF 批次包含重复目标。')
            keys.add(key)
            parent = document.parent / '.latex-build' / 'review-diff'
            groups.setdefault(parent, []).append((index, job, document))
        except (ValueError, OSError) as error:
            results[index] = {'document':job['document'], 'source_only':job['source_only'], 'error':str(error)}
    priority = next((job for job in jobs if prepare and not job['source_only'] and job.get('id') == prepare.id), None)

    def run_group(entry):
        parent, group = entry
        try:
            for component in (parent.parent, parent, parent / 'current'):
                if component.is_symlink() or component.is_junction():
                    raise ValueError('审核 PDF 输出目录不能是链接。')
            parent.mkdir(parents=True, exist_ok=True)
            if not parent.resolve(strict=True).is_relative_to(repo):
                raise ValueError('审核 PDF 输出越出论文目录。')
            retained = next((doc for _, job, doc in group if job is priority), None)
            if retained:
                prepare.reserve(parent, retained, FormalSource(repo, state, git))
            with (nullcontext() if retained else writer_lock_at(parent)):
                with ThreadPoolExecutor(max_workers=len(group)) as pool:
                    rows = list(pool.map(run, (job for _, job, _ in group)))
                if not retained and all('result' in row for row in rows):
                    try:
                        prune_build_cache(FormalSource(repo, state, git), parent, group[0][2])
                    except (ValueError, OSError) as error:
                        for row in rows:
                            row['warning'] = 'PDF 已更新；旧编译缓存清理停止：' + str(error)
                return [(item[0], row) for item, row in zip(group, rows)]
        except (ValueError, OSError) as error:
            return [(index, {'document':job['document'], 'source_only':job['source_only'], 'error':str(error)})
                    for index, job, _ in group]
    with ThreadPoolExecutor(max_workers=len(groups) or 1) as pool:
        for group in pool.map(run_group, groups.items()):
            for index, result in group:
                results[index] = result
    return results


class ParallelOptions:
    """Keep the PDF cache lease until the last isolated compiler exits, never the review writer."""

    def __init__(self, item, stack, cancelled):
        self.id = item
        self.stack = stack
        self.cancelled = cancelled
        self.cache = None
        self.futures = []

    def reserve(self, parent, document, review):
        self.stack.enter_context(writer_lock_at(parent))
        self.cache = (review, parent, document)
        prune_build_cache(*self.cache)

    def start(self, options, selected, choices, repo, state, document, item, version, git, latexdiff, latexmk,
              style, compare_id, files, publish_lock):
        def check():
            if self.cancelled.is_set():
                raise ValueError('已停止后台预生成。')

        def build(label):
            check()
            selection = {**choices, item: {'version': version, 'option': label}}
            result = preview(repo, state, document, item, version, git, latexdiff, latexmk,
                             style=style, choices=selection, compare_id=compare_id, publish_lock=publish_lock,
                             frozen_files=lambda: files, overlay=True, warm=check)
            return {'option': label, 'output': result['output'], 'reused': result['reused_pdf']}

        if self.cancelled.is_set():
            return
        pool = self.stack.enter_context(ThreadPoolExecutor(max_workers=2))
        self.stack.callback(self.cancelled.set)
        self.futures = [(o['label'], pool.submit(build, o['label'])) for o in options if o['label'] != selected]

    def finish(self):
        results = []
        for label, task in self.futures:
            try:
                results.append(task.result())
            except (ValueError, OSError) as error:
                results.append({'option': label, 'error': str(error)})
        if self.cache:
            prune_build_cache(*self.cache)
        return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['repo', 'state', 'git', 'latexdiff', 'latexmk']:
        parser.add_argument('--' + name, required=True)
    for name in ['document', 'id', 'version']:
        parser.add_argument('--' + name)
    parser.add_argument('--style', help='Display-only JSON preferences')
    parser.add_argument('--refresh-accepted', action='store_true', help='Refresh an existing preview after explicit author acceptance')
    parser.add_argument('--choices', type=json.loads)
    parser.add_argument('--compare-id')
    parser.add_argument('--request-file')
    parser.add_argument('--request-token')
    parser.add_argument('--wait-publication', action='store_true', default=True)
    parser.add_argument('--source-only', action='store_true', help='Compile formal source without applying or locating review candidates')
    parser.add_argument('--batch', action='store_true', help='Read isolated document/purpose jobs and choices from standard input')
    parser.add_argument('--overlay', action='store_true', help='Keep review labels out of TeX and publish SyncTeX ranges')
    parser.add_argument('--warm', action='store_true', help='Prepare a sidebar choice without publishing it')
    parser.add_argument('--prepare', help='Prepare alternatives for this review item alongside the primary build')
    parser.add_argument('--overlay-original', dest='overlay', action='store_const', const='original',
                        help='Show the original text beneath the review layer')
    args = vars(parser.parse_args())
    batch = args.pop('batch')
    warm = args.pop('warm')
    priority = args.pop('prepare')
    args['id_'] = args.pop('id')
    try:
        if warm or priority:
            if args['source_only'] or args['overlay'] is not True or (warm and (priority or batch or args['request_file'])):
                parser.error('preparation requires a revised review PDF')
            if priority and not batch and priority != args['id_']:
                parser.error('preparation requires the current item')
            packet = json.loads(sys.stdin.buffer.readline())
            cancelled = Event()

            def watch_editor():
                os.read(sys.stdin.fileno(), 1)
                cancelled.set()
            Thread(target=watch_editor, daemon=True).start()
            if warm:
                if os.name != 'nt':
                    os.nice(10)
                args['choices'] = packet

                def check_warm():
                    if cancelled.is_set():
                        raise ValueError('已停止后台预生成。')
                args['warm'] = check_warm
        elif batch:
            packet = json.load(sys.stdin)
        with ExitStack() as stack:
            prepare = ParallelOptions(priority, stack, cancelled) if priority else None
            if batch:
                result = preview_batch(args['repo'], args['state'], packet['jobs'], args['git'], args['latexdiff'],
                                       args['latexmk'], args['style'], packet.get('choices'), args['overlay'], prepare)
            else:
                if not all(args[name] for name in ('document', 'id_', 'version')):
                    parser.error('single preview requires --document, --id and --version')
                result = preview(**args, prepare=prepare)
            # The foreground result is complete and visible before either speculative job has to finish.
            print(json.dumps(result, ensure_ascii=False), flush=True)
            if prepare:
                print(json.dumps(prepare.finish(), ensure_ascii=False))
    except (ValueError, OSError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
        sys.exit(2)
