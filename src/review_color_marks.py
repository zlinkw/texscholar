"""Conservative merging of explicitly defined, unary colour marks."""

import re
import posixpath


_DEFINITION = re.compile(
    r'\\newcommand\s*\{(\\[A-Za-z]+)\}\s*\[1\]\s*'
    r'\{\s*\\textcolor\s*\{([A-Za-z]+)\}\s*\{\s*#1\s*\}\s*\}'
)
_UNSAFE = re.compile(r'\\(?:input|include|subfile|import|subimport|def|gdef|edef|xdef|let|futurelet|csname|catcode|expandafter|globaldefs|scantokens|if[A-Za-z]*|AtBeginDocument)\b')


def confirmed_source(roles, file, source, offset, read):
    """Expand a confirmed graph of literal local inputs, preserving its order."""
    from document_roles import literal_includes, plain_tex

    entry = next((item for item in (roles or {}).get('files', []) if item['file'] == file), None)
    if not roles or roles.get('status') != 'confirmed' or not entry or not entry.get('root'):
        return None
    facts = {item['file']:item for item in roles['structure']}
    root = entry['root']
    marker = 'TEXSCHOLARCOLORPREVIEWBOUNDARY'
    seen = set()
    pattern = re.compile(r'\\(?:input|include)\s*\{([^{}]+)\}')

    def expand(name):
        if name in seen or name not in facts or facts[name]['unresolved']:
            raise ValueError('unresolved or repeated source')
        seen.add(name)
        raw = source[:offset] + marker + source[offset:] if name == file else read(name)
        text = plain_tex(raw)
        matches = list(pattern.finditer(text))
        if len(matches) != len(literal_includes(raw)):
            raise ValueError('unsupported input syntax')
        result = []
        position = 0
        for match in matches:
            ref = match.group(1).strip()
            if re.search(r'[\\#$]', ref):
                raise ValueError('dynamic input')
            ref = ref if posixpath.splitext(ref)[1] else ref + '.tex'
            candidates = {posixpath.normpath(posixpath.join(posixpath.dirname(base), ref)) for base in (name, root)}
            choices = candidates.intersection(facts[name]['includes'])
            if len(choices) != 1:
                raise ValueError('ambiguous input')
            result.extend((text[position:match.start()], expand(choices.pop())))
            position = match.end()
        result.append(text[position:])
        return ''.join(result)

    try:
        combined = expand(root)
    except (ValueError, KeyError):
        return None
    if combined.count(marker) != 1:
        return None
    return combined, combined.index(marker)


def supported_marks(text, before):
    """Recognize a single-file document with an unambiguous local definition.

    Unknown TeX execution or later package loading can change macro meanings;
    such documents deliberately remain untouched.
    """
    from document_roles import plain_tex

    plain = plain_tex(text)
    if _UNSAFE.search(plain):
        return set()
    classes = re.findall(r'\\documentclass\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}', plain)
    packages = re.findall(r'\\usepackage\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}', plain)
    if classes != ['article'] or any(name.strip() != 'xcolor' for group in packages for name in group.split(',')) or re.search(r'\\RequirePackage\b', plain):
        return set()
    matches = list(_DEFINITION.finditer(plain))
    commands = set(re.findall(r'\\([A-Za-z]+)', plain))
    allowed = {'documentclass','usepackage','newcommand','textcolor','begin','end','textbf','emph','ref','eqref','cite','label','section','subsection','paragraph'}
    if commands - allowed - {match.group(1)[1:] for match in matches}:
        return set()
    result = set()
    for match in matches:
        command = match.group(1)
        name = re.escape(command)
        definitions = re.findall(r'\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand)\s*\*?\s*(?:\{\s*)?' + name + r'(?![A-Za-z])', plain)
        if len(definitions) != 1:
            continue
        if not any(m.group(1) == command for m in _DEFINITION.finditer(plain_tex(text[:before]))) or re.search(r'\\(?:usepackage|RequirePackage|documentclass)\b', plain[match.end():]):
            continue
        result.add(command)
    return result


def _argument(text, start):
    if start >= len(text) or text[start] != '{':
        return None
    depth = 1
    pos = start + 1
    while pos < len(text):
        ch = text[pos]
        if ch == '\\':
            pos += 1
            if pos == len(text):
                return None
            if text[pos].isalpha():
                while pos < len(text) and text[pos].isalpha():
                    pos += 1
                continue
            pos += 1
            continue
        if ch == '%':
            return None
        if ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if not depth:
                return pos
        pos += 1
    return None


def merge(after, marks):
    """Merge only a complete paragraph consisting solely of matching calls."""
    if re.search(r'\r?\n[ \t]*\r?\n|\$|\\(?:begin|end|verb|\[|\])', after):
        return after
    first = re.match(r'(?P<prefix>\s*)(?P<command>\\[A-Za-z]+)\{', after)
    if not first or first.group('command') not in marks:
        return after
    command = first.group('command')
    commands = set(re.findall(r'\\[A-Za-z]+', after))
    if commands - {command, r'\textbf', r'\emph', r'\ref', r'\eqref', r'\cite'}:
        return after
    pos = first.end() - 1
    pieces = []
    while True:
        end = _argument(after, pos)
        if end is None:
            return after
        pieces.append(after[pos + 1:end])
        separator = re.match(r'[ \t\r\n]*', after[end + 1:]).group()
        pos = end + 1 + len(separator)
        if pos == len(after):
            if len(pieces) < 2:
                return after
            return first.group('prefix') + command + '{' + ''.join(pieces) + '}' + separator
        if not separator or not after.startswith(command + '{', pos):
            return after
        pieces.append(separator)
        pos += len(command)
