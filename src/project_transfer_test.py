"""Project vocabulary transfer through the same editor and MCP contracts."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mcp_server import Server, VERSION
from source_review import Conflict, digest, writer_lock_at
from test_paths import fixture_root
from writing_tasks import host_command


def key(name):
    return dict(kind='term', id=name)


def row(name, **values):
    return dict(**key(name), term={'id':name, 'preferred':name, **values})


def bundle(*items):
    return dict(format='texscholar-library', version=1, scope='project', items=list(items))


class ProjectTransfer(unittest.TestCase):
    def setUp(self):
        self.storage = Path(tempfile.mkdtemp(prefix='term-transfer-', dir=fixture_root()))
        self.paper = self.storage / 'paper'
        self.file = self.paper / '.codex-review' / 'terminology.json'
        self.file.parent.mkdir(parents=True)
        self.server = Server(self.storage / 'mcp-workspaces')
        self.server.registrations.mkdir()
        (self.server.registrations / 'test.json').write_text(
            json.dumps({'roots':[str(self.paper)]}), encoding='utf-8')

    def call(self, action, **args):
        return self.server.call('library_transfer', {'action':action, 'project':str(self.paper),
                                                     'scope':'project', **args})

    def host(self, root, operation):
        self.assertEqual(root, self.paper)
        if operation['action'] == 'confirm_term_patch':
            self.assertTrue(operation['changes'])
            return {'status':'confirmed'}
        self.assertEqual(operation['action'], 'write_terminology')
        self.assertEqual(operation['expected_sha256'], digest(self.file.read_bytes()) if self.file.exists() else None)
        self.file.write_bytes(operation['text'].encode('utf-8'))
        return dict(status='completed', sha256=digest(self.file.read_bytes()))

    def test_transport_and_registration(self):
        tools = self.server.message({'id':1,'method':'tools/list'})['result']['tools']
        tool = next(t for t in tools if t['name'] == 'library_transfer')
        self.assertFalse(tool['annotations']['readOnlyHint'])
        self.assertEqual(set(tool['inputSchema']['required']), {'action','scope'})
        with patch('writing_tasks.ask_host') as host:
            for invalid in [dict(path=str(self.file)), dict(changes_file='batch.json'), dict(scope='other'),
                            dict(project=str(self.storage)), dict(project=None), dict(expected_plugin_version='0.0.0')]:
                with self.assertRaises(Conflict):
                    self.call('catalog', **invalid)
            with self.assertRaises(Conflict):
                self.call('delete')
            host.assert_not_called()
        self.assertEqual(self.call('catalog')['plugin_version'], VERSION)
        with patch('library_transfer.transfer', return_value={'items':[]}) as delegate:
            for scope in ('personal','source'):
                self.server.call('library_transfer', dict(action='catalog',scope=scope))
                delegate.assert_called_with(self.server, dict(action='catalog',scope=scope))

    def test_export_selects_ancestors_and_legacy_round_trip(self):
        legacy = dict(preferred='旧词条', kind='acronym', variants=['旧名'], meaning='原有释义')
        leaf = row('sample-term', concept='sample-parent', forms={'plural':'example terms'})
        parent = row('sample-parent', parents=['sample-base'])
        terms = [legacy, leaf['term'], parent['term'], row('sample-base')['term'], row('unrelated')['term']]
        self.file.write_text(json.dumps(dict(terms=terms),ensure_ascii=False), encoding='utf-8')
        catalog = host_command(self.storage, dict(action='tool', name='library_transfer',
            params=dict(scope='project', action='catalog', project=str(self.paper))))
        legacy_key = key(catalog['items'][0]['id'])
        exported = self.call('export', expected_revision=catalog['revision'], selection=[legacy_key,key('sample-term')])
        self.assertCountEqual(exported['dependencies'], [key('sample-base'),key('sample-parent')])
        doc = exported['document']
        self.assertEqual([item['term'] for item in doc['items']], terms[:-1])
        for invalid in [dict(expected_revision='stale'), dict(selection=[]),
                        dict(selection=[key('missing')]), dict(selection=[legacy_key,legacy_key])]:
            with self.assertRaises(Conflict):
                self.call('export', **invalid)
        self.file.write_text('{"terms":[]}', encoding='utf-8')
        preview = self.call('preview', document=doc, selection=[key('sample-term')])
        self.assertEqual(preview['errors'], [])
        self.assertCountEqual(preview['dependencies'], exported['dependencies'])
        with patch('writing_tasks.ask_host', side_effect=self.host) as host:
            saved = self.call('import', document=doc, expected_revision=preview['revision'])
            self.assertEqual(saved['status'], 'completed')
            self.assertEqual(self.call('export')['document'], doc)
            again = self.call('import', document=doc, expected_revision=saved['revision'])
            self.assertEqual(again['status'], 'unchanged')
            self.assertEqual(host.call_count, 2)
        self.assertEqual(json.loads(self.file.read_text(encoding='utf-8'))['terms'], terms[:-1])

    def test_file_compare_and_selected_replacement(self):
        local = bundle(row('mine',meaning='原意'), row('keep',variants=['old']), row('local-only'))
        incoming = bundle(row('mine', forms={'plural':'ours'}), row('keep',preferred='new'))
        with patch.object(self.server, 'project', side_effect=AssertionError('offline comparison')):
            comparison = self.server.call('library_transfer', dict(scope='project',action='compare',
                                                                  other=local,document=incoming))
        self.assertIsNone(comparison['revision'])
        self.assertEqual([c['status'] for c in comparison['changes']], ['conflict','conflict','only_before'])
        before = [r['term'] for r in local['items']]
        self.file.write_bytes(json.dumps(dict(terms=before)).encode())
        revision = self.call('catalog')['revision']
        request = dict(document=incoming, expected_revision=revision)
        with patch('writing_tasks.ask_host', side_effect=self.host) as host:
            self.assertEqual(self.call('import', **request)['status'], 'unchanged')
            host.assert_not_called()
            saved = self.call('import', **request, replace=[key('mine')])
            self.assertEqual(saved['status'], 'completed')
            self.assertEqual(host.call_args_list[0].args[1]['changes'],
                             [dict(id='mine', before=before[0], after=incoming['items'][0]['term'])])
            with self.assertRaises(Conflict):
                self.call('import', **request, strategy='replace')
        self.assertEqual(json.loads(self.file.read_bytes())['terms'], [incoming['items'][0]['term'], *before[1:]])

    def test_invalid_batch_and_enforced_rules_never_reach_writer(self):
        rule = dict(enforced=True,roles=['manuscript'],forbidden=['unapproved'])
        old = json.dumps(dict(terms=[row('protected',author_rule=rule)['term']])).encode()
        self.file.write_bytes(old)
        rev = self.call('catalog')['revision']
        valid = row('new-term')
        with patch('writing_tasks.ask_host') as host:
            for invalid in [dict(bundle(valid),scope='personal'), dict(bundle(valid),version=True),
                            bundle(valid,valid), bundle(valid,row('broken',forms={'plural':''})),
                            bundle(valid,dict(row('bad'),op='delete')), bundle(valid,row('bad',op='delete')),
                            bundle(valid,dict(row('bad'),id='different')),
                            bundle(valid,row('bad',parents=['missing-test-concept'])),
                            bundle(valid,row('a',concept='b'),row('b',parents=['a'])),
                            bundle(valid,row('protected')), bundle(valid,row('another',author_rule=rule))]:
                with self.subTest(doc=invalid):
                    self.assertTrue(self.call('preview',document=invalid,strategy='replace')['errors'])
                    with self.assertRaises(Conflict):
                        self.call('import',document=invalid,strategy='replace',expected_revision=rev)
            host.assert_not_called()
        self.assertEqual(self.file.read_bytes(), old)

    def test_personal_dependency_and_editor_guards(self):
        incoming = bundle(row('sample-name',concept='personal-concept'))
        rev = self.call('catalog')['revision']
        with patch('project_transfer.resources') as library:
            library.return_value.rows.return_value = [{'id':'personal-concept'}]
            self.assertFalse(self.call('preview', document=incoming)['errors'])
            library.return_value.rows.return_value.append({'id':'sample-name'})
            self.assertTrue(self.call('preview', document=incoming)['errors'])
        doc = bundle(row('fresh'))
        with patch('writing_tasks.ask_host', return_value={'status':'cancelled'}) as host:
            with self.assertRaises(Conflict):
                self.call('import', document=doc)
            host.assert_not_called()
            self.assertEqual(self.call('import',document=doc,expected_revision=rev)['status'], 'cancelled')
        with patch('writing_tasks.ask_host', return_value={'status':'confirmed'}) as host, writer_lock_at(self.file.parent):
            with self.assertRaises(Conflict):
                self.call('import',document=doc,expected_revision=rev)
            self.assertEqual(host.call_count, 1)
        self.assertFalse(self.file.exists())
        def edit(root, operation):
            self.file.write_bytes(b'{"terms":[]}')
            return {'status':'confirmed'}
        with patch('writing_tasks.ask_host', side_effect=edit), self.assertRaisesRegex(Conflict,'已变化'):
            self.call('import',document=doc,expected_revision=rev)
        self.assertEqual(self.file.read_bytes(), b'{"terms":[]}')
