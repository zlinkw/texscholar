"""Git-independent review tests; fixtures are retained for inspection."""
from pathlib import Path
import json
import os
import subprocess
import tempfile
import unittest
import sys

from source_review import Review, body, digest, Conflict

ROOT = Path(os.environ['SOURCE_REVIEW_FIXTURES']); ROOT.mkdir(parents=True, exist_ok=True)


class WriterLockErrors(unittest.TestCase):
    def test_acquire_distinguishes_contention_from_io_errors(self):
        import errno
        from unittest.mock import patch
        from source_review import writer_lock_at
        parent = Path(tempfile.mkdtemp(dir=ROOT)) / '.codex-review'
        module, method = ('msvcrt', 'locking') if os.name == 'nt' else ('fcntl', 'flock')
        for code in (errno.EBADF, errno.EIO):
            with patch(f'{module}.{method}', side_effect=OSError(code, 'fixture lock failure')):
                with self.assertRaises(OSError) as failure:
                    with writer_lock_at(parent): pass
            self.assertEqual(failure.exception.errno, code)
        with patch(f'{module}.{method}', side_effect=OSError(errno.EACCES, 'fixture contention')):
            with self.assertRaisesRegex(Conflict, '另一个审核写入'):
                with writer_lock_at(parent): pass


class NativeReview(unittest.TestCase):
    def test_backup_proofs_retain_only_versions_needed_by_current_state(self):
        from auto_backup import saved_proofs
        old = {'commit':'old', 'review':{'session':'batch', 'accepted':{'1':'v1'},
               'sources':{'main.tex':{'blob':'old-blob'}},
               'history':{'2':{'v0':{'commit':'older'},'v1':{'commit':'old'}},'3':{'v1':{'commit':'old'}}}}}
        current = {'session':'batch', 'accepted':{'4':'v2'}, 'sources':{}, 'retained':{'1':'v1','2':'v1','4':'v2'}}
        proof = saved_proofs(old, current, 'new', True)
        self.assertEqual(set(proof['history']), {'1','2','4'})
        self.assertEqual(list(proof['history']['2']), ['v1'])
        self.assertEqual(proof['history']['1']['v1']['sources']['main.tex']['blob'], 'old-blob')
        self.assertEqual(proof['history']['4']['v2']['commit'], 'new')
        self.assertNotIn('retained', proof)
        self.assertEqual(set(saved_proofs(old, current, 'new', False)['history']), {'4'})

    def test_finished_history_rolls_at_twenty_and_preserves_live_dependencies(self):
        import copy
        id_ = self.proposal()
        state = dict(self.review().state, schema=3)
        template = state['edits'][id_]
        state['edits'] = {str(i): copy.deepcopy(template) for i in range(1, 27)}
        state['next'] = [27, 1]
        for edit in state['edits'].values():
            edit['status'] = 'rejected'
        state['edits']['26']['status'] = 'pending'
        state['edits']['26']['deps'] = ['1']
        state['edits']['1']['deps'] = ['2']
        state['edits']['3']['requests'] = [{'id':'held', 'version':template['versions'][-1], 'held':True, 'status':'open'}]
        state['edits']['4']['status'] = 'accepted'  # Unbacked result remains recoverable.
        state['rounds'][-1]['ids'] = list(state['edits'])
        state['blocks'] = {}
        state['auto_backup_projection_frozen'] = True
        state['auto_backup_items'] = {'5': template['versions'][-1]}
        self.install_sidecar(state)
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        sources = {name: (self.root / name).read_bytes() for name in ('main.tex','reply.tex')}
        objects = set(r.object_root.iterdir())
        _, result = r.trim_history()
        self.assertEqual(result['removed_ids'], ['5'])
        self.assertEqual(r.state['auto_backup_items'], {'5': template['versions'][-1]})
        self.assertEqual(r.state['recent_decisions'], [str(i) for i in range(6, 26)])
        self.assertEqual(r.state['next'], [27, 1])
        r.persist({}, digest(r.raw))
        self.assertEqual(set(r.object_root.iterdir()), objects)
        self.assertEqual({name: (self.root / name).read_bytes() for name in sources}, sources)
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        r.state['edits']['26']['status'] = 'rejected'
        r.state['edits']['26']['deps'] = []
        r.state['recent_decisions'] = r.state['recent_decisions'][1:] + ['26']
        r.state['edits']['3']['requests'] = []
        r.state['edits']['4']['published_version'] = template['versions'][-1]
        r.persist({}, digest(r.raw))
        saved = Review(self.root, '.codex-review/state.json', 'missing-git')
        self.assertEqual(set(saved.state['edits']), {str(i) for i in range(7, 27)})
        self.assertEqual(saved.trim_history()[1]['changed'], False)

    def test_completed_question_cards_do_not_relocate_accepted_prose(self):
        import copy
        from unittest.mock import patch
        id_ = self.proposal()
        state = dict(self.review().state, schema=3)
        question = {'id':'R1-Q1','file':'reply.tex','quote':'Thank you.'}
        template = state['edits'][id_]
        state['edits'] = {str(i): dict(copy.deepcopy(template), status='rejected') for i in range(1, 23)}
        state['edits']['1'].update(kind='response',status='accepted',questions=[question],published_version=template['versions'][-1])
        state['edits']['2'].update(status='accepted',questions=[question],published_version=template['versions'][-1])
        state['blocks'] = {'registered': {'questions':[question], 'response_dependencies':['2']}}
        state['next'] = [23, 1]
        state['rounds'][-1]['ids'] = list(state['edits'])
        self.install_sidecar(state)
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        result = r.trim_history()[1]
        self.assertNotIn('1', r.state['edits'])
        self.assertEqual(result['unlinked_questions'], [question])
        self.assertEqual(r.state['blocks']['registered']['questions'], [])
        self.assertNotIn('response_dependencies', r.state['blocks']['registered'])
        with patch.object(r, 'locate_edit', side_effect=AssertionError('closed prose was relocated')):
            cards = r.cards()
        self.assertEqual(cards['question_stages'], [])
        self.assertEqual(cards['cards'], {})

    def test_question_link_stays_until_both_sides_finish_and_only_finished_link_is_removed(self):
        import copy
        id_ = self.proposal()
        r = self.review()
        q = {'id':'Q1', 'file':'reply.tex', 'quote':'Thank you.'}
        q2 = dict(q, id='Q2')
        template = r.state['edits'][id_]
        r.state['edits'] = {
            '1':dict(copy.deepcopy(template),status='accepted',questions=[q,q2]),
            'a':dict(copy.deepcopy(template),kind='response',status='pending',questions=[q]),
            'b':dict(copy.deepcopy(template),kind='response',status='pending',questions=[q2])}
        r.state['blocks'] = {'registered':{'questions':[q,q2], 'response_dependencies':['1']}}
        self.assertFalse(r.trim_history()[1]['changed'])
        r.state['edits']['a']['status'] = 'accepted'
        self.assertEqual(r.trim_history()[1]['unlinked_questions'], [q])
        self.assertEqual(r.state['edits']['1']['questions'], [q2])
        self.assertEqual(r.state['blocks']['registered']['questions'], [q2])
        self.assertEqual(r.state['edits']['b']['questions'], [q2])
        self.assertEqual(r.state['edits']['a']['questions'], [])
        r.state['edits']['c'] = dict(copy.deepcopy(template), kind='response', status='accepted', questions=[dict(q,id='response-only')])
        self.assertEqual(r.trim_history()[1]['unlinked_questions'], [dict(q,id='response-only')])
        self.assertEqual(r.state['edits']['c']['questions'], [])

    def test_decision_preparation_and_cards_do_not_hold_the_source_writer(self):
        import io
        from unittest.mock import patch
        import source_review
        from source_review import WriterBusy
        id_=self.proposal();r=self.review();version=r.state['edits'][id_]['versions'][-1]
        original_decide, original_persist, original_cards=Review.decide,Review.persist,Review.cards
        original_store=source_review.store_file_snapshot
        stages=[]
        def decide(review,*args,**kwargs):
            with review.writer_lock(): stages.append('prepare')
            before=set(review.object_root.iterdir())
            result=original_decide(review,*args,**kwargs)
            self.assertEqual(set(review.object_root.iterdir()),before)
            self.assertTrue(review._prepared_snapshots)
            return result
        def store(root,files):
            with self.assertRaises(WriterBusy):
                with r.writer_lock(): pass
            return original_store(root,files)
        def persist(review,*args,**kwargs):
            with self.assertRaises(WriterBusy):
                with review.writer_lock(): pass
            stages.append('write')
            return original_persist(review,*args,**kwargs)
        def cards(review,*args,**kwargs):
            with review.writer_lock(): stages.append('cards')
            return original_cards(review,*args,**kwargs)
        argv=['source_review.py','--project',str(self.root),'--state','reply.tex','--git','missing-git','--apply','--expect',digest(r.raw),
              'decide','--accept',id_,'--version',version,'--return-cards']
        output=io.StringIO()
        with patch.object(sys,'argv',argv),patch.object(sys,'stdin',io.StringIO('{}')),patch.object(sys,'stdout',output), \
                patch.object(Review,'decide',decide),patch.object(Review,'persist',persist),patch.object(Review,'cards',cards), \
                patch.object(source_review,'store_file_snapshot',store):
            source_review.main()
        result=json.loads(output.getvalue())
        self.assertEqual(stages,['prepare','write','cards'])
        self.assertEqual(result['accepted'],[id_])
        self.assertEqual(result['saved_sources']['main.tex'],digest((self.root/'main.tex').read_bytes().decode('utf-8-sig').encode('utf-8')))

    def test_response_eol_for_new_and_stored_candidates_and_projections(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        from review_host_client import HostError
        self.install_sidecar(dict(self.review().state, schema=3))
        owner = self.root / 'reply.tex'; owner.write_bytes(owner.read_bytes().replace(b'\r\n', b'\n'))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        def apply(method, *args):
            r = review(); changed, result = getattr(r, method)(*args); r.persist(changed, digest(r.raw)); return result
        r = review(); text = r.read('reply.tex'); start = text.index('Thank you.'); end = text.index('\n', start) + 1
        block = apply('prepare_block', {'file':'reply.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                        'source_revision':r.source_digest(text)})['block_id']
        apply('begin', 'eol-fixture', ['main.tex', 'reply.tex'])
        item = apply('propose', {'file':'reply.tex', 'kind':'response', 'block_id':block, 'before':'Thank you.',
                                 'after':'First line.\r\nSecond line.'})['id']
        r = review(); edit = r.state['edits'][item]
        # Model an immutable candidate saved by the previous version, without replacing its identity at acceptance.
        span = r.payload(edit); span['after'] = 'First line.\r\nSecond line.'
        old = r.snapshot({'span.json':json.dumps(span, ensure_ascii=False).encode('utf8'),
                          'original.tex':b'Thank you.', 'candidate.tex':span['after'].encode('utf8')}, 'fictional old candidate')
        edit['versions'][-1] = old; edit['anchor']['version'] = old; r.persist({}, digest(r.raw))
        js = r'''const fs=require('fs'); const {applyTransaction}=require(process.argv[1]);
const [root,sha,commit]=process.argv.slice(2); const uri=p=>({scheme:'file',fsPath:p});
const vscode={Uri:{file:uri},EndOfLine:{CRLF:2},workspace:{isTrusted:true,textDocuments:[],
getWorkspaceFolder:()=>({uri:uri(root)}),openTextDocument:async u=>({uri:u,isDirty:false,version:1,
eol:fs.readFileSync(u.fsPath,'utf8').includes('\r\n')?2:1,getText:()=>fs.readFileSync(u.fsPath,'utf8')})}};
const registry={check:async()=>{throw Error('PRECHECK_OK')},state:()=>({eligible:true,generation:1})};
applyTransaction(vscode,registry,root,1,sha,commit).then(()=>process.exit(3),e=>{if(e.message==='PRECHECK_OK')process.exit(0);console.error(e.message);process.exit(1)});'''
        real_apply = FakeHostSession.apply
        def checked(host, state_sha, commit, final_raw, recover=False):
            run = subprocess.run(['node', '-e', js, str(Path(__file__).with_name('review_host_transaction.js')),
                                  str(host.root), state_sha, commit], capture_output=True, text=True, encoding='utf8')
            if run.returncode: raise HostError(run.stderr.strip())
            return real_apply(host, state_sha, commit, final_raw, recover)
        import contextlib, io, source_review
        args = ['source_review.py', '--project', str(self.root), '--state', '.codex-review/state.json',
                '--git', 'missing-git', '--apply', '--expect', digest(review().raw), 'decide', '--accept', item, '--version', old]
        with patch.object(FakeHostSession, 'apply', checked), patch.object(sys, 'argv', args), contextlib.redirect_stdout(io.StringIO()):
            source_review.main()
        r = review(); edit = r.state['edits'][item]; actual = r.read('reply.tex')
        self.assertEqual(edit['versions'][-1], old)
        self.assertEqual(r.payload(edit)['after'], 'First line.\nSecond line.')
        a, b = r.locate_edit(actual, edit); self.assertEqual(actual[a:b], r.payload(edit)['after'])
        self.assertEqual(r.contents(r.state['accepted'], 'reply.tex'), actual)
        self.assertIn('First line.\nSecond line.', r.contents(r.state['auto_backup_projection'], 'reply.tex'))
        self.assertNotIn('\r', actual)

    def test_new_response_candidate_uses_lf_source(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        owner = self.root / 'reply.tex'; owner.write_bytes(owner.read_bytes().replace(b'\r\n', b'\n'))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('reply.tex'); start = text.index('Thank you.'); end = text.index('\n', start) + 1
        changed, block = r.prepare_block({'file':'reply.tex', 'kind':'paragraph', 'start':start, 'end':end, 'source_revision':r.source_digest(text)}); r.persist(changed, digest(r.raw))
        r = review(); changed, item = r.propose({'file':'reply.tex', 'kind':'response', 'block_id':block['block_id'], 'before':'Thank you.', 'after':'First line.\r\nSecond line.'}); r.persist(changed, digest(r.raw))
        r = review(); self.assertEqual(r.payload(r.state['edits'][item['id']])['after'], 'First line.\nSecond line.')

    def test_batch_normalizes_old_selected_options_for_each_target(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        reply = self.root / 'reply.tex'; reply.write_bytes(reply.read_bytes().replace(b'\r\n', b'\n'))
        main = self.root / 'main.tex'; main.write_bytes(main.read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n'))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        def apply(method, *args):
            r=review(); changed,result=getattr(r,method)(*args); r.persist(changed,digest(r.raw)); return result
        blocks=[]
        for file, kind, before in [('reply.tex','response','Thank you.'),('main.tex','manuscript','The model is strong and fast.')]:
            r=review(); text=r.read(file); start=text.index(before); end=text.index('\n',start)+1
            blocks.append(apply('prepare_block', {'file':file,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id'])
        apply('begin','eol-batch',['main.tex','reply.tex'])
        ids=[]; versions={}
        for (file,kind,before),block in zip([('reply.tex','response','Thank you.'),('main.tex','manuscript','The model is strong and fast.')],blocks):
            options=[{'label':label,'after':f'{label} first.\n{label} second.','reason':label} for label in 'ABC']
            id_=apply('propose',{'file':file,'kind':kind,'block_id':block,'before':before,'options':options})['id']
            r=review(); edit=r.state['edits'][id_]; span=r.payload(edit)
            # Old candidates may have the opposite convention to the target file.
            ending='\r\n' if file=='reply.tex' else '\n'
            for opt in span['options']: opt['after']=opt['after'].replace('\r\n','\n').replace('\n',ending)
            span['after']=span['options'][0]['after']
            version=r.snapshot({'span.json':json.dumps(span,ensure_ascii=False).encode('utf8'), 'original.tex':before.encode('utf8'), 'candidate.tex':span['after'].encode('utf8')},'fictional old options')
            edit['versions'][-1]=version; edit['anchor']['version']=version; r.persist({},digest(r.raw)); ids.append(id_); versions[id_]=version
        apply('decide',ids,[],versions,{id_:'B' for id_ in ids})
        r=review()
        for id_,file,ending in zip(ids,['reply.tex','main.tex'],['\n','\r\n']):
            edit=r.state['edits'][id_]; text=r.read(file); expected='B first.'+ending+'B second.'
            self.assertEqual(r.payload(edit)['after'],expected); a,b=r.locate_edit(text,edit); self.assertEqual(text[a:b],expected)
            self.assertEqual(r.contents(r.state['accepted'],file),text)
            self.assertIn(expected,r.contents(r.state['auto_backup_projection'],file))
            self.assertEqual(edit['accepted_option'],'B'); self.assertEqual(edit['versions'][-1],versions[id_])
            self.assertEqual(r.inspect(id_)['candidate'],expected)

    def test_unrepresentable_eol_is_classified_before_journal(self):
        from source_review import TransactionLineEndingBeforeStart
        self.install_sidecar(dict(self.review().state, schema=3))
        owner=self.root/'reply.tex'; owner.write_bytes(owner.read_bytes().replace(b'\r\n',b'\n'))
        for target in ('mixed\nend\r\n', 'different\r\nend\r\n'):
            r=Review(self.root,'.codex-review/state.json','missing-git'); state=r.state_path.read_bytes(); source=owner.read_bytes()
            r.read('reply.tex')
            with self.assertRaises(TransactionLineEndingBeforeStart): r.persist({'reply.tex':target},digest(r.raw))
            self.assertEqual(r.state_path.read_bytes(),state);self.assertEqual(owner.read_bytes(),source)
        for before,after in [('single line','two\r\nlines'),('one\nline\n','single line')]:
            owner.write_bytes(before.encode('utf8'));r=Review(self.root,'.codex-review/state.json','missing-git')
            r.read('reply.tex');r.persist({'reply.tex':after},digest(r.raw));self.assertEqual(owner.read_bytes(),after.encode('utf8'))

    def test_public_command_reports_eol_before_start_and_preserves_files(self):
        import contextlib, io, runpy, warnings
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state,schema=3))
        owner=self.root/'reply.tex';owner.write_bytes(owner.read_bytes().replace(b'\r\n',b'\n'))
        def review():return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        r=review();text=r.read('reply.tex');start=text.index('Thank you.');end=text.index('\n',start)+1
        block=apply('prepare_block',{'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        id_=apply('propose',{'file':'reply.tex','kind':'response','block_id':block,'before':'Thank you.','after':'Thanks.'})['id']
        r=review();version=r.state['edits'][id_]['versions'][-1];source=owner.read_bytes();state=r.raw
        spec={'block_id':block,'source_revision':r.source_digest(r.read('reply.tex')),'text':'Fictional reply.\r\n'}
        args=['source_review.py','--project',str(self.root),'--state','.codex-review/state.json','--git','missing-git','--apply','--expect',digest(state),'save-block-source','--id',id_,'--version',version]
        err=io.StringIO()
        with patch.object(sys,'argv',args),patch.object(sys,'stdin',io.StringIO(json.dumps(spec))),contextlib.redirect_stderr(err),warnings.catch_warnings():
            warnings.simplefilter('ignore',RuntimeWarning)
            with self.assertRaises(SystemExit) as result:runpy.run_module('source_review',run_name='__main__')
        self.assertEqual(result.exception.code,2);self.assertEqual(json.loads(err.getvalue())['code'],'transaction_invalid_eol_before_start')
        self.assertEqual(owner.read_bytes(),source);self.assertEqual(review().raw,state)

    def test_mixed_eol_result_fails_before_journal(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        owner = self.root / 'reply.tex'; owner.write_bytes(owner.read_bytes().replace(b'\r\n', b'\n'))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        before_state = r.state_path.read_bytes(); before_source = (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, '未开始事务'):
            r.persist({'reply.tex':r.read('reply.tex') + 'fictional\r\n'}, digest(r.raw))
        self.assertEqual(r.state_path.read_bytes(), before_state)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), before_source)

    def test_response_group_preserves_registered_scope_for_feedback_and_rework(self):
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        reply=self.root/'reply.tex';text='\\documentclass{article}\n\\begin{document}\nFirst fictional paragraph.\n\nSecond fictional paragraph.\n\\end{document}\n'
        reply.write_text(text,encoding='utf8',newline='');r=review();a=text.index('First fictional');b=text.index('\\end{document}')
        block=apply('prepare_block',{'file':'reply.tex','kind':'group','start':a,'end':b,'source_revision':r.source_digest(text)})['block_id']
        original=text[a:b].rstrip();candidate=original.replace('First fictional','First revised')
        item=apply('propose',{'file':'reply.tex','kind':'response','block_id':block,'before':original,'after':candidate})
        id_=item['id'];r=review();version=r.state['edits'][id_]['versions'][-1];self.assertEqual(r.state['edits'][id_]['scope_policy'],'group')
        revised=apply('propose',{'after':candidate+' More detail.'},id_);self.assertEqual(revised['id'],id_)
        version=review().state['edits'][id_]['versions'][-1]
        source=reply.read_bytes();apply('feedback',{'id':id_,'version':version,'side':'original','start':0,'end':5,'quote':'First','text':'Fictional note'})
        r=review();self.assertEqual(len(r.state['edits'][id_]['requests']),1);self.assertEqual(reply.read_bytes(),source)
        # A regular paragraph still cannot silently become a multi-paragraph group.
        with self.assertRaises(Conflict):
            from source_review import validate_review_unit
            validate_review_unit(original)

    def test_cards_include_exact_saved_dependency_and_excerpt_sources(self):
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        main=self.root/'main.tex';main.write_bytes(b'\xef\xbb\xbf'+main.read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
        r=review();source=r.read('main.tex');start=source.index('The model is strong and fast.');end=source.index('\n',start)+1
        depblock=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source)})
        dep=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':depblock['block_id'],'before':'The model is strong and fast.','after':'The model is reliable.'})['id']
        r=review();apply('decide',[dep],[],{dep:r.state['edits'][dep]['versions'][-1]})
        ref='\\TSExcerpt{main.tex}{'+depblock['block_id']+'}\n'
        reply=self.root/'reply.tex';reply.write_text('\\documentclass{article}\n\\begin{document}\nThank you.\n'+ref+'\\end{document}\n',encoding='utf8',newline='')
        r=review();source=r.read('reply.tex');start=source.index('Thank you.');end=source.index(ref,start)+len(ref)
        block=apply('prepare_block',{'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source)})
        item=apply('propose',{'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':'Thank you.','after':'Thank you very much.','deps':[dep]})
        packet=review().cards();self.assertEqual(packet['cards'][item['id']]['excerpt_files'],['main.tex'])
        self.assertEqual(packet['sources']['main.tex'],r.read('main.tex'));self.assertIn('main.tex',packet['excerpt_sources'])
        self.assertEqual(packet['acceptance_sources']['main.tex'],main.read_bytes().decode('utf-8-sig'))
        self.assertEqual(packet['acceptance_sources']['reply.tex'],reply.read_bytes().decode('utf-8-sig'))
        self.assertTrue(packet['acceptance_dependencies'][dep])
        main.write_bytes(main.read_bytes()+b'Unrelated saved text.\r\n')
        self.assertTrue(review().cards()['acceptance_dependencies'][dep])
        main.write_bytes(main.read_bytes().replace(b'The model is reliable.',b'The model has changed.'))
        self.assertTrue(review().cards()['acceptance_dependencies'][dep])

    def test_legacy_cards_include_raw_owner_and_accepted_dependency(self):
        def apply(method,*args):
            r=self.review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        dep=apply('propose',{'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','after':'The model is reliable.'})['id']
        r=self.review();apply('decide',[dep],[],{dep:r.state['edits'][dep]['versions'][-1]})
        item=apply('propose',{'file':'reply.tex','kind':'response','before':'Thank you.','after':'Thank you very much.','deps':[dep]})
        packet=self.review().cards();self.assertIn(item['id'],packet['cards']);self.assertNotIn('main.tex',packet['sources'])
        self.assertEqual(packet['acceptance_sources']['main.tex'],(self.root/'main.tex').read_bytes().decode('utf-8-sig'))
        self.assertEqual(packet['acceptance_sources']['reply.tex'],(self.root/'reply.tex').read_bytes().decode('utf-8-sig'))
        self.assertTrue(packet['acceptance_dependencies'][dep])

    def test_list_replacement_and_slot_are_atomic_and_plain_multiparagraph_is_explicit(self):
        self.install_sidecar(dict(self.review().state,schema=3))
        def review():return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        r=review();text=r.read('main.tex');old='The model is strong and fast.';start=text.index(old);end=text.index('\n',start)+1
        block=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        spec={'file':'main.tex','kind':'manuscript','block_id':block,'before':old,'after':'First paragraph.\n\nSecond paragraph.'}
        with self.assertRaises(Conflict):apply('propose',spec)
        listed='\\begin{itemize}\n\\item First new point.\n\\item Second new point.\n\\end{itemize}'
        item=apply('propose',{**spec,'after':listed});r=review();self.assertEqual(r.state['edits'][item['id']]['scope_policy'],'group')
        apply('decide',[],[item['id']],{item['id']:r.state['edits'][item['id']]['versions'][-1]})
        self.assertIn(old,review().read('main.tex'))
        r=review();text=r.read('main.tex');point=text.index('Unchanged context after.')
        slot=apply('prepare_block',{'file':'main.tex','kind':'slot','start':point,'end':point,'source_revision':r.source_digest(text)})['block_id']
        item=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':slot,'before':'','after':listed+'\n'})
        r=review();self.assertEqual(r.state['edits'][item['id']]['scope_policy'],'group')
        apply('decide',[item['id']],[],{item['id']:r.state['edits'][item['id']]['versions'][-1]})
        self.assertIn(listed+'\nUnchanged context after.',review().read('main.tex').replace('\r\n','\n').replace('% TS-BLOCK-END id='+slot+'\n',''))

    def test_explicit_group_and_complete_list_keep_one_id_and_decision(self):
        source=self.root/'main.tex'
        first='First fictional paragraph.\n\nSecond fictional paragraph.\n'
        listing='\\begin{enumerate}\n\\item First point.\n\\item Second point.\n\\end{enumerate}\n'
        source.write_text('\\documentclass{article}\n\\begin{document}\n'+first+'\n'+listing+'\nNeighbor stays.\n\\end{document}\n',encoding='utf-8',newline='')
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review();changed,result=getattr(r,method)(*args);r.persist(changed,digest(r.raw));return result
        r=review();text=r.read('main.tex');start=text.index('Neighbor stays.');end=start+len('Neighbor stays.\n')
        depblock=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
        dependency=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':depblock,'before':'Neighbor stays.','after':'Neighbor remains.'})['id']
        r=review();text=r.read('main.tex');start=text.index(first);end=start+len(first)
        prepared=apply('prepare_block',{'file':'main.tex','kind':'group','start':start,'end':end,'source_revision':r.source_digest(text)})
        block=prepared['block_id'];self.assertEqual(prepared['kind'],'group');self.assertEqual(prepared['marked'],'');self.assertEqual(review().state['blocks'][block]['kind'],'group')
        r=review();rebound=apply('reassociate_block',{'file':'main.tex','block_id':block,'start':start,'end':end,'source_revision':r.source_digest(r.read('main.tex'))});self.assertEqual(rebound['block_id'],block)
        options=[{'label':label,'after':f'{label} first.\n\n{label} second.','reason':'choice '+label} for label in 'ABC']
        item=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':block,'before':first.rstrip(),'options':options,'deps':[dependency]})
        id_=item['id'];r=review();self.assertEqual(r.state['edits'][id_]['scope_policy'],'group')
        version=r.state['edits'][id_]['versions'][-1]; quote='B second.';a=options[1]['after'].index(quote)
        apply('feedback',{'id':id_,'version':version,'side':'candidate','option':'B','start':a,'end':a+len(quote),'quote':quote,'text':'Keep this point.'})
        revised=[{**o,'after':o['after']+' Revised.'} for o in options]
        reworked=apply('propose',{'options':revised},id_);r=review();self.assertEqual(reworked['id'],id_);self.assertEqual(r.state['edits'][id_]['deps'],[dependency]);self.assertEqual(r.state['edits'][id_]['status'],'rework');self.assertEqual(len(r.state['edits'][id_]['previous_feedback']['requests']),1)
        apply('decide',[id_],[],{id_:r.state['edits'][id_]['versions'][-1]},'B')
        result=review().read('main.tex');self.assertIn('B first.\n\nB second. Revised.',result);self.assertIn('Neighbor stays.',result)
        r=review();start=result.index(listing);end=start+len(listing)
        block=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(result)})['block_id']
        result=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':block,'before':listing.rstrip(),'after':listing.rstrip().replace('First point.','Revised first point.')})
        self.assertEqual(review().state['edits'][result['id']]['scope_policy'],'group')
        with self.assertRaises(Conflict):
            apply('propose',{'after':'Text.\n\\begin{equation}x=1\\end{equation}'},result['id'])


    def test_comment_lines_and_complete_amsmath_displays_in_review(self):
        from source_review import validate_review_unit
        cases=[('paragraph','First sentence.\n% author comment\nSecond sentence.\n'),
               ('display','\\begin{alignat}{2}\na&=b\n\\end{alignat}\n'),
               ('display','\\begin{flalign}\na&=b&&\n\\end{flalign}\n')]
        source=self.root/'main.tex'; prefix='\\documentclass{article}\n\\begin{document}\n'
        source.write_text(prefix+'\n'.join(value for _,value in cases)+'\\end{document}\n',encoding='utf-8',newline='')
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        def apply(method,*args):
            r=review(); changed,result=getattr(r,method)(*args); r.persist(changed,digest(r.raw)); return result
        for kind,value in cases:
            r=review(); text=r.read('main.tex'); start=text.index(value); end=start+len(value)
            block=apply('prepare_block',{'file':'main.tex','kind':kind,'start':start,'end':end,'source_revision':r.source_digest(text)})['block_id']
            id_=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':block,'before':value.rstrip('\n'),'after':value.rstrip('\n').replace('sentence','statement').replace('a&=b','a&=c')})['id']
            apply('propose',{'after':value.rstrip('\n').replace('sentence','wording').replace('a&=b','a&=d')},id_)
            r=review(); edit=r.state['edits'][id_]; apply('save_block_source',id_,edit['versions'][-1],{'block_id':block,'source_revision':r.source_digest(r.read('main.tex')),'text':value})
        self.assertIn('% author comment',review().read('main.tex'))
        for invalid in ('First.\n\nSecond.','First.\n\\begin{alignat}{2}a&=b\\end{alignat}\nSecond.'):
            with self.assertRaises(Conflict): validate_review_unit(invalid)

    def test_shared_response_tracks_successor_for_only_its_linked_question(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        (self.root/'review.txt').write_text('Question one.\nQuestion two.\n', encoding='utf-8')
        q1 = {'id':'Q1','file':'review.txt','quote':'Question one.'}
        q2 = {'id':'Q2','file':'review.txt','quote':'Question two.'}
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        def apply(method, *args):
            r=review(); changed,result=getattr(r,method)(*args); r.persist(changed,digest(r.raw)); return result
        def propose(file, before, after, questions, kind='manuscript', block_id=None):
            if block_id is None:
                r=review(); source=r.read(file); start=source.index(before); end=source.index('\n',start)+1
                block_id=apply('prepare_block',{'file':file,'kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source)})['block_id']
            return apply('propose',{'file':file,'kind':kind,'block_id':block_id,'before':before,'after':after,'questions':questions})['id']
        def accept(*ids):
            r=review(); apply('decide',list(ids),[],{id_:r.state['edits'][id_]['versions'][-1] for id_ in ids})
        first=propose('main.tex','The model is strong and fast.','First accepted.',[q1])
        second=propose('main.tex','Unchanged context after.','Second accepted.',[q2])
        accept(first,second)
        reply=propose('reply.tex','Thank you.','Shared response.',[q1,q2],'response')
        block=review().state['edits'][second]['block_id']
        successor=propose('main.tex','Second accepted.','Second revised.',[q2],block_id=block)
        self.assertEqual(review().inspect(reply)['response_readiness']['blockers'],[successor])
        accept(successor)
        readiness=review().inspect(reply)['response_readiness']
        self.assertEqual(readiness['blockers'],[])
        self.assertTrue(readiness['ready'])
        self.assertIn('正文',readiness['reason'])
        apply('propose',{'after':'Shared response updated.'},reply)
        self.assertTrue(review().inspect(reply)['response_readiness']['ready'])
        accept(reply)
        self.assertEqual(review().state['edits'][reply]['status'],'accepted')
        self.assertTrue(review().response_readiness([q1])['ready'])
        self.assertTrue(review().response_readiness([q2])['ready'])

    def test_new_batch_clears_old_question_dependencies_without_binding_reused_id(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        (self.root/'reviewer.txt').write_text('Please explain reliability.\n',encoding='utf-8')
        question={'id':'R1-Q1','file':'reviewer.txt','quote':'Please explain reliability.'}
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        def block(file, text, kind, questions=None):
            r=review();source=r.read(file);start=source.index(text);end=source.index('\n',start)+1
            spec={'file':file,'kind':kind,'start':start,'end':end,'source_revision':r.source_digest(source)}
            if questions: spec['questions']=questions
            changed,result=r.prepare_block(spec);r.persist(changed,digest(r.raw));return result['block_id']
        question_block=block('reply.tex','Thank you.','question',[question]); main=block('main.tex','The model is strong and fast.','paragraph')
        r=review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':main,'before':'The model is strong and fast.','after':'The model is reliable.','questions':[question]});r.persist(changed,digest(r.raw))
        r=review();r.state['blocks'][question_block]['response_dependencies']=[item['id']];changed,_=r.decide([],[item['id']],{item['id']:r.state['edits'][item['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        old=review().state['session'];r=review();changed,_=r.begin('new',['main.tex','reply.tex']);r.persist(changed,digest(r.raw))
        r=review();self.assertNotEqual(r.state['session'],old);self.assertFalse(r.state['blocks'][question_block].get('response_dependencies'));self.assertEqual(r.state['blocks'][question_block]['questions'],[question])
        self.assertTrue(r.response_readiness([question])['ready'])
        changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':main,'before':'The model is strong and fast.','after':'Unrelated change.'});r.persist(changed,digest(r.raw))
        self.assertEqual(item['id'],'1');self.assertTrue(review().response_readiness([question])['ready'])

    def test_new_batch_projection_uses_saved_source_and_preserves_backup_barrier(self):
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model is strong and fast.');end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        path=self.root/'main.tex';path.write_text(path.read_text(encoding='utf-8').replace('The model is strong','A model is strong'),encoding='utf-8',newline='')
        journal=self.root/'.codex-review'/'automatic-backup.json';r=review()
        for pending in ({'saved_pending':'queued-fixture'}, {'job':{'source':'fixture'}}, {'saved_job':{'commit':'fixture'}}, {'saved_status':{'status':'running'}}):
            journal.write_text(json.dumps({'session':r.state['session'],**pending}),encoding='utf-8');before=r.raw
            with self.assertRaisesRegex(Conflict,'后台备份尚未结束'): r.begin('new',['main.tex','reply.tex'])
            self.assertEqual(review().raw,before)
        journal.write_text(json.dumps({'session':'older-session','job':{'source':'fixture'}}),encoding='utf-8')
        with self.assertRaisesRegex(Conflict,'上一批仍有未完成备份'): r.begin('new',['main.tex','reply.tex'])
        journal.write_text(json.dumps({'session':r.state['session'],'saved_done':{'commit':'preserved'}}),encoding='utf-8')
        r.state['auto_backup_projection_frozen']=True;r.persist({},digest(r.raw));r=review()
        changed,_=r.begin('new',['main.tex','reply.tex']);r.persist(changed,digest(r.raw))
        r=review();self.assertEqual(json.loads(journal.read_text(encoding='utf-8'))['saved_done']['commit'],'preserved')
        self.assertNotIn('auto_backup_projection_frozen',r.state)
        changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'A model is strong and fast.','after':'A model is reliable and fast.'});r.persist(changed,digest(r.raw))
        r=review();changed,_=r.decide([item['id']],[],{item['id']:r.state['edits'][item['id']]['versions'][-1]});r.persist(changed,digest(r.raw))
        r=review();self.assertNotIn('auto_backup_projection_error',r.state);self.assertIn('A model is reliable',r.contents(r.state['auto_backup_requested'],'main.tex'))

    def test_dependency_sync_rework_and_repeated_change(self):
        path=self.root/'main.tex';path.write_text(path.read_text(encoding='utf-8').replace('\\end{document}','Independent paragraph.\n\\end{document}'),encoding='utf-8')
        self.install_sidecar(dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        ids=[]
        for original,after,deps in [('The model is strong and fast.','The model is reliable.',[]),
                                    ('Unchanged context after.','Dependent B.',[0]),
                                    ('Unchanged context before.','Dependent C.',[1]),
                                    ('Independent paragraph.','Independent revised.',[])]:
            r=review();text=r.read('main.tex');start=text.index(original);end=text.index('\n',start)+1
            changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
            r=review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':original,'after':after,'deps':[ids[i] for i in deps]});r.persist(changed,digest(r.raw));ids.append(item['id'])
        a,b,c,d=ids
        path.write_text(path.read_text(encoding='utf-8').replace('The model is strong','A model is strong'),encoding='utf-8')
        r=review();changed,result=r.sync_block(a,r.state['edits'][a]['versions'][-1],r.source_digest(r.read('main.tex')));r.persist(changed,digest(r.raw));self.assertTrue(result['changed'])
        self.assertEqual([review().state['edits'][i].get('freshness') for i in (b,c)],['needs-recheck','needs-recheck'])
        self.assertNotIn('freshness',review().state['edits'][d])
        r=review();changed,_=r.propose({'after':'Dependent B adapted.'},b);r.persist(changed,digest(r.raw))
        self.assertNotIn('freshness',review().state['edits'][b]);self.assertEqual(review().state['edits'][c]['freshness'],'needs-recheck')
        path.write_text(path.read_text(encoding='utf-8').replace('A model is strong','Our model is strong'),encoding='utf-8')
        r=review();changed,result=r.sync_saved({'main.tex':r.source_digest(r.read('main.tex'))});r.persist(changed,digest(r.raw));self.assertTrue(result['changed'])
        self.assertEqual([review().state['edits'][i].get('freshness') for i in (b,c)],['needs-recheck','needs-recheck'])
        self.assertNotIn('freshness',review().state['edits'][d])
        for id_,after in [(b,'Dependent B readapted.'),(c,'Dependent C adapted.')]:
            r=review();changed,_=r.propose({'after':after},id_);r.persist(changed,digest(r.raw))
        self.assertTrue(all('freshness' not in review().state['edits'][i] for i in (b,c)))
        path.write_text('% unrelated prefix\n'+path.read_text(encoding='utf-8'),encoding='utf-8')
        r=review();changed,result=r.sync_block(a,r.state['edits'][a]['versions'][-1],r.source_digest(r.read('main.tex')));r.persist(changed,digest(r.raw))
        self.assertFalse(result['changed']);self.assertTrue(all('freshness' not in review().state['edits'][i] for i in (b,c)))

    def test_inspect_distinguishes_explicit_single_option_from_legacy(self):
        r=self.review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.',
            'options':[{'label':'A','after':'The model is reliable and fast.','reason':'Clearer'}], 'fewer_options_reason':'One applicable option'});r.persist(changed,digest(r.raw))
        r=self.review();self.assertTrue(r.inspect(item['id'])['explicit_options'])
        changed,_=r.decide([item['id']],[],{item['id']:r.state['edits'][item['id']]['versions'][-1]},option='A');r.persist(changed,digest(r.raw))
        r=self.review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','before':'Unchanged context after.','after':'Revised context.'});r.persist(changed,digest(r.raw))
        r=self.review();self.assertFalse(r.inspect(item['id'])['explicit_options'])
        changed,_=r.decide([item['id']],[],{item['id']:r.state['edits'][item['id']]['versions'][-1]});r.persist(changed,digest(r.raw))

    def test_manage_feedback_exact_batch_and_protect_begin(self):
        from unittest.mock import patch
        ids = [self.proposal(), self.apply('propose', {'file':'reply.tex', 'kind':'response',
               'before':'Thank you.', 'after':'Thank you for the suggestion.'})['id']]
        for id_ in ids:
            data = self.review().inspect(id_)
            self.apply('feedback', {'id':id_, 'version':data['version'], 'side':'original',
                                    'start':0, 'end':0, 'quote':'', 'text':'相同要求'})
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        initial = review()
        items = [{'id':id_, 'version':initial.state['edits'][id_]['versions'][-1], 'file':initial.state['edits'][id_]['file'],
                  'source':'requests', 'note':initial.state['edits'][id_]['requests'][0].copy()} for id_ in ids]
        spec = {'session':initial.state['session'], 'items':items, 'action':'hold'}
        before, sources = initial.raw, {name:(self.root / name).read_bytes() for name in ('main.tex','reply.tex')}
        stale = {**spec, 'items':[items[0], {**items[1], 'version':'old'}]}
        with self.assertRaises(Conflict): review().manage_feedback(stale)
        self.assertEqual(review().raw, before)
        with self.assertRaisesRegex(Conflict, '未处理或暂留批注'):
            review().begin('next', ['main.tex','reply.tex'])
        self.assertEqual(review().raw, before)
        current = review(); updated, result = current.manage_feedback(spec)
        with patch.object(current, 'write', side_effect=PermissionError('busy')):
            with self.assertRaises(PermissionError): current.persist(updated, digest(current.raw))
        self.assertEqual(review().raw, before)
        current = review(); updated, result = current.manage_feedback(spec); current.persist(updated, digest(current.raw))
        self.assertEqual(result['count'], 2)
        held = review()
        self.assertTrue(all(held.state['edits'][id_]['requests'][0]['held'] for id_ in ids))
        self.assertTrue(all(group['requests'][0]['held'] for group in held.feedback_context()['items']))
        held_items = [{**item, 'note':held.state['edits'][item['id']]['requests'][0].copy()} for item in items]
        current = review(); updated, _ = current.manage_feedback({'session':spec['session'], 'items':held_items[:1], 'action':'release'}); current.persist(updated, digest(current.raw))
        after = review()
        self.assertNotIn('held', after.state['edits'][ids[0]]['requests'][0])
        self.assertTrue(after.state['edits'][ids[1]]['requests'][0]['held'])
        selected = {**items[0], 'note':after.state['edits'][ids[0]]['requests'][0].copy()}
        updated, _ = after.manage_feedback({'session':spec['session'], 'items':[selected], 'action':'delete'}); after.persist(updated, digest(after.raw))
        final = review()
        self.assertEqual(final.state['edits'][ids[0]]['requests'], [])
        self.assertEqual(final.state['edits'][ids[1]]['requests'][0]['text'], '相同要求')
        self.assertEqual({name:(self.root / name).read_bytes() for name in sources}, sources)

    def test_old_unresolved_and_held_previous_feedback_are_protected(self):
        from source_review import protected_feedback
        self.assertTrue(protected_feedback({'requests':[{'text':'旧批注'}]}))
        self.assertTrue(protected_feedback({'requests':[], 'previous_feedback':{'requests':[{'id':'old', 'version':'v', 'status':'open'}]}}))
        self.assertTrue(protected_feedback({'requests':[], 'previous_feedback':{'requests':[{'id':'old', 'version':'v', 'status':'resolved', 'held':True}]}}))
        self.assertFalse(protected_feedback({'requests':[{'id':'done', 'version':'v', 'status':'resolved'}]}))

    def test_manage_previous_only_feedback_without_losing_its_original_version(self):
        id_ = self.proposal(); data = self.review().inspect(id_)
        self.apply('feedback', {'id':id_, 'version':data['version'], 'side':'original',
                                'start':0, 'end':0, 'quote':'', 'text':'较早的未处理批注'})
        self.apply('propose', {'after':'The model is reliable and fast.', 'discard_annotations':True}, id_)
        self.install_sidecar(dict(self.review().state, schema=3))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        edit = r.state['edits'][id_]
        note = edit['previous_feedback']['requests'][0].copy()
        item = {'id':id_, 'file':edit['file'], 'version':edit['versions'][-1], 'note':note, 'source':'previous_feedback'}
        updated, result = r.manage_feedback({'session':r.state['session'], 'items':[item], 'action':'hold'})
        r.persist(updated, digest(r.raw))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        self.assertTrue(r.state['edits'][id_]['previous_feedback']['requests'][0]['held'])
        self.assertEqual(r.feedback_context()['items'][0]['version'], data['version'])
        self.assertTrue(r.feedback_context()['items'][0]['requests'][0]['held'])
        with self.assertRaisesRegex(Conflict, '未处理或暂留批注'):
            r.begin('next', ['main.tex','reply.tex'])
        r.state['edits'][id_]['status'] = 'accepted'
        r.state['edits'][id_]['requests'].append({key:value for key,value in r.state['edits'][id_]['previous_feedback']['requests'][0].items() if key != 'held'})
        r.state['edits'][id_]['previous_feedback']['requests'].append({'text':'已完成的旧格式批注', 'status':'open'})
        r.persist({}, digest(r.raw))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        from mcp_server import feedback_packet
        self.assertTrue(feedback_packet(r)['items'][0]['requests'][0]['held'])
        self.assertEqual(len(feedback_packet(r)['items'][0]['requests']), 1)
        edit = r.state['edits'][id_]
        item = {'id':id_, 'file':edit['file'], 'version':edit['versions'][-1], 'note':edit['previous_feedback']['requests'][0].copy(), 'source':'previous_feedback'}
        updated, _ = r.manage_feedback({'session':r.state['session'], 'items':[item], 'action':'release'})
        r.persist(updated, digest(r.raw))
        remaining = (Review(self.root, '.codex-review/state.json', 'missing-git').state['edits'][id_].get('previous_feedback') or {}).get('requests', [])
        self.assertFalse(any(note.get('id') == item['note']['id'] for note in remaining))
        self.assertEqual(Review(self.root, '.codex-review/state.json', 'missing-git').state['edits'][id_]['requests'], [])

    def test_old_decided_feedback_is_not_in_handoff(self):
        from mcp_server import feedback_packet
        id_ = self.proposal(); version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original',
                                'start':0, 'end':0, 'quote':'', 'text':'Unresolved older note.'})
        self.apply('propose', {'after':'The model remains strong.', 'discard_annotations':True}, id_)
        r = self.review(); previous = r.state['edits'][id_]['previous_feedback']['requests'][0].copy()
        r.state['edits'][id_]['status'] = 'accepted'
        r.persist({}, digest(r.raw))
        r = self.review()
        self.assertEqual(r.feedback_context()['items'], [])
        self.assertEqual(feedback_packet(r)['items'], [])

    def test_decision_discards_completed_notes_but_keeps_held(self):
        for action in ('reject','accept'):
            id_ = self.proposal() if action == 'accept' else self.apply('propose', {'file':'main.tex','kind':'manuscript','before':'The model is strong and fast.','after':'The model is better.'})['id']
            version = self.review().state['edits'][id_]['versions'][-1]
            self.apply('feedback', {'id':id_,'version':version,'side':'original','start':0,'end':0,'quote':'','text':'完成的批注'})
            self.apply('propose', {'after':'The model remains strong.','discard_annotations':True}, id_)
            r=self.review(); edit=r.state['edits'][id_]
            edit['previous_feedback']['requests'].append({**edit['previous_feedback']['requests'][0], 'id':'held-'+id_, 'text':'暂留', 'held':True})
            r.persist({},digest(r.raw)); r=self.review()
            updated,_=r.decide([id_] if action=='accept' else [],[id_] if action=='reject' else [])
            r.persist(updated,digest(r.raw)); edit=self.review().state['edits'][id_]
            notes=edit.get('requests',[])+(edit.get('previous_feedback') or {}).get('requests',[])
            self.assertEqual([n['text'] for n in notes],['暂留'])

    def test_prune_completed_uses_cas_and_preserves_pending_and_held(self):
        import copy
        from types import SimpleNamespace
        from review_checkpoint import dispatch
        id_ = self.proposal(); version = self.review().state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'旧完成批注'})
        state = copy.deepcopy(self.review().state)
        state['edits']['2'] = copy.deepcopy(state['edits'][id_])
        state['next'][0] = 3
        state['edits'][id_]['status'] = 'accepted'
        state['edits'][id_]['previous_feedback'] = {'requests':[dict(state['edits'][id_]['requests'][0], id='held', held=True)]}
        self.install_sidecar(dict(state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        before = review(); raw = before.raw; versions = copy.deepcopy(state['edits'][id_]['versions'])
        args = SimpleNamespace(operation='prune-completed', apply=False, expect=None, project=self.root, state='.codex-review/state.json', git='missing-git')
        preview = dispatch(before, args)
        self.assertEqual(len(preview['removed_notes']), 1)
        self.assertEqual(review().raw, raw)
        args.apply = True; args.expect = 'stale'
        with self.assertRaises(Conflict): dispatch(review(), args)
        self.assertEqual(review().raw, raw)
        args.expect = digest(raw); dispatch(review(), args)
        result = review().state
        self.assertEqual(result['edits'][id_]['requests'], [])
        self.assertTrue(result['edits'][id_]['previous_feedback']['requests'][0]['held'])
        self.assertEqual(result['edits'][id_]['versions'], versions)
        self.assertEqual(result['edits']['2'], state['edits']['2'])

    def test_automatic_compact_requires_matching_backup_and_source_proof(self):
        import copy
        from types import SimpleNamespace
        from review_checkpoint import compact_automatic
        id_ = self.proposal(); state = copy.deepcopy(self.review().state)
        edit = state['edits'][id_]; edit['status'] = 'accepted'; version = edit['versions'][-1]
        proof = {'session':state['session'], 'accepted':{id_:version}, 'sources':{'main.tex':{'blob':'verified-blob'}}}
        saved = {'saved_done':{'commit':'verified-commit', 'review':proof}}
        class Fixture:
            sidecar = True
            def __init__(self): self.state = copy.deepcopy(state); self.backup = copy.deepcopy(saved); self.refs = {'HEAD':'verified-commit', 'origin/master':'verified-commit', 'verified-commit:main.tex':'verified-blob'}; self.calls=[]
            def assert_ready(self): pass
            def backup_status(self): return self.backup
            def git(self, *args): self.calls.append(args); return self.refs[args[-1]].encode()
        r=Fixture(); r.backup['saved_done']['review']['session']='other'
        self.assertEqual(compact_automatic(r)[1]['compacted_ids'], [])
        self.assertEqual(r.state['edits'][id_]['versions'], [version])
        r=Fixture(); r.refs['origin/master']='advanced'
        with self.assertRaisesRegex(Conflict, '检查点已变化'): compact_automatic(r)
        self.assertEqual(r.state['edits'][id_]['versions'], [version])
        r=Fixture(); r.refs['verified-commit:main.tex']='other-blob'
        with self.assertRaisesRegex(Conflict, '正文凭据不一致'): compact_automatic(r)
        self.assertEqual(r.state['edits'][id_]['versions'], [version])
        r=Fixture(); r.state['edits'][id_].pop('anchor',None)
        r.state['edits']['2']=copy.deepcopy(r.state['edits'][id_])
        r.backup['saved_done']['review']['accepted']['2']=version
        self.assertEqual(compact_automatic(r)[1]['compacted_ids'],sorted([id_,'2']))
        self.assertEqual(r.calls.count(('rev-parse','verified-commit:main.tex')),1)

    def install_sidecar(self, state):
        owner = self.root / 'reply.tex'
        owner.write_text(''.join(line for line in owner.read_bytes().decode('utf-8').splitlines(keepends=True)
                                 if not line.startswith('% CODEX-REVIEW-DATA ')), encoding='utf-8', newline='')
        (self.root / '.codex-review' / 'state.json').write_text(json.dumps(state, ensure_ascii=False), encoding='utf-8')

    def test_unavailable_host_leaves_sidecar_and_source_unchanged(self):
        from unittest.mock import patch
        from review_host_client import HostError
        self.install_sidecar(dict(self.review().state, schema=3))
        review = Review(self.root, '.codex-review/state.json', 'missing-git')
        text = review.read('main.tex')
        start = text.index('The model is strong and fast.')
        end = text.index('\n', start) + 1
        updated, block = review.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                               'source_revision':review.source_digest(text)})
        review.persist(updated, digest(review.raw))
        review = Review(self.root, '.codex-review/state.json', 'missing-git')
        updated, item = review.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                       'before':'strong','after':'reliable'})
        review.persist(updated, digest(review.raw))
        review = Review(self.root, '.codex-review/state.json', 'missing-git')
        updated, _ = review.decide([item['id']], [], {item['id']:review.state['edits'][item['id']]['versions'][-1]})
        state_path, source_path = self.root / '.codex-review' / 'state.json', self.root / 'main.tex'
        state_before, source_before = state_path.read_bytes(), source_path.read_bytes()
        with patch('review_host_client.HostSession', side_effect=HostError('unavailable')):
            with self.assertRaisesRegex(Conflict, '审核宿主事务失败'):
                review.persist(updated, digest(review.raw))
        self.assertEqual(state_path.read_bytes(), state_before)
        self.assertEqual(source_path.read_bytes(), source_before)

    def test_block_markers_preview_preserves_source_and_rejects_damage(self):
        from review_blocks import index, prepare
        source = '\\begin{document}\r\n标题 🙂\r\n\r\nParagraph.\r\n\r\n\\end{document}\r\n'
        start = source.index('Paragraph.')
        end = source.index('\r\n', start) + 2
        marked, block = prepare(source, start, end, 'paragraph')
        self.assertEqual(marked[block['start']:block['end']], 'Paragraph.\r\n')
        self.assertEqual(marked[:block['marker_start']] + marked[block['start']:block['end']] + marked[block['marker_end']:], source)
        self.assertIn('TS-BLOCK-BEGIN id='+block['id'],marked)
        self.assertEqual(marked.count('% TS-BLOCK-'),2)
        self.assertEqual(index(marked)[block['id']], block)
        with self.assertRaisesRegex(ValueError, '重复'):
            index(marked + marked[block['marker_start']:block['marker_end']])
        with self.assertRaisesRegex(ValueError, '缺失'):
            index(marked[:block['end']] + marked[block['marker_end']:])
        unsafe = '\\begin{document}\n\\textbf{\ninside\n}\n\\end{document}\n'
        with self.assertRaisesRegex(ValueError, '安全'):
            prepare(unsafe, unsafe.index('inside'), unsafe.index('}\n', unsafe.index('inside')), 'paragraph')

    def test_new_review_blocks_are_external_and_replace_locator_state_in_place(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        source = self.root / 'main.tex'
        original_bytes = source.read_bytes()
        r = review(); text = r.read('main.tex')
        start = text.index('The model is strong and fast.')
        end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                          'source_revision':r.source_digest(text)})
        self.assertEqual(updated, {})
        r.persist(updated, digest(r.raw))
        self.assertEqual(source.read_bytes(), original_bytes)
        r = review()
        row = r.block_row(r.read('main.tex'), 'main.tex', block['block_id'])
        self.assertEqual(r.read('main.tex')[row['start']:row['end']], text[start:end])
        locator = r.state['blocks'][block['block_id']]['locator']
        self.assertTrue(r.state['blocks'][block['block_id']]['external'])
        self.assertEqual(locator['quote'], text[start:end])
        self.assertNotIn('snapshot', locator)

        source.write_bytes(source.read_bytes().replace(b'\\begin{document}', b'Author preface.\n\\begin{document}'))
        r = review(); changed = r.read('main.tex')
        row = r.block_row(changed, 'main.tex', block['block_id'])
        self.assertEqual(changed[row['start']:row['end']], text[start:end])
        r.remember_block(changed, 'main.tex', row)
        first_locator = dict(r.state['blocks'][block['block_id']]['locator'])
        r.remember_block(changed, 'main.tex', row)
        self.assertEqual(r.state['blocks'][block['block_id']]['locator'], first_locator)
        self.assertNotIn('snapshot', r.state['blocks'][block['block_id']]['locator'])

        duplicated = changed[:row['end']] + changed[row['start']:row['end']] + changed[row['end']:]
        r.state['blocks'][block['block_id']]['locator']['source'] = ''
        with self.assertRaisesRegex(Conflict, '无法唯一定位'):
            r.block_row(duplicated, 'main.tex', block['block_id'])

    def test_target_block_ignores_unrelated_damage_but_rejects_local_ambiguity(self):
        from review_blocks import index_target, prepare
        text = '\\begin{document}\nFirst paragraph.\n\nSecond paragraph.\n\\end{document}\n'
        start = text.index('First paragraph.'); end = text.index('\n', start) + 1
        marked, block = prepare(text, start, end, 'paragraph')
        damaged = marked + '% TS-BLOCK-BEGIN broken\n'
        row = index_target(damaged, block['id'])
        self.assertEqual(damaged[row['start']:row['end']], 'First paragraph.\n')
        with self.assertRaises(ValueError):
            index_target(damaged[:row['end']] + '% TS-BLOCK-BEGIN broken\n' + damaged[row['end']:], block['id'])
        with self.assertRaises(ValueError):
            index_target(damaged + marked[row['marker_start']:row['marker_end']], block['id'])

    def test_question_container_allows_nested_blocks_but_not_crossing_boundaries(self):
        from review_blocks import index, prepare
        text = '\\begin{document}\nQuestion.\n\nFirst response.\n\nSecond response.\n\\end{document}\n'
        start = text.index('Question.'); end = text.index('\\end{document}')
        text, container = prepare(text, start, end, 'question')
        first = text.index('First response.'); first_end = text.index('\n', first) + 1
        nested, child = prepare(text, first, first_end, 'paragraph')
        self.assertEqual(index(nested)[child['id']]['parent'], container['id'])
        with self.assertRaisesRegex(ValueError, '只有审稿问题容器'):
            prepare(nested, nested.index('First response.'), nested.index('\n', nested.index('First response.')) + 1, 'paragraph')
        with self.assertRaisesRegex(ValueError, '错配'):
            prepare(text, first, len(text), 'question')

    def test_new_sidecar_requires_explicit_initialization_and_preserves_source(self):
        root = Path(tempfile.mkdtemp(prefix='sidecar-new-', dir=ROOT))
        source = root / 'main.tex'
        source.write_bytes(b'\\documentclass{article}\r\n\\begin{document}\r\nText.\r\n\\end{document}\r\n')
        before = source.read_bytes()
        with self.assertRaisesRegex(Conflict, 'missing'):
            Review(root, '.codex-review/state.json')
        r = Review(root, '.codex-review/state.json', initialize=True)
        with r.writer_lock():
            r = Review(root, '.codex-review/state.json', initialize=True)
            updated, _ = r.begin('first', ['main.tex'])
            r.persist(updated, digest(r.raw))
        self.assertEqual(source.read_bytes(), before)
        self.assertEqual(Review(root, '.codex-review/state.json').state['schema'], 3)
        self.assertEqual(Review(root, '.codex-review/state.json').state['rounds'][-1]['name'], 'first')
        self.assertFalse(Review(root, '.codex-review/state.json').interrupted)

    def test_old_owner_cannot_write_while_external_state_exists(self):
        state = dict(self.review().state, schema=3)
        sidecar = self.root / '.codex-review' / 'state.json'
        sidecar.write_text(json.dumps(state), encoding='utf-8')
        before = (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, '外置审核状态已存在'):
            self.review()
        with self.assertRaisesRegex(Conflict, '同时存在'):
            Review(self.root, '.codex-review/state.json', 'missing-git')
        self.assertEqual((self.root / 'reply.tex').read_bytes(), before)
        owner = self.root / 'reply.tex'
        owner.write_text(''.join(line for line in owner.read_text(encoding='utf-8').splitlines(keepends=True)
                                 if not line.startswith('% CODEX-REVIEW-DATA ')), encoding='utf-8', newline='')
        routed = self.review()
        self.assertTrue(routed.sidecar)
        self.assertEqual(routed.state_rel, '.codex-review/state.json')

    def test_finalize_failure_after_source_write_requires_checked_recovery(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model is strong and fast.')
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,
            'end':text.index('\n',start)+1,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        updated, item=r.propose({'file':'main.tex','kind':'manuscript',
            'block_id':block['block_id'],'before':'The model is strong and fast.','after':'The model is reliable.'})
        r.persist(updated,digest(r.raw))
        r=review(); version=r.state['edits'][item['id']]['versions'][-1]
        updated,_=r.decide([item['id']],[],{item['id']:version})
        write=FakeHostSession.write
        def fail_final(path,raw):
            if path == self.root/'.codex-review'/'state.json': raise PermissionError('simulated finalize rename EPERM')
            write(path,raw)
        with patch.object(FakeHostSession,'write',side_effect=fail_final):
            with self.assertRaisesRegex(Conflict,'simulated finalize rename EPERM'):
                r.persist(updated,digest(r.raw))
        interrupted=review(); self.assertTrue(interrupted.interrupted)
        self.assertIn('The model is reliable.',(self.root/'main.tex').read_text(encoding='utf-8'))
        transaction=interrupted.state['transaction']; commit=transaction['commit']
        self.assertEqual((self.root/'main.tex').read_bytes(),interrupted.object_bytes(commit,'0-new'))
        self.assertNotEqual(interrupted.object_bytes(commit,'0-old'),interrupted.object_bytes(commit,'0-new'))
        intended=(self.root/'main.tex').read_bytes()
        (self.root/'main.tex').write_bytes(intended+b'author change\n')
        with self.assertRaisesRegex(Conflict,'author/concurrent edits'):
            interrupted.recover(digest(interrupted.raw))
        self.assertTrue(review().interrupted)
        (self.root/'main.tex').write_bytes(intended)
        interrupted=review();self.assertTrue(interrupted.recover(digest(interrupted.raw))['recovered'])
        self.assertFalse(review().interrupted)
        self.assertEqual((self.root/'main.tex').read_bytes(),intended)
        self.assertEqual(review().state['edits'][item['id']]['status'],'accepted')

    def test_sidecar_metadata_and_source_transaction_are_separate(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        legacy = self.review()
        state = dict(legacy.state, schema=3)
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(state)
        owner = (self.root / 'reply.tex').read_bytes()
        def review():
            return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review()
        text = r.read('main.tex')
        start = text.index('The model is strong and fast.')
        end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)})
        r.persist(updated, digest(r.raw))
        original = (self.root / 'main.tex').read_bytes()
        r = review()
        updated, result = r.propose({'file': 'main.tex', 'kind': 'manuscript',
            'block_id': block['block_id'], 'before': 'The model is strong and fast.', 'after': 'The model is reliable.'})
        r.persist(updated, digest(r.raw))
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        source = self.root / 'main.tex'
        source.write_bytes(source.read_bytes().replace(b'Unchanged context before.', b'Author edited outside the block.'))
        original = source.read_bytes()
        r = review()
        unchanged_state = r.raw
        self.assertTrue(r.inspect(result['id'])['source_match'])
        self.assertEqual(review().raw, unchanged_state)
        r = review()
        version = r.state['edits'][result['id']]['versions'][-1]
        updated, _ = r.feedback({'id':result['id'], 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'事务前批注'})
        r.persist(updated, digest(r.raw))
        r = review()
        updated, _ = r.feedback({'id':result['id'], 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'事务中保留的暂留批注'})
        r.state['edits'][result['id']]['requests'][-1]['held'] = True
        r.persist(updated, digest(r.raw))
        r = review()
        updated, _ = r.decide([result['id']], [], {result['id']: version})
        write = FakeHostSession.write
        def interrupt(path, raw):
            if path.name == 'main.tex':
                raise OSError('simulated interruption')
            write(path, raw)
        with patch.object(FakeHostSession, 'write', side_effect=interrupt):
            with self.assertRaisesRegex(Conflict, 'simulated interruption'):
                r.persist(updated, digest(r.raw))
        interrupted = review()
        self.assertTrue(interrupted.interrupted)
        snapshot = json.loads((interrupted.object_root / (interrupted.state['transaction']['commit'] + '.json')).read_text(encoding='utf-8'))
        self.assertNotIn('state-before', snapshot['files'])
        (self.root / 'main.tex').write_text('Author edited after interruption.\n', encoding='utf-8')
        with self.assertRaisesRegex(Conflict, 'author/concurrent edits'):
            interrupted.recover(digest(interrupted.raw))
        self.assertEqual((self.root / 'main.tex').read_text(encoding='utf-8'), 'Author edited after interruption.\n')
        (self.root / 'main.tex').write_bytes(original)
        interrupted = review()
        interrupted.recover(digest(interrupted.raw))
        self.assertIn('The model is reliable.', review().read('main.tex'))
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        self.assertNotIn('transaction', review().state)
        self.assertEqual([n['text'] for n in review().state['edits'][result['id']]['requests']], ['事务中保留的暂留批注'])
        self.assertNotIn('auto_backup_projection_error', review().state)

    def test_exact_quote_recovers_missing_marker_but_rejects_changed_prose(self):
        from review_blocks import prepare, index
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex')
        start = text.index('The model is strong and fast.'); end = text.index('\n', start) + 1
        marked, row = prepare(text, start, end, 'paragraph')
        block = {'block_id': row['id']}
        r.state.setdefault('blocks', {})[row['id']] = {'file': 'main.tex', 'kind': 'paragraph'}
        r.remember_block(marked, 'main.tex', index(marked)[row['id']])
        r.persist({'main.tex': marked}, digest(r.raw))
        r = review(); updated, result = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable.'}); r.persist(updated, digest(r.raw))
        file = self.root / 'main.tex'; marked = file.read_bytes()
        file.write_bytes(marked.replace(b'strong and fast', b'changed by author'))
        r = review(); before_state = r.raw
        self.assertFalse(r.inspect(result['id'])['source_match'])
        with self.assertRaisesRegex(Conflict, '正文已修改'):
            r.decide([result['id']], [], {result['id']: r.state['edits'][result['id']]['versions'][-1]})
        self.assertEqual(review().raw, before_state)
        self.assertIn(b'changed by author', file.read_bytes())
        text = marked.decode('utf-8')
        file.write_bytes(marked + marked)
        self.assertFalse(review().inspect(result['id'])['source_match'], 'copied block identities remain ambiguous')
        row = r.block_row(text, 'main.tex', block['block_id'])
        file.write_bytes((text[:row['marker_start']] + text[row['start']:row['end']] + text[row['marker_end']:]).encode('utf-8'))
        r = review()
        self.assertTrue(r.cards()['cards'][result['id']]['source_match'])
        updated, _ = r.decide([result['id']], [], {result['id']: r.state['edits'][result['id']]['versions'][-1]})
        r.persist(updated, digest(r.raw))
        self.assertIn('The model is reliable.', review().read('main.tex'))
        self.assertTrue(review().inspect(result['id'])['source_match'])

    def test_external_independent_spans_survive_sequential_acceptance(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start)+1
        updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw))
        ids = []
        for before,after in [('strong','reliable'),('fast','efficient')]:
            r = review(); updated,item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':before,'after':after})
            r.persist(updated,digest(r.raw)); ids.append(item['id'])
        self.assertNotIn('% TS-BLOCK-', review().read('main.tex'))
        for id_ in ids:
            r = review(); self.assertTrue(r.inspect(id_)['source_match'])
            updated,_ = r.decide([id_],[],{id_:r.state['edits'][id_]['versions'][-1]}); r.persist(updated,digest(r.raw))
        self.assertIn('The model is reliable and efficient.',review().read('main.tex'))

    def test_disjoint_author_edit_maps_only_the_unchanged_candidate_span(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)}); r.persist(updated,digest(r.raw))
        r=review(); updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'fast','after':'efficient'}); r.persist(updated,digest(r.raw))
        file=self.root/'main.tex'; file.write_bytes(file.read_bytes().replace(b'strong',b'very reliable'))
        r=review(); card=r.inspect(item['id'],source=True); self.assertTrue(card['source_match'])
        version = card['version']; generation = r.state['edits'][item['id']]['generation']
        updated, synced = r.sync_saved({'main.tex':r.source_digest(r.read('main.tex'))})
        self.assertTrue(synced['changed']); self.assertEqual(synced['conflicts'], [])
        r.persist(updated,digest(r.raw)); r=review(); card=r.inspect(item['id'],source=True)
        self.assertEqual(card['version'], version)
        self.assertEqual(r.state['edits'][item['id']]['generation'], generation)
        updated,_=r.decide([item['id']],[],{item['id']:card['version']}); r.persist(updated,digest(r.raw))
        self.assertIn('very reliable and efficient',review().read('main.tex'))

    def test_single_paragraph_replacement_keeps_source_boundary_line_breaks(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        def apply(method, *args):
            r=review(); changed,result=getattr(r,method)(*args); r.persist(changed,digest(r.raw)); return result
        r=review(); text=r.read('main.tex'); start=text.index('The model is strong and fast.')
        end=text.index('\n',start)+1; original=text[start:end]
        block=apply('prepare_block',{'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        item=apply('propose',{'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                              'before':original,'after':'The model is reliable and efficient.\n\n'})
        r=review(); candidate=r.contents(r.state['edits'][item['id']]['versions'][-1],'candidate.tex')
        self.assertEqual(candidate.replace('\r\n','\n'),'The model is reliable and efficient.\n')
        updated,_=r.decide([item['id']],[],{item['id']:r.state['edits'][item['id']]['versions'][-1]})
        r.persist(updated,digest(r.raw)); result=review().read('main.tex')
        self.assertNotIn('\n\nThe model is reliable and efficient.\n\n',result)

    def test_explicitly_restore_a_missing_block_identity(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model is strong and fast.')
        end = text.index('\n',start)+1
        updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)}); r.persist(updated,digest(r.raw))
        r = review(); updated, item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','after':'The model is reliable.'}); r.persist(updated,digest(r.raw))
        from review_blocks import index
        source = self.root/'main.tex'; text = source.read_bytes().decode('utf-8')
        row = r.block_row(text, 'main.tex', block['block_id'])
        source.write_bytes((text[:row['marker_start']] + text[row['start']:row['end']] + text[row['marker_end']:]).encode('utf-8'))
        r = review(); text = r.read('main.tex'); start = text.index('The model is strong and fast.')
        end = text.index('\n',start)+1
        spec = {'file':'main.tex','block_id':block['block_id'],'source_revision':r.source_digest(text),'restore':True,'start':start,'end':end}
        before = r.raw; _, preview = r.reassociate_block(spec)
        self.assertEqual(review().raw,before); self.assertTrue(preview['restored'])
        r = review(); updated, _ = r.reassociate_block(spec); r.persist(updated,digest(r.raw))
        r = review(); self.assertTrue(r.inspect(item['id'])['source_match'])
        self.assertEqual(r.state['edits'][item['id']]['block_id'],block['block_id'])


    def test_explicitly_reassociate_a_uniquely_moved_block(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n',start)+1
        updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)}); r.persist(updated,digest(r.raw))
        r = review(); updated, item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','after':'The model is reliable.'}); r.persist(updated,digest(r.raw))
        main, reply = self.root/'main.tex', self.root/'reply.tex'
        text = review().read('main.tex'); row = review().block_row(text,'main.tex',block['block_id']); snippet=text[row['start']:row['end']]
        main.write_text(text[:row['start']]+text[row['end']:],encoding='utf-8',newline='')
        reply.write_text(reply.read_text(encoding='utf-8').replace('\\end{document}',snippet+'\\end{document}'),encoding='utf-8',newline='')
        r = review(); text = r.read('reply.tex'); start=text.index(snippet)
        spec = {'file':'reply.tex','block_id':block['block_id'],'source_revision':r.source_digest(text),'start':start,'end':start+len(snippet)}
        updated, result = r.reassociate_block(spec); self.assertEqual(result['ids'],[item['id']]); r.persist(updated,digest(r.raw))
        r = review(); self.assertEqual(r.state['edits'][item['id']]['file'],'reply.tex'); self.assertTrue(r.inspect(item['id'])['source_match'])
    def test_sidecar_backup_preserves_source_conflicts_and_backup_journal(self):
        from review_archive import backup, restore
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable.'}); r.persist(updated, digest(r.raw))
        source = self.root / 'main.tex'; source.write_bytes(source.read_bytes().replace(b'strong and fast', b'author edit'))
        journal = self.root / '.codex-review' / 'automatic-backup.json'
        journal.write_text(json.dumps({'session': review().state['session'], 'status': {'state': 'idle'}}), encoding='utf-8')
        archive = self.root.parent / (self.root.name + '-conflict.zip')
        backup(self.root, '.codex-review/state.json', archive, 'missing-git')
        destination = self.root.parent / (self.root.name + '-conflict-restored')
        result = restore(archive, destination, 'missing-git')
        self.assertEqual(result['source_conflicts'], [item['id']])
        self.assertEqual((destination / 'main.tex').read_bytes(), source.read_bytes())
        self.assertEqual((destination / '.codex-review' / 'automatic-backup.json').read_bytes(), journal.read_bytes())
        self.assertEqual(Review(destination, '.codex-review/state.json').state['edits'][item['id']]['status'], 'pending')

    def test_sidecar_projection_does_not_guess_identical_text_in_old_snapshot(self):
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        source = self.root / 'main.tex'
        source.write_bytes(source.read_bytes().replace(b'Unchanged context before.', b'Author changed outside the block.'))
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable.'}); r.persist(updated, digest(r.raw))
        r = review(); version = r.state['edits'][item['id']]['versions'][-1]
        updated, _ = r.decide([item['id']], [], {item['id']: version}); r.persist(updated, digest(r.raw))
        r = review()
        self.assertNotIn('auto_backup_projection_error', r.state)
        self.assertIn('Author changed outside the block.', r.read('main.tex'))
        self.assertIn('The model is reliable.', r.read('main.tex'))

    def test_saved_backup_decision_skips_old_projection_without_claiming_it_is_current(self):
        import io
        from unittest.mock import patch
        import auto_backup, source_review
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        source = self.root / 'main.tex'
        source.write_bytes(source.read_bytes().replace(b'Unchanged context before.', b'Author changed outside the block.'))
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); r = review()
        updated, item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                   'before':'strong','after':'reliable'})
        r.persist(updated, digest(r.raw)); r = review()
        projection = r.state['auto_backup_projection']
        old_text = r.contents(projection, 'main.tex')
        self.assertNotEqual(old_text, text)
        original = Review.locate_edit
        def locate_current_only(instance, value, *args):
            self.assertNotEqual(value, old_text, 'the old backup projection must not be located in the foreground')
            return original(instance, value, *args)
        version = r.state['edits'][item['id']]['versions'][-1]
        args = ['source_review.py','--project',str(self.root),'--state','.codex-review/state.json',
                '--expect',digest(r.raw),'--apply','decide-batch','--return-cards','--saved-backup']
        spec = {'items':[{'id':item['id'],'version':version,'option':'A'}]}
        output = io.StringIO()
        with patch.object(sys,'argv',args), patch.object(sys,'stdin',io.StringIO(json.dumps(spec))), \
                patch.object(sys,'stdout',output), patch.object(Review,'locate_edit',locate_current_only):
            source_review.main()
        self.assertTrue(json.loads(output.getvalue())['applied']); r = review()
        self.assertEqual(r.state['auto_backup_projection'], projection)
        self.assertTrue(r.state['auto_backup_projection_frozen'])
        self.assertNotIn('auto_backup_projection_error', r.state)
        self.assertIn('Author changed outside the block.', r.read('main.tex'))
        self.assertIn('reliable', r.read('main.tex'))
        data = {}; auto_backup.prepare(r, data, 'unused'); self.assertNotIn('job', data)
        r.state['auto_backup_projection_error'] = 'fixture real projection conflict'
        updated, later = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                    'before':'fast','after':'compact'})
        r.persist(updated, digest(r.raw)); r = review()
        version = r.state['edits'][later['id']]['versions'][-1]
        args[args.index('--expect')+1] = digest(r.raw)
        spec = {'items':[{'id':later['id'],'version':version,'option':'A'}]}
        with patch.object(sys,'argv',args), patch.object(sys,'stdin',io.StringIO(json.dumps(spec))), patch.object(sys,'stdout',io.StringIO()):
            source_review.main()
        r = review(); self.assertEqual(r.state['auto_backup_projection_error'], 'fixture real projection conflict')
        with self.assertRaisesRegex(Conflict, '投影需核对'):
            auto_backup.prepare(r, {}, 'unused')

    def test_saved_backup_preserves_unprepared_legacy_request(self):
        import io
        from unittest.mock import patch
        import auto_backup, source_review
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        updated,old=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'fast','after':'compact'})
        r.persist(updated,digest(r.raw));r=review()
        old_version=r.state['edits'][old['id']]['versions'][-1]
        updated,_=r.decide([old['id']],[],{old['id']:old_version},'A');r.persist(updated,digest(r.raw));r=review()
        before={key:r.state[key] for key in ('auto_backup_requested','auto_backup_base','auto_backup_items')}
        expected={};auto_backup.prepare(r,expected,'fixture-parent')
        self.assertEqual(expected['job']['items'],{old['id']:old_version})
        updated,new=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'strong','after':'reliable'})
        r.persist(updated,digest(r.raw));r=review()
        version=r.state['edits'][new['id']]['versions'][-1]
        args=['source_review.py','--project',str(self.root),'--state','.codex-review/state.json',
              '--expect',digest(r.raw),'--apply','decide-batch','--saved-backup']
        spec={'items':[{'id':new['id'],'version':version,'option':'A'}]}
        with patch.object(sys,'argv',args),patch.object(sys,'stdin',io.StringIO(json.dumps(spec))),patch.object(sys,'stdout',io.StringIO()):
            source_review.main()
        r=review(); self.assertTrue(r.state['auto_backup_projection_frozen'])
        self.assertEqual({key:r.state[key] for key in before},before)
        actual={};auto_backup.prepare(r,actual,'fixture-parent')
        self.assertEqual(actual['job'],expected['job'])
        output=io.StringIO()
        args=['auto_backup.py','--project',str(self.root),'--state','.codex-review/state.json','--git','missing-git','prepare']
        with patch.object(sys,'argv',args),patch.object(sys,'stdin',io.StringIO(json.dumps({'parent':'fixture-parent'}))),patch.object(sys,'stdout',output):
            auto_backup.main()
        self.assertEqual(json.loads(output.getvalue())['job'],expected['job'])
        old_text=r.contents(actual['job']['source'],'main.tex')
        self.assertIn('compact',old_text);self.assertNotIn('reliable',old_text)
        self.assertIn('reliable',r.read('main.tex'))
        updated,later=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'compact','after':'concise'})
        r.persist(updated,digest(r.raw));r=review()
        updated,_=r.decide([later['id']],[],{later['id']:r.state['edits'][later['id']]['versions'][-1]},'A')
        r.persist(updated,digest(r.raw));r=review()
        self.assertEqual({key:r.state[key] for key in before},before)
        self.assertIn('concise',r.read('main.tex'))

    def test_unbound_sidecar_item_remains_visible_as_conflict(self):
        id_ = self.proposal()
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        data = r.inspect(id_)
        self.assertFalse(data['source_match'])
        self.assertIn('没有已登记', data['block_conflict'])
        self.assertEqual(data['candidate'], 'The model is reliable and compact.')
        self.assertFalse(r.cards()['cards'][id_]['source_match'])

    def test_sidecar_checkpoint_compacts_only_safe_completed_history(self):
        import copy
        from review_checkpoint import compact
        id_ = self.proposal()
        sidecar = self.root / '.codex-review' / 'state.json'
        state = dict(self.review().state, schema=3)
        edit = state['edits'][id_]; edit['status'] = 'accepted'; version = edit['versions'][-1]
        edit['requests'] = [{'version': version, 'status': 'resolved', 'text': 'Preserve history'}]
        edit['questions'] = [{'id':'Q1','file':'reply.tex','quote':'Thank you.'}]
        state['edits']['2'] = copy.deepcopy(edit)
        state['edits']['2']['requests'][0]['status'] = 'open'
        state['edits']['2']['requests'][0]['held'] = True
        state['edits']['3'] = copy.deepcopy(edit)
        state['edits']['3']['freshness'] = 'needs-recheck'
        state['edits']['4'] = copy.deepcopy(edit)  # Not in this verified checkpoint.
        state['edits']['5'] = copy.deepcopy(edit)
        state['edits']['6'] = copy.deepcopy(edit)
        state['edits']['6']['status'] = 'pending'
        state['edits']['6']['deps'] = ['5']
        state['next'][0] = 7
        edit['migration_item_id'] = id_
        edit['option_migration'] = {version:{'A':{'source':'fixture'}}}
        state['option_migration_manifest'] = {id_:{version:['A']}}
        state['approved_migration_rules'] = {'fixture':{'source':'fixture', 'entry_digest':'proof'}}
        state['auto_backup_projection_frozen'] = True
        protected = copy.deepcopy({i: state['edits'][i] for i in ('2','3','4','5','6')})
        state['rounds'].insert(0, copy.deepcopy(state['rounds'][0]))
        state['pending_backup'] = {'commit': 'fixture-commit', 'files': {}, 'accepted': {id_: version},
                                   'closed': {i: {'status': 'accepted', 'version': version} for i in (id_, '2', '3', '5')}}
        self.install_sidecar(state)
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        r.git = lambda *args: b'fixture-commit\n'
        _, result = compact(r)
        self.assertNotIn('auto_backup_projection_frozen',r.state)
        self.assertEqual(result['removed_ids'], [])
        self.assertEqual(len(r.state['rounds']), 1)
        self.assertEqual(r.state['edits'][id_]['versions'], [])
        self.assertNotIn('option_migration', r.state['edits'][id_])
        self.assertNotIn('option_migration_manifest', r.state)
        self.assertEqual(r.state['approved_migration_rules']['fixture']['entry_digest'], 'proof')
        self.assertNotIn('requests', r.state['edits'][id_])
        self.assertEqual(r.state['edits'][id_]['questions'][0]['id'], 'Q1')
        self.assertEqual(r.state['edits'][id_]['checkpoint'], 'fixture-commit')
        self.assertEqual({i: r.state['edits'][i] for i in protected}, protected)
        r.persist({}, digest(r.raw))
        persisted = Review(self.root, '.codex-review/state.json', 'missing-git').state
        self.assertEqual(persisted['edits'][id_]['versions'], [])
        self.assertEqual({i: persisted['edits'][i] for i in protected}, protected)

    def test_block_question_association_requires_verified_exact_quote(self):
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        spec = {'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                'source_revision': r.source_digest(text), 'questions': [{'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you.'}]}
        updated, result = r.prepare_block(spec)
        self.assertEqual(r.state['blocks'][result['block_id']]['questions'], spec['questions'])
        r.persist(updated, digest(r.raw))
        r = Review(self.root, '.codex-review/state.json', 'missing-git'); text = r.read('main.tex')
        spec.update(start=text.index('Unchanged context before.'), end=text.index('\n', text.index('Unchanged context before.')) + 1,
                    source_revision=r.source_digest(text), questions=[{'id': 'R1-Q2', 'file': 'reply.tex', 'quote': 'Not in the source.'}])
        with self.assertRaisesRegex(Conflict, 'match its actual source uniquely'):
            r.prepare_block(spec)

    def test_sidecar_block_in_old_owner_preserves_header_and_exact_offsets(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('reply.tex'); header = text[:text.index('\\documentclass')]
        start = text.index('Thank you.'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'reply.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        self.assertTrue((self.root / 'reply.tex').read_bytes().decode('utf-8').startswith(header))
        r = review(); updated, result = r.propose({'file': 'reply.tex', 'kind': 'response', 'block_id': block['block_id'],
                                                   'before': 'Thank you.', 'after': 'We thank the reviewer.'})
        r.persist(updated, digest(r.raw))
        item = review().inspect(result['id'], source=True)
        self.assertEqual(item['source']['text'][item['source']['start']:item['source']['end']], 'Thank you.')

    def test_sidecar_checkpoint_keeps_author_review_comments(self):
        from review_checkpoint import source_text
        text = ('% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-PLAN keep this author note\n'
                '% CODEX-REVIEW-SOURCE-ONLY: accepted-content\n% CODEX-REVIEW-STATE-END\nText.\n')
        self.assertEqual(source_text(text, sidecar=True), '% CODEX-REVIEW-PLAN keep this author note\nText.\n')

    def test_preparing_block_alone_is_not_a_source_checkpoint(self):
        from review_checkpoint import plan
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, _ = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                      'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        result = plan(review())
        self.assertEqual(result['manual_files'], [])
        self.assertEqual(result['accepted'], {})

    def test_conflict_in_one_fixed_block_does_not_block_another(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        blocks = []
        for excerpt in ('The model is strong and fast.', 'Unchanged context after.'):
            r = review(); text = r.read('main.tex'); start = text.index(excerpt); end = text.index('\n', start) + 1
            updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                              'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw)); blocks.append(block['block_id'])
        r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': blocks[0],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable.'}); r.persist(updated, digest(r.raw))
        source = self.root / 'main.tex'; source.write_bytes(source.read_bytes().replace(b'strong and fast', b'changed by author'))
        r = review(); self.assertFalse(r.inspect(item['id'])['source_match'])
        updated, second = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': blocks[1],
            'before': 'Unchanged context after.', 'after': 'Revised context after.'}); r.persist(updated, digest(r.raw))
        self.assertEqual(review().state['edits'][second['id']]['status'], 'pending')

    def test_two_insertions_in_same_slot_keep_order_and_remaining_candidate(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); point = text.index('Unchanged context after.')
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'slot', 'start': point, 'end': point,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        ids = []
        for addition in ('First addition.\n', 'Second addition.\n'):
            r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
                                                     'before': '', 'after': addition}); r.persist(updated, digest(r.raw)); ids.append(item['id'])
        r = review(); first_version = r.state['edits'][ids[0]]['versions'][-1]
        updated, _ = r.decide([ids[0]], [], {ids[0]: first_version}); r.persist(updated, digest(r.raw))
        r = review(); self.assertTrue(r.inspect(ids[1])['source_match'])
        second_version = r.state['edits'][ids[1]]['versions'][-1]
        updated, _ = r.decide([ids[1]], [], {ids[1]: second_version}); r.persist(updated, digest(r.raw))
        self.assertIn('First addition.\nSecond addition.\n', review().read('main.tex').replace('\r\n', '\n'))
        self.assertNotIn(b'\n', (self.root / 'main.tex').read_bytes().replace(b'\r\n', b''))

    def test_template_start_ai_addition_uses_external_slot_and_preserves_template(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        source = self.root / 'main.tex'
        template = '\\documentclass{article}\n\\begin{document}\nTemplate section.\n\\end{document}\n'
        source.write_text(template, encoding='utf-8')
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); point = text.index('\\end{document}')
        changed, block = r.prepare_block({'file':'main.tex', 'kind':'slot', 'start':point, 'end':point,
                                          'source_revision':r.source_digest(text)})
        r.persist(changed, digest(r.raw))
        self.assertEqual(source.read_text(encoding='utf-8'), template)
        r = review(); changed, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
            'before':'', 'after':'AI drafted paragraph.\n'})
        r.persist(changed, digest(r.raw))
        r = review(); version = r.state['edits'][item['id']]['versions'][-1]
        changed, _ = r.decide([item['id']], [], {item['id']:version}, 'A'); r.persist(changed, digest(r.raw))
        final = source.read_text(encoding='utf-8')
        self.assertIn('Template section.\nAI drafted paragraph.\n\\end{document}', final)
        self.assertNotIn('TS-BLOCK', final)

    def test_sidecar_batch_with_stale_item_changes_no_source_or_decisions(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        ids = []
        for original, candidate in [('The model is strong and fast.', 'The model is reliable.'),
                                    ('Unchanged context after.', 'Revised context after.')]:
            r = review(); text = r.read('main.tex'); start = text.index(original); end = text.index('\n', start) + 1
            updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                              'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
            r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
                                                     'before': original, 'after': candidate}); r.persist(updated, digest(r.raw)); ids.append(item['id'])
        r = review(); before_state = r.raw; before_source = (self.root / 'main.tex').read_bytes()
        versions = {id_: r.state['edits'][id_]['versions'][-1] for id_ in ids}; versions[ids[1]] = 'stale'
        with self.assertRaisesRegex(Conflict, 'Batch preflight failed'):
            r.decide(ids, [], versions)
        self.assertEqual(review().raw, before_state)
        self.assertEqual((self.root / 'main.tex').read_bytes(), before_source)
        self.assertTrue(all(review().state['edits'][id_]['status'] == 'pending' for id_ in ids))

    def test_clean_export_removes_only_review_markers_and_keeps_working_source(self):
        from review_archive import export_sources
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, _ = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                      'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        source = self.root / 'main.tex'; before = source.read_bytes()
        extra = self.root / 'data.dat'; extra.write_bytes(b'extra-data')
        destination = self.root.parent / (self.root.name + '-submission')
        result = export_sources(self.root, destination, ['data.dat'])
        self.assertFalse(result['source_modified']); self.assertEqual(source.read_bytes(), before)
        self.assertNotIn(b'% TS-BLOCK-', (destination / 'main.tex').read_bytes())
        self.assertEqual((destination / 'data.dat').read_bytes(), b'extra-data')
        self.assertFalse((destination / '.codex-review').exists())
        self.assertNotIn(b'CODEX-REVIEW-STATE', (destination / 'reply.tex').read_bytes())
        with self.assertRaisesRegex(Conflict, 'cannot include'):
            export_sources(self.root, self.root.parent / (self.root.name + '-bad-submission'), ['.codex-review/state.json'])
        with self.assertRaisesRegex(Conflict, 'cannot include'):
            export_sources(self.root, self.root.parent / (self.root.name + '-bad-case-submission'), ['.CODEX-REVIEW/state.json'])
        cli_destination = self.root.parent / (self.root.name + '-submission-cli')
        run = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('review_archive.py')),
                              'export', '--repo', str(self.root), '--destination', str(cli_destination)],
                             capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)['exported'], str(cli_destination.resolve()))
        source.write_bytes(before + b'% TS-BLOCK-END id=broken\n')
        invalid = self.root.parent / (self.root.name + '-invalid-submission')
        with self.assertRaisesRegex(Conflict, 'invalid block markers'):
            export_sources(self.root, invalid)
        self.assertFalse(invalid.exists())

    def test_selected_export_expands_unselected_source_without_exporting_it(self):
        from review_archive import export_sources
        block='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
        source=self.root/'excerpt-source.tex'; reply=self.root/'standalone-reply.tex'; style=self.root/'texscholar-excerpt.sty'
        source.write_text('Private outside.\n% TS-BLOCK-BEGIN id='+block+' kind=paragraph\nSelected excerpt.\n% TS-BLOCK-END id='+block+'\nMore private.\n',encoding='utf-8')
        reply.write_text('\\documentclass{article}\n\\TSExcerpt{excerpt-source.tex}{'+block+'}\n',encoding='utf-8')
        style.write_text('%% support\n',encoding='utf-8')
        before={p:p.read_bytes() for p in (source,reply,style)}
        dest=self.root.parent/(self.root.name+'-reply-only')
        result=export_sources(self.root,dest,selected=['standalone-reply.tex','texscholar-excerpt.sty'])
        self.assertEqual(result['files'],['standalone-reply.tex'])
        output=(dest/'standalone-reply.tex').read_text(encoding='utf-8')
        self.assertIn('Selected excerpt.',output); self.assertNotIn('Private outside.',output);self.assertNotIn('More private.',output)
        self.assertFalse((dest/'excerpt-source.tex').exists())
        self.assertEqual(before,{p:p.read_bytes() for p in before})

    def test_selected_export_and_private_snapshot_restore(self):
        from review_archive import export_sources, list_sources, restore
        self.install_sidecar(dict(self.review().state, schema=3))
        originals = {
            'reviewer.txt': b'\xef\xbb\xbfPlease clarify reliability.\r\n',
            'reviewer.md': '# Reviewer 2\n\n请说明限制。\n'.encode('utf-8'),
        }
        for name, raw in originals.items():
            (self.root / name).write_bytes(raw)
        (self.root / 'private.txt').write_text('Unrelated private note', encoding='utf-8')
        (self.root / 'private.md').write_text('Unrelated private draft', encoding='utf-8')
        candidate_question = {'id':'R1-Q1', 'file':'reviewer.txt', 'quote':'Please clarify reliability.'}
        block_question = {'id':'R2-Q1', 'file':'./reviewer.md', 'quote':'请说明限制。'}
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        updated, block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text),
                                        'questions':[block_question]}); r.persist(updated,digest(r.raw))
        r=review(); updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.',
                                          'after':'The model is reliable.','questions':[candidate_question]}); r.persist(updated,digest(r.raw))
        r=review(); version=r.state['edits'][item['id']]['versions'][-1]
        updated,_=r.feedback({'id':item['id'],'version':version,'side':'original','start':0,'end':0,'quote':'','text':'保留此批注'}); r.persist(updated,digest(r.raw))
        (self.root/'private-review.pdf').write_bytes(b'private')
        (self.root/'helper.lua').write_text('-- fictional dependency',encoding='utf-8')
        available={entry['file']:entry['suggested'] for entry in list_sources(self.root)}
        self.assertTrue(available['private-review.pdf']); self.assertFalse(available['helper.lua'])
        selected=['main.tex','helper.lua']; dest=self.root.parent/(self.root.name+'-selected')
        result=export_sources(self.root,dest,selected=selected)
        self.assertEqual(result['files'],sorted(selected)); self.assertFalse((dest/'private-review.pdf').exists())
        self.assertEqual((dest/'helper.lua').read_text(encoding='utf-8'),'-- fictional dependency')
        with self.assertRaises(Conflict): export_sources(self.root,self.root.parent/(self.root.name+'-unsafe'),selected=['main.tex','.codex-review/state.json'])
        before = review().raw
        archive=self.root.parent/(self.root.name+'-private.zip')
        proc=subprocess.run([sys.executable,'-B','-X','utf8',str(Path(__file__).with_name('review_archive.py')),
            'snapshot','--repo',str(self.root),'--state','.codex-review/state.json','--output',str(archive)],capture_output=True,text=True,encoding='utf-8')
        self.assertEqual(proc.returncode,0,proc.stderr)
        restored=self.root.parent/(self.root.name+'-restored'); result=restore(archive,restored,'missing-git')
        old=review(); new=Review(restored,result['state'],'missing-git')
        self.assertEqual(old.raw, before)
        self.assertEqual(new.raw, before)
        self.assertEqual(new.state['edits'][item['id']]['requests'][0]['text'],'保留此批注')
        self.assertEqual(new.contents(new.state['edits'][item['id']]['versions'][-1],'span.json'),old.contents(old.state['edits'][item['id']]['versions'][-1],'span.json'))
        for name, raw in originals.items():
            self.assertEqual((restored / name).read_bytes(), raw)
        self.assertFalse((restored / 'private.txt').exists())
        self.assertFalse((restored / 'private.md').exists())
        cards = new.cards()
        stages = {stage['question']['id']: stage for stage in cards['question_stages']}
        self.assertEqual(stages['R1-Q1']['phase'], '正文审核中')
        self.assertEqual(stages['R2-Q1']['question'], block_question)
        for question in (candidate_question, block_question):
            self.assertIn(question['quote'], cards['stage_sources'][question['file']])
        self.assertEqual(new.question_links([candidate_question, block_question]), [candidate_question, block_question])
        with self.assertRaises(Conflict): restore(archive,restored,'missing-git')

    def test_retired_header_requires_matching_external_state_and_paper_authority(self):
        import base64
        from unittest.mock import patch
        from profile_transition_check import verify
        self.proposal(); state = dict(self.review().state, schema=3, legacy_owner='reply.tex')
        self.install_sidecar(state)
        owner = self.root / 'reply.tex'
        owner.write_bytes(owner.read_bytes().replace(b'% CODEX-REVIEW-STATE-END', b'% CODEX-REVIEW-MIGRATED state=.codex-review/state.json\n% CODEX-REVIEW-STATE-END'))
        external = self.root / '.codex-review/state.json'
        encode = lambda raw: base64.b64encode(raw).decode('ascii')
        plan = {'kind':'retired-review-header','owner':'reply.tex','owner_before':encode(owner.read_bytes()),
                'checks':[{'file':'.codex-review/state.json','before':encode(external.read_bytes())}]}
        authority = {'authority':'paper','status':'confirmed','review_owner':'.codex-review/state.json'}
        with patch('profile_transition_check.scan', return_value=authority):
            self.assertTrue(verify(self.root, self.root.parent, plan)['verified'])
            bad = {**plan, 'checks':[{'file':'.codex-review/state.json','before':encode(b'old')}]}
            with self.assertRaisesRegex(ValueError, '状态已变化'): verify(self.root, self.root.parent, bad)
            owner.write_bytes(owner.read_bytes().replace(b'manuscript=2', b'manuscript=9'))
            bad = {**plan, 'owner_before':encode(owner.read_bytes())}
            with self.assertRaisesRegex(ValueError, '计数'): verify(self.root, self.root.parent, bad)
        with patch('profile_transition_check.scan', return_value={**authority,'authority':'legacy'}):
            owner.write_bytes(base64.b64decode(plan['owner_before']))
            with self.assertRaisesRegex(ValueError, '权威'): verify(self.root, self.root.parent, plan)

    def test_migration_preview_keeps_legacy_state_source_and_notes(self):
        from review_migration import preview
        id_ = self.proposal(); r = self.review(); version = r.state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id': id_, 'version': version, 'side': 'original', 'start': 0, 'end': 3,
                                'quote': 'The', 'text': 'Keep the note.'})
        r = self.review(); state = r.raw; source = (self.root / 'main.tex').read_bytes()
        packet = preview(r)
        self.assertEqual(packet['state_sha256'], digest(state))
        self.assertEqual(packet['counts']['notes'], 1)
        self.assertEqual(packet['blocks'][0]['edits'][0]['id'], id_)
        self.assertIn('The model is strong and fast.', packet['blocks'][0]['text'])
        self.assertEqual(packet['conflicts'], [])
        self.assertEqual(self.review().raw, state)
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        self.assertFalse((self.root / '.codex-review' / 'state.json').exists())

    def test_migration_preview_does_not_assign_an_ambiguous_copied_paragraph(self):
        from review_migration import preview
        id_ = self.proposal(); source = self.root / 'main.tex'; raw = source.read_bytes()
        source.write_bytes(raw + raw)
        r = self.review(); state = r.raw; before = source.read_bytes()
        packet = preview(r)
        self.assertEqual(packet['blocks'], [])
        self.assertEqual(packet['conflicts'][0]['id'], id_)
        self.assertEqual(self.review().raw, state)
        self.assertEqual(source.read_bytes(), before)

    def test_migration_preparation_preserves_identity_without_changing_sources(self):
        from review_migration import preview, prepare, transaction
        id_ = self.proposal(); r = self.review()
        before = {name: (self.root / name).read_bytes() for name in ('main.tex','reply.tex')}
        old_edit = json.loads(json.dumps(r.state['edits'][id_]))
        packet = preview(r); prepared = prepare(r, packet)
        edit = prepared['state']['edits'][id_]
        self.assertEqual(edit['versions'], old_edit['versions'])
        self.assertEqual(edit['status'], old_edit['status'])
        self.assertEqual(edit['block_id'], packet['blocks'][0]['block_id'])
        self.assertIn(b'% TS-BLOCK-BEGIN', prepared['sources']['main.tex'])
        self.assertNotIn(b'% CODEX-REVIEW-DATA ', prepared['sources']['reply.tex'])
        self.assertIn(b'% CODEX-REVIEW-MIGRATED ', prepared['sources']['reply.tex'])
        self.assertEqual({name: (self.root / name).read_bytes() for name in before},before)
        self.assertEqual(r.raw, (self.root / 'reply.tex').read_bytes())
        self.assertFalse((self.root / '.codex-review' / 'state.json').exists())
        staged = transaction(r, packet)
        self.assertEqual(len(staged['commit']), 64)
        self.assertEqual(len(staged['plan']), 64)
        self.assertEqual({name: (self.root / name).read_bytes() for name in before},before)

    def test_migration_conflicts_reject_all_paths_before_host_or_write(self):
        from unittest.mock import patch
        from review_migration import preview, prepare, transaction, apply
        id_ = self.proposal(); r = self.review(); version = r.state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id':id_, 'version':version, 'side':'original', 'start':0,
                                'end':3, 'quote':'The', 'text':'Protect this note.'})
        source = self.root / 'main.tex'
        source.write_text(source.read_text(encoding='utf-8').replace('The model is strong and fast.',
                                                                      'Author changed this sentence.'), encoding='utf-8')
        r = self.review(); packet = preview(r)
        self.assertEqual([row['id'] for row in packet['conflicts']], [id_])
        paths = [source, self.root / 'reply.tex']
        before = {path:path.read_bytes() for path in paths}
        objects = {path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}
        for method in (prepare, transaction, apply):
            with patch('review_host_client.HostSession', side_effect=AssertionError('host must not be contacted')):
                with self.assertRaisesRegex(Conflict, '未解决冲突'):
                    method(r, packet)
        with patch('review_host_client.HostSession', side_effect=AssertionError('host must not be contacted')):
            with self.assertRaisesRegex(Conflict, '未解决冲突'):
                apply(r, {**packet, 'conflicts':[]})
        self.assertEqual({path:path.read_bytes() for path in paths}, before)
        self.assertEqual({path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}, objects)
        self.assertFalse((self.root / '.codex-review' / 'state.json').exists())
        self.assertEqual(self.review().state['schema'], 2)
        self.assertEqual(self.review().state['edits'][id_]['requests'][0]['text'], 'Protect this note.')
        support = self.root / 'isolated-support'; support.mkdir()
        (support / 'sitecustomize.py').write_text(
            'import review_host_client\nclass Blocked:\n def __init__(self,*a,**k): raise AssertionError("host forbidden")\nreview_host_client.HostSession=Blocked\n', encoding='utf-8')
        env = dict(os.environ, PYTHONPATH=os.pathsep.join((str(support), str(Path(__file__).parent))))
        command = [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
                   '--project', str(self.root), '--state', 'reply.tex', '--apply', 'migrate-state']
        result = subprocess.run(command, input=json.dumps(packet, ensure_ascii=False).encode('utf-8'),
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('未解决冲突', result.stderr.decode('utf-8'))
        self.assertNotIn('host forbidden', result.stderr.decode('utf-8'))
        self.assertEqual({path:path.read_bytes() for path in paths}, before)
        self.assertEqual({path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}, objects)

    def test_migration_overlapping_blocks_rejects_complete_transaction(self):
        from unittest.mock import patch
        from review_migration import preview, prepare, transaction, apply
        source = self.root / 'main.tex'
        source.write_bytes(('\\documentclass{article}\n\\begin{document}\nIntroductory prose.\n'
                            '\\section{Heading} First detail.\nClosing prose.\n\\end{document}\n').encode('utf-8'))
        for before, after in [('Introductory prose.\n\\section{Heading}', 'Revised introduction.'), ('First detail.', 'Revised detail.')]:
            self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':before, 'after':after})
        r = self.review(); packet = preview(r)
        self.assertEqual({row['id'] for row in packet['conflicts']}, {'1', '2'})
        before = {path:path.read_bytes() for path in (source, self.root / 'reply.tex')}
        objects = {path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}
        for method in (prepare, transaction, apply):
            with patch('review_host_client.HostSession', side_effect=AssertionError('host must not be contacted')):
                with self.assertRaisesRegex(Conflict, '未解决冲突'):
                    method(r, packet)
        self.assertEqual({path:path.read_bytes() for path in before}, before)
        self.assertEqual({path.name:path.read_bytes() for path in (self.root / '.codex-review' / 'objects').iterdir()}, objects)
        self.assertEqual(self.review().state['schema'], 2)
        self.assertFalse((self.root / '.codex-review' / 'state.json').exists())

    def test_migration_keeps_exact_adjacent_line_items(self):
        from review_migration import preview, prepare
        source = self.root / 'main.tex'
        source.write_text('\\documentclass{article}\n\\begin{document}\nFirst sentence.\n'
                          '\\section{Heading} Second sentence.\nThird sentence.\n\\end{document}\n', encoding='utf-8')
        one = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'First sentence.',
                                     'after':'First improved.'})['id']
        two = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'Second sentence.',
                                     'after':'Second improved.'})['id']
        r = self.review(); packet = preview(r)
        self.assertEqual(packet['conflicts'], [])
        prepared = prepare(r, packet)
        self.assertEqual(set(prepared['state']['edits']), {one, two})
        self.assertNotEqual(prepared['state']['edits'][one]['block_id'], prepared['state']['edits'][two]['block_id'])
        self.assertIn(b'First sentence.', prepared['sources']['main.tex'])
        self.assertIn(b'Second sentence.', prepared['sources']['main.tex'])
        for name, raw in prepared['sources'].items():
            (self.root / name).write_bytes(raw)
        (self.root / '.codex-review' / 'state.json').write_bytes(prepared['state_raw'])
        current = Review(self.root, '.codex-review/state.json', 'missing-git')
        version_one = current.state['edits'][one]['versions'][-1]
        version_two = current.state['edits'][two]['versions'][-1]
        updated, _ = current.decide([one], [], {one:version_one})
        current.persist(updated, digest(current.raw))
        current = Review(self.root, '.codex-review/state.json', 'missing-git')
        self.assertEqual(current.state['edits'][two]['versions'][-1], version_two)
        self.assertTrue(current.inspect(two, source=True)['source_match'])

    def test_migration_keeps_inline_insertion_offset(self):
        from review_migration import preview, prepare
        source = self.root / 'main.tex'
        source.write_bytes(b'\\documentclass{article}\n\\begin{document}\nBefore insertion after.\n\\end{document}\n')
        id_ = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'',
                                    'left':'Before ', 'right':'insertion after.', 'after':'new '})['id']
        r = self.review(); packet = preview(r)
        self.assertEqual(packet['conflicts'], [])
        block = next(block for block in packet['blocks'] if block['edits'][0]['id'] == id_)
        self.assertEqual(block['kind'], 'paragraph')
        self.assertEqual(block['edits'][0]['start'], block['edits'][0]['end'])
        prepared = prepare(r, packet)
        anchor = prepared['state']['edits'][id_]['anchor']
        self.assertEqual(anchor['start'], len('Before '))
        self.assertEqual(anchor['start'], anchor['end'])

    def test_migration_shared_line_accept_preserves_other_item(self):
        from review_migration import preview, prepare
        source = self.root / 'main.tex'
        source.write_bytes(b'\\documentclass{article}\n\\begin{document}\nAlpha is clear. Beta is precise.\n\\end{document}\n')
        one = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'Alpha is clear.', 'after':'Alpha is clearer.'})['id']
        two = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'Beta is precise.', 'after':'Beta is more precise.'})['id']
        r = self.review(); packet = preview(r)
        self.assertEqual(packet['conflicts'], [])
        prepared = prepare(r, packet)
        self.assertEqual(prepared['state']['edits'][one]['block_id'], prepared['state']['edits'][two]['block_id'])
        for name, raw in prepared['sources'].items(): (self.root / name).write_bytes(raw)
        (self.root / '.codex-review' / 'state.json').write_bytes(prepared['state_raw'])
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        first = r.state['edits'][one]['versions'][-1]; second = r.state['edits'][two]['versions'][-1]
        updated, _ = r.decide([one], [], {one:first}); r.persist(updated, digest(r.raw))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        self.assertEqual(r.state['edits'][two]['versions'][-1], second)
        self.assertTrue(r.inspect(two, source=True)['source_match'])

    def test_migration_refuses_stale_preview_and_existing_sidecar(self):
        from review_migration import preview, prepare
        self.proposal(); r = self.review(); packet = preview(r)
        source = self.root/'main.tex'; original = source.read_bytes()
        source.write_bytes(original + b'% author change\n')
        with self.assertRaisesRegex(Conflict, '预览|变化'):
            prepare(self.review(), packet)
        source.write_bytes(original)
        state = self.root/'.codex-review'/'state.json'; state.write_bytes(b'{"existing":true}')
        with self.assertRaisesRegex(Conflict, '已存在'):
            prepare(r, packet)
        self.assertEqual(state.read_bytes(),b'{"existing":true}')

    def test_migration_recovery_reconstructs_plan_after_old_data_is_removed(self):
        import base64
        from review_migration import preview, transaction, recovery_preview, _recovery_plan
        self.proposal(); r = self.review(); staged = transaction(r,preview(r))
        wrapper = json.loads((self.root/'.codex-review'/'objects'/(staged['plan']+'.json')).read_bytes())
        plan = json.loads(base64.b64decode(wrapper['files']['migration-plan']))
        decode = lambda value: base64.b64decode(value,validate=True)
        for file in plan['files']:
            (self.root/file['file']).write_bytes(decode(file['after']))
        (self.root/plan['owner']).write_bytes(decode(plan['owner_after']))
        (self.root/'.codex-review'/'state.json').write_bytes(decode(plan['state_pending']))
        info = recovery_preview(self.root)
        self.assertEqual(info['commit'], staged['commit'])
        plan_id, _ = _recovery_plan(self.root, info)
        self.assertEqual(plan_id,staged['plan'])

    def test_migration_preview_reports_real_offsets_in_legacy_owner(self):
        from review_migration import preview
        id_ = self.apply('propose', {'file':'reply.tex', 'kind':'response', 'before':'Thank you.', 'after':'We thank the reviewer.'})['id']
        r = self.review(); packet = preview(r)
        block = next(row for row in packet['blocks'] if row['edits'][0]['id'] == id_)
        owner = (self.root / 'reply.tex').read_bytes().decode('utf-8')
        self.assertEqual(owner[block['source_start']:block['source_end']], block['text'])

    def test_explicit_block_source_save_preserves_candidate(self):
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable.'}); r.persist(updated, digest(r.raw))
        r = review(); card = r.inspect(item['id']); version = card['version']
        spec = {'block_id': block['block_id'], 'source_revision': card['block']['source_revision'], 'text': 'Author rewritten text.\n'}
        updated, saved = r.save_block_source(item['id'], version, spec); r.persist(updated, digest(r.raw))
        self.assertTrue(saved['changed']); self.assertFalse(saved['accepted'])
        r = review(); self.assertEqual(r.state['edits'][item['id']]['versions'], [version])
        self.assertEqual(r.state['edits'][item['id']]['status'], 'pending')
        self.assertFalse(r.inspect(item['id'])['source_match'])
        self.assertIn('Author rewritten text.', r.read('main.tex'))

    def test_saved_block_prefix_reconciles_without_losing_author_text(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                          'source_revision':r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
            'before':'The model is strong and fast.', 'after':'The model is reliable and fast.'}); r.persist(updated, digest(r.raw))
        r = review(); card = r.inspect(item['id']); old = card['version']
        updated, _ = r.save_block_source(item['id'], old, {'block_id':block['block_id'],
            'source_revision':card['block']['source_revision'], 'text':'Author ' + card['block']['text']})
        r.persist(updated, digest(r.raw)); r = review(); revision = r.source_digest(r.read('main.tex'))
        updated, result = r.sync_saved({'main.tex':revision})
        self.assertEqual(result['conflicts'], []); self.assertEqual(len(result['items']), 1)
        r.persist(updated, digest(r.raw)); r = review(); card = r.inspect(item['id'], source=True)
        self.assertTrue(card['source_match']); self.assertEqual(card['original'], 'Author The model is strong and fast.')
        self.assertEqual(card['options'][0]['after'], 'Author The model is reliable and fast.')
        self.assertEqual(r.state['edits'][item['id']]['versions'], [card['version']])
        self.assertEqual(r.state['edits'][item['id']]['generation'], 2)
        with self.assertRaisesRegex(Conflict, 'Version does not belong'):
            r.inspect(item['id'], old)
        updated, _ = r.decide([item['id']], [], {item['id']:card['version']}, 'A'); r.persist(updated, digest(r.raw))
        self.assertIn('Author The model is reliable and fast.', review().read('main.tex'))
        from review_blocks import reconcile
        with self.assertRaisesRegex(ValueError, '重叠'):
            reconcile('The model.\n', 'Author The model.\n', 0, 10, [{'after':'A model.'}])
        with self.assertRaisesRegex(ValueError, '边界'):
            reconcile('prefix|Target.\n', 'prefix|XYZTarget.\n', 7, 14, [{'after':'Method.'}])

    def test_saved_external_block_mirror_tracks_in_place_author_edits_without_history(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model is strong and fast.')
        end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                          'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw))
        r = review(); updated, item = r.propose({'file':'main.tex', 'kind':'manuscript',
            'block_id':block['block_id'], 'before':'strong', 'after':'reliable'})
        r.persist(updated, digest(r.raw))

        source = self.root / 'main.tex'
        source.write_bytes(source.read_bytes().replace(b'fast.', b'quick.'))
        r = review(); text = r.read('main.tex'); revision = r.source_digest(text)
        updated, synced = r.sync_saved({'main.tex':revision})
        self.assertTrue(synced['changed'])
        self.assertEqual(synced['conflicts'], [])
        r.persist(updated, digest(r.raw))

        r = review(); locator = r.state['blocks'][block['block_id']]['locator']
        self.assertEqual(locator['quote'], 'The model is strong and quick.\r\n')
        self.assertEqual(locator['source'], revision)
        self.assertNotIn('snapshot', locator)
        self.assertEqual(r.state['source_mirrors']['main.tex'], text)
        card = r.inspect(item['id'], source=True)
        self.assertTrue(card['source_match'])
        self.assertEqual(card['original'], 'strong')
        self.assertEqual(card['options'][0]['after'], 'reliable')

    def test_manual_saves_without_candidates_replace_only_the_current_mirror(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); objects = set(r.object_root.iterdir())
        for word in ('quick', 'rapid', 'fast'):
            current = text.replace('fast', word)
            (self.root/'main.tex').write_bytes(current.encode('utf-8'))
            r = review(); updated, result = r.sync_saved({'main.tex':r.source_digest(current)})
            self.assertTrue(result['changed']); r.persist(updated, digest(r.raw))
            r = review(); self.assertEqual(r.state['source_mirrors']['main.tex'], current)
            row = r.block_row(current, 'main.tex', block['block_id'])
            self.assertIn(word, current[row['start']:row['end']])
            self.assertEqual(set(r.object_root.iterdir()), objects)
        self.assertEqual(r.cards()['sources']['main.tex'], text)

    def test_editor_mapping_preserves_duplicate_block_identity_and_rejects_stale_base(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text = 'Same paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r=review(); blocks=[]
        for start,end in ((0,16),(16,32)):
            updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
            blocks.append(block['block_id']);r.persist(updated,digest(r.raw));r=review()
        current='Author paragraph.\nSame paragraph.\n';(self.root/'main.tex').write_bytes(current.encode('utf-8'))
        positions={'main.tex':{'base_revision':r.source_digest(text),'blocks':{blocks[0]:{'start':0,'end':18},blocks[1]:{'start':18,'end':34}}}}
        r._editor_witnesses[('main.tex', r.source_digest(text), r.source_digest(current))] = {'blocks':{
            blocks[0]:{'base':{'start':0,'end':16}, 'current':{'start':0,'end':18}},
            blocks[1]:{'base':{'start':16,'end':32}, 'current':{'start':18,'end':34}}}}
        updated,result=r.sync_saved({'main.tex':r.source_digest(current)},positions);self.assertEqual(result['conflicts'],[])
        r.persist(updated,digest(r.raw));r=review()
        self.assertEqual(r.state['blocks'][blocks[0]]['locator']['quote'],'Author paragraph.\n')
        self.assertEqual(r.state['blocks'][blocks[1]]['locator']['quote'],'Same paragraph.\n')
        (self.root/'main.tex').write_bytes((current+'Tail.\n').encode('utf-8'));r=review()
        with self.assertRaisesRegex(Conflict,'基准'):
            r.sync_saved({'main.tex':r.source_digest(r.read('main.tex'))},positions)

    def test_untrusted_positions_cannot_choose_duplicate_block(self):
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text = 'Same paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r = review(); updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':16,'end':32,
                                                        'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw)); current = 'New text.\n' + text
        (self.root/'main.tex').write_bytes(current.encode('utf-8')); r = review()
        forged = {'main.tex':{'base_revision':r.source_digest(text), 'blocks':{block['block_id']:{'start':10,'end':26}}}}
        with patch.object(Review, 'editor_witness', return_value=None), patch('review_blocks.map_block', side_effect=ValueError('ambiguous')):
            updated, result = r.sync_saved({'main.tex':r.source_digest(current)}, forged)
        self.assertTrue(result['changed'])
        self.assertEqual(r.state['blocks'][block['block_id']]['locator']['conflict'], 'ambiguous')

    def test_chapter_block_cache_requires_exact_file_revision_and_registration(self):
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text = 'Same paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r=review(); updated, block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':16,'end':32,
                                                    'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review();identity=block['block_id']
        r.chapter_index.update('main.tex',text)
        row=r.block_row(text,'main.tex',identity)
        with patch.object(r,'_block_row',side_effect=AssertionError('should use validated index')):
            self.assertEqual(r.block_row(text,'main.tex',identity),row)
        r.state['blocks'][identity]['locator']['conflict']='changed registration'
        with patch.object(r,'_block_row',side_effect=Conflict('new registration checked')):
            with self.assertRaisesRegex(Conflict,'new registration checked'):
                r.block_row(text,'main.tex',identity)
        with patch.object(r,'_block_row',side_effect=Conflict('new source checked')):
            with self.assertRaisesRegex(Conflict,'new source checked'):
                r.block_row('Prefix.\n'+text,'main.tex',identity)

    def test_chapter_packet_uses_current_state_and_registered_block(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text='\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nText.\n\\end{document}\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r=review();start=text.index('Text.');end=start+len('Text.\n')
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,
                                       'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        packet=r.chapter_packet(digest(r.raw));entry=packet['files']['main.tex']
        self.assertEqual(entry['revision'],r.source_digest(text))
        self.assertEqual(entry['blocks'][block['block_id']]['section_start'],text.index('\\section{Intro}'))
        self.assertIn('main.tex',packet['roots'])
        with self.assertRaisesRegex(Conflict,'审核状态已变化'):
            r.chapter_packet('0'*64)

    def test_background_snapshot_stays_readable_through_state_publication(self):
        from review_state_io import open_snapshot, read_snapshot_bytes
        state = self.root / '批注-📄.json'
        state.write_bytes(b'old version')
        with open_snapshot(state) as background:
            Review.write(state, b'new version')
            self.assertEqual(background.read(), b'old version')
            self.assertEqual(read_snapshot_bytes(state), b'new version')
        if os.name == 'nt':
            with open_snapshot(state) as background:
                subprocess.run(['node', '-e',
                                "require('./review_host_transaction').replaceStateFile(process.argv[1],Buffer.from('host version'),process.argv[2])",
                                str(state), sys.executable], cwd=Path(__file__).parent, check=True)
                self.assertEqual(background.read(), b'new version')
                self.assertEqual(read_snapshot_bytes(state), b'host version')
            with state.open('rb') as incompatible_reader, self.assertRaises(PermissionError):
                Review.write(state, b'blocked version')
            self.assertEqual(read_snapshot_bytes(state), b'host version')

    def test_out_of_order_edits_use_revision_bound_excerpt_ranges(self):
        from unittest.mock import patch
        import review_excerpts
        self.install_sidecar(dict(self.review().state, schema=3))
        review = Review(self.root, '.codex-review/state.json', 'missing-git')
        ref = r'\TSExcerpt{main.tex}{bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb}'
        text = (r'\section{First}' + '\nEarlier.\n' + r'\section{Last}' + '\n' + ref + '\nLater.\n')
        (self.root / 'main.tex').write_bytes(text.encode())
        packet = review.chapter_packet(digest(review.raw))
        fresh = Review(self.root, '.codex-review/state.json', 'missing-git')
        witness = {'session':fresh.state['session'], 'state_revision':digest(fresh.raw),
                   'file':'main.tex', 'entry':packet['files']['main.tex']}
        with patch('review_host_client.HostSession') as host:
            host.return_value.__enter__.return_value.plugin_operation.return_value = witness
            fresh.load_chapter_index('main.tex', text)
        with patch('review_excerpts.references', wraps=review_excerpts.references) as scan:
            for word in ('Later.', 'Earlier.'):
                at = text.index(word)
                fresh.protect_excerpt_slots('main.tex', text, at, at+len(word), 'Revised.')
            at = text.index(ref)
            with self.assertRaisesRegex(Conflict, '切断'):
                fresh.protect_excerpt_slots('main.tex', text, at+1, at+1, 'x')
            with self.assertRaisesRegex(Conflict, '不能创建、删除或修改'):
                fresh.protect_excerpt_slots('main.tex', text, at, at+len(ref), '')
            self.assertNotIn((text,), [call.args for call in scan.call_args_list])
            changed = ref + '\n' + text
            for _ in range(2):
                with self.assertRaisesRegex(Conflict, '切断'):
                    fresh.protect_excerpt_slots('main.tex', changed, 1, 1, 'x')
            self.assertEqual([call.args for call in scan.call_args_list].count((changed,)), 1)

    def test_batch_durable_receipt_precedes_cards_after_persistence(self):
        import io
        import source_review
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review=lambda: Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        updated,item=r.propose_options({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
            'before':'strong','options':[{'label':'A','after':'reliable','reason':'test'}],'fewer_options_reason':'one'})
        r.persist(updated,digest(r.raw));r=review();version=r.state['edits'][item['id']]['versions'][-1]
        before=digest(r.raw);output=io.StringIO()
        spec={'items':[{'id':item['id'],'version':version,'option':'A'}]}
        argv=['source_review.py','--project',str(self.root),'--state','.codex-review/state.json','--git','missing-git',
              '--apply','--expect',before,'decide-batch','--return-cards','--saved-backup','--durable-receipt']
        def cards(current,*args):
            receipt=json.loads(output.getvalue().splitlines()[0])
            self.assertEqual(receipt['items'],spec['items']);self.assertEqual(receipt['base_state'],before)
            saved=review();self.assertFalse(saved.state.get('transaction'))
            self.assertEqual(saved.state['edits'][item['id']]['status'],'accepted')
            self.assertIn('reliable',saved.read('main.tex'))
            return {}
        with patch.object(sys,'argv',argv),patch.object(sys,'stdin',io.StringIO(json.dumps(spec))),patch.object(sys,'stdout',output),patch.object(Review,'cards',cards):
            source_review.main()
        self.assertEqual(json.loads(output.getvalue().splitlines()[0])['type'],'durable')

    def test_cards_use_witness_for_nonoverlapping_edit_without_document_diff(self):
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text = 'Same paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r = review(); updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':16,'end':32,
                                                        'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw)); r = review()
        updated, item = r.propose_options({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
            'before':'Same paragraph.','options':[{'label':'A','after':'Revised paragraph.','reason':'test'}], 'fewer_options_reason':'one'})
        r.persist(updated,digest(r.raw)); current = 'Prefix.\n' + text
        (self.root/'main.tex').write_bytes(current.encode('utf-8')); r = review()
        witness = {'blocks':{block['block_id']:{'base':{'start':16,'end':32},'current':{'start':24,'end':40}}}}
        with patch.object(Review,'editor_witness',return_value=witness), patch('review_blocks.map_block',side_effect=AssertionError('whole source diff')):
            packet = r.cards()
        card = packet['cards'][item['id']]
        self.assertTrue(card['source_match'])
        self.assertEqual(card['source']['start'],24)

    def test_delegated_mixed_batch_matches_native_text_and_protects_annotations(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review():
            return Review(self.root,'.codex-review/state.json','missing-git')
        rows=[
            ('paragraph','A sentence.','A longer sentence.'),
            ('display',r'\begin{equation}x=1\end{equation}',r'\begin{equation}x=2\end{equation}'),
            ('paragraph',r'\caption{Before}',r'\caption{After}'),
            ('paragraph','Remove this.',''),
            ('slot','','New paragraph.\n'),
            ('paragraph','Keep this.','Pending.')]
        source=self.root/'main.tex'
        text='Heading.\n\n'+'\n\n'.join(old for _,old,_ in rows if old)+'\n'
        source.write_bytes(text.encode('utf8'))
        ops=[]
        for kind,old,new in rows:
            r=review()
            start=text.index(old or 'Keep this.')
            change,block=r.prepare_block(dict(file='main.tex',kind=kind,start=start,
                end=start+len(old)+int(bool(old)),source_revision=r.source_digest(text)))
            r.persist(change,digest(r.raw))
            r=review()
            change,item=r.propose(dict(file='main.tex',kind='manuscript',block_id=block['block_id'],before=old,after=new))
            r.persist(change,digest(r.raw))
            ops.append(dict(id=item['id'],version=r.state['edits'][item['id']]['versions'][-1],option='A'))
        for op in [ops[0],ops[-1]]:
            r=review()
            change,_=r.feedback(dict(id=op['id'],version=op['version'],side='original',start=0,end=0,quote='',text='作者意见'))
            r.persist(change,digest(r.raw))
        r=review()
        notes=r.state['edits'][ops[0]['id']]['requests']
        notes.append({**notes[0],'id':'held-note','held':True,'text':'暂留意见'})
        r.persist({},digest(r.raw))
        source.write_bytes(text.replace('Heading.', 'Author heading.').encode('utf8'))
        selected=ops[:-1][::-1]
        ids=[op['id'] for op in selected]
        versions={op['id']:op['version'] for op in selected}
        choices={op['id']:op['option'] for op in selected}
        gui,_=review().decide(ids,[],versions,choices,True)
        r=review()
        before=r.state
        change,result=r.decide(ids,[],versions,choices,True,preserve_feedback=True)
        self.assertEqual(change,gui)
        self.assertEqual(result['accepted'],ids)
        r.persist(change,digest(r.raw))
        current=review()
        self.assertEqual(current.read('main.tex'),'Author heading.\n\nA longer sentence.\n\n'
            '\\begin{equation}x=2\\end{equation}\n\n\\caption{After}\n\n\n\nNew paragraph.\nKeep this.\n')
        self.assertEqual(current.state['edits'][ops[0]['id']]['requests'],notes)
        self.assertEqual(current.state['edits'][ops[-1]['id']]['requests'],before['edits'][ops[-1]['id']]['requests'])
        self.assertTrue(current.inspect(ops[-1]['id'])['source_match'])
        self.assertEqual(current.state['next'],before['next'])

    def test_decide_batch_cli_checks_question_sources_separately(self):
        import hashlib
        import io
        import source_review
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review=lambda: Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'strong','after':'reliable'})
        r.persist(updated,digest(r.raw));r=review();version=r.state['edits'][item['id']]['versions'][-1]
        question=self.root/'review.md';question.write_text('Original reviewer question','utf-8')
        hash_bytes=lambda raw:hashlib.sha256(raw).hexdigest()
        question_digest=hash_bytes(question.read_bytes());source_digest=hash_bytes((self.root/'main.tex').read_bytes())
        spec={'items':[{'id':item['id'],'version':version,'option':'A'}], 'expected_sources':{'main.tex':source_digest},
              'expected_question_sources':{'review.md':question_digest,'main.tex':source_digest}}
        env=os.environ.copy();env['PYTHONPATH']=os.pathsep.join([str(Path(__file__).resolve().parent.parent/'scripts/test-support'),str(Path(__file__).resolve().parent)])
        cmd=[sys.executable,'-B','-X','utf8',str(Path(__file__).resolve().parent/'source_review.py'),'--project',str(self.root),
             '--state','.codex-review/state.json','--git','missing-git','--apply','--expect',digest(r.raw),'decide-batch','--saved-backup']
        before=(self.root/'main.tex').read_bytes();question.write_text('Changed reviewer question','utf-8')
        stale=subprocess.run(cmd,input=json.dumps(spec).encode('utf8'),stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
        self.assertEqual(stale.returncode,2);self.assertIn('decision_source_changed_before_start',stale.stderr.decode('utf8'))
        self.assertEqual((self.root/'main.tex').read_bytes(),before);self.assertEqual(review().state['edits'][item['id']]['status'],'pending')
        question.write_text('Original reviewer question','utf-8')
        original=Review.question_source; changed=False
        def change_after_read(instance, rel):
            nonlocal changed
            raw=original(instance,rel)
            if rel=='review.md' and not changed:
                changed=True;question.write_text('Changed after preflight','utf-8')
            return raw
        with patch.object(sys,'argv',cmd[4:]), patch.object(sys,'stdin',io.StringIO(json.dumps(spec))), \
                patch.object(sys,'stdout',io.StringIO()), patch.object(Review,'question_source',change_after_read):
            with self.assertRaisesRegex(Conflict,'reviewer-question source modification'):
                source_review.main()
        self.assertEqual((self.root/'main.tex').read_bytes(),before);self.assertEqual(review().state['edits'][item['id']]['status'],'pending')
        question.write_text('Original reviewer question','utf-8')
        accepted=subprocess.run(cmd,input=json.dumps(spec).encode('utf8'),stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env)
        self.assertEqual(accepted.returncode,0,accepted.stderr.decode('utf8'));self.assertEqual(json.loads(accepted.stdout)['accepted'],[item['id']])
        self.assertIn(b'reliable',(self.root/'main.tex').read_bytes());self.assertEqual(question.read_text(encoding='utf8'),'Original reviewer question')

    def test_empty_locator_keeps_existing_mapping_with_editor_witness(self):
        from unittest.mock import patch
        from review_blocks import map_block
        self.install_sidecar(dict(self.review().state, schema=3))
        r = Review(self.root, '.codex-review/state.json', 'missing-git')
        old = 'prefixab'; current = 'prefixabab'
        r.state.setdefault('source_mirrors', {})['main.tex'] = old
        r.state.setdefault('blocks', {})
        for pos in (6, len(old)):
            with self.subTest(position=pos):
                r.state['blocks']['slot'] = {'file':'main.tex', 'kind':'paragraph', 'external':True,
                    'locator':{'start':pos, 'end':pos, 'quote':'', 'source':r.source_digest(old)}}
                witness = {'blocks':{'slot':{'base':{'start':pos,'end':pos},'current':{'start':pos,'end':pos}}}}
                with patch.object(Review, 'editor_witness', return_value=witness):
                    row = r.external_block(current, 'main.tex', 'slot')
                self.assertEqual((row['start'], row['end']), map_block(old, current, pos, pos))
        self.assertEqual(map_block(old, current, 6, 6), (6, 8))

    def test_cards_use_witness_after_nonoverlapping_deletion(self):
        from unittest.mock import patch
        self.install_sidecar(dict(self.review().state, schema=3))
        review = lambda: Review(self.root, '.codex-review/state.json', 'missing-git')
        text = 'Header.\nSame paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r = review(); updated, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':24,'end':40,
                                                        'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw)); r = review()
        updated, item = r.propose_options({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
            'before':'Same paragraph.','options':[{'label':'A','after':'Revised paragraph.','reason':'test'}], 'fewer_options_reason':'one'})
        r.persist(updated,digest(r.raw)); current = text[len('Header.\n'):]
        (self.root/'main.tex').write_bytes(current.encode('utf-8')); r = review()
        witness = {'blocks':{block['block_id']:{'base':{'start':24,'end':40},'current':{'start':16,'end':32}}}}
        with patch.object(Review,'editor_witness',return_value=witness), patch('review_blocks.map_block',side_effect=AssertionError('whole source diff')):
            packet = r.cards()
        self.assertTrue(packet['cards'][item['id']]['source_match'])
        self.assertEqual(packet['cards'][item['id']]['source']['start'],16)

    def test_block_mapping_reuses_exact_document_diff_for_duplicate_blocks(self):
        from unittest.mock import patch
        from review_blocks import changes
        self.install_sidecar(dict(self.review().state, schema=3))
        review=lambda: Review(self.root,'.codex-review/state.json','missing-git')
        text='Heading.\nSame paragraph.\nSame paragraph.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r=review();ids=[]
        for start,end in ((9,25),(25,41)):
            updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
            ids.append(block['block_id']);r.persist(updated,digest(r.raw));r=review()
        current='New heading.\n'+text;(self.root/'main.tex').write_bytes(current.encode('utf-8'))
        r=review()
        with patch('review_blocks.changes',wraps=changes) as diff:
            rows=[r.block_row(current,'main.tex',id_) for id_ in ids]
            self.assertEqual(diff.call_count,1)
        self.assertEqual([(row['start'],row['end']) for row in rows],[(22,38),(38,54)])
        self.assertEqual([current[row['start']:row['end']] for row in rows],['Same paragraph.\n']*2)

    def test_saved_sync_planning_does_not_hold_writer_and_rejects_stale_commit(self):
        import io, threading
        from unittest.mock import patch
        import source_review
        self.install_sidecar(dict(self.review().state, schema=3))
        review=lambda: Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index('The model');end=text.index('\n',start)+1
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw));r=review()
        updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'strong','after':'reliable'})
        r.persist(updated,digest(r.raw))
        source=self.root/'main.tex';raw=source.read_bytes();source.write_bytes(raw+b'Author addition.'+(b'\r\n' if b'\r\n' in raw else b'\n'))
        original=review(); current=original.read('main.tex'); revision=original.source_digest(current)
        entered=threading.Event();release=threading.Event(); errors=[]
        real=Review.sync_saved
        def paused(instance,*args):
            result=real(instance,*args);entered.set();release.wait();return result
        def run():
            try: source_review.main()
            except Exception as error: errors.append(error)
        args=['source_review.py','--project',str(self.root),'--state','.codex-review/state.json',
              '--expect',digest(original.raw),'--apply','sync-saved']
        with patch.object(sys,'argv',args),patch.object(sys,'stdin',io.StringIO(json.dumps({'sources':{'main.tex':revision}}))),patch.object(Review,'sync_saved',paused):
            thread=threading.Thread(target=run);thread.start()
            try:
                self.assertTrue(entered.wait(10))
                front=review();version=front.state['edits'][item['id']]['versions'][-1]
                updated,result=front.decide([item['id']],[],{item['id']:version})
                with front.writer_lock(): front.persist(updated,digest(front.raw))
            finally:
                release.set();thread.join()
        self.assertEqual(len(errors),1)
        self.assertIsInstance(errors[0],Conflict)
        self.assertIn('Concurrent source/state modification',str(errors[0]))
        self.assertEqual(review().state['edits'][item['id']]['status'],'accepted')
        self.assertIn('reliable',source.read_text(encoding='utf-8'))
        self.assertIn('Author addition.',source.read_text(encoding='utf-8'))

    def test_two_batches_keep_exact_options_and_manual_text(self):
        from unittest.mock import patch
        from review_blocks import changes
        self.install_sidecar(dict(self.review().state, schema=3))
        review=lambda: Review(self.root,'.codex-review/state.json','missing-git')
        words=[f'word{index:02d}' for index in range(12)]
        text='Heading.\n'+' '.join(words)+'.\n'
        (self.root/'main.tex').write_bytes(text.encode('utf-8'))
        r=review();start=text.index(words[0]);end=len(text)
        updated,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(updated,digest(r.raw)); ids=[]
        for index,word in enumerate(words):
            r=review();updated,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                'before':word,'options':[{'label':'A','after':f'edit{index:02d}a','reason':'A'},
                                         {'label':'B','after':f'edit{index:02d}b','reason':'B'}],
                'fewer_options_reason':'two exact choices'})
            r.persist(updated,digest(r.raw));ids.append(item['id'])
        (self.root/'main.tex').write_bytes(('Author heading.\n'+' '.join(words)+'.\n').encode('utf-8'))
        diff_counts=[]; reused=[]
        for group in (ids[:8],ids[8:]):
            r=review();versions={id_:r.state['edits'][id_]['versions'][-1] for id_ in group}
            choices={id_:('A' if ids.index(id_)%2==0 else 'B') for id_ in group}
            with patch('review_blocks.changes',wraps=changes) as diff, patch.object(r,'block_changes',wraps=r.block_changes) as requests:
                updated,result=r.decide(group,[],versions,choices)
                pairs=[call.args for call in diff.call_args_list]
                self.assertEqual(len(pairs),len(set(pairs)))
                diff_counts.append(len(pairs))
                reused.append(requests.call_count > diff.call_count)
            self.assertEqual(result['accepted'],group);r.persist(updated,digest(r.raw))
        self.assertGreater(diff_counts[0],0)
        self.assertTrue(any(reused))
        current=(self.root/'main.tex').read_text(encoding='utf-8')
        self.assertTrue(current.startswith('Author heading.\n'))
        self.assertTrue(all(f'edit{index:02d}'+('a' if index%2==0 else 'b') in current for index in range(12)))
        self.assertTrue(all(review().state['edits'][id_]['status']=='accepted' for id_ in ids))

    def test_external_registration_checks_overlap_and_advances_existing_locations(self):
        self.install_sidecar(dict(self.review().state,schema=3))
        review=lambda:Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');a=text.index('The model');b=text.index('\n',a)+1
        spec={'file':'main.tex','kind':'paragraph','start':a,'end':b,'source_revision':r.source_digest(text)}
        updated,first=r.prepare_block(spec);r.persist(updated,digest(r.raw))
        with self.assertRaisesRegex(Conflict,'重叠'):review().prepare_block(spec)
        with self.assertRaisesRegex(Conflict,'ID'):review().prepare_block({**spec,'block_id':'not-a-uuid'})
        current='% 作者😀\n'+text;(self.root/'main.tex').write_bytes(current.encode('utf-8'))
        r=review();a=current.index('Unchanged context after.');b=current.index('\n',a)+1
        updated,_=r.prepare_block({**spec,'start':a,'end':b,'source_revision':r.source_digest(current)})
        r.persist(updated,digest(r.raw));r=review()
        row=r.block_row(current,'main.tex',first['block_id']);self.assertTrue(current[row['start']:row['end']].startswith('The model'))

    def test_block_mapping_handles_line_endings_but_does_not_guess_crossing_edits(self):
        from review_blocks import map_block
        old='Header.\r\nThe model is strong.\r\nTail.\r\n';start=old.index('The');end=old.index('Tail')
        current=old.replace('\r\n','\n').replace('The model','Our model')
        a,b=map_block(old,current,start,end);self.assertEqual(current[a:b],'Our model is strong.\n')
        with self.assertRaisesRegex(ValueError,'边界'):
            map_block(old,'Replacement.\n',start,end)

    def test_strict_unique_append_preserves_exact_block_and_slot_boundaries(self):
        from unittest.mock import patch
        from review_blocks import changes, map_block, map_span
        old = '前😀\r\nSecond.\r\n'; current = old + 'Tail.\r\n'
        start, end = old.index('Second'), len(old)
        with patch('review_blocks.SequenceMatcher', side_effect=AssertionError('unexpected full diff')):
            self.assertEqual(changes(old, current), [(len(old), len(old), 'Tail.\r\n')])
            self.assertEqual(map_block(old, current, start, end), (start, end))
            self.assertEqual(map_block(old, current, len(old), len(old)), (len(old), len(current)))
            self.assertEqual(map_block('prefixab', 'prefixabab', 6, 6), (6, 8))
            self.assertEqual(map_span(old, current, start, end), (start, end))
            with self.assertRaisesRegex(ValueError, '重叠'):
                map_span(old, current, len(old), len(old))
        with self.assertRaises(ValueError):
            map_block(old, current, old.index('\n'), end)

    def test_append_with_repeated_or_normalized_overlapping_source_uses_existing_diff(self):
        from difflib import SequenceMatcher
        from unittest.mock import patch
        from review_blocks import changes, map_block
        with patch('review_blocks.SequenceMatcher', wraps=SequenceMatcher) as matcher:
            changes('abab', 'ababab')
            self.assertTrue(matcher.called)
        with patch('review_blocks.SequenceMatcher', wraps=SequenceMatcher) as matcher:
            with self.assertRaisesRegex(ValueError, '边界'):
                map_block('a\r\na', 'a\r\na\na\na', 0, 1)
            self.assertTrue(matcher.called)
        with patch('review_blocks.SequenceMatcher', wraps=SequenceMatcher) as matcher:
            changes('abcdef', 'abcXdef')
            self.assertTrue(matcher.called)

    def test_block_sync_preserves_nonoverlapping_edits_and_versions(self):
        sidecar = self.root / '.codex-review' / 'state.json'
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file': 'main.tex', 'kind': 'paragraph', 'start': start, 'end': end,
                                          'source_revision': r.source_digest(text)}); r.persist(updated, digest(r.raw))
        r = review(); options = [{'label': 'A', 'after': 'The model is reliable and fast.', 'reason': 'A'},
                                 {'label': 'B', 'after': 'The model is compact and fast.', 'reason': 'B'}]
        updated, item = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': block['block_id'],
            'before': 'The model is strong and fast.', 'options': options, 'fewer_options_reason': 'Two alternatives'}); r.persist(updated, digest(r.raw))
        r = review(); old = r.state['edits'][item['id']]['versions'][-1]
        updated, _ = r.feedback({'id': item['id'], 'version': old, 'side': 'original', 'start': 0, 'end': 3, 'quote': 'The', 'text': 'Keep this note'}); r.persist(updated, digest(r.raw))
        r = review(); updated, _ = r.feedback({'id': item['id'], 'version': old, 'side': 'original', 'start': 24, 'end': 28, 'quote': 'fast', 'text': 'Preserve this exact quote'}); r.persist(updated, digest(r.raw))
        file = self.root / 'main.tex'; file.write_bytes(file.read_bytes().replace(b'The model is strong', b'A model is strong'))
        r = review(); text = r.read('main.tex'); updated, sync = r.sync_block(item['id'], old, r.source_digest(text))
        self.assertTrue(sync['changed']); self.assertEqual(sync['options'][0]['after'], 'A model is reliable and fast.')
        r.persist(updated, digest(r.raw)); r = review()
        edit = r.state['edits'][item['id']]
        self.assertEqual(edit['versions'][0], old); self.assertEqual(edit['requests'][0]['version'], old)
        self.assertTrue(edit['requests'][0]['source_stale']); self.assertTrue(r.inspect(item['id'])['source_match'])
        self.assertFalse(edit['requests'][1].get('source_stale', False))
        unchanged = r.raw; text = r.read('main.tex'); updated, result = r.sync_block(item['id'], edit['versions'][-1], r.source_digest(text))
        self.assertFalse(result['changed']); self.assertEqual(review().raw, unchanged)
        file.write_bytes(file.read_bytes().replace(b'strong', b'powerful'))
        r = review(); text = r.read('main.tex'); before = r.raw
        with self.assertRaisesRegex(Conflict, '重叠'):
            r.sync_block(item['id'], edit['versions'][-1], r.source_digest(text))
        self.assertEqual(review().raw, before)
        self.assertIn(b'powerful', file.read_bytes())

    def test_saved_batch_keeps_conflicts_independent_and_checks_source_cas(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        updated, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                          'source_revision':r.source_digest(text)}); r.persist(updated, digest(r.raw))
        ids = []
        for before, after in [('strong', 'reliable'), ('fast', 'quick')]:
            r = review(); updated, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'],
                'before':before, 'after':after}); r.persist(updated, digest(r.raw)); ids.append(item['id'])
        r = review(); version = r.state['edits'][ids[1]]['versions'][-1]
        updated, _ = r.feedback({'id':ids[1], 'version':version, 'side':'original', 'start':0, 'end':4, 'quote':'fast', 'text':'Keep this note'}); r.persist(updated, digest(r.raw))
        source = self.root / 'main.tex'; source.write_bytes(source.read_bytes().replace(b'strong', b'powerful') + b'% TS-BLOCK-BEGIN broken\n')
        r = review(); revision = r.source_digest(r.read('main.tex')); before = r.raw
        updated, result = r.sync_saved({'main.tex':revision})
        self.assertEqual([x['id'] for x in result['conflicts']], [ids[0]])
        self.assertEqual([x['id'] for x in result['items']], [ids[1]])
        r.persist(updated, digest(r.raw)); r = review()
        self.assertEqual(len(r.state['edits'][ids[0]]['versions']), 1)
        self.assertEqual(r.state['edits'][ids[1]]['versions'], [version])
        self.assertFalse(r.state['edits'][ids[1]]['requests'][0].get('source_stale', False))
        self.assertNotEqual(before, r.raw)
        updated, result = r.sync_saved({'main.tex':revision})
        self.assertFalse(result['changed']); self.assertEqual(review().raw, r.raw)
        source.write_bytes(source.read_bytes().replace(b'powerful', b'powerful again'))
        with self.assertRaisesRegex(Conflict, '再次变化'):
            review().sync_saved({'main.tex':revision})
        r = review(); revision = r.source_digest(r.read('main.tex'))
        updated, result = r.sync_saved({'main.tex':revision}); self.assertTrue(result['changed'])
        state_before = r.raw; source.write_bytes(source.read_bytes().replace(b'powerful again', b'powerful latest'))
        with self.assertRaisesRegex(Conflict, 'Concurrent source/state'):
            r.persist(updated, digest(r.raw))
        self.assertEqual(review().raw, state_before)
        from unittest.mock import patch
        r = review(); revision = r.source_digest(r.read('main.tex'))
        with patch.object(r, 'sync_block', side_effect=Conflict('broken immutable object')):
            with self.assertRaisesRegex(Conflict, 'broken immutable object'):
                r.sync_saved({'main.tex':revision})

    def test_manual_rebase_uses_exact_current_selection_and_preserves_history(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        changed, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end, 'source_revision':r.source_digest(text)})
        r.persist(changed, digest(r.raw))
        r = review(); options = [{'label':label, 'after':value, 'reason':label} for label, value in [('A','Reliable.'), ('B','Compact.')]]
        changed, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'], 'before':'The model is strong and fast.',
                                   'options':options, 'fewer_options_reason':'Two options'})
        r.persist(changed, digest(r.raw)); r = review(); version = r.inspect(item['id'])['version']
        changed, _ = r.feedback({'id':item['id'], 'version':version, 'side':'original', 'start':0, 'end':3, 'quote':'The', 'text':'Keep this note'})
        r.persist(changed, digest(r.raw)); r = review()
        changed, _ = r.feedback({'id':item['id'], 'version':version, 'side':'original', 'start':13, 'end':19, 'quote':'strong', 'text':'Changed quote'})
        r.persist(changed, digest(r.raw)); file = self.root/'main.tex'
        file.write_bytes(file.read_bytes().replace(b'The model is strong', 'The model is powerful 🙂'.encode()))
        r = review(); card = r.inspect(item['id']); current = card['block']['text'].replace('\r\n','\n')
        quote = 'The model is powerful 🙂 and fast.'; begin = current.index(quote)
        spec = {'block_id':block['block_id'], 'source_revision':card['block']['source_revision'], 'start':begin, 'end':begin+len(quote),
                'quote':quote, 'options':[{'label':'A','after':'Manual A.'}, {'label':'B','after':'Manual B.'}]}
        with self.assertRaisesRegex(Conflict, '正文已修改'):
            r.propose({'options':options, 'fewer_options_reason':'Two options'}, item['id'])
        with self.assertRaisesRegex(Conflict, '正文已变化'):
            r.manual_rebase(item['id'],version,{**spec, 'source_revision':'stale'})
        with self.assertRaisesRegex(Conflict, '选区'):
            r.manual_rebase(item['id'],version,{**spec, 'quote':'wrong'})
        command = [sys.executable,'-X','utf8',str(Path(__file__).with_name('source_review.py')),'--project',str(self.root),'--state','.codex-review/state.json']
        suffix = ['manual-rebase','--id',item['id'],'--version',version]
        state_before = r.raw
        preview = subprocess.run(command+suffix,input=json.dumps(spec).encode('utf-8'),capture_output=True)
        self.assertEqual(preview.returncode,0,preview.stderr.decode('utf-8')); self.assertFalse(json.loads(preview.stdout)['applied'])
        self.assertEqual(review().raw,state_before)
        applied = subprocess.run(command+['--apply','--expect',digest(state_before)]+suffix,input=json.dumps(spec).encode('utf-8'),capture_output=True)
        self.assertEqual(applied.returncode,0,applied.stderr.decode('utf-8')); self.assertTrue(json.loads(applied.stdout)['applied'])
        r = review()
        card = r.inspect(item['id']); self.assertEqual(card['original'],quote); self.assertTrue(card['source_match'])
        self.assertEqual([o['after'] for o in card['options']], ['Manual A.','Manual B.'])
        self.assertEqual(card['edit']['versions'][0],version); self.assertFalse(card['edit']['requests'][0].get('source_stale',False))
        self.assertTrue(card['edit']['requests'][1]['source_stale'])
        self.assertEqual(card['edit']['requests'][0]['text'],'Keep this note')
        with self.assertRaisesRegex(Conflict, '已变化'):
            r.manual_rebase(item['id'],version,spec)
        current_version = card['version']
        changed, _ = r.manual_rebase(item['id'], current_version, spec); r.persist(changed,digest(r.raw)); r=review()
        repeated_version = r.inspect(item['id'])['version']
        self.assertNotEqual(repeated_version,current_version, 'an explicit rebase invalidates earlier clicks even with identical text')
        with self.assertRaisesRegex(Conflict, '已变化'):
            r.manual_rebase(item['id'],current_version,spec)
        insertion = {**spec, 'start':0, 'end':0, 'quote':''}
        changed, _ = r.manual_rebase(item['id'],repeated_version,insertion); r.persist(changed,digest(r.raw)); r=review()
        insertion_card = r.inspect(item['id']); self.assertEqual(insertion_card['original'], '')
        self.assertTrue(insertion_card['source_match'])
        changed, _ = r.decide([item['id']],[],{item['id']:insertion_card['version']},'A'); r.persist(changed,digest(r.raw)); r=review()
        self.assertEqual(r.state['edits'][item['id']]['status'],'accepted')
        self.assertIn('Manual A.The model is powerful 🙂',r.read('main.tex'))

    def test_manual_rebase_maps_unicode_and_crlf_selection(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        file = self.root/'main.tex'; file.write_bytes(file.read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        changed, block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw)); r=review()
        changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                'before':'The model is strong and fast.','after':'Reliable.'})
        r.persist(changed,digest(r.raw)); r=review(); version=r.inspect(item['id'])['version']
        file.write_bytes(file.read_bytes().replace(b'The model', '🙂 The model'.encode('utf-8')))
        r=review(); card=r.inspect(item['id']); selected=card['block']['text'].replace('\r\n','\n')
        spec={'block_id':block['block_id'],'source_revision':card['block']['source_revision'],'start':0,'end':len(selected),
              'quote':selected,'options':[{'label':'A','after':'Reliable.\n'}]}
        changed,_=r.manual_rebase(item['id'],version,spec); r.persist(changed,digest(r.raw)); card=review().inspect(item['id'])
        self.assertEqual(card['original'],selected.replace('\n','\r\n')); self.assertTrue(card['source_match'])

    def test_candidate_markers_are_rejected_at_input_and_acceptance(self):
        self.install_sidecar(dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        changed, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw)); r = review()
        marker = '% TS-BLOCK-BEGIN id=12345678-1234-4234-8234-123456789abc kind=paragraph\nNested.\n% TS-BLOCK-END id=12345678-1234-4234-8234-123456789abc\n'
        spec = {'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'The model is strong and fast.','after':marker}
        with self.assertRaisesRegex(Conflict, '标记'):
            r.propose(spec)
        with self.assertRaisesRegex(Conflict, '标记'):
            r.propose({k:v for k,v in spec.items() if k != 'after'} | {'options':[{'label':'A','after':'Safe.','reason':'A'},
                {'label':'B','after':marker,'reason':'B'}], 'fewer_options_reason':'Two'})
        changed, item = r.propose({**spec,'after':'Reliable.'}); r.persist(changed,digest(r.raw)); r=review()
        edit = r.state['edits'][item['id']]; version = edit['versions'][-1]
        with self.assertRaisesRegex(Conflict, '标记'):
            r.propose({'after':marker},item['id'])
        card = r.inspect(item['id']); current = card['block']['text'].replace('\r\n','\n')
        with self.assertRaisesRegex(Conflict, '标记'):
            r.manual_rebase(item['id'],version,{'block_id':block['block_id'],'source_revision':card['block']['source_revision'],
                'start':0,'end':len(current),'quote':current,'options':[{'label':'A','after':marker}]})
        text = r.read('main.tex'); other_start = text.index('Unchanged context before.'); other_end = text.index('\n',other_start)+1
        changed, other_block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':other_start,'end':other_end,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw)); r=review()
        changed, good = r.propose({'file':'main.tex','kind':'manuscript','block_id':other_block['block_id'],
                                   'before':'Unchanged context before.','after':'Revised context.'})
        r.persist(changed,digest(r.raw)); r=review(); edit = r.state['edits'][item['id']]
        good_version = r.state['edits'][good['id']]['versions'][-1]
        payload = r.payload(edit); payload['after'] = marker
        forged = r.snapshot({'original.tex':payload['before'].encode(), 'candidate.tex':marker.encode(),
                             'span.json':json.dumps(payload,ensure_ascii=False).encode()}, 'existing malformed fixture')
        edit['versions'][-1] = forged; r.persist({},digest(r.raw)); r=review(); before = (self.root/'main.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, '标记'):
            r.decide([item['id']],[],{item['id']:forged})
        with self.assertRaisesRegex(Conflict, '标记'):
            r.decide([good['id'],item['id']],[],{good['id']:good_version,item['id']:forged})
        self.assertEqual((self.root/'main.tex').read_bytes(), before)
        self.assertEqual(r.state['edits'][item['id']]['status'],'pending')
        self.assertEqual(r.state['edits'][good['id']]['status'],'pending')

    def insertions(self):
        text = self.review().read('main.tex')
        point = text.index('The model')
        ids = []
        for label in ['Title.', 'Quote.', r'\[x=1\]', 'Variables.']:
            ids.append(self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': '',
                'left': text[:point], 'right': text[point:], 'after': label + '\n'})['id'])
        return ids

    def test_adjacent_insertions_remain_locatable_in_either_order(self):
        ids = self.insertions()
        for id_ in reversed(ids):
            self.apply('decide', [id_], [])
            for other in ids:
                if self.review().state['edits'][other]['status'] == 'pending':
                    self.assertTrue(self.review().inspect(other)['source_match'])

    def test_batch_insertions_preserve_explicit_order_and_selected_options(self):
        ids = self.insertions()
        before = self.review().read('main.tex')
        versions = {i: self.review().state['edits'][i]['versions'][-1] for i in ids}
        self.apply('decide', ids[1::2], [], {i: versions[i] for i in ids[1::2]})
        current = self.review()
        self.assertLess(current.read('main.tex').index('Quote.'), current.read('main.tex').index('Variables.'))
        for i in ids[::2]:
            self.assertTrue(current.inspect(i)['source_match'])
            self.assertEqual(current.state['edits'][i]['versions'][-1], versions[i])
        self.apply('decide', ids[::2], [])
        text = self.review().read('main.tex')
        for value in ['Title.', 'Quote.', r'\[x=1\]', 'Variables.']:
            self.assertEqual(text.count(value), 1)
        self.assertIn(before[:before.index('The model')], text)

    def test_all_insertions_accept_together_in_explicit_reverse_order(self):
        ids = self.insertions()
        before = self.review().read('main.tex')
        point = before.index('The model')
        self.apply('decide', list(reversed(ids)), [])
        self.assertEqual(self.review().read('main.tex'), before[:point] +
            'Variables.\n' + r'\[x=1\]' + '\nQuote.\nTitle.\n' + before[point:])

    def test_relocation_preserves_version_notes_and_long_unique_context(self):
        id_ = self.proposal()
        r = self.review()
        version = r.state['edits'][id_]['versions'][-1]
        self.apply('feedback', {'id': id_, 'version': version, 'side': 'original', 'start': 0, 'end': 0, 'quote': '', 'text': 'Delay until a later batch.'})
        edit = self.review().state['edits'][id_]
        text = self.review().read('main.tex')
        source = ('Repeated excerpt. ' * 20) + text + '\n' + text
        (self.root / 'main.tex').write_text(source, encoding='utf-8', newline='')
        r = self.review()
        self.assertFalse(r.inspect(id_)['source_match'])
        point = source.index('The model')
        self.apply('relocate', id_, version, {'before': 'The model is strong and fast.',
            'left': source[:point], 'right': source[point+len('The model is strong and fast.'):]})
        repaired = self.review()
        self.assertTrue(repaired.inspect(id_)['source_match'])
        self.assertEqual(repaired.state['edits'][id_]['versions'], edit['versions'])
        self.assertEqual(repaired.state['edits'][id_]['requests'], edit['requests'])
        self.assertGreater(len(repaired.anchor_context(repaired.state['edits'][id_], {})['left']), 120)

    def test_batch_stale_item_saves_no_subset_or_source(self):
        ids = self.insertions()
        r = self.review()
        before, raw, state = r.read('main.tex'), r.raw, json.loads(json.dumps(r.state))
        versions = {i: r.state['edits'][i]['versions'][-1] for i in ids}
        versions[ids[-1]] = 'expired'
        with self.assertRaisesRegex(Conflict, 'stale'):
            r.decide(ids, [], versions)
        self.assertEqual(r.state, state)
        self.assertEqual(r.state_path.read_bytes(), raw)
        self.assertEqual(r.read('main.tex'), before)

    def test_thirty_item_partial_batch_keeps_delayed_feedback_and_choices(self):
        import time
        source = '\n\n'.join('Repeated background excerpt. ' * 6 + f'Item {i} original.' for i in range(30))
        (self.root / 'main.tex').write_text(source, encoding='utf-8', newline='')
        ids = []
        for i in range(30):
            options = [{'label': label, 'after': f'Item {i} choice {label}.', 'reason': 'Explicit choice'} for label in 'ABC']
            ids.append(self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': f'Item {i} original.', 'options': options})['id'])
        last = ids[-1]
        self.apply('feedback', {'id': last, 'version': self.review().state['edits'][last]['versions'][-1],
            'side': 'original', 'start': 0, 'end': 0, 'quote': '', 'text': 'Deferred scientific question.'})
        delayed = self.review().state['edits'][last]
        selected = ids[:-1]
        r = self.review()
        start = time.perf_counter()
        updated, _ = r.decide(selected, [], {i: r.state['edits'][i]['versions'][-1] for i in selected}, {i: 'B' for i in selected})
        decision_time = time.perf_counter() - start
        start = time.perf_counter()
        r.persist(updated, digest(r.raw))
        persist_time = time.perf_counter() - start
        start = time.perf_counter()
        cards = self.review().cards()
        print(f'29 of 30 items: preflight/apply/snapshot {decision_time:.4f}s; persistence {persist_time:.4f}s; read/cards {time.perf_counter()-start:.4f}s')
        self.assertEqual({k:v for k,v in self.review().state['edits'][last].items() if k != 'anchor'},
                         {k:v for k,v in delayed.items() if k != 'anchor'})
        self.assertIn(last, cards['cards'])
        for i in range(29):
            self.assertIn(f'Item {i} choice B.', self.review().read('main.tex'))
        self.assertIn('Item 29 original.', self.review().read('main.tex'))

    def test_single_acceptance_within_author_five_second_budget_at_thirty_items(self):
        import time
        source = '\n\n'.join('Repeated context. ' * 10 + f'Item {i} original.' for i in range(30))
        (self.root / 'main.tex').write_text(source,encoding='utf-8',newline='')
        for i in range(30):
            self.apply('propose', {'file':'main.tex','kind':'manuscript','before':f'Item {i} original.',
                'options':[{'label':l,'after':f'Item {i} choice {l}.','reason':'Explicit choice'} for l in 'ABC']})
        common = [sys.executable,'-X','utf8',str(Path(__file__).with_name('source_review.py')),
                  '--project',str(self.root),'--state','reply.tex']
        def call(args):
            process = subprocess.run([*common,*args],capture_output=True,text=True,encoding='utf-8')
            self.assertEqual(process.returncode,0,process.stderr)
            return json.loads(process.stdout)
        start = time.perf_counter()
        shown = call(['inspect','--id','1','--source'])
        call(['--apply','--expect',shown['sha256'],'decide','--accept','1','--version',shown['version'],'--option','B'])
        cards = call(['cards'])
        elapsed = time.perf_counter()-start
        self.assertEqual(cards['edits']['1']['accepted_option'],'B')
        self.assertEqual(len(cards['cards']),29)
        self.assertLess(elapsed,5.0,'Author budget: inspect, durable acceptance and card refresh must finish within 5 seconds')
        print(f'30-item isolated single acceptance: {elapsed:.4f}s (author budget <5s; excludes native VS Code, PDF and Git)')

    def test_conflicted_item_is_visible_and_can_be_rejected_without_source_write(self):
        id_ = self.proposal()
        file = self.root / 'main.tex'
        file.write_text('Author changed the entire source.\n', encoding='utf-8')
        before = file.read_bytes()
        card = self.review().cards()['cards'][id_]
        self.assertFalse(card['source_match'])
        self.apply('decide', [], [id_])
        self.assertEqual(file.read_bytes(), before)
        self.assertEqual(self.review().state['edits'][id_]['status'], 'rejected')

    def setUp(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        host_patch = patch('review_host_client.HostSession', FakeHostSession)
        host_patch.start(); self.addCleanup(host_patch.stop)
        self.root = Path(tempfile.mkdtemp(prefix='no-git-', dir=ROOT))
        (self.root / 'main.tex').write_text('\\documentclass{article}\n\\begin{document}\nUnchanged context before.\n\nThe model is strong and fast.\n\nUnchanged context after.\n\\end{document}\n', encoding='utf-8')
        (self.root / 'reply.tex').write_text('% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-NEXT manuscript=1 response=a\n% CODEX-REVIEW-STATE-END\n\\documentclass{article}\n\\begin{document}\nThank you.\n\\end{document}\n', encoding='utf-8')
        self.apply('begin', 'round-1', ['main.tex', 'reply.tex'])

    def review(self):
        return Review(self.root, 'reply.tex', 'this-git-executable-does-not-exist')

    def apply(self, method, *args):
        review = self.review()
        updated, result = getattr(review, method)(*args)
        review.persist(updated, digest(review.raw))
        return result

    def proposal(self):
        return self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
                                     'after': 'The model is reliable and compact.'})['id']

    def test_feedback_checks_displayed_session_and_source_snapshot(self):
        id_ = self.proposal()
        def review(): return self.review()
        r = review(); version = r.state['edits'][id_]['versions'][-1]
        source = self.root / 'main.tex'
        spec = {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':3, 'quote':'The', 'text':'Check',
                'expected_session':r.state['session'], 'expected_source_revision':digest(source.read_bytes())}
        state_before = r.raw
        with self.assertRaisesRegex(Conflict, 'session changed'):
            r.feedback({**spec, 'expected_session':'other'})
        original = source.read_bytes()
        source.write_bytes(original + b'\n% unrelated edit\n')
        with self.assertRaisesRegex(Conflict, 'source changed'):
            review().feedback(spec)
        self.assertEqual(review().raw, state_before)
        source.write_bytes(original)
        r = review(); updated, result = r.feedback(spec); r.persist(updated, digest(r.raw))
        self.assertEqual(review().state['edits'][id_]['requests'][0]['id'], result['request']['id'])
        r = review(); updated, _ = r.feedback(spec); state_before = r.raw
        source.write_bytes(original + b'\n% concurrent edit\n')
        with self.assertRaisesRegex(Conflict, 'Concurrent source/state modification'):
            r.persist(updated, digest(r.raw))
        self.assertEqual(review().raw, state_before)

    def test_ranked_options_share_one_id_and_accept_only_chosen_result(self):
        original = (self.root / 'main.tex').read_bytes()
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': '取舍 ' + label}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options})['id']
        first = self.review().inspect(id_, source=True)
        self.assertEqual(first['options'][1]['after'], options[1]['after'])
        self.assertEqual(self.review().state['next'], [2, 1])
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)
        with self.assertRaisesRegex(Conflict, 'explicit option'):
            self.apply('decide', [id_], [], {id_: first['version']})
        note = {'id': id_, 'version': first['version'], 'side': 'candidate', 'option': 'B', 'start': 13, 'end': 20,
                'quote': 'compact', 'text': '请保留这个意思。'}
        self.apply('feedback', note)
        context = self.review().feedback_context()['items'][0]
        self.assertEqual(context['option'], 'B')
        self.assertEqual(context['candidate'], options[1]['after'])
        with self.assertRaisesRegex(Conflict, 'exact option'):
            self.apply('feedback', {k: v for k, v in note.items() if k != 'option'})
        with self.assertRaisesRegex(Conflict, 'Unknown candidate option'):
            self.apply('decide', [id_], [], {id_: first['version']}, 'D')
        self.apply('decide', [id_], [], {id_: first['version']}, 'B')
        accepted = self.review().inspect(id_)
        self.assertEqual(accepted['candidate'], options[1]['after'])
        accepted_source = self.review().contents(self.review().state['accepted'], 'main.tex')
        self.assertIn(options[1]['after'], accepted_source)
        self.assertNotIn(options[0]['after'], accepted_source)
        self.assertEqual(self.review().payload(accepted['edit'])['after'], options[1]['after'])
        self.assertIn(options[1]['after'], (self.root / 'main.tex').read_text(encoding='utf-8'))
        self.assertNotIn(options[0]['after'], (self.root / 'main.tex').read_text(encoding='utf-8'))

    def test_option_contract_and_manual_option_edit_retain_other_candidates_and_notes(self):
        from argparse import Namespace
        import io
        from unittest.mock import patch
        from source_review import dispatch
        with self.assertRaisesRegex(Conflict, 'ranked options'):
            Review.validate_options({'after': 'Not a group.'}, required=True)
        with self.assertRaisesRegex(Conflict, 'fewer_options_reason'):
            Review.validate_options({'options': [{'label': 'A', 'after': 'One.', 'reason': 'Only'}]})
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': label}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options})['id']
        data = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'candidate', 'option': 'C',
                               'start': 0, 'end': 0, 'quote': '', 'text': '另一个方案的要求。'})
        review = self.review()
        args = Namespace(command='edit-option', id=id_, version=data['version'], option='B', apply=True, expect=digest(review.raw))
        with patch('sys.stdin', io.StringIO(json.dumps({'after': 'The model is compact and fast.'}))):
            saved = dispatch(review, args)
        latest = saved['card']
        self.assertEqual(latest['options'][0]['after'], options[0]['after'])
        self.assertEqual(latest['options'][2]['after'], options[2]['after'])
        self.assertEqual(latest['options'][1]['after'], 'The model is compact and fast.')
        self.assertTrue(latest['options'][1]['manually_edited'])
        self.assertNotIn('manually_edited', latest['options'][0])
        self.assertEqual(latest['options'][1]['reason'], options[1]['reason'])
        self.assertEqual(latest['edit']['requests'][0]['option'], 'C')
        self.assertEqual(latest['edit']['requests'][0]['version'], data['version'])
        with patch('sys.stdin', io.StringIO(json.dumps({'after': 'Stale replacement.'}))):
            with self.assertRaisesRegex(Conflict, 'stale'):
                dispatch(self.review(), Namespace(**{**vars(args), 'expect': digest(self.review().raw)}))
        fresh_options = [{**o, 'after': o['after'] + ' Revised.'} for o in options]
        self.apply('propose_options', {'options': fresh_options}, id_, latest['version'])
        self.assertFalse(any(o.get('manually_edited') for o in self.review().inspect(id_)['options']))

    def test_explicit_new_batch_resets_ids_with_fixed_identity_and_rejects_old_versions(self):
        original = (self.root / 'main.tex').read_bytes()
        id_ = self.proposal(); previous = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': previous['version'], 'side': 'candidate', 'start': 13, 'end': 21,
                                'quote': 'reliable', 'text': '再核对一下。'})
        resolved = self.review()
        resolved.state['edits'][id_]['requests'][0]['status'] = 'resolved'
        resolved.persist({}, digest(resolved.raw))
        first = self.review().state['session']
        self.apply('begin', 'round-1', ['main.tex', 'reply.tex'])
        state = self.review().state
        self.assertEqual(state['next'], [1, 1])
        self.assertEqual(state['edits'], {})
        self.assertEqual(len(state['rounds']), 1)
        self.assertRegex(state['session'], r'^[a-f0-9]{32}$')
        self.assertNotEqual(first, state['session'])
        self.assertEqual(self.proposal(), '1')
        self.assertEqual(self.apply('propose', {'file': 'reply.tex', 'kind': 'response', 'before': 'Thank you.', 'after': 'We thank the reviewer.'})['id'], 'a')
        latest = self.review().inspect('1')
        self.assertNotEqual(previous['version'], latest['version'], 'identical text in a new batch still has a different immutable version')
        with self.assertRaisesRegex(Conflict, 'Version does not belong'):
            self.review().inspect('1', previous['version'])
        with self.assertRaisesRegex(Conflict, 'stale'):
            self.review().decide(['1'], [], {'1': previous['version']})
        self.assertEqual(self.review().state['session'], state['session'], 'reopening does not reset a live batch')
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)

    def test_new_batch_protects_unpublished_accepted_results_and_accepted_jump_uses_new_text(self):
        id_ = self.proposal()
        self.apply('decide', [id_], [])
        self.assertTrue(self.review().inspect(id_, source=True)['source_match'])
        owner = (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, '提交与推送'):
            self.apply('begin', 'next', ['main.tex', 'reply.tex'])
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)

    def test_original_question_links_are_explicit_verified_and_retained_on_rework(self):
        (self.root / 'reviewer.txt').write_text('Reviewer 1\nPlease clarify reliability.\n', encoding='utf-8')
        questions = [{'id': 'R1.1', 'file': 'reviewer.txt', 'quote': 'Please clarify reliability.'}]
        spec = {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
                'after': 'The model is reliable and compact.', 'questions': questions}
        id_ = self.apply('propose', spec)['id']
        self.assertEqual(self.review().state['edits'][id_]['questions'], questions)
        self.apply('propose', {'after': 'The model is robust and compact.'}, id_)
        self.assertEqual(self.review().state['edits'][id_]['questions'], questions)
        owner = (self.root / 'reply.tex').read_bytes()
        spec['questions'][0]['quote'] = 'Not present in the original reviewer file.'
        objects = sorted(p.name for p in (self.root / '.codex-review/objects').iterdir())
        with self.assertRaisesRegex(Conflict, 'uniquely'):
            self.apply('propose', spec)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        self.assertEqual(sorted(p.name for p in (self.root / '.codex-review/objects').iterdir()), objects)

    def test_questions_metadata_append_replace_changes_only_associations(self):
        id_ = self.proposal()
        owner = self.root / 'reply.tex'
        owner.write_text(owner.read_text(encoding='utf-8') + '\nExact first reviewer question.\nExact second reviewer question.\n', encoding='utf-8')
        data = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '请重新修改。'})
        before = self.review().state
        original = (self.root / 'main.tex').read_bytes(), body(owner.read_text(encoding='utf-8'))
        links = [{'id': 'R1-Q3', 'file': 'reply.tex', 'quote': 'Exact first reviewer question.'},
                 {'id': 'R4-Q5', 'file': 'reply.tex', 'quote': 'Exact second reviewer question.'}]
        for incoming, replace, expected in [(links[:1], False, links[:1]), (links, False, links), (links[1:], True, links[1:])]:
            review = self.review()
            with review.writer_lock():
                updated, result = review.update_questions(id_, data['version'], incoming, replace=replace)
                self.assertEqual(updated, {})
                review.persist(updated, digest(review.raw))
            state = self.review().state
            self.assertEqual(state['edits'][id_]['questions'], expected)
            del state['edits'][id_]['questions']
            self.assertEqual(state, before, 'versions, counters, decisions, requests, dependencies and freshness are unchanged')
            self.assertEqual((self.root / 'main.tex').read_bytes(), original[0])
            self.assertEqual(body(owner.read_text(encoding='utf-8')), original[1])

    def test_questions_metadata_rejects_bad_quotes_stale_versions_and_concurrent_sources(self):
        id_ = self.proposal(); data = self.review().inspect(id_)
        question_file = self.root / 'questions.txt'
        question_file.write_text('Exact question.\n', encoding='utf-8')
        link = {'id': 'R1-Q3', 'file': 'questions.txt', 'quote': 'Exact question.'}
        owner = (self.root / 'reply.tex').read_bytes()
        for version, questions, message in [('old-version', [link], 'stale'),
                                            (data['version'], [{**link, 'quote': 'Missing question.'}], 'uniquely')]:
            with self.assertRaisesRegex(Conflict, message):
                self.review().update_questions(id_, version, questions)
            self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        question_file.write_text('Exact question. Exact question.\n', encoding='utf-8')
        with self.assertRaisesRegex(Conflict, 'uniquely'):
            self.review().update_questions(id_, data['version'], [link])
        question_file.write_text('Exact question.\n', encoding='utf-8')
        review = self.review(); updated, _ = review.update_questions(id_, data['version'], [link])
        question_file.write_text('Author has changed the original question.\n', encoding='utf-8')
        with self.assertRaisesRegex(Conflict, 'Concurrent'):
            review.persist(updated, digest(review.raw))
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)

    def test_questions_cli_preview_apply_stale_owner_and_shared_writer_lock(self):
        id_ = self.proposal(); data = self.review().inspect(id_)
        (self.root / 'questions.txt').write_text('A precise original question.\n', encoding='utf-8')
        spec = {'questions': [{'id': 'R1-Q3', 'file': 'questions.txt', 'quote': 'A precise original question.'}]}
        owner = (self.root / 'reply.tex').read_bytes()
        command = [sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
                   '--project', str(self.root), '--state', 'reply.tex']
        suffix = ['link-questions', '--id', id_, '--version', data['version']]
        run = lambda options: subprocess.run(command + options + suffix, input=json.dumps(spec).encode('utf-8'), capture_output=True)
        result = run([])
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        self.assertFalse(json.loads(result.stdout)['applied'])
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        result = run(['--apply', '--expect', '0' * 64])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Stale', result.stderr.decode('utf-8'))
        with self.review().writer_lock():
            result = run(['--apply', '--expect', digest(owner)])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('审核写入', result.stderr.decode('utf-8'))
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        result = run(['--apply', '--expect', digest(owner)])
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        self.assertEqual(self.review().state['edits'][id_]['questions'], spec['questions'])

    def test_ai_rework_can_discard_old_annotations_without_an_author_decision(self):
        id_ = self.proposal(); data = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '直接重新生成候选。'})
        original = (self.root / 'main.tex').read_bytes(); before = self.review().state
        self.apply('propose', {'after': 'The model is reliable and fast.', 'discard_annotations': True}, id_)
        state = self.review().state; edit = state['edits'][id_]
        self.assertFalse(edit.get('requests'))
        self.assertEqual(edit['status'], 'rework')
        self.assertEqual(len(edit['versions']), len(before['edits'][id_]['versions']) + 1)
        self.assertEqual(state['next'], before['next'])
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)
        prior = edit['previous_feedback']
        self.assertEqual(prior['version'], data['version'])
        self.assertEqual(prior['requests'][0]['text'], '直接重新生成候选。')
        self.assertEqual(self.review().feedback_context()['items'][0]['requests'][0]['text'], '直接重新生成候选。')
        self.apply('propose', {'after': 'The model is compact and fast.', 'discard_annotations': True}, id_)
        rolled = self.review().state['edits'][id_]
        self.assertEqual(rolled['previous_feedback']['requests'][0]['text'], '直接重新生成候选。')
        self.assertIn(data['version'], rolled['versions'], '未处理批注的原始版本须保留')
        self.assertEqual(rolled['generation'], 3)
        newer = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': newer['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '新的这一轮要求。'})
        self.apply('propose', {'after': 'The model is efficient and fast.', 'discard_annotations': True}, id_)
        current = self.review().state['edits'][id_]
        self.assertEqual([n['text'] for n in current['previous_feedback']['requests']], ['直接重新生成候选。', '新的这一轮要求。'])
        self.assertEqual(current['previous_feedback']['version'], newer['version'])
        saved = (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, 'No content change'):
            self.apply('propose', {'after': 'The model is efficient and fast.', 'discard_annotations': True}, id_)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), saved)

    def test_feedback_context_contains_exact_original_and_candidate_for_each_note_generation(self):
        id_ = self.proposal(); data = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '修改这里。'})
        self.apply('propose', {'after': 'The model is reliable and fast.'}, id_)
        before = {p: (self.root / p).read_bytes() for p in ('main.tex', 'reply.tex')}
        context = self.review().feedback_context()['items'][0]
        self.assertEqual(context['id'], id_)
        self.assertEqual(context['original'], data['original'])
        self.assertEqual(context['candidate'], data['candidate'])
        self.assertEqual(context['version'], data['version'])
        self.assertNotEqual(context['version'], context['current_version'])
        self.assertEqual(context['requests'][0]['quote'], 'strong')
        self.assertEqual({p: (self.root / p).read_bytes() for p in before}, before)

    def test_cards_cli_is_read_only_and_shares_source_for_multiple_pending_items(self):
        import json
        first = self.proposal()
        second = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'Unchanged context after.',
                                       'after': 'The final context remains unchanged.'})['id']
        reply = self.apply('propose', {'file': 'reply.tex', 'kind': 'response', 'before': 'Thank you.',
                                      'after': 'Thank you for the suggestion.'})['id']
        self.apply('decide', [reply], [])
        detail = self.review().inspect(first, source=True)
        self.apply('feedback', {'id': first, 'version': detail['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '保留原文，继续审核。'})
        before = {name: (self.root / name).read_bytes() for name in ('main.tex', 'reply.tex')}
        objects = sorted(p.name for p in (self.root / '.codex-review/objects').iterdir())
        result = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
                                 '--project', str(self.root), '--state', 'reply.tex', 'cards'], capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        packet = json.loads(result.stdout.decode('utf-8'))
        self.assertEqual(set(packet['cards']), {first, second})
        self.assertEqual(set(packet['sources']), {'main.tex'})
        self.assertEqual(packet['sources']['main.tex'], before['main.tex'].decode('utf-8-sig'))
        for id_, card in packet['cards'].items():
            expected = self.review().inspect(id_, source=True)
            expected['source'].pop('text')
            self.assertEqual(card, expected)
        reused = self.review().cards({first: packet['cards'][first]['version']})
        cached = reused['cards'][first]
        self.assertTrue(cached.pop('diff_reused'))
        self.assertNotIn('changes', cached)
        for option in cached['options']:
            self.assertNotIn('changes', option)
            self.assertNotIn('scope', option)
            self.assertNotIn('fact_changes', option)
        wrong = self.review().cards({first: 'wrong-version'})['cards'][first]
        self.assertNotIn('diff_reused', wrong)
        self.assertIn('fact_changes', wrong['options'][0])
        self.assertEqual(cached['source'], packet['cards'][first]['source'])
        self.assertEqual(reused['cards'][second], packet['cards'][second])
        self.assertEqual(packet['cards'][first]['edit']['requests'][0]['text'], '保留原文，继续审核。')
        self.assertEqual({name: (self.root / name).read_bytes() for name in before}, before)
        self.assertEqual(sorted(p.name for p in (self.root / '.codex-review/objects').iterdir()), objects)

    def test_cards_preserve_conflicts_and_stop_if_shared_source_changes_during_read(self):
        from unittest.mock import patch
        first = self.proposal()
        second = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'Unchanged context after.',
                                       'after': 'The final context remains unchanged.'})['id']
        main = self.root / 'main.tex'
        text = main.read_text(encoding='utf-8')
        main.write_text(text.replace('Unchanged context after.', 'Author manually changed this sentence.'), encoding='utf-8')
        packet = self.review().cards()
        self.assertIn(first, packet['cards'])
        self.assertIn(second, packet['cards'])
        self.assertFalse(packet['cards'][second]['source_match'])
        self.assertFalse(packet['edits'][second]['source_match'])
        main.write_text(text, encoding='utf-8')
        owner = (self.root / 'reply.tex').read_bytes()
        review = self.review()
        inspect = review.inspect
        def change_after_first(id_, **kwargs):
            result = inspect(id_, **kwargs)
            if id_ == first:
                main.write_text(text + '% concurrent author edit\n', encoding='utf-8')
            return result
        with patch.object(review, 'inspect', side_effect=change_after_first):
            with self.assertRaisesRegex(Conflict, '读取期间原文发生变化'):
                review.cards()
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)

    def test_decision_receipt_contains_final_state_and_reusable_next_card(self):
        first = self.proposal()
        second = self.apply('propose', {'file':'main.tex', 'kind':'manuscript', 'before':'Unchanged context after.',
                                       'after':'The final context remains unchanged.'})['id']
        review = self.review()
        versions = {id_: review.state['edits'][id_]['versions'][-1] for id_ in (first, second)}
        argv = [sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
                '--project', str(self.root), '--state', 'reply.tex', '--apply', '--expect', digest(review.raw),
                'decide', '--accept', first, '--version', versions[first], '--return-cards']
        result = subprocess.run(argv, input=json.dumps({'reuse':versions}).encode('utf-8'), capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        receipt = json.loads(result.stdout.decode('utf-8'))
        self.assertTrue(receipt['applied'])
        self.assertEqual(receipt['cards_packet']['edits'][first]['status'], 'accepted')
        self.assertNotIn(first, receipt['cards_packet']['cards'])
        self.assertTrue(receipt['cards_packet']['cards'][second]['diff_reused'])
        self.assertTrue(receipt['cards_packet']['cards'][second]['source_match'])
        self.assertIn('The model is reliable and compact.', (self.root / 'main.tex').read_text(encoding='utf-8'))
        self.assertNotIn('transaction', self.review().state)

    def test_selected_feedback_rework_and_acceptance_need_no_git(self):
        old = (self.root / 'main.tex').read_bytes()
        id_ = self.proposal()
        self.assertEqual((self.root / 'main.tex').read_bytes(), old)
        data = self.review().inspect(id_, source=True)
        for change in data['changes']:
            self.assertNotIn(' and ', data['original'][change['old_start']:change['old_end']])
            self.assertNotIn(' and ', data['candidate'][change['new_start']:change['new_end']])
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '只修改这个词，保留 fast。'})
        self.apply('propose', {'after': 'The model is reliable and fast.'}, id_)
        self.assertEqual((self.root / 'main.tex').read_bytes(), old)
        self.apply('decide', [id_], [])
        self.assertIn('The model is reliable and fast.', (self.root / 'main.tex').read_text(encoding='utf-8'))
        self.assertEqual(self.review().state['schema'], 2)
        self.assertFalse((self.root / '.git').exists())
        self.assertTrue((self.root / '.codex-review/objects').is_dir())

    def test_new_candidates_cannot_write_live_prose_before_acceptance(self):
        source, state = (self.root / 'main.tex').read_bytes(), (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(Conflict, 'deferred=true'):
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
                                  'after': 'The model is reliable and fast.', 'deferred': False})
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state)
        import json
        spec = {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
                'options': [{'label': 'A', 'after': 'The model is reliable and fast.', 'reason': '测试'}], 'fewer_options_reason': '隔离测试', 'deferred': False}
        result = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
                                 '--project', str(self.root), '--state', 'reply.tex', '--apply',
                                 '--expect', digest(state), 'propose-options'], input=json.dumps(spec).encode('utf-8'), capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('deferred=true', result.stderr.decode('utf-8'))
        self.assertEqual((self.root / 'main.tex').read_bytes(), source)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state)

    def test_new_review_units_refuse_multiple_paragraphs_or_mixed_equations(self):
        original = (self.root / 'main.tex').read_bytes()
        owner = (self.root / 'reply.tex').read_bytes()
        text = self.review().read('main.tex')
        combined = text[text.index('Unchanged context before.'):text.index('The model is strong and fast.') + len('The model is strong and fast.')]
        with self.assertRaisesRegex(Conflict, '修订范围过大'):
            self.apply('propose', {'file':'main.tex', 'kind':'manuscript',
                                  'before':combined,
                                  'after':'\\begin{itemize}\n\\item A point.\n\\end{itemize}'})
        bad_candidates = [
            'A revised sentence.\n\nAnother paragraph.',
            'A revised sentence.\n\\begin{equation}x=1\\end{equation}\nA following sentence.',
            'A revised sentence.\n\\[x=1\\]\nA following sentence.',
            r'A revised paragraph.\par Another paragraph.',
            '\\begin{abstract}A paragraph.\n\nAnother paragraph.\\end{abstract}'
        ]
        for candidate in bad_candidates:
            with self.subTest(candidate=candidate), self.assertRaisesRegex(Conflict, '修订范围过大'):
                self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'after': candidate})
            self.assertEqual((self.root / 'main.tex').read_bytes(), original)
            self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        id_ = self.proposal()
        self.assertEqual(id_, '1')
        with self.assertRaisesRegex(Conflict, '修订范围过大'):
            self.apply('propose', {'after': bad_candidates[0]}, id_)
        with self.assertRaisesRegex(Conflict, '旧独立差异窗口已停用'):
            self.review().view(id_, 'must-not-launch-code')

    def test_standalone_equation_and_local_plan_keep_independent_review_ids(self):
        main = self.root / 'main.tex'
        text = main.read_text(encoding='utf-8').replace('Unchanged context after.',
                '\\begin{equation}\n\\begin{aligned}\nx&=1\\\\\ny&=2\n\\end{aligned}\n\\end{equation}\n\nUnchanged context after.')
        main.write_text(text, encoding='utf-8', newline='')
        self.apply('begin', 'equation-round', ['main.tex', 'reply.tex'])
        equation = text[text.index('\\begin{equation}'):text.index('\\end{equation}') + len('\\end{equation}')]
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': equation, 'after': equation.replace('x&=1', 'x&=3')})
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.',
                              'after': '% CODEX-PARAGRAPH-PLAN-BEGIN\n% 中文逻辑，不在正文显示。\n% CODEX-PARAGRAPH-PLAN-END\nThe model is reliable and fast.'})
        self.apply('decide', ['2'], [])
        self.assertIn('The model is reliable and fast.', main.read_text(encoding='utf-8'))
        self.assertIn('x&=1', main.read_text(encoding='utf-8'))
        self.assertEqual(self.review().state['edits']['1']['status'], 'pending')

    def test_reject_and_manual_overlap_never_replace_original(self):
        id_ = self.proposal()
        original = (self.root / 'main.tex').read_bytes()
        self.apply('decide', [], [id_])
        self.assertEqual((self.root / 'main.tex').read_bytes(), original)
        id_ = self.proposal()
        source = self.root / 'main.tex'
        source.write_text(source.read_text(encoding='utf-8').replace('strong', 'author-edited'), encoding='utf-8')
        with self.assertRaises(Conflict):
            self.apply('decide', [id_], [])
        self.assertIn('author-edited', source.read_text(encoding='utf-8'))

    def test_accept_uses_latest_manual_context_without_overwriting_it(self):
        for rel, kind, before in [('main.tex', 'manuscript', 'The model is strong and fast.'),
                                  ('reply.tex', 'response', 'Thank you.')]:
            with self.subTest(file=rel):
                source = self.root / rel
                text = source.read_text(encoding='utf-8')
                changed = text.replace('\\begin{document}', '\\begin{document}\nAuthor changed the opening context.')
                changed = changed.replace('\\end{document}', 'Author changed the closing context.\n\\end{document}')
                source.write_text(changed, encoding='utf-8', newline='')
                options = [{'label': label, 'after': word + ' accepted text.', 'reason': label}
                           for label, word in zip('ABC', ['First', 'Second', 'Third'])]
                id_ = self.apply('propose_options', {'file': rel, 'kind': kind, 'before': before, 'options': options})['id']
                r = self.review()
                data = r.inspect(id_, source=True)
                self.assertTrue(data['source_match'])
                projection = r.contents(r.state['accepted'], rel)
                self.assertEqual(projection.count(before), 1)
                from source_review import locate
                item = r.payload(r.state['edits'][id_])
                with self.assertRaises(Conflict):
                    locate(projection, before, item['left'], item['right'])
                self.apply('decide', [id_], [], {id_: data['version']}, 'B')
                r = self.review()
                self.assertEqual(r.state['edits'][id_]['accepted_option'], 'B')
                self.assertEqual(r.contents(r.state['accepted'], rel), body(changed).replace(before, options[1]['after']))
                self.assertEqual(body(source.read_text(encoding='utf-8')), body(changed).replace(before, options[1]['after']))

    def test_unique_live_source_acceptance_does_not_require_an_old_projection_match(self):
        source = self.root / 'main.tex'
        for label, baseline, current, before in [
            ('duplicate', 'Old context.\nTarget sentence.\nOther.\nTarget sentence.\nOld end.',
             'New context.\nTarget sentence.\nNew end.', 'Target sentence.'),
            ('missing', 'Old context.\nOld target.\nOld end.',
             'New context.\nTarget sentence.\nNew end.', 'Target sentence.'),
            ('insertion', 'Old context.\nOld end.', 'New context.\nNew end.', ''),
            ('whitespace', 'Old context.\n \nOld end.', 'New context.\n \nNew end.', ' \n'),
        ]:
            with self.subTest(case=label):
                self.setUp()
                source = self.root / 'main.tex'
                source.write_text(baseline, encoding='utf-8', newline='')
                self.apply('begin', label, ['main.tex', 'reply.tex'])
                source.write_text(current, encoding='utf-8', newline='')
                id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': before,
                    'left': 'New context.\n' if not before else '', 'after': 'Proposed sentence.'})['id']
                r = self.review()
                item = r.payload(r.state['edits'][id_])
                from source_review import locate
                a, b = locate(current, before, item['left'], item['right'])
                self.apply('decide', [id_], [])
                expected = current[:a] + item['after'] + current[b:]
                self.assertEqual(source.read_text(encoding='utf-8'), expected)
                self.assertEqual(self.review().contents(self.review().state['accepted'], 'main.tex'), expected)

    def test_accept_after_manual_deletion_maps_only_the_selected_scope(self):
        source = self.root / 'main.tex'
        text = '% Outside original\n% ' + 'x' * 180 + '\n' + source.read_text(encoding='utf-8')
        source.write_text(text, encoding='utf-8', newline='')
        self.apply('begin', 'manual-edit', ['main.tex', 'reply.tex'])
        old = 'GMAP and all compared segmentation methods use the same evaluation protocol.'
        first = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'The model is strong and fast.', 'after': old})['id']
        self.apply('decide', [first], [])
        peer = self.apply('propose', {'file': 'reply.tex', 'kind': 'response',
            'before': 'Thank you.', 'after': 'Thank you for your careful review.'})['id']
        peer_version = self.review().state['edits'][peer]['versions'][-1]
        self.apply('feedback', {'id': peer, 'version': peer_version, 'side': 'original', 'start': 0, 'end': 5,
            'quote': 'Thank', 'text': 'Keep this pending note.'})
        latest = old.replace('segmentation ', '')
        live = source.read_text(encoding='utf-8').replace(old, latest).replace('% Outside original', '% Outside author edit')
        source.write_text(live, encoding='utf-8', newline='')
        choices = [{'label': label, 'after': latest.replace('protocol.', tail), 'reason': label}
                   for label, tail in zip('ABC', ['protocol and data splits.', 'protocol and metrics.', 'protocol and seeds.'])]
        id_ = self.apply('propose_options', {'file': 'main.tex', 'kind': 'manuscript', 'before': latest,
            'options': choices, 'deps': [first]})['id']
        r = self.review()
        original_state = json.loads(json.dumps(r.state))
        projection = r.contents(r.state['accepted'], 'main.tex')
        self.assertTrue(r.inspect(id_)['source_match'])
        self.assertNotIn(latest, projection)
        # Exercise the public CLI, which takes the shared writer lock and rereads.
        result = subprocess.run([sys.executable, '-X', 'utf8', str(Path(__file__).with_name('source_review.py')),
            '--project', str(self.root), '--state', 'reply.tex', '--apply', '--expect', digest(r.raw),
            'decide', '--accept', id_, '--version', r.state['edits'][id_]['versions'][-1], '--option', 'A'], capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8'))
        fresh = self.review()
        self.assertEqual(source.read_text(encoding='utf-8'), live.replace(latest, choices[0]['after']))
        self.assertEqual(fresh.contents(fresh.state['accepted'], 'main.tex'), body(live).replace(latest, choices[0]['after']))
        self.assertIn('% Outside author edit', fresh.contents(fresh.state['accepted'], 'main.tex'))
        self.assertEqual(fresh.state['next'], original_state['next'])
        self.assertEqual(fresh.state['edits'][peer], original_state['edits'][peer])
        self.assertEqual(fresh.state['edits'][first], original_state['edits'][first])
        self.assertEqual(fresh.state['edits'][id_]['deps'], [first])
        self.assertEqual(fresh.state['edits'][id_]['accepted_option'], 'A')

    def test_changed_projection_requires_unique_boundaries_and_current_batch_provenance(self):
        from unittest.mock import patch
        source = self.root / 'main.tex'
        left, right = 'L' * 120, 'R' * 120
        for case in ['ambiguous', 'missing-provenance', 'changed-live-source']:
            with self.subTest(case=case):
                baseline = left + 'Old target.' + right
                source.write_text((baseline + '\n' + baseline) if case == 'ambiguous' else baseline, encoding='utf-8', newline='')
                self.apply('begin', case, ['main.tex', 'reply.tex'])
                source.write_text(left + 'Current target.' + right, encoding='utf-8', newline='')
                id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
                    'before': 'Current target.', 'after': 'Accepted target.'})['id']
                if case == 'changed-live-source':
                    source.write_text(left + 'Author edited again.' + right, encoding='utf-8', newline='')
                r = self.review()
                old_source, old_state, old_projection = source.read_bytes(), r.raw, r.state['accepted']
                payload = r.payload(r.state['edits'][id_])
                if case == 'missing-provenance':
                    payload.pop('batch')
                with patch.object(r, 'payload', return_value=payload):
                    if case == 'changed-live-source':
                        with self.assertRaisesRegex(Conflict, '当前正文失配.*' + id_ + '.*main.tex'):
                            r.decide([id_], [])
                    else:
                        with self.assertRaises(Conflict):
                            r.projection_span(r.contents(old_projection, 'main.tex'), payload)
                self.assertEqual(source.read_bytes(), old_source)
                self.assertEqual((self.root / 'reply.tex').read_bytes(), old_state)
                self.assertEqual(r.state['accepted'], old_projection)
                self.assertEqual(r.state['edits'][id_]['status'], 'pending')

    def test_later_decision_failure_leaves_all_decisions_and_projection_unchanged(self):
        import copy
        from unittest.mock import patch
        first = self.proposal()
        second = self.apply('propose', {'file': 'reply.tex', 'kind': 'response',
            'before': 'Thank you.', 'after': 'Thank you for the suggestion.'})['id']
        owner = self.root / 'reply.tex'
        saved_owner = owner.read_bytes()
        for phase in ['live', 'projection']:
            with self.subTest(phase=phase):
                owner.write_bytes(saved_owner)
                if phase == 'projection':
                    owner.write_bytes(saved_owner.replace(b'Thank you.', b'Thank you for the suggestion.'))
                if phase == 'live':
                    owner.write_text(owner.read_text(encoding='utf-8').replace('Thank you.', 'Author changed the reply.'), encoding='utf-8', newline='')
                r = self.review()
                if phase == 'projection':
                    r.state['edits'][second]['deferred'] = False  # Existing inline legacy path still uses its projection.
                state, source_bytes, owner_bytes = copy.deepcopy(r.state), (self.root / 'main.tex').read_bytes(), owner.read_bytes()
                payload = r.payload
                contents = r.contents
                def older_projection(commit, rel):
                    text = contents(commit, rel)
                    return text.replace('Thank you.', 'Earlier reply.') if phase == 'projection' and commit == state['accepted'] and rel == 'reply.tex' else text
                def without_origin(edit):
                    item = payload(edit)
                    if edit['file'] == 'reply.tex':
                        item.pop('batch', None)
                    return item
                with patch.object(r, 'payload', side_effect=without_origin), patch.object(r, 'contents', side_effect=older_projection):
                    with self.assertRaisesRegex(Conflict, '当前正文失配' if phase == 'live' else '已接收投影失配'):
                        r.decide([first, second], [])
                self.assertEqual(r.state, state)
                self.assertEqual((self.root / 'main.tex').read_bytes(), source_bytes)
                self.assertEqual(owner.read_bytes(), owner_bytes)

    def test_state_owner_offsets_include_header_and_unicode(self):
        self.apply('propose', {'file': 'reply.tex', 'kind': 'response', 'before': 'Thank you.', 'after': 'Thank you for the suggestion.', 'deferred': True})
        data = self.review().inspect('a', source=True)
        self.assertEqual(data['source']['text'][data['source']['start']:data['source']['end']], 'Thank you.')
        self.assertEqual(body(data['source']['text']).count('Thank you.'), 1)
        self.apply('decide', ['a'], [])
        self.assertIn('Thank you for the suggestion.', (self.root / 'reply.tex').read_text(encoding='utf-8'))

    def test_legacy_objects_migrate_once_and_keep_ids_notes_and_original(self):
        git = os.environ['SOURCE_REVIEW_GIT']
        env = {k: v for k, v in os.environ.items() if not k.upper().startswith('GIT_')}
        for args in [['init', '-b', 'master'], ['config', 'user.name', 'Migration fixture'], ['config', 'user.email', 'fixture@example.invalid']]:
            subprocess.run([git, '-C', str(self.root), *args], env=env, capture_output=True, check=True)
        # A separate legacy owner avoids changing or reusing the native session.
        owner = self.root / 'legacy.tex'
        owner.write_text('% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-NEXT manuscript=1 response=a\n% CODEX-REVIEW-STATE-END\nOriginal legacy sentence.\n', encoding='utf-8')
        def legacy_apply(method, *args):
            review = Review(self.root, 'legacy.tex', git, storage='git')
            updated, result = getattr(review, method)(*args); review.persist(updated, digest(review.raw)); return result
        legacy_apply('begin', 'legacy-round', ['legacy.tex'])
        legacy_apply('propose', {'file': 'legacy.tex', 'kind': 'response', 'before': 'Original legacy sentence.', 'after': 'Revised legacy sentence.'})
        review = Review(self.root, 'legacy.tex', git)
        updated, result = review.migrate_storage(True); review.persist(updated, digest(review.raw))
        restored = Review(self.root, 'legacy.tex', 'missing-git')
        self.assertEqual(restored.state['schema'], 2)
        self.assertTrue(restored.state['edits']['a']['deferred'])
        self.assertIn('Original legacy sentence.', body(owner.read_text(encoding='utf-8')))
        self.assertEqual(restored.inspect('a')['candidate'], 'Revised legacy sentence.')

    def test_private_backup_restore_and_acceptance_do_not_need_git(self):
        from review_archive import backup, restore
        id_ = self.proposal()
        data = self.review().inspect(id_)
        self.apply('feedback', {'id': id_, 'version': data['version'], 'side': 'original', 'start': 13, 'end': 19,
                                'quote': 'strong', 'text': '保留原词的批注。'})
        archive = self.root.parent / (self.root.name + '.zip')
        result = backup(self.root, 'reply.tex', archive, 'missing-git')
        self.assertFalse(result['git_required'])
        dest = self.root.parent / (self.root.name + '-restored')
        restore(archive, dest, 'missing-git')
        review = Review(dest, 'reply.tex', 'missing-git')
        self.assertEqual(review.inspect('1')['candidate'], data['candidate'])
        self.assertEqual(review.state['edits']['1']['requests'][0]['text'], '保留原词的批注。')
        updated, _ = review.decide(['1'], [])
        review.persist(updated, digest(review.raw))
        self.assertIn('reliable', (dest / 'main.tex').read_text(encoding='utf-8'))
        self.assertFalse((dest / '.git').exists())


if __name__ == '__main__':
    unittest.main()
