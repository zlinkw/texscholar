"""End-to-end MCP writing tests using only the isolated native review fixtures."""
import json
import unittest
from unittest.mock import patch

import mcp_test
import native_review_test
from source_review import Conflict, Review, digest
from writing_tasks import host_command


class WritingTasks(unittest.TestCase):
    def test_pending_list_and_stale_diff_precede_confirmation(self):
        a, b = self.propose('first'), self.propose('second')
        query = dict(scope='personal', kind='proposal', limit=1)
        page = self.server.call('library_query', query)
        self.assertEqual(page['remaining'], 1)
        self.assertEqual(dict(page['items'][0], plugin_version=page['plugin_version']), b)
        self.confirm(a)
        with self.assertRaises(Conflict):
            self.server.call('library_query', dict(query, cursor=page['cursor']))
        remaining = self.server.call('library_query', query)['items']
        self.assertEqual(len(remaining), 1)
        self.assertEqual(remaining[0]['status'], 'stale')
        self.assertEqual(self.server.call('library_change',dict(scope='personal', action='request_apply',
                         proposal_id=b['proposal_id']))['conflicts'],remaining[0]['conflicts'])
        for result in (self.server.call('library_query',dict(operation_id='second')),
                       host_command(self.root, dict(action='diff',proposal_id=b['proposal_id']))):
            self.assertEqual(result['status'],'stale')
            self.assertIn('concept method',result['conflicts'])
        with self.assertRaises(Conflict):
            self.confirm(b)

    def test_scoped_editor_requests_are_not_arbitrary_commands(self):
        with patch('writing_tasks.ask_host', return_value={'status':'cancelled'}) as host:
            for name, extra in [('request_editor_action',dict(action='writing_library')),
                                ('prepare_writing_task',dict(mode='revise',scopes=[dict(file='main.tex',quote='The model is strong and fast.')])),
                                ('request_review_feedback',dict(target={'id':'3'},note=dict(side='original',
                                    start=0,end=0,quote='',text='Explain.')))]:
                result=self.server.call(name,dict(project=str(self.root),**extra))
                self.assertEqual(result['status'],'cancelled')
            self.assertEqual(host.call_count,3)
            for op in ['workbench.action.closeWindow','__proto__','constructor']:
                with self.assertRaises(Conflict):
                    self.server.call('request_editor_action',dict(project=str(self.root),action=op))
            self.assertEqual(host.call_count,3)

    apply = mcp_test.MCP.apply
    review = mcp_test.MCP.review

    def setUp(self):
        mcp_test.MCP.setUp(self)
        native_review_test.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        self.server = mcp_test.MCP.server(self)
        self.base = dict(project=str(self.root),state='.codex-review/state.json')
        self.path = self.root / '.codex-review' / 'terminology.json'
        self.path.write_text(json.dumps({'terms':[{'preferred':'legacy'},
            {'id':'mine','preferred':'model','concept':'method','forms':{'plural':'models'}},
            {'id':'other','preferred':'unrelated material'}]}), encoding='utf-8')

    def current(self):
        return Review(self.root, self.base['state'], 'missing-git')

    def propose(self, key='batch'):
        rev = self.server.call('library_query', {})['revision']
        return self.server.call('library_change', dict(scope='personal',action='propose',
            expected_revision=rev,operation_id=key,changes=[
                dict(kind='concept',id='method',preferred='method'),
                dict(kind='slot',id='s',section='methods',group='overview',role='name'),
                dict(kind='variant',id='v',slot='s',text='We use {m}.',fields={'m':{'type':'term','concept':'method','form':'plural'}})]))

    def confirm(self, proposal):
        return host_command(self.root, dict(action='apply',proposal_id=proposal['proposal_id'],expected_revision=proposal['revision']))

    def test_libraries_no_project_no_unconfirmed_writes_or_stale_confirmation(self):
        self.assertIn('records', self.server.call('library_query',{'kind':'help'}))
        with self.assertRaises(Conflict):
            self.server.call('library_query',dict(scope='source'))
        context = self.server.call('read_context', {**self.base,'mode':'draft'})
        self.assertEqual(context['draft']['items'],[])
        self.assertFalse((self.root/'writing-library').exists())
        first, other = self.propose(), self.propose('other')
        ref = dict(scope='personal',proposal_id=first['proposal_id'])
        self.assertEqual(self.server.call('library_query',ref)['status'],'pending')
        self.assertEqual(self.server.call('library_query',dict(kind='slot'))['items'],[])
        for action in [dict(action='apply'),dict(action='request_apply',confirmed=True)]:
            with self.assertRaises(Conflict):
                self.server.call('library_change',{**ref,**action})
        self.assertEqual(self.server.call('library_change',dict(**ref,action='request_apply'))['status'],'needs_confirmation')
        self.confirm(first)
        self.assertEqual(self.server.call('library_query',dict(operation_id='batch'))['status'],'applied')
        with self.assertRaises(Conflict):
            self.confirm(other)

    def test_catalog_cursor_can_be_consumed_by_library_query(self):
        rows = [dict(kind='slot',id=k,group='overview',role='start',section='intro') for k in ('one','two')]
        proposal = self.server.call('library_change',dict(scope='personal',action='propose',operation_id='catalog',
            expected_revision=self.server.call('library_query',{})['revision'], changes=rows))
        self.confirm(proposal)
        catalog = self.server.call('read_context',dict(**self.base,mode='draft',draft={'limit':1}))['draft']
        self.assertEqual(catalog['remaining'],1)
        second = self.server.call('library_query',dict(**catalog['next_query'],cursor=catalog['cursor']))
        self.assertEqual(second['items'][0]['id'],'two')
        self.assertIsNone(second['cursor'])

    def test_compact_receipts_and_author_confirmed_partial_term_patch(self):
        args = {**self.base,'mode':'revise','scopes':[{'file':'main.tex','quote':'The model is strong and fast.'}],
                'material_order':[{'kind':'scopes','index':1}]}
        with patch('writing_tasks.resources',side_effect=AssertionError('revise opened resource store')):
            packet = self.server.call('read_context',args)
            self.assertEqual([r['id'] for r in packet['terminology']['terms']],['mine'])
            self.assertNotIn('text',packet['context']['selections'][0])
            self.assertEqual(packet['ordered_materials'],args['material_order'])
            self.assertNotIn('sha256',packet['terminology'])
            args['known_resources'] = packet['resources_receipt']
            self.assertTrue(self.server.call('read_context',args)['resources_reused'])
        base = dict(scope='project',project=str(self.root))
        query = self.server.call('library_query',{**base,'ids':['mine']})
        change = dict(**base,action='patch',expected_revision=query['revision'],changes=[dict(id='mine',meaning='ours')])
        old = self.path.read_bytes()
        with patch('writing_tasks.ask_host', return_value={'status':'cancelled'}):
            self.assertEqual(self.server.call('library_change',change)['status'],'cancelled')
            self.assertEqual(self.server.call('write_terminology',dict(project=str(self.root),
                expected_sha256=digest(old),terms=[]))['status'],'cancelled')
        self.assertEqual(self.path.read_bytes(),old)
        def concurrent_edit(root, operation):
            self.path.write_bytes(old+b'\n')
            return {'status':'confirmed'}
        with patch('writing_tasks.ask_host',side_effect=concurrent_edit), self.assertRaisesRegex(Conflict,'已变化'):
            self.server.call('library_change',change)
        self.assertEqual(self.path.read_bytes(),old+b'\n')
        self.path.write_bytes(old)
        def host(op):
            if op['action'] == 'confirm_term_patch':
                self.assertEqual([c['id'] for c in op['changes']],['mine'])
                return {'status':'confirmed'}
            self.assertEqual(op['action'],'write_terminology')
            self.assertEqual(op['expected_sha256'],digest(old))
            self.path.write_bytes(op['text'].encode())
            return {'status':'completed','sha256':digest(self.path.read_bytes())}
        with patch('review_host_client.HostSession') as session:
            session.return_value.__enter__.return_value.plugin_operation.side_effect = host
            self.assertEqual(self.server.call('library_change',change)['changed'],['mine'])
            with self.assertRaises(Conflict):
                self.server.call('library_change',change)
        expected = json.loads(old)
        expected['terms'][1]['meaning'] = 'ours'
        self.assertEqual(json.loads(self.path.read_bytes()),expected)
        self.assertIn('terminology', self.server.call('read_context',args))
        self.assertEqual(self.server.call('read_context',self.base)['terminology']['terms'],expected['terms'])

    def test_source_file_batch_requires_selected_inbox_and_does_not_change_personal(self):
        home = self.root/'writing-library'
        home.mkdir()
        source = self.root/'maintenance'
        inbox = source/'inbox'
        inbox.mkdir(parents=True)
        (home/'maintainer.json').write_text(json.dumps({'workspace':str(source)}),encoding='utf-8')
        (inbox/'batch.json').write_text(json.dumps([dict(kind='concept',id='test',preferred='test')]),encoding='utf-8')
        rev = self.server.call('library_query',dict(scope='source'))['revision']
        args = dict(scope='source',action='propose',expected_revision=rev,operation_id='file')
        with self.assertRaises(Conflict):
            self.server.call('library_change',dict(**args,changes_file='../batch.json'))
        proposal = self.server.call('library_change',dict(**args,changes_file='batch.json'))
        self.confirm(proposal)
        self.assertEqual(self.server.call('library_query',dict(scope='source',kind='concept'))['items'][0]['id'],'test')
        self.assertFalse(self.server.call('library_query',dict(kind='concept'))['items'])

    def ready(self):
        self.confirm(self.propose())
        r = self.current()
        text = r.read('main.tex')
        point = text.index('\\end{document}')
        spec = dict(mode='draft',file='main.tex',kind='slot',start=point,end=point,source_revision=r.source_digest(text))
        args = dict(**self.base,expected_sha256=digest(r.raw))
        slot = self.server.call('prepare_block',dict(**args,spec=spec,apply=False))
        spec['block_id'] = slot['block_id']
        args['expected_sha256'] = self.server.call('prepare_block',dict(**args,spec=spec))['sha256']
        task = dict(mode='draft',draft={'slots':['s']})
        packet = self.server.call('read_context',{**self.base,**task})
        task['context_revision'] = packet['context_revision']
        sentences = [dict(slot='s',variant='v',fills={'m':{'term':'mine'}})]
        rendered = self.server.call('render_draft',dict(**self.base,draft=task['draft'],
            context_revision=task['context_revision'],sentences=sentences))
        self.assertEqual(rendered['text'],'We use models.')
        args['spec'] = dict(**task,file='main.tex',kind='manuscript',block_id=slot['block_id'],
            source_revision=slot['source_revision'],options=[dict(label='A',reason='one',sentences=sentences)],fewer_options_reason='one')
        return args

    def test_draft_rejects_free_text_and_old_revision_across_batch_and_single(self):
        args = self.ready()
        bad = {**args['spec'],'options':[dict(label='A',reason='one',after='Bypass.')]}
        for spec in [bad,{k:v for k,v in bad.items() if k not in ('mode','draft','context_revision')}]:
            with self.assertRaises(Conflict):
                self.server.call('propose_options',{**args,'spec':spec})
            result = self.server.call('submit_options',dict(**self.base,expected_sha256=args['expected_sha256'],
                operations=[dict(operation='propose_options',spec=spec)]))
            self.assertFalse(result['complete'])
        self.path.write_bytes(self.path.read_bytes()+b'\n')
        with self.assertRaisesRegex(Conflict,'版本'):
            self.server.call('propose_options',args)
        self.assertEqual(digest(self.current().raw),args['expected_sha256'])

    def test_mixed_batch_rework_keeps_identity_and_formal_source(self):
        args = self.ready()
        r = self.current()
        text = r.read('main.tex')
        start = text.index('The model')
        change, block = r.prepare_block(dict(file='main.tex',kind='paragraph',start=start,
            end=text.index('\n',start)+1,source_revision=r.source_digest(text)))
        r.persist(change,digest(r.raw))
        free = dict(options=[dict(label='A',after='Free revision.',reason='only')],fewer_options_reason='one')
        batch = self.server.call('submit_options',dict(**self.base,expected_sha256=digest(self.current().raw),operations=[
            dict(operation='propose_options',spec=dict(**free,mode='revise',file='main.tex',kind='manuscript',
                 block_id=block['block_id'],source_revision=r.source_digest(text))),
            dict(operation='propose_options',spec=args['spec'])]))
        self.assertTrue(batch['complete'],batch)
        saved = batch['results'][1]
        ref = dict(**self.base,id=saved['id'],version=saved['version'],expected_sha256=saved['sha256'])
        with self.assertRaises(Conflict):
            self.server.call('rework_options',dict(**ref,spec=free))
        with patch('writing_tasks.resources',side_effect=AssertionError('revision opened resource store')):
            revised = self.server.call('rework_options',dict(**ref,spec=dict(**free,mode='revise')))
        self.assertEqual(saved['id'],revised['id'])
        r = self.current()
        item = r.payload(r.state['edits'][saved['id']])
        self.assertEqual(item['before'],'')
        self.assertTrue(item['draft_origin']['revised'])
        self.assertEqual(r.read('main.tex'),text)
        updates, _ = r.decide([saved['id']], [], {saved['id']:revised['version']}, 'A')
        r.persist(updates, digest(r.raw))
        ending = '\r\n' if '\r\n' in text else '\n'
        self.assertIn(ending*2+'Free revision.'+ending*2+'\\end{document}',self.current().read('main.tex'))

    def test_draft_revision_keeps_feedback_on_the_exact_saved_text(self):
        saved = self.server.call('propose_options', self.ready())
        r = self.current()
        key, version = saved['id'], saved['version']
        changes, result = r.feedback(dict(id=key, version=version, side='original',
                                          start=0, end=0, quote='', text='Explain.'))
        r.persist(changes, digest(r.raw))
        note = result['request']
        text = 'First sentence.\nSecond sentence.'
        mapping = dict(request=note['id'], request_version=version, request_text=note['text'],
                       option='A', start=0, end=len(text), quote=text, explanation='Added.', status='attempted')
        spec = dict(mode='revise', options=[dict(label='A',after=text,reason='only')],
                    fewer_options_reason='one', fulfillment=[mapping])
        self.server.call('rework_options', dict(**self.base, id=key, version=version,
                         expected_sha256=digest(self.current().raw), spec=spec))
        item = self.current().inspect(key)
        saved_range = item['fulfillment'][0]
        value = item['options'][0]['after']
        self.assertEqual(value[saved_range['start']:saved_range['end']], saved_range['quote'])
        self.assertEqual(saved_range['quote'].replace('\r\n','\n'), text)

    def test_accept_draft_keeps_selected_definition_and_permits_later_revision(self):
        args = self.ready()
        saved = self.server.call('propose_options',args)
        r = self.current()
        key = saved['id']
        updates, _ = r.decide([key],[],{key:saved['version']},'A')
        r.persist(updates,digest(r.raw))
        r = self.current()
        block = r.state['blocks'][args['spec']['block_id']]
        self.assertNotIn('mode',block)
        self.assertEqual(block['draft_origin']['selection']['sentences'][0]['values'],{'m':'models'})
        ending = '\r\n' if '\r\n' in r.read('main.tex') else '\n'
        self.assertIn(ending*2+'We use models.'+ending*2+'\\end{document}',r.read('main.tex'))
        expected = r.read('main.tex').replace('We use models.', 'New version.')
        revised = self.server.call('propose_options',dict(**self.base,expected_sha256=digest(r.raw),spec=dict(
            mode='revise',kind='manuscript',file='main.tex',block_id=args['spec']['block_id'],
            source_revision=r.source_digest(r.read('main.tex')),fewer_options_reason='one',
            options=[dict(label='A',after='New version.\n',reason='edit')])))
        r = self.current()
        updates, _ = r.decide([revised['id']], [], {revised['id']:revised['version']}, 'A')
        r.persist(updates,digest(r.raw))
        self.assertEqual(self.current().read('main.tex'), expected)


if __name__ == '__main__':
    unittest.main()
