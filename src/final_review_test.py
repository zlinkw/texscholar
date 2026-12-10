"""Focused checks for saved-source final-review clues."""
import unittest
from unittest.mock import Mock, patch

from final_review import inspect


class FinalReview(unittest.TestCase):
    def test_terminology_rule_obeys_roles_and_exact_exceptions_but_variants_remain_hints(self):
        roles={'status':'confirmed','files':[{'file':'paper.tex','roles':['manuscript']},{'file':'reply.tex','roles':['response']}],
               'structure':[{'file':'paper.tex','includes':[],'unresolved':[]},{'file':'reply.tex','includes':[],'unresolved':[]}]}
        texts={'paper.tex':'Official\nold name and old name.\n','reply.tex':'The old name.\n'}
        term={'preferred':'network','variants':['old name'],
              'author_rule':{'enforced':True,'roles':['manuscript'],'forbidden':['old name'],'exceptions':['Official\nold name']}}
        def file(_root,name): return Mock(read_bytes=Mock(return_value=texts[name].encode('utf-8')))
        with patch('final_review.scan',return_value=roles),patch('final_review.relative_file',side_effect=file),\
             patch('final_review.read_terminology',return_value={'terms':[term]}):
            rows=inspect('.','.',False,False)['terminology_candidates']
        self.assertEqual([(x['file'],x['line'],x['expression'],x['source']) for x in rows],
                         [('paper.tex',2,'old name','variant'),('paper.tex',2,'old name','variant'),
                          ('paper.tex',2,'old name','author_rule'),('reply.tex',1,'old name','variant')])

    def test_integrity_clues_keep_lines_and_ignore_embedded_review_state(self):
        roles = {'status':'confirmed', 'files':[{'file':'paper.tex','roles':['manuscript']}],
                 'structure':[{'file':'paper.tex','includes':[],'unresolved':[]}]}
        text = ('% CODEX-REVIEW-STATE-BEGIN\n% TODO candidate only\n% CODEX-REVIEW-STATE-END\n'
                '\\section{Method}\nTODO clarify.\n\\includegraphics{}\n'
                '\\ref{missing-label}\n\\includegraphics{missing-figure.pdf}\n'
                '\\bibliography{missing-references}\nN/A is applicable here.\n')
        with patch('final_review.scan', return_value=roles), patch('final_review.relative_file', return_value=Mock(read_bytes=Mock(return_value=text.encode('utf-8')))):
            result = inspect('.', '.', check_duplicates=False)
            self.assertEqual([(x['line'], x['status']) for x in result['integrity_candidates']],
                             [(5, '证据不足'), (6, '证据不足'), (7, '证据不足'), (8, '证据不足'), (9, '证据不足')])
            self.assertEqual(inspect('.', '.', False, False)['integrity_candidates'], [])


if __name__ == '__main__':
    unittest.main()
