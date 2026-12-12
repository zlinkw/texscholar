import unittest

from review_excerpts import protect, references, resolve, safe_source, standalone

ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
REF = r'\TSExcerpt{正文/one.tex}{' + ID + '}'
SOURCE = '% TS-BLOCK-BEGIN id=' + ID + ' kind=paragraph\nSaved text.\n% TS-BLOCK-END id=' + ID + '\n'


class ExcerptTests(unittest.TestCase):
    def test_plain_edits_still_validate_literal_boundaries_and_new_references(self):
        from unittest.mock import patch
        from review_excerpts import references, protect
        for text in (r'\verb|unfinished', r'\begin{minted}{tex}', r'\begin{verbatim*}'):
            with self.subTest(text=text), self.assertRaises(ValueError):
                references(text)
        with patch('review_excerpts.commands', side_effect=AssertionError('unexpected source scan')):
            protect('One ordinary paragraph.', 4, 12, 'revised')
        with self.assertRaises(ValueError):
            protect('One ordinary paragraph.', 4, 12, r'\TSExcerpt{broken}')

    def test_order_and_current_source(self):
        source = {'正文/one.tex': SOURCE}
        text = REF + ' explanation ' + REF
        self.assertEqual([r['content'] for r in resolve(text, source.__getitem__)], ['Saved text.\n'] * 2)
        source['正文/one.tex'] = SOURCE.replace('Saved text.', 'Author edit.')
        self.assertEqual([r['content'] for r in resolve(text, source.__getitem__)], ['Author edit.\n'] * 2)

    def test_external_locator_resolves_without_marker_in_source(self):
        source = {'正文/one.tex': 'Template title.\nAI addition.\n'}
        resolved = resolve(REF, source.__getitem__, lambda file, text, block_id: {
            'kind': 'slot', 'start': len('Template title.\n'), 'end': len(text),
            'content': text[len('Template title.\n'):]
        })
        self.assertEqual(resolved[0]['content'], 'AI addition.\n')
        self.assertEqual(resolved[0]['kind'], 'slot')
        self.assertEqual(source['正文/one.tex'], 'Template title.\nAI addition.\n')

    def test_comments_and_verbatim_are_not_references(self):
        text = '% ' + REF + '\n' + r'\verb|' + REF + '|\n' + r'\begin{verbatim}' + REF + r'\end{verbatim}' + '\n' + REF
        self.assertEqual(len(references(text)), 1)

    def test_standalone_keeps_other_packages_and_inactive_commands(self):
        inactive = '% \\usepackage{texscholar-excerpt}\n' + r'\verb|\TSExcerptRoot{../}|'
        text = r'\usepackage[option]{alpha,texscholar-excerpt,beta}' + '\n' + inactive + '\n' + r'\TSExcerptRoot{../}' + REF
        exported = standalone(text, lambda _: SOURCE)
        self.assertIn(r'\usepackage[option]{alpha,beta}', exported)
        self.assertIn(inactive, exported)
        self.assertIn('Saved text.', exported)
        self.assertEqual(references(exported), [])
        self.assertNotIn(ID, exported)

    def test_missing_duplicate_and_malformed_sources_fail(self):
        for content in ('', SOURCE + SOURCE, SOURCE.replace('TS-BLOCK-END', 'TS-BLOCK-BROKEN')):
            with self.subTest(content=content), self.assertRaisesRegex(ValueError, ID):
                resolve(REF, lambda _: content)
        with self.assertRaisesRegex(ValueError, ID):
            resolve(REF, lambda _: (_ for _ in ()).throw(FileNotFoundError()))
        with self.assertRaises(ValueError):
            references(r'\TSExcerpt{one.tex}{broken}')

    def test_unsafe_paths_and_nested_references_fail(self):
        for path in ('../one.tex', '/one.tex', 'C:/one.tex', 'a\\b.tex', 'a/#b.tex', 'a//b.tex'):
            with self.subTest(path=path), self.assertRaises(ValueError):
                safe_source(path)
        self.assertEqual(safe_source('正文/file space.tex'), '正文/file space.tex')
        with self.assertRaisesRegex(ValueError, '嵌套'):
            resolve(REF, lambda _: SOURCE.replace('Saved text.', REF))

    def test_explanation_edits_preserve_reference_slot(self):
        text = 'Before ' + REF + ' after.'
        protect(text, 0, len(text), 'Revised ' + REF + ' after.')
        for replacement in ('Before deleted after.', 'Before ' + REF.replace(ID, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') + ' after.'):
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                protect(text, 0, len(text), replacement)
        with self.assertRaises(ValueError):
            protect(text, text.index(REF) + 1, text.index(REF) + 4, 'changed')


if __name__ == '__main__':
    unittest.main()
