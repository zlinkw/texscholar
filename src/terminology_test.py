"""Author-approved terminology rules and conservative candidate boundaries."""
import unittest
import json
import os
import tempfile
from pathlib import Path
from terminology import candidate_matches, check_author_rules_unchanged, read, validate
from source_review import Conflict


class Terminology(unittest.TestCase):
    def setUp(self):
        self.term = {'preferred':'network', 'variants':['old name'], 'scope':'free text',
                     'author_rule':{'enforced':True, 'roles':['manuscript'],
                                    'forbidden':['old name'], 'exceptions':['Official old name']}}
        validate({'terms':[self.term]})

    def check(self, before, after, source=None, role='manuscript'):
        return candidate_matches([self.term], before, after, role, source or '\\begin{document}\n'+before+'\n\\end{document}\n')

    def test_changed_literal_and_exception_are_independent(self):
        hits=self.check('Original prose.', 'Official old name and old name are compared.')
        self.assertEqual([(x['expression'],x['candidate_column'],x['source_line'],x['certain']) for x in hits],[('old name',23,2,True)])
        self.assertEqual(self.check('The old name is stable.', 'The old name is still stable.'), [])
        self.assertEqual(self.check('Original prose.', 'The old name is used.', role='response'), [])
        term={**self.term,'author_rule':{**self.term['author_rule'],'exceptions':['Official\nold name']}}
        hits=candidate_matches([term],'Original prose.','Official\nold name and old name.','manuscript',
                               '\\begin{document}\nOriginal prose.\n\\end{document}\n')
        self.assertEqual([(row['candidate_line'],row['candidate_column']) for row in hits],[(2,14)])

    def test_quoted_and_math_context_are_only_clues(self):
        for source in ('\\begin{document}\n\\begin{quote}\nOriginal prose.\n\\end{quote}\n\\end{document}\n',
                       '\\begin{document}\n\\begin{reviewer}\nOriginal prose.\n\\end{reviewer}\n\\end{document}\n',
                       '\\begin{document}\n$$\nOriginal prose.\n$$\n\\end{document}\n',
                       '\\begin{document}\n``Quoted\nOriginal prose.\nquote\'\'\n\\end{document}\n'):
            hits=self.check('Original prose.', 'The old name is used.', source)
            self.assertEqual(len(hits),1)
            self.assertFalse(hits[0]['certain'])
        source='\\begin{document}\nOriginal prose.\n\\end{document}\n'
        hits=candidate_matches([self.term],'Original prose.','The old name is used.','manuscript',source,['Original prose.'])
        self.assertFalse(hits[0]['certain'])
        hits=candidate_matches([self.term],'Original prose.','The old name is used.','manuscript',source,can_confirm=False)
        self.assertFalse(hits[0]['certain'])
        hits=self.check('Original prose.','The old name is used.',
                        '\\begin{document}\n\\unknownmacro\nOriginal prose.\n\\end{document}\n')
        self.assertFalse(hits[0]['certain'])

    def test_unspaced_cjk_occurrence_is_a_clue_not_a_guessed_word(self):
        term={'preferred':'网络','author_rule':{'enforced':True,'roles':['manuscript'],'forbidden':['模型']}}
        hits=candidate_matches([term],'原文。','该模型有效。','manuscript','\\begin{document}\n原文。\n\\end{document}\n')
        self.assertEqual([(row['expression'],row['certain']) for row in hits],[('模型',False)])

    def test_slot_requires_confirmed_plain_prose_context(self):
        for source,expected in [
            ('\\begin{document}\n\\end{document}\n', True),
            ('\\begin{document}\n\\begin{quote}\n\\end{quote}\n\\end{document}\n', False),
            ('\\begin{document}\n\\unknownmacro\n\\end{document}\n', False)]:
            point=source.index('\\end{quote}') if '\\end{quote}' in source else source.index('\\end{document}')
            hits=candidate_matches([self.term],'','The old name is used.','manuscript',source,location=(point,point),slot=True)
            self.assertEqual([row['certain'] for row in hits],[expected])
        source='\\begin{document}\nSame text.\nSame text.\n\\end{document}\n'
        hits=candidate_matches([self.term],'Same text.','The old name is used.','manuscript',source)
        self.assertFalse(hits[0]['certain'])

    def test_ai_may_change_suggestions_but_not_author_rule_or_preferred(self):
        check_author_rules_unchanged([self.term], [{**self.term, 'variants':['alternative']}])
        for altered in ([], [{**self.term,'preferred':'other'}],
                        [{**self.term,'author_rule':{**self.term['author_rule'],'enforced':False}}],
                        [{**self.term,'author_rule':{**self.term['author_rule'],'roles':['response']}}]):
            with self.assertRaises(Conflict):
                check_author_rules_unchanged([self.term], altered)

    def test_legacy_terms_and_project_isolation(self):
        base=Path(os.environ['SOURCE_REVIEW_FIXTURES'])
        first=Path(tempfile.mkdtemp(dir=base));second=Path(tempfile.mkdtemp(dir=base))
        (first/'.codex-review').mkdir()
        old={'preferred':'model','variants':['network'], 'scope':'free text'}
        (first/'.codex-review'/'terminology.json').write_text(json.dumps({'terms':[old]}),encoding='utf-8')
        self.assertEqual(read(first)['terms'],[old])
        self.assertEqual(read(second)['terms'],[])
        self.assertIsNone(read(second)['sha256'])


if __name__ == '__main__':
    unittest.main()
