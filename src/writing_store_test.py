"""Local writing resources. Each case owns a fresh, retained fixture directory."""
import os
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from source_review import Conflict
from writing_store import WritingStore


def concept(key='net', preferred='network'):
    return dict(kind='concept', id=key, preferred=preferred, meaning='网络', aliases=['NN'])


def paragraph():
    return [
        dict(kind='link', id='join', from_slot='a', to_slot='b', from_id='start', to_id='*', rule='prefer'),
        dict(kind='variant', id='leaf', slot='a', parent='parent', text='We train {model}.'),
        dict(kind='variant', id='parent', slot='a', group='start', fields={'model': dict(type='term', concept='net')}),
        dict(kind='variant', id='end', slot='b', text='We report results.'),
        dict(kind='slot', id='a', section='methods', role='train', group='main'),
        dict(kind='slot', id='b', section='methods', role='report', group='main'),
        dict(kind='expression', id='plural', concept='net', form='plural', text='networks'),
        concept(),
    ]


class WritingResources(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix='writing-', dir=os.environ.get('SOURCE_REVIEW_FIXTURES')))
        self.home = self.root / 'user'
        self.builtin = self.root / 'writing.sqlite'
        self.store = WritingStore(self.home, self.builtin)

    def propose(self, operation, changes, scope='personal'):
        revision = self.store.query(dict(scope=scope))['revision']
        return self.store.propose(dict(operation_id=operation, scope=scope, expected_revision=revision,
                                       changes=changes))

    def commit(self, operation, changes, scope='personal'):
        summary = self.propose(operation, changes, scope)
        return self.store.apply(summary['proposal_id'], summary['revision'])

    def test_empty_reads_are_virtual_and_source_is_opt_in(self):
        self.assertEqual(self.store.query({})['revision'], self.store.revision())
        self.assertEqual(self.store.rows('profile')[0]['id'], 'method_experiment')
        self.assertFalse(self.store.rows('slot'))
        with self.assertRaises(Conflict):
            self.store.propose(dict(operation_id='test', scope='source', source_enabled=True, changes=[concept()]))
        with self.assertRaises(Conflict):
            self.store.export_builtin(self.builtin)
        self.assertFalse(self.home.exists())
        self.assertFalse(self.builtin.exists())

    def test_idempotent_retries_and_stale_approval_across_workers(self):
        revision = self.store.revision()
        args = dict(scope='personal', operation_id='test', expected_revision=revision, changes=[concept()])
        summary = self.store.propose(args)
        other = self.propose('other', [concept('another'), concept(preferred='alternative')])
        reopened = WritingStore(self.home, self.builtin)
        self.assertFalse(reopened.rows('concept'))
        self.assertEqual(reopened.propose(args), summary)
        self.assertEqual(reopened.diff(summary['proposal_id'])['changes'][0]['after'], concept())
        with self.assertRaises(Conflict):
            reopened.propose({**args, 'changes': [concept('new')]})
        applied = reopened.apply(summary['proposal_id'], revision)
        self.assertEqual(self.store.propose(args), applied)
        self.assertEqual(self.store.query(dict(operation_id='test')), applied)
        self.assertEqual(self.store.apply(summary['proposal_id'], revision), applied)
        for value in (revision, applied['revision']):
            with self.assertRaisesRegex(Conflict, 'concept net。'):
                self.store.apply(other['proposal_id'], value)
        self.assertEqual(self.store.rows('concept'), [concept()])

    def test_selected_groups_are_new_independent_proposals(self):
        original = self.propose('all', [*paragraph(), concept('extra')])
        args = dict(scope='personal', expected_revision=original['revision'], proposal_id=original['proposal_id'])
        details = self.store.query({**args, 'batch_group': 'concept'})
        self.assertEqual(len(details['changes']), 2)
        with self.assertRaises(Conflict):
            self.store.propose({**args, 'operation_id': 'invalid', 'include_groups': ['expression']})
        chosen = self.store.propose({**args, 'operation_id': 'select', 'include_groups': ['concept'],
                                     'exclude_ids': ['extra']})
        self.assertNotEqual(chosen['proposal_id'], original['proposal_id'])
        self.store.apply(chosen['proposal_id'], chosen['revision'])
        self.assertEqual(self.store.rows('concept'), [concept()])
        current = self.store.query(dict(operation_id='all'))
        self.assertEqual(current, dict(original, status='stale', conflicts=['concept net'],
                                       current_revision=self.store.query({})['revision']))

    def test_combined_lookup_and_pagination_are_revision_bound(self):
        self.commit('all', paragraph())
        query = dict(kind='slot', profile='method_experiment', section='methods', group='main',
                     fields=['role'], limit=1)
        first = self.store.query(query)
        self.assertEqual(first['items'], [dict(kind='slot', id='a', role='train')])
        self.assertEqual(first['remaining'], 1)
        follow = {**query, 'cursor': first['cursor']}
        second = self.store.query(follow)
        self.assertIsNone(second['cursor'])
        self.assertEqual(second['items'][0]['id'], 'b')
        self.assertEqual(self.store.query(dict(kind='concept', q='nn'))['items'], [concept()])
        self.assertEqual(self.store.query(dict(kind='concept', q='网络'))['items'], [concept()])
        self.assertFalse(self.store.query(dict(kind='concept', q='preferred'))['items'])
        self.assertEqual(self.store.rows('slot', ids=['b', 'unknown'])[0]['role'], 'report')
        self.assertEqual(self.store.rows('expression', concept=['net'])[0]['text'], 'networks')
        self.assertEqual(self.store.rows('link', slots=['a'])[0]['id'], 'join')
        self.assertFalse(self.store.rows('link', slots=['b']))
        self.assertEqual(len(self.store.rows('variant', slots=['a'])), 2)
        with self.assertRaises(Conflict):
            self.store.query({**follow, 'group': 'elsewhere'})
        self.commit('new', [concept('other')])
        with self.assertRaises(Conflict):
            self.store.query(follow)

    def test_invalid_references_and_inherited_fields_rollback_the_whole_batch(self):
        revision = self.commit('start', paragraph())['revision']
        for index, record in enumerate([
            dict(kind='concept', id='net', op='delete'),
            dict(kind='variant', id='parent', group='start', slot='a'),
            dict(kind='variant', id='parent', slot='a', parent='parent', group='start'),
            dict(kind='variant', id='evil', slot='b', text='Insert {sentence}.', fields={'sentence': {'type': 'free_sentence'}}),
            dict(kind='variant', id='evil', slot='b', text='Insert {x}.', fields={'x': {'type': 'phrase'}}),
            dict(kind='variant', id='evil', slot='b', text='Insert \\input{file}.'),
            {**paragraph()[0], 'from_id': 'end'},
            {**concept(), 'parents': ['net']},
            {**paragraph()[2], 'group': 'changed'},
        ]):
            with self.subTest(record=record), self.assertRaises(Conflict):
                self.propose(str(index), [concept('extra'), record])
        self.assertEqual(self.store.revision(), revision)
        self.assertEqual(self.store.rows('concept'), [concept()])

    def test_package_excludes_review_and_survives_personal_shadow_and_conflicts(self):
        self.store = WritingStore(self.home, self.builtin, source_enabled=True)
        self.commit('source', paragraph(), 'source')
        self.propose('pending', [concept('not-published')], 'source')
        self.assertEqual(self.store.export_builtin(self.builtin)['count'], len(paragraph()))
        with self.assertRaises(Conflict):
            self.store.export_builtin(self.builtin)
        with closing(sqlite3.connect(self.builtin.as_uri() + '?mode=ro', uri=True)) as db:
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='proposals'").fetchone())
        with self.assertRaisesRegex(Conflict, '作用域'):
            WritingStore(self.root / 'other', self.home / 'writing-source.sqlite').query({})
        original = self.builtin.read_bytes()
        self.assertEqual(self.store.rows('concept'), [concept()])
        local = {**concept(preferred='local network'), 'aliases': ['mine']}
        self.commit('override', [local, dict(kind='expression', id='plural', op='delete')])
        self.assertFalse(self.store.rows('expression'))
        self.assertFalse(self.store.query(dict(kind='concept', q='NN'))['items'])
        self.assertEqual(self.store.rows('concept'), [local])
        self.assertEqual(self.builtin.read_bytes(), original)
        pending = self.propose('old', [concept('old')])
        self.commit('upgrade', [concept(preferred='upstream network')], 'source')
        updated = self.root / 'new.sqlite'
        self.store.export_builtin(updated)
        self.store = WritingStore(self.home, updated)
        with self.assertRaises(Conflict):
            self.store.apply(pending['proposal_id'], pending['revision'])
        self.assertEqual(self.store.query({})['conflicts'], [dict(kind='concept', id='net')])
        self.assertEqual(self.store.rows('concept'), [local])
        self.commit('reset', [dict(kind='concept', id='net', op='reset')])
        self.assertEqual(self.store.rows('concept'), [concept(preferred='upstream network')])
        self.assertFalse(self.store.query({})['conflicts'])


if __name__ == '__main__':
    unittest.main()
