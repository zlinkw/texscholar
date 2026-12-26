import unittest

from draft_engine import prepare, render
from source_review import Conflict


class Library:
    """In-memory effective rows. No SQLite or paper fixture is needed for path tests."""

    def __init__(self, *slots):
        self.records = []
        for slot in slots:
            self.add('slot', slot, section='method', group='overview', role='describe')

    def add(self, kind, key, **fields):
        self.records.append(dict(kind=kind, id=key, **fields))

    def leaf(self, slot, key, text='We compare models.', **fields):
        self.add('variant', key, slot=slot, text=text, **fields)

    def connect(self, key, left, right, source='*', target='*', rule='allow', **fields):
        self.add('link', key, from_slot=left, to_slot=right, from_id=source, to_id=target, rule=rule, **fields)

    def rows(self, kind, *, profile=None, ids=None, slots=None, concept=None, **filters):
        if not (ids or slots or concept):
            raise AssertionError('Unscoped query')
        return [r for r in self.records if r['kind'] == kind
                and (not profile or r.get('profile', 'method_experiment') == profile)
                and (not ids or r['id'] in ids)
                and (not slots or r.get('from_slot' if kind == 'link' else 'slot') in slots)
                and (not concept or r.get('concept') in concept)
                and all(val is None or r.get(key) == val for key, val in filters.items())]


def choose(slot, variant, **fills):
    return {'slot': slot, 'variant': variant, 'fills': fills}


class DraftEngine(unittest.TestCase):
    def test_filter_both_boundaries_and_inherit_group_rules(self):
        library = Library('a', 'b', 'c')
        library.leaf('a', 'start', defines=['encoder'])
        library.add('variant', 'group', slot='b', requires=['encoder'],
                    fields={'n': {'type': 'number'}})
        library.add('variant', 'parent', slot='b', parent='group')
        for key in ('dead_end', 'unreachable', 'use'):
            library.leaf('b', key, 'We use {n} layers.', parent='parent')
        library.leaf('c', 'end', requires=['encoder'])
        library.connect('in', 'a', 'b', 'start', 'group')
        library.connect('block_in', 'a', 'b', 'start', 'unreachable', 'deny')
        library.connect('out', 'b', 'c', 'group', 'end', 'prefer')
        library.connect('block_out', 'b', 'c', 'dead_end', 'end', 'deny')
        request = {'slots': ['b'], 'previous': {'slot': 'a', 'variant': 'start'},
                   'next': {'slot': 'c', 'variant': 'end'}, 'used': ['use']}
        view = prepare(library, [], request)
        self.assertEqual([o['id'] for o in view['slots'][0]['options']], ['use'])
        self.assertEqual(view['links'][1]['prefer'], ['end'])
        result = render(library, [], request, [choose('b', 'use', n=3)])
        self.assertEqual(result['text'], 'We use 3 layers.')
        self.assertEqual(result['provenance']['links'], ['in', 'out'])
        self.assertTrue(result['warnings'])
        for key in ('group', 'dead_end', 'unreachable'):
            with self.subTest(key=key), self.assertRaises(Conflict):
                render(library, [], request, [choose('b', key, n=3)])

    def test_selected_path_checks_pairs_definitions_and_conditions(self):
        library = Library('a', 'b', 'c')
        library.leaf('a', 'define', defines=['feature'])
        library.leaf('a', 'other')
        library.leaf('b', 'pass')
        library.leaf('b', 'skip', when={'use': False})
        library.leaf('c', 'finish', requires=['feature'])
        library.connect('ab', 'a', 'b')
        library.connect('bc', 'b', 'c', when={'ready': True})
        library.connect('except', 'a', 'b', 'define', 'skip', 'deny')
        request = {'slots': ['a', 'b', 'c'], 'locked': {'c': 'finish'}}
        path = [choose('a', 'define'), choose('b', 'pass'), choose('c', 'finish')]
        view = prepare(library, [], request)
        self.assertEqual(view['links'][-1]['needs_facts'], {'finish': ['ready']})
        with self.assertRaisesRegex(Conflict, 'ready'):
            render(library, [], request, path)
        request['facts'] = {'use': False, 'ready': True}
        with self.assertRaisesRegex(Conflict, 'feature'):
            render(library, [], request, [choose('a', 'other'), *path[1:]])
        with self.assertRaisesRegex(Conflict, 'a → b'):
            render(library, [], request, [path[0], choose('b', 'skip'), path[2]])
        with self.assertRaisesRegex(Conflict, '锁定'):
            render(library, [], request, [*path[:2], choose('c', 'other')])
        self.assertEqual(render(library, [], request, path)['text'], '\n'.join(['We compare models.'] * 3))
        with self.assertRaisesRegex(Conflict, 'b → c'):
            prepare(library, [], dict(request, facts={'ready': 1}))

    def test_local_expansion_and_successor_deduplication(self):
        library = Library('a', 'b')
        for i in range(11):
            library.leaf('a', f'v{i:02}', group='choices')
        library.leaf('b', 'end')
        library.connect('any', 'a', 'b')
        request = {'slots': ['a', 'b'], 'section': 'method', 'group': 'overview'}
        view = prepare(library, [], request)
        collapsed, = view['slots'][0]['collapsed']
        self.assertEqual(len(view['slots'][0]['options']) + collapsed['count'], 11)
        expanded = prepare(library, [], dict(request, expand=collapsed['expand']))
        link, = expanded['links']
        self.assertEqual(link['from'], [f'v{i:02}' for i in range(11)])
        self.assertNotIn('collapsed', expanded['slots'][0])
        for change in ({'profile': 'other'}, {'section': 'other'}, {'slots': ['a', 'a']}):
            with self.subTest(change=change), self.assertRaises(Conflict):
                prepare(library, [], dict(request, **change))

    def test_concepts_expressions_and_frozen_bindings(self):
        library = Library('s')
        library.add('concept', 'operation', preferred='operation')
        library.add('concept', 'encoder', preferred='encoder', parents=['operation'])
        library.add('concept', 'map', preferred='map')
        library.add('expression', 'plural1', concept='map', form='plural', text='feature maps')
        library.add('expression', 'plural2', concept='map', form='plural', text='maps', when={'short': True})
        library.leaf('s', 'v', 'We use {name} to extract {maps}.', fields={
            'name': {'type': 'term', 'concept': 'operation', 'form': 'short'},
            'maps': {'type': 'term', 'concept': 'map', 'form': 'plural'}})
        terms = [{'preferred': 'Old', 'variants': ['E']},
                 {'id': 'mine', 'concept': 'encoder', 'preferred': 'our encoder', 'forms': {'short': 'E'},
                  'variants': ['unapproved']}, {'id': 'other', 'preferred': 'unrelated'}]
        request = {'slots': ['s'], 'bindings': {'s': {'name': {'term': 'mine'}}}, 'facts': {'short': False}}
        view = prepare(library, terms, request)
        self.assertEqual({item['id'] for item in view['terms']}, {'mine', 'operation', 'map'})
        values = [choose('s', 'v', maps={'term': 'map'})]
        result = render(library, terms, request, values)
        self.assertEqual(result['text'], 'We use E to extract feature maps.')
        record, = result['provenance']['sentences']
        self.assertEqual(record['terms']['maps']['expression'], 'plural1')
        self.assertEqual(record['template'].format(**record['values']), result['text'])
        self.assertEqual(result, render(library, terms, request, values))
        request['facts']['short'] = True
        with self.assertRaisesRegex(Conflict, 'expression'):
            render(library, terms, request, values)
        values[0]['fills']['maps']['expression'] = 'plural2'
        self.assertEqual(render(library, terms, request, values)['text'], 'We use E to extract maps.')
        with self.assertRaisesRegex(Conflict, '绑定'):
            render(library, terms, request, [choose('s', 'v', name={'term': 'other'})])
        del request['bindings']
        for wrong in ({'term': 'other'}, {'term': 'Old'}, {'term': 'mine', 'form': 'unapproved'}):
            with self.subTest(wrong=wrong), self.assertRaises(Conflict):
                render(library, terms, request, [choose('s', 'v', name=wrong, **values[0]['fills'])])

    def test_open_terms_can_be_expanded_or_bound_directly_by_id(self):
        library = Library('s')
        library.leaf('s', 'v', 'We use {name}.', fields={'name': {'type': 'term'}})
        terms = [{'id': f't{i}', 'preferred': f'Model {i}'} for i in range(10)]
        request = {'slots': ['s']}
        view = prepare(library, terms, request)
        page = view['term_page']
        self.assertEqual(len(view['terms']) + page['remaining'], len(terms))
        self.assertGreater(page['remaining'], 0)
        expanded = prepare(library, terms, {**request, **page['next']})
        self.assertEqual({term['id'] for term in expanded['terms']}, {term['id'] for term in terms})
        result = render(library, terms, request, [choose('s', 'v', name={'term': 't9'})])
        self.assertEqual(result['text'], 'We use Model 9.')
        library.add('concept', 'operation', preferred='operation')
        library.add('expression', 'plural', concept='operation', form='plural', text='operations')
        choice = choose('s', 'v', name={'term': 'operation', 'expression': 'plural'})
        self.assertEqual(render(library, terms, request, [choice])['text'], 'We use operations.')
        with self.assertRaises(Conflict):
            render(library, terms, request, [choose('s', 'v', name={'term': 't9', 'text': 'New model'})])

    def test_typed_substitution_and_no_arbitrary_text_or_tex(self):
        library = Library('s')
        fields = {k: {'type': k} for k in ('phrase', 'symbol', 'number', 'citation', 'reference')}
        fields['phrase']['choices'] = ['our model']
        library.leaf('s', 'v', 'We use {phrase} with {symbol} = {number} in Fig. {reference} {citation}.',
                     fields=fields)
        request = {'slots': ['s']}
        values = dict(phrase='our model', symbol='x_i', number='1.20', reference='fig:1', citation='a_2,b')
        valid = choose('s', 'v', **values)
        self.assertEqual(render(library, [], request, [valid])['text'],
                         r'We use our model with $x_i$ = 1.20 in Fig. \ref{fig:1} \cite{a_2,b}.')
        bad = [dict(valid, after='New prose'), dict(valid, fills={}), dict(valid, slot='other')]
        for key, value in [('extra', 'text'), ('number', True), ('number', '1%'), ('phrase', 'other'),
                           ('symbol', r'\input{a}'), ('citation', 'a}'), ('reference', 'x\nY')]:
            bad.append(choose('s', 'v', **{**values, key: value}))
        for item in bad:
            with self.subTest(item=item), self.assertRaises(Conflict):
                render(library, [], request, [item])
        library.leaf('s', 'open', 'We use {phrase}.', fields={'phrase': {'type': 'phrase'}})
        with self.assertRaises(Conflict):
            render(library, [], request, [choose('s', 'open', phrase='an arbitrary sentence goes here')])
        library.leaf('s', 'term', 'We use {term}.', fields={'term': {'type': 'term'}})
        for text in (r'\input{a}', 'foo\nbar', 'a^^ab', '% comment'):
            with self.subTest(text=text), self.assertRaises(Conflict):
                render(library, [{'id': 't', 'preferred': text}], request, [choose('s', 'term', term={'term': 't'})])


if __name__ == '__main__':
    unittest.main()
