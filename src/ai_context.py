"""Read-only source scopes and comment roles for AI; never editing boundaries."""
import re
from source_review import BEGIN, END, Conflict, body, locate, locate_question, split_state
from review_pdf import _command, _environment_end, group_end, heading_end, skip_space


class SectionSelectionConflict(Conflict):
    def __init__(self, heading, available):
        super().__init__('Section selector is missing, ambiguous or inactive; choose an exact active heading from available_sections')
        self.heading, self.available, self.file = heading, available, None


def paragraph_context(text, start, end):
    gaps = list(re.finditer(r'\r?\n[ \t]*\r?\n', text))
    left = [gap.end() for gap in gaps if gap.end() <= start]
    right = [gap.start() for gap in gaps if gap.start() >= end]
    return left[-2] if len(left) > 1 else 0, right[1] if len(right) > 1 else len(text)


def definition_end(text, name, end):
    if name in {'newcommand', 'renewcommand', 'providecommand', 'DeclareRobustCommand', 'NewDocumentCommand', 'RenewDocumentCommand', 'ProvideDocumentCommand', 'DeclareDocumentCommand', 'def', 'gdef', 'edef', 'xdef'}:
        at = skip_space(text, end)
        if at < len(text) and text[at] == '{': at = group_end(text, at)
        elif at < len(text) and text[at] == '\\': _, at = _command(text, at)
        at = skip_space(text, at)
        if name.endswith('def'):
            while at < len(text) and text[at] != '{': at += 1
        else:
            while at < len(text) and text[at] == '[': at = skip_space(text, group_end(text, at, '[', ']'))
            if name.endswith('DocumentCommand') and at < len(text) and text[at] == '{': at = skip_space(text, group_end(text, at))
        if at < len(text) and text[at] == '{': return group_end(text, at)
        if at < len(text) and text[at] == '\\': return _command(text, at)[1]
        if at < len(text): return at + 1
    elif name == 'let':
        at = skip_space(text, end)
        if at < len(text) and text[at] == '\\':
            _, at = _command(text, at); at = skip_space(text, at)
            if at < len(text) and text[at] == '=': at = skip_space(text, at + 1)
            if at < len(text) and text[at] == '\\': return _command(text, at)[1]
    return end


def section_headings(text):
    """Return active heading positions and levels, excluding comments and literals."""
    levels = {name: i for i, name in enumerate(('part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'))}
    headings, cursor = [], 0
    while cursor < len(text):
        char = text[cursor]
        if char == '%':
            end = text.find('\n', cursor)
            cursor = len(text) if end < 0 else end + 1
            continue
        if char == '\\':
            literal = re.match(r'\\begin\{(verbatim\*?|lstlisting|minted|comment)\}', text[cursor:])
            if literal:
                if literal[1] == 'comment':
                    end = text.find(r'\end{comment}', cursor + literal.end())
                    cursor = len(text) if end < 0 else end + len(r'\end{comment}')
                else:
                    cursor = _environment_end(text, cursor)
                continue
            token, end = _command(text, cursor)
            name = token[1:].rstrip('*')
            definition_stop = definition_end(text, name, end)
            if definition_stop != end:
                cursor = definition_stop
                continue
            if name in levels:
                try: heading_stop = heading_end(text, cursor)
                except Conflict: pass
                else:
                    headings.append((cursor, levels[name]))
                    cursor = heading_stop
                    continue
            cursor = end
            continue
        cursor += 1
    return headings


def section_span(text, heading, left='', right='', include_subsections=True, chapter_index=None, file=''):
    """Exact literal heading command; nested titles, comments and verbatim are preserved."""
    indexed = chapter_index.update(file, text) if chapter_index is not None else None
    headings = [(row['start'], row['level']) for row in indexed['headings']] if indexed else section_headings(text)
    available = [{'section': text[at:heading_end(text, at)], 'start': at} for at, _ in headings]
    try:
        start, selected_end = locate(text, heading, left, right)
    except Conflict as error:
        raise SectionSelectionConflict(heading, available) from error
    if start not in {at for at, _ in headings} or selected_end != heading_end(text, start):
        raise SectionSelectionConflict(heading, available)
    if heading_end(heading, 0) != len(heading):
        raise Conflict('section must contain exactly one complete heading command')
    level = next(level for at, level in headings if at == start)
    if indexed:
        row = next(row for row in indexed['headings'] if row['start'] == start)
        end = row['end']
        if not include_subsections:
            end = next((at for at, _ in headings if selected_end <= at < end), end)
        return start, end
    from reference_context import commands
    document_end = next((at for token, at, end in commands(text) if at >= selected_end and token == r'\end' and re.match(r'\s*\{document\}', text[end:])), len(text))
    end = next((at for at, other in headings if selected_end <= at < document_end and (other <= level or not include_subsections)), document_end)
    return start, end


def source_scope(text, spec, chapter_index=None):
    if ('quote' in spec) == ('section' in spec):
        raise Conflict('Each scope needs exactly one quote or section selector')
    if 'section' in spec:
        try:
            start, end = section_span(text, spec['section'], spec.get('left', ''), spec.get('right', ''), spec.get('include_subsections', True), chapter_index, spec['file'])
        except SectionSelectionConflict as error:
            error.file = spec['file']
            raise
        return (start, end), paragraph_context(text, start, end)
    if 'question_id' in spec:
        if not spec['question_id'].strip() or not spec['quote'] or 'left' in spec or 'right' in spec:
            raise Conflict('Question scope requires an exact question ID and quote without anchors')
        start, end = locate_question(text, spec['quote'])
    else:
        start, end = locate(text, spec['quote'], spec.get('left', ''), spec.get('right', ''))
    return (start, end), paragraph_context(text, start, end)


def comment_blocks(text):
    """Keep unknown comments intact; separate adjacent named blocks from their neighbours."""
    literal, cursor = [], 0
    while cursor < len(text):
        if text[cursor] == '%':
            end = text.find('\n', cursor)
            cursor = len(text) if end < 0 else end + 1
        elif text[cursor] == '\\':
            if re.match(r'\\begin\{(?:verbatim\*?|lstlisting|minted)\}', text[cursor:]):
                end = _environment_end(text, cursor)
                literal.append((cursor, end)); cursor = end
            else:
                _, cursor = _command(text, cursor)
        else:
            cursor += 1
    lines = list(re.finditer(r'[^\n]*(?:\n|$)', text))
    start, name = None, None
    for line in lines:
        value = line.group()
        if not value:
            continue
        comment = value.lstrip().startswith('%') and not any(a < line.end() and b > line.start() for a,b in literal)
        marker = re.match(r'\s*%\s*(CODEX-[A-Z-]+?)-(BEGIN|END)\b', value) if comment else None
        if marker and marker[2] == 'BEGIN':
            if start is not None:
                yield start, line.start(), text[start:line.start()]
            start, name = line.start(), marker[1]
        elif comment:
            if start is None:
                start = line.start()
            if marker and marker[2] == 'END' and marker[1] == name:
                yield start, line.end(), text[start:line.end()]
                start, name = None, None
        elif start is not None:
            yield start, line.start(), text[start:line.start()]
            start, name = None, None
    if start is not None:
        yield start, len(text), text[start:]


def comment_context(texts, spans, roles):
    categories = {'global': {}, 'local': {}, 'reference': {}, 'omitted_local': {}}
    templates = {entry['file'] for entry in roles['files'] if 'template' in entry['roles']}
    for file, text in texts.items():
        ranges = spans.get(file, [])
        blocks = list(comment_blocks(text))
        # Loose preamble notes remain author rules; chapter files use their initial comments.
        initial = re.match(r'(?:[ \t]*%[^\n]*(?:\n|$)|\s)*', text).end()
        document = re.search(r'(?m)^[ \t]*\\begin\{document\}', text)
        header_end = document.start() if document else initial
        for start, end, value in blocks:
            if re.search(r'^\s*%\s*CODEX-(?:FILE-ROLES|REVIEW-STATE)-BEGIN\b', value):
                continue
            relevant = any(start < b and end > a for a, b in ranges)
            if file in templates:
                category = 'reference' if relevant else None
            elif start < header_end or re.search(r'^\s*%\s*CODEX-(?:RULES|WRITING-PROFILE)\b', value, re.M):
                category = 'global'
            else:
                category = 'local' if relevant else None
            if category:
                categories[category].setdefault(file, []).append({'start': start, 'end': end, 'text': value})
            else:
                categories['omitted_local'][file] = categories['omitted_local'].get(file, 0) + 1
    return categories


def section_catalog(text, chapter_index=None, file=''):
    """Expose exact, disambiguated selectors for active headings."""
    before, state = '', ''
    if BEGIN in text or END in text:
        before, state, _ = split_state(text)
        text = body(text)
    result = []
    indexed = chapter_index.update(file, text) if chapter_index is not None else None
    headings = [(row['start'], row['level']) for row in indexed['headings']] if indexed else section_headings(text)
    for at, level in headings:
        end = heading_end(text, at)
        heading = text[at:end]
        width = 120
        while True:
            left, right = text[max(0, at-width):at], text[end:end+width]
            try:
                match = locate(text, heading, left, right)
            except Conflict:
                match = None
            if match == (at, end):
                break
            if width >= len(text):
                raise Conflict('Cannot identify the selected heading exactly')
            width = min(len(text), width * 2)
        line = text.count('\n', 0, at) + 1 + (state.count('\n') if state and at >= len(before) else 0)
        result.append({'section':heading, 'left':left, 'right':right, 'level':level, 'line':line})
    return result


if __name__ == '__main__':
    import argparse
    import json
    from pathlib import Path
    from reference_context import source_path
    from source_review import body
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', required=True)
    parser.add_argument('--file', required=True)
    args = parser.parse_args()
    root = Path(args.project).resolve(strict=True)
    path = source_path(root, args.file, {'.tex'})
    print(json.dumps(section_catalog(path.read_bytes().decode('utf-8-sig')), ensure_ascii=False))
