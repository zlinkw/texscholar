"""Isolated MCP transport, source integrity and owned-config checks."""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import tomllib
import unittest
from mcp_server import Server, TOOLS, ToolConflict
from mcp_config import configure, check
import native_review_test as fixtures
from source_review import digest, Conflict
from document_roles import scan as scan_roles, save as save_roles
from unittest.mock import patch

class MCP(unittest.TestCase):
    def test_authorized_acceptance_interface_and_strict_contract(self):
        from mcp_server import VERSION
        server=self.server()
        init=server.message({'id':1,'method':'initialize','params':{}})['result']
        self.assertIn('accept_options',init['instructions'])
        self.assertNotIn('AI cannot approve',init['instructions'])
        protocol=server.call('get_instructions',{})['protocol']
        for required in ['授权接收','accept_options','request_review_decision','sci-paper-writing','不得自动接收','剩余编号']:
            self.assertIn(required,protocol)
        catalog={t['name']:t for t in server.message({'id':2,'method':'tools/list'})['result']['tools']}
        tool=catalog['accept_options']
        self.assertFalse(tool['annotations']['readOnlyHint'])
        self.assertTrue(tool['inputSchema']['properties']['apply']['default'])
        row={'id':'1','version':'exact','option':'A'}
        base=dict(project=str(self.root),state='reply.tex',expected_plugin_version=VERSION,
                  expected_sha256=digest(self.review().raw),session=self.review().state['session'],operations=[row])
        self.assertEqual(set(tool['inputSchema']['required']),set(base))
        with patch('review_host_client.HostSession') as host:
            for wrong in [dict(apply=1),dict(confirmed=True),dict(expected_sha256='old'),dict(operations=[]),
                          dict(operations=[row,row]),dict(operations=[dict(row,id=' 1')]),dict(operations=[{'id':'1'}]),
                          dict(operations=[dict(row,all=True)]),dict(operations=[dict(row,id=1)])]:
                with self.assertRaises(Conflict):server.call('accept_options',{**base,**wrong})
            for field in base:
                with self.assertRaises(Conflict):server.call('accept_options',{k:v for k,v in base.items() if k!=field})
            host.assert_not_called()

    def test_accept_options_no_implicit_call_and_exact_receipts(self):
        from mcp_server import VERSION
        from review_host_client import HostError
        server=self.server()
        args={'project':str(self.root),'state':'reply.tex','expected_plugin_version':VERSION}
        with patch('review_host_client.HostSession') as host:
            operation=host.return_value.__enter__.return_value.plugin_operation
            ctx=server.call('read_context',args)
            operation.assert_not_called()
            op={'id':'1','version':'v','option':'B'}
            args.update(session=ctx['context']['session'],expected_sha256=ctx['sha256'],operations=[op])
            operation.return_value={'status':'preflight','would_accept':[op]}
            reply=server.call('accept_options',{**args,'apply':False})
            self.assertEqual((reply['applied'],reply['accepted'],reply['sha256']),(False,[],args['expected_sha256']))
            self.assertFalse(operation.call_args.args[0]['apply'])
            operation.return_value={'status':'completed','accepted':[dict(op,option='A')]}
            reply=server.call('accept_options',args)
            self.assertEqual((reply['status'],reply['accepted']),('unknown',[]))
            self.assertTrue(operation.call_args.args[0]['apply'])
            self.assertEqual(operation.call_args.args[0]['method'],'accept_options')
            operation.side_effect=HostError('lost receipt')
            result=server.message({'id':3,'method':'tools/call','params':{'name':'accept_options','arguments':args}})['result']
            self.assertTrue(result['isError'])
            self.assertIsNone(result['structuredContent']['applied'])
            self.assertFalse(result['structuredContent']['recovery']['automatic_retry'])
            self.assertEqual(operation.call_count,3)

    def test_ai_workflow_tools_are_registered_with_explicit_contracts(self):
        import re
        manifest=json.loads((Path(__file__).parent.parent/'package.json').read_text(encoding='utf-8'))
        self.assertGreater(len(manifest['contributes']['commands']),0)
        tools={name:(description,schema,read) for name,description,schema,read in TOOLS}
        self.assertEqual(len(tools),len(TOOLS),'MCP tool names are unique.')
        for name,(description,schema,read) in tools.items():
            self.assertTrue(description.strip(),name)
            self.assertEqual(schema['type'],'object',name)
            self.assertFalse(schema.get('additionalProperties',True),name)
            self.assertIn(read,(True,False),name)
        self.assertIn('request_project_reset',tools)
        self.assertIn('check_plugin_updates',tools)
        self.assertIn('request_plugin_update_install',tools)
        self.assertIn('request_review_decision',tools)
        self.assertIn('manage_writing_setup',tools)
        self.assertIn('open_plugin_view',tools)
        self.assertIn('submit_options',tools)
        self.assertNotIn('execute_command',tools)

    def test_plugin_update_read_and_install_request_use_exact_version_and_author_gate(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server()
        release={'tag_name':'v99.1.2','html_url':'https://github.com/zlinkw/texscholar/releases/tag/v99.1.2','draft':False,'prerelease':False}
        with patch('update_check.latest',return_value=release):
            current=server.call('check_plugin_updates',{'project':str(self.root)})
        self.assertEqual(current['status'],'update_available')
        self.assertEqual(current['latest'],'99.1.2')
        seen=[]
        host=SimpleNamespace(plugin_operation=lambda operation:seen.append(operation) or {'status':'cancelled','version':'99.1.2'})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('request_plugin_update_install',{'project':str(self.root),'version':'99.1.2'})
        self.assertEqual(result['status'],'cancelled')
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'request_plugin_update','version':'99.1.2'}])

    def test_management_uses_control_connection_without_source_reservation(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        seen=[]
        host=SimpleNamespace(management_operation=lambda method:seen.append(method) or {'status':'cancelled'},
                             editor_command=lambda operation:seen.append(operation) or {'status':'cancelled'})
        server=self.server()
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            for name in ('read_editor_host','request_editor_recovery','request_project_reset'):
                self.assertEqual(server.call(name,{'project':str(self.root)})['status'],'cancelled')
                self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,['status','recover','reset'])
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('compile_project_file',{'project':str(self.root),'file':'main.tex','expected_version':4,'expected_sha256':'a'*64})
            self.assertEqual(result['status'],'cancelled')
            self.assertTrue(constructor.call_args.kwargs['reserve'] is False)
        self.assertEqual(seen[-1],{'action':'save_build','file':'main.tex','expected_version':4,'expected_sha256':'a'*64})

    def test_question_source_navigation_uses_explicit_question_through_editor_host(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        host=SimpleNamespace(editor_command=lambda operation:seen.append(operation) or {'status':'located','file':'review.txt','start':7,'end':21})
        question={'id':'R1-Q2','file':'review.txt','quote':'Exact request.'}
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('locate_review_question_source',{'project':str(self.root),'question':question})
        self.assertEqual(result['status'],'located')
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'locate_question','question':question}])

    def test_write_file_roles_uses_registered_author_confirmation_channel(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();root=self.root
        main=root/'main.tex';main.write_text('\\documentclass{article}\n\\begin{document}x\\end{document}\n',encoding='utf-8')
        state=server.call('read_file_roles',{'project':str(root)})
        spec={'owner':'main.tex','previous_owner':state['owner'],'previous_files':state['files'],'owner_sha256':state['file_sha256']['main.tex'],
              'structure':state['structure'],'files':[{'file':'main.tex','roles':['manuscript'],'root':'main.tex'}, {'file':'reply.tex','roles':['response'],'root':'reply.tex'}],'revision':state['revision']}
        seen=[];host=SimpleNamespace(editor_command=lambda operation:seen.append(operation) or {'status':'cancelled','saved':False})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('write_file_roles',{'project':str(root),'spec':spec})
        self.assertEqual(result['status'],'cancelled');self.assertFalse(result['saved'])
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'confirm_roles','spec':spec}])

    def test_question_source_tool_is_listed_once_with_explicit_identity(self):
        rows=[row for row in TOOLS if row[0]=='locate_review_question_source']
        self.assertEqual(len(rows),1)
        _,description,arguments,_=rows[0]
        self.assertIn('never guesses',description)
        self.assertEqual(arguments['required'],['project','question'])

    def test_task_material_mcp_routes_through_registered_editor_without_source_reservation(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        host=SimpleNamespace(editor_command=lambda operation:seen.append(operation) or {'status':'completed','persisted':False})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('manage_task_materials',{'project':str(self.root),'method':'add','file':'main.tex','expected_editor_version':9,'expected_editor_sha256':'a'*64,'start':1,'end':4})
        self.assertEqual(result['status'],'completed');self.assertFalse(result['persisted'])
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'task_materials','method':'add','file':'main.tex','expected_editor_version':9,'expected_editor_sha256':'a'*64,'start':1,'end':4}])

    def test_setup_and_view_tools_use_the_registered_host_without_review_reservation(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        host=SimpleNamespace(plugin_operation=lambda operation:seen.append(('plugin',operation)) or {'status':'cancelled'},
                             editor_command=lambda operation:seen.append(('editor',operation)) or {'status':'command_returned'})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            with self.assertRaises(ToolConflict):
                server.call('manage_writing_setup',{'project':str(self.root),'method':'apply'})
            self.assertEqual(server.call('manage_writing_setup',{'project':str(self.root),'method':'restore'})['status'],'cancelled')
            self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
            self.assertEqual(server.call('open_plugin_view',{'project':str(self.root),'view':'reviews'})['status'],'command_returned')
            self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[('plugin',{'action':'manage_setup','method':'restore'}),
                               ('editor',{'action':'show_plugin_view','view':'reviews'})])


    def test_archive_tools_forward_explicit_selection_and_actual_status(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        def operation(value):
            seen.append(value)
            return {'status':'cancelled'}
        host=SimpleNamespace(plugin_operation=operation)
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            for name,method in [('list_submission_files','list'),('export_submission','export_submission'),
                                ('export_review_snapshot','export_snapshot'),('restore_review_snapshot','restore_snapshot'),
                                ('checkpoint_accepted_results','finish_review')]:
                arguments={'project':str(self.root),'destination':str(self.root.parent/'output.zip'),
                           'documents':['main.tex'],'files':['main.tex'],'archive':str(self.root.parent/'private.zip'),
                           'owner':'.codex-review/state.json','purpose':'记录已接收成果'}
                result=server.call(name,arguments)
                self.assertEqual(result['status'],'cancelled')
                self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
                self.assertEqual(seen[-1]['method'],method)
                self.assertEqual(seen[-1]['files'],['main.tex'])

    def test_project_backup_routes_to_git_backup_with_explicit_scope_and_purpose(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        host=SimpleNamespace(plugin_operation=lambda operation:seen.append(operation) or {'status':'cancelled','files':['main.tex']})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('backup_project',{'project':str(self.root),'files':['main.tex'],'purpose':'保存作者修改'})
        self.assertEqual(result['status'],'cancelled')
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'archive','method':'backup_project','files':['main.tex'],'purpose':'保存作者修改'}])

    def test_checkpoint_routes_exact_owner_and_purpose_to_review_backup(self):
        from contextlib import nullcontext
        from types import SimpleNamespace
        server=self.server();seen=[]
        host=SimpleNamespace(plugin_operation=lambda operation:seen.append(operation) or {'status':'cancelled'})
        with patch('review_host_client.HostSession',return_value=nullcontext(host)) as constructor:
            result=server.call('checkpoint_accepted_results',{'project':str(self.root),'owner':'.codex-review/state.json','purpose':'保存已接收成果'})
        self.assertEqual(result['status'],'cancelled')
        self.assertEqual(constructor.call_args.kwargs,{'reserve':False})
        self.assertEqual(seen,[{'action':'archive','method':'finish_review','purpose':'保存已接收成果','owner':'.codex-review/state.json'}])

    def test_project_terminology_reads_manual_edits_without_history(self):
        server=self.server();args={'project':str(self.root)}
        self.assertEqual(server.call('read_terminology',args)['terms'],[])
        directory=self.root/'.codex-review'
        self.assertFalse((directory/'terminology.json').exists())
        directory.mkdir(exist_ok=True)
        file=directory/'terminology.json'
        term={'preferred':'feature alignment','meaning':'Align feature representations','scope':'method','source':'author','variants':['tissue alignment']}
        file.write_text(json.dumps({'terms':[term]}),encoding='utf-8')
        first=server.call('read_terminology',args)
        self.assertEqual(first['terms'],[term])
        term['scope']='method and response'
        file.write_text(json.dumps({'terms':[term]}),encoding='utf-8')
        current=server.call('read_context',{**args,'state':'reply.tex'})['terminology']
        self.assertEqual(current['terms'],[term])
        self.assertNotEqual(current['sha256'],first['sha256'])
        self.assertEqual(list(directory.glob('terminology*')),[file])
        file.write_text('{broken',encoding='utf-8')
        with self.assertRaisesRegex(Conflict,'UTF-8 JSON'):
            server.call('read_terminology',args)

    def test_author_terminology_checks_candidate_before_persist_and_final_review_reports_both_roles(self):
        server=self.server(); file=self.root/'.codex-review'/'terminology.json'
        file.parent.mkdir(exist_ok=True)
        term={'preferred':'network','variants':['old name'],
              'author_rule':{'enforced':True,'roles':['manuscript'],'forbidden':['old name'],'exceptions':['Official old name']}}
        file.write_text(json.dumps({'terms':[term]}),encoding='utf-8')
        base={'project':str(self.root),'state':'reply.tex','expected_sha256':digest(self.review().raw)}
        options=[{'label':'A','after':'Official old name and old name work.','reason':'test'}]
        spec={'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.',
              'options':options,'fewer_options_reason':'one focused test'}
        original=self.review().raw
        with self.assertRaises(ToolConflict) as failure:
            server.call('propose_options',{**base,'spec':spec})
        self.assertEqual(failure.exception.code,'terminology_conflict')
        self.assertEqual(failure.exception.recovery['matches'][0]['option'],'A')
        self.assertEqual(self.review().raw,original)
        spec['options'][0]['after']='Official old name works.'
        result=server.call('propose_options',{**base,'spec':spec})
        self.assertTrue(result['applied'])
        rework={'project':str(self.root),'state':'reply.tex','expected_sha256':result['sha256'],
                'id':result['id'],'version':result['version'],
                'spec':{'options':[{'label':'A','after':'The old name works.','reason':'test'}],
                        'fewer_options_reason':'one focused test'}}
        with self.assertRaises(ToolConflict) as failure:
            server.call('rework_options',rework)
        self.assertEqual(failure.exception.code,'terminology_conflict')
        batch=server.call('submit_options',{'project':str(self.root),'state':'reply.tex','expected_sha256':result['sha256'],
              'operations':[{'operation':'rework_options','id':result['id'],'version':result['version'],'spec':rework['spec']}]})
        self.assertFalse(batch['complete']);self.assertEqual(batch['error']['code'],'terminology_conflict')
        main=self.root/'main.tex'; reply=self.root/'reply.tex'
        main.write_text(main.read_text(encoding='utf-8').replace('Unchanged context before.','An old name.'),encoding='utf-8')
        reply.write_text(reply.read_text(encoding='utf-8').replace('Thank you.','Thank you for the old name.'),encoding='utf-8')
        clues=server.call('inspect_final_review',{'project':str(self.root)})['terminology_candidates']
        self.assertEqual({row['file'] for row in clues},{'main.tex','reply.tex'})

    def test_mixed_review_response_file_returns_terminology_clue_without_guessing(self):
        server=self.server(); file=self.root/'.codex-review'/'terminology.json';file.parent.mkdir(exist_ok=True)
        term={'preferred':'network','author_rule':{'enforced':True,'roles':['response'],'forbidden':['old name']}}
        file.write_text(json.dumps({'terms':[term]}),encoding='utf-8')
        spec={'file':'reply.tex','kind':'response','before':'Thank you.',
              'options':[{'label':'A','after':'Thank you for the old name.','reason':'test'}],
              'fewer_options_reason':'one focused test'}
        result=server.call('propose_options',{'project':str(self.root),'state':'reply.tex',
                           'expected_sha256':digest(self.review().raw),'spec':spec})
        self.assertTrue(result['applied']);self.assertFalse(result['terminology_warnings'][0]['certain'])

    def test_terminology_write_shares_review_writer_lock(self):
        from source_review import writer_lock_at
        server=self.server();file=self.root/'.codex-review'/'terminology.json'
        with writer_lock_at(file.parent):
            with self.assertRaisesRegex(Conflict,'另一个审核写入'):
                server.call('write_terminology',{'project':str(self.root),'expected_sha256':None,'terms':[]})
        self.assertFalse(file.exists())

    def test_terminology_uses_verified_slot_and_repeated_block_locations(self):
        from source_review import Review
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        source=self.root/'main.tex'
        original=source.read_text(encoding='utf-8')
        source.write_text(original.replace('Unchanged context before.','Same sentence.').replace('Unchanged context after.','Same sentence.'),encoding='utf-8')
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');point=text.index('\\end{document}')
        changed,slot=r.prepare_block({'file':'main.tex','kind':'slot','start':point,'end':point,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw))
        r=review();text=r.read('main.tex');start=text.rindex('Same sentence.');end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw))
        term={'preferred':'network','author_rule':{'enforced':True,'roles':['manuscript'],'forbidden':['old name']}}
        (self.root/'.codex-review'/'terminology.json').write_text(json.dumps({'terms':[term]}),encoding='utf-8')
        server=self.server();base={'project':str(self.root),'state':'.codex-review/state.json','expected_sha256':digest(review().raw)}
        opts=[{'label':'A','after':'The old name is used.','reason':'test'}]
        for block_id,before in [(slot['block_id'],''),(block['block_id'],'Same sentence.')]:
            spec={'file':'main.tex','kind':'manuscript','block_id':block_id,'before':before,'options':opts,'fewer_options_reason':'one'}
            original=review().raw
            with self.assertRaises(ToolConflict) as failure: server.call('propose_options',{**base,'spec':spec})
            self.assertEqual(failure.exception.code,'terminology_conflict')
            self.assertEqual(review().raw,original)

    def test_registered_block_proposals_use_read_source_version(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); a = text.index('The model'); b = text.index('\n', a) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':a, 'end':b,
                                          'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); r = review()
        server = self.server(); base = {'project':str(self.root), 'state':'.codex-review/state.json'}
        opts = [{'label':'A', 'after':'The model is reliable.', 'reason':'test'}]
        spec = {'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
                'source_revision':r.source_digest(text), 'options':opts, 'fewer_options_reason':'one'}
        args = {**base, 'expected_sha256':digest(r.raw), 'spec':spec}
        for bad in ({**spec, 'source_revision':'old'}, {**spec, 'block_id':'missing'},
                    {**spec, 'before':'incorrect'}, {k:v for k,v in spec.items() if k != 'source_revision'}):
            with self.assertRaises((Conflict, ValueError)):
                server.call('propose_options', {**args, 'spec':bad})
            self.assertEqual(review().raw, r.raw)
        saved = server.call('propose_options', args)
        self.assertEqual(review().inspect(saved['id'])['original'], text[a:b])
        revised = [{**opts[0], 'after':'The model is compact.'}]
        rework = {'operation':'rework_options', 'id':saved['id'], 'version':saved['version'],
                  'spec':{'options':revised, 'fewer_options_reason':'one'}}
        result = server.call('submit_options', {**base, 'expected_sha256':saved['sha256'], 'operations':[rework]})
        self.assertTrue(result['complete'])
        with self.assertRaises(Conflict):
            server.call('rework_options', {**base, 'expected_sha256':result['sha256'], **{k:v for k,v in rework.items() if k != 'operation'}})
        source = self.root / 'main.tex'; source.write_bytes(source.read_bytes() + b'\n')
        with self.assertRaises(Conflict):
            server.call('propose_options', {**args, 'expected_sha256':result['sha256']})

    def test_registered_slot_and_mixed_batch_keep_receipts(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                          'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); r = review(); point = text.index('\\end{document}')
        updated, slot = r.prepare_block({'file':'main.tex', 'kind':'slot', 'start':point, 'end':point,
                                         'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); r = review()
        opts = [{'label':'A', 'after':'A new sentence.', 'reason':'test'}]
        common = {'file':'main.tex', 'kind':'manuscript', 'options':opts, 'fewer_options_reason':'one'}
        operations = [
            {'operation':'propose_options', 'spec':{**common, 'block_id':slot['block_id'], 'source_revision':r.source_digest(text)}},
            {'operation':'propose_options', 'spec':{**common, 'block_id':block['block_id'], 'before':'The model is strong and fast.'}},
            {'operation':'propose_options', 'spec':{**common, 'block_id':'missing', 'source_revision':r.source_digest(text)}},
        ]
        result = self.server().call('submit_options', {'project':str(self.root), 'state':'.codex-review/state.json',
                                   'expected_sha256':digest(r.raw), 'operations':operations})
        self.assertFalse(result['complete']); self.assertEqual(result['failed_index'], 2)
        self.assertEqual(len(result['results']), 2)
        self.assertEqual(review().inspect(result['results'][0]['id'])['original'], '')
        self.assertEqual(review().inspect(result['results'][1]['id'])['original'], 'The model is strong and fast.')

    def test_batch_writer_timeout_keeps_prior_saved_result_without_replay(self):
        from contextlib import contextmanager
        from types import SimpleNamespace
        from source_review import Review,WriterBusy
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        options=[{'label':k,'after':'Candidate '+k+'.','reason':k} for k in 'ABC']
        ids=[self.apply('propose_options',{'file':'main.tex','kind':'manuscript','before':text,'options':options})['id']
             for text in ('The model is strong and fast.','Unchanged context after.')]
        r=self.review();versions={id_:r.state['edits'][id_]['versions'][-1] for id_ in ids};source=(self.root/'main.tex').read_bytes()
        operations=[{'operation':'rework_options','id':id_,'version':versions[id_],
                     'spec':{'options':[{**o,'after':o['after']+' Revised.'} for o in options]}} for id_ in ids]
        args={**base,'expected_sha256':digest(r.raw),'operations':operations};real=Review.writer_lock;attempts=[]
        @contextmanager
        def hold_second(review):
            attempts.append(1)
            if len(attempts)>1: raise WriterBusy('fixture busy')
            with real(review):yield
        clock=iter([0,0,11])
        with patch.object(Review,'writer_lock',hold_second),patch('mcp_server.time',SimpleNamespace(monotonic=lambda:next(clock),sleep=lambda _:None)):
            result=server.submit(args)
        self.assertFalse(result['complete']);self.assertEqual(result['failed_index'],1);self.assertEqual(result['error']['code'],'writer_busy_before_start')
        self.assertEqual(len(result['results']),1);after=self.review()
        self.assertEqual(after.state['edits'][ids[0]]['versions'][-1],result['results'][0]['version'])
        self.assertEqual(after.state['edits'][ids[1]]['versions'][-1],versions[ids[1]])
        self.assertEqual((self.root/'main.tex').read_bytes(),source)

    def test_writer_contention_waits_before_mutation_and_reports_prewrite_timeout(self):
        from contextlib import contextmanager
        from types import SimpleNamespace
        from source_review import Review,WriterBusy
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        options=[{'label':k,'after':'Candidate '+k+'.','reason':k} for k in 'ABC']
        id_=self.apply('propose_options',{'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','options':options})['id']
        version=self.review().state['edits'][id_]['versions'][-1];before=self.review().raw;source=(self.root/'main.tex').read_bytes()
        args={**base,'id':id_,'version':version,'expected_sha256':digest(before),'spec':{'options':[{**o,'after':o['after']+' Revised.'} for o in options]}}
        real=Review.writer_lock;attempts=[]
        @contextmanager
        def busy_once(review):
            attempts.append(1)
            if len(attempts)==1: raise WriterBusy('fixture busy')
            with real(review):yield
        with patch.object(Review,'writer_lock',busy_once),patch('mcp_server.time.sleep',return_value=None):
            saved=server.call('rework_options',args)
        self.assertEqual(len(attempts),2);self.assertNotEqual(saved['version'],version);self.assertEqual((self.root/'main.tex').read_bytes(),source)
        current=self.review();stable=current.raw;args.update(version=saved['version'],expected_sha256=digest(stable))
        @contextmanager
        def held(review):
            raise WriterBusy('fixture busy')
            yield
        clock=iter([0,11])
        with patch.object(Review,'writer_lock',held),patch('mcp_server.time',SimpleNamespace(monotonic=lambda:next(clock),sleep=lambda _:None)):
            message=server.message({'id':7,'method':'tools/call','params':{'name':'rework_options','arguments':args}})
        error=message['result']['structuredContent'];self.assertTrue(message['result']['isError'])
        self.assertEqual(error['code'],'writer_busy_before_start');self.assertFalse(error['recovery']['automatic_retry'])
        self.assertEqual(self.review().raw,stable);self.assertEqual((self.root/'main.tex').read_bytes(),source)

    def test_readonly_text_selection_and_response_rules(self):
        server = self.server()
        root = self.root / 'readonly-paper'; root.mkdir()
        source = '\\documentclass{article}\n\\begin{document}\nFictional draft.\n\\end{document}\n'
        (root / 'draft.tex').write_text(source, encoding='utf-8')
        (server.registrations / 'readonly.json').write_text(json.dumps({'roots':[str(root)]}), encoding='utf-8')
        self.assertEqual(server.call('read_file_roles', {'project':str(root)})['status'], 'unconfirmed')
        for filename in ('review.txt', 'review.md'):
            original = '前文\n审稿意见：请解释。\n后文\n'
            (root / filename).write_text(original, encoding='utf-8')
            args = {'project':str(root), 'scopes':[{'file':filename, 'quote':'审稿意见：请解释。'}], 'modules':['writing','questions']}
            packet = server.call('read_context', args)
            self.assertFalse(packet['initialized'])
            self.assertIn('审稿意见：请解释。', packet['context']['sources'][filename][0]['text'])
            self.assertIn('一条完整审稿回复', packet['protocol'])
            self.assertEqual((root / filename).read_text(encoding='utf-8'), original)
            with self.assertRaises(ValueError): server.call('read_context', {'project':str(root), 'files':[filename]})
            with self.assertRaisesRegex(ValueError, 'explicit nonempty'):
                server.call('read_context', {'project':str(root), 'scopes':[{'file':filename, 'quote':''}]})
        self.assertIn('一条完整审稿回复', server.call('get_instructions', {'modules':['writing']})['protocol'])
        self.assertFalse((root / '.codex-review' / 'state.json').exists())
        (self.root / 'review.txt').write_text('Context before.\nSelected review.\nContext after.\n', encoding='utf-8')
        packet = server.call('read_context', {'project':str(self.root), 'state':'reply.tex',
            'scopes':[{'file':'review.txt', 'quote':'Selected review.'}]})
        self.assertIn('Selected review.', packet['context']['sources']['review.txt'][0]['text'])
        with self.assertRaises(ValueError):
            server.call('read_context', {'project':str(self.root), 'state':'reply.tex', 'files':['review.txt']})
        with self.assertRaises(ValueError):
            server.call('read_context', {'project':str(self.root), 'state':'reply.tex',
                'scopes':[{'file':'../review.txt', 'quote':'Selected review.'}]})

    def test_selected_review_records_delete_atomically_without_reusing_ids(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        def prepare_and_propose(original, candidate):
            r=review(); text=r.read('main.tex'); start=text.index(original); end=text.index('\n',start)+1
            updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,
                                            'source_revision':r.source_digest(text)}); r.persist(updated,digest(r.raw))
            r=review(); updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                                'before':original,'after':candidate}); r.persist(updated,digest(r.raw))
            return item['id']
        first=prepare_and_propose('The model is strong and fast.','The model is reliable.')
        second=prepare_and_propose('Unchanged context after.','Updated context after.')
        r=review(); session=r.state['session']; versions={i:r.state['edits'][i]['versions'][-1] for i in (first,second)}
        original=(self.root/'main.tex').read_bytes()
        r.state['edits'][second]['deps']=[first]; r.persist({},digest(r.raw))
        r=review(); before=r.raw
        with self.assertRaisesRegex(Conflict,'引用'): r.delete_items([{'id':first,'version':versions[first]}],session)
        self.assertEqual(review().raw,before)
        with self.assertRaises(Conflict): review().delete_items([{'id':first,'version':'stale'}],session)
        with self.assertRaises(Conflict): review().delete_items([{'id':first,'version':versions[first]}],'stale-batch')
        r=review(); argv=[sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('source_review.py')),
            '--project',str(self.root),'--state','.codex-review/state.json','--git','missing-git',
            '--apply','--expect',digest(r.raw),'review-batch','--return-cards']
        proc=subprocess.run(argv,input=json.dumps({'action':'delete','session':session,'items':[
            {'id':first,'version':versions[first]}, {'id':second,'version':versions[second]}]}),
            text=True,encoding='utf-8',capture_output=True,cwd=self.root)
        self.assertEqual(proc.returncode,0,proc.stderr); result=json.loads(proc.stdout)
        self.assertEqual(result['deleted'],[first,second])
        self.assertEqual((self.root/'main.tex').read_bytes(),original)
        r=review(); self.assertNotIn(first,r.state['edits']); self.assertNotIn(second,r.state['edits'])
        self.assertGreater(r.state['next'][0],int(second))

    def test_deleting_last_item_retains_question_on_its_existing_block(self):
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        (self.root/'review.txt').write_text('Fictional question.\n',encoding='utf-8')
        q={'id':'Q1','file':'review.txt','quote':'Fictional question.'}
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        r=review(); text=r.read('main.tex'); a=text.index('The model'); b=text.index('\n',a)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':a,'end':b,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw)); r=review()
        updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
            'before':'The model is strong and fast.','after':'The model is reliable.','questions':[q]})
        r.persist(updated,digest(r.raw)); r=review(); version=r.state['edits'][item['id']]['versions'][-1]
        r.state['blocks'][block['block_id']]['response_dependencies']=[item['id']]; r.persist({},digest(r.raw))
        r=review(); before=r.raw
        with self.assertRaisesRegex(Conflict,'依赖'): r.delete_items([{'id':item['id'],'version':version}],r.state['session'])
        self.assertEqual(review().raw,before)
        r=review(); r.state['blocks'][block['block_id']].pop('response_dependencies'); r.persist({},digest(r.raw))
        r=review(); updated,_=r.delete_items([{'id':item['id'],'version':version}],r.state['session']); r.persist(updated,digest(r.raw))
        r=review(); self.assertEqual(r.state['blocks'][block['block_id']]['questions'],[q])
        self.assertTrue(any(stage['question']==q for stage in r.cards()['question_stages']))

    def test_prepare_complete_response_requires_confirmed_role_and_question(self):
        (self.root/'review.txt').write_text('Explain the fictional result.\n',encoding='utf-8')
        question={'id':'R4-Q3','file':'review.txt','quote':'Explain the fictional result.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        reply=self.root/'reply.tex'; source=reply.read_text(encoding='utf-8').replace('Thank you.\n','Thank you.\n\nFirst answer.\n')
        reply.write_text(source,encoding='utf-8',newline='')
        r=review(); start=source.index('Thank you.'); end=source.index('First answer.')+len('First answer.\n')
        spec={'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source),'questions':[question]}
        with self.assertRaises(Conflict): r.prepare_block(spec)
        server=self.server(); base={'project':str(self.root),'state':'.codex-review/state.json','expected_sha256':digest(r.raw)}
        preview=server.call('prepare_block',{**base,'spec':spec,'apply':False})
        saved=server.call('prepare_block',{**base,'spec':{**spec,'block_id':preview['block_id']}})
        r=review(); self.assertEqual(r.state['blocks'][saved['block_id']]['questions'],[question])
        main=r.read('main.tex'); a=main.index('Unchanged context before.'); b=main.index('Unchanged context after.')
        with self.assertRaises(Conflict):
            r.prepare_block({'file':'main.tex','kind':'paragraph','start':a,'end':b,'source_revision':r.source_digest(main),'questions':[question]},
                            scan_roles(self.root))
        current=r.read('reply.tex'); marked=r.block_row(current,'reply.tex',saved['block_id'])
        with self.assertRaisesRegex(Conflict,'正文已变化'):
            r.prepare_block({**spec,'source_revision':'0'*64},scan_roles(self.root))
        self.assertEqual(current[marked['start']:marked['end']], 'Thank you.\n\nFirst answer.\n')

    def test_ai_can_start_from_template_and_append_only_through_plugin(self):
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        template='\\documentclass{article}\n\\begin{document}\n\\section{Author template}\n\\end{document}\n'
        main=self.root/'main.tex'; main.write_text(template,encoding='utf-8')
        r=review(); changed,_=r.begin('ai-from-template',['main.tex','reply.tex']); r.persist(changed,digest(r.raw))
        server=self.server(); roles=server.call('read_file_roles',{'project':str(self.root)})
        entries=roles['files']; owner=roles['owner']
        if owner is None: owner='main.tex'
        suggested={item['file']:{k:item[k] for k in ('file','roles','root')} for item in roles['suggested']}
        entries=[suggested[file] for file in sorted(suggested)]
        spec_roles={'owner':owner,'files':entries,'structure':roles['structure'],'revision':roles['revision'],
            'previous_owner':owner,'previous_files':entries,'owner_sha256':roles['file_sha256'][owner]}
        spec_roles['previous_owner']=roles['owner']; spec_roles['previous_files']=roles['files']
        from review_host_test_support import FakeHostSession
        host=FakeHostSession(self.root)
        host.editor_command=lambda operation:save_roles(self.root,operation['spec'],server.registrations.parent)
        with patch('review_host_client.HostSession',return_value=host):
            server.call('write_file_roles',{'project':str(self.root),'spec':spec_roles})
        r=review(); context=server.call('read_context',{'project':str(self.root),'files':['main.tex']})
        source=r.read('main.tex'); point=source.index('\\end{document}')
        spec={'file':'main.tex','kind':'slot','start':point,'end':point,'source_revision':r.source_digest(source)}
        args={'project':str(self.root),'state':'.codex-review/state.json','expected_sha256':digest(r.raw),'spec':spec}
        preview=server.call('prepare_block',{**args,'apply':False})
        saved=server.call('prepare_block',{**args,'spec':{**spec,'block_id':preview['block_id']}})
        self.assertEqual(main.read_text(encoding='utf-8'),template)
        option={'label':'A','after':'AI drafted paragraph.\n','reason':'通过插件候选追加到模板之后'}
        packet=server.call('propose_options',{'project':str(self.root),'state':'.codex-review/state.json',
            'expected_sha256':saved['sha256'],'spec':{'file':'main.tex','kind':'manuscript','block_id':saved['block_id'],
                'before':'','options':[option],'fewer_options_reason':'仅新增一段'}})
        r=review(); changed,_=r.decide([packet['id']],[],{packet['id']:r.state['edits'][packet['id']]['versions'][-1]},'A');r.persist(changed,digest(r.raw))
        final=main.read_text(encoding='utf-8')
        self.assertIn('\\section{Author template}',final)
        self.assertIn('AI drafted paragraph.\n\\end{document}',final)
        self.assertNotIn('TS-BLOCK-',final)

    def test_complete_response_stays_one_linked_review_item(self):
        (self.root / 'review.txt').write_text('Explain the fictional result.\n', encoding='utf-8')
        question = {'id':'R4-Q3', 'file':'review.txt', 'quote':'Explain the fictional result.'}
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); source = r.read('reply.tex'); start = source.index('Thank you.'); end = source.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'reply.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                           'source_revision':r.source_digest(source), 'questions':[question]})
        r.persist(updated, digest(r.raw))
        candidate = 'Thank you.\n\\par\\noindent\\textbf{1. First}\\par\\nobreak\nFirst answer.\n\\par\\noindent\\textbf{2. Second}\\par\\nobreak\nSecond answer.\n\\par\\noindent\\textbf{3. Third}\\par\\nobreak\nThird answer.'
        r=review(); r.state['next'][1]=215; r.persist({},digest(r.raw))
        r=review(); server=self.server(); args={'project':str(self.root),'state':'.codex-review/state.json'}
        item=server.call('propose_options',{**args,'expected_sha256':digest(r.raw),'spec':{
            'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':'Thank you.',
            'questions':[question],'options':[{'label':'A','after':candidate,'reason':'fixture'}],
            'fewer_options_reason':'fixture'}})
        self.assertEqual(item['id'],'hg')
        r=review(); version=r.state['edits']['hg']['versions'][-1]
        self.assertEqual(r.state['edits']['hg']['scope_policy'],'single-unit')
        revised=server.call('rework_options',{**args,'id':'hg','version':version,'expected_sha256':digest(r.raw),
            'spec':{'options':[{'label':'A','after':candidate+' More detail.','reason':'fixture'}],
                    'fewer_options_reason':'fixture'}})
        self.assertEqual(revised['id'],'hg'); self.assertNotEqual(review().state['edits']['hg']['versions'][-1],version)
        with self.assertRaises(Conflict):
            review().propose_options({'options':[{'label':'A','after':candidate,'reason':'fixture'}], 'fewer_options_reason':'fixture'},'hg',version)
        with self.assertRaises(Conflict):
            review().propose({'after':candidate+'\\end{document}'},'hg')
        r=review(); current=r.state['edits']['hg']['versions'][-1]
        changed,note=r.feedback({'id':'hg','version':current,'side':'original','start':0,'end':0,
                                 'quote':'','text':'Keep the evidence boundary.'}); r.persist(changed,digest(r.raw))
        r=review(); before=r.state['edits']['hg']; current=before['versions'][-1]
        argv=[sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('source_review.py')),
              '--project',str(self.root),'--state','.codex-review/state.json','--git','missing-git',
              '--apply','--expect',digest(r.raw),'edit-option','--id','hg','--version',current,'--option','A']
        proc=subprocess.run(argv,input=json.dumps({'after':candidate+' Manual revision.'},ensure_ascii=False),
                            text=True,encoding='utf-8',capture_output=True,cwd=self.root)
        self.assertEqual(proc.returncode,0,proc.stderr)
        updated=review().state['edits']['hg']
        self.assertEqual(updated['questions'],[question]); self.assertEqual(updated['deps'],before['deps'])
        self.assertEqual(updated['requests'],before['requests']); self.assertEqual(updated['status'],'rework')
        r=review(); card=r.inspect('hg'); version=card['version']
        changed,saved=r.save_block_source('hg',version,{'block_id':block['block_id'],
            'source_revision':card['block']['source_revision'],'text':'Thank you.\n\nAuthor paragraph.\n'})
        r.persist(changed,digest(r.raw)); self.assertTrue(saved['changed']); self.assertFalse(saved['accepted'])
        self.assertEqual(review().state['edits']['hg']['versions'][-1],version)
        self.assertEqual(review().state['edits']['hg']['status'],'rework')
        source=self.root/'reply.tex'; text=source.read_bytes().decode('utf-8')
        row=review().block_row(text,'reply.tex',block['block_id'])
        self.assertNotIn('TS-BLOCK-',text)
        r=review(); text=r.read('reply.tex'); start=text.index('Thank you.'); end=text.index('\n',text.index('Author paragraph.'))+1
        spec={'file':'reply.tex','block_id':block['block_id'],'source_revision':r.source_digest(text),
              'restore':True,'start':start,'end':end}
        changed,restored=r.reassociate_block(spec); self.assertTrue(restored['restored']); r.persist(changed,digest(r.raw))
        self.assertEqual(review().state['edits']['hg']['block_id'],block['block_id'])
        self.assertEqual(review().state['edits']['hg']['versions'][-1],version)

    def test_owned_multiline_mcp_args_update_preserves_comments_and_other_settings(self):
        home=self.root/'codex-home'; home.mkdir(); path=home/'config.toml'
        original=('# TeXScholar managed MCP connection\n[mcp_servers.texscholar]\ncommand = "old-python" # command note\n'
                  'args = [\n  "-X", # argument note\n  "utf8",\n  "old launcher",\n]\n'
                  'enabled = true\nstartup_timeout_sec = 42\napproval_policy = "never"\n'
                  '[mcp_servers.texscholar.env]\nKEEP = "value"\n[mcp_servers.other]\ncommand = "other"\n')
        path.write_text(original,encoding='utf-8',newline='')
        result=configure(home,'new launcher','new-python'); self.assertTrue(result['changed'])
        text=path.read_text(encoding='utf-8'); parsed=tomllib.loads(text)
        self.assertEqual(parsed['mcp_servers']['texscholar']['args'],['-X','utf8','new launcher'])
        self.assertEqual(parsed['mcp_servers']['texscholar']['env'],{'KEEP':'value'})
        self.assertEqual(parsed['mcp_servers']['texscholar']['startup_timeout_sec'],42)
        self.assertEqual(parsed['mcp_servers']['other'],{'command':'other'})
        self.assertIn('# argument note',text); self.assertIn('# command note',text)
        self.assertFalse(configure(home,'new launcher','new-python')['changed'])
        unmanaged=self.root/'unmanaged-home'; unmanaged.mkdir()
        target=unmanaged/'config.toml'; target.write_text('[mcp_servers.texscholar]\ncommand="custom"\n',encoding='utf-8')
        before=target.read_bytes()
        with self.assertRaises(ValueError): configure(unmanaged,'new launcher','new-python',True)
        self.assertEqual(target.read_bytes(),before)

    def test_owned_triple_quoted_commands_are_replaced_as_complete_values(self):
        for index, quote in enumerate(('"""', "'''")):
            home=self.root/f'triple-{index}'; home.mkdir(); path=home/'config.toml'
            original=('# TeXScholar managed MCP connection\n[mcp_servers.texscholar]\n'
                      f'command = {quote}old-python{quote} # keep command note\n'
                      'args = [\n "-X", # keep argument note\n "utf8",\n "old-launcher",\n]\n'
                      'enabled = true\n[mcp_servers.texscholar.env]\nKEEP = "value"\n'
                      '[mcp_servers.other]\ncommand = "other"\n')
            path.write_text(original,encoding='utf-8',newline='')
            self.assertTrue(configure(home,'new-launcher','new-python')['changed'])
            text=path.read_text(encoding='utf-8'); parsed=tomllib.loads(text)
            self.assertEqual(parsed['mcp_servers']['texscholar']['command'],'new-python')
            self.assertEqual(parsed['mcp_servers']['texscholar']['env'],{'KEEP':'value'})
            self.assertEqual(parsed['mcp_servers']['other']['command'],'other')
            self.assertIn('# keep command note',text); self.assertIn('# keep argument note',text)

    def test_reassociated_block_only_supersedes_the_replaced_range(self):
        (self.root/'review.txt').write_text('Explain this.\n',encoding='utf-8')
        (self.root/'section.tex').write_text('Section.\r\n',encoding='utf-8',newline='')
        q={'id':'Q1','file':'review.txt','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review(); updated,result=getattr(r,method)(*args); r.persist(updated,digest(r.raw)); return result
        apply('begin','round-2',['main.tex','reply.tex','section.tex'])
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        block=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        def propose(before,after): return apply('propose',{'file':'main.tex','kind':'manuscript','block_id':block,'before':before,'after':after,'questions':[q]})['id']
        def accept(id_):
            r=review(); return apply('decide',[id_],[],{id_:r.state['edits'][id_]['versions'][-1]})
        first=propose('strong','robust'); accept(first)
        independent=propose('fast','efficient'); accept(independent)
        replacement=propose('robust','reliable')
        main=self.root/'main.tex'; text=review().read('main.tex'); row=review().block_row(text,'main.tex',block)
        moved=text[row['start']:row['end']]
        section=self.root/'section.tex'; existing=section.read_bytes().decode('utf-8')
        section.write_bytes((existing+('' if not existing or existing.endswith(('\n','\r')) or not moved else '\r\n')+moved).encode('utf-8'))
        main.write_text(text[:row['start']]+text[row['end']:],encoding='utf-8',newline='')
        r=review(); target=r.read('section.tex'); start=target.index(moved)
        apply('reassociate_block',{'file':'section.tex','block_id':block,'source_revision':r.source_digest(target),
                                   'start':start,'end':start+len(moved)})
        accept(replacement); r=review()
        self.assertEqual(r.state['edits'][first]['superseded_by'],replacement)
        self.assertNotIn('superseded_by',r.state['edits'][independent])
        readiness=r.response_readiness([q]); self.assertTrue(readiness['ready']); self.assertEqual(set(readiness['basis']['accepted']),{independent,replacement})

    def test_reassociated_block_preserves_accepted_successor_and_reply_rework(self):
        self._reassociated_block_preserves_accepted_successor_and_reply_rework(False)

    def test_reassociated_block_preserves_compacted_accepted_fact(self):
        self._reassociated_block_preserves_accepted_successor_and_reply_rework(True)

    def test_restore_moved_block_preserves_accepted_successor_and_reply_rework(self):
        self._reassociated_block_preserves_accepted_successor_and_reply_rework(False, True)

    def test_restore_moved_block_preserves_compacted_accepted_fact(self):
        self._reassociated_block_preserves_accepted_successor_and_reply_rework(True, True)

    def _reassociated_block_preserves_accepted_successor_and_reply_rework(self, compacted, restore=False):
        (self.root/'review.txt').write_text('Explain this.\n',encoding='utf-8')
        (self.root/'section.tex').write_text('Section context.\n',encoding='utf-8')
        q={'id':'Q1','file':'review.txt','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review(); updated,result=getattr(r,method)(*args); r.persist(updated,digest(r.raw)); return result
        apply('begin','round-2',['main.tex','reply.tex','section.tex'])
        blocks={}
        for file,before in [('main.tex','The model is strong and fast.'),('reply.tex','Thank you.')]:
            r=review(); text=r.read(file); start=text.index(before); end=text.index('\n',start)+1
            blocks[file]=apply('prepare_block',{'file':file,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        def propose(file,before,after,kind='manuscript'):
            return apply('propose',{'file':file,'kind':kind,'block_id':blocks[file],'before':before,'after':after,'questions':[q]})['id']
        def accept(id_):
            r=review(); return apply('decide',[id_],[],{id_:r.state['edits'][id_]['versions'][-1]})
        first=propose('main.tex','The model is strong and fast.','First accepted.'); accept(first)
        reply=propose('reply.tex','Thank you.','Original reply.','response')
        second=propose('main.tex','First accepted.','Second accepted.'); accept(second)
        if compacted:
            from review_checkpoint import compact_automatic
            r=review(); version=r.state['edits'][second]['versions'][-1]
            r.git=lambda *args:b'fixture-commit\n'
            r.backup_status=lambda:{'saved_done':{'commit':'fixture-commit','review':{'session':r.state['session'],'accepted':{second:version},'sources':{'main.tex':{'blob':'fixture-commit'}}}}}
            updated,result=compact_automatic(r); self.assertIn(second,result['compacted_ids']); r.persist(updated,digest(r.raw))
            self.assertFalse(review().state['edits'][second]['versions'])
        apply('propose',{'after':'Adapted reply.'},reply)
        third=propose('main.tex','Second accepted.','Third accepted.')
        main=self.root/'main.tex'; text=review().read('main.tex'); row=review().block_row(text,'main.tex',blocks['main.tex'])
        moved=text[row['start']:row['end']]
        main.write_text(text[:row['start']]+text[row['end']:],encoding='utf-8',newline='')
        with (self.root/'section.tex').open('a',encoding='utf-8',newline='') as output: output.write(moved)
        r=review(); self.assertFalse(r.inspect(third)['source_match'])
        target=r.read('section.tex'); start=target.index(moved)
        request={'file':'section.tex','block_id':blocks['main.tex'],'source_revision':r.source_digest(target),
                 'start':start,'end':start+len(moved)}
        if restore:
            request['restore']=True
        apply('reassociate_block',request)
        r=review(); self.assertTrue(r.inspect(third)['source_match']); self.assertEqual(r.state['edits'][second]['file'],'section.tex')
        accept(third); r=review(); self.assertEqual(r.state['edits'][second]['superseded_by'],third)
        readiness=r.inspect(reply)['response_readiness']; self.assertEqual(readiness['blockers'],[]); self.assertIn('核对回复',readiness['reason'])
        apply('propose',{'after':'Reply after relocation.'},reply); self.assertTrue(review().inspect(reply)['response_readiness']['ready'])
        accept(reply); self.assertEqual(review().state['edits'][reply]['status'],'accepted')

    def test_unready_replies_can_be_rejected_without_accepting_or_changing_sources(self):
        (self.root/'review.txt').write_text('Explain this.\n', encoding='utf-8')
        q={'id':'Q1','file':'review.txt','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review(); updated,result=getattr(r,method)(*args); r.persist(updated,digest(r.raw)); return result
        blocks={}
        for file, before in [('main.tex','The model is strong and fast.'),('reply.tex','Thank you.')]:
            r=review(); text=r.read(file); start=text.index(before); end=text.index('\n',start)+1
            blocks[file]=apply('prepare_block',{'file':file,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        def propose(file,before,after,kind='manuscript'):
            return apply('propose',{'file':file,'kind':kind,'block_id':blocks[file],'before':before,'after':after,'questions':[q]})['id']
        def accept(id_):
            r=review(); return apply('decide',[id_],[],{id_:r.state['edits'][id_]['versions'][-1]})
        def reject(id_):
            r=review(); self.assertTrue(r.inspect(id_)['response_readiness']['ready'])
            sources={f:(self.root/f).read_bytes() for f in ('main.tex','reply.tex','review.txt')}
            version=r.state['edits'][id_]['versions'][-1]
            result=self.server().call('reject_options',{'project':str(self.root),'state':'.codex-review/state.json','id':id_,'version':version,'expected_sha256':digest(r.raw)})
            self.assertTrue(result['applied']); self.assertEqual(review().state['edits'][id_]['status'],'rejected')
            self.assertEqual(sources,{f:(self.root/f).read_bytes() for f in sources})
        first=propose('main.tex','The model is strong and fast.','First accepted.'); accept(first)
        reply=propose('reply.tex','Thank you.','First reply.','response')
        pending=propose('main.tex','First accepted.','Second accepted.'); reject(reply)
        self.assertEqual(review().state['edits'][pending]['status'],'pending'); accept(pending)
        reply=propose('reply.tex','Thank you.','Second reply.','response')
        later=propose('main.tex','Second accepted.','Third accepted.'); accept(later); reject(reply)
        reply=propose('reply.tex','Thank you.','Third reply.','response')
        (self.root/'review.txt').write_text('Question changed.\n',encoding='utf-8'); reject(reply)

    def test_begin_review_clears_prior_batch_dependency_identity(self):
        (self.root/'review.txt').write_text('Explain this.\n',encoding='utf-8')
        question={'id':'Q1','file':'review.txt','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('reply.tex');start=text.index('Thank you.');end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'reply.tex','kind':'question','start':start,'end':end,'source_revision':r.source_digest(text),'questions':[question]});r.persist(changed,digest(r.raw))
        r=review();r.state['blocks'][block['block_id']]['response_dependencies']=['1'];r.persist({},digest(r.raw));before=review().state['session']
        server=self.server();result=server.call('begin_review',{'project':str(self.root),'state':'.codex-review/state.json','expected_sha256':digest(review().raw),'round':'next','files':['main.tex','reply.tex']})
        self.assertTrue(result['applied']);r=review();self.assertNotEqual(r.state['session'],before)
        self.assertFalse(r.state['blocks'][block['block_id']].get('response_dependencies'));self.assertTrue(r.response_readiness([question])['ready'])
        self.assertEqual(r.cards()['question_stages'][0]['question'],question)

    def test_rejected_reply_does_not_obscure_new_accepted_response(self):
        (self.root/'review.tex').write_text('Explain this.\nExplain that.\n',encoding='utf-8')
        q={'id':'Q','file':'review.tex','quote':'Explain this.'}
        q2={'id':'Q2','file':'review.tex','quote':'Explain that.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        blocks={}
        for name,needle in [('main.tex','The model is strong and fast.'),('reply.tex','Thank you.')]:
            r=review();text=r.read(name);start=text.index(needle);end=text.index('\n',start)+1
            changed,block=r.prepare_block({'file':name,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw));blocks[name]=block['block_id']
        r=review();changed,first=r.propose({'file':'main.tex','kind':'manuscript','block_id':blocks['main.tex'],'before':'The model is strong and fast.','after':'First accepted.','questions':[q,q2]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([first['id']],[],{first['id']:r.state['edits'][first['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();changed,old=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['reply.tex'],'before':'Thank you.','after':'Old response.','questions':[q,q2]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([],[old['id']],{old['id']:r.state['edits'][old['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();stages={s['question']['id']:s for s in r.cards()['question_stages']}
        self.assertEqual([stages[k]['phase'] for k in ('Q','Q2')],['可撰写回复','可撰写回复'])
        self.assertTrue(all(stages[k]['readiness']['ready'] and not stages[k]['needs_review'] for k in ('Q','Q2')))
        context=self.server().call('read_context',{'project':str(self.root),'state':'.codex-review/state.json','ids':[old['id']]})['context']
        self.assertEqual(context['items'][old['id']]['status'],'rejected');self.assertIn('Thank you.',r.read('reply.tex'))
        r=review();changed,later=r.propose({'file':'main.tex','kind':'manuscript','block_id':blocks['main.tex'],'before':'First accepted.','after':'Later accepted.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([later['id']],[],{later['id']:r.state['edits'][later['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();changed,new=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['reply.tex'],'before':'Thank you.','after':'New response.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([new['id']],[],{new['id']:r.state['edits'][new['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();self.assertFalse(any(s['question']==q for s in r.cards()['question_stages']));self.assertEqual(r.state['edits'][old['id']]['status'],'rejected');self.assertEqual(r.state['edits'][new['id']]['status'],'accepted')
        context=self.server().call('read_context',{'project':str(self.root),'state':'.codex-review/state.json','ids':[old['id'],new['id']]})['context']
        self.assertEqual(context['items'][old['id']]['status'],'rejected');self.assertEqual(context['items'][new['id']]['status'],'accepted')
        r=review();changed,rejected=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['reply.tex'],'before':'New response.','after':'Rejected revision.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([],[rejected['id']],{rejected['id']:r.state['edits'][rejected['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();self.assertEqual(next(s for s in r.cards()['question_stages'] if s['question']==q)['phase'],'可撰写回复')
        packet=r.cards();self.assertEqual(set(packet['stage_sources']),{'main.tex','reply.tex','review.tex'})
        reply_path=self.root/'reply.tex';reply_path.write_text(reply_path.read_text(encoding='utf-8').replace('New response.','Author changed reply.'),encoding='utf-8')
        r=review();self.assertEqual(next(s for s in r.cards()['question_stages'] if s['question']==q)['phase'],'可撰写回复')
        (self.root/'review.tex').write_text('Changed question.\nExplain that.\n',encoding='utf-8')
        r=review();stages={s['question']['id']:s for s in r.cards()['question_stages']};self.assertTrue(stages['Q']['readiness']['ready']);self.assertEqual(stages['Q']['readiness']['reason'],'关联问题待核对')

    def test_implicit_single_acceptance_survives_both_checkpoint_paths(self):
        from review_checkpoint import compact, compact_automatic
        (self.root/'review.tex').write_text('Question one.\nQuestion two.\n',encoding='utf-8')
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        for number, original in enumerate(('The model is strong and fast.','Unchanged context after.'),1):
            q={'id':f'Q{number}','file':'review.tex','quote':f'Question {"one" if number == 1 else "two"}.'}
            r=review();text=r.read('main.tex');start=text.index(original);end=text.index('\n',start)+1
            updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(updated,digest(r.raw))
            r=review();updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':original,'after':f'Accepted single {number}.','questions':[q]});r.persist(updated,digest(r.raw))
            r=review();version=r.state['edits'][item['id']]['versions'][-1];updated,_=r.decide([item['id']],[],{item['id']:version});r.persist(updated,digest(r.raw))
            r=review();self.assertTrue(r.response_readiness([q])['ready']);self.assertNotIn('accepted_option',r.state['edits'][item['id']])
            r.git=lambda *args:b'fixture-commit\n'
            if number == 1:
                r.backup_status=lambda:{'saved_done':{'commit':'fixture-commit','review':{'session':r.state['session'],'accepted':{item['id']:version},'sources':{'main.tex':{'blob':'fixture-commit'}}}}}
                compact_automatic(r)
            else:
                r.state['pending_backup']={'commit':'fixture-commit','files':{},'accepted':{item['id']:version},'closed':{item['id']:{'status':'accepted','version':version}}}
                compact(r)
            r.persist({},digest(r.raw));r=review();fact=r.state['edits'][item['id']]['accepted_fact']
            self.assertEqual(fact['after'],f'Accepted single {number}.');self.assertIsNone(fact['option']);self.assertTrue(r.response_readiness([q])['ready'])
            context=self.server().call('read_context',{'project':str(self.root),'state':'.codex-review/state.json','ids':[item['id']]})['context']
            self.assertEqual(context['items'][item['id']]['accepted_text'],f'Accepted single {number}.')
        r=review();text=r.read('reply.tex');start=text.index('Thank you.');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(updated,digest(r.raw))
        r=review();updated,reply=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':'Thank you.','after':'Thank you, revised.','questions':[q]});r.persist(updated,digest(r.raw))
        self.assertTrue(review().inspect(reply['id'])['response_readiness']['ready'])
        source=self.root/'main.tex';source.write_text(source.read_text(encoding='utf-8').replace('Accepted single 2.','Changed after compact.'),encoding='utf-8')
        packet=review().cards();stage=next(s for s in packet['question_stages'] if s['question']==q)
        self.assertTrue(stage['readiness']['ready']);self.assertIn('Changed after compact.',packet['stage_sources']['main.tex'])

    def test_completed_links_are_removed_and_later_manuscript_does_not_reopen_old_reply(self):
        (self.root/'review.tex').write_text('Explain this.\n',encoding='utf-8')
        q={'id':'Q','file':'review.tex','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        blocks={}
        for name,needle in [('main.tex','The model is strong and fast.'),('reply.tex','Thank you.')]:
            r=review();text=r.read(name);start=text.index(needle);end=text.index('\n',start)+1
            changed,block=r.prepare_block({'file':name,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw));blocks[name]=block['block_id']
        r=review();changed,first=r.propose({'file':'main.tex','kind':'manuscript','block_id':blocks['main.tex'],'before':'The model is strong and fast.','questions':[q],
            'options':[{'label':x,'after':'First '+x+'.','reason':x} for x in 'ABC']});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([first['id']],[],{first['id']:r.state['edits'][first['id']]['versions'][-1]},option='B');r.persist(changed,digest(r.raw))
        r=review();changed,reply=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['reply.tex'],'before':'Thank you.','after':'Thank you, revised.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([reply['id']],[],{reply['id']:r.state['edits'][reply['id']]['versions'][-1]},option='A');r.persist(changed,digest(r.raw))
        r=review();self.assertEqual(r.cards()['question_stages'],[])
        changed,later=r.propose({'file':'main.tex','kind':'manuscript','block_id':blocks['main.tex'],'before':'First B.','after':'Further saved revision.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([later['id']],[],{later['id']:r.state['edits'][later['id']]['versions'][-1]},option='A');r.persist(changed,digest(r.raw))
        r=review();stage=r.cards()['question_stages'][0];self.assertEqual(stage['phase'],'可撰写回复');self.assertTrue(stage['readiness']['ready'])
        self.assertFalse(stage['needs_review']);self.assertEqual(r.state['edits'][reply['id']]['status'],'accepted')
        changed,new=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['reply.tex'],'before':'Thank you, revised.','after':'Thank you, further revised.','questions':[q]});r.persist(changed,digest(r.raw))
        self.assertNotEqual(new['id'],reply['id']);self.assertIn('Thank you, revised.',(self.root/'reply.tex').read_text(encoding='utf-8'))
        self.assertEqual(review().cards()['question_stages'][0]['phase'],'回复审核中')
        r=review();changed,_=r.decide([new['id']],[],{new['id']:r.state['edits'][new['id']]['versions'][-1]},option='A');r.persist(changed,digest(r.raw))
        r=review();self.assertEqual(r.cards()['question_stages'],[]);self.assertEqual(r.state['edits'][reply['id']]['status'],'accepted')

    def test_compacted_reply_does_not_relocate_history_or_hide_unrelated_pending_cards(self):
        (self.root/'review.tex').write_text('Explain this.\n',encoding='utf-8')
        q={'id':'Q','file':'review.tex','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('reply.tex');start=text.index('Thank you.');end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text),'questions':[q]});r.persist(changed,digest(r.raw))
        r=review();changed,reply=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':'Thank you.','after':'Accepted reply.','questions':[q]});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][reply['id']]['versions'][-1];changed,_=r.decide([reply['id']],[],{reply['id']:version});r.persist(changed,digest(r.raw))
        r=review();edit=r.state['edits'][reply['id']];edit['accepted_fact']={'version':version,'option':None,'after':'Accepted reply.'};edit['versions']=[]
        r.persist({},digest(r.raw));r=review();self.assertTrue(r.locate_edit(r.read('reply.tex'),r.state['edits'][reply['id']]))
        edit=r.state['edits'][reply['id']];edit.pop('accepted_fact');edit.pop('anchor');edit['checkpoint']='fixture-checkpoint';r.persist({},digest(r.raw))
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        r=review();changed,pending=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','after':'A pending revision.'});r.persist(changed,digest(r.raw))
        r=review();before=r.raw;sources={name:(self.root/name).read_bytes() for name in ('main.tex','reply.tex','review.tex')}
        packet=r.cards({});self.assertFalse(any(row['question']==q for row in packet['question_stages']))
        self.assertIn(pending['id'],packet['cards'])
        self.assertEqual(review().raw,before);self.assertEqual(sources,{name:(self.root/name).read_bytes() for name in sources})

    def test_author_checkpoint_compacts_accepted_question_without_losing_response_fact(self):
        from review_checkpoint import compact
        (self.root/'review.tex').write_text('Explain this.\n',encoding='utf-8')
        q={'id':'Q','file':'review.tex','quote':'Explain this.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(updated,digest(r.raw))
        r=review();updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','questions':[q],
            'options':[{'label':label,'after':'Selected '+label+'.','reason':label} for label in 'ABC']});r.persist(updated,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1];updated,_=r.decide([item['id']],[],{item['id']:version},option='C');r.persist(updated,digest(r.raw))
        r=review();r.state['pending_backup']={'commit':'fixture-commit','files':{},'accepted':{item['id']:version},'closed':{item['id']:{'status':'accepted','version':version}}}
        r.git=lambda *args:b'fixture-commit\n';compact(r);r.persist({},digest(r.raw))
        r=review();self.assertTrue(r.response_readiness([q])['ready']);self.assertEqual(r.state['edits'][item['id']]['accepted_fact']['option'],'C')
        self.assertEqual(r.state['edits'][item['id']]['versions'],[])

    def test_accepted_independent_edits_in_one_block_remain_reply_prerequisites(self):
        path=self.root/'main.tex';path.write_text(path.read_text(encoding='utf-8').replace('The model is strong and fast.', 'First old sentence. Second old sentence.'),encoding='utf-8')
        (self.root/'review.txt').write_text('Clarify both sentences.\n',encoding='utf-8')
        question={'id':'Q','file':'review.txt','quote':'Clarify both sentences.'}
        fixtures.NativeReview.install_sidecar(self,dict(self.review().state,schema=3,option_migration_complete=True))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        r=review();source=r.read('main.tex');start=source.index('First old sentence.');end=source.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source)})
        r.persist(changed,digest(r.raw));ids=[]
        for n,old in enumerate(('First old sentence.','Second old sentence.'),1):
            r=review();changed,result=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':old,'questions':[question],
                'options':[{'label':label,'after':f'Sentence {n} {label}.','reason':label} for label in 'ABC']})
            r.persist(changed,digest(r.raw));ids.append(result['id'])
        for id_,option in zip(ids,('B','C')):
            r=review();version=r.state['edits'][id_]['versions'][-1]
            changed,_=r.decide([id_],[],{id_:version},option=option);r.persist(changed,digest(r.raw))
        r=review();self.assertTrue(r.response_readiness([question])['ready'])
        self.assertEqual([r.state['edits'][id_]['accepted_option'] for id_ in ids],['B','C'])
        self.assertIn('Sentence 1 B. Sentence 2 C.',r.read('main.tex'))

    def test_existing_response_and_manuscript_can_be_accepted_together(self):
        (self.root/'review.txt').write_text('Reviewer question.\n', encoding='utf-8')
        question = {'id':'R1-Q1', 'file':'review.txt', 'quote':'Reviewer question.'}
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3, option_migration_complete=True))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        blocks = {}
        for file, text in [('main.tex','The model is strong and fast.'), ('reply.tex','Thank you.')]:
            r=review(); source=r.read(file); start=source.index(text); end=source.index('\n',start)+1
            changed, block=r.prepare_block({'file':file,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source)})
            r.persist(changed,digest(r.raw)); blocks[text]=block['block_id']
        r=review(); changed, reply=r.propose({'file':'reply.tex','kind':'response','block_id':blocks['Thank you.'],
            'before':'Thank you.','after':'Thank you for noting this.'}); r.persist(changed,digest(r.raw))
        r=review(); version=r.state['edits'][reply['id']]['versions'][-1]
        changed,_=r.update_questions(reply['id'],version,[question]); r.persist(changed,digest(r.raw))
        r=review(); changed, manuscript=r.propose({'file':'main.tex','kind':'manuscript','block_id':blocks['The model is strong and fast.'],
            'before':'The model is strong and fast.','after':'The model is reliable.','questions':[question]}); r.persist(changed,digest(r.raw))
        r=review(); before=r.raw; sources={name:(self.root/name).read_bytes() for name in ('main.tex','reply.tex')}
        versions={id_:r.state['edits'][id_]['versions'][-1] for id_ in (manuscript['id'],reply['id'])}
        with self.assertRaises(Conflict):
            r.decide([manuscript['id'],reply['id']], [], {**versions,reply['id']:'stale'})
        self.assertEqual(review().raw,before)
        self.assertEqual({name:(self.root/name).read_bytes() for name in sources},sources)
        self.assertTrue(review().inspect(reply['id'])['response_readiness']['ready'])
        self.assertTrue(review().cards()['edits'][reply['id']]['response_readiness']['ready'])
        self.assertNotIn('confirm_response_exception', [tool[0] for tool in TOOLS])
        r=review(); changed, revised=r.propose({'options':[{'label':'A','after':'Response after author decision.','reason':'fixture'}],
            'fewer_options_reason':'fixture'}, reply['id']); r.persist(changed,digest(r.raw))
        self.assertTrue(review().inspect(reply['id'])['response_readiness']['ready'])
        self.assertTrue(review().cards()['edits'][reply['id']]['response_readiness']['ready'])
        self.assertEqual(revised['id'], reply['id'])
        self.assertNotEqual(review().state['edits'][reply['id']]['versions'][-1], version)
        r=review(); versions[reply['id']]=r.state['edits'][reply['id']]['versions'][-1]
        changed,_=r.decide([manuscript['id'],reply['id']], [], versions, {reply['id']:'A'}); r.persist(changed,digest(r.raw))
        self.assertIn('The model is reliable.',review().read('main.tex'))
        self.assertIn('Response after author decision.',review().read('reply.tex'))

    def test_response_keeps_question_associations_without_blocking_on_manuscript(self):
        (self.root/'review.txt').write_text('Reviewer asks about evidence.\nReviewer also asks about scope.\nReviewer asks about data.\n', encoding='utf-8')
        question = {'id':'R1-Q1', 'file':'review.txt', 'quote':'Reviewer asks about evidence.'}
        shared = {'id':'R1-Q2', 'file':'review.txt', 'quote':'Reviewer also asks about scope.'}
        registered = {'id':'R1-Q3', 'file':'review.txt', 'quote':'Reviewer asks about data.'}
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3, option_migration_complete=True))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        blocks = {}
        for file, text in [('main.tex','The model is strong and fast.'), ('main.tex','Unchanged context after.'), ('reply.tex','Thank you.')]:
            r = review(); source = r.read(file); start = source.index(text); end = source.index('\n', start) + 1
            changed, block = r.prepare_block({'file':file, 'kind':'paragraph', 'start':start, 'end':end, 'source_revision':r.source_digest(source)})
            r.persist(changed, digest(r.raw)); blocks[text] = block['block_id']
        ids = []
        for n, original in enumerate(('The model is strong and fast.', 'Unchanged context after.'), 1):
            r = review(); changed, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':blocks[original],
                'before':original, 'questions':[question, shared] if n == 1 else [question], 'options':[{'label':label, 'after':f'Accepted {n} {label}.', 'reason':label} for label in 'ABC']})
            r.persist(changed, digest(r.raw)); ids.append(item['id'])
        r=review(); r.state['blocks'][blocks['Thank you.']]['questions']=[registered]
        r.state['blocks'][blocks['Thank you.']]['response_dependencies']=[ids[1]]
        r.persist({},digest(r.raw))
        response = {'file':'reply.tex', 'kind':'response', 'block_id':blocks['Thank you.'], 'before':'Thank you.',
            'questions':[registered], 'deps':[], 'options':[{'label':label, 'after':f'Response {label}.', 'reason':label} for label in 'ABC']}
        server = self.server(); args = {'project':str(self.root), 'state':'.codex-review/state.json'}
        self.assertTrue(review().response_readiness([question])['ready'])
        _,unlinked=review().propose({**response, 'questions':[]})
        self.assertEqual(unlinked['id'],'a')
        r=review(); v=r.state['edits'][ids[0]]['versions'][-1]; changed,_=r.decide([ids[0]], [], {ids[0]:v}, option='B'); r.persist(changed,digest(r.raw))
        self.assertTrue(review().response_readiness([shared])['ready'])
        self.assertEqual(review().response_readiness([registered])['blockers'], [ids[1]])
        self.assertEqual(next(row for row in review().cards()['question_stages'] if row['question'] == registered)['phase'], '正文审核中')
        self.assertTrue(review().response_readiness([question])['ready'])
        r=review(); v=r.state['edits'][ids[1]]['versions'][-1]; changed,_=r.decide([ids[1]], [], {ids[1]:v}, option='C'); r.persist(changed,digest(r.raw))
        self.assertTrue(review().response_readiness([registered])['ready'])
        self.assertEqual(next(row for row in review().cards()['question_stages'] if row['question'] == registered)['phase'], '可撰写回复')
        r=review(); self.assertEqual(r.cards()['question_stages'][0]['phase'], '可撰写回复')
        saved=server.call('propose_options', {**args, 'expected_sha256':digest(r.raw), 'spec':response})
        context=server.call('read_context', {**args, 'ids':[saved['id'],*ids]})['context']
        self.assertEqual([context['items'][id_]['accepted_option'] for id_ in ids], ['B','C'])
        self.assertTrue(context['items'][saved['id']]['response_readiness']['ready'])
        before=review().raw
        path=self.root/'main.tex'; path.write_text(path.read_text(encoding='utf-8').replace('Accepted 1 B.', 'Author changed this.'), encoding='utf-8')
        r=review(); self.assertTrue(r.inspect(saved['id'])['response_readiness']['ready'])
        self.assertEqual(review().raw, before)
        r=review();changed,_=r.decide([saved['id']],[],{saved['id']:saved['version']},option='A');r.persist(changed,digest(r.raw))
        path.write_text(path.read_text(encoding='utf-8').replace('Author changed this.', 'Author changed later.'),encoding='utf-8')
        r=review(); self.assertFalse(any(row['question']==registered for row in r.cards()['question_stages']))
        self.assertFalse(r.inspect(ids[0])['source_match'])
        self.assertEqual(r.state['edits'][saved['id']]['status'],'accepted')
        self.assertIn('Response A.', (self.root/'reply.tex').read_text(encoding='utf-8'))

    def test_sidecar_migrated_candidate_and_clean_rework_preserve_original_proof(self):
        from review_option_migration import prepare
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3, option_migration_complete=True))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start)+1
        changed, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
            'source_revision':r.source_digest(text)})
        r.persist(changed, digest(r.raw))
        r = review(); changed, row = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
            'before':'The model is strong and fast.', 'after':'The model is reliable.'})
        r.persist(changed, digest(r.raw)); id_ = row['id']
        r = review(); edit = r.state['edits'][id_]; payload = r.payload(edit)
        raw = '% CODEX-PARAGRAPH-PLAN-BEGIN\n% original fixture intent\n% CODEX-PARAGRAPH-PLAN-END\nThe model is reliable.'
        payload['after'] = raw
        if 'options' in payload: payload['options'][0]['after'] = raw
        version = r.snapshot({'original.tex':payload['before'].encode('utf-8'), 'candidate.tex':raw.encode('utf-8'),
                              'span.json':json.dumps(payload, ensure_ascii=False).encode('utf-8')}, 'fixture migrated candidate')
        proof = {**prepare(raw), 'rule_source':f"candidate:{r.state['session']}:{id_}:{version}:A"}
        edit['versions'] = [version]; edit['migration_item_id'] = id_; edit['option_migration'] = {version:{'A':proof}}
        r.state['option_migration_manifest'] = {id_:{version:['A']}}
        r.persist({}, digest(r.raw))
        server = self.server(); args = {'project':str(self.root), 'state':'.codex-review/state.json', 'ids':[id_]}
        context = server.call('read_context', args)['context']
        self.assertEqual(context['items'][id_]['options'][0]['after'], 'The model is reliable.')
        r = review(); r.state['edits'][id_].update(status='accepted', accepted_option='A'); r.persist({}, digest(r.raw))
        accepted = server.call('read_context', args)['context']['items'][id_]
        self.assertEqual(accepted['accepted_option'], 'A')
        self.assertEqual(accepted['options'][0]['after'], 'The model is reliable.')
        self.assertNotIn('historical_candidate_unavailable', accepted)
        r = review(); r.state['edits'][id_]['status'] = 'pending'; r.state['edits'][id_].pop('accepted_option'); r.persist({}, digest(r.raw))
        context = server.call('read_context', args)['context']
        before = (self.root/'main.tex').read_bytes()
        saved = server.call('rework_options', {'project':str(self.root), 'state':args['state'], 'id':id_, 'version':version,
            'expected_sha256':context['sha256'], 'spec':{'options':[{'label':'A', 'after':'The model is reliable here.',
            'reason':'fixture'}], 'fewer_options_reason':'fixture'}})
        latest = server.call('read_context', args)['context']['items'][id_]
        self.assertEqual(latest['version'], saved['version'])
        self.assertEqual(latest['options'][0]['after'], 'The model is reliable here.')
        self.assertEqual(review().state['edits'][id_]['option_migration'][version]['A'], proof)
        self.assertEqual((self.root/'main.tex').read_bytes(), before)
        r = review(); edit = r.state['edits'][id_]; payload = r.payload(edit)
        choices = [{'label':label, 'after':raw.replace('reliable.', f'reliable {label}.'), 'reason':label} for label in 'ABC']
        payload.update(after=choices[0]['after'], options=choices)
        current = r.snapshot({'original.tex':payload['before'].encode('utf-8'),
            'candidate.tex':payload['after'].encode('utf-8'),
            'span.json':json.dumps(payload, ensure_ascii=False).encode('utf-8')}, 'fixture mapped options')
        edit['versions'].append(current); edit['status'] = 'accepted'; edit['accepted_option'] = 'B'
        edit['option_migration'][current] = {o['label']:{**prepare(o['after']),
            'rule_source':f"candidate:{r.state['session']}:{id_}:{current}:{o['label']}"} for o in choices}
        r.state['option_migration_manifest'][id_][current] = ['A','B','C']
        r.persist({}, digest(r.raw))
        selected = server.call('read_context', args)['context']['items'][id_]
        self.assertEqual(selected['accepted_option'], 'B')
        self.assertEqual([o['after'] for o in selected['options']], [f'The model is reliable {label}.' for label in 'ABC'])
        self.assertNotIn('historical_candidate_unavailable', selected)

    def test_sidecar_related_questions_keep_exact_dependencies_and_unselected_work(self):
        path = self.root / 'reply.tex'
        path.write_text(path.read_text(encoding='utf-8').replace('Thank you.\n',
            'Thank you.\n\nReviewer second point.\n'), encoding='utf-8')
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3, option_migration_complete=True))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        blocks = {}
        for file, text in [('main.tex','The model is strong and fast.'), ('main.tex','Unchanged context after.'),
                           ('reply.tex','Thank you.'), ('reply.tex','Reviewer second point.')]:
            r = review(); source = r.read(file); start = source.index(text); end = source.index('\n', start) + 1
            changed, block = r.prepare_block({'file':file, 'kind':'paragraph', 'start':start, 'end':end,
                'source_revision':r.source_digest(source)})
            r.persist(changed, digest(r.raw)); blocks[text] = block['block_id']
        rows = []
        for number, original in enumerate(('The model is strong and fast.', 'Unchanged context after.'), 1):
            r = review(); changed, item = r.propose({'file':'main.tex', 'kind':'manuscript',
                'block_id':blocks[original], 'before':original, 'after':f'Fixture table or conclusion {number}.',
                'questions':[{'id':f'R{number}-Q1', 'file':'reply.tex', 'quote':('Thank you.', 'Reviewer second point.')[number-1]}]})
            r.persist(changed, digest(r.raw)); rows.append(item['id'])
            r = review(); version = r.state['edits'][item['id']]['versions'][-1]
            changed, _ = r.decide([item['id']], [], {item['id']:version})
            r.persist(changed, digest(r.raw))
        ids = []
        for number, original in enumerate(('Thank you.', 'Reviewer second point.'), 1):
            r = review(); changed, item = r.propose({'file':'reply.tex', 'kind':'response',
                'block_id':blocks[original], 'before':original, 'after':f'Fixture response {number}.',
                'questions':[{'id':f'R{number}-Q1', 'file':'reply.tex', 'quote':original}], 'deps':[rows[number-1]]})
            r.persist(changed, digest(r.raw)); ids.append(item['id'])
        server = self.server(); args = {'project':str(self.root), 'state':'.codex-review/state.json'}
        before = {name:(self.root/name).read_bytes() for name in ('main.tex','reply.tex')}
        context = server.call('read_context', {**args, 'ids':ids})['context']
        self.assertEqual(set(context['items']), set(ids + rows))
        self.assertEqual({q['id'] for q in context['questions'].values()}, {'R1-Q1','R2-Q1'})
        other = review().state['edits'][ids[1]].copy()
        saved = server.call('rework_options', {**args, 'id':ids[0], 'version':context['items'][ids[0]]['version'],
            'expected_sha256':context['sha256'], 'spec':{'options':[{'label':'A','after':'Revised fixture response.','reason':'fixture'}],
            'fewer_options_reason':'fixture'}})
        after = server.call('read_context', {**args, 'ids':ids})['context']
        self.assertEqual(after['items'][ids[0]]['version'], saved['version'])
        self.assertEqual(after['items'][ids[0]]['deps'], [rows[0]])
        self.assertEqual(review().state['edits'][ids[1]], other)
        self.assertEqual({name:(self.root/name).read_bytes() for name in before}, before)

    def test_context_with_unmapped_decided_legacy_dependency(self):
        legacy = '% CODEX-PARAGRAPH-PLAN-BEGIN\n% old intent\n% CODEX-PARAGRAPH-PLAN-END\nAccepted text.'
        first = self.apply('propose', {'file':'main.tex', 'kind':'manuscript',
            'before':'The model is strong and fast.', 'options':[
                {'label':label, 'after':legacy + label, 'reason':label} for label in 'ABC']})['id']
        review = self.review()
        review.state['edits'][first].update(status='accepted', accepted_option='A')
        review.state['option_migration_complete'] = True
        fixtures.NativeReview.install_sidecar(self, dict(review.state, schema=3))
        def sidecar(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        review = sidecar(); text = review.read('reply.tex')
        start = text.index('Thank you.'); end = text.index('\n', start) + 1
        updated, block = review.prepare_block({'file':'reply.tex', 'kind':'paragraph', 'start':start, 'end':end,
            'source_revision':review.source_digest(text)})
        review.persist(updated, digest(review.raw))
        review = sidecar()
        updated, row = review.propose({'file':'reply.tex', 'kind':'response', 'block_id':block['block_id'],
            'before':'Thank you.', 'after':'Thank you for the suggestion.', 'deps':[first]})
        review.persist(updated, digest(review.raw)); second = row['id']
        review = sidecar(); version = review.state['edits'][second]['versions'][-1]
        updated, note = review.feedback({'id':second, 'version':version, 'side':'original',
            'start':0, 'end':5, 'quote':'Thank', 'text':'Preserve this requirement.'})
        review.persist(updated, digest(review.raw))
        result = self.server().call('read_context', {'project':str(self.root),
            'state':'.codex-review/state.json', 'ids':[second]})['context']
        self.assertEqual(result['items'][first]['status'], 'accepted')
        self.assertEqual(result['items'][first]['accepted_option'], 'A')
        self.assertEqual(result['items'][first]['version'], sidecar().state['edits'][first]['versions'][-1])
        self.assertTrue(result['items'][first]['historical_candidate_unavailable'])
        self.assertNotIn('options', result['items'][first])
        self.assertEqual(result['items'][second]['options'][0]['after'], 'Thank you for the suggestion.')
        self.assertTrue(result['items'][second]['source_match'])
        self.assertEqual(result['items'][second]['deps'], [first])
        self.assertEqual(result['items'][second]['requests'][0]['text'], 'Preserve this requirement.')
        server = self.server()
        args = {'project':str(self.root), 'state':'.codex-review/state.json'}
        before = (self.root / 'reply.tex').read_bytes()
        saved = server.call('rework_options', {**args, 'id':second, 'version':result['items'][second]['version'],
            'expected_sha256':result['sha256'], 'spec':{'options':[{'label':'A', 'after':'Updated reply.', 'reason':'fixture'}],
            'fewer_options_reason':'fixture'}})
        refreshed = server.call('read_context', {**args, 'ids':[second]})['context']
        self.assertEqual(refreshed['items'][second]['id'], second)
        self.assertEqual(refreshed['items'][second]['version'], saved['version'])
        self.assertEqual(refreshed['items'][second]['options'][0]['after'], 'Updated reply.')
        feedback = server.call('read_feedback', {**args, 'ids':[second]})['items']
        self.assertEqual(feedback[0]['version'], version)
        self.assertEqual(feedback[0]['requests'][0]['text'], 'Preserve this requirement.')
        self.assertEqual((self.root / 'reply.tex').read_bytes(), before)
        command = [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).with_name('mcp_server.py')),
                   '--registrations', str(server.registrations)]
        request = {'jsonrpc':'2.0', 'id':1, 'method':'tools/call',
                   'params':{'name':'read_context', 'arguments':{**args, 'ids':[second]}}}
        self.assertTrue(self.root.resolve().is_relative_to(fixtures.ROOT.resolve()))
        child = subprocess.run(command, cwd=self.root, env=os.environ.copy(),
            input=(json.dumps(request, ensure_ascii=False)+'\n').encode('utf-8'), stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        (self.root/'ah-mcp-stdout.log').write_bytes(child.stdout)
        (self.root/'ah-mcp-stderr.log').write_bytes(child.stderr)
        (self.root/'ah-mcp-run.json').write_text(json.dumps({'argv':command, 'cwd':str(self.root),
            'env':{k:os.environ[k] for k in ('PYTHONPATH','SOURCE_REVIEW_FIXTURES') if k in os.environ},
            'request':request, 'exit':child.returncode}, ensure_ascii=False), encoding='utf-8')
        self.assertEqual(child.returncode, 0, child.stderr.decode('utf-8', errors='replace'))
        response = json.loads(child.stdout.decode('utf-8').splitlines()[-1])['result']
        self.assertFalse(response.get('isError'), response)
        self.assertEqual(response['structuredContent']['context']['items'][second]['version'], saved['version'])
        with self.assertRaisesRegex(Conflict, '文件 main.tex.*方案 A'):
            server.call('read_context', {**args, 'ids':[first]})
        with self.assertRaisesRegex(Conflict, '已经外置.*不能修复候选旧注释'):
            server.call('migrate_state', args)
        state_path = self.root / '.codex-review' / 'state.json'
        original = state_path.read_bytes()
        state = json.loads(original)
        old = state['edits'][first]
        for label in ('B', 'C'):
            old['accepted_option'] = label
            state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
            data = server.call('read_context', {**args, 'ids':[second]})['context']
            self.assertEqual(data['items'][first]['accepted_option'], label)
            self.assertTrue(data['items'][first]['historical_candidate_unavailable'])
        old['accepted_option'] = 'D'
        state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
        with self.assertRaisesRegex(Conflict, 'Unknown candidate option'):
            server.call('read_context', {**args, 'ids':[second]})
        old['accepted_option'] = 'A'
        for status in ('accepted', 'rejected'):
            old['status'] = status
            state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
            data = server.call('read_context', {**args, 'ids':[second]})['context']
            self.assertEqual(data['items'][first]['status'], status)
            self.assertTrue(data['items'][first]['historical_candidate_unavailable'])
        old['status'] = 'pending'
        state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
        with self.assertRaisesRegex(Conflict, '精确迁移资料'):
            server.call('read_context', {**args, 'ids':[second]})
        old['status'] = 'accepted'
        old['previous_feedback'] = {'version':old['versions'][-1], 'requests':[
            {'id':'held-fixture', 'version':old['versions'][-1], 'status':'open', 'held':True}]}
        state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
        with self.assertRaisesRegex(Conflict, '精确迁移资料'):
            server.call('read_context', {**args, 'ids':[second]})
        with self.assertRaisesRegex(Conflict, '精确迁移资料'):
            server.call('read_feedback', {**args, 'ids':[first]})
        old.pop('previous_feedback')
        old['migration_item_id'] = first
        state['option_migration_manifest'] = {first:{old['versions'][-1]:['A']}}
        state_path.write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')
        with self.assertRaisesRegex(Conflict, '迁移清单不完整'):
            server.call('read_context', {**args, 'ids':[second]})
        state_path.write_bytes(original)
        review = sidecar(); text = review.read('main.tex')
        start = text.index('Unchanged context after.'); end = text.index('\n', start) + 1
        updated, block = review.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
            'source_revision':review.source_digest(text)})
        review.persist(updated, digest(review.raw))
        review = sidecar(); before = review.raw
        with self.assertRaisesRegex(Conflict, '新候选含未迁移的旧版机器注释'):
            review.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
                            'before':'Unchanged context after.', 'after':legacy})
        self.assertEqual(sidecar().raw, before)

    def test_group_excerpt_uses_existing_support_and_keeps_logical_kind(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        state='.codex-review/state.json'
        def review(): return fixtures.Review(self.root,state,'missing-git')
        main=self.root/'main.tex'; listing='\\begin{description}\n\\item[First] Fictional first.\n\\item[Second] Fictional second.\n\\end{description}\n'
        main.write_text(main.read_text(encoding='utf-8').replace('Unchanged context after.',listing+'\nUnchanged context after.'),encoding='utf-8',newline='')
        r=review(); text=r.read('main.tex'); start=text.index(listing); end=start+len(listing)
        changed,group=r.prepare_block({'file':'main.tex','kind':'group','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        r=review();text=r.read('reply.tex');start=text.index('Thank you.');end=text.index('\n',start)+1
        changed,reply=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        support=self.root/'texscholar-excerpt.sty'; shipped=Path(__file__).with_name('texscholar-excerpt.sty').read_bytes();support.write_bytes(shipped)
        r=review();main_text=r.read('main.tex');reply_text=r.read('reply.tex');pos=reply_text.index('Thank you.')+len('Thank you.')
        spec={'file':'reply.tex','block_id':reply['block_id'],'start':pos,'end':pos,'before':'','source_revision':r.source_digest(reply_text),'root_revision':r.source_digest(reply_text),'mode':'insert','sources':[{'file':'main.tex','block_id':group['block_id'],'source_revision':r.source_digest(main_text)}]}
        roles={'status':'confirmed','files':[{'file':'main.tex','roles':['manuscript'],'root':'main.tex'},{'file':'reply.tex','roles':['response'],'root':'reply.tex'}]}
        args={'project':str(self.root),'state':state,'expected_sha256':digest(r.raw),'spec':spec};server=self.server()
        with patch('mcp_server.scan_roles',return_value=roles):
            preview=server.call('prepare_excerpt',args); result=server.call('prepare_excerpt',{**args,'apply':True})
        self.assertEqual(preview['sources'][0]['text'].replace('\r\n','\n'),listing);self.assertTrue(result['applied']);self.assertEqual(support.read_bytes(),shipped)
        packet=server.call('read_context',{'project':str(self.root),'state':state,'files':['main.tex']})['context']
        self.assertEqual(next(row for row in packet['blocks']['main.tex'] if row['id']==group['block_id'])['kind'],'group')
        self.assertNotIn('TS-BLOCK-',main.read_text(encoding='utf-8'))
        customized=shipped+b'\n% fictional customization\n';support.write_bytes(customized)
        with self.assertRaisesRegex(Conflict,'内容不同'):
            review().prepare_excerpt_support('reply.tex')
        self.assertEqual(support.read_bytes(),customized)

    def test_excerpt_insert_uses_nested_document_root_and_guarded_resource(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        state = '.codex-review/state.json'
        nested = self.root/'response'; nested.mkdir()
        (nested/'reply.tex').write_text('\\documentclass{article}\n\\begin{document}\nThank you.\n\\end{document}\n', encoding='utf-8')
        def review(): return fixtures.Review(self.root,state,'missing-git')
        r=review(); updated,_=r.begin('round-2',['main.tex','response/reply.tex']); r.persist(updated,digest(r.raw))
        ids={}
        for name, needle in [('main.tex','The model'),('response/reply.tex','Thank you.')]:
            r=review(); text=r.read(name); start=text.index(needle); end=text.index('\n',start)+1
            updated,row=r.prepare_block({'file':name,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
            r.persist(updated,digest(r.raw)); ids[name]=row['block_id']
        r=review(); reply=r.read('response/reply.tex'); main=r.read('main.tex'); position=reply.index('Thank you.')+len('Thank you.')
        spec={'file':'response/reply.tex','block_id':ids['response/reply.tex'],'start':position,'end':position,'before':'',
              'source_revision':r.source_digest(reply),'root_revision':r.source_digest(reply),'mode':'insert',
              'sources':[{'file':'main.tex','block_id':ids['main.tex'],'source_revision':r.source_digest(main)}]}
        roles={'status':'confirmed','files':[{'file':'main.tex','roles':['manuscript'],'root':'main.tex'},
            {'file':'response/reply.tex','roles':['response'],'root':'response/reply.tex'}]}
        server=self.server(); args={'project':str(self.root),'state':state,'expected_sha256':digest(r.raw),'spec':spec}
        with patch('mcp_server.scan_roles',return_value=roles):
            preview=server.call('prepare_excerpt',args)
            self.assertFalse(preview['applied'])
            result=server.call('prepare_excerpt',{**args,'apply':True})
        self.assertTrue(result['applied'])
        saved=(nested/'reply.tex').read_text(encoding='utf-8')
        self.assertIn('\\TSExcerptRoot{../}',saved)
        self.assertIn('\\TSExcerpt{main.tex}{'+ids['main.tex']+'}',saved)
        self.assertTrue((nested/'texscholar-excerpt.sty').is_file())

    def test_explicit_excerpt_conversion_preserves_source_and_requires_exact_preview(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        state = '.codex-review/state.json'
        def review(): return fixtures.Review(self.root, state, 'missing-git')
        source = review(); text = source.read('main.tex')
        start = text.index('The model'); end = text.index('\n', start) + 1
        updated, source_block = source.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
            'source_revision':source.source_digest(text)})
        source.persist(updated, digest(source.raw))
        reply = self.root / 'reply.tex'
        reply.write_text(reply.read_text(encoding='utf-8').replace('Thank you.\n', 'Thank you.\nThe model is strong and fast.\n'), encoding='utf-8')
        r = review(); updated, _ = r.begin('round-2', ['main.tex','reply.tex']); r.persist(updated, digest(r.raw))
        r = review(); text = r.read('reply.tex'); start = text.index('Thank you.'); end = text.index('\\end{document}', start)
        updated, reply_block = r.prepare_block({'file':'reply.tex', 'kind':'paragraph', 'start':start, 'end':end,
            'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw))
        r = review(); updated, pending = r.propose({'file':'reply.tex','kind':'response','block_id':reply_block['block_id'],
            'before':'Thank you.', 'after':'Thank you for the suggestion.'}); r.persist(updated, digest(r.raw))
        r = review(); reply_text = r.read('reply.tex'); source_text = r.read('main.tex')
        start = reply_text.index('The model'); end = reply_text.index('\n', start) + 1
        spec = {'file':'reply.tex','block_id':reply_block['block_id'],'start':start,'end':end,
                'before':reply_text[start:end], 'source_revision':r.source_digest(reply_text),
                'root_revision':r.source_digest(reply_text), 'mode':'convert',
                'sources':[{'file':'main.tex','block_id':source_block['block_id'], 'source_revision':r.source_digest(source_text)}]}
        args = {'project':str(self.root),'state':state,'expected_sha256':digest(r.raw),'spec':spec}
        server = self.server(); before = {p:(self.root / p).read_bytes() for p in ('main.tex','reply.tex')}
        def rpc(arguments, label):
            env = os.environ.copy()
            env['PYTHONPATH'] = os.pathsep.join([str(Path(__file__).parent), str(Path(__file__).parent.parent/'scripts'/'test-support')])
            command = [sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('mcp_server.py')),'--registrations',str(server.registrations)]
            requests = [{'jsonrpc':'2.0','id':1,'method':'tools/list'}, {'jsonrpc':'2.0','id':2,'method':'tools/call',
                        'params':{'name':'prepare_excerpt','arguments':arguments}}]
            run = subprocess.run(command,cwd=self.root,env=env,input=('\n'.join(json.dumps(item,ensure_ascii=False) for item in requests)+'\n').encode('utf-8'),
                                 stdout=subprocess.PIPE,stderr=subprocess.PIPE)
            (self.root/(label+'.stdout.log')).write_bytes(run.stdout)
            (self.root/(label+'.stderr.log')).write_bytes(run.stderr)
            (self.root/(label+'.json')).write_text(json.dumps({'argv':command,'cwd':str(self.root),'exit':run.returncode,'PYTHONPATH':env['PYTHONPATH']},ensure_ascii=False),encoding='utf-8')
            self.assertEqual(run.returncode,0,run.stderr.decode('utf-8',errors='replace'))
            rows = [json.loads(line) for line in run.stdout.decode('utf-8').splitlines()]
            self.assertIn('prepare_excerpt',[tool['name'] for tool in rows[0]['result']['tools']])
            self.assertFalse(rows[1]['result']['isError'],rows[1]['result'])
            return rows[1]['result']['structuredContent']
        preview = rpc(args,'excerpt-preview')
        self.assertFalse(preview['applied'])
        self.assertEqual(preview['sources'][0]['text'], next(line for line in source_text.splitlines(keepends=True) if line.startswith('The model')))
        objects = {path.name for path in (self.root/'.codex-review'/'objects').iterdir()}
        with self.assertRaisesRegex(Conflict, '明确确认'):
            server.call('prepare_excerpt', {**args,'apply':True})
        self.assertEqual({path.name for path in (self.root/'.codex-review'/'objects').iterdir()}, objects)
        with self.assertRaisesRegex(Conflict, '来源已变化'):
            server.call('prepare_excerpt', {**args,'spec':{**spec,'sources':[{**spec['sources'][0],'source_revision':'0'*64}]}})
        self.assertEqual({p:(self.root / p).read_bytes() for p in before}, before)
        result = rpc({**args,'apply':True,'spec':{**spec,'approved_preview':preview['preview_id']}},'excerpt-apply')
        self.assertTrue(result['applied']); self.assertFalse(result['accepted'])
        self.assertEqual((self.root/'main.tex').read_bytes(), before['main.tex'])
        self.assertIn('\\TSExcerpt{main.tex}{'+source_block['block_id']+'}', reply.read_text(encoding='utf-8'))
        self.assertTrue((self.root/'texscholar-excerpt.sty').is_file())
        packet = server.call('read_context', {'project':str(self.root),'state':state,'files':['reply.tex']})['context']
        self.assertEqual([(link['reply'],link['block_id'],link['status']) for link in packet['excerpt_links']],
                         [('reply.tex',source_block['block_id'],'current')])
        r = review(); item = r.inspect(pending['id'], source=True)
        self.assertTrue(item['source_match'], item.get('conflict')); self.assertEqual(item['edit']['status'], 'pending')
        updated, _ = r.decide([pending['id']], [], {pending['id']:item['version']}); r.persist(updated, digest(r.raw))
        self.assertIn('\\TSExcerpt{main.tex}{'+source_block['block_id']+'}', reply.read_text(encoding='utf-8'))
        self.assertNotIn('auto_backup_projection_error', review().state)
        packet = server.call('read_context', {'project':str(self.root),'state':state,'files':['reply.tex']})['context']
        self.assertEqual(packet['excerpt_links'][0]['status'], 'current')
        r = review(); text = r.read('reply.tex'); block = r.block_row(text, 'reply.tex', reply_block['block_id'])
        full = text[block['start']:block['end']]
        with self.assertRaisesRegex(Conflict, '摘录引用'):
            r.propose({'file':'reply.tex','kind':'response','block_id':reply_block['block_id'],
                       'before':full,'after':full.replace('\\TSExcerpt','\\RemovedExcerpt')})

    def test_context_returns_structured_question_and_reply_dependencies(self):
        result = self.apply('propose', {'file':'main.tex', 'kind':'manuscript',
                                       'before':'The model is strong and fast.', 'after':'The model is reliable.'})
        id_ = result['id']; fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        review = fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        source = review.read('main.tex'); start = source.index('The model'); end = source.index('\n', start) + 1
        question = {'id':'R1-Q2', 'file':'reply.tex', 'quote':'Thank you.'}
        updated, block = review.prepare_block({'file':'main.tex', 'kind':'question', 'start':start, 'end':end,
                                               'source_revision':review.source_digest(source), 'questions':[question]})
        review.state['blocks'][block['block_id']]['response_dependencies'] = [id_]
        review.persist(updated, digest(review.raw))
        packet = self.server().call('read_context', {'project':str(self.root), 'state':'.codex-review/state.json', 'ids':[]})
        row = next(x for x in packet['context']['blocks']['main.tex'] if x['id'] == block['block_id'])
        self.assertEqual(row['questions'], [question])
        self.assertEqual(row['response_dependencies'], [id_])

    def test_read_feedback_excludes_completed_previous_note_on_decided_item(self):
        result = self.apply('propose', {'file':'main.tex', 'kind':'manuscript',
                                       'before':'The model is strong and fast.', 'after':'The model is reliable.'})
        id_ = result['id']; version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0,
                                'end':0, 'quote':'', 'text':'Still unresolved.'})
        self.apply('propose', {'after':'The model remains reliable.', 'discard_annotations':True}, id_)
        review = self.review(); original = review.state['edits'][id_]['previous_feedback']['requests'][0].copy()
        review.state['edits'][id_]['status'] = 'rejected'; review.persist({}, digest(review.raw))
        packet = self.server().call('read_feedback', {'project':str(self.root), 'state':'reply.tex', 'ids':[id_]})
        self.assertEqual(packet['items'], [])

    def test_migration_conflict_rejects_mcp_apply_without_host_or_state_change(self):
        self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'The model is strong and fast.',
                               'after':'The model is reliable.'})
        source = self.root / 'main.tex'
        source.write_text(source.read_text(encoding='utf-8').replace('The model is strong and fast.',
                                                                      'The author changed the sentence.'), encoding='utf-8')
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        packet = server.call('migrate_state', base)['preview']
        self.assertTrue(packet['conflicts'])
        paths = [source, self.root / 'reply.tex']
        before = {path:path.read_bytes() for path in paths}
        objects = {path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}
        with patch('review_host_client.HostSession', side_effect=AssertionError('host must not be contacted')):
            with self.assertRaisesRegex(Conflict, '未解决冲突'):
                server.call('migrate_state', {**base, 'apply':True, 'approved':packet})
        self.assertEqual({path:path.read_bytes() for path in paths}, before)
        self.assertEqual({path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}, objects)
        self.assertFalse((self.root / '.codex-review' / 'state.json').exists())

    def test_ai_confirms_structured_roles_without_source_injection(self):
        from document_roles import without_block
        owner = self.root / 'main.tex'
        owner.write_text(without_block(owner.read_text(encoding='utf-8')), encoding='utf-8')
        server = self.server(); base = {'project':str(self.root)}
        data = server.call('read_file_roles', base)
        self.assertEqual(data['status'], 'unconfirmed')
        spec = {'owner':'main.tex', 'previous_owner':data['owner'], 'previous_files':data['files'],
                'owner_sha256':data['file_sha256']['main.tex'], 'structure':data['structure'],
                'files':[{k: item[k] for k in ('file','roles','root')} for item in data['suggested']], 'revision':data['revision']}
        before = owner.read_bytes()
        from review_host_test_support import FakeHostSession
        host=FakeHostSession(self.root)
        host.editor_command=lambda operation:save_roles(self.root,operation['spec'],server.registrations.parent)
        with patch('review_host_client.HostSession',return_value=host):
            saved = server.call('write_file_roles', {**base, 'spec':spec})
        self.assertEqual(saved['revision'], 1)
        self.assertEqual(owner.read_bytes(), before)
        self.assertEqual(server.call('read_file_roles', base)['authority'], 'paper')
        with self.assertRaises(ValueError):
            server.call('write_file_roles', {**base, 'spec':spec})
        self.assertEqual(owner.read_bytes(), before)

    def test_response_and_intent_guidance_reaches_both_mcp_entries(self):
        server = self.server()
        instructions = server.call('get_instructions', {'modules':['response']})
        context = server.call('read_context', {'project':str(self.root), 'state':'reply.tex', 'modules':['response']})
        for packet in (instructions, context):
            text = packet['protocol']
            self.assertIn('回复候选在作者接收前不视为正式回复', text)
            self.assertIn('只有实际完成的修改才能表述为已完成', text)
            self.assertIn('页码行号须基于实际编译结果', text)
            self.assertIn('intent.goal 写该段或该回复要回答的问题', text)
            self.assertIn('不复制已被后续决定取代的措辞或历轮操作经过', text)

    def test_writing_skill_guidance_is_available_without_modules_or_local_skill_dependency(self):
        server = self.server()
        initialized = server.message({'jsonrpc':'2.0','id':1,'method':'initialize','params':{}})['result']
        result = server.call('read_context', {'project':str(self.root), 'state':'reply.tex'})
        guidance = result['writing_guidance']
        self.assertIn(guidance, initialized['instructions'])
        for requirement in ('sci-paper-writing', 'when available', 'draft, check against the applicable skill, correct, then submit',
                            'including the nonpreferred options', 'actual author comments', 'confirmed manuscript conventions',
                            'adjacent paragraphs', 'unsupported scientific claims', 'one review pass'):
            self.assertIn(requirement, guidance)
        self.assertNotIn('protocol', result)
        tools = server.message({'jsonrpc':'2.0','id':2,'method':'tools/list'})['result']['tools']
        descriptions = {tool['name']:tool['description'] for tool in tools}
        for name in ('propose_options', 'rework_options', 'submit_options'):
            self.assertIn('read_context.writing_guidance', descriptions[name])
        self.assertIn('one pass across all changed locations and their options', descriptions['submit_options'])
        core = server.call('get_instructions', {})
        self.assertIn('sci-paper-writing', core['protocol'])
        self.assertIn('read_context.writing_guidance', core['protocol'])
        self.assertIn('讨论、规则诊断', core['protocol'])
        self.assertEqual(server.call('get_instructions', {'known_rules':core['rules_receipt']})['protocol'], '')

    def test_paper_roles_share_identity_without_overwriting_background(self):
        from paper_background import read, write, read_roles, write_roles
        storage = self.server().registrations.parent
        entry = {'kind':'constraints', 'text':'只用于本论文', 'evidence':'author', 'source':'作者'}
        write(storage, self.root, 'reply.tex', 0, [entry])
        record = {'owner':'main.tex', 'files':[{'file':'main.tex','roles':['manuscript'],'root':None}], 'structure':[]}
        saved = write_roles(storage, self.root, 'reply.tex', 0, record)
        self.assertEqual(saved, {'revision':1, 'record':record})
        self.assertEqual(read(storage, self.root, 'reply.tex')['entries'], [entry])
        write(storage, self.root, 'reply.tex', 1, [{**entry,'text':'更新的约定'}])
        self.assertEqual(read_roles(storage, self.root), saved)
        self.assertEqual(read_roles(storage.parent / 'other-profile', self.root), {'revision':0, 'record':None})
        different = self.root / 'other' / self.root.name
        different.mkdir(parents=True)
        self.assertEqual(read_roles(storage, different), {'revision':0, 'record':None})
        with self.assertRaisesRegex(ValueError, '角色已变化'):
            write_roles(storage, self.root, 'reply.tex', 0, record)
        with self.assertRaisesRegex(ValueError, '保留原拥有文件'):
            write_roles(storage, self.root, 'reply.tex', 1, {**record, 'owner':'reply.tex'})
        self.assertEqual(read_roles(storage, self.root), saved)
        with self.assertRaisesRegex(ValueError, '未明确关联'):
            read(storage, self.root, '.codex-review/state.json')
        with self.assertRaisesRegex(ValueError, '未明确关联'):
            write_roles(storage, self.root, '.codex-review/state.json', 1, record)

    def test_personal_prompts_are_shared_across_papers_and_revision_protected(self):
        server = self.server()
        base = {'project':str(self.root), 'state':'reply.tex'}
        empty = server.call('read_personal_prompts', {})
        self.assertEqual(empty['entries'], [])
        first = {'category':'response','text':'先给可用文本','enabled':True}
        saved = server.call('write_personal_prompts', {'profile_id':None,'revision':0,'entries':[first]})
        second = {'category':'writing','text':'解释简明','enabled':True}
        with self.assertRaisesRegex(ValueError, '个人提示词已变化'):
            server.call('write_personal_prompts', {**base,'profile_id':None,'revision':0,'entries':[second]})
        current = server.call('write_personal_prompts', {**base,'profile_id':saved['profile_id'],'revision':1,'entries':[first,second]})
        self.assertEqual(current['revision'], 2)
        packet = server.call('read_context', {**base,'ids':[]})
        self.assertNotIn('personal_prompts', packet)
        self.assertEqual(server.call('read_personal_prompts', base)['entries'], [first,second])
        other = Path(tempfile.mkdtemp(prefix='other-profile-',dir=fixtures.ROOT)) / 'registrations'
        other.mkdir()
        (other/'workspace.json').write_text(json.dumps({'roots':[str(self.root)]}),encoding='utf-8')
        self.assertEqual(Server(other).call('read_personal_prompts',base)['entries'], [])
        missing = {'project':str(self.root/'already-removed-project'), 'state':'removed.tex'}
        self.assertEqual(server.call('read_personal_prompts', missing), current)
        other_project = self.root/'not-registered'
        other_project.mkdir()
        self.assertEqual(server.call('read_personal_prompts', {'project':str(other_project)}), current)
        with self.assertRaisesRegex(Conflict, 'not registered'):
            server.call('read_paper_background', {'project':str(other_project), 'state':'paper.tex'})
        with self.assertRaisesRegex(ValueError, '个人提示词已变化'):
            server.call('write_personal_prompts', {**missing,'profile_id':'wrong-profile','revision':2,'entries':[]})
        updated = server.call('write_personal_prompts', {**missing,'profile_id':current['profile_id'],
                                                         'revision':2,'entries':[second,first]})
        self.assertEqual(server.call('read_personal_prompts', {})['entries'], [second,first])
        self.assertEqual(updated['revision'], 3)
        cli = [sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('paper_background.py')),
               '--registrations',str(server.registrations),'--project',missing['project']]
        result = subprocess.run([*cli,'read-personal'],capture_output=True,check=True)
        self.assertEqual(json.loads(result.stdout)['entries'], [second,first])
        payload = {'profile_id':updated['profile_id'],'revision':3,'entries':[first]}
        subprocess.run([*cli,'write-personal'],input=json.dumps(payload).encode(),capture_output=True,check=True)
        self.assertEqual(server.call('read_personal_prompts', base)['entries'], [first])

    def test_paper_background_is_scoped_and_rejects_old_revision(self):
        server = self.server()
        base = {'project':str(self.root), 'state':'reply.tex'}
        empty = server.call('read_paper_background', base)
        self.assertEqual(empty['revision'], 0)
        entry = {'kind':'method','text':'本论文术语甲','evidence':'author','source':'作者说明','scope':'main.tex 第 2 节'}
        saved = server.call('write_paper_background', {**base,'revision':0,'entries':[entry]})
        self.assertEqual(saved['revision'], 1)
        with self.assertRaisesRegex(ValueError, '背景已变化'):
            server.call('write_paper_background', {**base,'revision':0,'entries':[]})
        self.assertNotIn('paper_background', server.call('read_context', {**base,'ids':[]}))
        with self.assertRaisesRegex(ValueError, 'source'):
            server.call('write_paper_background', {**base,'revision':1,'entries':[{**entry,'evidence':'source','source':''}]})
        self.assertEqual(server.call('read_paper_background', base)['entries'], [entry])
        with self.assertRaises(ValueError):
            server.call('read_paper_background', {**base,'state':'../outside.tex'})

    def test_paper_background_filtered_reads_keep_history_and_allow_new_requirements(self):
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        from paper_background import candidate_entry_digest
        old = {'kind':'constraints','text':'旧注释原文','evidence':'source','source':'legacy:1','scope':'main.tex'}
        history = {**old,'kind':'other','scope':'历史迁移原注释，非当前作者要求；原范围：'+old['scope']}
        proof = {'kind':'other','text':'待审方案意图','evidence':'source','source':'candidate:1'}
        server.call('write_paper_background', {**base,'revision':0,'entries':[old,proof]})
        before = server.call('read_paper_background',base)
        server.call('write_paper_background', {**base,'revision':before['revision'],'entries':[history,proof]})
        self.assertEqual(candidate_entry_digest(proof), candidate_entry_digest(server.call('read_paper_background',base)['entries'][1]))
        current = server.call('read_paper_background', {**base,'kinds':['constraints']})
        self.assertEqual(current['entries'], []); self.assertTrue(current['partial'])
        self.assertIsNone(current['revision'])
        with self.assertRaises(ValueError):
            server.call('write_paper_background',{**base,'revision':current['revision'],'entries':[]})
        self.assertIn('无筛选读取', current['write_notice'])
        self.assertEqual(server.call('read_paper_background',{**base,'sources':['legacy:1']})['entries'], [history])
        full = server.call('read_paper_background',base)
        requirement = {'kind':'constraints','text':'作者明确的新要求','evidence':'author','source':'作者'}
        server.call('write_paper_background',{**base,'revision':full['revision'],'entries':[*full['entries'],requirement]})
        self.assertEqual(server.call('read_paper_background',{**base,'kinds':['constraints']})['entries'], [requirement])
        self.assertEqual(server.call('read_paper_background',base)['entries'], [history,proof,requirement])

    def test_paper_background_distinguishes_same_named_registered_roots(self):
        server = self.server()
        roots = [self.root / 'a' / 'paper', self.root / 'b' / 'paper']
        for root in roots:
            root.mkdir(parents=True)
            (root / 'reply.tex').write_bytes((self.root / 'reply.tex').read_bytes())
        (server.registrations / 'two-papers.json').write_text(json.dumps({'roots':[str(root) for root in roots]}), encoding='utf-8')
        entries = [{'kind':'method','text':term,'evidence':'unconfirmed','source':''} for term in ('术语甲','术语乙')]
        for root, entry in zip(roots, entries):
            server.call('write_paper_background', {'project':str(root),'state':'reply.tex','revision':0,'entries':[entry]})
        for root, entry in zip(roots, entries):
            again=Server(server.registrations).call('read_paper_background', {'project':str(root),'state':'reply.tex'})
            self.assertEqual(again['entries'], [entry])

    def test_link_after_roles_keeps_local_roles_and_existing_background(self):
        from paper_background import link, read, write, read_roles, write_roles
        server = self.server(); storage = server.registrations.parent
        old = self.root / 'old'; old.mkdir()
        current = self.root / 'current'; current.mkdir()
        other = self.root / 'other'; other.mkdir()
        entry = {'kind':'background','text':'已有论文背景','evidence':'author','source':''}
        source = write(storage, old, 'reply.tex', 0, [entry])
        record = {'owner':'main.tex','files':[{'file':'main.tex','roles':['manuscript'],'root':None}],'structure':[]}
        confirmed = write_roles(storage, current, 'reply.tex', 0, record)
        linked = link(storage, current, 'reply.tex', {'project':source['project'],'state':source['state']}, source['revision'])
        self.assertEqual(linked['entries'], [entry]); self.assertEqual(read_roles(storage, current), confirmed)
        self.assertIsNone(read_roles(storage, old)['record'])
        self.assertEqual(link(storage, current, 'reply.tex', {'project':source['project'],'state':source['state']}, source['revision'])['entries'], [entry])
        write_roles(storage, current, 'reply.tex', 1, {**record, 'structure':[{'file':'new'}]})
        self.assertIsNone(read_roles(storage, old)['record'])
        write(storage, other, 'reply.tex', 0, [entry])
        with self.assertRaisesRegex(ValueError, '已有背景'):
            link(storage, other, 'reply.tex', {'project':source['project'],'state':source['state']}, source['revision'])
        conflict = self.root / 'conflict'; conflict.mkdir()
        write_roles(storage, old, 'reply.tex', 0, record)
        write_roles(storage, conflict, 'reply.tex', 0, {**record, 'owner':'other.tex'})
        with self.assertRaisesRegex(ValueError, '文件角色不同'):
            link(storage, conflict, 'reply.tex', {'project':source['project'],'state':source['state']}, source['revision'])
        self.assertEqual(read(storage, conflict, 'reply.tex')['entries'], [])
        self.assertEqual(read(storage, old, 'reply.tex')['entries'], [entry])

    def test_mcp_reads_explicitly_linked_background_after_role_confirmation(self):
        from paper_background import link, write, write_roles
        from review_host_test_support import FakeHostSession
        from unittest.mock import patch
        server = self.server(); storage = server.registrations.parent
        old = self.root / 'old-position'; old.mkdir()
        entry = {'kind':'background','text':'保留原论文背景','evidence':'author','source':''}
        source = write(storage, old, 'reply.tex', 0, [entry])
        record = {'owner':'main.tex','files':[{'file':'main.tex','roles':['manuscript'],'root':None}],'structure':[]}
        write_roles(storage, self.root, 'reply.tex', 0, record)
        link(storage, self.root, 'reply.tex', {'project':source['project'],'state':source['state']}, source['revision'])
        with patch('review_host_client.HostSession', lambda root, **kwargs: FakeHostSession(root, storage=storage)):
            result = server.call('read_paper_background', {'project':str(self.root),'state':'reply.tex'})
        self.assertEqual(result['entries'], [entry])

    def test_explicit_background_link_shares_one_revision_without_overwriting_target(self):
        from paper_background import link, read, write
        server=self.server(); storage=server.registrations.parent
        other=self.root/'moved'; other.mkdir()
        entry={'kind':'constraints','text':'本稿术语','evidence':'author','source':'作者'}
        saved=write(storage,self.root,'reply.tex',0,[entry])
        linked=link(storage,other,'reply.tex',{'project':saved['project'],'state':saved['state']},saved['revision'])
        self.assertEqual(linked['entries'],[entry])
        updated=write(storage,other,'reply.tex',1,[{**entry,'text':'新术语'}])
        self.assertEqual(read(storage,self.root,'reply.tex')['revision'],updated['revision'])
        with self.assertRaisesRegex(ValueError,'已有背景'):
            link(storage,other,'reply.tex',{'project':saved['project'],'state':saved['state']},1)

    def test_sidecar_sync_preview_apply_and_unchanged_receipt(self):
        from source_review import Review
        state = '.codex-review/state.json'
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root, state, 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable and fast.'}); r.persist(updated, digest(r.raw))
        current = self.server().call('read_context', {'project': str(self.root), 'state': state, 'ids': [item['id']]})['context']
        span = current['items'][item['id']]['source_range']
        self.assertEqual(review().read('main.tex')[span['start']:span['end']], 'The model is strong and fast.')
        self.assertEqual(span['source_revision'], current['source_revisions']['main.tex'])
        source = self.root / 'main.tex'; source.write_bytes(source.read_bytes().replace(b'The model', b'A model'))
        r = review(); version = r.state['edits'][item['id']]['versions'][-1]
        args = {'project': str(self.root), 'state': state, 'id': item['id'], 'version': version,
                'source_revision': r.source_digest(r.read('main.tex')), 'expected_sha256': digest(r.raw)}
        server = self.server(); before = r.raw
        preview = server.call('sync_block', {**args, 'apply': False})
        self.assertTrue(preview['changed']); self.assertEqual(review().raw, before)
        applied = server.call('sync_block', args)
        self.assertEqual(applied['options'][0]['after'], 'A model is reliable and fast.')
        r = review(); before = r.raw
        unchanged = server.call('sync_block', {**args, 'version': applied['version'], 'expected_sha256': digest(before)})
        self.assertFalse(unchanged['changed']); self.assertEqual(review().raw, before)
        self.assertEqual(unchanged['sha256'], digest(before))

    def test_new_project_context_and_begin_use_external_state(self):
        root = Path(tempfile.mkdtemp(prefix='mcp-sidecar-', dir=fixtures.ROOT))
        source = root / 'draft.tex'
        source.write_text('\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n', encoding='utf-8')
        registrations = root / 'registrations'
        registrations.mkdir()
        (registrations / 'workspace.json').write_text(json.dumps({'roots': [str(root)]}), encoding='utf-8')
        server = Server(registrations)
        before = source.read_bytes()
        (root / '.codex-review').mkdir()
        (root / '.codex-review' / 'automatic-backup.json').write_text(json.dumps({
            'saved_status': {'status': 'done', 'commit': 'saved-commit', 'message': '已备份'},
            'saved_done': {'commit': 'saved-commit', 'files': {}}}), encoding='utf-8')
        context = server.call('read_context', {'project': str(root), 'files': ['draft.tex']})
        self.assertFalse(context['initialized'])
        self.assertEqual(context['context']['auto_backup']['commit'], 'saved-commit')
        args = {'project': str(root), 'state': context['state'], 'expected_sha256': context['sha256'],
                'round': 'first', 'files': ['draft.tex']}
        self.assertFalse(server.call('begin_review', {**args, 'apply': False})['applied'])
        self.assertFalse((root / '.codex-review' / 'state.json').exists())
        result = server.call('begin_review', args)
        self.assertTrue(result['applied'])
        self.assertEqual(source.read_bytes(), before)
        current = server.call('read_context', {'project': str(root), 'files': ['draft.tex']})
        self.assertEqual(current['owner'], '.codex-review/state.json')
        self.assertEqual(current['context']['sha256'], result['sha256'])
        text = source.read_bytes().decode('utf-8')
        start = text.index('Text.')
        spec = {'file': 'draft.tex', 'kind': 'paragraph', 'start': start, 'end': text.index('\n', start) + 1,
                'source_revision': current['context']['source_revisions']['draft.tex']}
        request = {'project': str(root), 'state': current['owner'], 'expected_sha256': result['sha256'], 'spec': spec}
        state_before = (root / current['owner']).read_bytes()
        preview = server.call('prepare_block', {**request, 'apply': False})
        self.assertEqual(source.read_bytes(), before)
        self.assertEqual((root / current['owner']).read_bytes(), state_before)
        self.assertEqual(preview['marked'], '')
        self.assertTrue(preview['block_id'])
        self.assertEqual(source.read_bytes(), before)
        with self.assertRaisesRegex(Conflict, 'block ID from the preview'):
            server.call('prepare_block', request)
        with self.assertRaises(ToolConflict):
            server.call('prepare_block', {**request, 'expected_sha256':'0' * 64, 'spec':{**spec, 'block_id':preview['block_id']}})
        state_path = root / current['owner']
        state_path.write_bytes(state_before + b' ')
        with self.assertRaises(ToolConflict):
            server.call('prepare_block', {**request, 'spec':{**spec, 'block_id':preview['block_id']}})
        state_path.write_bytes(state_before)
        source.write_bytes(before.replace(b'Text.', b'Changed.'))
        with self.assertRaisesRegex(Conflict, '正文已变化'):
            server.call('prepare_block', {**request, 'spec':{**spec, 'block_id':preview['block_id']}})
        source.write_bytes(before)
        with self.assertRaisesRegex(Conflict, '正文已变化'):
            server.call('prepare_block', {**request, 'apply':False, 'spec':{**spec, 'source_revision':'0' * 64}})
        with self.assertRaises(Conflict):
            server.call('prepare_block', {**request, 'apply':False, 'spec':{**spec, 'start':start+1}})
        self.assertEqual(source.read_bytes(), before)
        self.assertEqual((root / current['owner']).read_bytes(), state_before)
        applied = server.call('prepare_block', {**request, 'spec': {**spec, 'block_id': preview['block_id']}})
        self.assertTrue(applied['applied'])
        state = json.loads((root / current['owner']).read_bytes())
        self.assertTrue(state['blocks'][preview['block_id']]['external'])
        self.assertNotIn('TS-BLOCK-',source.read_text(encoding='utf-8'))
        persisted = json.loads((root / current['owner']).read_bytes())
        self.assertIn(preview['block_id'], persisted['blocks'])

    def test_ai_context_uses_saved_backup_status_and_preserves_legacy_snapshot(self):
        state = self.review().state
        journal = self.root / '.codex-review' / 'automatic-backup.json'
        journal.write_text(json.dumps({'session': state['session'], 'status': {'status': 'failed', 'message': 'old failure'},
            'done': 'legacy-snapshot', 'saved_status': {'status': 'done', 'commit': 'new-commit', 'message': '已备份'},
            'saved_done': {'commit': 'new-commit', 'files': {}}}), encoding='utf-8')
        context = self.server().call('read_context', {'project': str(self.root), 'state': 'reply.tex'})['context']
        self.assertEqual(context['auto_backup']['status'], 'done')
        self.assertEqual(context['auto_backup']['commit'], 'new-commit')
        self.assertEqual(context['auto_backup_done'], 'legacy-snapshot')
        self.assertEqual(context['saved_backup_done']['commit'], 'new-commit')
        self.assertEqual(json.loads(journal.read_text(encoding='utf-8'))['status']['message'], 'old failure')

    def test_exact_relocation_and_safe_rejection_keep_versions_and_delayed_notes(self):
        id_ = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'The model is strong and fast.', 'after':'The model is reliable.'})['id']
        r = self.review()
        version = r.state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'Keep until later.'})
        old = self.review().state['edits'][id_]
        source = self.review().read('main.tex')
        (self.root/'main.tex').write_text(source + source,encoding='utf-8',newline='')
        r = self.review()
        server = self.server()
        base = {'project':str(self.root),'state':'reply.tex','id':id_,'version':version}
        point = source.index('The model')
        result = server.call('relocate_options', {**base,'expected_sha256':digest(r.raw),'spec':{
            'before':'The model is strong and fast.', 'left':source[:point], 'right':(source+source)[point+len('The model is strong and fast.'):]}})
        self.assertEqual(result['version'],version)
        self.assertEqual(self.review().state['edits'][id_]['requests'],old['requests'])
        (self.root/'main.tex').write_text('Author replaced source.',encoding='utf-8')
        raw=(self.root/'main.tex').read_bytes()
        result=server.call('reject_options',{**base,'expected_sha256':digest(self.review().raw)})
        self.assertEqual(self.review().state['edits'][id_]['status'],'rejected')
        self.assertEqual((self.root/'main.tex').read_bytes(),raw)

    def test_managed_client_ownership_is_platform_aware_and_excludes_other_mcp_services(self):
        from mcp_clients import classify
        windows = [
            {'pid': 1, 'parent': 0, 'executable': 'C:/WindowsApps/OpenAI.Codex_build/app/codex.exe', 'command': 'codex app-server'},
            {'pid': 2, 'parent': 1, 'command': 'python -X utf8 C:/Store/texscholar-mcp.py'},
            {'pid': 3, 'parent': 4, 'command': 'python -X utf8 C:/Store/texscholar-mcp.py'},
            {'pid': 4, 'parent': 0, 'executable': 'C:/Users/u/.vscode/extensions/openai.chatgpt-build/bin/codex.exe', 'command': 'codex app-server'},
            {'pid': 5, 'parent': 1, 'command': 'python C:/Other/texscholar-mcp.py'}]
        self.assertEqual(classify(windows, 'c:/store', True)['clients'],
                         [{'pid': 2, 'parent_pid': 1, 'client': 'desktop'}, {'pid': 3, 'parent_pid': 4, 'client': 'vscode'}])
        mac = [{'pid': 6, 'parent': 7, 'command': 'python /Users/u/store/texscholar-mcp.py'},
               {'pid': 7, 'parent': 0, 'command': '/Applications/ChatGPT.app/Contents/MacOS/ChatGPT'},
               {'pid': 8, 'parent': 7, 'command': 'python /users/u/store/texscholar-mcp.py'}]
        self.assertEqual(classify(mac, '/Users/u/store', False)['clients'], [{'pid': 6, 'parent_pid': 7, 'client': 'desktop'}])

    def test_explicit_reference_lookup_preserves_exact_source_and_reports_ambiguity(self):
        tex = ('% \\label{ignored}\r\n\\begin{verbatim}\r\n\\label{ignored}\r\n\\end{verbatim}\r\n'
               '\\newcommand{\\methodname}[1]["a]{Model {#1}}\r\n'
               '\\NewDocumentCommand{\\pair}{m O{Y}}{#1 and #2}\r\n'
               '\\def\\score#1{f({#1})}\r\n'
               '\\begin{equation}\r\nx=1.5 \\label{eq:test}\r\n\\end{equation}\r\n'
               '\\renewcommand{\\methodname}{Updated}\r\n')
        bib = ('% @article{ignored,title={Comment}}\n'
               '@article{ref1, title={Nested {MRI} and 100% precision}, url={https://example.org/a%20b}, year={2026}}\n'
               '@book(ref2, title="A (parenthesized) title", year={2025})\n')
        (self.root / 'definitions.sty').write_bytes(tex.encode('utf-8'))
        (self.root / 'refs.bib').write_bytes(bib.encode('utf-8'))
        requests = [{'kind': 'label', 'key': 'eq:test', 'files': ['definitions.sty']},
            {'kind': 'macro', 'key': r'\methodname', 'files': ['definitions.sty']},
            {'kind': 'macro', 'key': r'\pair', 'files': ['definitions.sty']},
            {'kind': 'macro', 'key': r'\score', 'files': ['definitions.sty']},
            {'kind': 'citation', 'key': 'ref1', 'files': ['refs.bib']},
            {'kind': 'citation', 'key': 'ref2', 'files': ['refs.bib']},
            {'kind': 'label', 'key': 'ignored', 'files': ['definitions.sty']},
            {'kind': 'citation', 'key': 'ignored', 'files': ['refs.bib']}]
        server = self.server()
        raw = self.review().raw
        result = server.call('read_context', {'project': str(self.root), 'ids': [], 'references': requests})
        rows = result['references']
        self.assertEqual([r['status'] for r in rows], ['found', 'ambiguous', 'found', 'found', 'found', 'found', 'missing', 'missing'])
        for row in rows:
            for match in row['matches']:
                text = tex if match['file'].endswith('.sty') else bib
                self.assertEqual(match['text'], text[match['start']:match['end']])
        self.assertIn('Model {#1}', rows[1]['matches'][0]['text'])
        self.assertIn(r'{m O{Y}}{#1 and #2}', rows[2]['matches'][0]['text'])
        self.assertIn('a%20b', rows[4]['matches'][0]['text'])
        self.assertIn('(parenthesized)', rows[5]['matches'][0]['text'])
        self.assertEqual(self.review().raw, raw)
        for spec in [{'kind': 'citation', 'key': 'x', 'files': ['../escape.bib']},
                     {'kind': 'macro', 'key': 'not-a-command', 'files': ['definitions.sty']},
                     {'kind': 'label', 'key': 'x', 'files': ['refs.bib']},
                     {'kind': 'citation', 'key': 'x', 'files': ['.codex-review/object.bib']}]:
            with self.assertRaises(ValueError):
                server.call('read_context', {'project': str(self.root), 'ids': [], 'references': [spec]})
        from reference_context import read_references
        read_bytes = Path.read_bytes
        changed = False
        def concurrent(path):
            nonlocal changed
            data = read_bytes(path)
            if path == self.root / 'refs.bib' and not changed:
                changed = True
                path.write_bytes(data + b'\n% external change')
            return data
        with patch.object(Path, 'read_bytes', concurrent), self.assertRaisesRegex(ValueError, 'changed during reading'):
            read_references(self.root, [requests[4]])

    def test_feedback_receipts_reuse_only_unchanged_attachment_fields(self):
        options = [{'label': k, 'after': 'Candidate ' + k + '.', 'reason': k} for k in 'ABC']
        id_ = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id': id_, 'version': version, 'side': 'candidate', 'option': 'A',
            'start': 0, 'end': 9, 'quote': 'Candidate', 'text': '作者当前要求'})
        attachment = self.review().feedback_context()
        selected = self.review().feedback_context([id_])
        self.assertEqual(selected['session'], self.review().state['session'])
        self.assertEqual(selected['current_versions'], {id_: version})
        self.assertEqual(selected['items'], attachment['items'])
        with self.assertRaises(ValueError): self.review().feedback_context([id_, id_])
        with self.assertRaises(ValueError): self.review().feedback_context(['missing'])
        receipts = attachment['known_feedback']
        self.assertEqual(len(receipts), 1)
        server = self.server()
        args = {'project': str(self.root), 'state': 'reply.tex', 'ids': [id_], 'known_feedback': receipts}
        before = self.review().raw
        response = server.call('read_context', args)
        self.assertNotIn('feedback_skill_protocol', response)
        self.assertIn('只有作者明确确认具体方案后', server.call('get_instructions', {'modules':['feedback']})['protocol'])
        data = response['context']
        self.assertTrue(data['items'][id_]['feedback_reused'])
        self.assertTrue(data['items'][id_]['source_match'])
        for field in ('original', 'options', 'requests'):
            self.assertNotIn(field, data['items'][id_])
        self.assertTrue(data['sources']['main.tex'])
        self.assertEqual(self.review().raw, before)
        self.apply('feedback', {'id': id_, 'version': version, 'side': 'original', 'start': 0, 'end': 0, 'quote': '', 'text': '新增要求'})
        changed = server.call('read_context', args)['context']['items'][id_]
        self.assertNotIn('feedback_reused', changed)
        self.assertEqual(len(changed['requests']), 2)
        self.assertEqual(changed['options'], options)
        current = self.review().feedback_context()['known_feedback']
        main = self.root / 'main.tex'
        main.write_bytes(main.read_bytes().replace(b'The model is strong and fast.', b'Manually changed sentence.'))
        changed = server.call('read_context', {**args, 'known_feedback': current})['context']['items'][id_]
        self.assertFalse(changed['source_match'], 'reusing an attachment cannot hide real source changes')
        with self.assertRaises(ValueError): server.call('read_context', {**args, 'known_feedback': ['bad']})

    def test_rework_defaults_to_disposable_notes_only_after_success(self):
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        options = [{'label': k, 'after': 'Candidate ' + k + '.', 'reason': k} for k in 'ABC']
        id_ = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id': id_, 'version': version, 'side': 'original', 'start': 0, 'end': 0, 'quote': '', 'text': '重写即可'})
        before, source = self.review().raw, (self.root / 'main.tex').read_bytes()
        args = {**base, 'id': id_, 'version': version, 'expected_sha256': digest(before), 'spec': {'options': options}}
        with self.assertRaisesRegex(ValueError, 'No content change'): server.call('rework_options', args)
        self.assertEqual(self.review().raw, before)
        args['spec']['options'] = [{**o, 'after': o['after'].replace('.', ' revised.')} for o in options]
        saved = server.call('rework_options', args)
        edit = self.review().state['edits'][id_]
        self.assertEqual(edit.get('requests', []), [])
        self.assertEqual(edit['previous_feedback']['requests'][0]['text'], '重写即可')
        context = server.call('read_context', {**base, 'ids': [id_]})['context']['items'][id_]
        self.assertNotIn('previous_feedback', context, 'read-only comparison does not become recurring AI work or duplicate context')
        self.assertEqual(self.review().inspect(id_)['original'], 'The model is strong and fast.')
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        self.apply('feedback', {'id': id_, 'version': saved['version'], 'side': 'original', 'start': 0, 'end': 0, 'quote': '', 'text': '显式保留'})
        saved = server.call('rework_options', {**args, 'version': saved['version'], 'expected_sha256': digest(self.review().raw),
            'spec': {'options': options, 'discard_annotations': False}})
        self.assertEqual(self.review().state['edits'][id_]['requests'][0]['text'], '显式保留')
        self.apply('decide', [id_], [], {id_: saved['version']}, 'A')
        accepted = (self.root / 'main.tex').read_bytes()
        with self.assertRaisesRegex(ValueError, 'Only unresolved'):
            server.call('rework_options', {**args, 'version': saved['version'], 'expected_sha256': digest(self.review().raw)})
        self.assertEqual((self.root / 'main.tex').read_bytes(), accepted)

    def test_lf_rework_rejects_range_splitting_crlf(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        path=self.root/'main.tex'; path.write_bytes(path.read_bytes().replace(b'\r\n',b'\n'))
        def review(): return fixtures.Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review(); changed,result=getattr(r,method)(*args); r.persist(changed,digest(r.raw)); return result
        r=review(); text=r.read('main.tex'); start=text.index('The model is strong and fast.'); end=text.index('\n',start)+1
        block=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        options=[{'label':k,'after':k+' first.\nsecond.','reason':k} for k in 'ABC']
        id_=apply('propose_options',{'file':'main.tex','kind':'manuscript','block_id':block,'before':'The model is strong and fast.','options':options})['id']
        version=review().state['edits'][id_]['versions'][-1]
        note=apply('feedback',{'id':id_,'version':version,'side':'original','start':0,'end':0,'quote':'','text':'Fictional request'})['request']
        revised=[{**o,'after':o['after'].replace('\n','\r\n')+' Revised.'} for o in options]
        candidate=revised[0]['after']; split=candidate.index('\r')+1
        mapping={'request':note['id'],'request_version':version,'request_text':note['text'],'option':'A','start':split,'end':split+1,'quote':'\n','explanation':'Fictional explanation','status':'attempted'}
        r=review(); before=r.raw
        with self.assertRaisesRegex(ValueError,'splits a line ending'):
            self.server().call('rework_options',{'project':str(self.root),'state':'.codex-review/state.json','id':id_,'version':version,'expected_sha256':digest(before),'spec':{'options':revised,'fulfillment':[mapping]}})
        self.assertEqual(review().raw,before)

    def test_crlf_rework_maps_multiline_fulfillment_through_mcp(self):
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3, option_migration_complete=True))
        path = self.root / 'main.tex'
        path.write_bytes(path.read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n'))
        def review(): return fixtures.Review(self.root, '.codex-review/state.json', 'missing-git')
        def apply(method, *args):
            r = review(); updated, result = getattr(r, method)(*args); r.persist(updated, digest(r.raw)); return result
        r = review(); text = r.read('main.tex'); start = text.index('The model is strong and fast.'); end = text.index('\n', start) + 1
        block = apply('prepare_block', {'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end, 'source_revision':r.source_digest(text)})['block_id']
        options = [{'label':k, 'after':'中文😀 ' + k + '\nsecond line.', 'reason':k} for k in 'ABC']
        id_ = apply('propose_options', {'file':'main.tex', 'kind':'manuscript', 'block_id':block, 'before':'The model is strong and fast.', 'options':options})['id']
        version = review().state['edits'][id_]['versions'][-1]
        note = apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'补充说明'})['request']
        revised = [{**o, 'after':o['after'] + '\nfinal.'} for o in options]
        mappings = []
        for o in revised:
            a = o['after'].index(o['label']); b = o['after'].index('line') + 4
            mappings.append({'request':note['id'], 'request_version':version, 'request_text':note['text'], 'option':o['label'], 'start':a, 'end':b, 'quote':o['after'][a:b], 'explanation':'已说明', 'status':'attempted'})
        server = self.server(); base = {'project':str(self.root), 'state':'.codex-review/state.json'}
        args = {**base, 'id':id_, 'version':version, 'expected_sha256':digest(review().raw), 'spec':{'options':revised, 'fulfillment':mappings}}
        with self.assertRaises(ValueError):
            server.call('rework_options', {**args, 'spec':{**args['spec'], 'fulfillment':[{**mappings[0], 'start':0}]}})
        saved = server.call('rework_options', args)
        result = review().inspect(id_)
        context = server.call('read_context', {**base, 'ids':[id_]})['context']['items'][id_]
        for mapping, original in zip(result['fulfillment'], mappings):
            option = next(o['after'] for o in result['options'] if o['label'] == mapping['option'])
            self.assertEqual(option[mapping['start']:mapping['end']], original['quote'].replace('\n', '\r\n'))
            self.assertEqual(mapping['quote'], option[mapping['start']:mapping['end']])
        self.assertEqual(context['fulfillment'], result['fulfillment'])
        self.assertEqual(result['edit']['requests'][0]['id'], note['id'])
        self.assertEqual(review().state['edits'][id_]['versions'][-1], saved['version'])

    def test_rework_fulfillment_validates_request_and_exact_option_range(self):
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        options = [{'label':k, 'after':'Candidate ' + k + '.', 'reason':k} for k in 'ABC']
        id_ = self.apply('propose_options', {'file':'main.tex', 'kind':'manuscript', 'before':'The model is strong and fast.', 'options':options})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'请补限定'})
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'另一条要求'})
        self.apply('feedback', {'id':id_, 'version':version, 'side':'candidate', 'option':'A', 'start':0, 'end':9, 'quote':'Candidate', 'text':'候选要求'})
        request = self.review().state['edits'][id_]['requests'][0]
        revised = [{**o, 'after':o['after'] + ' Limited.'} for o in options]
        mapping = {'request':request['id'], 'request_version':version, 'request_text':request['text'], 'option':'A',
                   'start':13, 'end':20, 'quote':'Limited', 'explanation':'加入限定。', 'status':'partial'}
        before = self.review().raw
        args = {**base, 'id':id_, 'version':version, 'expected_sha256':digest(before), 'spec':{'options':revised, 'discard_annotations':False}}
        for invalid in ({**mapping, 'request':'missing'}, {**mapping, 'request_version':'wrong'}, {**mapping, 'start':0}):
            with self.assertRaises(ValueError): server.call('rework_options', {**args, 'spec':{**args['spec'], 'fulfillment':[invalid]}})
            self.assertEqual(self.review().raw, before)
        saved = server.call('rework_options', {**args, 'spec':{**args['spec'], 'fulfillment':[mapping]}})
        result = self.review().inspect(id_)
        self.assertEqual(result['fulfillment'], [mapping])
        self.assertEqual(len(result['edit']['requests']), 3)
        self.assertIn({'id':request['id'], 'version':version}, result['feedback_associations'])
        candidate_request = result['edit']['requests'][2]
        self.assertNotIn({'id':candidate_request['id'], 'version':version}, result['feedback_associations'])
        context = server.call('read_context', {**base, 'ids':[id_]})['context']['items'][id_]
        self.assertEqual(context['fulfillment'], [mapping])
        receipt = context['feedback_receipt']
        narrow = server.call('read_context', {**base, 'ids':[id_], 'include_feedback':False, 'known_feedback':[receipt]})['context']['items'][id_]
        self.assertNotIn('requests', narrow)
        self.assertNotIn('fulfillment', narrow)
        selected = {'id':id_, 'version':version, 'request':candidate_request['id']}
        notes = server.call('read_feedback', {**base, 'notes':[selected]})['items']
        self.assertEqual([n['text'] for group in notes for n in group['requests']], ['候选要求'])
        updated = [{**o, 'after':o['after'] + ' Again.'} for o in revised]
        server.call('rework_options', {**args, 'version':saved['version'], 'expected_sha256':saved['sha256'],
                                      'spec':{'options':updated, 'discard_annotations':False}})
        self.assertEqual(self.review().inspect(id_)['fulfillment'], [])

    def test_previous_only_feedback_can_receive_a_precise_fulfillment(self):
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        options = [{'label':k, 'after':'Candidate ' + k + '.', 'reason':k} for k in 'ABC']
        id_ = self.apply('propose_options', {'file':'main.tex', 'kind':'manuscript', 'before':'The model is strong and fast.', 'options':options})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'candidate', 'option':'A', 'start':0, 'end':9, 'quote':'Candidate', 'text':'保留此前要求'})
        note = self.review().state['edits'][id_]['requests'][0]
        revised = [{**o, 'after':o['after'] + ' First.'} for o in options]
        first = server.call('rework_options', {**base, 'id':id_, 'version':version, 'expected_sha256':digest(self.review().raw),
            'spec':{'options':revised, 'discard_annotations':True}})
        self.assertEqual(self.review().state['edits'][id_]['requests'], [])
        mapping = {'request':note['id'], 'request_version':version, 'request_text':note['text'], 'option':'A',
                   'start':0, 'end':9, 'quote':'Candidate', 'explanation':'保留并核对。', 'status':'author'}
        revised = [{**o, 'after':o['after'] + ' Again.'} for o in revised]
        server.call('rework_options', {**base, 'id':id_, 'version':first['version'], 'expected_sha256':first['sha256'],
            'spec':{'options':revised, 'fulfillment':[mapping], 'discard_annotations':False}})
        result = self.review().inspect(id_)
        self.assertEqual(result['fulfillment'], [mapping])
        self.assertEqual(result['edit']['previous_feedback']['requests'][0]['version'], version)

    def test_fact_hints_use_explicit_terms_and_actual_candidate(self):
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        options = [{'label':k, 'after':'The model is ' + word + ' and fast.', 'reason':k}
                   for k, word in zip('ABC', ('reliable', 'compact', 'efficient'))]
        result = server.call('propose_options', {**base, 'expected_sha256':digest(self.review().raw),
            'spec':{'file':'main.tex', 'kind':'manuscript', 'before':'The model is strong and fast.',
                    'options':options, 'protected_terms':['strong']}})
        packet = self.review().inspect(result['id'])
        self.assertEqual(packet['options'][0]['fact_changes'][0]['kind'], 'term')
        self.assertEqual(packet['options'][0]['fact_changes'][0]['evidence'], 'unsupported')
        self.assertEqual(server.call('read_context', {**base,'ids':[result['id']]})['context']['items'][result['id']]['protected_terms'], ['strong'])
        newer = [{**o, 'after':o['after'] + ' Here.'} for o in options]
        server.call('rework_options', {**base, 'id':result['id'], 'version':result['version'], 'expected_sha256':result['sha256'], 'spec':{'options':newer}})
        self.assertEqual(self.review().inspect(result['id'])['options'][0]['fact_changes'][0]['kind'], 'term')

    def test_fact_evidence_is_bound_to_exact_change_and_fresh_source(self):
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        evidence=self.root/'experiments'/'results.csv';evidence.parent.mkdir();evidence.write_text('count,score\n42,0.91\n',encoding='utf-8')
        start=evidence.read_bytes().decode('utf-8').index('42,0.91')
        read=server.call('read_context',{**base,'ids':[],'evidence_scopes':[{'file':'experiments/results.csv','start':start,'end':start+7}]})['evidence_scopes'][0]
        self.assertEqual(read['quote'],'42,0.91')
        options=[{'label':k,'after':f'The model has 42 {word}.','reason':k} for k,word in zip('ABC',('results','cases','records'))]
        from review_facts import changes
        change=changes('The model is strong and fast.',options[0]['after'])[0]
        mapping={'option':'A','change_index':0,'kind':'number','change_old':[list(v) for v in change['old']], 'change_new':[list(v) for v in change['new']],**read}
        args={**base,'expected_sha256':digest(self.review().raw),'spec':{'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','options':options}}
        before=self.review().raw
        for invalid in ({**mapping,'file':'../outside.csv'}, {**mapping,'quote':'wrong'}, {**mapping,'source_revision':'old'},
                        {**mapping,'end':999}, {**mapping,'change_index':99}, {**mapping,'kind':'math'}, {**mapping,'change_new':[['43',14,16]]}):
            with self.assertRaises(ValueError): server.call('propose_options',{**args,'spec':{**args['spec'],'fact_evidence':[invalid]}})
            self.assertEqual(self.review().raw,before)
        saved=server.call('propose_options',{**args,'spec':{**args['spec'],'fact_evidence':[mapping]}})
        result=self.review().inspect(saved['id']);self.assertTrue(result['fact_evidence'][0]['location_checked'])
        packet=server.call('read_context',{**base,'ids':[saved['id']]})['context']['items'][saved['id']]
        self.assertTrue(packet['fact_evidence'][0]['location_checked'])
        self.assertEqual(packet['fact_changes']['A'][0]['kind'],'number')
        self.assertEqual(result['options'][0]['fact_changes'][0]['evidence'],'unsupported')
        evidence.write_text('count,score\n42,0.90\n',encoding='utf-8')
        self.assertFalse(self.review().inspect(saved['id'])['fact_evidence'][0]['location_checked'])
        self.assertFalse(server.call('read_context',{**base,'ids':[saved['id']]})['context']['items'][saved['id']]['fact_evidence'][0]['location_checked'])
        revised=[{**o,'after':o['after']+' Revised.'} for o in options]
        with self.assertRaises(ValueError): server.call('rework_options',{**base,'id':saved['id'],'version':'old','expected_sha256':saved['sha256'],'spec':{'options':revised,'fact_evidence':[mapping]}})
        server.call('rework_options',{**base,'id':saved['id'],'version':saved['version'],'expected_sha256':saved['sha256'],'spec':{'options':revised}})
        self.assertEqual(self.review().inspect(saved['id'])['fact_evidence'],[])

    def test_evidence_scopes_exclude_runtime_paths_and_embedded_review_state(self):
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        from source_review import BEGIN, END
        text='Source 42.\n'+BEGIN+'\n% private annotation\n'+END+'\nTail.\n'
        (self.root/'evidence.tex').write_text(text,encoding='utf-8',newline='')
        read=lambda file,start,end: server.call('read_context',{**base,'ids':[], 'evidence_scopes':[{'file':file,'start':start,'end':end}]})
        self.assertEqual(read('evidence.tex',0,10)['evidence_scopes'][0]['quote'],'Source 42.')
        with self.assertRaises(ValueError): read('evidence.tex',text.index('private'),text.index('private')+7)
        with self.assertRaises(ValueError): read('evidence.tex',0,text.index('private')+7)
        with self.assertRaises(ValueError): read('.CODEX-REVIEW/objects/secret.json',0,1)

    def test_evidence_change_between_preparation_and_persist_stops_write(self):
        from source_review import Conflict
        evidence=self.root/'basis.txt';evidence.write_text('42 cases',encoding='utf-8');raw=evidence.read_bytes()
        options=[{'label':k,'after':'The model has 42 '+word+'.','reason':k} for k,word in zip('ABC',('cases','results','records'))]
        from review_facts import changes
        change=changes('The model is strong and fast.',options[0]['after'])[0]
        mapping={'option':'A','change_index':0,'kind':'number','change_old':[list(v) for v in change['old']], 'change_new':[list(v) for v in change['new']],
                 'file':'basis.txt','start':0,'end':8,'quote':'42 cases','source_revision':digest(raw)}
        r=self.review();before=r.raw
        updated,_=r.propose_options({'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','options':options,'fact_evidence':[mapping]})
        evidence.write_text('43 cases',encoding='utf-8')
        with self.assertRaisesRegex(Conflict,'Evidence source changed'):r.persist(updated,digest(before))
        self.assertEqual(self.review().raw,before)

    def test_existing_candidate_can_add_evidence_without_changing_options(self):
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        source=self.root/'basis.txt';source.write_bytes(b'42 cases')
        options=[{'label':k,'after':'The model has 42 '+word+'.','reason':k} for k,word in zip('ABC',('cases','results','records'))]
        saved=server.call('propose_options',{**base,'expected_sha256':digest(self.review().raw),'spec':{'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','options':options}})
        context=server.call('read_context',{**base,'ids':[saved['id']],'evidence_scopes':[{'file':'basis.txt','start':0,'end':8}]})
        change=context['context']['items'][saved['id']]['fact_changes']['A'][0]
        mapping={**context['evidence_scopes'][0],'option':'A','change_index':0,'kind':change['kind'],
                 'change_old':[list(v) for v in change['old']],'change_new':[list(v) for v in change['new']]}
        result=server.call('rework_options',{**base,'id':saved['id'],'version':saved['version'],'expected_sha256':saved['sha256'],
            'spec':{'options':options,'discard_annotations':False,'fact_evidence':[mapping]}})
        self.assertNotEqual(result['version'],saved['version'])
        self.assertTrue(self.review().inspect(saved['id'])['fact_evidence'][0]['location_checked'])

    def test_fulfillment_does_not_survive_source_sync_or_manual_candidate_save(self):
        from source_review import Review
        from review_facts import changes
        state = '.codex-review/state.json'
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root,state,'missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(updated,digest(r.raw))
        options=[{'label':k,'after':'The model is '+word+' and fast.','reason':k} for k,word in zip('ABC',('reliable','compact','efficient'))]
        r=review();updated,item=r.propose_options({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','options':options});r.persist(updated,digest(r.raw))
        id_=item['id'];r=review();version=r.state['edits'][id_]['versions'][-1]
        updated,note=r.feedback({'id':id_,'version':version,'side':'original','start':0,'end':0,'quote':'','text':'Clarify'});r.persist(updated,digest(r.raw))
        basis=self.root/'basis.txt';basis.write_bytes(b'Author specified strong')
        def mapped_rework():
            r=review();e=r.state['edits'][id_];old=r.payload(e); revised=[{**o,'after':o['after']+' Here.'} for o in old['options']]
            request=e['requests'][0];mapping={'request':request['id'],'request_version':request['version'],'request_text':request['text'],
                'option':'A','start':0,'end':1,'quote':revised[0]['after'][0],'explanation':'Attempted','status':'attempted'}
            fact=changes(old['before'],revised[0]['after'],['strong'])[0]
            proof={'option':'A','change_index':0,'kind':'term','change_old':[list(v) for v in fact['old']],'change_new':[list(v) for v in fact['new']],
                   'file':'basis.txt','start':0,'end':23,'quote':'Author specified strong','source_revision':digest(basis.read_bytes())}
            updated,result=r.propose_options({'options':revised,'fulfillment':[mapping],'protected_terms':['strong'],'fact_evidence':[proof]},id_,e['versions'][-1]);r.persist(updated,digest(r.raw));return review().state['edits'][id_]['versions'][-1]
        first=mapped_rework();self.assertTrue(review().inspect(id_)['fulfillment']);self.assertTrue(review().inspect(id_)['fact_evidence'][0]['location_checked'])
        source=self.root/'main.tex';source.write_bytes(source.read_bytes().replace(b'The model',b'A model'))
        r=review();updated,synced=r.sync_block(id_,first,r.source_digest(r.read('main.tex')));r.persist(updated,digest(r.raw))
        self.assertEqual(review().inspect(id_)['fulfillment'],[])
        self.assertEqual(review().inspect(id_)['fact_evidence'],[])
        latest=mapped_rework();r=review();self.assertTrue(r.inspect(id_)['fulfillment'])
        argv=[sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('source_review.py')),'--project',str(self.root),'--state',state,'--apply','--expect',digest(r.raw),
              'edit-option','--id',id_,'--version',latest,'--option','A']
        after=r.inspect(id_)['options'][0]['after']+' Edited.'
        run=subprocess.run(argv,input=json.dumps({'after':after}).encode(),capture_output=True)
        self.assertEqual(run.returncode,0,run.stderr.decode('utf-8'))
        self.assertEqual(review().inspect(id_)['fulfillment'],[])
        self.assertEqual(review().inspect(id_)['fact_evidence'],[])

    def test_stale_original_selection_can_have_new_current_fulfillment(self):
        from source_review import Review
        state = '.codex-review/state.json'
        fixtures.NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root, state, 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(updated,digest(r.raw))
        options=[{'label':k,'after':'The model is strong and '+word+'.','reason':k} for k,word in zip('ABC',('reliable','compact','efficient'))]
        r=review();updated,item=r.propose_options({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','options':options});r.persist(updated,digest(r.raw))
        id_=item['id'];r=review();version=r.state['edits'][id_]['versions'][-1]
        updated,note=r.feedback({'id':id_,'version':version,'side':'original','start':13,'end':19,'quote':'strong','text':'Clarify strength'});r.persist(updated,digest(r.raw))
        source=self.root/'main.tex';source.write_bytes(source.read_bytes().replace(b'strong',b'robust'))
        r=review();updated,_=r.sync_block(id_,version,r.source_digest(r.read('main.tex')));r.persist(updated,digest(r.raw))
        r=review();old=r.state['edits'][id_]['requests'][0];self.assertTrue(old['source_stale'])
        revised=[{**o,'after':o['after']+' Clarified.'} for o in r.payload(r.state['edits'][id_])['options']]
        mapping={'request':old['id'],'request_version':old['version'],'request_text':old['text'],'option':'A',
                 'start':0,'end':3,'quote':'The','status':'partial','explanation':'Clarified on the new source.'}
        updated,_=r.propose_options({'options':revised,'fulfillment':[mapping]},id_,r.state['edits'][id_]['versions'][-1]);r.persist(updated,digest(r.raw))
        current=review().inspect(id_);self.assertTrue(current['source_match']);self.assertTrue(current['edit']['requests'][0]['source_stale']);self.assertEqual(current['fulfillment'],[mapping])
        r=review(); revised=[{**o,'after':o['after']+' Previous.'} for o in r.payload(r.state['edits'][id_])['options']]
        updated,_=r.propose_options({'options':revised,'fulfillment':[mapping],'discard_annotations':True},id_,r.state['edits'][id_]['versions'][-1]);r.persist(updated,digest(r.raw))
        previous_only=review().inspect(id_);self.assertEqual(previous_only['edit']['requests'],[]);self.assertTrue(previous_only['edit']['previous_feedback']['requests'][0]['source_stale']);self.assertEqual(previous_only['fulfillment'],[mapping])
        r=review(); revised=[{**o,'after':o['after']+' Changed.'} for o in r.payload(r.state['edits'][id_])['options']]
        updated,_=r.propose_options({'options':revised},id_,r.state['edits'][id_]['versions'][-1]);r.persist(updated,digest(r.raw))
        changed_candidate=review().inspect(id_);self.assertEqual(changed_candidate['fulfillment'],[])
        r=review(); revised=[{**o,'after':o['after']+' Remapped.'} for o in r.payload(r.state['edits'][id_])['options']]
        updated,_=r.propose_options({'options':revised,'fulfillment':[mapping]},id_,r.state['edits'][id_]['versions'][-1]);r.persist(updated,digest(r.raw))
        source.write_bytes(source.read_bytes().replace(b'robust',b'accurate'))
        conflict=review().inspect(id_);self.assertFalse(conflict['source_match'])
        r=review();updated,_=r.sync_block(id_,r.state['edits'][id_]['versions'][-1],r.source_digest(r.read('main.tex')));r.persist(updated,digest(r.raw))
        synced=review().inspect(id_);self.assertEqual(synced['fulfillment'],[])
        self.af_r1 = {'current':current,'previous_only':previous_only,'changed_candidate':changed_candidate,'conflict':conflict,'synced':synced}

    def test_default_context_is_local_and_confirmed_roles_are_compact(self):
        main = self.root / 'main.tex'
        main.write_bytes(main.read_bytes().replace(b'\\end{document}', b'\n\nDistant paragraph.\n\nFar away context.\n\\end{document}'))
        options = [{'label': k, 'after': 'Candidate ' + k + '.', 'reason': k} for k in 'ABC']
        self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options})
        server = self.server()
        data = server.call('read_context', {'project': str(self.root)})
        self.assertNotIn('file_roles', data)
        self.assertEqual(data['context']['items'], {})
        self.assertEqual(server.call('read_file_roles', {'project':str(self.root)})['status'], 'confirmed')
        self.assertNotIn('Far away context.', str(data['context']['sources']))
        full = server.call('read_context', {'project': str(self.root), 'files': ['main.tex']})
        self.assertIn('Far away context.', str(full['context']['sources']))
        core = server.call('get_instructions', {})
        self.assertNotIn('## 界面与交付细节', core['protocol'])
        self.assertNotIn('structure 保存', core['protocol'])
        details = server.call('get_instructions', {'modules': ['roles', 'interface', 'backup'], 'known_rules': core['rules_receipt']})
        self.assertIn('## 界面与交付细节', details['protocol'])
        self.assertIn('structure 保存', details['protocol'])
        self.assertIn('## 每批成果', details['protocol'])

    def test_shared_question_pool_and_batched_metadata_keep_other_fields(self):
        import copy
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        options = [{'label': k, 'after': 'Candidate ' + k + '.', 'reason': k} for k in 'ABC']
        question = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}
        created = server.call('submit_options', {**base, 'expected_sha256': digest(self.review().raw), 'question_pool': {'q': question},
            'operations': [{'operation': 'propose_options', 'spec': {'file': 'main.tex', 'kind': 'manuscript', 'before': original,
                'options': options, 'question_refs': ['q']}} for original in ['Unchanged context before.', 'The model is strong and fast.']]})
        self.assertTrue(created['complete'])
        old = copy.deepcopy(self.review().state)
        replacement = {**question, 'id': 'R2-Q1'}
        operations = [{'operation': 'link_questions', 'id': r['id'], 'version': r['version'], 'question_refs': ['r'], 'replace': True} for r in created['results']]
        saved = server.call('submit_options', {**base, 'expected_sha256': created['sha256'], 'question_pool': {'r': replacement}, 'operations': operations})
        self.assertTrue(saved['complete'])
        for id_, edit in self.review().state['edits'].items():
            self.assertEqual(edit['questions'], [replacement])
            self.assertEqual({k: v for k, v in edit.items() if k != 'questions'}, {k: v for k, v in old['edits'][id_].items() if k != 'questions'})
        failed = server.call('submit_options', {**base, 'expected_sha256': saved['sha256'], 'question_pool': {'r': question},
            'operations': [operations[0], {**operations[1], 'question_refs': ['missing']}, operations[1]]})
        self.assertFalse(failed['complete'])
        self.assertEqual(failed['failed_index'], 1)
        self.assertEqual(failed['not_attempted_indices'], [2])
        self.assertEqual(failed['error']['field'], 'question_refs')
        self.assertEqual(failed['error']['recovery']['action'], 'correct_request')
        self.assertEqual(self.review().state['edits']['1']['questions'], [question])
        raw = self.review().raw
        args = {**base, 'expected_sha256': digest(raw), **operations[1], 'question_pool': {'r': {**question, 'quote': 'Absent quote'}}}
        error = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'link_questions', 'arguments': args}})['result']['structuredContent']
        self.assertEqual(error['code'], 'question_quote_invalid')
        self.assertEqual(error['recovery']['files'], ['reply.tex'])
        self.assertEqual(self.review().raw, raw)

    def test_batch_candidate_question_locations_preview_save_and_readback(self):
        import copy
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        q1 = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}
        q2 = {'id': 'R2-Q1', 'file': 'main.tex', 'quote': 'Unchanged context before.'}
        q3 = {'id': 'R3-Q1', 'file': 'main.tex', 'quote': 'Unchanged context after.'}
        pool = {'first': q1, 'second': q2, 'third': q3}
        cases = [({}, {'questions': [q1]}, [q1]), ({}, {'question_refs': ['first']}, [q1]),
                 ({'questions': [q1]}, {}, [q1]), ({'question_refs': ['first']}, {}, [q1]),
                 ({'questions': [q1], 'question_refs': ['second']},
                  {'questions': [q2, q1], 'question_refs': ['first', 'second', 'third']}, [q1, q2, q3])]
        source = self.root / 'main.tex'
        text = source.read_text(encoding='utf-8').replace('\\end{document}',
            '\n\n'.join('Batch target %d.' % i for i in range(len(cases))) + '\n\\end{document}')
        source.write_text(text, encoding='utf-8', newline='')
        for i, (inside, outside, expected) in enumerate(cases):
            with self.subTest(case=i):
                options = [{'label': label, 'after': 'Candidate %d %s.' % (i, label), 'reason': label} for label in 'ABC']
                spec = {'file': 'main.tex', 'kind': 'manuscript', 'before': 'Batch target %d.' % i, 'options': options, **inside}
                operation = {'operation': 'propose_options', 'spec': spec, **outside}
                sha = digest(self.review().raw)
                preview_args = {**base, **outside, 'spec': spec, 'question_pool': pool, 'expected_sha256': sha, 'apply': False}
                preview = server.call('propose_options', preview_args)
                self.assertEqual(digest(self.review().raw), sha)
                args = {**base, 'expected_sha256': sha, 'question_pool': pool, 'operations': [operation]}
                unchanged = copy.deepcopy(args)
                created = server.call('submit_options', args)
                self.assertTrue(created['complete'])
                receipt = created['results'][0]
                self.assertEqual(self.review().inspect(receipt['id'])['edit'].get('questions', []), expected)
                self.assertEqual(receipt['questions'], expected)
                self.assertEqual(preview['questions'], expected)
                self.assertEqual(args, unchanged, 'normalization does not mutate caller-owned inputs')
                revised = {'operation': 'rework_options', 'id': receipt['id'], 'version': receipt['version'],
                    'spec': {'options': [{**o, 'after': o['after'].replace('.', ' revised.')} for o in options], **inside}, **outside}
                prior = self.review().raw
                rework_preview = server.call('rework_options', {**base, **{k: v for k, v in revised.items() if k != 'operation'},
                    'expected_sha256': created['sha256'], 'question_pool': pool, 'apply': False})
                self.assertEqual(rework_preview['questions'], expected)
                self.assertEqual(self.review().raw, prior)
                saved = server.call('submit_options', {**base, 'expected_sha256': created['sha256'], 'question_pool': pool, 'operations': [revised]})
                self.assertTrue(saved['complete'])
                self.assertEqual(saved['results'][0]['questions'], expected)
                self.assertEqual(self.review().inspect(receipt['id'])['edit']['questions'], expected)
                self.assertNotEqual(saved['results'][0]['version'], receipt['version'])
                self.assertEqual(saved['sha256'], digest(self.review().raw))
        self.assertEqual(source.read_text(encoding='utf-8'), text)

    def test_batch_candidate_question_errors_stop_without_saving_failed_item(self):
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        q = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}
        bad = {**q, 'quote': 'This quote is not in the original review.'}
        cases = [({}, {'question_refs': ['unknown']}, 'invalid_field'),
                 ({'question_refs': ['unknown']}, {}, 'invalid_field'),
                 ({'questions': [q]}, {'questions': [bad]}, 'question_quote_invalid'),
                 ({'questions': [bad]}, {'questions': [q]}, 'question_quote_invalid')]
        options = [{'label': label, 'after': 'Candidate ' + label + '.', 'reason': label} for label in 'ABC']
        def operation(before, **links):
            return {'operation': 'propose_options', 'spec': {'file': 'main.tex', 'kind': 'manuscript', 'before': before, 'options': options}, **links}
        for i, (inside, outside, code) in enumerate(cases):
            with self.subTest(case=i):
                self.apply('begin', 'links-' + str(i), ['main.tex', 'reply.tex'])
                failed = operation('The model is strong and fast.', **outside)
                failed['spec'].update(inside)
                old_source = (self.root / 'main.tex').read_bytes()
                result = server.call('submit_options', {**base, 'expected_sha256': digest(self.review().raw),
                    'question_pool': {'known': q}, 'operations': [operation('Unchanged context before.', questions=[q]), failed,
                    operation('Unchanged context after.', questions=[q])]})
                self.assertFalse(result['complete'])
                self.assertEqual(result['failed_index'], 1)
                self.assertEqual(result['not_attempted_indices'], [2])
                self.assertEqual(result['error']['code'], code)
                if code == 'question_quote_invalid':
                    self.assertEqual(result['error']['recovery']['files'], ['reply.tex'])
                self.assertEqual(result['results'][0]['questions'], [q])
                self.assertEqual(set(self.review().state['edits']), {'1'})
                self.assertEqual(self.review().state['next'], [2, 1])
                self.assertEqual(self.review().state['edits']['1']['questions'], [q])
                self.assertEqual(result['sha256'], digest(self.review().raw))
                self.assertEqual((self.root / 'main.tex').read_bytes(), old_source)
                prior = self.review().raw
                pending = json.loads(json.dumps(self.review().state['edits']['1']))
                rework = {'operation': 'rework_options', 'id': '1', 'version': result['results'][0]['version'],
                    'spec': {'options': [{**o, 'after': o['after'].replace('.', ' revised.')} for o in options], **inside}, **outside}
                failed_rework = server.call('submit_options', {**base, 'expected_sha256': digest(prior),
                    'question_pool': {'known': q}, 'operations': [rework]})
                self.assertFalse(failed_rework['complete'])
                self.assertEqual(failed_rework['error']['code'], code)
                self.assertEqual(self.review().raw, prior)
                self.assertEqual(self.review().state['edits']['1'], pending)

    def test_host_save_failure_is_distinct_from_question_validation_and_not_retried(self):
        server = self.server()
        q = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}
        options = [{'label': label, 'after': 'Candidate ' + label + '.', 'reason': label} for label in 'ABC']
        raw = self.review().raw
        args = {'project': str(self.root), 'state': 'reply.tex', 'expected_sha256': digest(raw),
            'operations': [{'operation': 'propose_options', 'questions': [q], 'spec': {
                'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options}}]}
        denied = PermissionError(5, '[WinError 5] Access is denied')
        denied.winerror = 5
        with patch('review_host_test_support.FakeHostSession.write', side_effect=denied) as replace:
            failed = server.call('submit_options', args)
        self.assertFalse(failed['complete'])
        self.assertEqual(failed['results'], [])
        self.assertEqual(failed['error']['code'], 'operation_failed')
        self.assertIn('WinError 5', failed['error']['message'])
        self.assertEqual(replace.call_count, 1)
        self.assertEqual(self.review().raw, raw)
        saved = server.call('submit_options', args)
        self.assertTrue(saved['complete'])
        self.assertEqual(saved['results'][0]['questions'], [q])
        self.assertEqual(set(self.review().state['edits']), {'1'})

    def test_sidecar_atomic_replace_failure_retains_temporary_file(self):
        target = self.root / '.codex-review' / 'failure-probe.json'
        denied = PermissionError(5, '[WinError 5] Access is denied')
        with patch('source_review.os.replace', side_effect=denied) as replace:
            with self.assertRaises(PermissionError):
                self.review().write(target, b'{"probe":true}')
        self.assertEqual(replace.call_count, 1)
        self.assertFalse(target.exists())
        temporary = list(target.parent.glob('failure-probe.json.codex-write-*'))
        self.assertEqual(len(temporary), 1)
        self.assertEqual(temporary[0].read_bytes(), b'{"probe":true}')

    def test_field_errors_identify_option_without_requiring_context_reread(self):
        server = self.server()
        options = [{'label': k, 'after': 'Candidate ' + k + '.', 'reason': k} for k in 'ABC']
        options[1]['reason'] = ''
        args = {'project': str(self.root), 'state': 'reply.tex', 'expected_sha256': digest(self.review().raw),
            'spec': {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options}}
        raw = self.review().raw
        error = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'propose_options', 'arguments': args}})['result']['structuredContent']
        self.assertEqual(error['field'], 'spec.options[1].reason')
        self.assertFalse(error['recovery']['reread_required'])
        self.assertEqual(self.review().raw, raw)
        options[1].update(reason='Different mechanism', after='First paragraph.\n\nSecond paragraph.')
        error = server.message({'id': 2, 'method': 'tools/call', 'params': {'name': 'propose_options', 'arguments': args}})['result']['structuredContent']
        self.assertEqual(error['field'], 'spec.options[1].after')
        self.assertEqual(self.review().raw, raw)

    def test_exact_scopes_reveal_overlap_and_return_actionable_conflict(self):
        options = [{'label': k, 'after': 'Alternative ' + k + '.', 'reason': '取舍 ' + k} for k in 'ABC']
        id_ = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options})['id']
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        before = self.review().raw
        for scope in [{'quote': 'strong'}, {'quote': '', 'left': 'The model is ', 'right': 'strong and fast.'}]:
            data = server.call('read_context', {**base, 'scopes': [{'file': 'main.tex', **scope}]})['context']
            self.assertEqual(data['targets'], [id_])
            self.assertEqual(data['items'][id_]['options'], options)
            self.assertEqual(data['selections'][0]['file'], 'main.tex')
        args = {**base, 'expected_sha256': digest(before), 'spec': {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options}}
        failure = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'propose_options', 'arguments': args}})['result']
        self.assertTrue(failure['isError'])
        detail = failure['structuredContent']
        self.assertEqual(detail['code'], 'overlapping_candidate')
        self.assertEqual(detail['existing'], {'id': id_, 'version': self.review().state['edits'][id_]['versions'][-1], 'file': 'main.tex'})
        self.assertEqual(detail['recovery']['ids'], [id_])
        self.assertEqual(self.review().raw, before)
        for scopes in ['main.tex', [{'file': 'main.tex', 'quote': 3}], [{'file': 'main.tex'}],
                       [{'file': 'main.tex', 'quote': 'x', 'section': 'y'}], [{'file': '../escape.tex', 'quote': ''}]]:
            with self.assertRaises(ValueError):
                server.call('read_context', {**base, 'scopes': scopes})

    def test_section_reader_preserves_exact_tex_and_comment_authority(self):
        from ai_context import section_span, comment_context
        text = ('% CODEX-RULES-BEGIN\r\n% 保留所有数值\r\n% CODEX-RULES-END\r\n'
                '\\documentclass{article}\r\n% header requirement\r\n\\begin{document}\r\n'
                '% \\section{Ignored}\r\n\\newcommand{\\titleexample}{\\section{Not active}}\r\n'
                '\\begin{verbatim}\r\n\\section{Not active either}\r\n\\end{verbatim}\r\n'
                '\\section[Short]{Method with \\textbf{details}}\r\n% local requirement\r\nExact $x$ and 1.5.\r\n'
                '\\subsection{Child}\r\nChild text.\r\n\\section{Results}\r\n% unrelated experiment note\r\nEnd.')
        heading = r'\section[Short]{Method with \textbf{details}}'
        a, b = section_span(text, heading)
        self.assertEqual(text[a:b], text[text.index(heading):text.index(r'\section{Results}')])
        self.assertIn(r'\subsection{Child}', text[a:b])
        for heading in [r'\section{Ignored}', r'\section{Not active}', r'\section{Not active either}',
                        text[a:text.index(r'\section{Results}') + len(r'\section{Results}')]]:
            with self.assertRaises(ValueError): section_span(text, heading)
        duplicate = '\\section{Same}\nOne.\n\\section{Same}\nTwo.'
        with self.assertRaises(ValueError): section_span(duplicate, r'\section{Same}')
        a2, _ = section_span(duplicate, r'\section{Same}', right='\nTwo.')
        self.assertEqual(a2, duplicate.rindex(r'\section{Same}'))
        template = '% CODEX-RULES-BEGIN\n% Template example, not author requirements\n% CODEX-RULES-END\nExample.'
        categories = comment_context({'main.tex': text, 'template.tex': template},
            {'main.tex': [(a, b)], 'template.tex': [(0, len(template))]},
            {'files': [{'file': 'main.tex', 'roles': ['manuscript']}, {'file': 'template.tex', 'roles': ['template']}]})
        self.assertIn('保留所有数值', str(categories['global']))
        self.assertIn('header requirement', str(categories['global']))
        self.assertIn('local requirement', str(categories['local']))
        self.assertNotIn('unrelated experiment note', str(categories['local']))
        self.assertGreater(categories['omitted_local']['main.tex'], 0)
        self.assertNotIn('template.tex', categories['global'])
        self.assertIn('Template example', str(categories['reference']))

    def test_section_selector_roundtrips_heading_with_comment_and_newline(self):
        from ai_context import section_span, SectionSelectionConflict
        from review_pdf import heading_end
        for newline in ('\n', '\r\n'):
            text = ('% \\section{Ignored}\n\\section% author note\n {Method}\nBody.\n'
                    '\\subsection{Child}\nChild.\n\\section{Next}\nEnd.').replace('\n', newline)
            start = text.index('\\section%')
            heading = text[start:heading_end(text, start)]
            a, b = section_span(text, heading)
            self.assertEqual(a, start)
            self.assertEqual(b, text.index('\\section{Next}'))
            self.assertIn('Child.', text[a:b])
            with self.assertRaises(SectionSelectionConflict):
                section_span(text, r'\section{Ignored}')

    def test_chapter_index_tracks_current_files_and_include_occurrences(self):
        from chapter_index import ChapterIndex
        from ai_context import section_span
        index = ChapterIndex()
        main = ('\\documentclass{article}\n\\begin{document}\n'
                '% \\input{ignored}\n\\newcommand{\\example}{\\input{ignored}}\n'
                '\\input{one}\n\\import{parts/}{two}\n\\input{one}\n\\end{document}\n')
        one = '\\section{Same}\nFirst 😀.\n\\subsection{Child}\nChild.\n\\section{Same}\nLast.\n'
        two = '\\section{Other}\nText.\n'
        index.update('main.tex', main)
        first = index.update('one.tex', one)
        index.update('parts/two.tex', two)
        self.assertIs(index.update('one.tex', one), first)
        tree = index.occurrences('main.tex')
        self.assertEqual([row['file'] for row in tree['occurrences']], ['main.tex', 'one.tex', 'parts/two.tex', 'one.tex'])
        self.assertEqual([row['occurrence'] for row in tree['occurrences']], [[], [0], [1], [2]])
        self.assertEqual(tree['unresolved'], [])
        start = one.index('First')
        index.remember_block('one.tex', 'block-1', start, start + len('First 😀.'))
        self.assertEqual(index.files['one.tex']['blocks']['block-1']['section_start'], 0)
        self.assertEqual(index.line_at('one.tex', start), 2)
        self.assertEqual(section_span(one, r'\section{Same}', right='\nLast.\n', chapter_index=index, file='one.tex'),
                         section_span(one, r'\section{Same}', right='\nLast.\n'))
        changed = '\\section{Renamed}\n' + one
        index.update('one.tex', changed)
        self.assertEqual(index.files['one.tex']['blocks'], {})
        self.assertEqual(index.files['one.tex']['headings'][0]['section'], r'\section{Renamed}')
        index.remove_missing({'main.tex', 'one.tex'})
        self.assertEqual(index.occurrences('main.tex')['unresolved'][0]['ref'], 'parts/two')

    def test_material_scopes_and_duplicate_section_reach_read_context_exactly(self):
        from ai_context import section_catalog
        text = ('\\section{Same}\nFirst 😀.\n\\subsection{Child}\nChild text.\n'
                '\\section{Same}\nSecond.\n\\subsection{Child}\nSecond child.\n')
        (self.root/'chapters.tex').write_text(text, encoding='utf-8', newline='')
        evidence='前😀,42\n'; (self.root/'results.csv').write_text(evidence, encoding='utf-8', newline='')
        headings=section_catalog(text); second=[h for h in headings if h['section']==r'\section{Same}'][1]
        scope={'file':'chapters.tex',**{k:second[k] for k in ('section','left','right')},'include_subsections':False}
        start=evidence.index('42'); evidence_scope={'file':'results.csv','start':start,'end':start+2,'quote':'42'}
        extra_evidence=[]
        for filename,contents,quote in [('metrics.json','{"说明":"😀精度"}','精度'),('training.log','前😀 loss=0.5\n','loss=0.5')]:
            (self.root/filename).write_text(contents,encoding='utf-8',newline='')
            position=contents.index(quote)
            extra_evidence.append({'file':filename,'start':position,'end':position+len(quote),'quote':quote})
        (self.root/'opinion.md').write_text('意见：😀补充实验',encoding='utf-8',newline='')
        opinion={'file':'opinion.md','quote':'😀补充实验','left':'意见：','right':''}
        args={'project':str(self.root),'state':'reply.tex','ids':[],'scopes':[scope,opinion], 'evidence_scopes':[evidence_scope,*extra_evidence]}
        result=self.server().call('read_context',args)
        selection=result['context']['selections'][0]
        self.assertEqual(text[selection['start']:selection['end']],r'\section{Same}'+'\nSecond.\n')
        selected=result['context']['selections'][1]
        self.assertEqual('意见：😀补充实验'[selected['start']:selected['end']],'😀补充实验')
        self.assertEqual([item['quote'] for item in result['evidence_scopes']],['42','精度','loss=0.5'])
        args['scopes']=[{**scope,'include_subsections':True}]
        selection=self.server().call('read_context',args)['context']['selections'][0]
        self.assertIn('Second child.',text[selection['start']:selection['end']])
        (self.root/'results.csv').write_text('前😀,43\n',encoding='utf-8',newline='')
        with self.assertRaises(ValueError):self.server().call('read_context',args)

    def test_interrupted_context_reports_actual_owner_without_guessing_or_recovery(self):
        review = self.review()
        review.state['transaction'] = {'commit': 'fixture-intent', 'files': [], 'owner': False}
        raw = review.encode(review.embedded())
        review.state_path.write_bytes(raw)
        reply = self.server().message({'id': 8, 'method': 'tools/call', 'params': {
            'name': 'read_context', 'arguments': {'project': str(self.root)}}})['result']
        self.assertTrue(reply['isError'])
        error = reply['structuredContent']
        self.assertEqual(error['code'], 'interrupted_transaction')
        self.assertEqual(error['recovery']['state'], 'reply.tex')
        self.assertFalse(error['recovery']['automatic_retry'])
        self.assertEqual(review.state_path.read_bytes(), raw)

    def test_questions_are_pooled_exactly_without_changing_ui_or_state(self):
        question = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}
        options = [{'label': k, 'after': 'Alternative ' + k + '.', 'reason': '具体取舍 ' + k} for k in 'ABC']
        ids = []
        for original in ['Unchanged context before.', 'The model is strong and fast.']:
            ids.append(self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
                'before': original, 'options': options, 'questions': [question]})['id'])
        raw = self.review().raw
        ui = self.review().cards()
        data = self.server().call('read_context', {'project': str(self.root), 'ids': ids})['context']
        self.assertEqual(data['questions'], {'q1': question})
        for id_ in ids:
            self.assertEqual(data['items'][id_]['question_refs'], ['q1'])
            self.assertEqual(self.review().state['edits'][id_]['questions'], [question])
        self.assertEqual(self.review().raw, raw)
        self.assertEqual(self.review().cards(), ui)
        other = {'id': 'R1-Q1', 'file': 'main.tex', 'quote': 'Unchanged context after.'}
        self.apply('update_questions', ids[1], self.review().state['edits'][ids[1]]['versions'][-1], [other])
        data = self.server().call('read_context', {'project': str(self.root), 'ids': ids})['context']
        self.assertEqual(data['questions'], {'q1': question, 'q2': other})
        self.assertEqual(data['items'][ids[1]]['question_refs'], ['q1', 'q2'])

    def test_new_paper_selection_can_be_read_without_review_initialization(self):
        root = self.root / 'new-paper'; root.mkdir()
        source = '% Author requirement\n\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nNew text.\n\\end{document}\n'
        (root / 'draft.tex').write_text(source, encoding='utf-8')
        server = self.server()
        (self.root / 'registrations' / 'new.json').write_text(json.dumps({'roots': [str(root)]}), encoding='utf-8')
        args = {'project': str(root), 'scopes': [{'file': 'draft.tex', 'section': r'\section{Intro}'}]}
        result = server.call('read_context', args)
        self.assertFalse(result['initialized'])
        span = result['context']['selections'][0]
        disk = (root / 'draft.tex').read_bytes().decode('utf-8')
        self.assertTrue(disk[span['start']:span['end']].startswith(r'\section{Intro}'))
        self.assertIn('Author requirement', str(result['context']['author_comments']['global']))
        self.assertEqual((root / 'draft.tex').read_text(encoding='utf-8'), source)
        self.assertEqual([p.name for p in root.iterdir()], ['draft.tex'])
        wrong = {**args, 'scopes': [{'file': 'draft.tex', 'section': r'\section{Introduction}'}]}
        reply = server.message({'id': 7, 'method': 'tools/call', 'params': {'name': 'read_context', 'arguments': wrong}})['result']
        self.assertTrue(reply['isError'])
        error = reply['structuredContent']
        self.assertEqual(error['code'], 'section_selector_invalid')
        self.assertEqual(error['recovery']['files'], ['draft.tex'])
        self.assertEqual(error['recovery']['available_sections'], [{'section': r'\section{Intro}', 'start': disk.index(r'\section{Intro}')}])
        self.assertFalse(error['recovery']['reread_required'])
        self.assertEqual((root / 'draft.tex').read_text(encoding='utf-8'), source)

    def setUp(self):
        fixtures.NativeReview.setUp(self)
        data = scan_roles(self.root)
        save_roles(self.root, {'owner': 'main.tex', 'previous_owner': None, 'previous_files': [],
            'owner_sha256': digest((self.root / 'main.tex').read_bytes()), 'structure': data['structure'], 'files': [
                {'file': 'main.tex', 'roles': ['manuscript'], 'root': 'main.tex'},
                {'file': 'reply.tex', 'roles': ['response', 'review'], 'root': 'reply.tex'}]})
    apply = fixtures.NativeReview.apply
    review = fixtures.NativeReview.review

    def server(self):
        directory = self.root / 'registrations'; directory.mkdir(exist_ok=True)
        (directory / 'closed-workspace.json').write_text(json.dumps({'roots': [str(self.root / 'already-removed-project')]}), encoding='utf-8')
        (directory / 'fixture.json').write_text(json.dumps({'roots': [str(self.root)]}), encoding='utf-8')
        return Server(directory)

    def test_write_results_chain_without_context_rereads_and_keep_conflict_guards(self):
        VERSION = json.loads((Path(__file__).parent.parent / 'package.json').read_text(encoding='utf-8'))['version']
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        source = (self.root / 'main.tex').read_bytes()
        context = server.call('read_context', {**base, 'expected_plugin_version': VERSION})
        self.assertEqual(context['plugin_version'], VERSION)
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        args = {**base, 'expected_sha256': context['context']['sha256'], 'spec': {
            'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options}}
        with patch('mcp_server.Review.cards', side_effect=AssertionError('Writes must not require a full context')):
            preview = server.call('propose_options', {**args, 'apply': False})
            self.assertEqual(preview['sha256'], args['expected_sha256'])
            self.assertNotIn('version', preview, 'dry-run placeholder is not a saved candidate version')
            first = server.call('propose_options', args)
            self.assertEqual(first['sha256'], digest(self.review().raw))
            self.assertEqual(first['version'], self.review().state['edits']['1']['versions'][-1])
            revised = [{**o, 'after': o['after'].replace('.', ' under this condition.')} for o in options]
            rework = {**base, 'id': first['id'], 'version': first['version'],
                      'expected_sha256': first['sha256'], 'spec': {'options': revised}}
            second = server.call('rework_options', rework)
            self.assertEqual(second['sha256'], digest(self.review().raw))
            self.assertEqual(second['plugin_version'], VERSION)
            self.assertNotEqual(second['version'], first['version'])
            with self.assertRaisesRegex(ValueError, 'State changed'):
                server.call('rework_options', rework)
            rework['expected_sha256'] = second['sha256']
            with self.assertRaisesRegex(ValueError, 'stale'):
                server.call('rework_options', rework)
        state = self.review().raw
        with self.assertRaises(ToolConflict) as mismatch:
            server.call('propose_options', {**args, 'expected_plugin_version': 'old-fixture'})
        self.assertEqual(mismatch.exception.code, 'plugin_version_mismatch')
        self.assertEqual(mismatch.exception.recovery['server_pid'], os.getpid())
        self.assertEqual(mismatch.exception.recovery['parent_pid'], os.getppid())
        self.assertFalse(mismatch.exception.recovery['automatic_retry'])
        with self.assertRaises(ToolConflict) as stale_task:
            server.call('read_context', {**base, 'expected_plugin_version': '0.0.1'})
        self.assertEqual(stale_task.exception.code, 'task_version_outdated')
        self.assertEqual(stale_task.exception.recovery['action'], 'refresh_plugin_task')

        self.assertEqual(self.review().raw, state)
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        linked = server.call('link_questions', {**base, 'id': second['id'], 'version': second['version'],
            'expected_sha256': second['sha256'], 'questions': []})
        self.assertEqual(linked['version'], second['version'])
        self.assertEqual(linked['sha256'], digest(self.review().raw))
        with patch('mcp_server.VERSION', 'running-fixture'):
            self.assertEqual(server.call('get_instructions', {})['version'], 'running-fixture')

    def test_first_message_instructions_ranked_write_feedback_and_stale_failures(self):
        server = self.server()
        init = server.message({'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {'protocolVersion': '2025-03-26'}})['result']
        self.assertIn('A/B/C', init['instructions'])
        self.assertIn('No global SKILL', init['instructions'])
        self.assertNotIn('accept', [tool[0] for tool in TOOLS])
        context = server.call('read_context', {'project': str(self.root)})
        self.assertEqual(context['owner'], 'reply.tex')
        self.assertNotIn('protocol', context)
        self.assertIn('propose-options', server.call('get_instructions', {})['protocol'])
        source = (self.root / 'main.tex').read_bytes()
        args = {'project': str(self.root), 'state': 'reply.tex', 'expected_sha256': context['context']['sha256'], 'spec': {
            'intent': {'goal': '限定模型描述', 'preserve': '保留已知事实'},
            'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': [
                {'label': label, 'after': 'The model is ' + word + '.', 'reason': label, 'summary': '突出 ' + word} for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]}}
        self.assertFalse(server.call('propose_options', {**args, 'apply': False})['applied'])
        self.assertEqual(self.review().state['edits'], {})
        result = server.call('propose_options', args)
        self.assertTrue(result['applied'])
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        data = self.review().inspect(result['id'])
        self.assertEqual(len(data['options']), 3)
        self.assertEqual(data['intent'], args['spec']['intent'])
        self.assertEqual(data['options'][0]['summary'], '突出 reliable')
        stale = server.message({'id': 2, 'method': 'tools/call', 'params': {'name': 'propose_options', 'arguments': args}})
        self.assertTrue(stale['result']['isError'])
        self.assertIn('State changed', stale['result']['content'][0]['text'])
        self.apply('feedback', {'id': '1', 'version': data['version'], 'side': 'candidate', 'option': 'B', 'start': 13, 'end': 20, 'quote': 'compact', 'text': '改得更明确。'})
        notes = server.call('read_feedback', {'project': str(self.root), 'state': 'reply.tex'})['items']
        self.assertEqual(notes[0]['requests'][0]['option'], 'B')
        args.update(id='1', version=data['version'], expected_sha256=digest(self.review().raw))
        args['spec']['options'][1]['after'] = 'The model is compact in this setting.'
        args['spec']['discard_annotations'] = True
        server.call('rework_options', args)
        self.assertFalse(self.review().inspect('1')['edit'].get('requests'))
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        bad = server.message({'id': 3, 'method': 'tools/call', 'params': {'name': 'read_context', 'arguments': {'project': str(self.root.parent)}}})
        self.assertTrue(bad['result']['isError'])

    def test_startup_update_switches_idle_and_busy_connections_in_place(self):
        src = Path(__file__).resolve().parent
        storage = self.root / '启动更新'
        registrations = storage / 'mcp-workspaces'
        registrations.mkdir(parents=True)
        launcher = storage / 'texscholar-mcp.py'
        launcher.write_bytes((src / 'mcp_session.py').read_bytes())
        (storage / 'texscholar_mcp_io.py').write_bytes((src / 'review_state_io.py').read_bytes())
        target, log = storage / 'connection.json', storage / 'imports'

        def install(version, extra=''):
            root = storage / version
            folder = root / 'src'
            folder.mkdir(parents=True)
            (root / 'package.json').write_text(json.dumps({'version': version}), encoding='utf-8')
            server = folder / 'mcp_server.py'
            (folder / 'editor_actions.json').write_bytes((src / 'editor_actions.json').read_bytes())
            # Observe module imports and actual runtime publication without polling.
            probe = f"""import sys, os
with open({str(log)!r}, 'a', encoding='utf-8') as stream:
    print(os.getpid(), {version!r}, file=stream)
"""
            server.write_text(probe + (src / server.name).read_text(encoding='utf-8') + '\n' + extra, encoding='utf-8')
            (folder / 'mcp_runtime.py').write_text((src / 'mcp_runtime.py').read_text(encoding='utf-8') +
                "\n    print(version, file=sys.stderr, flush=True)\n", encoding='utf-8')
            # A lazy sibling import must change along with the entry point.
            (folder / 'paper_background.py').write_text((src / 'paper_background.py').read_text(encoding='utf-8') + f"""
import sys
original_read = read_personal
def read_personal(storage):
    if (storage / 'hold').is_file():
        print('entered', file=sys.stderr, flush=True)
        sys.stdin.readline()
    return {{'fixture': {version!r}, 'revision': original_read(storage)['revision']}}
""", encoding='utf-8')
            temporary = storage / ('activate-' + version)
            temporary.write_text(json.dumps({'registrations': str(registrations), 'server': str(server),
                                             'version': version}), encoding='utf-8')
            os.replace(temporary, target)

        install('1.0.0')
        env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(src), os.environ.get('PYTHONPATH','')]))
        with subprocess.Popen([sys.executable, '-B', '-X', 'utf8', str(launcher)], cwd=storage, env=env,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              text=True, encoding='utf-8') as child:
            def expect_event(expected):
                self.assertEqual(child.stderr.readline().strip(), expected)

            def send(i, method='tools/call'):
                params = {'name':'read_personal_prompts', 'arguments':{}} if method == 'tools/call' else {'protocolVersion':'2025-03-26'}
                child.stdin.write(json.dumps({'jsonrpc':'2.0', 'method':method, 'id':i, 'params':params}) + '\n')
                child.stdin.flush()

            def reply(i):
                line = child.stdout.readline()
                if not line:
                    self.fail(child.stderr.read())
                data = json.loads(line)
                self.assertEqual(data['id'], i)
                return data

            expect_event('1.0.0')
            send(1, 'initialize')
            self.assertEqual(reply(1)['result']['serverInfo']['version'], '1.0.0')
            for i in (2, 3):
                send(i)
                self.assertEqual(reply(i)['result']['structuredContent']['fixture'], '1.0.0')
            install('1.0.1')
            expect_event('1.0.1')  # No new Codex message has been sent.
            status = json.loads((storage / 'mcp-runtime.json').read_bytes())
            self.assertEqual((status['mode'], status['pid'], status['version']), ('session', child.pid, '1.0.1'))
            (storage / 'hold').write_bytes(b'')
            send(4)
            expect_event('entered')
            install('1.0.2')
            child.stdin.write('release\n')
            child.stdin.flush()
            self.assertEqual(reply(4)['result']['structuredContent'], {'fixture':'1.0.1', 'plugin_version':'1.0.1', 'revision':0})
            expect_event('1.0.2')
            send(5)
            expect_event('entered')
            child.stdin.write('release\n')
            child.stdin.flush()
            self.assertEqual(reply(5)['result']['structuredContent'], {'fixture':'1.0.2', 'plugin_version':'1.0.2', 'revision':0})
            install('1.0.3', 'TOOLS = TOOLS[:-1]')
            expect_event('1.0.3')
            self.assertIn('重新连接', child.stderr.readline())
            send(6)
            self.assertIn('本次请求未执行', reply(6)['error']['message'])
            self.assertEqual(json.loads((storage / 'mcp-runtime.json').read_bytes())['mode'], 'reconnect')
            self.assertEqual(log.read_text(encoding='utf-8').splitlines(), [f'{child.pid} 1.0.{i}' for i in range(4)])
            child.stdin.close()
            self.assertEqual(child.wait(), 0)

    def test_on_demand_stdio_switches_workers_between_requests_without_replaying_writes(self):
        from mcp_runtime import process_alive
        src = Path(__file__).resolve().parent
        storage = self.root / '按需 MCP'
        registrations = storage / 'mcp-workspaces'
        registrations.mkdir(parents=True)
        launcher = storage / 'texscholar-mcp.py'
        launcher.write_bytes((src / 'mcp_launcher.py').read_bytes())
        connection = storage / 'connection.json'
        log = storage / 'workers'
        report = storage / 'mcp-runtime.json'
        # Instrument only the isolated installations, keeping the real launcher and dispatch.
        probe = f"""import os, sys
from pathlib import Path
sys.path.insert(1, {str(src)!r})
with Path({str(log)!r}).open('a', encoding='utf-8') as f:
    print(os.getpid(), file=f)
"""
        def install(version, before='', after=''):
            directory = storage / version
            directory.mkdir()
            (directory / 'package.json').write_text(json.dumps({'version': version}), encoding='utf-8')
            server = directory / 'src' / 'mcp_server.py'
            server.parent.mkdir()
            (server.parent / 'editor_actions.json').write_bytes((src / 'editor_actions.json').read_bytes())
            server.write_text(probe + before + (src / 'mcp_server.py').read_text(encoding='utf-8') + '\n' + after, encoding='utf-8')
            return json.dumps({'registrations': str(registrations), 'server': str(server), 'version': version})

        new = install('1.0.1')
        old = install('1.0.0', f"Path({str(connection)!r}).write_text({new!r}, encoding='utf-8')\n")
        connection.write_text(old, encoding='utf-8')
        def workers():
            return [int(pid) for pid in log.read_text(encoding='utf-8').splitlines()]

        with subprocess.Popen([sys.executable, '-X', 'utf8', str(launcher)], cwd=storage,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8') as child:
            def ask(number, method, params):
                child.stdin.write(json.dumps({'jsonrpc':'2.0', 'id':number, 'method':method, 'params':params}) + '\n')
                child.stdin.flush()
                response = json.loads(child.stdout.readline())
                self.assertEqual(response['id'], number)
                return response
            def call(number, name='read_personal_prompts', **args):
                return ask(number, 'tools/call', {'name': name, 'arguments': args})

            # Activation while the first worker is running cannot redirect this request.
            init = ask(1, 'initialize', {'protocolVersion': '2025-03-26'})
            self.assertEqual(init['result']['serverInfo']['version'], '1.0.0')
            self.assertEqual(connection.read_text(encoding='utf-8'), new)
            self.assertFalse(process_alive(workers()[0]))
            child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
            self.assertEqual(ask(2, 'ping', {})['result'], {})
            self.assertEqual(len(workers()), 1)
            self.assertEqual(call(3)['result']['structuredContent']['plugin_version'], '1.0.1')
            self.assertEqual(len(ask(4, 'tools/list', {})['result']['tools']), len(TOOLS))
            self.assertEqual(len(workers()), 2)
            status = json.loads(report.read_bytes())
            self.assertEqual((status['pid'], status['version'], status['mode']), (child.pid, '1.0.1', 'on-demand'))
            self.assertEqual(len(status['instances']), 1)
            self.assertEqual(call(5, expected_plugin_version='1.0.0')['result']['structuredContent']['code'], 'task_version_outdated')
            self.assertEqual(call(6, expected_plugin_version='2.0.0')['result']['structuredContent']['recovery']['server_pid'], child.pid)

            write = {'profile_id': None, 'revision': 0, 'entries': [{'text':'温度', 'enabled':True, 'category':'writing'}]}
            connection.write_text(install('1.0.2', after='sys.exit(7)'), encoding='utf-8')
            failed = call(7, 'write_personal_prompts', **write)
            self.assertIn('退出码 7', failed['error']['message'])
            self.assertEqual(len(workers()), 5, 'a lost reply must not trigger another worker')
            connection.write_text(new, encoding='utf-8')
            profile = call(8)['result']['structuredContent']
            self.assertEqual((profile['entries'], profile['revision']), (write['entries'], 1))
            self.assertIsNone(child.poll())
            self.assertFalse(any(map(process_alive, workers())))
            child.stdin.close()
            self.assertEqual(child.wait(), 0)

    def test_on_demand_incompatible_catalog_rejects_before_write(self):
        from mcp_server import on_demand, VERSION
        registrations = self.server().registrations
        packet = {'pid': os.getpid(), 'parent_pid': os.getppid(), 'protocol': '2025-03-26',
                  'registrations': str(registrations), 'version': VERSION, 'contract': None,
                  'request': {'id': 1, 'method': 'initialize'}}
        packet['contract'] = on_demand(packet)['contract']
        packet['request'] = {'id': 2, 'method': 'tools/call', 'params': {'name': 'write_personal_prompts',
                             'arguments': {'profile_id': None, 'revision': 0, 'entries': []}}}
        with patch('mcp_server.TOOLS', TOOLS[:-1]), patch.object(Server, 'call', side_effect=AssertionError('unexpected dispatch')):
            self.assertIn('重新连接', on_demand(packet)['reply']['error']['message'])
        self.assertEqual(json.loads((registrations.parent / 'mcp-runtime.json').read_bytes())['mode'], 'reconnect')
        with patch.object(Server, 'call', side_effect=AssertionError('unexpected dispatch')):
            self.assertIn('登记', on_demand({**packet, 'version': 'wrong'})['reply']['error']['message'])
        self.assertEqual(json.loads((registrations.parent / 'mcp-runtime.json').read_bytes())['mode'], 'reconnect')

    def test_stdio_catalog_and_notifications_and_retired_cli_are_real_processes(self):
        registrations = self.server().registrations
        messages = [{'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {'protocolVersion': '2025-03-26'}},
                    {'jsonrpc': '2.0', 'method': 'notifications/initialized'}, {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'},
                    {'jsonrpc': '2.0', 'id': 3, 'method': 'tools/call', 'params': {'name': 'read_context', 'arguments': {'project': str(self.root)}}},
                    {'jsonrpc': '2.0', 'id': 4, 'method': 'tools/call', 'params': {'name':'get_instructions', 'arguments':{}}}]
        result = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('mcp_server.py')), '--registrations', str(registrations)],
                                input=''.join(json.dumps(m) + '\n' for m in messages).encode('utf-8'), capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        replies = [json.loads(row) for row in result.stdout.splitlines()]
        self.assertEqual([r['id'] for r in replies], [1, 2, 3, 4])
        self.assertIn('get_instructions core', replies[0]['result']['instructions'])
        self.assertEqual(len(replies[1]['result']['tools']), len(TOOLS))
        self.assertFalse(replies[2]['result']['isError'])
        self.assertNotIn('protocol', replies[2]['result']['structuredContent'])
        self.assertIn('句中插入保留原句和所属块', replies[3]['result']['structuredContent']['protocol'])
        report = json.loads((registrations.parent / 'mcp-runtime.json').read_text(encoding='utf-8'))
        self.assertEqual(report['version'], replies[0]['result']['serverInfo']['version'])
        self.assertIsInstance(report['pid'], int)
        self.assertEqual(report['server'], str(Path(__file__).with_name('mcp_server.py').resolve()))
        self.assertEqual(set(report), {'schema', 'version', 'pid', 'server', 'instances'})
        self.assertEqual(report['schema'], 2)
        self.assertIn({k: report[k] for k in ('version', 'pid', 'server')}, report['instances'])
        for instance in report['instances']:
            self.assertEqual(set(instance), {'version', 'pid', 'server'}, 'runtime identities never include paper data')
        for command in ('propose', 'rework'):
            retired = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')), '--project', str(self.root), '--state', 'reply.tex', command], capture_output=True)
            self.assertNotEqual(retired.returncode, 0)
            self.assertIn('invalid choice', retired.stderr.decode('utf-8'))

    def test_config_changes_only_owned_mcp_keeps_skill_preferences_and_disabled_state(self):
        home = self.root / 'codex-home'; home.mkdir()
        path = home / 'config.toml'
        original = 'model = "author-choice"\n[skills]\ncustom = true\n[mcp_servers.other]\ncommand = "keep-me"\n'
        path.write_text(original, encoding='utf-8')
        launcher = self.root / '插件 空格' / 'launch.py'
        result = configure(home, launcher, sys.executable)
        self.assertFalse(result['connected']); self.assertEqual(path.read_text(encoding='utf-8'), original)
        self.assertTrue(configure(home, launcher, sys.executable, True)['connected'])
        parsed = tomllib.loads(path.read_text(encoding='utf-8'))
        self.assertEqual(parsed['skills'], {'custom': True})
        self.assertEqual(parsed['mcp_servers']['other']['command'], 'keep-me')
        self.assertFalse(configure(home, launcher, sys.executable)['changed'])
        before_check = path.read_bytes()
        self.assertTrue(check(home, launcher, sys.executable)['connected'])
        self.assertEqual(path.read_bytes(), before_check)
        self.assertFalse(check(home / 'absent', launcher, sys.executable)['connected'])
        self.assertFalse((home / 'absent').exists())
        path.write_text(path.read_text(encoding='utf-8').replace('enabled = true', 'enabled = false\ntool_timeout_sec = 90'), encoding='utf-8')
        self.assertFalse(configure(home, launcher, sys.executable)['connected'])
        configure(home, launcher, sys.executable, True)
        self.assertEqual(tomllib.loads(path.read_text(encoding='utf-8'))['mcp_servers']['texscholar']['tool_timeout_sec'], 90)
        path.write_text('[mcp_servers.texscholar]\ncommand = "author-command"\n', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, 'unmanaged'):
            configure(home, launcher, sys.executable, True)
        self.assertIn('author-command', path.read_text(encoding='utf-8'))

    def test_roles_are_shared_with_ai_and_ambiguous_or_wrong_kind_writes_stop(self):
        server = self.server()
        context = server.call('read_file_roles', {'project': str(self.root)})
        self.assertEqual(context['status'], 'confirmed')
        self.assertEqual(context['owner'], 'main.tex')
        spec = {'file': 'main.tex', 'kind': 'response', 'before': 'The model is strong and fast.', 'options': [
            {'label': label, 'after': 'The model is ' + word + '.', 'reason': label} for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]}
        args = {'project': str(self.root), 'state': 'reply.tex', 'expected_sha256': digest(self.review().raw), 'spec': spec}
        original, state = (self.root / 'main.tex').read_bytes(), self.review().raw
        with self.assertRaisesRegex(ValueError, '文件角色不符'):
            server.call('propose_options', args)
        (self.root / 'new.tex').write_text('New chapter.', encoding='utf-8')
        self.assertEqual(server.call('read_file_roles', {'project': str(self.root)})['status'], 'changed')
        spec['kind'] = 'manuscript'
        with self.assertRaisesRegex(ValueError, '未确认或结构已变化'):
            server.call('propose_options', args)
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)
        self.assertEqual(self.review().raw, state)

    def test_scoped_ai_context_preserves_rules_sources_dependencies_and_notes_without_ui_data(self):
        main = self.root / 'main.tex'
        main.write_text(main.read_text(encoding='utf-8').replace('Unchanged context before.',
            '% CODEX-RULES: 保留实验数值\nUnchanged context before.').replace('The model is strong',
            '% CODEX-PARAGRAPH-PLAN: 解释边界\nThe model is strong'), encoding='utf-8')
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        first = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options, 'questions': [
                {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}]})['id']
        second = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'Unchanged context after.', 'options': options})['id']
        reply = self.apply('propose_options', {'file': 'reply.tex', 'kind': 'response',
            'before': 'Thank you.', 'options': options, 'deps': [first]})['id']
        version = self.review().state['edits'][first]['versions'][-1]
        self.apply('feedback', {'id': first, 'version': version, 'side': 'candidate', 'option': 'B',
            'start': 0, 'end': 0, 'quote': '', 'text': '保留这个限定。'})
        before = {f: (self.root / f).read_bytes() for f in ['main.tex', 'reply.tex']}
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        with patch('source_review.word_changes', side_effect=AssertionError('No UI diff in AI reads')), patch('source_review.change_scope', side_effect=AssertionError('No UI counts')):
            context = server.call('read_context', {**base, 'ids': [first]})['context']
            self.assertEqual(context['targets'], [first])
            self.assertEqual(set(context['items']), {first, reply})
            self.assertNotIn(second, context['items'])
            item = context['items'][first]
            self.assertEqual(item['options'], options)
            self.assertEqual(item['requests'][0]['text'], '保留这个限定。')
            self.assertEqual(context['questions'][item['question_refs'][0]]['quote'], 'Thank you.')
            self.assertNotIn('versions', item)
            self.assertNotIn('cards', context)
            self.assertNotIn('main.tex', context['author_comments']['global'])
            self.assertIn('解释边界', '\n'.join(b['text'] for b in context['author_comments']['local']['main.tex']))
            for file, spans in context['sources'].items():
                text = self.review().read(file)
                for span in spans:
                    self.assertEqual(span['text'], text[span['start']:span['end']])
            self.assertNotIn('CODEX-REVIEW-DATA', json.dumps(context))
            full = server.call('read_context', {**base, 'files': ['main.tex']})['context']
            self.assertEqual(full['sources']['main.tex'][0]['text'], self.review().read('main.tex'))
            self.assertIn('保留实验数值', '\n'.join(b['text'] for b in full['author_comments']['global']['main.tex']))
        self.assertEqual(before, {f: (self.root / f).read_bytes() for f in before})
        with self.assertRaisesRegex(ValueError, 'Unknown review ID'):
            server.call('read_context', {**base, 'ids': ['missing']})
        with self.assertRaisesRegex(ValueError, 'arrays'):
            server.call('read_context', {**base, 'ids': first})
        with self.assertRaises(ValueError):
            server.call('read_context', {**base, 'files': ['../escape.tex']})

    def test_rules_are_loaded_by_module_and_acknowledgement_not_server_session(self):
        server = self.server()
        init = server.message({'jsonrpc':'2.0', 'id':1, 'method':'initialize',
                               'params':{'protocolVersion':'2025-03-26'}})['result']
        self.assertIn('get_instructions core', init['instructions'])
        packet = server.message({'jsonrpc':'2.0', 'id':2, 'method':'tools/call',
                                 'params':{'name':'get_instructions', 'arguments':{}}})['result']
        self.assertFalse(packet['isError'])
        first = packet['structuredContent']
        self.assertIn('三方案', first['protocol'])
        for rule in ('sources 仅供上下文，不扩大修改授权', 'prepare_block 的 apply=false 预览核对边界',
                     '独立段落新增使用安全 slot', '句中插入保留原句和所属块',
                     '完整花括号组、环境和宏参数边界', 'existing 的精确编号和版本', '写入候选不等于作者接收',
                     '独立候选保留各自编号、A/B/C、批注、决定和依赖', '预览失败如实报告范围并保留旧 PDF'):
            self.assertIn(rule, first['protocol'])
        self.assertNotIn('## Experiments', first['protocol'])
        expanded = server.call('get_instructions', {'modules': ['experiments'], 'known_rules': first['rules_receipt']})
        self.assertIn('## Experiments', expanded['protocol'])
        self.assertNotIn('## 候选生成', expanded['protocol'])
        self.assertEqual(server.call('get_instructions', {'modules': ['experiments'], 'known_rules': expanded['rules_receipt']})['protocol'], '')
        upgraded = server.call('get_instructions', {'modules': ['response'], 'known_rules': {'version': 'old', 'modules': ['core', 'response']}})
        self.assertIn('## 回复信', upgraded['protocol'])
        self.assertIn('## 候选生成', upgraded['protocol'])
        self.assertIn('独立段落新增使用安全 slot', upgraded['protocol'])
        fresh = server.call('get_instructions', {})
        self.assertEqual(fresh, first, 'another caller never inherits a hidden already-read flag')
        writing = server.call('get_instructions', {'modules': ['writing', 'questions']})
        self.assertIn('CODEX-PARAGRAPH-PLAN', writing['protocol'])
        self.assertNotIn('先读取工具帮助', writing['protocol'])
        self.assertEqual(writing['protocol'].count('独立段落新增使用安全 slot'), 1)
        feedback = server.call('get_instructions', {'modules':['feedback'], 'known_rules':first['rules_receipt']})
        self.assertIn('## 返修批注与 SKILL 诊断', feedback['protocol'])
        self.assertNotIn('独立段落新增使用安全 slot', feedback['protocol'])

    def test_scoped_context_keeps_crlf_boundaries_and_detects_source_changes_during_read(self):
        main = self.root / 'main.tex'
        text = main.read_text(encoding='utf-8').replace('The model is strong and fast.',
            'Extra earlier paragraph.\n\nThe model is strong and fast.\n\nExtra later paragraph.')
        main.write_bytes(text.replace('\n', '\r\n').encode('utf-8'))
        id_ = self.propose_fixture()
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex', 'ids': [id_]}
        data = server.call('read_context', base)['context']
        span = data['sources']['main.tex'][0]
        self.assertEqual(span['text'], 'Extra earlier paragraph.\r\n\r\nThe model is strong and fast.\r\n\r\nExtra later paragraph.')
        read = __import__('source_review').Review.read
        changed = False
        def race(review, file):
            nonlocal changed
            value = read(review, file)
            if file == 'main.tex' and not changed:
                changed = True
                main.write_bytes(main.read_bytes() + b'% concurrent author note\r\n')
            return value
        with patch('mcp_server.Review.read', race):
            failure = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'read_context', 'arguments': base}})['result']
        self.assertTrue(failure['isError'])
        self.assertEqual(failure['structuredContent']['code'], 'context_changed')

    def propose_fixture(self):
        return self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
            'options': [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                        for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]})['id']

    def test_question_failure_has_specific_recovery_and_never_changes_state(self):
        id_ = self.propose_fixture()
        server = self.server()
        raw = self.review().raw
        args = {'project': str(self.root), 'state': 'reply.tex', 'id': id_,
                'version': self.review().state['edits'][id_]['versions'][-1], 'expected_sha256': digest(raw),
                'questions': [{'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Not a real quote.'}]}
        result = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'link_questions', 'arguments': args}})['result']
        self.assertTrue(result['isError'])
        self.assertEqual(result['structuredContent']['code'], 'question_quote_invalid')
        self.assertEqual(result['structuredContent']['recovery']['files'], ['reply.tex'])
        self.assertEqual(self.review().raw, raw)

    def test_feedback_groups_option_notes_once_per_generation_and_scopes_ids(self):
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        id_ = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'options': options})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        for option in 'AB':
            self.apply('feedback', {'id': id_, 'version': version, 'side': 'candidate', 'option': option,
                'start': 0, 'end': 3, 'quote': 'The', 'text': '要求 ' + option, 'purpose':'personal' if option == 'B' else 'revision'})
        legacy = self.review()
        del legacy.state['edits'][id_]['requests'][0]['purpose']
        legacy.persist({}, digest(legacy.raw))
        self.apply('propose_options', {'options': [{**o, 'after': o['after'].replace('.', ' here.')} for o in options]}, id_, version)
        new_version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id': id_, 'version': new_version, 'side': 'candidate', 'option': 'C',
            'start': 0, 'end': 3, 'quote': 'The', 'text': '新要求'})
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        packet = server.call('read_feedback', {**base, 'ids': [id_]})
        self.assertNotIn('feedback_skill_protocol', packet)
        self.assertNotIn('personal_prompts', packet)
        self.assertNotIn('paper_background', packet)
        narrow = server.call('read_context', {**base, 'ids':[id_]})
        self.assertNotIn('protocol', narrow)
        self.assertNotIn('personal_prompts', narrow)
        self.assertNotIn('paper_background', narrow)
        self.assertIn(id_, narrow['context']['items'])
        self.assertEqual(server.call('read_context', base)['context']['items'], {})
        groups = packet['items']
        self.assertEqual(len(groups), 2)
        self.assertEqual(groups[0]['options'], options)
        self.assertEqual([n['option'] for n in groups[0]['requests']], ['A', 'B'])
        self.assertEqual([n['purpose'] for n in groups[0]['requests']], ['revision', 'personal'])
        self.assertEqual(groups[0]['current_version'], new_version)
        self.assertEqual(groups[1]['requests'][0]['quote'], 'The')
        selected = [{'id':id_, 'version':version, 'request':groups[0]['requests'][1]['id']},
                    {'id':id_, 'version':new_version, 'request':groups[1]['requests'][0]['id']}]
        scoped = server.call('read_feedback', {**base, 'notes':selected})
        self.assertEqual([[n['text'] for n in group['requests']] for group in scoped['items']], [['要求 B'], ['新要求']])
        self.assertEqual(scoped['items'][0]['version'],version)
        no_notes = server.call('read_context', {**base, 'ids':[id_], 'include_feedback':False})
        self.assertNotIn('requests',no_notes['context']['items'][id_])
        with self.assertRaises(Conflict):
            server.call('read_feedback', {**base, 'notes':[{'id':id_, 'version':version, 'request':'missing'}]})
        empty = server.call('read_feedback', {**base, 'ids': []})
        self.assertEqual(empty['items'], [])
        self.assertNotIn('feedback_skill_protocol', empty)

    def test_verbatim_lines_are_not_author_comments(self):
        source='\\documentclass{article}\n\\begin{document}\n\\begin{verbatim}\n% Example only.\n\\end{verbatim}\n% Actual author note.\nPassage.\n\\end{document}\n'
        (self.root/'examples.tex').write_text(source,encoding='utf-8')
        packet=self.server().call('read_context',{'project':str(self.root),'state':'reply.tex','scopes':[{'file':'examples.tex','quote':'Passage.'}]})
        comments=json.dumps(packet['context']['author_comments'],ensure_ascii=False)
        self.assertIn('Actual author note.',comments);self.assertNotIn('Example only.',comments)

    def test_active_section_catalog_and_physical_reference_offsets(self):
        from ai_context import section_catalog, section_span
        from reference_context import read_references, read_usages
        from source_review import body
        state = '% CODEX-REVIEW-STATE-BEGIN\n% private state\n% CODEX-REVIEW-STATE-END\n'
        source = ('\\documentclass{article}\n\\begin{document}\n' + state +
                  '\\let\\savedsection\\section\n\\newcommand{\\example}{\\section{Hidden}}\n'
                  '\\NewDocumentCommand{\\exampletwo}{m}{\\section{Hidden again}}\n'
                  '\\begin{comment}\n\\section{Ignored}\n\\cite{ignored}\n\\end{comment}\n'
                  '{\\section{Grouped}\nGroup text.}\n\\section{Last}\n'
                  'Final text \\cite{visible} \\label{here}.\n\\end{document}\nAfter document.\n')
        (self.root/'main.tex').write_text(source, encoding='utf-8', newline='')
        catalog=section_catalog(source)
        self.assertEqual([x['section'] for x in catalog], [r'\section{Grouped}', r'\section{Last}'])
        self.assertEqual(catalog[0]['line'], source[:source.index(r'\section{Grouped}')].count('\n')+1)
        clean=body(source); start,end=section_span(clean,r'\section{Last}')
        self.assertEqual(clean[end:end+len(r'\end{document}')],r'\end{document}')
        label=read_references(self.root,[{'kind':'label','key':'here','files':['main.tex']}])[0]['matches'][0]
        self.assertEqual(source[label['match_start']:label['match_end']],r'\label{here}')
        self.assertNotIn('private state', label['text'])
        self.assertFalse(read_usages(self.root,'citation','ignored',['main.tex'])['matches'])
        self.assertEqual(len(read_usages(self.root,'citation','visible',['main.tex'])['matches']),1)

    def test_terminators_inside_macro_definitions_and_aliases_are_not_executed(self):
        from ai_context import section_span
        from reference_context import tex_hits
        source = ('\\newcommand{\\stopreading}{\\endinput}\n'
                  '\\let\\stopalias=\\endinput\n'
                  '\\newcommand{\\singlestop}\\endinput\n'
                  '\\newcommand{\\wanted}{OK}\n'
                  '\\endinput\n\\newcommand{\\late}{NO}\n')
        self.assertEqual(len(list(tex_hits(source, 'macro', r'\wanted'))), 1)
        self.assertEqual(list(tex_hits(source, 'macro', r'\late')), [])
        text = ('\\section{Last}\n\\newcommand{\\finishdoc}{\\end{document}}\n'
                '\\let\\finishalias=\\end\nVisible after definition.\n\\end{document}\nAfter.\n')
        start, end = section_span(text, r'\section{Last}')
        self.assertEqual(text[start:end], text[:text.rindex(r'\end{document}')])

    def test_literal_evidence_and_reference_source_boundaries(self):
        from reference_context import read_evidence_scopes, read_references
        text = 'Ordinary mention: % CODEX-REVIEW-STATE-BEGIN is explanatory.\nSelected evidence.\n'
        (self.root/'evidence.txt').write_text(text, encoding='utf-8', newline='')
        start=text.index('Selected evidence.')
        evidence=read_evidence_scopes(self.root,[{'file':'evidence.txt','start':start,'end':start+len('Selected evidence.')}])
        self.assertEqual(evidence[0]['quote'],'Selected evidence.')
        definitions='\\newcommand{\\First}\\LaTeX\n\\label{fig:% note\nkey}\n\\endinput\n\\newcommand{\\Example}{ignored}\n'
        (self.root/'definitions.sty').write_text(definitions, encoding='utf-8', newline='')
        requests=[{'kind':'macro','key':r'\First','files':['definitions.sty']},
                  {'kind':'macro','key':r'\Example','files':['definitions.sty']},
                  {'kind':'label','key':'fig:key','files':['definitions.sty']}]
        rows=read_references(self.root,requests)
        self.assertEqual([r['status'] for r in rows],['found','missing','found'])
        self.assertEqual(rows[0]['matches'][0]['text'],r'\newcommand{\First}\LaTeX')
        hit=rows[2]['matches'][0]
        self.assertEqual(definitions[hit['match_start']:hit['match_end']],'\\label{fig:% note\nkey}')

    def test_explicit_reference_usages_skip_comments_and_verbatim(self):
        source='\\citep[see]{one, two}\n% \\cite{two}\n\\begin{verbatim}\n\\cite{two}\n\\end{verbatim}\n\\cref{fig:a,fig:b}\n'
        (self.root/'uses.tex').write_text(source,encoding='utf-8')
        server=self.server()
        citations=server.call('find_reference_usages',{'project':str(self.root),'kind':'citation','key':'two','files':['uses.tex']})
        self.assertEqual([(hit['file'],hit['line'],hit['command']) for hit in citations['matches']],[('uses.tex',1,r'\citep[see]{one, two}')])
        labels=server.call('find_reference_usages',{'project':str(self.root),'kind':'label','key':'fig:b','files':['uses.tex']})
        self.assertEqual(len(labels['matches']),1);self.assertEqual(labels['matches'][0]['command'],r'\cref{fig:a,fig:b}')

    def test_usage_offsets_include_embedded_state_and_commented_multikey(self):
        source = (self.root/'reply.tex').read_text(encoding='utf-8') + '\nNormal nearby text.\n\\cite{one,% comment\n two}\n\\cref{fig:a,% comment\n fig:b}\nNormal trailing text.\n'
        (self.root/'usage-state.tex').write_text(source, encoding='utf-8')
        source = (self.root/'usage-state.tex').read_bytes().decode('utf-8')
        for kind,key in [('citation','two'),('label','fig:b')]:
            hit=self.server().call('find_reference_usages',{'project':str(self.root),'kind':kind,'key':key,'files':['usage-state.tex']})['matches'][0]
            self.assertEqual(source[hit['start']:hit['end']],hit['command'])
            self.assertEqual(hit['line'],source.count('\n',0,hit['start'])+1)
            self.assertNotIn('CODEX-REVIEW-',hit['context'])
            self.assertIn('Normal nearby text.',hit['context'])
            self.assertIn('Normal trailing text.',hit['context'])

    def test_question_scope_distinguishes_generated_link_from_original_comment(self):
        question={'id':'Q1','file':'reply.tex','quote':'Thank you.'}
        path=self.root/'reply.tex'
        path.write_text(path.read_text(encoding='utf-8')+'\n% CODEX-QUESTION {"quote":"Thank you."}\n',encoding='utf-8')
        id_=self.apply('propose_options',{'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.',
            'options':[{'label':x,'after':'Candidate '+x+'.','reason':x} for x in 'ABC'],'questions':[question]})['id']
        base={'project':str(self.root),'state':'reply.tex'}
        scope={'file':'reply.tex','quote':'Thank you.','question_id':'Q1'}
        first=self.server().call('read_context',{**base,'ids':[id_],'scopes':[scope]})['context']['selections'][0]
        single=self.server().call('read_review_question',{**base,'question':question})['context']['selections'][0]
        self.assertEqual(first,single)
        self.assertEqual(first['start'],self.review().read('reply.tex').index('Thank you.'))
        with self.assertRaises(Conflict):
            self.server().call('read_context',{**base,'scopes':[{'file':'reply.tex','quote':'Thank you.'}]})
        (self.root/'author-comment.tex').write_text('% Author selected comment.\n% CODEX-QUESTION {"quote":"Author selected comment."}\n',encoding='utf-8')
        selected=self.server().call('read_context',{**base,'scopes':[{'file':'author-comment.tex','quote':'Author selected comment.','question_id':'Q2'}]})['context']['selections'][0]
        self.assertEqual(selected['start'],2)
        ordinary=self.server().call('read_context',{**base,'scopes':[{'file':'author-comment.tex','quote':'Author selected comment.','left':'% '}]})['context']['selections'][0]
        self.assertEqual(ordinary['start'],2)

    def test_ordered_materials_and_reusable_duplicate_section_selectors(self):
        path=self.root/'main.tex';path.write_text(path.read_text(encoding='utf-8')+'\n\\section{Repeat}\nFirst.\n\\section{Repeat}\nSecond.\n\\subsection{Child}\nChild text.\n',encoding='utf-8')
        (self.root/'one.csv').write_text('First evidence',encoding='utf-8')
        (self.root/'two.bib').write_text('@article{key, title={Test}}',encoding='utf-8')
        server=self.server();base={'project':str(self.root),'state':'reply.tex'}
        choices=server.call('list_sections',{**base,'file':'main.tex'})['sections']
        matches=[item for item in choices if item['section']==r'\section{Repeat}'];self.assertEqual(len(matches),2)
        scope={**matches[1]['selector'], 'include_subsections':False}
        request={**base,'ids':[],'scopes':[scope], 'evidence_scopes':[{'file':'one.csv','start':0,'end':5,'quote':'First'},{'file':'two.bib','start':0,'end':8,'quote':'@article'}],
                 'material_order':[{'kind':'evidence_scopes','index':1},{'kind':'scopes','index':1},{'kind':'evidence_scopes','index':2}]}
        result=server.call('read_context',request);ordered=result['ordered_materials']
        self.assertEqual([item['file'] for item in ordered],['one.csv','main.tex','two.bib'])
        self.assertEqual(ordered[0]['quote'],'First');self.assertIn('Second.',ordered[1]['text']);self.assertNotIn('Child text.',ordered[1]['text'])
        with self.assertRaises(Conflict):server.call('read_context',{**request,'material_order':request['material_order'][:2]})

    def test_question_directory_and_retained_candidate_are_read_only(self):
        question = {'id':'Q1', 'file':'reply.tex', 'quote':'Thank you.'}
        options = [{'label':label, 'after':'Changed '+label+'.', 'reason':label} for label in 'ABC']
        id_ = self.apply('propose_options', {'file':'main.tex', 'kind':'manuscript',
            'before':'The model is strong and fast.', 'options':options, 'questions':[question]})['id']
        version = self.review().state['edits'][id_]['versions'][-1]
        server = self.server(); base = {'project':str(self.root), 'state':'reply.tex'}
        before = self.review().raw
        row = next(x for x in server.call('list_review_questions', base)['questions'] if x['question'] == question)
        self.assertEqual(row['entries'][0]['id'], id_)
        selected = server.call('read_review_question', {**base, 'question':question})
        self.assertIn(id_, selected['pending_ids'])
        self.assertEqual(selected['context']['questions']['q1'], question)
        old = server.call('read_candidate_version', {**base, 'id':id_, 'version':version})
        self.assertTrue(old['retained']); self.assertEqual(old['options'], options)
        self.assertFalse(server.call('read_candidate_version', {**base, 'id':id_, 'version':'not-retained'})['retained'])
        self.assertEqual(self.review().raw, before)

    def test_batch_saves_ordered_successes_stops_on_failure_and_resumes_remaining_only(self):
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        def operation(before):
            return {'operation': 'propose_options', 'spec': {'file': 'main.tex', 'kind': 'manuscript', 'before': before, 'options': options}}
        source = (self.root / 'main.tex').read_bytes()
        operations = [operation('Unchanged context before.'), operation('Missing source.'), operation('Unchanged context after.')]
        reply = server.message({'id': 1, 'method': 'tools/call', 'params': {'name': 'submit_options',
            'arguments': {**base, 'expected_sha256': digest(self.review().raw), 'operations': operations}}})['result']
        self.assertTrue(reply['isError'])
        result = reply['structuredContent']
        self.assertEqual(result['failed_index'], 1)
        self.assertEqual(result['not_attempted_indices'], [2])
        self.assertEqual([r['id'] for r in result['results']], ['1'])
        self.assertEqual(result['sha256'], digest(self.review().raw))
        self.assertEqual(result['error']['code'], 'source_changed')
        self.assertEqual(set(self.review().state['edits']), {'1'})
        operations[1] = operation('The model is strong and fast.')
        saved = server.call('submit_options', {**base, 'expected_sha256': result['sha256'], 'operations': operations[1:]})
        self.assertTrue(saved['complete'])
        self.assertEqual([r['id'] for r in saved['results']], ['2', '3'])
        rework = {'operation': 'rework_options', 'id': '2', 'version': saved['results'][0]['version'],
                  'spec': {'options': [{**o, 'after': o['after'].replace('.', ' here.')} for o in options]}}
        revised = server.call('submit_options', {**base, 'expected_sha256': saved['sha256'], 'operations': [rework]})
        self.assertTrue(revised['complete'])
        self.assertEqual(revised['results'][0]['id'], '2')
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        self.assertTrue(all(e['status'] in ('pending', 'rework') for e in self.review().state['edits'].values()))

    def test_batch_keeps_concurrent_write_guard_and_returns_scoped_recovery(self):
        server = self.server()
        base = {'project': str(self.root), 'state': 'reply.tex'}
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': word}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        operations = [{'operation': 'propose_options', 'spec': {'file': 'main.tex', 'kind': 'manuscript',
            'before': before, 'options': options}} for before in ['Unchanged context before.', 'Unchanged context after.']]
        original_call = server.call
        def concurrent(name, args):
            value = original_call(name, args)
            if name == 'propose_options' and value['id'] == '1':
                self.apply('feedback', {'id': '1', 'version': value['version'], 'side': 'original',
                    'start': 0, 'end': 0, 'quote': '', 'text': '作者同时新增的批注'})
            return value
        with patch.object(server, 'call', side_effect=concurrent):
            result = server.call('submit_options', {**base, 'expected_sha256': digest(self.review().raw), 'operations': operations})
        self.assertFalse(result['complete'])
        self.assertEqual(result['error']['code'], 'state_changed')
        self.assertEqual(result['error']['recovery']['files'], ['main.tex'])
        self.assertEqual(self.review().state['edits']['1']['requests'][0]['text'], '作者同时新增的批注')
        self.assertEqual(set(self.review().state['edits']), {'1'})
        args = {**base, 'id': '1', 'version': 'stale', 'expected_sha256': digest(self.review().raw), 'spec': {'options': options}}
        failure = server.message({'id': 2, 'method': 'tools/call', 'params': {'name': 'rework_options', 'arguments': args}})['result']['structuredContent']
        self.assertEqual(failure['code'], 'candidate_changed')
        self.assertEqual(failure['recovery']['ids'], ['1'])
        raw = self.review().raw
        with self.review().writer_lock():
            locked = server.call('submit_options', {**base, 'expected_sha256': digest(raw), 'operations': operations})
        self.assertFalse(locked['complete'])
        self.assertEqual(locked['results'], [])
        self.assertEqual(self.review().raw, raw)
