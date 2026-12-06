"""Focused checks for saved-source final-review clues."""
import unittest
from unittest.mock import Mock, patch

from final_review import inspect


class FinalReview(unittest.TestCase):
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
