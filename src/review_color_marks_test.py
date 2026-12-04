import unittest

from review_color_marks import confirmed_source, merge, supported_marks
from source_review import Review


class ColorMarks(unittest.TestCase):
    def test_windows_blank_lines_and_single_newline_preserve_exact_bytes(self):
        marks={'\\revadd'}
        for separator in ('\r\n\r\n','\r\n \t\r\n','\n\n','\n \t\n'):
            text='\\revadd{First.}'+separator+'\\revadd{Second.}'
            with self.subTest(separator=repr(separator)):
                self.assertEqual(merge(text,marks),text)
        text='\\revadd{First.}\r\n\\revadd{Second.}'
        self.assertEqual(merge(text,marks),'\\revadd{First.\r\nSecond.}')

    def test_confirmed_unary_color_and_nested_arguments(self):
        source = '\\documentclass{article}\n\\usepackage{xcolor}\n\\newcommand{\\revadd}[1]{\\textcolor{red}{#1}}\n\\begin{document}\n\n\n\\end{document}\n'
        marks = supported_marks(source, source.index('\\end{document}'))
        old = '\\revadd{\\textbf{Heading.}}\n\\revadd{First \\ref{fig:a}.}\n\\revadd{Second.}'
        self.assertEqual(merge(old, marks), '\\revadd{\\textbf{Heading.}\nFirst \\ref{fig:a}.\nSecond.}')
        escaped = '\\revadd{First \\{literal\\}.}\n\\revadd{Second.}'
        self.assertEqual(merge(escaped, marks), '\\revadd{First \\{literal\\}.\nSecond.}')

    def test_unknown_definitions_and_nonparagraphs_remain_unchanged(self):
        definition = '\\documentclass{article}\n\\usepackage{xcolor}\n\\newcommand{\\revadd}[1]{\\textcolor{red}{#1}}\n'
        self.assertEqual(supported_marks(definition + '\\renewcommand\\revadd[1]{#1}', len(definition)), set())
        self.assertEqual(supported_marks('\\input{other}\n' + definition, len(definition) + 20), set())
        self.assertEqual(supported_marks('\\usepackage{custom}\n' + definition, len(definition) + 20), set())
        for text in ('\\revadd{One.}\n\n\\revadd{Two.}', '\\revadd{One.} unchanged \\revadd{Two.}',
                     '\\revadd{One $x$.}\n\\revadd{Two.}', '\\revadd{One.}% note\n\\revadd{Two.}',
                     '\\revadd{One.}\n\\other{Two.}', '\\revadd{\\begin{itemize}}\n\\revadd{Two.}'):
            with self.subTest(text=text):
                self.assertEqual(merge(text, {'\\revadd'}), text)

    def test_complete_block_and_existing_content_guard(self):
        prefix = '\\documentclass{article}\n\\usepackage{xcolor}\n\\newcommand{\\revadd}[1]{\\textcolor{red}{#1}}\n\\begin{document}\n% TS-BLOCK-BEGIN id=1234 kind=paragraph\n'
        suffix = '\n% TS-BLOCK-END id=1234\n\\end{document}\n'
        original = 'Legacy premise.'
        options = [{'label':'A', 'after':'\\revadd{\\textbf{Heading.}}\n\\revadd{New result.}'}]
        roles = {'status':'confirmed','files':[{'file':'main.tex','root':'main.tex'}],
                 'structure':[{'file':'main.tex','includes':[],'unresolved':[]}]}
        review = Review.__new__(Review)
        multiple='Legacy first.\r\n \t\r\nLegacy second.'
        result, _, _ = review.merge_color_options('main.tex', multiple, options, roles, source=prefix + multiple + suffix, offset=len(prefix))
        self.assertEqual(result, options)
        result, _, _ = review.merge_color_options('main.tex', original, options, roles, source=prefix + original + suffix, offset=len(prefix))
        self.assertEqual(result[0]['after'], '\\revadd{\\textbf{Heading.}\nNew result.}')
        adjacent = prefix.replace('\\begin{document}\n', '\\begin{document}\nEarlier sentence.\n')
        result, _, _ = review.merge_color_options('main.tex', original, options, roles, source=adjacent + original + suffix, offset=len(adjacent))
        self.assertEqual(result, options)
        options[0]['after'] = '\\revadd{Legacy premise.}\n\\revadd{New result.}'
        result, _, _ = review.merge_color_options('main.tex', original, options, roles, source=prefix + original + suffix, offset=len(prefix))
        self.assertEqual(result, options)
        options[0]['after'] = '\\revadd{Different.}\n\\revadd{New result.}'
        result, reason, _ = review.merge_color_options('main.tex', original, options, roles, {'fulfillment':[{'start':1}]}, source=prefix + original + suffix, offset=len(prefix))
        self.assertEqual(result, options)
        self.assertIn('定位', reason)
        original = '旧实验结果。'
        options[0]['after'] = '\\revadd{新实验结果。}\n\\revadd{补充内容。}'
        result, _, _ = review.merge_color_options('main.tex', original, options, roles, source=prefix + original + suffix, offset=len(prefix))
        self.assertEqual(result, options)

    def test_unknown_template_requires_explicit_preview_and_rejects_unsafe_structure(self):
        prefix = '\\documentclass{report}\n\\usepackage{amsmath}\n\\begin{document}\n% TS-BLOCK-BEGIN id=1234 kind=paragraph\n'
        original = 'Legacy premise.'
        suffix = '\n% TS-BLOCK-END id=1234\n\\end{document}\n'
        options = [{'label':'A','after':'\\revadd{New heading.}\n\\revadd{Another result.}'}]
        roles = {'status':'confirmed','files':[{'file':'main.tex','root':'main.tex'}],
                 'structure':[{'file':'main.tex','includes':[],'unresolved':[]}]}
        review = Review.__new__(Review)
        source=prefix+original+suffix
        auto, _, _ = review.merge_color_options('main.tex',original,options,roles,source=source,offset=len(prefix))
        self.assertEqual(auto, options)
        preview, reason, warning = review.merge_color_options('main.tex',original,options,roles,source=source,offset=len(prefix),manual=True)
        self.assertEqual(preview[0]['after'],'\\revadd{New heading.\nAnother result.}')
        self.assertTrue(warning)
        self.assertIn('单参数纯颜色', reason)
        options[0]['after']='\\revadd{New heading.}\nUnchanged text.\n\\revadd{Another result.}'
        preview, _, warning = review.merge_color_options('main.tex',original,options,roles,source=source,offset=len(prefix),manual=True)
        self.assertEqual(preview,options)
        self.assertFalse(warning)

    def test_confirmed_literal_child_graph_and_ambiguous_graph(self):
        root = '\\documentclass{article}\n\\usepackage{xcolor}\n\\newcommand{\\revadd}[1]{\\textcolor{red}{#1}}\n\\begin{document}\n\\input{chapter}\n\\end{document}'
        chapter = 'Old paragraph.\n'
        roles = {'status':'confirmed','files':[{'file':'chapter.tex','root':'main.tex'}],
                 'structure':[{'file':'main.tex','includes':['chapter.tex'],'unresolved':[]}, {'file':'chapter.tex','includes':[],'unresolved':[]}]}
        graph = confirmed_source(roles, 'chapter.tex', chapter, 0, {'main.tex':root}.__getitem__)
        self.assertIn('\\revadd', supported_marks(*graph))
        roles['structure'][0]['unresolved']=['dynamic']
        self.assertIsNone(confirmed_source(roles, 'chapter.tex', chapter, 0, {'main.tex':root}.__getitem__))


if __name__ == '__main__':
    unittest.main()
