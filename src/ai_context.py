"""Read-only source scopes and comment roles for AI; never editing boundaries."""
import re
from source_review import Conflict, locate, locate_question
from review_pdf import _command, _environment_end, heading_end


class SectionSelectionConflict(Conflict):
    def __init__(self, heading, available):
        super().__init__('Section selector is missing, ambiguous or inactive; choose an exact active heading from available_sections')
        self.heading, self.available, self.file = heading, available, None


def paragraph_context(text, start, end):
    gaps = list(re.finditer(r'\r?\n[ \t]*\r?\n', text))
    left = [gap.end() for gap in gaps if gap.end() <= start]
    right = [gap.start() for gap in gaps if gap.start() >= end]
    return left[-2] if len(left) > 1 else 0, right[1] if len(right) > 1 else len(text)


def section_headings(text):
    """Return active heading positions and levels, excluding comments and literals."""
    levels = {name: i for i, name in enumerate(('part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'))}
    headings, depth, cursor = [], 0, 0
    while cursor < len(text):
        char = text[cursor]
        if char == '%':
            end = text.find('\n', cursor)
            cursor = len(text) if end < 0 else end + 1
            continue
        if char == '\\':
            literal = re.match(r'\\begin\{(verbatim\*?|lstlisting|minted)\}', text[cursor:])
            if literal:
                cursor = _environment_end(text, cursor)
                continue
            token, end = _command(text, cursor)
            name = token[1:].rstrip('*')
            if depth == 0 and name in levels:
                headings.append((cursor, levels[name]))
            cursor = end
            continue
        if char == '{':
            depth += 1
        elif char == '}':
            depth -= 1
        cursor += 1
    return headings


def section_span(text, heading, left='', right='', include_subsections=True):
    """Exact literal heading command; nested titles, comments and verbatim are preserved."""
    headings = section_headings(text)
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
    end = next((at for at, other in headings if at >= selected_end and (other <= level or not include_subsections)), len(text))
    return start, end


def source_scope(text, spec):
    if ('quote' in spec) == ('section' in spec):
        raise Conflict('Each scope needs exactly one quote or section selector')
    if 'section' in spec:
        try:
            start, end = section_span(text, spec['section'], spec.get('left', ''), spec.get('right', ''), spec.get('include_subsections', True))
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


def section_catalog(text):
    """Expose exact, disambiguated selectors for active headings."""
    result = []
    for at, level in section_headings(text):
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
        result.append({'section':heading, 'left':left, 'right':right, 'level':level, 'line':text.count('\n', 0, at)+1})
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
    print(json.dumps(section_catalog(body(path.read_bytes().decode('utf-8-sig'))), ensure_ascii=False))
