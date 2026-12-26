"""SQLite resources for writing. No manuscript state or author approval lives here."""
import json
import re
import sqlite3
from collections import Counter
from contextlib import closing, contextmanager
from pathlib import Path
from uuid import uuid4

from source_review import Conflict, digest


DEFAULT_PROFILE = 'method_experiment'
KINDS = ('profile', 'slot', 'variant', 'link', 'concept', 'expression')
FILTERS = ('profile', 'section', 'role', 'slot', 'group', 'parent', 'from_slot', 'to_slot',
           'from_id', 'to_id', 'concept', 'form')
FIELD = re.compile(r'\{([A-Za-z][A-Za-z0-9_]*)\}')
INDEXES = (('profile', 'section', 'role', 'group'), ('slot', 'group'), ('parent',),
           ('from_slot', 'from_id'), ('to_slot', 'to_id'), ('concept', 'form'))
SCHEMA = """
CREATE TABLE IF NOT EXISTS version(scope TEXT PRIMARY KEY, revision TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entries(
    kind TEXT, id TEXT, doc TEXT, base TEXT, PRIMARY KEY(kind,id));
CREATE TABLE IF NOT EXISTS refs(
    kind TEXT, id TEXT, target TEXT, key TEXT, PRIMARY KEY(kind,id,target,key));
CREATE INDEX IF NOT EXISTS by_target ON refs(target,key,kind,id);
"""
REVIEW = """
CREATE TABLE IF NOT EXISTS proposals(
    proposal_id TEXT PRIMARY KEY, operation_id TEXT UNIQUE, request TEXT, revision TEXT,
    changes TEXT, groups TEXT, applied TEXT);
"""


def _json(value):
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
    except (ValueError, TypeError) as exc:
        raise Conflict(f'写作资源需要有效 JSON。{exc}') from exc


def _fingerprint(value):
    return digest(_json(value).encode('utf-8'))


def _string(value, label):
    if not isinstance(value, str) or not value or value.strip() != value or not value.isprintable():
        raise Conflict(f'{label} 需要非空的单行字符串。')
    return value


def _strings(value, label):
    if not isinstance(value, list):
        raise Conflict(f'{label} 需要字符串数组。')
    return [_string(item, label) for item in value]


def _kind(kind):
    if kind not in KINDS:
        raise Conflict(f'未知资源类别 {kind}。')
    return kind


def _field(key):
    # Only constant names from INDEXES and FILTERS are used as SQL expressions.
    return f"json_extract(doc,'$.{key}')"


def _initialize(db, scope, revision='0'):
    db.executescript('BEGIN IMMEDIATE;\n' + SCHEMA + ('' if scope == 'builtin' else REVIEW))
    for keys in INDEXES:
        columns = ','.join(map(_field, keys))
        db.execute(f"CREATE INDEX IF NOT EXISTS idx_{'_'.join(keys)} ON entries(kind,{columns})")
    db.execute('PRAGMA user_version=1')
    db.execute('INSERT OR IGNORE INTO version VALUES(?,?)', (scope, revision))
    db.commit()


def _version(db, scope):
    schema = 'builtin' if scope == 'builtin' else 'main'
    if db.execute(f'PRAGMA {schema}.user_version').fetchone()[0] != 1:
        raise Conflict('写作库格式不受支持。请核对插件和资源包版本。')
    record = db.execute(f'SELECT revision FROM {schema}.version WHERE scope=?', (scope,)).fetchone()
    if not record:
        raise Conflict('写作库的作用域与登记位置不一致。')
    return record[0]


def _revision(db, scope, packaged):
    revision = scope + ':' + _version(db, scope)
    if packaged:
        revision += ':' + _version(db, 'builtin')
    return revision


def _views(db, packaged):
    # Shadow by key before applying filters, including tombstones and moved items.
    for table, view in (('entries', 'active'), ('refs', 'references_to')):
        sql = f'SELECT * FROM main.{table}'
        if table == 'entries':
            sql += ' WHERE doc IS NOT NULL'
        if packaged:
            sql += (f' UNION ALL SELECT * FROM builtin.{table} b WHERE NOT EXISTS '
                    '(SELECT 1 FROM main.entries m WHERE m.kind=b.kind AND m.id=b.id)')
        db.execute(f'CREATE TEMP VIEW {view} AS {sql}')
    db.execute('CREATE TEMP TABLE fallback(kind,id,doc)')
    db.execute("INSERT INTO fallback VALUES('profile',?,?)",
               (DEFAULT_PROFILE, _json(_base(db, 'profile', DEFAULT_PROFILE, False))))
    db.execute('CREATE TEMP VIEW resources AS SELECT kind,id,doc FROM active UNION ALL '
               'SELECT * FROM fallback WHERE NOT EXISTS '
               '(SELECT 1 FROM active WHERE kind=fallback.kind AND id=fallback.id)')


def _get(db, kind, key):
    row = db.execute('SELECT doc FROM resources WHERE kind=? AND id=?', (kind, key)).fetchone()
    return json.loads(row[0]) if row else None


def _base(db, kind, key, packaged):
    if packaged:
        row = db.execute('SELECT doc FROM builtin.entries WHERE kind=? AND id=?', (kind, key)).fetchone()
        if row:
            return json.loads(row[0])
    if (kind, key) == ('profile', DEFAULT_PROFILE):
        return {'kind': kind, 'id': key, 'name': '方法与实验型研究论文'}
    return None


def _search(db, kind, args, page=None):
    where, params = ['kind=?'], [_kind(kind)]
    for key in ('ids', *FILTERS):
        if key not in args:
            continue
        value = args[key]
        column = 'id' if key == 'ids' or key == kind == 'profile' else _field(key)
        if key == 'ids' or isinstance(value, list):
            where.append(f'{column} IN (SELECT value FROM json_each(?))')
            params.append(_json(_strings(value, key)))
        else:
            where.append(f'{column}=?')
            params.append(_string(value, key))
    if 'q' in args:
        db.create_function('fold', 1, str.casefold)
        keyword = "EXISTS (SELECT 1 FROM json_tree(doc) WHERE type='text' AND instr(fold(atom),?)>0)"
        text = _string(args['q'], 'q').casefold()
        if kind == 'concept':
            where.append("id IN (SELECT id FROM references_to WHERE target='name' AND key=?)")
        else:
            where.append(keyword)
        params.append(text)
    sql = ' FROM resources WHERE ' + ' AND '.join(where)
    total = db.execute('SELECT count(*)' + sql, params).fetchone()[0] if page else None
    if total == 0 and kind == 'concept' and 'q' in args:
        where[-1] = keyword
        sql = ' FROM resources WHERE ' + ' AND '.join(where)
        total = db.execute('SELECT count(*)' + sql, params).fetchone()[0]
    order = "json_extract(doc,'$.order'),id" if kind == 'slot' else 'id'
    sql = 'SELECT doc' + sql + ' ORDER BY ' + order
    if page:
        sql += ' LIMIT ? OFFSET ?'
        params.extend(page)
    return [json.loads(row[0]) for row in db.execute(sql, params)], total


def _references(row):
    """Validate a record and index the names and links affected by later edits."""
    kind, key = row['kind'], row['id']

    def required(field):
        return _string(row.get(field), f'{key}.{field}')

    def plain(value):
        if re.search(r'[\\%$&#^~_{}]', value):
            raise Conflict(f'{key} 需要纯文本，不能含有 TeX 控制字符。')
        return value

    when = row.get('when', {})
    if not isinstance(when, dict) or any(type(v) not in (str, int, float, bool) for v in when.values()):
        raise Conflict(f'{key}.when 只支持标量条件。')
    if kind in ('slot', 'variant', 'link'):
        yield 'profile', required('profile')
    if kind == 'profile':
        required('name')
    elif kind == 'slot':
        for field in ('section', 'role', 'group'):
            required(field)
        if 'order' in row and type(row['order']) is not int:
            raise Conflict(f'{key}.order 需要整数。')
    elif kind == 'concept':
        for name in [plain(required('preferred')), *_strings(row.get('aliases', []), 'aliases')]:
            yield 'name', name.casefold()
        for parent in _strings(row.get('parents', []), 'parents'):
            yield 'concept', parent
    elif kind == 'expression':
        yield 'concept', required('concept')
        required('form')
        plain(required('text'))
    elif kind == 'link':
        for side in ('from', 'to'):
            yield 'slot', required(side + '_slot')
            target = required(side + '_id')
            if target != '*':
                yield 'variant', target
        if row.get('rule') not in ('allow', 'prefer', 'deny'):
            raise Conflict(f'{key}.rule 需要 allow、prefer 或 deny。')
    elif kind == 'variant':
        if key == '*' or row.get('group') == '*':
            raise Conflict('星号仅用作连接通配符。')
        yield 'slot', required('slot')
        if 'parent' in row:
            yield 'variant', required('parent')
        if 'group' in row:
            required('group')
        for field in ('requires', 'defines'):
            _strings(row.get(field, []), field)
        fields = row.get('fields', {})
        if not isinstance(fields, dict):
            raise Conflict(f'{key}.fields 需要空位定义对象。')
        for name, spec in fields.items():
            if (not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*', name) or not isinstance(spec, dict)
                    or spec.get('type') not in ('term', 'phrase', 'number', 'symbol', 'citation', 'reference')):
                raise Conflict(f'{key}.{name} 的空位名或类型无效。')
            if 'concept' in spec:
                yield 'concept', _string(spec['concept'], 'concept')
            if 'form' in spec:
                _string(spec['form'], 'form')
            choices = _strings(spec.get('choices', []), 'choices')
            if spec['type'] == 'phrase':
                if not choices:
                    raise Conflict(f'{key}.{name} 需要预设纯文本短语 choices。')
                for value in choices:
                    plain(value)
            if spec['type'] == 'term':
                for concept in choices:
                    yield 'concept', concept
        if 'text' in row:
            fixed = FIELD.sub('', required('text'))
            if not re.search('[a-zA-Z]', fixed) or re.search(r'[\\%$&#^~_{}]', fixed):
                raise Conflict(f'{key} 需要固定英文和合法的 {{key}} 空位，不能包含 TeX 控制字符。')


def _validate(db, row):
    kind, key = row['kind'], row['id']

    def lookup(target, name):
        item = _get(db, target, name)
        if not item or (target == 'slot' and item['profile'] != row['profile']):
            raise Conflict(f'{kind} {key} 引用的 {target} {name} 缺失或类型不匹配。')
        return item

    for target, name in _references(row):
        if target not in ('name', 'variant'):
            lookup(target, name)
    if kind == 'concept':
        pending, seen = set(row.get('parents', [])), set()
        while pending:
            parent = pending.pop()
            if parent == key:
                raise Conflict(f'概念 {key} 的父链循环。')
            seen.add(parent)
            pending.update(set(lookup(kind, parent).get('parents', [])) - seen)
    if kind == 'variant':
        node, fields, seen = row, set(row.get('fields', {})), {key}
        while 'parent' in node:
            node = lookup(kind, node['parent'])
            if node['id'] in seen or node['slot'] != row['slot'] or 'text' in node:
                raise Conflict(f'变体 {key} 需要同句位、无循环、无叶子正文的父组。')
            seen.add(node['id'])
            fields.update(node.get('fields', {}))
        missing = set(FIELD.findall(row.get('text', ''))) - fields
        if missing:
            raise Conflict(f"变体 {key} 未定义空位 {', '.join(sorted(missing))}。")
    if kind == 'link':
        for side in ('from', 'to'):
            slot, endpoint = row[side + '_slot'], row[side + '_id']
            if endpoint != '*' and not db.execute(
                    "SELECT 1 FROM resources WHERE kind='variant' AND json_extract(doc,'$.slot')=? "
                    "AND (id=? OR json_extract(doc,'$.group')=?)", (slot, endpoint, endpoint)).fetchone():
                raise Conflict(f'连接 {key} 在句位 {slot} 找不到变体或组 {endpoint}。')


def _write(db, changes, packaged, personal):
    touched = set()
    for change in changes:
        kind, key = change['kind'], change['id']
        touched.add((kind, key))
        for row in (change['before'], change['after']):
            if kind == 'variant' and row and 'group' in row:
                touched.add((kind, _string(row['group'], 'group')))
        db.execute('DELETE FROM refs WHERE kind=? AND id=?', (kind, key))
        after = change['after']
        base = _base(db, kind, key, packaged)
        if change['op'] == 'reset' or (after is None and not base):
            db.execute('DELETE FROM entries WHERE kind=? AND id=?', (kind, key))
            continue
        db.execute('INSERT OR REPLACE INTO entries VALUES(?,?,?,?)',
                   (kind, key, _json(after) if after else None, _fingerprint(base) if personal else None))
        if after:
            db.executemany('INSERT OR IGNORE INTO refs VALUES(?,?,?,?)',
                           ((kind, key, target, name) for target, name in _references(after)))

    # A parent edit may invalidate inherited fields several levels down.
    pending = set(touched)
    while pending:
        kind, key = pending.pop()
        row = _get(db, kind, key)
        if row:
            _validate(db, row)
        for ref in db.execute('SELECT kind,id FROM references_to WHERE target=? AND key=?', (kind, key)):
            if ref not in touched:
                touched.add(ref)
                pending.add(ref)


def _changes(db, args, packaged):
    if 'proposal_id' in args:
        if 'changes' in args:
            raise Conflict('筛选已有提案时不能替换其内容。')
        original = _proposal(db, args['scope'], args['proposal_id'], details=True)
        if original['status'] != 'pending' or original['revision'] != args['expected_revision']:
            raise Conflict('原提案已应用或基准修订已变。')
        groups = set(original['groups'])
        include = set(_strings(args.get('include_groups', list(groups)), 'include_groups'))
        exclude = set(_strings(args.get('exclude_ids', []), 'exclude_ids'))
        if include - groups or exclude - {item['id'] for item in original['changes']}:
            raise Conflict('选择的组或条目不属于原提案。')
        return [item for item in original['changes']
                if item['batch_group'] in include and item['id'] not in exclude]
    if 'include_groups' in args or 'exclude_ids' in args:
        raise Conflict('筛选需要原提案 ID。')
    if not isinstance(args.get('changes'), list):
        raise Conflict('changes 需要逐项变更数组。')
    result, seen = [], set()
    for item in args['changes']:
        if not isinstance(item, dict):
            raise Conflict('每项变更需要 kind 和 id。')
        row = dict(item)
        kind, key = _kind(row.get('kind')), _string(row.get('id'), 'id')
        if (kind, key) in seen:
            raise Conflict(f'重复变更 {kind} {key}。')
        seen.add((kind, key))
        op = row.pop('op', 'upsert')
        group = _string(row.pop('batch_group', kind), 'batch_group')
        before = _get(db, kind, key)
        if op == 'upsert':
            if kind in ('slot', 'variant', 'link'):
                row.setdefault('profile', DEFAULT_PROFILE)
            after = row
        elif op == 'delete' and before and (kind, key) != ('profile', DEFAULT_PROFILE):
            after = None
        elif op == 'reset' and args['scope'] == 'personal':
            after = _base(db, kind, key, packaged)
        else:
            raise Conflict(f'{kind} {key} 不能执行 {op}。')
        result.append(dict(kind=kind, id=key, op=op, batch_group=group, before=before, after=after))
    return result


def _proposal(db, scope, proposal_id, details=False):
    columns = 'operation_id,revision,groups,applied' + (',changes' if details else '')
    row = db.execute(f'SELECT {columns} FROM proposals WHERE proposal_id=?',
                     (_string(proposal_id, 'proposal_id'),)).fetchone()
    if row is None:
        raise Conflict('该作用域中找不到提案。')
    result = dict(scope=scope, proposal_id=proposal_id, operation_id=row[0],
                  revision=row[3] or row[1], groups=json.loads(row[2]),
                  status='applied' if row[3] else 'pending')
    if details:
        result['changes'] = json.loads(row[4])
    return result


def _scope(proposal_id):
    return _string(proposal_id, 'proposal_id').partition('-')[0]


def _review_status(db, proposal, revision):
    if proposal['status'] == 'pending' and proposal['revision'] != revision:
        changes = proposal.get('changes')
        if changes is None:
            changes = _proposal(db, proposal['scope'], proposal['proposal_id'], True)['changes']
        proposal.update(status='stale', current_revision=revision,
                        conflicts=[f"{c['kind']} {c['id']}" for c in changes
                                   if c['before'] != _get(db, c['kind'], c['id'])])
    return proposal


def page(args, revision):
    limit = args.get('limit', 50)
    if type(limit) is not int or limit <= 0 or limit >= 2**63:
        raise Conflict('limit 需要 SQLite 可用的正整数。')
    identity = _fingerprint([revision, {k: v for k, v in args.items() if k not in ('cursor', 'limit')}])
    offset = 0
    if 'cursor' in args:
        prefix, _, value = _string(args['cursor'], 'cursor').partition(':')
        if prefix != identity or not value.isdecimal() or len(value) > 19 or int(value) >= 2**63:
            raise Conflict('游标和当前查询或库修订不一致，请重新查询。')
        offset = int(value)
    return limit, offset, identity


class Snapshot:
    """One read transaction for all sentence paths and terms in a request."""
    def __init__(self, db, revision):
        self.db, self.revision = db, revision

    def rows(self, kind, *, profile=None, ids=None, slot=None, concept=None, section=None,
             group=None, slots=None):
        args = dict(profile=profile, ids=ids, slot=slot, concept=concept, section=section, group=group)
        if slots is not None:
            args['from_slot' if kind == 'link' else 'slot'] = list(slots)
        return _search(self.db, kind, {k:v for k,v in args.items() if v is not None})[0]


class WritingStore:
    def __init__(self, home: Path, builtin: Path | None = None, *, source_enabled=False):
        self.home = home
        self.builtin = builtin if builtin is not None else Path(__file__).with_name('writing.sqlite')
        self.source_enabled = source_enabled

    @contextmanager
    def _open(self, scope, write=False):
        if scope not in ('personal', 'source') or (scope == 'source' and not self.source_enabled):
            raise Conflict('作用域无效或当前工作区未启用发布源维护。')
        path = self.home / f'writing-{scope}.sqlite'
        try:
            if write:
                self.home.mkdir(parents=True, exist_ok=True)
                if path.resolve() == self.builtin.resolve() or (path.exists() and self.builtin.exists()
                                                              and path.samefile(self.builtin)):
                    raise Conflict('不能写入插件内置资源包。')
            exists = path.exists()
            target = path.absolute().as_uri() + ('?mode=rwc' if write else '?mode=ro')
            if not exists and not write:
                target = ':memory:'
            with closing(sqlite3.connect(target, uri=True)) as db, db:
                if not exists or (write and not db.execute('SELECT 1 FROM sqlite_master LIMIT 1').fetchone()):
                    _initialize(db, scope)
                packaged = scope == 'personal' and self.builtin.exists()
                if packaged:
                    db.execute('ATTACH DATABASE ? AS builtin', (self.builtin.absolute().as_uri() + '?mode=ro',))
                db.execute('BEGIN IMMEDIATE' if write else 'BEGIN')
                revision = _revision(db, scope, packaged)
                _views(db, packaged)
                yield db, revision, packaged
        except (sqlite3.Error, OSError, json.JSONDecodeError) as exc:
            raise Conflict(f'无法访问写作库。{exc}') from exc

    def revision(self):
        with self._open('personal') as (_, revision, _):
            return revision

    @contextmanager
    def snapshot(self):
        with self._open('personal') as (db, revision, _):
            yield Snapshot(db, revision)

    def rows(self, kind, **filters):
        with self.snapshot() as view:
            return view.rows(kind, **filters)

    def query(self, args):
        scope = args.get('scope', _scope(args['proposal_id']) if 'proposal_id' in args else 'personal')
        with self._open(scope) as (db, revision, packaged):
            if 'operation_id' in args:
                record = db.execute('SELECT proposal_id FROM proposals WHERE operation_id=?',
                                    (_string(args['operation_id'], 'operation_id'),)).fetchone()
                if not record:
                    raise Conflict('该作用域中找不到操作。')
                return _review_status(db, _proposal(db, scope, record[0]), revision)
            result = dict(scope=scope, revision=revision)
            if 'proposal_id' in args:
                result = _review_status(db, _proposal(db, scope, args['proposal_id'], details=True), revision)
                changes = result['changes']
                if 'batch_group' in args:
                    changes = [c for c in changes if c['batch_group'] == args['batch_group']]
                limit, offset, identity = page(args, result['revision'])
                result['changes'] = changes[offset:offset + limit]
                total = len(changes)
                count = len(result['changes'])
            elif args.get('kind') == 'proposal':
                rows = db.execute('SELECT proposal_id FROM proposals WHERE applied IS NULL ORDER BY rowid DESC').fetchall()
                limit, offset, identity = page(args, [revision, [r[0] for r in rows]])
                result['items'] = [_review_status(db, _proposal(db, scope, key), revision)
                                   for key, in rows[offset:offset + limit]]
                total, count = len(rows), len(result['items'])
            elif 'kind' in args:
                limit, offset, identity = page(args, revision)
                rows, total = _search(db, args['kind'], args, (limit, offset))
                if 'fields' in args:
                    fields = set(_strings(args['fields'], 'fields')) | {'kind', 'id'}
                    rows = [{k: v for k, v in row.items() if k in fields} for row in rows]
                result['items'] = rows
                count = len(rows)
            else:
                if scope == 'personal':
                    conflicts = []
                    for kind, key, base in db.execute('SELECT kind,id,base FROM entries'):
                        current = _base(db, kind, key, packaged)
                        if base != _fingerprint(current) and current != _get(db, kind, key):
                            conflicts.append(dict(kind=kind, id=key))
                    result['conflicts'] = conflicts
                return result
            end = offset + count
            result.update(remaining=max(0, total - end), cursor=f'{identity}:{end}' if end < total else None)
            return result

    def propose(self, args):
        scope = args.get('scope')
        operation = _string(args.get('operation_id'), 'operation_id')
        request = _fingerprint(args)
        with self._open(scope, write=True) as (db, revision, packaged):
            previous = db.execute('SELECT proposal_id,request FROM proposals WHERE operation_id=?',
                                  (operation,)).fetchone()
            if previous:
                if previous[1] != request:
                    raise Conflict('operation_id 已用于其他变更。')
                return _review_status(db, _proposal(db, scope, previous[0]), revision)
            if args.get('expected_revision') != revision:
                raise Conflict(f'库修订已变，请先读取 {revision}。')
            changes = _changes(db, args, packaged)
            if not changes:
                raise Conflict('提案没有可应用的条目。')
            db.execute('SAVEPOINT preview')
            _write(db, changes, packaged, scope == 'personal')
            db.execute('ROLLBACK TO preview')
            db.execute('RELEASE preview')
            proposal_id = scope + '-' + uuid4().hex
            groups = Counter(change['batch_group'] for change in changes)
            db.execute('INSERT INTO proposals VALUES(?,?,?,?,?,?,NULL)',
                       (proposal_id, operation, request, revision, _json(changes), _json(groups)))
            return _proposal(db, scope, proposal_id)

    def diff(self, proposal_id):
        scope = _scope(proposal_id)
        with self._open(scope) as (db, revision, _):
            return _review_status(db, _proposal(db, scope, proposal_id, details=True), revision)

    def apply(self, proposal_id, expected_revision):
        scope = _scope(proposal_id)
        with self._open(scope, write=True) as (db, revision, packaged):
            proposal = _proposal(db, scope, proposal_id, details=True)
            if proposal['status'] == 'applied':
                return _proposal(db, scope, proposal_id)
            if revision != expected_revision or proposal['revision'] != revision:
                changed = [f"{c['kind']} {c['id']}" for c in proposal['changes']
                           if c['before'] != _get(db, c['kind'], c['id'])]
                details = '冲突条目为' + '、'.join(changed) + '。' if changed else ''
                raise Conflict(f'提案基准已变。{details}请先读取 {revision} 并重新提交差量。')
            _write(db, proposal['changes'], packaged, scope == 'personal')
            db.execute('UPDATE version SET revision=? WHERE scope=?', (uuid4().hex, scope))
            applied = _revision(db, scope, packaged)
            db.execute('UPDATE proposals SET applied=? WHERE proposal_id=?', (applied, proposal_id))
            return _proposal(db, scope, proposal_id)

    def export_builtin(self, path: Path):
        """Developer export of applied source rows. Never ship proposals or personal data."""
        with self._open('source') as (source, revision, _):
            count = source.execute('SELECT count(*) FROM entries').fetchone()[0]
            if not count:
                raise Conflict('发布源尚无可导出的资源。')
            with path.open('xb'):
                pass
            with closing(sqlite3.connect(path)) as package, package:
                _initialize(package, 'builtin', _version(source, 'source'))
                for table in ('entries', 'refs'):
                    package.executemany(f'INSERT INTO {table} VALUES(?,?,?,?)',
                                        source.execute(f'SELECT * FROM {table}'))
            return dict(path=str(path), revision=revision, count=count)
