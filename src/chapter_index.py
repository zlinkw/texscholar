"""Versioned, in-memory TeX chapter structure for one source snapshot.

Positions are descriptive only.  Review writes still require their existing
source, block and transaction proofs.
"""
from bisect import bisect_left, bisect_right
from pathlib import PurePosixPath
import hashlib
import posixpath
import re


def _include_events(text):
    from ai_context import definition_end
    from review_pdf import _command, _environment_end
    events, cursor = [], 0
    pattern = re.compile(r'\\(input|include|subfile|import|subimport)(?![A-Za-z@])\s*')
    argument = re.compile(r'\{([^{}]*)\}|("[^"\r\n]+"|[^\s{}%]+)')
    while cursor < len(text):
        if text[cursor] == '%':
            end = text.find('\n', cursor)
            cursor = len(text) if end < 0 else end + 1
        elif text[cursor] == '\\':
            literal = re.match(r'\\begin\{(verbatim\*?|lstlisting|minted|comment)\}', text[cursor:])
            if literal:
                if literal[1] == 'comment':
                    end = text.find(r'\end{comment}', cursor + literal.end())
                    cursor = len(text) if end < 0 else end + len(r'\end{comment}')
                else:
                    cursor = _environment_end(text, cursor)
                continue
            token, end = _command(text, cursor)
            if token == r'\endinput':
                break
            stop = definition_end(text, token[1:].rstrip('*'), end)
            if stop != end:
                cursor = stop
                continue
            match = pattern.match(text, cursor)
            if match:
                first = argument.match(text, match.end())
                if first:
                    value = first[1] if first[1] is not None else first[2]
                    stop = first.end()
                    if match[1] in ('import', 'subimport'):
                        while stop < len(text) and text[stop].isspace():
                            stop += 1
                        second = argument.match(text, stop)
                        if not second:
                            cursor = end
                            continue
                        value += second[1] if second[1] is not None else second[2]
                        stop = second.end()
                    value = value.strip()
                    if value.startswith('"') and value.endswith('"'):
                        value = value[1:-1]
                    events.append((cursor, value))
                    cursor = stop
                    continue
            cursor = end
        else:
            cursor += 1
    return events


class ChapterIndex:
    """One current set of file revisions; no source text or edit history."""
    def __init__(self):
        self.files = {}
        self._excerpt_tables = {}

    def _excerpt_table(self, name, text, revision):
        entry = self.files.get(name)
        if entry and entry['revision'] == revision and 'excerpt_slots' in entry:
            return entry['excerpt_slots']
        cached = self._excerpt_tables.get(name)
        if cached and cached[0] == revision:
            return cached[1]
        from review_excerpts import references
        try:
            table = {'spans': [(r['start'], r['end']) for r in references(text)]}
        except ValueError as error:
            # A broken excerpt must still block edits, without hiding the section headings.
            table = {'error': str(error)}
        self._excerpt_tables[name] = (revision, table)
        return table

    def excerpt_spans(self, name, text, revision, start, end):
        table = self._excerpt_table(name, text, revision)
        if 'error' in table:
            raise ValueError(table['error'])
        spans = table['spans']
        first = bisect_right(spans, start, key=lambda span: span[1])
        last = bisect_left(spans, end, key=lambda span: span[0])
        return spans[first:last]

    def update(self, name, text):
        from ai_context import section_headings
        from document_roles import plain_tex
        from reference_context import commands
        from review_pdf import heading_end
        revision = hashlib.sha256(text.encode('utf-8')).hexdigest()
        current = self.files.get(name)
        if current and current['revision'] == revision:
            if 'excerpt_slots' not in current:
                current['excerpt_slots'] = self._excerpt_table(name, text, revision)
            return current
        headings = section_headings(text)
        document_ends = [at for token, at, end in commands(text)
                         if token == r'\end' and re.match(r'\s*\{document\}', text[end:])]
        rows = []
        for index, (start, level) in enumerate(headings):
            stop = heading_end(text,start)
            document_end = next((at for at in document_ends if at >= stop), len(text))
            end = next((at for at, other in headings[index+1:] if at < document_end and other <= level), document_end)
            rows.append({'start':start, 'heading_end':stop, 'end':end,
                         'level':level, 'section':text[start:stop]})
        current = {'revision':revision, 'length':len(text), 'headings':rows,
                   'includes':_include_events(text), 'newlines':[at for at, char in enumerate(text) if char == '\n'],
                   'documentclass':bool(re.search(r'\\documentclass\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}', plain_tex(text))),
                   'blocks':{}, 'excerpt_slots':self._excerpt_table(name, text, revision)}
        self.files[name] = current
        return current

    def remove_missing(self, names):
        for name in self.files.keys() - set(names):
            del self.files[name]
        for name in self._excerpt_tables.keys() - set(names):
            del self._excerpt_tables[name]

    def section_at(self, name, start, end):
        file = self.files[name]
        if not 0 <= start <= end <= file['length']:
            raise ValueError('Chapter span outside source')
        matches = [row for row in file['headings'] if row['start'] <= start and end <= row['end']]
        return max(matches, key=lambda row: row['start']) if matches else None

    def remember_block(self, name, block_id, start, end, row=None, signature=None):
        section = self.section_at(name, start, end)
        self.files[name]['blocks'][block_id] = {'start':start, 'end':end,
                                                 'section_start':section['start'] if section else None,
                                                 'row':row, 'signature':signature}

    def line_at(self, name, offset):
        file = self.files[name]
        if not 0 <= offset <= file['length']:
            raise ValueError('Chapter offset outside source')
        return bisect_right(file['newlines'], offset-1) + 1

    def occurrences(self, root):
        """Resolve each literal inclusion occurrence, retaining its order and path."""
        if root not in self.files:
            raise KeyError(root)
        result, unresolved, sections, stack = [], [], [], []
        root_dir = str(PurePosixPath(root).parent)
        def visit(name, occurrence, ancestors):
            result.append({'file':name, 'occurrence':occurrence, 'parent':stack[-1] if stack else None})
            file = self.files[name]
            events = [(row['start'], 'heading', row) for row in file['headings']]
            events += [(at, 'include', (ordinal, ref)) for ordinal, (at, ref) in enumerate(file['includes'])]
            for at, kind, value in sorted(events, key=lambda event:event[0]):
                if kind == 'heading':
                    while stack and stack[-1]['level'] >= value['level']:
                        stack.pop()
                    node = {'file':name, 'occurrence':occurrence, 'start':at, 'end':value['end'],
                            'level':value['level'], 'parent':stack[-1] if stack else None}
                    sections.append(node)
                    stack.append(node)
                    continue
                ordinal, ref = value
                if re.search(r'[\\#$]', ref) or ref.startswith('/'):
                    unresolved.append({'file':name, 'at':at, 'ref':ref}); continue
                candidate = ref if PurePosixPath(ref).suffix else ref + '.tex'
                choices = {posixpath.normpath(posixpath.join(directory,candidate))
                           for directory in (str(PurePosixPath(name).parent),root_dir)}
                choices = [value for value in choices if value in self.files]
                if len(choices) != 1 or choices[0] in ancestors:
                    unresolved.append({'file':name, 'at':at, 'ref':ref}); continue
                child = choices[0]
                visit(child, occurrence + [ordinal], ancestors | {child})
        visit(root, [], {root})
        return {'occurrences':result, 'sections':sections, 'unresolved':unresolved}
