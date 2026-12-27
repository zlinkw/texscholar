"""Isolated file-role discovery, durable confirmation and writer-boundary checks."""
from pathlib import Path
import os
import tempfile
import unittest

from document_roles import scan, save, parse_block, selected_root, RoleError
from source_review import digest, writer_lock_at, Review, Conflict
from chktex_filter import ledger_lines
from paper_background import write_roles, read_roles, write_personal, read_personal, project_reset_snapshot, reset_project, write, read, connect, identity
from project_reset import clear_project


class FileRoles(unittest.TestCase):
    def test_reset_ignores_legacy_roles_and_allows_new_confirmation_without_changing_source(self):
        import json
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        storage=self.root/'profile'
        self.write('main.tex', '\\documentclass{article}\nPaper.\n')
        current=scan(self.root)
        files=[{'file':row['file'],'roles':['manuscript'],'root':row['file']} for row in current['structure']]
        record={'schema':1,'files':files,'structure':current['structure']}
        source=self.root/'main.tex'
        source.write_text('% CODEX-FILE-ROLES-BEGIN\n% '+json.dumps(record)+'\n% CODEX-FILE-ROLES-END\n'+source.read_text(encoding='utf-8'),encoding='utf-8')
        before=source.read_bytes()
        self.assertEqual(scan(self.root,storage)['authority'],'legacy')
        clear_project(self.root,storage,'.codex-review/state.json',0,-1)
        current=scan(self.root,storage)
        self.assertEqual(current['status'],'unconfirmed')
        with patch('review_host_client.HostSession',FakeHostSession):
            result=save(self.root,{'owner':'main.tex','previous_owner':None,'previous_files':[],
                'structure':current['structure'],'revision':current['revision'],'owner_sha256':digest(before),'files':files},storage)
        self.assertTrue(result['saved'])
        self.assertEqual(scan(self.root,storage)['authority'],'paper')
        self.assertEqual(source.read_bytes(),before)

    def test_reset_metadata_commit_failure_is_not_reported_as_unstarted(self):
        from contextlib import contextmanager
        from unittest.mock import patch
        from project_reset import ProjectResetNotStarted
        @contextmanager
        def failing(*args):
            yield {}
            raise OSError('commit failed')
        with patch('project_reset.project_reset_transaction',failing):
            with self.assertRaises(OSError) as failure:
                clear_project(self.root,self.root,'.codex-review/state.json',0,-1)
        self.assertNotIsInstance(failure.exception,ProjectResetNotStarted)

    def test_project_reset_clears_owned_state_and_backup_metadata_but_keeps_sources_and_global_preferences(self):
        storage=Path(tempfile.mkdtemp(prefix='reset-storage-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        review=self.root/'.codex-review';(review/'objects').mkdir(parents=True)
        (review/'state.json').write_text('{"schema":3,"next":[1,1],"edits":{},"objects":{},"owner":".codex-review/state.json"}',encoding='utf-8')
        for name in ('candidate.json',): (review/'objects'/name).write_text('{}',encoding='utf-8')
        (review/'requests'/'batch-a').mkdir(parents=True)
        (review/'requests'/'batch-a'/'notes.txt').write_text('prepared handoff',encoding='utf-8')
        (review/'terminology.json').write_text('{"terms":[]}',encoding='utf-8')
        (review/'automatic-backup.json').write_text('{}',encoding='utf-8')
        (review/'automatic-index').write_text('index',encoding='utf-8')
        (review/'unrelated.txt').write_text('keep',encoding='utf-8')
        (self.root/'paper.tex').write_text('source',encoding='utf-8')
        (self.root/'paper.pdf').write_bytes(b'pdf')
        write_roles(storage,self.root,'.codex-review/state.json',0,{'owner':'paper.tex','files':[],'structure':[]})
        write(storage,self.root,'.codex-review/state.json',0,[{'kind':'background','text':'project','evidence':'author','source':'author'}])
        write_personal(storage,None,0,[{'category':'writing','text':'global','enabled':True}])
        before=project_reset_snapshot(storage,self.root,'.codex-review/state.json')
        clear_project(self.root,storage,'.codex-review/state.json',before['roles_revision'],before['background_revision'])
        for name in ('state.json','objects','terminology.json','automatic-backup.json','automatic-index','requests'):
            self.assertFalse((review/name).exists(),name)
        for name in ('writer.lock','backup-ledger.lock','unrelated.txt'):
            self.assertTrue((review/name).exists(),name)
        self.assertEqual((self.root/'paper.tex').read_text(encoding='utf-8'),'source')
        self.assertEqual((self.root/'paper.pdf').read_bytes(),b'pdf')
        self.assertIsNone(read_roles(storage,self.root)['record'])
        self.assertEqual(read(storage,self.root,'.codex-review/state.json')['entries'],[])
        self.assertEqual(read_personal(storage)['entries'][0]['text'],'global')

    def test_project_reset_checks_revisions_before_removing_plugin_files(self):
        storage=Path(tempfile.mkdtemp(prefix='reset-stale-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        review=self.root/'.codex-review';review.mkdir()
        state=review/'state.json';state.write_text('{}',encoding='utf-8')
        write_roles(storage,self.root,'.codex-review/state.json',0,{'owner':'paper.tex','files':[],'structure':[]})
        before=project_reset_snapshot(storage,self.root,'.codex-review/state.json')
        with self.assertRaisesRegex(ValueError,'文件角色在重置期间发生变化'):
            clear_project(self.root,storage,'.codex-review/state.json',before['roles_revision']+1,before['background_revision'])
        self.assertEqual(state.read_text(encoding='utf-8'),'{}')

    def test_project_reset_without_review_directory_does_not_create_plugin_files(self):
        storage=Path(tempfile.mkdtemp(prefix='reset-empty-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        project=Path(tempfile.mkdtemp(prefix='reset-empty-project-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        review=project/'.codex-review'
        result=clear_project(project,storage,'.codex-review/state.json',0,-1)
        self.assertEqual(result,{'unlinked':False,'shared':False})
        self.assertFalse(review.exists())

    @unittest.skipIf(os.name == 'nt', 'Windows does not expose POSIX FIFO fixtures')
    def test_project_reset_rejects_special_files_before_removing_anything(self):
        storage=Path(tempfile.mkdtemp(prefix='reset-special-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        review=self.root/'.codex-review';(review/'objects').mkdir(parents=True)
        state=review/'state.json';state.write_text('{}',encoding='utf-8')
        os.mkfifo(review/'objects'/'stream')
        with self.assertRaisesRegex(ValueError,'特殊文件'):
            clear_project(self.root,storage,'.codex-review/state.json',0,-1)
        self.assertTrue(state.exists())

    def test_project_reset_unlinks_only_selected_project_and_preserves_global_personal_data(self):
        storage = Path(tempfile.mkdtemp(prefix='background-reset-', dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        first, second = self.root, Path(tempfile.mkdtemp(prefix='other-project-', dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        (second / 'paper.tex').write_text('\\documentclass{article}\n', encoding='utf-8')
        for root, owner in ((first, '任意名称.tex'), (second, 'paper.tex')):
            record={'owner':owner,'files':[{'file':owner,'roles':['manuscript'],'root':owner}],'structure':[]}
            write_roles(storage, root, '.codex-review/state.json', 0, record)
            write(storage, root, '.codex-review/state.json', 0, [{'kind':'background','text':'Project facts '+str(root),'evidence':'author','source':'author'}])
        personal=write_personal(storage, None, 0, [{'category':'writing','text':'Use concise prose','enabled':True}])
        before=project_reset_snapshot(storage, first, '.codex-review/state.json')
        result=reset_project(storage, first, '.codex-review/state.json', before['roles_revision'], before['background_revision'])
        self.assertTrue(result['unlinked'])
        self.assertFalse(result['shared'])
        self.assertIsNone(read_roles(storage, first)['record'])
        self.assertEqual(read(storage, first, '.codex-review/state.json')['entries'],[])
        self.assertEqual(read_roles(storage, second)['record']['owner'],'paper.tex')
        self.assertEqual(read(storage, second, '.codex-review/state.json')['entries'][0]['text'],'Project facts '+str(second))
        self.assertEqual(read_personal(storage)['entries'],personal['entries'])

    def test_project_reset_keeps_shared_background_and_roles_linked_elsewhere(self):
        storage=Path(tempfile.mkdtemp(prefix='shared-background-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        second=Path(tempfile.mkdtemp(prefix='shared-project-',dir=os.environ['SOURCE_REVIEW_FIXTURES']))
        (second/'paper.tex').write_text('\\documentclass{article}\n',encoding='utf-8')
        write_roles(storage,self.root,'.codex-review/state.json',0,{'owner':'任意名称.tex','files':[],'structure':[]})
        first_bg=write(storage,self.root,'.codex-review/state.json',0,[{'kind':'background','text':'Shared facts','evidence':'author','source':'author'}])
        project,owner=identity(second,'paper.tex')
        with connect(storage) as db:
            first=read(storage,self.root,'.codex-review/state.json')
            paper=db.execute('SELECT id FROM papers WHERE revision=?',(first_bg['revision'],)).fetchone()[0]
            db.execute('INSERT INTO aliases(root,owner,paper_id) VALUES(?,?,?)',(project,owner,paper))
            db.commit()
        before=project_reset_snapshot(storage,self.root,'.codex-review/state.json')
        self.assertTrue(before['shared'])
        reset_project(storage,self.root,'.codex-review/state.json',before['roles_revision'],before['background_revision'])
        self.assertEqual(read(storage,second,'paper.tex')['entries'][0]['text'],'Shared facts')
        self.assertIsNone(read_roles(storage,self.root)['record'])
        self.assertEqual(read_personal(storage)['entries'],[])

    def test_empty_manuscript_and_review_can_default_to_their_own_compile_file(self):
        from document_roles import validate_entries
        self.write('empty.tex', '')
        spec = self.spec()
        for item in spec['files']:
            if item['file'] in ('empty.tex','opinions.tex'):
                item['roles'] = ['manuscript'] if item['file'] == 'empty.tex' else ['review']
                item['root'] = item['file']
        facts = {item['file']:item for item in spec['structure']}
        validate_entries(spec['files'],facts)
        next(item for item in spec['files'] if item['file']=='empty.tex')['root']='opinions.tex'
        with self.assertRaisesRegex(RoleError, '不可独立编译'):
            validate_entries(spec['files'],facts)

    def test_commented_verbatim_opening_does_not_hide_real_include(self):
        from document_roles import literal_includes
        text = '% Example: \\begin{verbatim}\n\\input{real}\n% \\end{verbatim}\n'
        self.assertEqual(literal_includes(text), ['real'])
        self.assertEqual(literal_includes('\\begin{verbatim}\n\\input{ignored}\n\\end{verbatim}\n\\input{real}\n'), ['real'])

    def test_quoted_literal_include_paths_are_part_of_role_structure(self):
        self.write('任意名称.tex', '\\documentclass{article}\n\\includeonly{ignored}\n\\begin{document}\n\\includegraphics{graphic}\n\\input{"章节/method name.tex"}\n% \\input{"ignored path.tex"}\n\\end{document}\n')
        self.write('ignored.tex', 'Not included.\n'); self.write('graphic.tex', 'Not included.\n')
        self.write('章节/method name.tex', '\\input{"nested part.tex"}\n')
        self.write('章节/nested part.tex', 'Text.\n')
        result=scan(self.root); rows={row['file']:row for row in result['structure']}
        self.assertEqual(rows['任意名称.tex']['includes'],['章节/method name.tex'])
        self.assertEqual(rows['章节/method name.tex']['includes'],['章节/nested part.tex'])
        self.assertFalse(rows['任意名称.tex']['unresolved'])

    def test_link_before_role_confirmation_keeps_each_project_independent(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        import json
        from paper_background import link, read, read_roles, write
        from mcp_server import Server
        storage = self.root.parent / ('linked-' + self.root.name)
        old, new = self.root / 'old', self.root / 'new'
        for project in (old, new):
            project.mkdir()
            (project / 'main.tex').write_text('\\documentclass{article}\n\\begin{document}\nToy.\n\\end{document}\n', encoding='utf-8')
            (project / 'reply.tex').write_text('\\documentclass{article}\nReply.\n', encoding='utf-8')

        def confirm(project):
            current = scan(project, storage)
            files = [{'file': row['file'], 'roles': ['manuscript'] if row['file'] == 'main.tex' else ['response'] if row['file'] == 'reply.tex' else ['chapter'],
                      'root': 'main.tex' if row['file'] == 'appendix.tex' else None} for row in current['structure']]
            with patch('review_host_client.HostSession', FakeHostSession):
                return save(project, {'owner':'main.tex', 'previous_owner':current['owner'], 'previous_files':current['files'],
                                      'structure':current['structure'], 'revision':current['revision'],
                                      'owner_sha256':digest((project / 'main.tex').read_bytes()), 'files':files}, storage)

        confirm(old)
        entry = {'kind':'background', 'text':'Fictional background', 'evidence':'author', 'source':''}
        source = write(storage, old, '.codex-review/state.json', 0, [entry])
        before = read_roles(storage, old)
        old_sources = {p.name:p.read_bytes() for p in old.glob('*.tex')}
        link(storage, new, '.codex-review/state.json', {'project':source['project'], 'state':source['state']}, source['revision'])
        (new / 'appendix.tex').write_text('\\section{Appendix}\n', encoding='utf-8')
        confirm(new)
        self.assertEqual(read_roles(storage, old), before)
        self.assertEqual(scan(old, storage)['status'], 'confirmed')
        self.assertEqual(scan(new, storage)['status'], 'confirmed')
        self.assertEqual({p.name:p.read_bytes() for p in old.glob('*.tex')}, old_sources)
        registrations = storage / 'mcp-workspaces'; registrations.mkdir()
        (registrations / 'workspace.json').write_text(json.dumps({'roots':[str(old), str(new)]}), encoding='utf-8')
        server = Server(registrations)
        self.assertEqual(server.call('read_file_roles', {'project':str(old)})['status'], 'confirmed')
        self.assertEqual(server.call('read_file_roles', {'project':str(new)})['status'], 'confirmed')
        with patch('review_host_client.HostSession', lambda root, **kwargs: FakeHostSession(root, storage=storage)):
            self.assertEqual(server.call('read_paper_background', {'project':str(new), 'state':'.codex-review/state.json'})['entries'], [entry])
        new_before = read_roles(storage, new)
        (old / 'appendix.tex').write_text('\\section{Old appendix}\n', encoding='utf-8')
        confirm(old)
        self.assertEqual(read_roles(storage, new), new_before)
        self.assertEqual(read(storage, old, '.codex-review/state.json')['revision'], source['revision'])
        self.assertEqual(read(storage, new, '.codex-review/state.json')['entries'], [entry])

    def test_legacy_shared_roles_are_copied_on_project_confirmation(self):
        import json
        import shutil
        from contextlib import closing
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        from paper_background import connect, identity, read_roles, write_roles
        storage = self.root.parent / ('legacy-' + self.root.name)
        sources = list(self.root.rglob('*.tex'))
        first, second = self.root / 'first', self.root / 'second'
        first.mkdir(); second.mkdir()
        for project in (first, second):
            for source in sources:
                target = project / source.relative_to(self.root)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
        # Build a legacy shared row from an actual role confirmation.
        actual_storage = self.root.parent / ('actual-' + self.root.name)
        current = scan(self.root, actual_storage)
        with patch('review_host_client.HostSession', FakeHostSession): actual = save(self.root, {**self.spec(current), 'revision':current['revision']}, actual_storage)
        confirmed = read_roles(actual_storage, self.root)
        self.assertEqual(actual['revision'], confirmed['revision'])
        with closing(connect(storage)) as db, db:
            paper = db.execute('INSERT INTO papers(revision,entries) VALUES(1,?)', ('[]',)).lastrowid
            for project in (first, second):
                root, owner = identity(project, '.codex-review/state.json')
                db.execute('INSERT INTO aliases(root,owner,paper_id) VALUES(?,?,?)', (root, owner, paper))
            db.execute('INSERT INTO paper_roles(paper_id,revision,record) VALUES(?,?,?)',
                       (paper, confirmed['revision'], json.dumps(confirmed['record'], ensure_ascii=False)))
        self.assertEqual(read_roles(storage, first), confirmed)
        (first / 'extra.tex').write_text('First project.\n', encoding='utf-8')
        first_scan = scan(first, storage)
        first_spec = {**self.spec(first_scan), 'revision':first_scan['revision']}
        with patch('review_host_client.HostSession', FakeHostSession): save(first, first_spec, storage)
        updated = read_roles(storage, first)
        self.assertEqual(read_roles(storage, second), confirmed)
        with self.assertRaisesRegex(ValueError, '角色已变化'):
            write_roles(storage, first, '.codex-review/state.json', confirmed['revision'], updated['record'])
        (second / 'other.tex').write_text('Second project.\n', encoding='utf-8')
        second_scan = scan(second, storage)
        with patch('review_host_client.HostSession', FakeHostSession): save(second, {**self.spec(second_scan), 'revision':second_scan['revision']}, storage)
        self.assertEqual(read_roles(storage, first), updated)
        self.assertEqual(scan(first, storage)['status'], 'confirmed')
        self.assertEqual(scan(second, storage)['status'], 'confirmed')

    def test_paper_role_confirmation_preserves_sources_and_rejects_conflicts(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        from paper_background import read_roles
        storage = self.root.parent / ('profile-' + self.root.name)
        before = {p:p.read_bytes() for p in self.root.rglob('*.tex')}
        data = scan(self.root, storage)
        self.assertEqual(data['status'], 'unconfirmed')
        spec = {**self.spec(data), 'revision':data['revision']}
        with patch('review_host_client.HostSession', FakeHostSession):
            saved = save(self.root, spec, storage)
        self.assertEqual(saved['revision'], 1)
        self.assertEqual(scan(self.root, storage)['status'], 'confirmed')
        self.assertEqual(scan(self.root, storage)['authority'], 'paper')
        self.assertEqual(selected_root(self.root, '章节/method.tex', storage)['root'], '任意名称.tex')
        self.assertEqual({p:p.read_bytes() for p in before}, before)
        with self.assertRaises(RoleError):
            save(self.root, spec, storage)
        self.assertEqual(read_roles(storage, self.root)['revision'], 1)
        self.write('new.tex', 'Additional content.\n')
        self.assertEqual(scan(self.root, storage)['status'], 'changed')

    def test_legacy_source_role_is_not_implicitly_rewritten(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        storage = self.root.parent / ('profile-' + self.root.name)
        with patch('review_host_client.HostSession', FakeHostSession):
            save(self.root, self.spec())
            data = scan(self.root, storage)
            self.assertEqual(data['authority'], 'legacy')
            before = (self.root / '任意名称.tex').read_bytes()
            with self.assertRaisesRegex(RoleError, '旧角色登记'):
                save(self.root, {**self.spec(data), 'revision':data['revision']}, storage)
            spec = {**self.spec(data), 'revision':data['revision'], 'migrate_legacy':True}
            save(self.root, spec, storage)
            self.assertEqual(scan(self.root, storage)['authority'], 'paper')
            self.assertEqual(scan(self.root, storage)['status'], 'confirmed')
            with self.assertRaisesRegex(RoleError, '旧角色登记已变化'):
                save(self.root, spec, storage)
        self.assertEqual((self.root / '任意名称.tex').read_bytes(), before)

    def test_only_explicit_matching_migration_verification_reads_pending_roles(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        from paper_background import write_roles
        storage = self.root.parent / ('profile-' + self.root.name)
        with patch('review_host_client.HostSession', FakeHostSession):
            save(self.root, self.spec())
        old = scan(self.root, storage)
        record = {'owner':old['owner'], 'files':old['files'], 'structure':old['structure']}
        write_roles(storage, self.root, old['review_owner'], 0, record)
        with self.assertRaisesRegex(RoleError, '同时存在'):
            scan(self.root, storage)
        self.assertEqual(scan(self.root, storage, record)['authority'], 'paper-pending')
        self.assertEqual(selected_root(self.root, '章节/method.tex', storage, record)['root'], '任意名称.tex')
        with self.assertRaisesRegex(RoleError, '同时存在'):
            scan(self.root, storage, {**record, 'owner':'letter.tex'})

    def test_host_transition_requires_exact_rules_already_in_paper_profile(self):
        import base64
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        from paper_background import write, write_roles
        from profile_transition_check import verify
        storage = self.root.parent / ('profile-' + self.root.name)
        with patch('review_host_client.HostSession', FakeHostSession):
            save(self.root, self.spec())
        path = self.root / '任意名称.tex'
        rules = '% CODEX-RULES-BEGIN\n% 必须保留数值。\n% CODEX-RULES-END\n'
        path.write_text(rules + path.read_text(encoding='utf-8'), encoding='utf-8', newline='')
        data = scan(self.root, storage)
        record = {'owner':data['owner'], 'files':data['files'], 'structure':data['structure']}
        write_roles(storage, self.root, data['review_owner'], 0, record)
        plan = {'kind':'profile-metadata', 'owner':data['owner'], 'owner_before':base64.b64encode(path.read_bytes()).decode(), 'remove':['CODEX-FILE-ROLES','CODEX-RULES']}
        with self.assertRaisesRegex(ValueError, '缺少精确迁移'):
            verify(self.root, storage, plan)
        entry = {'kind':'constraints','text':rules,'evidence':'author','source':data['owner'] + ':CODEX-RULES'}
        write(storage, self.root, data['review_owner'], 0, [entry])
        self.assertTrue(verify(self.root, storage, plan)['verified'])

    def setUp(self):
        parent = Path(os.environ['SOURCE_REVIEW_FIXTURES']); parent.mkdir(parents=True, exist_ok=True)
        self.root = Path(tempfile.mkdtemp(prefix='roles-', dir=parent))
        (self.root / '章节').mkdir()
        self.write('任意名称.tex', '% !TeX program = pdflatex\n\\documentclass{article}\n\\begin{document}\n\\input{章节/method}\n\\end{document}\n')
        self.write('章节/method.tex', '\\section{Method}\nA factual sentence.\n')
        self.write('letter.tex', '\\documentclass{letter}\nResponse to reviewers. Reviewer 1 comments. We thank the reviewer.\n')
        self.write('opinions.tex', 'Reviewer 2 comments. Major comments.\n')
        self.write('reference_template.tex', '\\documentclass{article}\nReference content.\n')

    def write(self, file, text):
        (self.root / file).write_text(text, encoding='utf-8')

    def spec(self, data=None):
        data = data or scan(self.root)
        return {'owner': '任意名称.tex', 'previous_owner': data['owner'], 'previous_files': data['files'],
                'owner_sha256': digest((self.root / '任意名称.tex').read_bytes()), 'structure': data['structure'],
                'files': [{k: item[k] for k in ('file', 'roles', 'root')} for item in data['suggested']]}

    def test_arbitrary_names_graph_combined_reply_and_no_write_on_scan(self):
        before = {p: p.read_bytes() for p in self.root.rglob('*') if p.is_file()}
        data = scan(self.root)
        inferred = {f['file']: f for f in data['suggested']}
        self.assertEqual(inferred['任意名称.tex']['roles'], ['manuscript'])
        self.assertEqual(inferred['章节/method.tex']['root'], '任意名称.tex')
        self.assertEqual(inferred['letter.tex']['roles'], ['response', 'review'])
        self.assertEqual(inferred['opinions.tex']['roles'], ['review'])
        self.assertEqual(inferred['reference_template.tex']['roles'], ['template'])
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.rglob('*') if p.is_file()})
        self.assertFalse((self.root / '.codex-review').exists())

    def test_confirmation_preserves_bom_crlf_magic_body_and_no_ordinary_reconfirmation(self):
        file = self.root / '任意名称.tex'
        raw = b'\xef\xbb\xbf' + file.read_text(encoding='utf-8').replace('\n', '\r\n').encode('utf-8')
        file.write_bytes(raw)
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        updated = file.read_bytes()
        self.assertTrue(updated.startswith(b'\xef\xbb\xbf% !TeX program = pdflatex\r\n% CODEX-FILE-ROLES-BEGIN'))
        self.assertTrue(updated.endswith(raw[len(b'\xef\xbb\xbf% !TeX program = pdflatex\r\n'):]))
        self.assertEqual(scan(self.root)['status'], 'confirmed')
        self.write('章节/method.tex', '\\section{Method}\nA revised factual sentence.\n')
        self.assertEqual(scan(self.root)['status'], 'confirmed')
        self.assertEqual(selected_root(self.root, '章节/method.tex')['root'], '任意名称.tex')
        self.assertFalse((self.root / '.codex-review/objects').exists())

    def test_add_remove_rename_and_compile_relation_changes_require_confirmation(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        self.write('new.tex', 'A new source.\n')
        self.assertEqual(scan(self.root)['changes'], ['new.tex'])
        self.assertIsNone(selected_root(self.root, '章节/method.tex')['root'])
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        (self.root / 'new.tex').rename(self.root / 'renamed.tex')
        self.assertEqual(set(scan(self.root)['changes']), {'new.tex', 'renamed.tex'})
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        file = self.root / '任意名称.tex'
        file.write_text(file.read_text(encoding='utf-8').replace('\\input{章节/method}', '\\input{renamed}'), encoding='utf-8')
        self.assertEqual(scan(self.root)['status'], 'changed')
        self.assertIn('任意名称.tex', scan(self.root)['changes'])

    def test_stale_structure_owner_bytes_and_metadata_stop_without_source_writes(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        spec = self.spec(); self.write('new.tex', 'New source.')
        before = (self.root / '任意名称.tex').read_bytes()
        with self.assertRaisesRegex(RoleError, '文件或编译关系变化'):
            save(self.root, spec)
        self.assertEqual((self.root / '任意名称.tex').read_bytes(), before)
        spec = self.spec(); spec['owner_sha256'] = '0' * 64
        with self.assertRaisesRegex(RoleError, '拥有文件已改变'):
            save(self.root, spec)
        spec = self.spec()
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, spec)
        with self.assertRaisesRegex(RoleError, '文件或编译关系变化'):
            save(self.root, spec)

    def test_shared_writer_lock_blocks_other_role_and_review_writes(self):
        before = (self.root / '任意名称.tex').read_bytes()
        with writer_lock_at(self.root / '.codex-review'):
            with self.assertRaisesRegex(Conflict, '另一个审核写入'):
                save(self.root, self.spec())
        self.assertEqual((self.root / '任意名称.tex').read_bytes(), before)

    def test_literal_graph_comments_verbatim_cycles_magic_and_dynamic_inputs(self):
        self.write('章节/method.tex', '% !TeX root = ../任意名称.tex\n% \\documentclass{fake}\n\\verb|\\input{fake}|\n\\input{\\dynamic}\n\\input{../任意名称}\n')
        data = scan(self.root)
        fact = next(f for f in data['structure'] if f['file'] == '章节/method.tex')
        self.assertEqual(fact['documentclass'], [])
        self.assertEqual(fact['tex_root'], ['任意名称.tex'])
        self.assertEqual(fact['unresolved'], ['\\dynamic'])
        self.assertNotIn('fake.tex', fact['includes'])

    def test_malformed_duplicate_and_outside_targets_are_not_overwritten(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        for bad in ['% CODEX-FILE-ROLES-BEGIN\n% incomplete\n', '% CODEX-FILE-ROLES-BEGIN\nReal prose\n% CODEX-FILE-ROLES-END\n']:
            with self.assertRaises(RoleError):
                parse_block(bad)
        spec = self.spec(); spec['owner'] = '../outside.tex'
        with self.assertRaisesRegex(RoleError, '不能越出'):
            save(self.root, spec)
        spec = self.spec(); spec['files'][0]['root'] = '../outside.tex'
        with self.assertRaisesRegex(RoleError, '不存在'):
            save(self.root, spec)
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        self.write('duplicate.tex', (self.root / '任意名称.tex').read_text(encoding='utf-8'))
        with self.assertRaisesRegex(RoleError, '多份'):
            scan(self.root)

    def test_role_config_is_not_a_prose_candidate_and_only_machine_comments_are_excluded(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        patcher=patch('review_host_client.HostSession',FakeHostSession);patcher.start();self.addCleanup(patcher.stop)
        with patch('review_host_client.HostSession', FakeHostSession): save(self.root, self.spec())
        text = (self.root / '任意名称.tex').read_text(encoding='utf-8')
        mask = ledger_lines(text.encode('utf-8'))
        self.assertTrue(mask)
        self.assertNotIn(text[:text.index('\\documentclass')].count('\n') + 1, mask)
        self.write('state.tex', '% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-NEXT manuscript=1 response=a\n% CODEX-REVIEW-STATE-END\n')
        review = Review(self.root, 'state.tex')
        updated, _ = review.begin('round', ['任意名称.tex', 'state.tex']); review.persist(updated, digest(review.raw))
        review = Review(self.root, 'state.tex')
        with self.assertRaisesRegex(Conflict, '文件角色登记'):
            review.propose({'file': '任意名称.tex', 'kind': 'manuscript', 'before': '% CODEX-FILE-ROLES-BEGIN', 'after': '% changed'})
        self.assertEqual((self.root / '任意名称.tex').read_text(encoding='utf-8'), text)

    def test_confirmed_role_update_and_manual_prose_accompany_explicit_source_backup(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        patcher=patch('review_host_client.HostSession',FakeHostSession);patcher.start();self.addCleanup(patcher.stop)
        import base64
        from review_checkpoint import plan
        self.write('state.tex', '% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-NEXT manuscript=1 response=a\n% CODEX-REVIEW-STATE-END\n')
        def apply(method, *args):
            r = Review(self.root, 'state.tex'); updated, result = getattr(r, method)(*args); r.persist(updated, digest(r.raw)); return result
        apply('begin', 'round', ['任意名称.tex', 'state.tex'])
        apply('propose', {'file': '任意名称.tex', 'kind': 'manuscript', 'before': '\\input{章节/method}', 'after': '\\input{章节/method}\nAccepted text.'})
        r = Review(self.root, 'state.tex'); version = r.state['edits']['1']['versions'][-1]
        apply('decide', ['1'], [], {'1': version})
        save(self.root, self.spec())
        checkpoint = plan(Review(self.root, 'state.tex'))
        payload = base64.b64decode(checkpoint['sources']['任意名称.tex']['content']).decode('utf-8')
        self.assertIn('CODEX-FILE-ROLES-BEGIN', payload)
        self.assertIn('Accepted text.', payload)
        self.assertNotIn('CODEX-REVIEW-DATA', payload)
        file = self.root / '任意名称.tex'
        file.write_text(file.read_text(encoding='utf-8').replace('Accepted text.', 'Author manual text.'), encoding='utf-8')
        checkpoint = plan(Review(self.root, 'state.tex'))
        payload = base64.b64decode(checkpoint['sources']['任意名称.tex']['content']).decode('utf-8')
        self.assertIn('Author manual text.', payload)
        self.assertIn('CODEX-FILE-ROLES-BEGIN', payload)
        self.assertNotIn('CODEX-REVIEW-DATA', payload)
        self.assertIn('任意名称.tex', checkpoint['manual_files'])
