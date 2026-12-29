"""Exercise JSON transfer against isolated SQLite libraries and real proposals."""
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from library_transfer import document, transfer
from source_review import Conflict
from test_paths import fixture_root
from writing_store import DEFAULT_PROFILE, WritingStore
from writing_store_test import concept, paragraph


class LibraryTransfer(unittest.TestCase):
    def setUp(self):
        root = Path(tempfile.mkdtemp(prefix='transfer-', dir=fixture_root()))
        self.server = SimpleNamespace(registrations=root / 'registrations')
        self.store = WritingStore(root / 'user', root / 'writing.sqlite', source_enabled=True)
        self.resources = self.enterContext(patch('writing_tasks.resources', return_value=self.store))

    def call(self, action, **params):
        return transfer(self.server, {'scope': 'personal', 'action': action, **params})

    def seed(self, records, scope='personal', operation='seed'):
        revision = self.store.query({'scope': scope})['revision']
        proposal = self.store.propose(dict(scope=scope, operation_id=operation,
                                           expected_revision=revision, changes=records))
        return self.store.apply(proposal['proposal_id'], revision)['revision']

    def test_catalog_and_export_use_effective_rows_not_history(self):
        self.seed(paragraph(), 'source')
        self.store.export_builtin(self.store.builtin)
        local = concept(preferred='local network')
        revision = self.seed([local, dict(kind='expression', id='plural', op='delete')])
        self.store.propose(dict(scope='personal', operation_id='draft', expected_revision=revision,
                                changes=[concept('pending')]))
        catalog = self.call('catalog')
        exported = self.call('export', expected_revision=revision)
        self.assertEqual(exported['document'], document('personal', catalog['items']))
        self.assertEqual(exported['dependencies'], [])
        self.assertEqual([r for r in catalog['items'] if r['kind'] == 'concept'], [local])
        self.assertFalse(any(r['kind'] == 'expression' for r in catalog['items']))
        self.assertIn(concept(), self.call('catalog', scope='source')['items'])
        self.resources.assert_called_with(self.server.registrations.parent, True)
        with self.assertRaisesRegex(Conflict, '修订'):
            self.call('export', expected_revision='old')

    def test_link_and_leaf_dependency_closure_and_selected_import(self):
        records = paragraph()
        records[1]['parent'] = 'middle'
        records[2]['fields']['model']['choices'] = ['net']
        records[-1]['parents'] = ['base']
        records += [concept('base', 'system'), concept('spare'),
                    dict(kind='variant', id='middle', slot='a', parent='parent'),
                    dict(kind='variant', id='sibling', slot='a', parent='middle', text='We test.'),
                    dict(kind='variant', id='unrelated', slot='a', text='We collect data.'),
                    dict(kind='variant', id='another', slot='b', text='We evaluate.'),
                    dict(kind='link', id='direct', from_slot='a', from_id='leaf',
                         to_slot='b', to_id='end', rule='allow')]
        self.seed(records, 'source')
        leaf = [dict(kind='variant', id='leaf')]
        expected = {'leaf', 'middle', 'parent', 'a', DEFAULT_PROFILE, 'net', 'base', 'plural'}
        for selection, ids in [(leaf, expected),
                               ([dict(kind='link', id='join')], expected | {'join', 'b', 'end', 'another', 'sibling'}),
                               ([dict(kind='link', id='direct')], expected | {'direct', 'b', 'end'})]:
            with self.subTest(selection=selection):
                result = self.call('export', scope='source', selection=selection)
                self.assertEqual({r['id'] for r in result['document']['items']}, ids)
                self.assertEqual({r['id'] for r in result['dependencies']}, ids - {selection[0]['id']})
        full = self.call('export', scope='source')['document']
        preview = self.call('preview', document=full, selection=leaf)
        self.assertEqual(preview['errors'], [])
        self.assertEqual({r['id'] for r in preview['changes']}, expected)
        self.assertEqual({r['id'] for r in preview['dependencies']}, expected - {'leaf'})
        imported = self.call('import', document=full, selection=leaf, expected_revision=preview['revision'],
                             operation_id='subset')
        self.assertEqual(imported['status'], 'pending')
        self.assertFalse(self.store.rows('variant'))
        self.store.apply(imported['proposal_id'], preview['revision'])
        self.assertEqual({r['id'] for r in self.call('catalog')['items']}, expected)

    def test_default_keep_per_key_overrides_and_revision_bound_proposals(self):
        revision = self.seed([concept(), concept('same'), concept('other'), dict(kind='profile', id='net', name='old')])
        incoming = document('source', [concept(preferred='replacement'), concept('same'), concept('other', 'another'),
                                       dict(kind='profile', id='net', name='new'), concept('new')])
        preview = self.call('preview', document=incoming)
        self.assertEqual(preview['errors'], [])
        self.assertEqual([r['status'] for r in preview['changes']], ['conflict', 'same', 'conflict', 'conflict', 'new'])
        self.assertEqual(preview['changes'][0]['before'], concept())
        self.assertEqual(preview['changes'][0]['after'], incoming['items'][0])
        self.assertIsNone(preview['changes'][-1]['before'])
        args = dict(document=incoming, expected_revision=revision)
        with self.assertRaisesRegex(Conflict, 'operation_id'):
            self.call('import', **args)
        proposal = self.call('import', **args, operation_id='keep')
        self.assertEqual([r['id'] for r in self.store.diff(proposal['proposal_id'])['changes']], ['new'])
        args.update(replace=[dict(kind='profile', id='net')], operation_id='one')
        proposal = self.call('import', **args)
        self.assertEqual(self.call('import', **args), proposal)
        self.store.apply(proposal['proposal_id'], revision)
        self.assertEqual(self.store.rows('concept', ids=['net']), [concept()])
        self.assertEqual(self.store.rows('profile', ids=['net'])[0]['name'], 'new')
        with self.assertRaisesRegex(Conflict, '修订'):
            self.call('import', **args)
        result = self.call('import', document=incoming, expected_revision=self.store.revision(), operation_id='noop')
        self.assertEqual(result['status'], 'unchanged')

    def test_kept_parent_conflict_is_visible_and_replace_resolves_it(self):
        self.seed([dict(kind='slot', id='a', section='methods', role='train', group='main'),
                   dict(kind='variant', id='parent', slot='a')])
        self.seed(paragraph(), 'source')
        data = self.call('export', scope='source', selection=[dict(kind='variant', id='leaf')])['document']
        preview = self.call('preview', document=data)
        self.assertIn('未定义空位', preview['errors'][0])
        self.assertIn('parent', [r['id'] for r in preview['changes'] if r['status'] == 'conflict'])
        args = dict(document=data, expected_revision=preview['revision'], operation_id='resolve')
        with self.assertRaisesRegex(Conflict, '未定义空位'):
            self.call('import', **args)
        self.assertFalse(self.store.query(dict(kind='proposal'))['items'])
        self.assertEqual(self.call('preview', document=data, strategy='replace')['errors'], [])
        self.assertEqual(self.call('import', **args, strategy='replace')['status'], 'pending')

    def test_malformed_and_incomplete_imports_never_create_a_store(self):
        data = document('personal', [concept()])
        for bad in [dict(data, version=True), dict(data, scope='project'), dict(data, format='other'),
                    dict(data, items=[concept(), concept()]), dict(data, items=[dict(concept(), op='delete')]),
                    dict(data, items=[concept(), dict(kind='concept', id='bad')]),
                    dict(data, items=[concept(), dict(concept('bad'), parents=['missing'])]),
                    dict(data, items=[dict(kind='slot', id='a', profile=DEFAULT_PROFILE,
                                           section='methods', role='train', group='main')]),
                    dict(data, items=[dict(concept(), parents=['net'])])]:
            with self.subTest(bad=bad):
                preview = self.call('preview', document=bad)
                self.assertTrue(preview['errors'])
                with self.assertRaises(Conflict):
                    self.call('import', document=bad, expected_revision=preview['revision'], operation_id='bad')
        for args in [dict(other=data), dict(selection=[]), dict(selection=[dict(kind='slot', id='net')]),
                     dict(replace=[dict(kind='concept', id='net')]), dict(strategy='discard')]:
            self.assertTrue(self.call('preview', document=data, **args)['errors'])
        self.assertFalse(self.store.home.exists())

    def test_compare_documents_without_opening_a_store(self):
        self.resources.side_effect = AssertionError('offline comparison')
        first = document('source', [concept(), concept('new'), dict(concept('flag'), when={'x': True})])
        second = document('personal', [concept(), concept('old'), dict(concept('flag'), when={'x': 1})])
        result = self.call('compare', document=first, other=second)
        self.assertEqual(result['errors'], [])
        self.assertEqual([r['status'] for r in result['changes']], ['same', 'new', 'conflict', 'only_before'])
        self.assertEqual(result['changes'][-1]['before'], concept('old'))
        self.assertIsNone(result['changes'][-1]['after'])
