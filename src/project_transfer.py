"""Transfer project vocabulary without allocating draft IDs to legacy terms."""
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

import terminology
from library_transfer import compare_rows, document, read_document, select_keys
from source_review import Conflict
from writing_tasks import fingerprint, resources, save_terms


def _key(term):
    # A legacy entry has no stable identity. Deduplicate only identical records.
    return 'term', term.get('id') or 'legacy:' + fingerprint(term)


def _records(terms):
    rows = {}
    for term in terms:
        key = _key(term)
        if key in rows and rows[key]['term'] != term:
            raise Conflict('术语 ID 与旧词条的导出键重名：' + key[1])
        rows[key] = dict(kind='term', id=key[1], term=term)
    return rows


def _read(value):
    rows = read_document(value, ('project',), ('term',))
    terms = []
    for row in rows.values():
        if set(row) != {'kind','id','term'} or not isinstance(row['term'], dict) or 'op' in row['term']:
            raise Conflict('项目术语需要完整的 {kind, id, term} 记录，不接受操作指令。')
        terms.append(row['term'])
    terminology.validate({'terms': terms})
    if rows != _records(terms):
        raise Conflict('项目术语 ID 或旧词条的导出键与内容不一致。')
    return rows


def _parents(term):
    return set(term.get('parents', [])) | ({term['concept']} if 'concept' in term else set())


def _select(args, rows):
    requested = select_keys(args, rows)
    included = set(requested)
    pending = list(requested)
    while pending:
        for name in _parents(rows[pending.pop()]['term']):
            key = ('term', name)
            if key not in included and key in rows and 'id' in rows[key]['term']:
                included.add(key)
                pending.append(key)
    return ({key: row for key, row in rows.items() if key in included},
            [dict(kind=k, id=i) for k,i in sorted(included - requested)])


def _check_dependencies(server, terms, selected):
    # Drafts resolve parents and concepts against project terms, then the
    # personal catalog. Do not copy personal resources into a project file.
    local = {term['id']: term for term in terms if 'id' in term}
    pending = [row['term'] for row in selected]
    graph, external = {}, set()
    while pending:
        term = pending.pop()
        if term.get('id') in graph:
            continue
        parents = _parents(term)
        if 'id' in term:
            graph[term['id']] = parents
        pending.extend(local[key] for key in parents if key in local)
        external.update(parents - local.keys())
    try:
        TopologicalSorter(graph).prepare()
    except CycleError as error:
        raise Conflict('本篇术语父链循环：' + ' → '.join(error.args[1])) from error
    ids = [key for key in external | graph.keys() if key.strip() == key and key.isprintable()]
    concepts = {row['id'] for row in resources(server.registrations.parent).rows('concept', ids=ids)} if ids else set()
    if external - concepts:
        raise Conflict('缺少本篇术语或个人库概念：' + '、'.join(sorted(external - concepts)))
    if concepts & graph.keys():
        raise Conflict('本篇术语 ID 与个人库概念重名：' + '、'.join(sorted(concepts & graph.keys())))


def transfer(server, args):
    action = args['action']
    revision = None
    if action != 'compare':
        if not isinstance(args.get('project'), str) or not Path(args['project']).is_absolute():
            raise Conflict('请选择已登记的论文项目。')
        root, _ = server.project(args['project'])
        data = terminology.read(root)
        revision = fingerprint(str(root), 'project', data['sha256'])
        if (action == 'import' or 'expected_revision' in args) and args.get('expected_revision') != revision:
            raise Conflict('本篇术语 revision 不符，请重新读取并预览。')
        local = _records(data['terms'])
        if action == 'catalog':
            return dict(revision=revision, items=list(local.values()))
        if action == 'export':
            rows, dependencies = _select(args, local)
            return dict(revision=revision, document=document('project', rows.values()), dependencies=dependencies)

    result = dict(revision=revision, changes=[], dependencies=[], errors=[])
    try:
        if action == 'compare':
            local = _read(args.get('other'))
        elif 'other' in args:
            raise Conflict('仅文件比较可以指定 other。')
        incoming, result['dependencies'] = _select(args, _read(args.get('document')))
        result['changes'], selected = compare_rows(local, incoming, args)
        if action == 'compare':
            return result
        # Preserve the order and multiplicity of existing records, including
        # identical legacy entries already present in a manually edited file.
        updates = {('term', row['id']): row['term'] for row in selected}
        terms = [updates.get(_key(term), term) for term in data['terms']]
        terms.extend(term for key, term in updates.items() if key not in local)
        terminology.validate({'terms': terms})
        terminology.check_author_rules_unchanged(data['terms'], terms)
        _check_dependencies(server, terms, selected)
    except Conflict as error:
        if action == 'import':
            raise
        result['errors'].append(str(error))
    if action != 'import':
        return result
    if not selected:
        return dict(result, status='unchanged')
    diff = [dict(id=key[1], before=local[key]['term'] if key in local else None, after=term)
            for key, term in updates.items()]
    saved = save_terms(root, data['sha256'], terms, diff)
    if saved['status'] == 'completed':
        result['revision'] = fingerprint(str(root), 'project', saved['sha256'])
    return dict(result, status=saved['status'])
