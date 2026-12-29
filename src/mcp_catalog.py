"""Expose frequent MCP tools directly and route less common actions to their original contracts."""
from source_review import Conflict


_CATALOG = {
    'editor_info': (
        'Inspect the editor, tools, settings or plugin version. Supply project, plus file for source.',
        ('read_editor_host', 'check_plugin_updates', 'read_editor_source', 'inspect_editor_environment',
         'read_ai_setup_prompt', 'read_editor_review', 'read_plugin_settings')),
    'paper_info': (
        'Read paper data. Supply project, plus state for background or kind/key/files for references.',
        ('read_terminology', 'find_reference_usages', 'inspect_final_review',
         'read_paper_background', 'list_submission_files')),
    'paper_settings': (
        'Supply project and either expected_sha256/terms, state/revision/entries or role spec from the matching read. '
        'For authorized cross-paper preferences omit project and pass profile_id, revision and entries.',
        ('write_terminology', 'write_paper_background', 'write_file_roles', 'write_personal_prompts')),
    'editor_navigation': (
        'Navigate without compiling. Supply project and file, question, view or review target {owner,session,id,version}.',
        ('open_project_pdf', 'locate_review_question_source', 'open_plugin_view', 'open_editor_review', 'locate_review_pdf')),
    'editor_build': (
        'Supply project. Save/build an open file using file, expected_version and expected_sha256, '
        'or update a review PDF using target {owner,session,id,version}. Build dispatch alone cannot verify success.',
        ('compile_project_file', 'update_review_pdf')),
    'writing_session': (
        'Supply project. Prepare a task with mode, manage temporary materials by method, '
        'or save feedback with target and note. Does not send to an agent.',
        ('prepare_writing_task', 'manage_task_materials', 'request_review_feedback')),
    'review_blocks': (
        'Repair or reconcile a block with project, state, expected_sha256 and spec or id/version/source_revision. '
        'Preview with apply=false and apply against the same revision.',
        ('reassociate_block', 'sync_block')),
    'project_export': (
        'Export to a new absolute ZIP destination for project. Private snapshots include candidates and notes. '
        'Clean submission requires documents and files from list_submission_files.',
        ('export_review_snapshot', 'export_submission')),
    'git_backup': (
        'Commit and push to configured private origin/master. Supply project, purpose and selected files '
        'or checkpoint owner. Checkpoint compacts finished records after successful push.',
        ('backup_project', 'checkpoint_accepted_results')),
}
GROUPS = {group: actions for group, (_, actions) in _CATALOG.items()}
_ROUTES = {action: group for group, actions in GROUPS.items() for action in actions}
_FIND = ('find_action',
         'Find original actions by exact names, group or keyword query. Set full=true for original inputSchema. '
         'Call the returned tool with {action:name,params:original arguments} or just the arguments for group direct.',
         {'type': 'object', 'additionalProperties': False, 'required': [], 'properties': {
             'names': {'type': 'array', 'minItems': 1, 'items': {'type': 'string'}},
             'group': {'type': 'string', 'enum': ['direct', *GROUPS]},
             'query': {'type': 'string'}, 'full': {'type': 'boolean', 'default': False}}}, True)
_TYPES = {dict: 'object', list: 'array', str: 'string', int: 'integer', bool: 'boolean', type(None): 'null'}


def compact_tools(tools):
    available = {name: read for name, _, _, read in tools}
    result = []
    for name, description, schema, read in tools:
        if name in _ROUTES:
            continue
        if name == 'library_query':
            description += ' Use singular kind: profile, slot, variant, link, concept, expression or proposal. Omit kind for project terms.'
        # The shared version guidance is in initialize. Preserve the full input for lookup.
        properties = schema['properties']
        if 'expected_plugin_version' in properties:
            schema = dict(schema, properties=dict(properties, expected_plugin_version={'type': 'string'}))
        result.append((name, description, schema, read))
    for group, (description, actions) in _CATALOG.items():
        names = [action for action in actions if action in available]
        if not names:
            continue
        read = available[names[0]]
        if any(available[name] != read for name in names):
            raise Conflict(f'{group} 不能混合只读和写入操作。')
        schema = {'type': 'object', 'additionalProperties': False, 'required': ['action', 'params'],
                  'properties': {'action': {'type': 'string', 'enum': names}, 'params': {'type': 'object'}}}
        result.append((group, description, schema, read))
    return [*result, _FIND]


def _check(value, schema, path):
    """Check the schema fields used inside grouped params, which are opaque to the MCP client."""
    types = schema.get('type')
    kind = _TYPES.get(type(value))
    if types and kind not in (types if isinstance(types, list) else [types]):
        raise Conflict(f'{path} 类型不符，需要 {types}。')
    if 'enum' in schema and value not in schema['enum']:
        raise Conflict(f'{path} 需要从 {schema["enum"]} 中选择。')
    if 'minimum' in schema and value < schema['minimum']:
        raise Conflict(f'{path} 不能小于 {schema["minimum"]}。')
    if kind == 'object':
        for key in schema.get('required', ()):
            if key not in value:
                raise Conflict(f'{path} 缺少 {key}。')
        for key, item in value.items():
            child = schema.get('properties', {}).get(key, schema.get('additionalProperties'))
            if child is False:
                raise Conflict(f'{path} 不支持参数 {key}。')
            if isinstance(child, dict):
                _check(item, child, f'{path}.{key}')
    elif kind == 'array':
        if len(value) < schema.get('minItems', 0):
            raise Conflict(f'{path} 至少需要 {schema["minItems"]} 项。')
        if 'items' in schema:
            for index, item in enumerate(value):
                _check(item, schema['items'], f'{path}[{index}]')


def resolve(tools, name, args):
    if not isinstance(name, str) or not isinstance(args, dict):
        raise Conflict('请提供工具名和参数对象。')
    if name == 'find_action':
        return name, args
    grouped = name in GROUPS
    if grouped:
        if set(args) != {'action', 'params'} or args['action'] not in GROUPS[name]:
            raise Conflict(f'{name} 需要本组的 action 和原参数对象 params。')
        name, args = args['action'], args['params']
    for original, _, schema, _ in tools:
        if name == original:
            if grouped:
                _check(args, schema, f'{name}.params')
            return name, args
    raise Conflict(f'未知操作 {name}。请用 find_action 查询。')


def lookup(tools, args):
    _check(args, _FIND[2], 'find_action')
    catalog = {name: (description, schema, read) for name, description, schema, read in tools}
    names = args.get('names', catalog)
    query = args.get('query', '').strip().casefold().replace('_', ' ')
    if 'query' in args and not query.strip():
        raise Conflict('query 需要非空关键词。')
    result = []
    for name in names:
        if name not in catalog:
            raise Conflict(f'未知操作 {name}。')
        description, schema, read = catalog[name]
        group = _ROUTES.get(name, 'direct')
        if 'group' in args and args['group'] != group:
            continue
        if query and query not in f'{name} {group} {description}'.casefold().replace('_', ' '):
            continue
        item = dict(name=name, tool=_ROUTES.get(name, name), group=group, readOnly=read,
                    required=schema.get('required', []), description=description.split('. ', 1)[0])
        if args.get('full'):
            item.update(inputSchema=schema, description=description)
        result.append(item)
    return {'actions': result}
