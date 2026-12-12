"""Resolve explicit source-block excerpts from the current paper sources."""
import re
from pathlib import Path, PurePosixPath

from review_blocks import MARKER, index

UUID = r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
REFERENCE = re.compile(r'\\TSExcerpt\s*\{([^{}\r\n]+)\}\s*\{(' + UUID + r')\}')
VERBATIM = {'verbatim', 'verbatim*', 'lstlisting', 'minted'}
REFERENCE_OR_LITERAL = re.compile(r'\\(?:TSExcerpt|verb|begin\{(?:' +
                                  '|'.join(re.escape(name) for name in sorted(VERBATIM)) + r')\})')


def safe_source(name):
    path = PurePosixPath(name)
    if (not name or path.is_absolute() or path.as_posix() != name or path.suffix != '.tex'
            or any(part in ('', '.', '..') or part.endswith((' ', '.')) or ':' in part for part in path.parts)
            or any(ord(ch) < 32 or ch in '\\{}%#^~' for ch in name)):
        raise ValueError('摘录来源路径无效：' + name)
    return name


def commands(text):
    """Yield executable control sequences, excluding comments and verbatim."""
    pos = 0
    while pos < len(text):
        if text[pos] == '%':
            end = text.find('\n', pos)
            pos = len(text) if end < 0 else end + 1
        elif text[pos] == '\\':
            match = re.match(r'\\(begin)\{([^{}]+)\}', text[pos:])
            if match and match[2] in VERBATIM:
                end = text.find(r'\end{' + match[2] + '}', pos + match.end())
                if end < 0:
                    raise ValueError('摘录所在源码的 verbatim 环境未闭合。')
                pos = end + len(r'\end{' + match[2] + '}')
                continue
            verb = re.match(r'\\verb\*?([^A-Za-z\s])', text[pos:])
            if verb:
                end = text.find(verb[1], pos + verb.end())
                if end < 0 or '\n' in text[pos:end]:
                    raise ValueError('摘录所在源码的 verb 未闭合。')
                pos = end + 1
                continue
            command = re.match(r'\\(?:[A-Za-z@]+|.)', text[pos:])
            if command:
                yield pos, command.group()
            pos += len(command.group()) if command else 1
        else:
            pos += 1

def references(text):
    # The lexer also diagnoses unfinished verbatim regions in sources without excerpts.
    if not REFERENCE_OR_LITERAL.search(text):
        return []
    rows = []
    for pos, command in commands(text):
        if command != r'\TSExcerpt':
            continue
        ref = REFERENCE.match(text, pos)
        if not ref:
            raise ValueError('摘录引用格式损坏，位置：' + str(pos))
        rows.append({'start': pos, 'end': ref.end(), 'file': safe_source(ref[1]), 'block_id': ref[2],
                     'reference': ref.group()})
    return rows


# Local groups retain the excerpt's counter/label semantics without a package,
# external identity, source path or review state in the exported document.
EXCERPT_BEGIN = r'''\begingroup\makeatletter
\def\excerptrestore{}\def\excerptpage{page}%
\def\@elt#1{\def\excerptname{#1}\ifx\excerptname\excerptpage\else
\edef\excerptrestore{\unexpanded\expandafter{\excerptrestore}\noexpand\setcounter{#1}{\number\csname c@#1\endcsname}}\fi}%
\cl@@ckpt
\let\label\@gobble
\def\addcontentsline#1#2#3{}%
\def\hyper@anchorstart#1{}\def\hyper@anchorend{}%
'''
EXCERPT_END = '\\excerptrestore\\endgroup'

# Version identity for the previous shipped support resource (normalize EOLs).
def shipped_support(raw):
    import hashlib
    current = Path(__file__).with_name('texscholar-excerpt.sty').read_bytes()
    return raw.replace(b'\r\n', b'\n') == current.replace(b'\r\n', b'\n') or hashlib.sha256(
        raw.replace(b'\r\n', b'\n')).hexdigest() == '1b3a0cf9e7e844f58f773fe71770a35180603496ea3686b767b4105b93a423b5'


def standalone(text, read, locate=None):
    """Expand current excerpts and remove their package wiring in a source copy."""
    edits = [(row['start'], row['end'], EXCERPT_BEGIN + row['content'] +
              ('\n' if not row['content'].endswith('\n') else '') + EXCERPT_END)
             for row in resolve(text, read, locate)]
    for pos, command in commands(text):
        if command in (r'\usepackage', r'\RequirePackage'):
            match = re.match(r'\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}', text[pos:])
            if match and 'texscholar-excerpt' in [item.strip() for item in match[1].split(',')]:
                others = [item for item in match[1].split(',') if item.strip() != 'texscholar-excerpt']
                replacement = match.group()[:match.start(1)] + ','.join(others) + '}' if others else ''
                edits.append((pos, pos + match.end(), replacement))
        elif command == r'\TSExcerptRoot':
            match = re.match(r'\\TSExcerptRoot\s*\{[^{}]*\}', text[pos:])
            if not match:
                raise ValueError('摘录项目根设置损坏。')
            edits.append((pos, pos + match.end(), ''))
    for start, end, replacement in sorted(edits, reverse=True):
        text = text[:start] + replacement + text[end:]
    return text


def resolve(text, read, locate=None):
    """Resolve references from a caller-owned source snapshot or locator."""
    result = []
    for ref in references(text):
        try:
            source = read(ref['file'])
            block = (locate(ref['file'], source, ref['block_id']) if locate else None)
            if block is False:
                raise ValueError('外置审核块无法唯一定位')
            if block is None:
                block = index(source)[ref['block_id']]
            content = block.get('content')
            if content is None:
                content = MARKER.sub('', source[block['start']:block['end']])
            if references(content):
                raise ValueError('正文块不能嵌套动态摘录。')
        except (KeyError, ValueError, OSError) as error:
            raise ValueError('摘录来源无效 ' + ref['file'] + ' #' + ref['block_id'] + '：' + str(error)) from error
        result.append({**ref, 'content': content, 'kind': block['kind']})
    return result


def protect(text, start, end, replacement, spans=None):
    """Keep every reference slot unchanged when editing surrounding prose."""
    from review_blocks import changes
    if spans is None:
        spans = [(r['start'], r['end']) for r in references(text)]
    if any(max(start, a) < min(end, b) and not (start <= a and b <= end) or
           start == end and a < start < b for a, b in spans):
        raise ValueError('编辑范围不能切断摘录引用。')
    inside = [(a,b) for a,b in spans if start <= a and b <= end]
    if [row['reference'] for row in references(replacement)] != [text[a:b] for a,b in inside]:
        raise ValueError('解释编辑不能创建、删除或修改摘录引用；请使用摘录入口。')
    if not inside:
        return
    for a, b, _ in changes(text[start:end], replacement):
        for lo, hi in inside:
            x, y = lo - start, hi - start
            if max(a, x) < min(b, y) or a == b and x < a < y:
                raise ValueError('解释编辑不能改动摘录引用槽。')


def prepare_build(document):
    """Refresh one disposable excerpt file before the ordinary Workshop build."""
    from pathlib import Path
    from review_archive import list_sources, plain_file
    from review_pdf import source_graph
    from source_review import Review, Conflict, read_snapshot_bytes
    document = Path(document).resolve()
    if not document.suffix:
        document = document.with_suffix('.tex')
    root = next((parent for parent in document.parents if (parent / '.codex-review/state.json').is_file()), None)
    if root is None:
        return
    sources = {Path(row['file']): plain_file(root, row['file']).read_bytes()
               for row in list_sources(root) if row['file'].endswith('.tex')}
    scope = source_graph(document.relative_to(root), sources)
    if not any(references(sources[name].decode('utf-8-sig')) for name in scope):
        return
    review = Review(root, '.codex-review/state.json')
    review.assert_ready()
    read = lambda name: sources[Path(name)].decode('utf-8-sig')
    for name in scope:
        resolve(read(name), read, review.locate_excerpt_block)
    blocks = []
    for identity, entry in review.state.get('blocks', {}).items():
        if not entry.get('external'):
            continue
        try:
            row = review.locate_excerpt_block(entry['file'], read(entry['file']), identity)
            if not row:
                raise ValueError('Unresolved external block')
            content = read(entry['file'])[row['start']:row['end']]
        except (ValueError, KeyError):
            # An unrelated conflict stays local; using this block must fail visibly.
            content = r'\PackageError{texscholar}{External excerpt needs reassociation}{}'
        content = MARKER.sub('', content)
        kind = 'paragraph' if entry['kind'] == 'group' else entry['kind']
        blocks.append('% TS-BLOCK-BEGIN id=' + identity + ' kind=' + kind + '\n' +
                      content + ('' if content.endswith('\n') else '\n') + '% TS-BLOCK-END id=' + identity + '\n')
    support = Path(__file__).with_name('texscholar-excerpt.sty').read_bytes()
    styles = {}
    for folder in {name.parent for name in scope}:
        name = (folder / 'texscholar-excerpt.sty').as_posix()
        file = plain_file(root, name, missing=True)
        if file:
            styles[name] = file.read_bytes()
    for name, raw in styles.items():
        if not shipped_support(raw):
            raise Conflict('摘录支持文件含人工修改，请先核对：' + name)
    # Compilation itself never holds this lock. Only publish a current maintenance copy.
    with review.writer_lock():
        if read_snapshot_bytes(review.state_path) != review.raw or any(plain_file(root, name.as_posix()).read_bytes() != raw for name, raw in sources.items()):
            raise Conflict('源码或审核状态在编译准备期间变化，请重新编译。')
        for name, raw in styles.items():
            path = plain_file(root, name)
            if path.read_bytes() != raw:
                raise Conflict('摘录支持文件在准备期间变化：' + name)
            if raw != support:
                Review.write(path, support)
        target = root / '.codex-review/excerpts.tex'
        if target.is_symlink() or target.is_junction():
            raise Conflict('摘录维护副本不能是链接。')
        payload = ''.join(blocks).encode('utf-8')
        if not target.exists() or target.read_bytes() != payload:
            Review.write(target, payload)


if __name__ == '__main__':
    import argparse
    import subprocess
    import sys
    from source_review import Conflict
    parser = argparse.ArgumentParser(description='Prepare current excerpts, then run the configured compiler.')
    parser.add_argument('--latexmk', required=True)
    parser.add_argument('--document', required=True)
    parser.add_argument('args', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    try:
        prepare_build(args.document)
        sys.exit(subprocess.run([args.latexmk, *(args.args[1:] if args.args[:1] == ['--'] else args.args)]).returncode)
    except (Conflict, OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(2)
