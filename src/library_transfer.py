"""Portable, dependency-complete writing resources. Imports only propose changes."""
from collections import defaultdict
from contextlib import closing
import sqlite3

from source_review import Conflict
from writing_store import DEFAULT_PROFILE, KINDS, Snapshot, _initialize, _json, _references, _string, _views, _write


def document(scope, items):
    return dict(format='texscholar-library', version=1, scope=scope, items=list(items))


def _key(row):
    if not isinstance(row, dict) or not isinstance(row.get('kind'), str):
        raise Conflict('资源条目需要 kind 和 id。')
    key = row.get('id')
    if not isinstance(key, str) or not key.strip() or '\r' in key or '\n' in key:
        raise Conflict('资源 id 需要非空的单行文字。')
    return row['kind'], key


def read_document(value, scopes, kinds):
    if (not isinstance(value, dict) or set(value) != {'format', 'version', 'scope', 'items'}
            or value['format'] != 'texscholar-library' or type(value['version']) is not int
            or value['version'] != 1 or not isinstance(value['items'], list)):
        raise Conflict('需要版本 1 的 texscholar-library JSON 文件和 items 数组。')
    if value['scope'] not in scopes:
        raise Conflict('导入文件的作用域与目标库不兼容。')
    rows = {}
    for row in value['items']:
        kind, key = _key(row)
        if kind not in kinds:
            raise Conflict(f'未知资源类别 {kind}。')
        if (kind, key) in rows:
            raise Conflict(f'重复资源 {kind} {key}。')
        rows[kind, key] = row
    return rows


def _keys(items, available, label):
    if not isinstance(items, list):
        raise Conflict(f'{label} 需要条目数组。')
    keys = set()
    for item in items:
        key = _key(item)
        if set(item) != {'kind', 'id'} or key in keys or key not in available:
            raise Conflict(f'{label} 中的 {key[0]} {key[1]} 无效或重复。')
        keys.add(key)
    return keys


def select_keys(args, rows):
    if 'selection' not in args:
        return set(rows)
    selected = _keys(args['selection'], rows, 'selection')
    if not selected:
        raise Conflict('请至少选择一项资源。')
    return selected


def compare_rows(local, incoming, args):
    strategy = args.get('strategy', 'keep')
    if strategy not in ('keep', 'replace'):
        raise Conflict('冲突处理方式应为 keep 或 replace。')
    changes, conflicts = [], set()
    for key, after in incoming.items():
        before = local.get(key)
        status = 'new' if before is None else 'same' if _json(before) == _json(after) else 'conflict'
        if status == 'conflict':
            conflicts.add(key)
        changes.append(dict(kind=key[0], id=key[1], status=status, before=before, after=after))
    replace = _keys(args.get('replace', []), conflicts, 'replace')
    selected = [row for key, row in incoming.items() if key not in local
                or key in replace or (strategy == 'replace' and key in conflicts)]
    if args.get('action') == 'compare':
        all_keys = {_key(row) for row in args['document']['items']} if 'selection' in args else incoming
        for key, before in local.items():
            if key not in all_keys:
                changes.append(dict(kind=key[0], id=key[1], status='only_before', before=before, after=None))
    return changes, selected


def _validate(rows):
    # Use the same reference, inheritance and cycle checks as an approved batch.
    with closing(sqlite3.connect(':memory:')) as db:
        _initialize(db, 'source')
        _views(db, False)
        changes = (dict(kind=kind, id=key, op='upsert', before=None, after=row)
                   for (kind, key), row in rows.items())
        _write(db, changes, False, False)


def _global_rows(value):
    rows = read_document(value, ('personal', 'source'), KINDS)
    for (kind, key), row in rows.items():
        _string(key, 'id')
        if 'op' in row or 'batch_group' in row:
            raise Conflict(f'{kind} {key} 需要完整资源，不能包含提案操作。')
        # A virtual default in an empty store must not hide a missing document dependency.
        if (kind in ('slot', 'variant', 'link') and row.get('profile') == DEFAULT_PROFILE
                and ('profile', DEFAULT_PROFILE) not in rows):
            raise Conflict(f'{kind} {key} 缺少依赖 profile {DEFAULT_PROFILE}。')
    _validate(rows)
    return rows


def _subset(args, rows):
    selected = select_keys(args, rows)
    if len(selected) == len(rows):
        return rows, []
    forms, endpoints, children = defaultdict(set), defaultdict(set), defaultdict(set)
    for key, row in rows.items():
        if row['kind'] == 'expression':
            forms[row['concept']].add(key)
        elif row['kind'] == 'variant':
            for endpoint in ('*', row['id'], row.get('group')):
                endpoints[row['slot'], endpoint].add(key)
            if 'parent' in row:
                children[row['parent']].add(key)

    # Only link endpoints expand inherited groups to their descendant leaves.
    pending, included, linked = list(selected), set(), set()
    while pending:
        key = pending.pop()
        if key in included:
            continue
        included.add(key)
        if key not in rows:
            raise Conflict(f'缺少依赖 {key[0]} {key[1]}。')
        row = rows[key]
        for target, name in _references(row):
            if target != 'name' and not (row['kind'] == 'link' and target == 'variant'):
                pending.append((target, name))
        if row['kind'] == 'concept':
            pending.extend(forms[row['id']])
        if row['kind'] == 'link':
            for side in ('from', 'to'):
                matches = list(endpoints[row[side + '_slot'], row[side + '_id']])
                while matches:
                    variant = matches.pop()
                    if variant not in linked:
                        linked.add(variant)
                        pending.append(variant)
                        matches.extend(children[variant[1]])
    subset = {key: row for key, row in rows.items() if key in included}
    return subset, [dict(kind=kind, id=key) for kind, key in subset if (kind, key) not in selected]


def transfer(server, args):
    from writing_tasks import resources
    action, scope = args.get('action'), args.get('scope')
    if scope not in ('personal', 'source') or action not in ('catalog', 'export', 'preview', 'compare', 'import'):
        raise Conflict('请核对全局资源库的作用域和操作。')
    result = dict(revision=None, changes=[], dependencies=[], errors=[])
    if action != 'compare':
        store = resources(server.registrations.parent, scope == 'source')
        with store._open(scope) as (db, revision, _):
            view = Snapshot(db, revision)
            local = {_key(row): row for kind in KINDS for row in view.rows(kind)}
        if (action == 'import' or 'expected_revision' in args) and args.get('expected_revision') != revision:
            raise Conflict(f'库修订已变，请先读取 {revision}。')
        if action == 'catalog':
            return dict(revision=revision, items=list(local.values()))
        if action == 'export':
            rows, dependencies = _subset(args, local)
            _validate(rows)
            return dict(revision=revision, document=document(scope, rows.values()), dependencies=dependencies)
        result['revision'] = revision

    try:
        if action == 'compare':
            local = _global_rows(args.get('other'))
        elif 'other' in args:
            raise Conflict('仅文件比较可以指定 other。')
        incoming, result['dependencies'] = _subset(args, _global_rows(args.get('document')))
        result['changes'], selected = compare_rows(local, incoming, args)
        if action != 'compare' and selected:
            _validate({**local, **{_key(row): row for row in selected}})
    except Conflict as exc:
        if action == 'import':
            raise
        result['errors'].append(str(exc))
    if action != 'import':
        return result
    operation = _string(args.get('operation_id'), 'operation_id')
    if not selected:
        return dict(result, status='unchanged')
    proposal = store.propose(dict(scope=scope, expected_revision=revision, operation_id=operation, changes=selected))
    if proposal['status'] != 'pending':
        raise Conflict('导入提案已应用或已过期，请重新读取当前库。')
    return dict(result, status='pending', proposal_id=proposal['proposal_id'])
