"""Current project terminology shared by the author and writing assistant."""
import json
import re
from collections import Counter
from pathlib import Path
from source_review import Conflict, digest


def read(root):
    root = Path(root).resolve(strict=True)
    directory = root / '.codex-review'
    path = directory / 'terminology.json'
    for target in (directory, path):
        if target.is_symlink() or target.is_junction():
            raise Conflict('术语库不能使用链接。')
    if not path.exists():
        return {'file': '.codex-review/terminology.json', 'sha256': None, 'terms': []}
    if not directory.is_dir() or not path.is_file():
        raise Conflict('术语库路径类型异常。')
    raw = path.read_bytes()
    try:
        data = json.loads(raw.decode('utf-8-sig'))
    except (ValueError, UnicodeError) as error:
        raise Conflict('术语库必须是有效 UTF-8 JSON：' + str(error)) from error
    validate(data)
    return {'file': '.codex-review/terminology.json', 'sha256': digest(raw), 'terms': data['terms']}


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get('terms'), list):
        raise Conflict('术语库需要 terms 数组。')
    seen = set()
    for term in data['terms']:
        if (not isinstance(term, dict) or not isinstance(term.get('preferred'), str)
                or not term['preferred'].strip()
                or any(not isinstance(term.get(key, ''), str) for key in ('meaning', 'scope', 'source'))
                or not isinstance(term.get('variants', []), list)
                or any(not isinstance(value, str) for value in term.get('variants', []))):
            raise Conflict('词条需要非空 preferred；meaning、scope、source 为文字，variants 为文字数组。')
        def valid(value):
            return isinstance(value, str) and bool(value.strip()) and not re.search(r'[\r\n]', value)
        if (any(not valid(term[k]) for k in ('id','concept') if k in term)
                or not isinstance(term.get('parents', []), list)
                or not all(map(valid, term.get('parents', [])))
                or not isinstance(term.get('forms', {}), dict)
                or any(not valid(k) or not valid(v) for k,v in term.get('forms', {}).items())):
            raise Conflict('id、concept、parents 中的 ID 和 forms 的键值需要非空单行文字。')
        if 'id' in term:
            if term['id'] in seen:
                raise Conflict('重复的本篇术语 ID：' + term['id'])
            seen.add(term['id'])
        rule = term.get('author_rule')
        if rule is not None and (not isinstance(rule, dict) or type(rule.get('enforced')) is not bool
                or not isinstance(rule.get('forbidden'), list) or not rule['forbidden']
                or any(not isinstance(value, str) or not value.strip() or '\n' in value or '\r' in value for value in rule['forbidden'])
                or not isinstance(rule.get('roles'), list) or not rule['roles']
                or any(value not in ('manuscript', 'response') for value in rule['roles'])
                or not isinstance(rule.get('exceptions', []), list)
                or any(not isinstance(value, str) or not value.strip() for value in rule.get('exceptions', []))):
            raise Conflict('author_rule 需要 enforced、正文或回复 roles、禁用词 forbidden 和可选 exceptions。')


def patch(terms, changes):
    """Merge by stable ID. A legacy entry needs an explicit one-based entry number to acquire an ID."""
    if not isinstance(changes, list) or not changes:
        raise Conflict('需要本篇术语增量 changes。')
    rows = list(terms)
    positions = {row['id']: i for i, row in enumerate(rows) if 'id' in row}
    diff, seen = [], set()
    for change in changes:
        if not isinstance(change, dict) or not isinstance(change.get('id'), str) or change['id'] in seen:
            raise Conflict('每条变更需有唯一 id。')
        key = change['id']
        seen.add(key)
        pos = positions.get(key, len(rows))
        if 'entry' in change:
            entry = change['entry']
            if (key in positions or type(entry) is not int or not 1 <= entry <= len(terms)
                    or not rows[entry-1] or 'id' in rows[entry-1]):
                raise Conflict('entry 只用于给无 ID 的现有术语分配 ID。')
            pos = entry-1
        old = rows[pos] if pos < len(rows) else None
        if change.get('op') == 'delete':
            if old is None or set(change) != {'op','id'}:
                raise Conflict('移除现有词条只需 op 和 id。')
            new = None
        elif change.get('op', 'upsert') == 'upsert':
            new = {**(old or {}), **{k:v for k,v in change.items() if k not in ('entry','op')}}
        else:
            raise Conflict('本篇术语只支持 upsert 和 delete。')
        if old is None:
            rows.append(new)
        else:
            rows[pos] = new
        if old != new:
            diff.append({'id':key, 'before':old, 'after':new})
    result = [row for row in rows if row is not None]
    validate({'terms':result})
    check_author_rules_unchanged(terms, result)
    return result, diff


def protected_rules(terms):
    return Counter(json.dumps([term['preferred'], term['author_rule']], ensure_ascii=False, sort_keys=True)
                   for term in terms if isinstance(term.get('author_rule'), dict) and term['author_rule'].get('enforced') is True)


def check_author_rules_unchanged(before, after):
    if protected_rules(before) != protected_rules(after):
        raise Conflict('作者确认的术语强制规则只能由作者在术语库中直接修改。')


def literal_matches(phrase, text):
    # Continuous CJK text has no reliable lexical word boundary here.
    cjk = bool(re.search(r'[\u3400-\u9fff]', phrase))
    pattern = re.escape(phrase) if cjk else r'(?<!\w)' + re.escape(phrase) + r'(?!\w)'
    return re.finditer(pattern, text), cjk


def candidate_matches(terms, before, text, role, source, question_quotes=(), can_confirm=True, location=None, slot=False):
    """Return confirmed changed prose hits and uncertain clues without interpreting meaning."""
    if not any(isinstance(term.get('author_rule'), dict) and term['author_rule'].get('enforced') is True
               and role in term['author_rule']['roles'] for term in terms):
        return []
    from source_review import word_changes
    from review_blocks import safe_boundaries
    changes = word_changes(before, text)
    # An uncertain location, TeX structure or quotation never becomes a hard error.
    start = location[0] if location is not None else source.find(before) if before else -1
    unique = (location is not None and 0 <= start <= location[1] <= len(source) and source[start:location[1]] == before
              or location is None and start >= 0 and source.find(before, start + 1) < 0)
    certain = False
    if unique and not any(char in text for char in '\\%${}\"`“”‘’'):
        first = source.rfind('\n', 0, start) + 1
        last = start if slot and not before else source.find('\n', start + len(before))
        last = len(source) if last < 0 else last + (0 if slot and not before else 1)
        try:
            bounds = safe_boundaries(source)
            prefix = source[:first]
            quoted = any(prefix.count(mark) % 2 for mark in ('"', '``', "''", '“', '”'))
            environments = []
            for token in re.finditer(r'\\(begin|end)\{([^{}]+)\}', prefix):
                if token[1] == 'begin': environments.append(token[2])
                elif environments and environments[-1] == token[2]: environments.pop()
                else: environments.append('?')
            question = any((before and before in quote) or quote in source[first:last] for quote in question_quotes if quote)
            previous = prefix.splitlines()[-1] if prefix.splitlines() else ''
            incomplete_command = bool(re.search(r'\\[A-Za-z@]+\*?\s*$', previous))
            certain = (can_confirm and first in bounds and (last in bounds or last == len(source)) and not quoted and not question
                       and not incomplete_command
                       and all(name == 'document' for name in environments)
                       and not any(char in source[first:last] for char in '\\%${}\"`“”‘’')
                       and not re.match(r'\s*(?:reviewer|comment|审稿人|审稿意见)\s*[:：]', source[first:last], re.I))
        except ValueError:
            pass
    hits = []
    offset = 0
    for number, line in enumerate(text.splitlines(keepends=True), 1):
        for index, term in enumerate(terms):
            rule = term.get('author_rule')
            if not isinstance(rule, dict) or rule.get('enforced') is not True or role not in rule['roles']:
                continue
            exceptions = [(m.start(), m.end()) for value in rule.get('exceptions', [])
                          for m in re.finditer(re.escape(value), text)]
            for phrase in rule['forbidden']:
                found, cjk = literal_matches(phrase, line)
                for hit in found:
                    a, b = offset + hit.start(), offset + hit.end()
                    if any(left <= a and b <= right for left, right in exceptions):
                        continue
                    if not any(max(a, c['new_start']) < min(b, c['new_end']) for c in changes):
                        continue
                    hits.append({'entry': index + 1, 'preferred': term['preferred'], 'expression': phrase,
                                 'candidate_line': number, 'candidate_column': hit.start() + 1,
                                 'source_line': source.count('\n', 0, start) + 1 if unique else None,
                                 'certain': certain and not cjk})
        offset += len(line)
    return hits
