"""MCP discovery and routing contracts for existing clients and grouped calls."""
import json
import os
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from uuid import UUID

from mcp_catalog import resolve
from mcp_server import Server, TOOLS, VERSION
from source_review import Conflict
from test_paths import fixture_root


def tools(server):
    return server.message({'id':1, 'method':'tools/list'})['result']['tools']


def invoke(server, name, args):
    return server.message({'id':2, 'method':'tools/call',
                           'params':{'name':name, 'arguments':args}})['result']


def sample(schema):
    """Build required dispatch fields only. No routed operation is executed."""
    if 'enum' in schema:
        return schema['enum'][0]
    kind = schema.get('type')
    if kind == 'object':
        return {key:sample(schema['properties'][key]) for key in schema.get('required', [])}
    if kind == 'array':
        return [sample(schema['items'])]
    if isinstance(kind, list) and 'null' in kind:
        return None
    return {'integer':schema.get('minimum', 1), 'boolean':False, 'string':'sample'}[kind]


class Catalog(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ['TEXSCHOLAR_MCP_CATALOG'] = 'compact'
        self.home = Path(tempfile.mkdtemp(prefix='catalog-', dir=fixture_root()))
        self.server = Server(self.home / 'mcp-workspaces')

    def test_all_actions_resolve_once_with_original_arguments_and_permissions(self):
        listing = tools(self.server)
        public = {tool['name']:tool for tool in listing}
        self.assertEqual(len(public), len(listing))
        self.assertTrue(public['find_action']['annotations']['readOnlyHint'])
        source = {name:(spec, read) for name, _, spec, read in TOOLS}
        advertised = []
        for name, tool in public.items():
            if name == 'find_action':
                continue
            spec = tool['inputSchema']
            if name in source:
                actions = [name]
                expected = deepcopy(source[name][0])
                expected['properties'].get('expected_plugin_version', {}).pop('description', None)
                self.assertEqual(spec, expected)
            else:
                actions = spec['properties']['action']['enum']
                self.assertTrue(actions)
                self.assertCountEqual(spec['required'], ['action','params'])
                self.assertFalse(spec['additionalProperties'])
            for action in actions:
                with self.subTest(tool=name, action=action):
                    advertised.append(action)
                    original, read = source[action]
                    self.assertEqual(tool['annotations']['readOnlyHint'], read)
                    self.assertEqual(tool['annotations']['destructiveHint'], not read)
                    self.assertFalse(tool['annotations']['openWorldHint'])
                    params = sample(original)
                    args = dict(action=action, params=params) if name != action else params
                    self.assertEqual(resolve(TOOLS, name, args), (action, params))
                    self.assertEqual(resolve(TOOLS, action, params), (action, params))
                    with patch.object(self.server, 'call', return_value={'complete':True}) as dispatch:
                        self.assertFalse(invoke(self.server, name, args)['isError'])
                        dispatch.assert_called_once_with(action, params)
        self.assertCountEqual(advertised, list(source))

    def test_common_paper_tasks_keep_named_tools_without_an_index_lookup(self):
        names = {row['name'] for row in tools(self.server)}
        library = next(row for row in tools(self.server) if row['name'] == 'library_query')
        self.assertRegex(library['description'], r'\bconcept\b')
        self.assertTrue({'read_context', 'list_sections', 'get_instructions', 'read_file_roles',
                         'read_personal_prompts', 'read_feedback', 'read_candidate_version',
                         'render_draft', 'library_query', 'library_transfer', 'prepare_block',
                         'submit_options', 'propose_options', 'rework_options', 'accept_options',
                         'reject_options', 'request_review_decision'} <= names)

    def test_find_action_returns_the_callable_tool_and_exact_schema(self):
        entries = self.server.call('find_action', {})['actions']
        self.assertCountEqual([entry['name'] for entry in entries], [name for name, *_ in TOOLS])
        public = {tool['name']:tool for tool in tools(self.server)}
        original = {name:(spec, read) for name, _, spec, read in TOOLS}
        for entry in entries:
            name, tool = entry['name'], entry['tool']
            spec, read = original[name]
            self.assertNotIn('inputSchema', entry)
            self.assertEqual(entry['readOnly'], read)
            self.assertCountEqual(entry['required'], spec['required'])
            if entry['group'] == 'direct':
                self.assertEqual(name, tool)
                self.assertIn(tool, public)
            else:
                self.assertEqual(tool, entry['group'])
                self.assertIn(name, public[tool]['inputSchema']['properties']['action']['enum'])
        names = ['read_terminology','write_terminology','accept_options']
        exact = invoke(self.server, 'find_action', dict(names=names, full=True))
        self.assertFalse(exact['isError'])
        rows = exact['structuredContent']['actions']
        self.assertCountEqual([row['name'] for row in rows], names)
        for row in rows:
            self.assertEqual(row['inputSchema'], original[row['name']][0])
        matches = self.server.call('find_action', dict(group='paper_info',query='terminology'))['actions']
        self.assertEqual([row['name'] for row in matches], ['read_terminology'])
        for args in [dict(full=1), dict(group='unregistered'), dict(names='accept_options'),
                     dict(names=['unregistered']), dict(names=[]), dict(execute=True)]:
            self.assertTrue(invoke(self.server, 'find_action', args)['isError'])

    def test_wrong_routes_and_bad_nested_arguments_never_reach_writers(self):
        params = dict(profile_id=None,revision=0,entries=[dict(category='review',text='例句',enabled=True)])
        call = dict(action='write_personal_prompts',params=params)
        with patch('paper_background.write_personal') as writer:
            for tool in ['editor_info','paper_info','writing_session','find_action']:
                self.assertTrue(invoke(self.server, tool, call)['isError'], tool)
            for bad in [dict(call, confirmed=True), dict(call, action='unknown'),
                        dict(call, action='request_project_reset'), dict(call,params=[]),
                        dict(call,params=dict(params,extra='value')), dict(call,params=dict(params, revision=True)),
                        dict(call,params=dict(params, revision=-1)), dict(call,params={'entries':[]}),
                        dict(call,params=dict(params,entries=[dict(params['entries'][0],extra='value')])),
                        dict(call,params=dict(params,entries=[dict(params['entries'][0],category='invalid')])),
                        dict(call,params=dict(params,expected_plugin_version='0.0.0'))]:
                with self.subTest(arguments=bad):
                    self.assertTrue(invoke(self.server, 'paper_settings', bad)['isError'])
            writer.assert_not_called()
        self.assertEqual(self.server.call('read_personal_prompts', {})['entries'], [])

    def test_grouped_and_old_calls_use_the_same_registered_read_and_versioned_write(self):
        project = self.home / 'paper'
        folder = project / '.codex-review'
        folder.mkdir(parents=True)
        terms = [{'preferred':'术语示例'}]
        (folder / 'terminology.json').write_text(json.dumps({'terms':terms}), encoding='utf-8')
        self.server.registrations.mkdir()
        (self.server.registrations / 'fixture.json').write_text(json.dumps({'roots':[str(project)]}), encoding='utf-8')
        params = dict(project=str(project),expected_plugin_version=VERSION)
        grouped = self.server.call('paper_info', dict(action='read_terminology',params=params))
        self.assertEqual(grouped, self.server.call('read_terminology', params))
        self.assertEqual(grouped['terms'], terms)
        with self.assertRaises(Conflict):
            self.server.call('paper_info', dict(action='read_terminology',params={'project':str(self.home)}))

        second = Server(self.home / 'other-profile' / 'mcp-workspaces')
        second.registrations.mkdir(parents=True)
        values = dict(profile_id=None, revision=0, entries=[dict(category='writing',text='合成要求',enabled=True)])
        request = dict(action='write_personal_prompts',params=values)
        with patch('paper_background.uuid.uuid4', return_value=UUID(int=1)):
            saved = self.server.call('paper_settings', request)
            self.assertEqual(saved, second.call('write_personal_prompts', values))
        self.assertEqual(saved, self.server.call('read_personal_prompts', {}))
        self.assertTrue(invoke(self.server, 'paper_settings', request)['isError'])
        self.assertEqual(saved, self.server.call('read_personal_prompts', {}))

    def test_accept_and_submit_preserve_partial_results_and_original_arguments(self):
        public = {tool['name']:tool for tool in tools(self.server)}
        base = dict(project=str(self.home), state='.codex-review/state.json',
                    expected_sha256='a'*64, expected_plugin_version=VERSION)
        accept = dict(base, session='batch', apply=False, operations=[dict(id='1',version='v1',option='B')])
        submit = dict(base, operations=[dict(operation='link_questions',id=i,version='v1',question_refs=['Q'])
                                        for i in ('1','2')],question_pool={'Q':dict(id='Q',file='q.txt',quote='Why?')})
        for name, handler, args, partial in [
                ('accept_options','accept_options',accept,dict(status='conflict',accepted=[],conflicts=[{'id':'1'}])),
                ('submit_options','submit',submit,dict(failed_index=1,results=[{'index':0,'sha256':'b'*64}]))]:
            self.assertIn(name, public)
            for complete in (False, True):
                response = {'complete':True} if complete else dict(partial, complete=False)
                with patch.object(self.server, handler, return_value=response) as operation:
                    result = invoke(self.server, name, args)
                operation.assert_called_once_with(args)
                self.assertEqual(result['isError'], not complete)
                self.assertEqual(result['structuredContent'], response)
                self.assertEqual(json.loads(result['content'][0]['text']), response)

    def test_full_listing_is_the_original_contract_bound_to_one_server(self):
        compact = tools(self.server)
        with patch.dict(os.environ, TEXSCHOLAR_MCP_CATALOG='full'):
            full = Server(self.server.registrations)
            self.assertEqual(tools(self.server), compact)
        os.environ.pop('TEXSCHOLAR_MCP_CATALOG')
        self.assertEqual(tools(Server(self.server.registrations)), tools(full))
        self.assertEqual(tools(full), [
            dict(name=name, description=description, inputSchema=spec,
                 annotations=dict(readOnlyHint=read,destructiveHint=not read,openWorldHint=False))
            for name, description, spec, read in TOOLS])
        self.assertEqual(full.call('read_personal_prompts', {}), self.server.call('read_personal_prompts', {}))
