"""Read explicit local TeX labels/macros and BibTeX keys, without compiling or guessing."""
from pathlib import PurePosixPath
import re
from source_review import BEGIN, END, Conflict, FieldConflict, body, digest, split_state
from ai_context import definition_end, paragraph_context
from review_pdf import _command, _environment_end, group_end, skip_space


def source_path(root, name, extensions=None):
    if not isinstance(name, str) or not name or any(c in name for c in '\\\x00\r\n:'):
        raise FieldConflict('references.files', 'Use project-relative UTF-8 source paths with /')
    rel = PurePosixPath(name)
    allowed = extensions if extensions is not None else {'.tex', '.bib', '.sty', '.cls'}
    if rel.is_absolute() or '..' in rel.parts or str(rel) != name or rel.suffix.lower() not in allowed:
        raise FieldConflict('references.files', 'Use a supported project-local source file')
    if any(p.casefold() in {'.git', '.codex-review', '.latex-build', 'node_modules', 'clean_dir'} for p in rel.parts):
        raise FieldConflict('references.files', 'Generated or runtime directories are not reference sources')
    target = root / name
    for p in [target, *target.parents]:
        if p == root:
            break
        if p.is_symlink() or p.is_junction():
            raise Conflict('Reference source must not be a symlink or junction: ' + name)
    if not target.is_file() or not target.resolve().is_relative_to(root):
        raise Conflict('Reference source is missing or outside the project: ' + name)
    return target


EVIDENCE_EXTENSIONS = {'.tex', '.bib', '.sty', '.cls', '.md', '.txt', '.csv', '.json', '.log'}


def evidence_source(root, name):
    path = source_path(root, name, EVIDENCE_EXTENSIONS)
    raw = path.read_bytes()
    return path, raw, raw.decode('utf-8-sig')


def evidence_range(text, start, end):
    if not 0 <= start < end <= len(text):
        return False
    if has_state_marker(text):
        before, state, _ = split_state(text)
        if start < len(before) + len(state) and end > len(before):
            return False
    return True


def has_state_marker(text):
    return bool(re.search(r'(?m)^(?:' + re.escape(BEGIN) + '|' + re.escape(END) + r')\r?$', text))


def read_evidence_scopes(root, requests):
    if not isinstance(requests, list):
        raise FieldConflict('evidence_scopes', 'Provide explicit project-relative files and character ranges')
    seen, result = {}, []
    for index, item in enumerate(requests):
        if not isinstance(item, dict) or not {'file', 'start', 'end'} <= set(item) <= {'file', 'start', 'end', 'quote'} or not isinstance(item['file'], str) or type(item['start']) is not int or type(item['end']) is not int or 'quote' in item and not isinstance(item['quote'], str):
            raise FieldConflict(f'evidence_scopes[{index}]', 'Provide file, start and end as Unicode character offsets')
        name = item['file']
        if name not in seen:
            seen[name] = evidence_source(root, name)
        path, raw, text = seen[name]
        start, end = item['start'], item['end']
        if not evidence_range(text, start, end):
            raise FieldConflict(f'evidence_scopes[{index}]', 'Evidence range is outside the source or overlaps review state')
        if 'quote' in item and text[start:end] != item['quote']:
            raise Conflict('Evidence selection changed; choose it again')
        result.append({'file':name, 'start':start, 'end':end, 'quote':text[start:end], 'source_revision':digest(raw)})
    if any(path.read_bytes() != raw for path, raw, _ in seen.values()):
        raise Conflict('Evidence changed during reading; reread the selected range')
    return result


def commands(text):
    at, definition_stop = 0, 0
    while at < len(text):
        if text[at] == '%':
            end = text.find('\n', at)
            at = len(text) if end < 0 else end + 1
        elif text[at] == '\\':
            comment = re.match(r'\\begin\{comment\}', text[at:])
            if comment:
                stop = text.find(r'\end{comment}', at + comment.end())
                at = len(text) if stop < 0 else stop + len(r'\end{comment}')
                continue
            if re.match(r'\\begin\{(?:verbatim\*?|lstlisting|minted)\}', text[at:]):
                at = _environment_end(text, at)
                continue
            token, end = _command(text, at)
            if at >= definition_stop:
                stop = definition_end(text, token[1:].rstrip('*'), end)
                definition_stop = stop if stop > end else 0
            if token == r'\endinput' and at >= definition_stop:
                break
            in_definition = at < definition_stop
            terminal = token == r'\endinput' or token == r'\end' and re.match(r'\s*\{document\}', text[end:])
            if token not in (r'\verb', r'\verb*') and not (in_definition and terminal):
                yield token.rstrip('*'), at, end
            at = end
        else:
            at += 1


def tex_hits(text, kind, key):
    for token, start, end in commands(text):
        at = skip_space(text, end)
        if kind == 'label' and token == r'\label' and at < len(text) and text[at] == '{':
            stop = group_end(text, at)
            argument = re.sub(r'(?<!\\)%[^\r\n]*(?:\r?\n|$)', '', text[at + 1:stop - 1])
            if argument == key:
                a, b = paragraph_context(text, start, stop)
                yield a, b, start, stop
        elif kind == 'macro' and token in {r'\newcommand', r'\renewcommand', r'\providecommand', r'\DeclareRobustCommand',
                r'\def', r'\gdef', r'\edef', r'\xdef', r'\NewDocumentCommand', r'\RenewDocumentCommand', r'\ProvideDocumentCommand', r'\DeclareDocumentCommand'}:
            if at < len(text) and text[at] == '{':
                stop = group_end(text, at)
                name, at = text[at + 1:stop - 1].strip(), stop
            else:
                name, at = _command(text, at)
            if name != key: continue
            at = skip_space(text, at)
            if token.endswith('def'):
                while at < len(text) and text[at] != '{': at += 1
            else:
                while at < len(text) and text[at] == '[':
                    at = skip_space(text, group_end(text, at, '[', ']'))
                if token.endswith('DocumentCommand'):
                    at = skip_space(text, group_end(text, at))
            if at < len(text) and text[at] == '{': stop = group_end(text, at)
            elif at < len(text) and text[at] == '\\': _, stop = _command(text, at)
            elif at < len(text): stop = at + 1
            else: raise Conflict('Missing macro replacement in reference source')
            yield start, stop, start, stop


def bib_hits(text, key):
    at = 0
    while at < len(text):
        if text[at] == '%':
            end = text.find('\n', at)
            at = len(text) if end < 0 else end + 1
            continue
        match = re.match(r'@([A-Za-z]+)\s*([({])', text[at:])
        if not match:
            at += 1
            continue
        start = at
        opening = match[2]
        argument = at + match.end() - 1
        end = group_end(text, argument, opening, ')' if opening == '(' else '}', comments=False)
        entry_key = re.match(r'\s*([^\s,{}()]+)\s*,', text[argument + 1:end - 1])
        if match[1].lower() not in {'comment', 'string', 'preamble'} and entry_key and entry_key[1] == key:
            yield start, end, start, end
        at = end


def read_references(root, requests):
    if not isinstance(requests, list):
        raise FieldConflict('references', 'references must be an array of explicit kind/key/files requests')
    sources, originals, paths, results = {}, {}, {}, []
    for index, request in enumerate(requests):
        if not isinstance(request, dict) or request.get('kind') not in {'label', 'citation', 'macro'} or not isinstance(request.get('key'), str) or not request['key'].strip():
            raise FieldConflict(f'references[{index}]', 'Specify label, citation or macro and an exact key')
        files = request.get('files')
        if not isinstance(files, list) or not files or any(not isinstance(f, str) for f in files):
            raise FieldConflict(f'references[{index}].files', 'Name the source files explicitly; no whole-project search or guessed source')
        kind, key, matches = request['kind'], request['key'], []
        if kind == 'macro' and not re.fullmatch(r'\\[A-Za-z@]+', key):
            raise FieldConflict(f'references[{index}].key', 'Use an exact macro name such as \\methodname')
        for file in dict.fromkeys(files):
            if file not in sources:
                path = source_path(root, file)
                paths[file] = path
                originals[file] = path.read_bytes()
                sources[file] = originals[file].decode('utf-8-sig')
            text = sources[file]
            if kind == 'citation' and paths[file].suffix.lower() != '.bib':
                raise FieldConflict(f'references[{index}].files', 'Citation keys require explicit .bib sources')
            if kind != 'citation' and paths[file].suffix.lower() == '.bib':
                raise FieldConflict(f'references[{index}].files', 'Labels and macros require TeX source files')
            state_start = state_end = 0
            parsed = text
            if kind != 'citation' and has_state_marker(text):
                before, state, after = split_state(text)
                state_start, state_end = len(before), len(before) + len(state)
                parsed = before + re.sub(r'[^\r\n]', ' ', state) + after
            hits = bib_hits(parsed, key) if kind == 'citation' else tex_hits(parsed, kind, key)
            for a, b, start, end in hits:
                if a < state_end and b > state_start:
                    if start >= state_end: a = state_end
                    else: b = state_start
                matches.append({'file': file, 'start': a, 'end': b, 'text': text[a:b], 'match_start': start, 'match_end': end})
        results.append({'kind': kind, 'key': key, 'status': 'found' if len(matches) == 1 else 'missing' if not matches else 'ambiguous',
                        'matches': matches, 'scope': 'Literal source definitions only; no TeX expansion, citation verification or automatic association.'})
    if any(paths[file].read_bytes() != raw for file, raw in originals.items()):
        raise Conflict('Reference source changed during reading; reread the explicit references')
    return results


def read_usages(root, kind, key, files):
    if kind not in {'citation', 'label'} or not isinstance(key, str) or not key.strip() or not isinstance(files, list) or not files or any(not isinstance(f, str) for f in files):
        raise FieldConflict('usage', 'Specify one citation or label key and explicit TeX source files')
    supported = {'citation': {r'\cite', r'\citep', r'\citet', r'\citealp', r'\citeauthor', r'\citeyear', r'\parencite', r'\textcite', r'\autocite'},
                 'label': {r'\ref', r'\eqref', r'\autoref', r'\pageref', r'\cref', r'\Cref'}}
    originals, result = {}, []
    for file in dict.fromkeys(files):
        path = source_path(root, file, {'.tex'})
        raw = path.read_bytes(); originals[file] = (path, raw)
        text = raw.decode('utf-8-sig')
        if has_state_marker(text):
            before, state, after = split_state(text)
            parsed = before + re.sub(r'[^\r\n]', ' ', state) + after
            state_start, state_end = len(before), len(before) + len(state)
        else:
            parsed = text
            state_start = state_end = 0
        for token, start, end in commands(parsed):
            if token not in supported[kind]: continue
            at = skip_space(parsed, end)
            while at < len(parsed) and parsed[at] == '[':
                at = skip_space(parsed, group_end(parsed, at, '[', ']'))
            if at >= len(parsed) or parsed[at] != '{': continue
            stop = group_end(parsed, at)
            arg, pos = parsed[at+1:stop-1], 0
            clean = []
            while pos < len(arg):
                if arg[pos] == '\\':
                    _, end_token = _command(arg, pos)
                    clean.append(arg[pos:end_token]); pos = end_token
                elif arg[pos] == '%':
                    end_comment = arg.find('\n', pos)
                    pos = len(arg) if end_comment < 0 else end_comment + 1
                else:
                    clean.append(arg[pos]); pos += 1
            if key not in [part.strip() for part in ''.join(clean).split(',')]: continue
            a, b = paragraph_context(text, start, stop)
            context = text[a:min(b, state_start)] + text[max(a, state_end):b] if a < state_end and b > state_start else text[a:b]
            result.append({'file':file, 'line':text.count('\n', 0, start)+1, 'start':start, 'end':stop,
                           'command':text[start:stop], 'context':context})
    if any(path.read_bytes() != raw for path, raw in originals.values()):
        raise Conflict('Usage source changed during reading; reread the explicit files')
    return {'kind':kind, 'key':key, 'matches':result, 'scope':'Literal supported commands only; no TeX expansion.'}


if __name__ == '__main__':
    import argparse
    import json
    from pathlib import Path
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', required=True)
    parser.add_argument('--key', required=True)
    parser.add_argument('--files', required=True)
    args = parser.parse_args()
    root = Path(args.project).resolve(strict=True)
    print(json.dumps(read_references(root, [{'kind':'citation','key':args.key,'files':json.loads(args.files)}])[0], ensure_ascii=False))
