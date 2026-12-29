"""Resource projections and structured writing on the existing MCP and review paths."""
import json
from pathlib import Path
import sys

from source_review import Conflict, digest
import terminology


def fingerprint(*parts):
    return digest(json.dumps(parts, sort_keys=True, ensure_ascii=False, allow_nan=False).encode())


def resources(storage, source=False):
    from writing_store import WritingStore
    home = Path(storage) / 'writing-library'
    if source:
        config = home / 'maintainer.json'
        if not config.is_file():
            raise Conflict('维护者未配置发布源工作区。')
        workspace = Path(json.loads(config.read_text(encoding='utf-8-sig'))['workspace'])
        if not workspace.is_absolute() or not workspace.is_dir():
            raise Conflict('发布源工作区需为已配置的本机绝对目录。')
        home = workspace.resolve(strict=True)
    return WritingStore(home, Path(__file__).with_name('writing.sqlite'), source_enabled=source)


def file_changes(store, payload):
    """Only read a named JSON batch explicitly placed in the library inbox."""
    name = payload.pop('changes_file')
    if ('changes' in payload or 'proposal_id' in payload or not isinstance(name, str)
            or not name or Path(name).name != name or ':' in name or Path(name).suffix.lower() != '.json'):
        raise Conflict('changes_file 只接受 inbox 中单个 JSON 文件名，不能同时提供其他内容。')
    folder = store.home / 'inbox'
    path = folder / name
    if (not path.is_file() or any(part.is_symlink() or part.is_junction()
                                 for part in (store.home, folder, path))):
        raise Conflict('请将普通 JSON 变更数组放在当前资源库的 inbox 目录。')
    payload['changes'] = json.loads(path.read_text(encoding='utf-8-sig'))


def short_terms(data, ids, material):
    if not isinstance(ids, list) or not all(isinstance(key, str) for key in ids):
        raise Conflict('term_ids 需要 ID 数组。')
    words = material.casefold()
    wanted = set(ids)
    for i, term in enumerate(data['terms'], 1):
        names = [term['preferred'], *term.get('variants', []), *term.get('forms', {}).values()]
        if (term.get('id') in wanted or (term.get('author_rule') or {}).get('enforced')
                or any(name and name.casefold() in words and next(
                       terminology.literal_matches(name.casefold(), words)[0], None) for name in names)):
            yield term if 'id' in term else {**term, 'entry':i}


def compact_clips(packet):
    context = packet['context']
    clips = {}
    for file, rows in context.get('sources', {}).items():
        for row in rows:
            row['clip'] = len(clips) + 1
            clips[row['clip']] = (file, row)
    for rows, key in [(context.get('selections', []),'text'), (packet.get('evidence_scopes', []),'quote')]:
        for item in rows:
            for number, (file, row) in clips.items():
                a, b = item['start'] - row['start'], item['end'] - row['start']
                if file == item['file'] and 0 <= a <= b <= len(row['text']) and row['text'][a:b] == item[key]:
                    item.pop(key)
                    item['clip'] = number
                    break
    if 'ordered_materials' in packet:
        packet['ordered_materials'] = [{k:item[k] for k in ('kind','index')} for item in packet['ordered_materials']]
    # Keep nearby anchors and every block needed by the selected review items.
    required = {item.get('block_id') for item in context.get('items', {}).values()}
    for file, rows in context.get('blocks', {}).items():
        ranges = context['sources'].get(file, [])
        context['blocks'][file] = [row for row in rows if row['id'] in required or row.get('questions')
                                  or row.get('response_dependencies') or any(
                                      row['start'] <= clip['end'] and row['end'] >= clip['start'] for clip in ranges)]


def revision(root, version, terms, library, request):
    # Expanding an option list changes the view, not the writing constraints.
    return fingerprint(str(root), version, terms['sha256'], library,
                       {k:v for k,v in request.items() if k not in ('expand','term_ids')})


def project_context(server, root, args, packet):
    mode = args.get('mode')
    compact = args.get('projection', 'compact' if mode else 'full') == 'compact'
    if (mode not in (None,'draft','revise') or args.get('projection','full') not in ('compact','full')
            or type(args.get('reference_templates', False)) is not bool):
        raise Conflict('请核对写作模式、projection 和 reference_templates。')
    if not mode and not compact and not args.get('reference_templates'):
        if packet.get('initialized') is not False:
            packet['terminology'] = terminology.read(root)
        return packet
    data = terminology.read(root)
    if mode:
        packet['mode'] = mode
    if compact:
        compact_clips(packet)
    if mode == 'draft' or args.get('reference_templates'):
        request = args.get('draft', {})
        if not isinstance(request, dict):
            raise Conflict('draft 需要对象。')
        store = resources(server.registrations.parent)
        if 'slots' in request:
            from draft_engine import prepare
            with store.snapshot() as view:
                packet['draft'] = prepare(view, data['terms'], request)
            if mode == 'draft':
                packet['context_revision'] = revision(root, packet['plugin_version'], data, view.revision, request)
        else:
            filters = {k:request[k] for k in ('profile','section','group','role','limit') if k in request}
            filters.setdefault('profile','method_experiment')
            query = {'kind':'slot', 'scope':'personal', **filters}
            packet['draft'] = {**store.query(query),
                               'next':'选择句位后用 draft.slots 重读。没有可用句位时请先建库，不降级为自由起稿。'}
            if packet['draft']['cursor']:
                packet['draft']['next_query'] = query
    if not compact:
        packet['terminology'] = data
        return packet
    context = packet['context']
    texts = [row['text'] for rows in context.get('sources', {}).values() for row in rows]
    texts.extend(row.get('quote','') for row in packet.get('evidence_scopes', []))
    texts.extend(json.dumps(context.get(key, {}), ensure_ascii=False) for key in ('items','questions','author_comments'))
    selected = short_terms(data, args.get('term_ids', []), '\n'.join(texts))
    shown = {t['id'] for t in packet.get('draft', {}).get('terms', []) if t['library'] == 'paper'}
    packet['terminology'] = {'partial': True, 'terms':[t for t in selected if t.get('id') not in shown],
                             'total':len(data['terms'])}
    receipt = fingerprint(str(root), packet['plugin_version'], data['sha256'], mode,
                          packet['terminology'], packet.get('draft'), packet.get('context_revision'))
    packet['resources_receipt'] = receipt
    if args.get('known_resources') == receipt:
        packet.pop('terminology')
        packet.pop('draft', None)
        packet['resources_reused'] = True
    return packet


def render_options(server, root, data, version, spec, choices):
    from draft_engine import render
    request = spec.get('draft')
    if not isinstance(request, dict):
        raise Conflict('起稿需传入 read_context 使用的 draft。')
    store = resources(server.registrations.parent)
    with store.snapshot() as view:
        before = view.revision
        if spec.get('context_revision') != revision(root, version, data, before, request):
            raise Conflict('起稿任务、模板或术语版本已变化，请重新 read_context。')
        results = [render(view, data['terms'], request, sentences) for sentences in choices]
    if before != store.revision() or data['sha256'] != terminology.read(root)['sha256']:
        raise Conflict('渲染期间资源发生变化，请重新 read_context。')
    return before, results


def materialize(server, root, review, spec, data, version, edit):
    mode = spec.get('mode')
    block_id = (edit or spec).get('block_id')
    block = review.state.get('blocks', {}).get(block_id, {})
    options = spec.get('options', [])
    if mode != 'draft':
        if mode not in (None,'revise') or ('draft' in spec or 'context_revision' in spec
                or isinstance(options,list) and any(isinstance(o, dict) and 'sentences' in o for o in options)):
            raise Conflict('结构化起稿需指定 mode=draft，修改请提交 after。')
        if block.get('mode') == 'draft' and (not edit or mode != 'revise' and
                not review.payload(edit).get('draft_origin', {}).get('revised')):
            raise Conflict('起稿槽只接受逐句 JSON。已有待审候选可明确转入 mode=revise。')
        return spec, None, {}
    if block.get('kind') != 'slot' or (edit or spec).get('kind') != 'manuscript':
        raise Conflict('起稿仅限已登记的正文空插入槽。')
    text = review.read(block['file'])
    row = review.block_row(text, block['file'], block_id)
    if row['start'] != row['end'] or spec.get('before','') != '' or (edit and review.payload(edit)['before']):
        raise Conflict('已有文字请使用修改模式。')
    if not edit and spec.get('source_revision') != review.source_digest(text):
        raise Conflict('正文版本缺失或过期，请重新定位起稿槽。')
    if ('after' in spec or not isinstance(options,list) or not 1 <= len(options) <= 3
            or any(not isinstance(o,dict) or 'sentences' not in o or
                   set(o) - {'label','reason','summary','sentences'} for o in options)):
        raise Conflict('起稿只接受 options[].sentences，禁止直接提交整句 after。')
    library, results = render_options(server, root, data, version, spec, [o['sentences'] for o in options])
    origin = {'revision':library, 'terminology':data['sha256'], 'context_revision':spec['context_revision'],
              'options':{}}
    normalized, warnings = [], {}
    left, right = text[:row['start']], text[row['end']:]
    prefix = '' if not left or left.endswith(('\n\n','\r\n\r\n')) else '\n'
    suffix = '\n' if not right or right.startswith(('\n','\r')) else '\n\n'
    for option, result in zip(options, results):
        label = option.get('label')
        origin['options'][label] = result['provenance']
        if result['warnings']:
            warnings[label] = result['warnings']
        normalized.append({**{k:v for k,v in option.items() if k != 'sentences'},
                           'after':prefix + result['text'] + suffix})
    if not edit:
        block['mode'] = 'draft'
    return {**spec, 'options':normalized}, origin, warnings


def project_library(server, args, change):
    root, _ = server.project(args['project'])
    data = terminology.read(root)
    # Partial reads must not supply a full-replacement receipt.
    rev = fingerprint(str(root), 'project', data['sha256'])
    if not change:
        from writing_store import page
        limit, offset, identity = page(args, rev)
        rows = data['terms']
        ids = args.get('ids')
        if ids is not None and (not isinstance(ids, list) or not all(isinstance(k,str) for k in ids)):
            raise Conflict('ids 需要字符串数组。')
        query = args.get('q', '')
        if not isinstance(query,str):
            raise Conflict('q 必须是文字。')
        fields = args.get('fields')
        if fields is not None and (not isinstance(fields,list) or not all(isinstance(k,str) for k in fields)):
            raise Conflict('fields 必须是字段名数组。')
        matches = []
        for index, row in enumerate(rows, 1):
            if ids is not None and row.get('id') not in ids:
                continue
            if args.get('concept') and row.get('concept') != args['concept']:
                continue
            if query and query.casefold() not in json.dumps(row,ensure_ascii=False).casefold():
                continue
            matches.append({k:v for k,v in row.items() if fields is None or k in fields or k == 'id'}
                           | ({} if 'id' in row else {'entry':index}))
        end = offset + limit
        return {'scope':'project', 'revision':rev, 'items':matches[offset:end],
                'remaining':max(0,len(matches)-end),'cursor':f'{identity}:{end}' if end < len(matches) else None}
    if set(args) - {'scope','action','project','expected_plugin_version','expected_revision','changes'}:
        raise Conflict('本篇术语只接受版本化 changes 增量。')
    if args['action'] != 'patch' or args.get('expected_revision') != rev:
        raise Conflict('本篇术语只接受 patch，请先读取当前 revision。')
    rows, diff = terminology.patch(data['terms'], args.get('changes'))
    if not diff:
        return {'status':'unchanged', 'revision':rev}
    result = save_terms(root, data['sha256'], rows, diff)
    if result.get('status') == 'completed':
        return {'status':'completed', 'revision':fingerprint(str(root),'project',result['sha256']),
                'changed':[item['id'] for item in diff]}
    return result


def save_terms(root, expected, rows, diff=None):
    """Full-table writes cannot silently change the approved vocabulary for drafts."""
    from source_review import writer_lock_at
    data = {'terms':rows}
    terminology.validate(data)
    before = terminology.read(root)
    if before['sha256'] != expected:
        raise Conflict('术语库已变化，请重新读取。')
    terminology.check_author_rules_unchanged(before['terms'], rows)
    if diff is None and before['terms'] != rows and any('id' in t for t in before['terms'] + rows):
        diff = {'before':before['terms'], 'after':rows}
    if diff:
        confirmation = ask_host(root, {'action':'confirm_term_patch','changes':diff})
        if confirmation.get('status') != 'confirmed':
            return {'status':'cancelled'}
    with writer_lock_at(root / '.codex-review'):
        if terminology.read(root)['sha256'] != expected:
            raise Conflict('术语库已变化，请重新读取。')
        result = ask_host(root, {'action':'write_terminology','expected_sha256':expected,
                                 'text':json.dumps(data,ensure_ascii=False,indent=2)+'\n'})
        if result.get('status') not in ('cancelled','completed'):
            raise Conflict('术语库保存结果不明确；请重新读取核对。')
        return result


def ask_host(root, operation):
    from review_host_client import HostSession, HostError
    try:
        with HostSession(root, reserve=False) as host:
            return host.plugin_operation(operation)
    except HostError as error:
        raise Conflict(str(error)) from error


def dispatch(server, name, args, version):
    if name == 'library_transfer':
        if args['action'] not in ('catalog','export','compare','preview','import'):
            raise Conflict('未知资源库导入导出操作。')
        if args['scope'] == 'project':
            from project_transfer import transfer
        elif args['scope'] in ('personal','source'):
            from library_transfer import transfer
        else:
            raise Conflict('未知库作用域。')
        return transfer(server, args)
    if name == 'render_draft':
        root, _ = server.project(args['project'])
        _, (result,) = render_options(server, root, terminology.read(root), version, args, [args['sentences']])
        return {'text':result['text'], 'warnings':result['warnings']}
    change = name == 'library_change'
    if not change and args.get('kind') == 'help':
        return {
            'scope':'personal (default), source (configured maintainer), project (registered project path)',
            'query':'Omit kind for revision. Filter by ids, q, fields, limit, cursor. kind=proposal lists pending and stale proposals. proposal_id for diff, operation_id for status.',
            'propose':'action=propose, scope, expected_revision, unique operation_id, changes [{kind,id,op?:upsert|delete|reset,batch_group?,...full record}]. To subset instead pass proposal_id with include_groups or exclude_ids and a new operation_id.',
            'file':'Instead of changes, pass changes_file with one JSON array filename placed by the maintainer in the selected library inbox.',
            'confirm':'action=request_apply, scope, proposal_id and registered project, or apply the ID in VS Code. Deletions prompt before applying.',
            'project':'action=patch, project, scope=project, expected_revision, changes [{id,entry? (legacy row),preferred?,meaning?,concept?,parents?,forms?:{name:text},...}]. Deletions prompt before applying.',
            'records':{'profile':'name','slot':'profile, section, group, role, order?',
                'variant':'profile, slot, parent?, group?, text with {field} on leaves, fields:{field:{type,concept?,form?,choices?}}, when?, requires?, defines?',
                'link':'profile, from_slot, to_slot, from_id, to_id (leaf/group/*), rule allow|prefer|deny, when?',
                'concept':'preferred, aliases?, parents?, meaning?', 'expression':'concept, form, text, when?'},
            'draft':'read_context(mode=draft,draft={slots:[ids],previous?:{slot,variant},next?,locked?,bindings?,facts?,defined?,used?,expand?,term_ids?}). render_draft then spec.mode=draft with same draft and context_revision, options[].sentences=[{slot,variant,fills}]. Fill term with {term,form?,expression?}, phrase from choices, number, symbol, citation key or reference label.'}
    scope = args.get('scope','personal')
    if scope == 'project':
        return project_library(server, args, change)
    if scope not in ('personal','source'):
        raise Conflict('未知库作用域。')
    store = resources(server.registrations.parent, scope == 'source')
    payload = {k:v for k,v in args.items() if k not in ('action','project','expected_plugin_version')}
    if not change:
        return store.query({**payload, 'scope':scope})
    if args['action'] == 'propose':
        if 'changes_file' in payload:
            file_changes(store, payload)
        return store.propose(payload)
    if args['action'] != 'request_apply' or set(payload) != {'scope','proposal_id'}:
        raise Conflict('全局库只支持 propose 或按 proposal_id 请求宿主 request_apply。')
    proposal = payload['proposal_id']
    if not isinstance(proposal, str) or not proposal.startswith(scope + '-'):
        raise Conflict('请核对提案作用域。')
    if not args.get('project'):
        result = store.diff(proposal)
        if result['status'] != 'pending':
            result.pop('changes')
            return result
        return {'status':'needs_confirmation','proposal_id':proposal,'next':'在资源库的提案管理中应用，或指定已登记的项目。'}
    root, _ = server.project(args['project'])
    return ask_host(root, {'action':'confirm_library_change','proposal_id':proposal})


def host_command(storage, args):
    # Only the local editor invokes apply, after showing an immutable diff.
    if args['action'] == 'tool':
        from mcp_server import Server
        if args['name'] not in ('library_query','library_change','library_transfer','read_context','render_draft',
                                'prepare_block','propose_options','rework_options'):
            raise Conflict('不支持的写作面板操作。')
        return Server(Path(storage)/'mcp-workspaces').call(args['name'], args['params'])
    proposal = args['proposal_id']
    store = resources(storage, proposal.startswith('source-'))
    if args['action'] == 'diff':
        diff = store.diff(proposal)
        if diff['status'] != 'pending':
            diff.pop('changes', None)
        return diff
    if args['action'] == 'apply':
        return store.apply(proposal, args['expected_revision'])
    raise Conflict('未知资源库宿主操作。')


if __name__ == '__main__':
    try:
        print(json.dumps(host_command(Path(sys.argv[1]), json.load(sys.stdin)),ensure_ascii=False))
    except (Conflict, OSError, ValueError, KeyError, TypeError) as exc:
        sys.exit(str(exc))
