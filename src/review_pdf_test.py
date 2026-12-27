"""Full-paper, stacked original/proposal PDF without Git."""
from pathlib import Path
import io
import json
import os
import re
import unittest
from pypdf import PdfReader, PdfWriter
from native_review_test import NativeReview
from review_pdf import preview, sentences, sentence_changes, review_units, with_legend, reverse_source_map

BIN = Path(os.environ['LOCAL_LATEX_TEXBIN'])
EXE = '.exe' if os.name == 'nt' else ''


class ReviewUnits(unittest.TestCase):
    def test_chapter_reuse_rebases_lines_and_preserves_slots_and_spanning_edits(self):
        from review_pdf import chapter_projection, project_candidates
        text = 'Intro\r\n\\section{One}\r\nBody\r\n\\section{Two}\r\nTail'
        headings = [{'start': text.index(r'\section')}, {'start': text.rindex(r'\section')}]
        edits = [{'id':'1', 'start':text.index('Body'), 'end':text.index('Body')+4, 'item':{'after':'New'}},
                 {'id':'2', 'start':len(text), 'end':len(text), 'item':{'after':'\nExtra'}}]
        _, _, chunks, _ = chapter_projection(text, edits, 'after', headings, {})
        edits[0]['item']['after'] = 'New\nline'
        for spanning in [False, True]:
            if spanning:
                edits[0]['end'] = text.index('Tail')
            layout, lines, _, hits = chapter_projection(text, edits, 'after', headings, chunks)
            expected, mapping = project_candidates(text, edits)
            self.assertEqual((''.join(layout.parts), layout.ranges, lines),
                             (''.join(expected.parts), expected.ranges, mapping))
            self.assertEqual(hits, 1 if spanning else 2)

    def test_clean_projection_keeps_only_candidate_bytes_and_line_anchors(self):
        from review_pdf import project_candidates
        layout, lines = project_candidates('one\ntwo\nthree\nend', [
            {'id': '2', 'start': 8, 'end': 14, 'item': {'after': ''}},
            {'id': '1', 'start': 4, 'end': 8, 'item': {'after': 'new\nline\n'}}])
        self.assertEqual(''.join(layout.parts), 'one\nnew\nline\nend')
        self.assertEqual(lines, [1, 2, 2, 4])
        self.assertEqual(layout.ranges, [(2, 4, ['1'], {}), (4, 5, ['2'], {})])
        original, mapping = project_candidates('one\ntwo\n', [
            {'id': '1', 'start': 0, 'end': 4, 'item': {'before': 'one\n', 'after': ''}},
            {'id': '2', 'start': 4, 'end': 4, 'item': {'before': '', 'after': 'new\n'}}], 'before')
        self.assertEqual(''.join(original.parts), 'one\ntwo\n')
        self.assertEqual(mapping, [1, 2, 3])
        self.assertEqual(original.ranges, [(1, 2, ['1'], {}), (2, 3, ['2'], {})])
        _, mapping = project_candidates('one\ntwo\nthree', [
            {'id': '1', 'start': 0, 'end': 8, 'item': {'before': 'one\ntwo\n'}}], 'before')
        self.assertEqual(mapping, [1, 2, 3])

    def test_unrelated_preamble_environment_macros_do_not_block_context(self):
        from review_pdf import paragraph_span
        text=('\\documentclass{article}\n'
              '\\newcommand{\\demofinish}{\\end{itemize}}\n'
              '\\newcommand{\\demobegin}{\\begin{itemize}}\n'
              '\\begin{document}\n{An unrelated complete group.}\n\nHere is old text.\n\\end{document}\n')
        start=text.index('old text');a,b=paragraph_span(text,start,start+len('old text'))
        self.assertIn('Here is old text.',text[a:b])

    def test_unedited_group_context_is_trimmed_without_crossing_edits(self):
        from review_pdf import paragraph_span
        group='{\\FictionQuestion\nEarlier.\n\nLater.\n}\n'
        text='\\begin{document}\n'+group+'\\FictionAnswer\n\nResponse.\n\\end{document}'
        start=text.index('Response.');end=start+len('Response.')
        a,b=paragraph_span(text,start,end)
        self.assertGreaterEqual(a,text.index('}')+1);self.assertTrue(a<=start<=end<=b)
        inner=text.index('Later.');a,b=paragraph_span(text,inner,inner+len('Later.'))
        self.assertLessEqual(a,inner);self.assertGreaterEqual(b,inner+len('Later.'))

    def test_color_group_clipping_requires_standalone_safe_text(self):
        from review_pdf import paragraph_span
        head='\\begin{document}\n'
        tail='\n\\end{document}'
        body='{\\color{black}\nFirst.\n\nSecond.\n}\n'
        text=head+body+tail
        start=text.index('Second.');end=start+len('Second.')
        a,b=paragraph_span(text,start,end)
        self.assertEqual(text[a:b].strip(),'Second.')
        for prefix, group in [(r'\longargument'+'\n',body), (r'\longargument'+'\n% A comment.\n',body), ('',body.replace('Second.','Second $x$.'))]:
            text=head+prefix+group+tail;start=text.index('Second');end=text.index('.',start)+1
            a,b=paragraph_span(text,start,end)
            self.assertNotEqual(text[a:b].strip(),text[start:end])
            with self.assertRaises(ValueError): sentences(text[a:b])

    def test_source_graph_uses_literal_role_includes_and_ignores_verbatim(self):
        from review_pdf import source_graph
        files={Path('main.tex'):b'\\input sections/plain\n\\import{sections/}{first}\n\\include{ordinary}\n\\subfile{other}\n% \\input{ignored}\n\\begin{verbatim}\n\\input{ignored}\n\\end{verbatim}\n',
               Path('sections/plain.tex'):b'Plain.',Path('sections/first.tex'):b'\\subimport{sub/}{second}\n',
               Path('sections/sub/second.tex'):b'Second.',Path('ordinary.tex'):b'Ordinary.',Path('other.tex'):b'Other.',Path('ignored.tex'):b'Ignored.'}
        self.assertEqual(source_graph(Path('main.tex'),files),set(files)-{Path('ignored.tex')})

    def test_insertions_keep_sentence_context_and_reject_partial_groups(self):
        text = 'The model is reliable. The result stays.'
        point = text.index('reliable')
        units = list(review_units(text, [{'id':'1', 'start':point, 'end':point, 'item':{'after':'very '}}]))
        change = next(unit for unit in units if unit['kind'] != 'equal')
        self.assertEqual(change['before'].strip(), 'The model is reliable.')
        self.assertIn('very reliable', change['after'])
        self.assertFalse(change['addition_only'])
        for partial in ('}\\A\n', r'\textbf{unclosed'):
            with self.assertRaisesRegex(ValueError, '比较范围'):
                sentences(partial)

    def test_insertion_environment_respects_prose_and_opaque_wrappers(self):
        from review_pdf import validate_insertion_environment, PROSE_CONTAINERS
        prefix = '\\begin{document}\n% \\begin{tabular}\n\\begin{verbatim}\n\\begin{fake}\n\\end{verbatim}\n'
        text = prefix + '\\begin{quote}\nHere.\n\\end{quote}\n\\begin{tabular}{c}\nA\\\\\n\\end{tabular}\n\\end{document}'
        validate_insertion_environment(text, text.index('Here.'), PROSE_CONTAINERS)
        with self.assertRaisesRegex(ValueError, '无法安全放置'):
            validate_insertion_environment(text, text.index('A\\\\'), PROSE_CONTAINERS)

    def test_review_boundaries_ignore_inactive_environments_and_keep_optional_titles(self):
        from review_pdf import environment_ranges, validate_insertion_environment, PROSE_CONTAINERS
        text = r"""% \begin{quote}
\verb|\begin{abstract}|
\begin{verbatim}
\end{quote}
\begin{tabular}
\end{verbatim}
\begin{quote}% heading follows
[Title {with ] inside}]
First sentence.
\end{quote}"""
        ranges = environment_ranges(text, PROSE_CONTAINERS)
        self.assertEqual([row[0] for row in ranges], ['verbatim', 'quote'])
        _, opening, inside, closing, end = ranges[1]
        self.assertEqual(text[inside:closing].strip(), 'First sentence.')
        self.assertEqual(sentences(text[opening:end])[0], text[opening:inside])
        with self.assertRaisesRegex(ValueError, '拆开环境标题'):
            validate_insertion_environment(text, text.index('[Title'), PROSE_CONTAINERS)

    def test_only_convert_outer_list_for_all_options(self):
        from review_pdf import comparison_lists
        wrapper = r'\begin{keypoints}[Scope {A]}]'
        inner = '\n% literal ' + r'\begin{keypoints}' + '\n' + r'\item Text.'
        fragment = wrapper + inner + '\n' + r'\end{keypoints}'
        title, bodies = comparison_lists([fragment, fragment, '', fragment])
        self.assertEqual(title, (wrapper, r'\end{keypoints}'))
        self.assertEqual(bodies[2], '')
        for index in (0, 1, 3):
            self.assertEqual(bodies[index], r'\begin{itemize}' + inner + '\n' + r'\end{itemize}')
        for env in ('enumerate', 'description', 'itemize'):
            regular = fragment.replace('keypoints', env)
            self.assertEqual(comparison_lists([regular]), (None, [regular]))

    def test_replayed_blocks_need_exact_content_and_actual_synctex_positions(self):
        from review_pdf import replayed_comparison
        block = ['Heading', 'before', 'after']
        inputs = {'custom.ext': (['Title', *block], {1}), 'other.data': (['Heading', 'different', 'after'], {2})}
        self.assertIsNone(replayed_comparison(block, inputs))
        inputs['custom.ext'][1].add(3)
        self.assertEqual(replayed_comparison(block, inputs), ('custom.ext', 2))
        inputs['copy.tmp'] = (block, {1})
        with self.assertRaisesRegex(ValueError, '重复排版'):
            replayed_comparison(block, inputs)

    def test_explicit_groups_stay_outside_a_neighboring_sentence_comparison(self):
        text = 'The response is short.\nThe revised content is as follows:\n' + r'\begingroup\color{black}' + '\nExcerpt stays.\\par\\endgroup\n'
        units = list(review_units(text, [{'id': 'a', 'start': 0, 'end': len('The response is short.'),
                                         'item': {'after': 'The response is complete.'}}]))
        changes = [u for u in units if u['kind'] != 'equal']
        self.assertEqual([u['before'].strip() for u in changes], ['The response is short.'])
        self.assertEqual(''.join(u['before'] for u in units), text)
        self.assertEqual(''.join(u['after'] for u in units).count(r'\begingroup'), 1)
        self.assertEqual(''.join(u['after'] for u in units).count(r'\endgroup'), 1)

    def test_custom_formatting_containers_keep_prose_and_equations_separate(self):
        from copy import deepcopy
        from review_pdf import text_containers
        preamble = (r'\newenvironment*{answerbox}{\begingroup\color{black}}{\par\endgroup}'
                    '\n' + r'\newenvironment{answerinner}[0]{\small\itshape}{}')
        containers = text_containers(preamble)
        for newline in ['\n', '\r\n']:
            text = newline.join([r'\begin{answerbox}', 'First answer stays.', '',
                r'\begin{answerinner}', 'The prediction is weak.', r'\end{answerinner}',
                r'\begin{equation}x=1.\end{equation}', 'Last answer stays.', r'\end{answerbox}'])
            edits = []
            for id_, old, new in [('a', 'First answer stays.', 'The first answer changes.'),
                                  ('b', 'The prediction is weak.', 'The prediction is robust.'),
                                  ('c', r'\begin{equation}x=1.\end{equation}', r'\begin{equation}x=2.\end{equation}')]:
                start = text.index(old)
                edits.append({'id': id_, 'start': start, 'end': start + len(old),
                    'item': {'after': new}, 'questions': [id_], 'requests': [{'text': id_}]})
            original = deepcopy(edits)
            units = list(review_units(text, edits, containers=containers))
            changes = [u for u in units if u['kind'] != 'equal']
            self.assertEqual([u['ids'] for u in changes], [['a'], ['b'], ['c']])
            self.assertEqual(''.join(u['before'] for u in units), text)
            self.assertEqual(''.join(u['after'] for u in units).count('Last answer stays.'), 1)
            self.assertEqual(changes[-1]['change_type'], 'Equation')
            self.assertEqual(edits, original)
            extra = {'id': 'd', 'start': text.index('weak'), 'end': text.index('weak') + 4,
                     'item': {'after': 'uncertain'}}
            with self.assertRaisesRegex(ValueError, '实际修改范围重叠.*b.*d'):
                list(review_units(text, edits + [extra], containers=containers))

    def test_only_literal_argument_free_formatting_wrappers_are_text_containers(self):
        from review_pdf import text_containers
        preamble = '\n'.join([
            r'% \newenvironment{commented}{\small}{}',
            r'\newcommand{\example}{\newenvironment{nested}{\small}{}}',
            r'\newenvironment{argument}[1]{\color{#1}}{}',
            r'\newenvironment{tablebox}{\begin{tabular}{c}}{\end{tabular}}',
            r'\newenvironment{contentbox}{Literal text.}{}',
            r'\renewenvironment{abstract}{\par\textbf{Abstract}}{\par}',
            '\\newenvironment% definition comment\n{valid}[0]{\\begingroup\\color{red}\\bfseries}{\\par\\endgroup}',
            r'\newenvironment{redefined}{\small}{}',
            r'\renewenvironment{redefined}{\begin{equation}}{\end{equation}}'])
        self.assertEqual(text_containers(preamble), {'abstract', 'quote', 'quotation', 'valid'})

    def test_heading_commands_and_first_sentence_are_separate_review_units(self):
        from review_pdf import _unit_spans, visible_tex
        headings = [r'\section{Original title}', r'\subsection*{Original title}',
            r'\subsection[Short {nested [text]}]{Original \textbf{title}}',
            '\\subsection*% ignored } and ]\r\n{Original {nested} title}',
            '\\subsection% ignored fake \\section{not active}\n[Short {]} title]% ignored }\n{Original \\textbf{title} with \\{literal\\} and \\%}',
            r'\part{Original title}', r'\chapter{Original title}', r'\paragraph{Original title}', r'\subparagraph{Original title}']
        for heading in headings:
            for gap in ['\n', '\n\n', '% trailing comment\n']:
                with self.subTest(heading=heading, gap=gap):
                    text = heading + gap + 'First sentence. Tail stays.'
                    self.assertEqual(''.join(sentences(text)), text)
                    self.assertEqual(_unit_spans(text)[0]['kind'], 'heading')
                    self.assertEqual(visible_tex(_unit_spans(text)[0]['text']).strip(), visible_tex(heading).strip())
                    revised = heading.replace('Original', 'Revised')
                    for replacements, ids in [
                        ([('1', heading, revised), ('2', 'First sentence.', 'Revised first sentence.')], [['1'], ['2']]),
                        ([('1', 'Original', 'Revised'), ('2', 'First', 'Revised first')], [['1'], ['2']]),
                        ([('1', heading, revised)], [['1']]),
                        ([('2', 'First sentence.', 'Revised first sentence.')], [['2']]),
                    ]:
                        changes = self.changes(text, replacements)
                        self.assertEqual([u['ids'] for u in changes], ids)
                        for unit in changes:
                            if unit['ids'] == ['1']:
                                self.assertNotIn('First sentence.', unit['before'])
                            else:
                                self.assertNotIn('\\subsection', unit['before'])
                                self.assertEqual(visible_tex(unit['before']).strip(), 'First sentence.')

    def test_heading_scanner_ignores_inactive_commands_and_rejects_incomplete_arguments(self):
        from review_pdf import _unit_spans, heading_end
        text = ('% \\section{Comment only}\n'
                r'Text \verb|\section{Literal}| and \textbf{\section{Grouped}} '
                r'with $\text{\section{Math}}$ stays.' + '\n'
                r'\subsection*[Short \] {nested [text]}]{Real \{title\}}' + '\nFirst sentence.')
        parts = _unit_spans(text)
        self.assertEqual(''.join(p['text'] for p in parts), text)
        headings = [p['text'].strip() for p in parts if p['kind'] == 'heading']
        self.assertEqual(headings, [r'\subsection*[Short \] {nested [text]}]{Real \{title\}}'])
        for text in [r'\section[Short {nested}]', r'\section{Unclosed', '\\section% {ignored}\n',
                     r'\section[Unclosed{Title}', r'\section{Title \}']:
            with self.subTest(text=text), self.assertRaisesRegex(ValueError, 'complete heading'):
                heading_end(text, 0)

    def test_heading_body_equation_options_and_review_metadata_stay_independent(self):
        import copy
        from review_pdf import _unit_spans
        heading = r'\subsection[Short]{Original \textbf{title}}'
        equation = r'\begin{equation}\begin{aligned}x&=1\\y&=2\end{aligned}\end{equation}'
        text = heading + '\nFirst sentence.' + equation + 'Tail stays.'
        edits = []
        for id_, old, new in [('7', heading, heading.replace('Original', 'Revised')),
                             ('8', 'First sentence.', 'New sentence.'), ('9', 'x&=1', 'x&=3')]:
            start = text.index(old)
            edits.append({'id': id_, 'start': start, 'end': start + len(old), 'deps': ['prior'],
                'questions': [{'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Exact question.'}],
                'requests': [{'text': 'Keep this note.'}], 'status': 'pending', 'item': {'after': new}})
        edits[0]['item']['comparison_options'] = [{'label': label, 'after': heading.replace('Original', word), 'reason': label}
            for label, word in zip('ABC', ['Revised', 'New', 'Better'])]
        original = copy.deepcopy(edits)
        units = list(review_units(text, edits))
        changes = [u for u in units if u['kind'] != 'equal']
        self.assertEqual([u['ids'] for u in changes], [['7'], ['8'], ['9']])
        self.assertEqual([o['label'] for o in changes[0]['variants']], list('ABC'))
        self.assertEqual([u['kind'] for u in _unit_spans(text)], ['heading', 'prose', 'environment', 'prose'])
        self.assertEqual(edits, original)
        self.assertEqual(''.join(u['before'] for u in units), text)
        with self.assertRaisesRegex(ValueError, '实际修改范围重叠.*8.*10'):
            extra = {'id': '10', 'start': text.index('sentence'), 'end': text.index('sentence') + len('sentence'), 'item': {'after': 'clause'}}
            list(review_units(text, [edits[1], extra]))

    def test_independent_items_share_a_sentence_and_compare_the_selected_item(self):
        text = 'The model is strong and fast. Tail stays.'
        edits = [{'id': str(i+1), 'start': text.index(old), 'end': text.index(old)+len(old), 'item': {'after': new}}
                 for i,(old,new) in enumerate([('strong','reliable'),('fast','efficient')])]
        edits[1]['item']['comparison_options'] = [{'label': label, 'after': word}
                                                 for label,word in zip('ABC',['efficient','quick','compact'])]
        units = list(review_units(text, edits))
        changed = [unit for unit in units if unit['kind'] != 'equal']
        self.assertEqual(len(changed), 1)
        self.assertEqual(changed[0]['ids'], ['1','2'])
        self.assertEqual(changed[0]['variant_id'], '2')
        self.assertEqual(''.join(unit['before'] for unit in units), text)
        self.assertEqual([option['after'].strip() for option in changed[0]['variants']],
                         ['The model is reliable and efficient.', 'The model is reliable and quick.', 'The model is reliable and compact.'])

    def test_parallel_options_keep_equal_sentences_and_math_once(self):
        from review_pdf import parallel_changes
        before = 'Context stays. The model is strong. End stays.'
        variants = [{'label': label, 'after': before.replace('strong', word), 'reason': label}
                    for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        units = list(parallel_changes(before, variants))
        changed = [u for u in units if u['kind'] != 'equal']
        self.assertEqual(len(changed), 1)
        self.assertEqual(changed[0]['before'].strip(), 'The model is strong.')
        self.assertEqual([o['after'].strip() for o in changed[0]['variants']], ['The model is reliable.', 'The model is compact.', 'The model is efficient.'])
        self.assertEqual(''.join(u['before'] for u in units), before)
        eq = r'\begin{equation}x=0.05\end{equation}'
        before += eq
        variants = [{**o, 'after': o['after'] + eq} for o in variants]
        self.assertEqual(sum(eq in u['before'] for u in parallel_changes(before, variants)), 1)
    def test_reverse_source_map_preserves_real_source_lines_and_anchors(self):
        original = 'Opening stays.\nOriginal sentence.\nTail stays.\n'
        rendered = '% generated preamble\nOpening stays.\nOriginal marked.\nCandidate marked.\nTail stays.\n'
        mapping = reverse_source_map(original, rendered)
        self.assertEqual(mapping['lines'][1], 1)
        self.assertEqual(mapping['lines'][2:4], [2, 2])
        self.assertEqual(mapping['lines'][4], 3)
        paired = 'Opening stays.\n% TEXSCHOLAR-SYNC-BEGIN 1\nOriginal sentence.\nCandidate marked.\n% TEXSCHOLAR-SYNC-END 1\nTail stays.\n'
        mapping = reverse_source_map(original, paired, [(3, 5, 2)])
        self.assertEqual(mapping['lines'][2:4], [2, 2], 'both original and candidate point to the same real review location')
        annotated = '% CODEX-RULES-BEGIN\n% Author note\n% CODEX-RULES-END\n' + original
        retained = reverse_source_map(annotated, annotated)
        self.assertEqual(retained['lines'], [1, 2, 3, 4, 5, 6])
    def test_prose_environments_do_not_expand_a_sentence_to_the_complete_abstract(self):
        for environment in ['abstract', 'quote', 'quotation']:
            opening, closing = '\\begin{' + environment + '}\n', '\\end{' + environment + '}'
            content = 'The clinical background stays. The model is weak. The method overview stays. The results stay.'
            before = opening + content + '\n' + closing
            after = before.replace('The model is weak.', '% 局部计划\nThe model is robust.')
            self.assertEqual(''.join(sentences(before)), before)
            for edits in [
                [('82', 'The model is weak.', '% 局部计划\nThe model is robust.')],
                [('82', before, after)]
            ]:
                changes = self.changes(before, edits)
                self.assertEqual([(u['before'].strip(), u['after'].strip(), u['ids']) for u in changes],
                                 [('The model is weak.', '% 局部计划\nThe model is robust.', ['82'])])
                self.assertEqual(changes[0]['change_type'], 'Within paragraph')
            removed = self.changes(before, [('82', before, '')])
            self.assertEqual(len(removed), 1, 'removing a whole wrapper still needs one balanced comparison')
            self.assertEqual(removed[0]['before'], before)

    def test_paragraph_candidate_displays_only_changed_sentence_runs_with_the_same_id(self):
        before = 'Opening context stays. The model is strong. Middle context stays. The model is fast. Ending context stays.'
        for after, pairs in [
            (before.replace('strong', 'reliable'), [('The model is strong.', 'The model is reliable.')]),
            (before.replace('strong', 'reliable').replace('fast', 'efficient'),
             [('The model is strong.', 'The model is reliable.'), ('The model is fast.', 'The model is efficient.')]),
            ('% 局部写作逻辑\n' + before.replace('strong', 'reliable'), [('The model is strong.', 'The model is reliable.')])
        ]:
            edits = [{'id': '9', 'start': 37, 'end': 37 + len(before), 'item': {'after': after}}]
            units = list(review_units(before, edits, 37))
            changed = [unit for unit in units if unit['kind'] != 'equal']
            self.assertEqual([(u['before'].strip(), u['after'].strip()) for u in changed], pairs)
            self.assertEqual([u['ids'] for u in changed], [['9']] * len(pairs))
            displayed = ''.join(u['after'] if u['kind'] == 'equal' else u['before'] + u['after'] for u in units)
            for context in ['Opening context stays.', 'Middle context stays.', 'Ending context stays.']:
                self.assertEqual(displayed.count(context), 1)
            self.assertTrue(all(u['change_type'] == 'Within paragraph' for u in changed))
        adjacent = 'Opening stays. The model is strong. The model is fast. Ending stays.'
        changed = self.changes(adjacent, [('9', adjacent, adjacent.replace('strong', 'reliable').replace('fast', 'efficient'))])
        self.assertEqual([(u['before'].strip(), u['after'].strip()) for u in changed],
                         [('The model is strong. The model is fast.', 'The model is reliable. The model is efficient.')])
        self.assertEqual(changed[0]['ids'], ['9'])
        full = self.changes('First old sentence. Second old sentence.', [('9', 'First old sentence. Second old sentence.', 'First new sentence. Second new sentence.')])
        self.assertEqual(len(full), 1, 'a genuinely rewritten whole paragraph remains one compact pair')
        self.assertEqual(full[0]['change_type'], 'Paragraph rewrite')

    def test_real_paragraph_types_ignore_soft_lines_and_comment_only_lines(self):
        text = 'Opening sentence.\nOld sentence. Tail stays.\n\nWhole old paragraph.\n\nNext stays.'
        changes = self.changes(text, [('1', 'Old sentence.', 'New sentence.'), ('2', 'Whole old paragraph.', 'Whole new paragraph.')])
        self.assertEqual([(u['change_type'], u['paragraph_start']) for u in changes], [('Within paragraph', False), ('Paragraph rewrite', True)])
        for added, kind in [('\n% plan\nAdded sentence.\n', 'Inline addition'), ('\n\n% plan\nAdded paragraph.\n\n', 'New paragraph')]:
            text = 'First stays. Second stays.'
            edits = [{'id': '3', 'start': 12, 'end': 13, 'item': {'after': added}}]
            changed = [u for u in review_units(text, edits) if u['kind'] != 'equal']
            self.assertEqual(changed[0]['change_type'], kind)
            self.assertEqual(changed[0]['paragraph_start'], kind == 'New paragraph')
        changes = self.changes('First stays.\\par\n% plan\nOld paragraph.', [('4', 'Old paragraph.', 'New paragraph.')])
        self.assertEqual(changes[0]['change_type'], 'Paragraph rewrite')
        self.assertTrue(changes[0]['paragraph_start'])

    def changes(self, text, replacements):
        edits = []
        for id_, old, new in replacements:
            start = text.index(old)
            edits.append({'id': id_, 'start': start + 37, 'end': start + len(old) + 37, 'item': {'after': new}})
        return [unit for unit in review_units(text, edits, 37) if unit['kind'] != 'equal']

    def test_adjacent_equation_does_not_absorb_changed_sentence(self):
        before = 'First sentence stays. The model is strong.\\begin{equation}x=1\\end{equation}Last sentence stays.'
        after = before.replace('strong', 'reliable')
        changes = [(old.strip(), new.strip()) for kind, old, new in sentence_changes(before, after) if kind != 'equal']
        self.assertEqual(changes, [('The model is strong.', 'The model is reliable.')])
        self.assertEqual(len(sentences(before)), 4)

    def test_plain_sentence_and_independent_ids_with_length_changes(self):
        text = 'Context stays. The model is strong. The model is fast. Tail stays.'
        changes = self.changes(text, [('1', 'strong', 'highly reliable'), ('2', 'fast', 'compact')])
        self.assertEqual([unit['ids'] for unit in changes], [['1'], ['2']])
        self.assertEqual([unit['before'].strip() for unit in changes], ['The model is strong.', 'The model is fast.'])

    def test_text_and_equation_remain_independent(self):
        text = r'The model is strong.\begin{equation}\begin{aligned}x&=1\\y&=2\end{aligned}\label{eq:a}\end{equation}Tail stays.'
        changes = self.changes(text, [('1', 'strong', 'reliable'), ('2', 'x&=1', 'x&=3')])
        self.assertEqual([unit['ids'] for unit in changes], [['1'], ['2']])
        self.assertEqual(changes[0]['before'], 'The model is strong.')
        self.assertTrue(changes[1]['before'].startswith(r'\begin{equation}'))
        self.assertNotIn('Tail stays.', changes[1]['after'])

    def test_protected_tex_and_figure_boundaries_are_lossless(self):
        text = (r'At 1.5 mm, e.g. in Fig. 2, \cite{demo} uses $p=0.05$ and \(z=2.3\). '
                r'The \textbf{first clause. Still one macro} and \verb|a. b| stay. '
                r'Changed sentence.\begin{figure}[t]\fbox{Diagram}\caption{A figure.}\end{figure}Tail stays.')
        self.assertEqual(''.join(sentences(text)), text)
        self.assertEqual(len(sentences(text)), 5)
        changes = self.changes(text, [('7', 'Changed sentence.', 'Improved sentence.')])
        self.assertEqual([(unit['before'], unit['after'], unit['ids']) for unit in changes],
                         [('Changed sentence.', 'Improved sentence.', ['7'])])

    def test_display_math_and_insert_delete(self):
        text = r'Old sentence.\[x=1\] Tail stays.'
        changes = self.changes(text, [('1', 'Old sentence.', ''), ('2', 'x=1', 'x=3')])
        self.assertEqual([unit['ids'] for unit in changes], [['1'], ['2']])
        changes = self.changes('Tail stays.', [('3', 'Tail stays.', 'Added sentence. Tail stays.')])
        self.assertEqual(changes[0]['ids'], ['3'])

    def test_comment_prefixed_replacements_and_gap_additions_keep_their_own_original_and_id(self):
        first = 'The teacher uses three views.'
        second = 'Reliability uses mean probabilities.'
        text = first + ' ' + second + ' Tail stays.'
        plan = '% CODEX-PARAGRAPH-PLAN-BEGIN\n% 中文逻辑说明。\n% CODEX-PARAGRAPH-PLAN-END\n'
        edits = [
            {'id': '45', 'start': 0, 'end': len(first), 'item': {'after': plan + 'The teacher predicts three probability maps.'}},
            {'id': '48', 'start': len(first), 'end': len(first) + 1, 'item': {'after': '\n' + plan + 'Before screening, soft targets are used.\n'}},
            {'id': '46', 'start': len(first) + 1, 'end': len(first) + 1 + len(second), 'item': {'after': plan + 'Reliability uses the view mean and entropy.'}},
            {'id': '47', 'start': len(first) + 1 + len(second), 'end': len(first) + 2 + len(second), 'item': {'after': '\n' + plan + 'After screening, hard targets are used.\n'}}
        ]
        units = list(review_units(text, edits))
        changes = [u for u in units if u['kind'] != 'equal']
        self.assertEqual([u['ids'] for u in changes], [['45'], ['48'], ['46'], ['47']])
        self.assertEqual(changes[0]['before'], first)
        self.assertEqual(changes[2]['before'], second)
        self.assertTrue(changes[1]['addition_only'])
        self.assertTrue(changes[3]['addition_only'])
        self.assertEqual(''.join(u['after'] for u in units).count('Tail stays.'), 1)

    def test_two_independent_ids_share_display_without_merging_decisions(self):
        units = self.changes('The model is strong and fast.', [('1', 'strong', 'reliable'), ('2', 'fast', 'compact')])
        self.assertEqual([(u['ids'],u['after']) for u in units], [(['1','2'],'The model is reliable and compact.')])

    def test_legend_follows_title_once_and_ignores_commented_title(self):
        for newline in ['\n', '\r\n']:
            text = newline.join(['% \\maketitle', '\\maketitle', 'Body.'])
            result = with_legend(text)
            self.assertEqual(result.count(r'\textbf{Legend:}'), 1)
            self.assertLess(result.index(newline + '\\maketitle' + newline), result.index(r'\textbf{Legend:}'))
            self.assertLess(result.index(r'\textbf{Legend:}'), result.index('Body.'))
        self.assertTrue(with_legend('Body.').endswith('Body.'))


class ReviewPDF(unittest.TestCase):
    def comparison_segment(self, result, derived, item_id, options=False):
        nav = json.loads(Path(result['navigation']).read_bytes())
        target = nav['targets'][item_id]
        rows = derived.splitlines()
        mapped = nav['reverse'][target['file']]['review_lines']
        lines = [int(n) for n, entry in mapped.items() if entry['id'] == item_id]
        self.assertEqual(lines[0], target['line'])
        self.assertEqual(derived.count(r'\textbf{[' + item_id + ']}'), 1)
        self.assertIn(r'\textbf{[' + item_id + ']}', rows[lines[0]-1])
        self.assertNotIn('% TEXSCHOLAR-SYNC-', derived)
        self.assertNotIn('% TEXSCHOLAR-OPTION ', derived)
        segment = '\n'.join(rows[n-1] for n in lines)
        if options:
            targets = nav['option_targets'][item_id]
            self.assertEqual(set(targets), set('ABC'))
            for label, location in targets.items():
                line = location['line']
                self.assertIn(line, lines)
                self.assertEqual(mapped[str(line)]['option'], label)
                heading = r'\textbf{' + label + (' (recommended)' if label == 'A' else '') + '}'
                self.assertEqual(segment.count(heading), 1)
                self.assertIn(heading, rows[line-1])
        return segment

    def test_result_coordination_reloads_a_live_transaction_before_publication(self):
        from contextlib import contextmanager
        from unittest.mock import patch
        import review_pdf
        from source_review import Review, digest
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)}); r.persist(changed,digest(r.raw))
        r=review(); changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'strong',
            'options':[{'label':label,'after':word,'reason':label} for label,word in zip('ABC',['reliable','robust','compact'])]}); r.persist(changed,digest(r.raw))
        id_=item['id']; version=review().inspect(id_)['version']
        state=self.root/'.codex-review/state.json'; real_command=review_pdf.command; real_lock=Review.writer_lock
        observed=[]
        def command(args,cwd,log,**kwargs):
            result=real_command(args,cwd,log,**kwargs)
            if Path(args[0]).name.lower().startswith('latexmk'):
                raw=state.read_bytes(); pending=json.loads(raw);pending['transaction']={'commit':'fixture','files':[]}
                state.write_text(json.dumps(pending),encoding='utf8'); observed.append(raw)
            return result
        @contextmanager
        def finish_writer(review):
            with real_lock(review):
                if observed and json.loads(state.read_bytes()).get('transaction'):
                    state.write_bytes(observed[-1])
                yield
        with patch.object(review_pdf,'command',command), patch.object(Review,'writer_lock',finish_writer), \
             patch.object(review_pdf,'prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',self.root/'main.tex',id_,version,'missing-git',
                           str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        self.assertTrue(observed)
        self.assertTrue(Path(result['pdf']).is_file())

    def test_pdf_reloads_live_transaction_but_preserves_interrupted_failure(self):
        from contextlib import contextmanager
        from unittest.mock import patch
        import review_pdf
        from source_review import Review, WriterBusy
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        state = self.root / '.codex-review/state.json'
        original = state.read_bytes()
        pending = json.loads(original)
        pending['transaction'] = {'commit': 'fixture', 'files': []}
        state.write_text(json.dumps(pending), encoding='utf8')
        attempts = []
        real_lock = Review.writer_lock
        @contextmanager
        def live_writer(review):
            attempts.append(1)
            if len(attempts) == 1:
                raise WriterBusy('fixture writer active')
            state.write_bytes(original)
            with real_lock(review):
                yield
        def check_snapshot(review, *args):
            review.assert_ready()
            return 'ready'
        args = (self.root, '.codex-review/state.json', self.root / 'main.tex', None, None,
                'missing-git', 'latexdiff', 'latexmk')
        with patch.object(Review, 'writer_lock', live_writer), patch.object(review_pdf.time, 'sleep'), \
             patch.object(review_pdf, '_preview', check_snapshot):
            self.assertEqual(preview(*args), 'ready')
        self.assertEqual(len(attempts), 2)
        state.write_text(json.dumps(pending), encoding='utf8')
        with patch.object(review_pdf, '_preview', check_snapshot):
            with self.assertRaisesRegex(ValueError, 'Interrupted transaction'):
                preview(*args)

    def test_same_slot_insertions_share_a_pdf_in_source_acceptance_order(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review(); text=r.read('main.tex'); point=text.index('Unchanged context after.')
        changed,block=r.prepare_block({'file':'main.tex','kind':'slot','start':point,'end':point,'source_revision':r.source_digest(text)}); r.persist(changed,digest(r.raw))
        ids=[]
        for after in ['First addition.\n','Second addition.\n']:
            r=review(); changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'','after':after}); r.persist(changed,digest(r.raw)); ids.append(item['id'])
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',self.root/'main.tex',ids[0],review().inspect(ids[0])['version'],'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        content=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        self.assertLess(content.index('First addition.'),content.index('Second addition.'))
        self.assertEqual(set(result['shown_ids']),set(ids))

    def test_external_excerpt_compiles_from_maintenance_copy_after_line_join(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        main=self.root/'main.tex'; excerpt=self.root/'excerpt.tex'
        main.write_text('\\documentclass{article}\n\\usepackage{texscholar-excerpt}\n\\begin{document}\n\\TSExcerpt{excerpt.tex}{'+ '11111111-1111-4111-8111-111111111111' +'}\n\\end{document}\n',encoding='utf-8')
        excerpt.write_text('Template sentence.\nAI addition.\n',encoding='utf-8')
        r=review(); changed,_=r.begin('external-excerpt',['main.tex','excerpt.tex']);r.persist(changed,digest(r.raw))
        r=review(); source=r.read('excerpt.tex'); start=source.index('AI addition.'); end=len(source)
        changed,block=r.prepare_block({'file':'excerpt.tex','kind':'group','start':start,'end':end,'source_revision':r.source_digest(source)});r.persist(changed,digest(r.raw))
        block_id=block['block_id']; main.write_text(main.read_text(encoding='utf-8').replace('11111111-1111-4111-8111-111111111111',block_id),encoding='utf-8')
        excerpt.write_text('Template sentence. AI addition.\n',encoding='utf-8')
        r=review(); changed,_=r.sync_saved({'excerpt.tex':r.source_digest(r.read('excerpt.tex'))});r.persist(changed,digest(r.raw))
        before=excerpt.read_bytes()
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',main,None,None,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)),source_only=True)
        temporary=(Path(result['output'])/'source/excerpt.tex').read_text(encoding='utf-8')
        self.assertNotIn('% TS-BLOCK-',temporary)
        maintenance=(Path(result['output'])/'source/.codex-review/excerpts.tex').read_text(encoding='utf-8')
        self.assertIn('% TS-BLOCK-BEGIN id='+block_id+' kind=paragraph',maintenance)
        content=' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('AI addition.',content)
        self.assertNotIn('Template sentence.',content)
        self.assertEqual(excerpt.read_bytes(),before)
        self.assertNotIn('% TS-BLOCK-',excerpt.read_text(encoding='utf-8'))

    def test_same_sentence_candidates_compile_navigate_and_accept_independently(self):
        from unittest.mock import patch
        from source_review import Review, digest
        from review_blocks import without_markers
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review(); text=r.read('main.tex'); start=text.index('The model'); end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)}); r.persist(changed,digest(r.raw))
        ids=[]
        for before,words in [('strong',['reliable','robust','compact']),('fast',['efficient','quick','rapid'])]:
            r=review(); changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':before,
                'options':[{'label':label,'after':word,'reason':label} for label,word in zip('ABC',words)]}); r.persist(changed,digest(r.raw)); ids.append(item['id'])
        main=self.root/'main.tex'; main.write_bytes(without_markers(review().read('main.tex')).encode('utf-8'))
        def build(id_, compare=None, accepted=False):
            with patch('review_pdf.prune_build_cache',return_value=[]):
                return preview(self.root,'.codex-review/state.json',main,id_,review().inspect(id_)['version'],'missing-git',
                    str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)),compare_id=compare,refresh_accepted=accepted)
        result=build(ids[1],ids[1]); nav=json.loads(Path(result['navigation']).read_text(encoding='utf-8'))
        self.assertEqual(set(result['shown_ids']),set(ids))
        self.assertTrue(set(ids)<=set(nav['targets']))
        self.assertEqual(set(nav['option_targets'][ids[1]]),set('ABC'))
        content=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        for word in ['reliable','efficient','quick','rapid']: self.assertIn(word,content)
        for id_ in ids:
            r=review(); changed,_=r.decide([id_],[],{id_:r.inspect(id_)['version']},option='A'); r.persist(changed,digest(r.raw))
            result=build(id_,accepted=True)
        self.assertEqual(result['shown_ids'],[])
        content=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        self.assertIn('The model is reliable and efficient.',content)
        self.assertIn('The model is reliable and efficient.',review().read('main.tex'))

    def test_prior_macro_group_does_not_capture_response_context(self):
        from unittest.mock import patch
        from source_review import Review, digest, Conflict
        initial=dict(self.review().state,schema=3);initial['next']=[1,427]
        NativeReview.install_sidecar(self,initial)
        reply=self.root/'reply.tex'
        first='\nFirst fictional sentence.\nAnother fictional sentence.\n'
        second='\\noindent Second fictional sentence with $x\\rightarrow y$.\nAnother sentence.\n'
        original=('\\documentclass{article}\n\\newcommand{\\FictionQuestion}{}\n\\newcommand{\\FictionAnswer}{}\n\\begin{document}\n'
                  '{\\FictionQuestion\nOld question paragraph.\n\nFurther question paragraph.\n}\n\\FictionAnswer\n'
                  '\nNeighbor remains.\n\\end{document}\n')
        reply.write_text(original,encoding='utf8',newline='')
        (self.root/'review.txt').write_text('Fictional question one.\nFictional question two.\n',encoding='utf8')
        questions=[{'id':'R1-Q1','file':'review.txt','quote':'Fictional question one.'}]
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();source=r.read('reply.tex');start=source.index('\nNeighbor remains.')
        changed,block=r.prepare_block({'file':'reply.tex','kind':'slot','start':start,'end':start,'source_revision':r.source_digest(source),'questions':questions});r.persist(changed,digest(r.raw))
        r=review();source=r.read('reply.tex');row=r.block_row(source,'reply.tex',block['block_id'])
        reply.write_text(source[:row['start']]+first+'\\par'+second+source[row['end']:],encoding='utf8',newline='')
        ids=[]
        for old,new,question in [(first,first.replace('First fictional','First revised'),questions[0]),(second,second.replace('Second fictional','Second revised'),questions[0])]:
            r=review();changed,item=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':old,'after':new,'questions':[question]});r.persist(changed,digest(r.raw));ids.append(item['id'])
        self.assertEqual(ids,['pk','pl'])
        r=review();version=r.state['edits'][ids[0]]['versions'][-1];before=(reply.read_bytes(),r.raw)
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        for value in ('Old question paragraph.','Further question paragraph.','First fictional sentence.','First revised sentence.','Second fictional sentence','Second revised sentence','Neighbor remains.'):
            self.assertIn(value,text)
        self.assertEqual(set(result['shown_ids']),set(ids));self.assertEqual((reply.read_bytes(),review().raw),before)
        nav=json.loads(Path(result['navigation']).read_text(encoding='utf8'))
        self.assertTrue(set(ids)<=set(nav['targets']));self.assertNotEqual(nav['targets']['pk']['line'],nav['targets']['pl']['line'])
        protected=[Path(result['pdf']),Path(result['navigation']),Path(result['pdf']).with_suffix('.synctex.gz')]
        saved={file:file.read_bytes() for file in protected}
        self.assertIn(b'\n}\n\\FictionAnswer',before[0])
        reply.write_bytes(before[0].replace(b'\n}\n\\FictionAnswer',b'\n\\FictionAnswer',1))
        with patch('review_pdf.prune_build_cache',return_value=[]):
            with self.assertRaises((ValueError,Conflict)):
                preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        self.assertEqual({file:file.read_bytes() for file in protected},saved)

    def test_multi_paragraph_brace_group_in_actual_response_pdf(self):
        import subprocess
        from unittest.mock import patch
        from source_review import Review, digest, Conflict
        reply = self.root/'reply.tex'
        prefix = reply.read_text(encoding='utf8').split('\\documentclass',1)[0]
        original = ('\\documentclass{article}\n\\usepackage{xcolor}\n\\begin{document}\n'
                    '{\\color{black}\nFirst fictional response.\nSecond fictional response.\n}\n\n'
                    'Neighbor remains.\n\\end{document}\n')
        proposed = original.replace('First fictional response.', 'First revised response.').replace('Second fictional response.', 'Second revised response.')
        for name, text in [('original', original), ('proposed', proposed)]:
            tex = self.root/(name+'.tex'); tex.write_text(text, encoding='utf8')
            result = subprocess.run([str(BIN/('pdflatex'+EXE)), '-interaction=nonstopmode', '-halt-on-error', tex.name], cwd=self.root, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stdout.decode('utf8', errors='replace'))
        reply.write_text(prefix+original, encoding='utf8', newline='')
        (self.root/'review.txt').write_text('First question.\nSecond question.\n', encoding='utf8')
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        ids = []
        for number, old, new in [('1', 'First fictional response.', 'First revised response.'), ('2', 'Second fictional response.', 'Second revised response.')]:
            question = {'id':'R1-Q'+number, 'file':'review.txt', 'quote':('First' if number=='1' else 'Second')+' question.'}
            item=self.apply('propose',{'file':'reply.tex','kind':'response','before':old,'after':new,'questions':[question]}); ids.append(item['id'])
        r=review(); before=(reply.read_bytes(),r.raw); version=r.state['edits'][ids[0]]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        for value in ('First revised response.', 'Second revised response.', 'Neighbor remains.'):
            self.assertIn(value,text)
        self.assertEqual(set(result['shown_ids']),set(ids)); self.assertEqual((reply.read_bytes(),review().raw),before)
        derived=(Path(result['output'])/'source/__codex_inline_review__.tex').read_text(encoding='utf8')
        self.assertIn('{\\color{black}\n',derived)
        navigation=json.loads(Path(result['navigation']).read_text(encoding='utf8'))
        self.assertTrue(set(ids) <= set(navigation['targets']))
        self.assertNotEqual(navigation['targets'][ids[0]]['line'],navigation['targets'][ids[1]]['line'])
        protected=[Path(result['pdf']),Path(result['navigation']),Path(result['pdf']).with_suffix('.synctex.gz')]
        saved={file:file.read_bytes() for file in protected}
        reply.write_bytes(before[0].replace(b'\n}\n',b'\n',1))
        try:
            with patch('review_pdf.prune_build_cache',return_value=[]):
                with self.assertRaises((ValueError,Conflict)):
                    preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
            self.assertEqual({file:file.read_bytes() for file in protected},saved)
        finally:
            reply.write_bytes(before[0])
        r=review()
        with self.assertRaisesRegex(Conflict,'结构不完整'):
            r.propose({'after':'{Unclosed candidate.'},ids[1])
        self.assertEqual(review().raw,r.raw)
        self.assertEqual({file:file.read_bytes() for file in protected},saved)

    def test_neighboring_color_group_context_with_sidecar(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        reply=self.root/'reply.tex'
        reply.write_text('\\documentclass{article}\n\\usepackage{xcolor}\n\\begin{document}\n'
            '{\\color{black}\nFirst unchanged paragraph.\n\nSecond unchanged paragraph.\n}\n'
            'Outside original response.\n\nNeighbor remains.\n\\end{document}\n',encoding='utf8',newline='')
        (self.root/'review.txt').write_text('Fictional question.\n',encoding='utf8')
        question={'id':'R1-Q1','file':'review.txt','quote':'Fictional question.'}
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();source=r.read('reply.tex');start=source.index('Outside original response.');end=source.index('\n',start)+1
        changed,block=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source),'questions':[question]});r.persist(changed,digest(r.raw))
        r=review();changed,item=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':'Outside original response.','after':'Outside revised response.','questions':[question]});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1];before=(reply.read_bytes(),r.raw)
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',reply,item['id'],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text=' '.join(' '.join(page.extract_text().split()) for page in PdfReader(result['pdf']).pages)
        for value in ('First unchanged paragraph.','Second unchanged paragraph.','Outside revised response.','Neighbor remains.'):
            self.assertIn(value,text)
        self.assertEqual((reply.read_bytes(),review().raw),before)

    def test_neighboring_response_group_keeps_outer_environment_in_pdf(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        reply=self.root/'reply.tex'
        reply.write_text('\\documentclass{article}\n\\newenvironment{doneissue}{}{ }\n\\begin{document}\n'
            '\\begin{doneissue}\nFirst fictional response.\n\nSecond fictional response.\n\\end{doneissue}\n'
            '\\begin{doneissue}\nNeighbor remains.\n\\end{doneissue}\n\\end{document}\n',encoding='utf-8',newline='')
        (self.root/'review.txt').write_text('First fictional question.\nSecond fictional question.\n',encoding='utf-8')
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        ids=[]
        for number,old,new in [('1','First fictional response.','First revised response.'),
                               ('2','Second fictional response.','Second revised response.\\par Additional detail.')]:
            question={'id':'R1-Q'+number,'file':'review.txt','quote':('First' if number=='1' else 'Second')+' fictional question.'}
            r=review();source=r.read('reply.tex');start=source.index(old);end=source.index('\n',start)+1
            changed,block=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(source),'questions':[question]});r.persist(changed,digest(r.raw))
            r=review();changed,item=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],'before':old,'after':new,'questions':[question]});r.persist(changed,digest(r.raw));ids.append(item['id'])
        r=review();before=(reply.read_bytes(),r.raw);version=r.state['edits'][ids[0]]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        derived=(Path(result['output'])/'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        text=' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for value in ('First revised response.','Second revised response.','Additional detail.','Neighbor remains.'):
            self.assertIn(value,' '.join(text.split()))
        self.assertEqual(derived.count('\\begin{doneissue}'),2);self.assertEqual(derived.count('\\end{doneissue}'),2)
        self.assertEqual(set(result['shown_ids']),set(ids));self.assertEqual((reply.read_bytes(),review().raw),before)
        self.assertTrue(Path(result['pdf']).is_file())
        protected=[Path(result['pdf']),Path(result['navigation']),Path(result['pdf']).with_suffix('.synctex.gz')]
        saved={file:file.read_bytes() for file in protected}
        reply.write_text(reply.read_text(encoding='utf-8').replace('\\end{doneissue}','',1),encoding='utf-8',newline='')
        with patch('review_pdf.prune_build_cache',return_value=[]):
            with self.assertRaisesRegex(ValueError,'未闭合环境'):
                preview(self.root,'.codex-review/state.json',reply,ids[0],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        self.assertEqual({file:file.read_bytes() for file in protected},saved)

    def test_grouped_list_insertion_in_actual_pdf(self):
        from unittest.mock import patch
        from source_review import Review,digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review():return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');point=text.index('Unchanged context after.')
        changed,block=r.prepare_block({'file':'main.tex','kind':'slot','start':point,'end':point,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        listed='\\begin{enumerate}\n\\item Inserted first.\n\\item Inserted second.\n\\end{enumerate}\n'
        r=review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':'','after':listed});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',self.root/'main.tex',item['id'],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for value in ('1.','2.','Inserted first.','Inserted second.','Unchanged context after.'):
            self.assertIn(value,text)
        print('GROUPED_INSERTION_PDF',result['pdf'])

    def test_explicit_multi_paragraph_group_in_actual_pdf(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review():return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');old='The model is strong and fast.';start=text.index(old);end=text.index('\n',start)+1
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        after='\\textbf{Short heading.}\nFirst grouped paragraph.\n\nSecond grouped paragraph.'
        r=review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':old,'after':after,'review_scope':'group'});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',self.root/'main.tex',item['id'],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for value in ('Short heading.','First grouped paragraph.','Second grouped paragraph.','Unchanged context after.'):
            self.assertIn(value,text)
        print('GROUPED_PROSE_PDF',result['pdf'])

    def test_grouped_list_keeps_numbering_and_neighbor_in_actual_pdf(self):
        from unittest.mock import patch
        from source_review import Review, digest
        listed='\\begin{enumerate}\n\\item First point.\n\\item Second point.\n\\end{enumerate}\n'
        main=self.root/'main.tex';main.write_text('\\documentclass{article}\n\\begin{document}\nBefore.\n\n'+listed+'\nNeighbor stays.\n\\end{document}\n',encoding='utf-8',newline='')
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        def review():return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();text=r.read('main.tex');start=text.index(listed);end=start+len(listed)
        changed,block=r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)});r.persist(changed,digest(r.raw))
        r=review();changed,item=r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],'before':listed.rstrip(),
            'after':listed.rstrip().replace('First point.','Revised first point.').replace('Second point.','Revised second point.')});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',main,item['id'],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for value in ('1.','2.','Revised first point.','Revised second point.','Neighbor stays.'):
            self.assertIn(value,text)
        self.assertEqual(text.count('Neighbor stays.'),1)
        print('GROUPED_LIST_PDF',result['pdf'])

    def test_complete_response_pdf_preserves_three_paragraph_headings(self):
        from unittest.mock import patch
        from source_review import Review, digest
        (self.root/'review.txt').write_text('Explain the fictional result.\nExplain the neighboring result.\n',encoding='utf-8')
        question={'id':'R4-Q3','file':'review.txt','quote':'Explain the fictional result.'}
        neighbor={'id':'R4-Q4','file':'review.txt','quote':'Explain the neighboring result.'}
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        reply=self.root/'reply.tex'; original=reply.read_text(encoding='utf-8')
        reply.write_text(original.replace('\\end{document}','Neighboring response remains.\n\\end{document}'),encoding='utf-8',newline='')
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review(); source=r.read('reply.tex'); start=source.index('Thank you.'); end=source.index('\n',start)+1
        updated,block=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,
            'source_revision':r.source_digest(source),'questions':[question]}); r.persist(updated,digest(r.raw))
        answer=('Thank you.\n\\par\\noindent\\textbf{1. First}\\par\\nobreak\nFirst answer.\n'
                '\\par\\noindent\\textbf{2. Second}\\par\\nobreak\nSecond answer.\n'
                '\\par\\noindent\\textbf{3. Third}\\par\\nobreak\nThird answer.')
        r=review(); changed,item=r.propose({'file':'reply.tex','kind':'response','block_id':block['block_id'],
            'before':'Thank you.','after':answer,'questions':[question]}); r.persist(changed,digest(r.raw))
        r=review(); changed,_=r.propose({'after':answer+' Additional clarification.'},item['id']); r.persist(changed,digest(r.raw))
        r=review(); source=r.read('reply.tex'); start=source.index('Neighboring response remains.'); end=source.index('\n',start)+1
        updated,other=r.prepare_block({'file':'reply.tex','kind':'paragraph','start':start,'end':end,
            'source_revision':r.source_digest(source),'questions':[neighbor]}); r.persist(updated,digest(r.raw))
        r=review(); changed,adjacent=r.propose({'file':'reply.tex','kind':'response','block_id':other['block_id'],
            'before':'Neighboring response remains.','after':'Neighboring response updated.','questions':[neighbor]}); r.persist(changed,digest(r.raw))
        r=review(); version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',self.root/'reply.tex',item['id'],version,'missing-git',
                           str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for value in ('First','Second','Third'): self.assertIn(value,text)
        self.assertEqual(text.count('[a]'),1)
        self.assertIn('/ v2',text)
        self.assertEqual(text.count('[b]'),1)
        self.assertIn('Neighboring response updated.',text)
        self.assertEqual(set(result['shown_ids']),{item['id'],adjacent['id']})
        listed='Thank you.\n\\begin{enumerate}\n\\item First answer.\n\\item Second answer.\n\\item Third answer.\n\\end{enumerate}'
        r=review(); changed,_=r.propose({'after':listed},item['id']); r.persist(changed,digest(r.raw))
        r=review(); version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            listed_result=preview(self.root,'.codex-review/state.json',self.root/'reply.tex',item['id'],version,'missing-git',
                                  str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        listed_text='\n'.join(page.extract_text() for page in PdfReader(listed_result['pdf']).pages)
        for value in ('First answer.','Second answer.','Third answer.','Neighboring response updated.'):
            self.assertIn(value,listed_text)
        self.assertEqual(set(listed_result['shown_ids']),{item['id'],adjacent['id']})

    def test_quoted_include_candidate_is_rendered_and_navigable(self):
        from unittest.mock import patch
        from document_roles import scan, save
        from source_review import digest
        main=self.root/'main.tex'; child=self.root/'section name.tex'
        main.write_text('\\documentclass{article}\n\\begin{document}\n\\input{"section name.tex"}\n\\end{document}\n',encoding='utf-8',newline='')
        child.write_text('Original fictional sentence.\n',encoding='utf-8',newline='')
        roles=scan(self.root)
        save(self.root,{'revision':0,'owner':'main.tex','previous_owner':roles['owner'],'previous_files':roles['files'],
             'owner_sha256':digest(main.read_bytes()),'structure':roles['structure'],'files':[
             {'file':'main.tex','roles':['manuscript'],'root':'main.tex'},
             {'file':'section name.tex','roles':['chapter'],'root':'main.tex'},
             {'file':'reply.tex','roles':['response'],'root':'reply.tex'}]},self.root)
        self.apply('begin','quoted',['main.tex','reply.tex','section name.tex'])
        id_=self.apply('propose',{'file':'section name.tex','kind':'manuscript','before':'Original fictional sentence.','after':'Revised fictional sentence.'})['id']
        data=self.review().inspect(id_)
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',main,id_,data['version'],'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        self.assertIn(id_,result['shown_ids'])
        self.assertIn('Revised', '\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages))
        target=json.loads(Path(result['navigation']).read_text(encoding='utf-8'))['targets'][id_]
        self.assertTrue(target['file'].endswith('section name.tex'))

    def test_source_graph_follows_quoted_paths_without_following_comments(self):
        from review_pdf import source_graph
        files={Path('main.tex'):b'\\input{"sections/one space.tex"}\n% \\input{"ignored path.tex"}\n',
               Path('sections/one space.tex'):b'\\include{"nested file"}\n',
               Path('sections/nested file.tex'):b'Text.\n',Path('ignored path.tex'):b'Ignored.\n'}
        self.assertEqual(source_graph(Path('main.tex'),files),set(files)-{Path('ignored path.tex')})

    setUp = NativeReview.setUp
    review = NativeReview.review
    apply = NativeReview.apply
    proposal = NativeReview.proposal

    def test_manual_and_automatic_publication_retry_contention_and_recheck_intent(self):
        from contextlib import contextmanager
        from unittest.mock import patch
        import review_pdf
        from source_review import Review, WriterBusy
        id_=self.proposal();version=self.review().inspect(id_)['version']
        args=(self.root, '.codex-review/state.json',self.root/'main.tex',id_,version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        real_lock=Review.writer_lock;real_command=review_pdf.command;attempts=[];compiles=[]
        @contextmanager
        def busy_once(review):
            attempts.append(1)
            if len(attempts)==1: raise WriterBusy('fixture contention')
            with real_lock(review): yield
        def command(argv,cwd,log, **kwargs):
            if argv[0]==args[-1]: compiles.append(argv)
            return real_command(argv,cwd,log,**kwargs)
        with patch.object(Review,'writer_lock',busy_once),patch.object(review_pdf,'command',command),patch.object(review_pdf,'prune_build_cache',return_value=[]):
            result=preview(*args)
        self.assertEqual(len(attempts),2);self.assertEqual(len(compiles),1)
        paths=[Path(result['pdf']),Path(result['navigation']),Path(result['pdf']).with_suffix('.synctex.gz')]
        before=[p.read_bytes() for p in paths]; request=paths[0].parent.parent/'intent.json'
        request.write_text(json.dumps({'token':'old','choices':{}}),encoding='utf8')
        @contextmanager
        def stale_while_busy(review):
            request.write_text(json.dumps({'token':'new','choices':{}}),encoding='utf8')
            raise WriterBusy('fixture contention')
            yield
        with patch.object(Review,'writer_lock',stale_while_busy),patch.object(review_pdf,'prune_build_cache',return_value=[]):
            with self.assertRaisesRegex(ValueError,'已有更新的 PDF 请求'):
                preview(*args,style={'addedColor':'#008844'},request_file=str(request),request_token='old',wait_publication=True)
        self.assertEqual([p.read_bytes() for p in paths],before)

        replace=review_pdf.os.replace
        def failed_pdf(src,dst):
            if Path(dst)==paths[0]: raise PermissionError('fixture locked PDF')
            return replace(src,dst)
        with patch.object(review_pdf.os,'replace',failed_pdf),patch.object(review_pdf,'prune_build_cache',return_value=[]):
            with self.assertRaisesRegex(OSError,'发布失败'):
                preview(*args,style={'addedColor':'#008844'},wait_publication=True)
        self.assertEqual([p.read_bytes() for p in paths],before)

    def test_notes_and_unreferenced_tex_do_not_cancel_or_recompile_current_pdf(self):
        from unittest.mock import patch
        import review_pdf
        id_=self.proposal();version=self.review().inspect(id_)['version']
        unrelated=self.root/'unrelated.tex';unrelated.write_text('Unrelated source.\n',encoding='utf-8')
        args=(self.root, '.codex-review/state.json',self.root/'main.tex',id_,version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        real_command=review_pdf.command
        def command(argv,cwd,log,**kwargs):
            result=real_command(argv,cwd,log,**kwargs)
            if argv[0]==args[-1]:
                self.apply('feedback',{'id':id_,'version':version,'side':'original','start':0,'end':0,'quote':'','text':'A new author note.'})
                unrelated.write_text('Unrelated source changed.\n',encoding='utf-8')
            return result
        with patch.object(review_pdf,'command',command):
            result=preview(*args)
        self.assertTrue(Path(result['pdf']).is_file())
        self.assertNotIn('unrelated.tex',result['inputs']['files'])
        unrelated.write_text('Another unrelated change.\n',encoding='utf-8')
        with patch.object(review_pdf,'command',side_effect=AssertionError('unexpected recompilation')):
            self.assertTrue(preview(*args)['reused_pdf'])

    def test_superseded_compiler_exits_and_keeps_its_actual_output(self):
        import sys
        import review_pdf
        calls=[]
        def cancel():
            calls.append(1)
            if len(calls)>1:
                raise ValueError('newer PDF request')
        log=self.root/'cancelled-compiler'
        with self.assertRaisesRegex(ValueError,'newer PDF request'):
            review_pdf.command([sys.executable,'-u','-c','import time; print("compiler started"); time.sleep(60)'],self.root,log,cancel=cancel)
        self.assertIn('compiler started',log.with_suffix('.stdout.log').read_text(encoding='utf-8'))

    def test_includeonly_reports_only_compiled_candidates_and_rejects_excluded_target(self):
        from unittest.mock import patch
        main = self.root / 'main.tex'
        main.write_text('\\documentclass{article}\n\\includeonly{chapter1}\n\\begin{document}\n'
                        '\\include{chapter1}\n\\include{chapter2}\n\\end{document}\n', encoding='utf-8')
        ids = []
        for number in (1, 2):
            (self.root / f'chapter{number}.tex').write_text(f'Chapter {number} original sentence.\n', encoding='utf-8')
        self.apply('begin', 'includeonly', ['main.tex', 'reply.tex', 'chapter1.tex', 'chapter2.tex'])
        for number in (1, 2):
            ids.append(self.apply('propose', {'file': f'chapter{number}.tex', 'kind': 'manuscript',
                'before': f'Chapter {number} original sentence.', 'after': f'Chapter {number} revised sentence.'})['id'])
        args = (self.root, '.codex-review/state.json', main)
        tools = ('missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        with patch('review_pdf.prune_build_cache', return_value=[]):
            result = preview(*args, ids[0], self.review().inspect(ids[0])['version'], *tools)
            nav = json.loads(Path(result['navigation']).read_text(encoding='utf-8'))
            self.assertEqual(result['shown_ids'], [ids[0]])
            self.assertEqual(set(nav['targets']), {ids[0]})
            text = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
            self.assertIn('Chapter 1 revised', text)
            self.assertNotIn('Chapter 2 revised', text)
            comparison = Path(result['output']) / 'comparison.json'
            old = json.loads(comparison.read_text(encoding='utf-8'))
            del old['included_files']
            comparison.write_text(json.dumps(old), encoding='utf-8')
            rebuilt = preview(*args, ids[0], self.review().inspect(ids[0])['version'], *tools)
            self.assertFalse(rebuilt['reused_pdf'])
            with self.assertRaisesRegex(ValueError, '没有包含'):
                preview(*args, ids[1], self.review().inspect(ids[1])['version'], *tools)

    def test_literal_nested_includes_compile_with_all_candidates(self):
        from unittest.mock import patch
        main=self.root/'main.tex';(self.root/'sections/sub').mkdir(parents=True)
        main.write_text('\\documentclass{article}\n\\usepackage{import}\n\\begin{document}\nMain sentence.\n\\input sections/plain\n\\import{sections/}{first}\n\\end{document}\n',encoding='utf-8')
        (self.root/'sections/plain.tex').write_text('Plain sentence.\n',encoding='utf-8')
        (self.root/'sections/first.tex').write_text('First sentence.\n\\subimport{sub/}{second}\n',encoding='utf-8')
        (self.root/'sections/sub/second.tex').write_text('Second sentence.\n',encoding='utf-8')
        self.apply('begin','nested',['main.tex','reply.tex','sections/plain.tex','sections/first.tex','sections/sub/second.tex'])
        ids=[]
        for file,before,after in [('main.tex','Main sentence.','Main revised.'),('sections/plain.tex','Plain sentence.','Plain revised.'),('sections/first.tex','First sentence.','First revised.'),('sections/sub/second.tex','Second sentence.','Second revised.')]:
            spec={'file':file,'kind':'manuscript','before':before}
            if file.endswith('second.tex'): spec['options']=[{'label':label,'after':after+' '+label,'reason':label} for label in 'ABC']
            else: spec['after']=after
            ids.append(self.apply('propose',spec)['id'])
        data=self.review().inspect(ids[0])
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',main,ids[0],data['version'],'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)),compare_id=ids[3])
        self.assertEqual(set(result['shown_ids']),set(ids))
        text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for word in ('Main','Plain','First','Second'): self.assertIn(word,text)
        nav=json.loads(Path(result['navigation']).read_text(encoding='utf-8'))
        self.assertEqual(set(nav['targets']),set(ids));self.assertTrue(nav['targets'][ids[3]]['file'].endswith('second.tex'))
        self.assertEqual(set(nav['option_targets'][ids[3]]),set('ABC'))
        import subprocess
        target=nav['targets'][ids[3]]
        sync=subprocess.run([str(BIN/('synctex'+EXE)),'view','-i',f"{target['line']}:0:{target['file']}",'-o',nav['compiled_pdf']],capture_output=True)
        self.assertEqual(sync.returncode,0,sync.stderr.decode('utf-8',errors='replace'));self.assertIn(b'Page:1',sync.stdout)

    def test_response_pdf_includes_nested_response_candidate(self):
        from unittest.mock import patch
        from source_review import Review, digest
        NativeReview.install_sidecar(self,dict(self.review().state,schema=3))
        reply=self.root/'reply.tex';(self.root/'answer').mkdir()
        reply.write_text('\\documentclass{article}\n\\usepackage{import}\n\\begin{document}\n\\import{answer/}{part}\n\\end{document}\n',encoding='utf-8')
        (self.root/'answer/part.tex').write_text('Thank you for this point.\n',encoding='utf-8')
        def review(): return Review(self.root,'.codex-review/state.json','missing-git')
        r=review();changed,_=r.begin('reply-includes',['main.tex','reply.tex','answer/part.tex']);r.persist(changed,digest(r.raw))
        r=review();source=r.read('answer/part.tex');changed,block=r.prepare_block({'file':'answer/part.tex','kind':'paragraph','start':0,'end':len(source),'source_revision':r.source_digest(source)});r.persist(changed,digest(r.raw))
        r=review();changed,item=r.propose({'file':'answer/part.tex','kind':'response','block_id':block['block_id'],'before':'Thank you for this point.','after':'Thank you for this valuable point.'});r.persist(changed,digest(r.raw))
        r=review();version=r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache',return_value=[]):
            result=preview(self.root,'.codex-review/state.json',reply,item['id'],version,'missing-git',str(BIN/('latexdiff'+EXE)),str(BIN/('latexmk'+EXE)))
        self.assertEqual(result['shown_ids'],[item['id']]);text='\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('valuable',text);self.assertTrue(json.loads(Path(result['navigation']).read_text(encoding='utf-8'))['targets'][item['id']]['file'].endswith('part.tex'))

    def test_preview_keeps_slots_separate_from_neighboring_replacements(self):
        from unittest.mock import patch
        from source_review import Review, digest
        main = self.root / 'main.tex'
        source = ('\\documentclass{article}\n\\begin{document}\n\\begin{quote}\n'
                  '\\textbf{First sentence stays.}\nSecond sentence stays.\nThird sentence stays.\n'
                  '\\end{quote}\n\\end{document}\n')
        main.write_text(source, encoding='utf-8')
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        blocks = {}
        # Register slots first so the independent blocks do not nest.
        for name, kind, needle in [('right', 'slot', 'Third sentence stays.'),
                                   ('left', 'slot', 'Second sentence stays.'),
                                   ('second', 'paragraph', 'Second sentence stays.'),
                                   ('first', 'paragraph', '\\textbf{First sentence stays.}')]:
            r = review(); text = r.read('main.tex'); start = text.index(needle)
            end = start if kind == 'slot' else text.index('\n', start) + 1
            updated, block = r.prepare_block({'file':'main.tex', 'kind':kind, 'start':start, 'end':end,
                                              'source_revision':r.source_digest(text)})
            r.persist(updated, digest(r.raw)); blocks[name] = block['block_id']
        ids = {}
        for name, before, after in [('second','Second sentence stays.','Second sentence changes.'),
                                    ('right','','Right addition.\n'),
                                    ('first','First sentence stays.','First sentence changes.'),
                                    ('left','','Left addition.\n')]:
            r = review()
            options = [{'label':label, 'after':after.replace('changes', 'changes '+label).replace('addition', 'addition '+label),
                        'reason':label} for label in 'ABC']
            updated, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':blocks[name],
                                       'before':before, 'options':options})
            r.persist(updated, digest(r.raw)); ids[name] = item['id']
        r = review(); selected = ids['left']; version = r.state['edits'][selected]['versions'][-1]
        original = (main.read_bytes(), r.raw)
        with patch('review_pdf.prune_build_cache', return_value=[]):
            result = preview(self.root, '.codex-review/state.json', main, selected, version, 'missing-git',
                             str(BIN / ('latexdiff'+EXE)), str(BIN / ('latexmk'+EXE)), compare_id=selected)
        derived = (Path(result['output'])/'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertEqual(set(result['shown_ids']), set(ids.values()))
        for name, id_ in ids.items():
            segment = self.comparison_segment(result, derived, id_, options=id_ == selected)
            self.assertEqual('Addition only; no corresponding original text.' in segment, name in ('left', 'right'))
        self.assertEqual(derived.count('Third sentence stays.'), 1)
        self.assertEqual((main.read_bytes(), review().raw), original)
        for path in (Path(result['pdf']), Path(result['navigation']), Path(result['pdf']).with_suffix('.synctex.gz')):
            self.assertTrue(path.is_file())
        protected = [Path(result['pdf']), Path(result['navigation']), Path(result['pdf']).with_suffix('.synctex.gz')]
        saved = {path:path.read_bytes() for path in protected}
        point = r.locate_edit(r.read('main.tex'), r.state['edits'][ids['left']])[0]
        real_locate, real_row = Review.locate_edit, Review.block_row
        def colliding_locate(review, text, edit, *args):
            if edit.get('block_id') == blocks['right']:
                return point, point
            return real_locate(review, text, edit, *args)
        def colliding_row(review, text, file, block_id):
            if block_id == blocks['right']:
                return {'kind':'slot', 'start':point, 'end':point}
            return real_row(review, text, file, block_id)
        with patch.object(Review, 'locate_edit', colliding_locate), patch.object(Review, 'block_row', colliding_row), \
                patch('review_pdf.prune_build_cache', return_value=[]):
            with self.assertRaisesRegex(ValueError, '实际修改范围重叠'):
                preview(self.root, '.codex-review/state.json', main, selected, version, 'missing-git',
                        str(BIN / ('latexdiff'+EXE)), str(BIN / ('latexmk'+EXE)), compare_id=selected)
        self.assertEqual({path:path.read_bytes() for path in protected}, saved)

    def test_empty_slot_preview_keeps_adjacent_environments_and_options(self):
        from unittest.mock import patch
        from source_review import Review, digest
        main = self.root / 'main.tex'
        source = ('\\documentclass{article}\n\\newenvironment{doneissue}{}{ }\n\\begin{document}\n'
                  '\\begin{doneissue}\nPrevious question.\n\\end{doneissue}\n'
                  '\\begin{doneissue}\nNext question.\n\\end{doneissue}\n\\end{document}\n')
        main.write_text(source, encoding='utf-8')
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); point = text.index('\\begin{doneissue}', text.index('\\end{doneissue}') + 1)
        updated, block = r.prepare_block({'file':'main.tex','kind':'slot','start':point,'end':point,
                                         'source_revision':r.source_digest(text)})
        r.persist(updated, digest(r.raw)); r = review()
        options = [{'label':label,'after':f'Added {label} response.\n','reason':label} for label in 'ABC']
        updated, item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                   'before':'','options':options})
        r.persist(updated, digest(r.raw)); r = review(); version = r.state['edits'][item['id']]['versions'][-1]
        before = (main.read_bytes(), r.raw)
        with patch('review_pdf.prune_build_cache', return_value=[]):
            result = preview(self.root, '.codex-review/state.json', main, item['id'], version, 'missing-git',
                             str(BIN / ('latexdiff'+EXE)), str(BIN / ('latexmk'+EXE)), compare_id=item['id'])
        derived = (Path(result['output'])/'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        segment = self.comparison_segment(result, derived, item['id'], options=True)
        self.assertIn('Addition only; no corresponding original text.', segment)
        self.assertNotIn('Previous question.', segment); self.assertNotIn('Next question.', segment)
        self.assertNotIn('doneissue', segment)
        self.assertEqual(derived.count('Previous question.'), 1); self.assertEqual(derived.count('Next question.'), 1)
        self.assertEqual((main.read_bytes(), review().raw), before)
        self.assertTrue(Path(result['pdf']).is_file())
        protected = [Path(result['pdf']), Path(result['navigation']), Path(result['pdf']).with_suffix('.synctex.gz')]
        previous = {path:path.read_bytes() for path in protected}
        r = review(); updated, _ = r.propose({'after':'\\undefinedAIInsertionCommand{Broken}\n'}, item['id'])
        r.persist(updated, digest(r.raw)); r = review(); new_version = r.state['edits'][item['id']]['versions'][-1]
        with patch('review_pdf.prune_build_cache', return_value=[]):
            with self.assertRaisesRegex(ValueError, 'LaTeX 编译失败'):
                preview(self.root, '.codex-review/state.json', main, item['id'], new_version, 'missing-git',
                        str(BIN / ('latexdiff'+EXE)), str(BIN / ('latexmk'+EXE)))
        self.assertEqual({path:path.read_bytes() for path in protected}, previous)


    def test_excerpt_preview_tracks_selected_snapshot_and_saved_formal_source(self):
        from source_review import Review, digest, Conflict
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        state = '.codex-review/state.json'
        def review(): return Review(self.root, state, 'missing-git')
        ids = {}
        for file, needle in [('main.tex', 'The model'), ('reply.tex', 'Thank you.')]:
            r = review(); text = r.read(file); start = text.index(needle); end = text.index('\n', start) + 1
            updated, block = r.prepare_block({'file': file, 'kind': 'paragraph', 'start': start, 'end': end,
                                               'source_revision': r.source_digest(text)})
            r.persist(updated, digest(r.raw)); ids[file] = block['block_id']
        r = review(); reply = r.read('reply.tex'); source = r.read('main.tex'); pos = reply.index('Thank you.') + len('Thank you.')
        spec = {'file': 'reply.tex', 'block_id': ids['reply.tex'], 'start': pos, 'end': pos, 'before': '',
                'source_revision': r.source_digest(reply), 'root_revision': r.source_digest(reply), 'mode': 'insert',
                'sources': [{'file': 'main.tex', 'block_id': ids['main.tex'], 'source_revision': r.source_digest(source)}]}
        roles = {'status': 'confirmed', 'files': [{'file': 'main.tex', 'roles': ['manuscript'], 'root': 'main.tex'},
                 {'file': 'reply.tex', 'roles': ['response'], 'root': 'reply.tex'}]}
        updated, _ = r.prepare_excerpt(spec, roles, apply=True); r.persist(updated, digest(r.raw))
        r = review(); updated, source_edit = r.propose({'file': 'main.tex', 'kind': 'manuscript', 'block_id': ids['main.tex'],
            'before': 'The model is strong and fast.', 'after': 'The model is reliable and compact.'}); r.persist(updated, digest(r.raw))
        r = review(); updated, reply_edit = r.propose({'file': 'reply.tex', 'kind': 'response', 'block_id': ids['reply.tex'],
            'before': 'Thank you.', 'after': 'Thank you for your suggestion.'}); r.persist(updated, digest(r.raw))
        r = review(); card = r.cards()['cards'][reply_edit['id']]
        self.assertIn('strong and fast', card['excerpt_views'][0]['text'])
        self.assertIn('main.tex', r.cards()['excerpt_sources'])
        before = {f: (self.root / f).read_bytes() for f in ['main.tex', 'reply.tex']}
        latex = str(BIN / ('latexmk' + EXE)); diff = str(BIN / ('latexdiff' + EXE))
        result = preview(self.root, state, self.root / 'reply.tex', reply_edit['id'], r.inspect(reply_edit['id'])['version'],
                         'missing-git', diff, latex)
        content = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('strong and fast', content)
        self.assertNotIn('reliable and compact', content)
        from unittest.mock import patch
        with patch('review_pdf.prune_build_cache'):
            result = preview(self.root, state, self.root / 'reply.tex', source_edit['id'], r.inspect(source_edit['id'])['version'],
                             'missing-git', diff, latex)
        content = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('reliable and compact', content)
        self.assertNotIn('strong and fast', content)
        self.assertEqual({f: (self.root / f).read_bytes() for f in before}, before)
        # A separate isolated generation does not reuse or remove the review PDF.
        with patch('review_pdf.prune_build_cache'):
            formal = preview(self.root, state, self.root / 'reply.tex', 'formal', None, 'missing-git', diff, latex, source_only=True)
        content = ' '.join(page.extract_text() for page in PdfReader(formal['pdf']).pages)
        self.assertIn('strong and fast', content)
        self.assertNotIn('reliable and compact', content)
        self.assertEqual({f: (self.root / f).read_bytes() for f in before}, before)
        from review_archive import export_sources
        import subprocess
        destination = self.root.parent / (self.root.name + '-submission')
        result = export_sources(self.root, destination)
        exported = (destination / 'reply.tex').read_text(encoding='utf-8')
        self.assertNotIn(r'\TSExcerpt{', exported)
        self.assertNotIn('TS-BLOCK-', exported)
        self.assertIn('strong and fast', exported)
        self.assertNotIn('reliable and compact', exported)
        self.assertFalse((destination / '.codex-review').exists())
        argv = [latex, '-pdf', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', 'reply.tex']
        proc = subprocess.run(argv, cwd=destination, capture_output=True)
        (destination.parent / (destination.name + '-compile.stdout.log')).write_bytes(proc.stdout)
        (destination.parent / (destination.name + '-compile.stderr.log')).write_bytes(proc.stderr)
        (destination.parent / (destination.name + '-compile.json')).write_text(json.dumps({'argv': argv, 'cwd': str(destination), 'exit': proc.returncode}), encoding='utf-8')
        self.assertEqual(proc.returncode, 0, proc.stdout.decode('utf-8', errors='replace'))
        self.assertIn('strong and fast', ' '.join(page.extract_text() for page in PdfReader(destination / 'reply.pdf').pages))
        self.assertEqual({f: (self.root / f).read_bytes() for f in before}, before)
        from auto_backup import saved_sources
        names = ['main.tex', 'reply.tex', 'texscholar-excerpt.sty']
        _, saved = saved_sources(self.root, names, 'missing-git')
        self.assertNotIn(b'TS-BLOCK-BEGIN', saved['main.tex'])
        self.assertNotIn(b'\\TSExcerpt{main.tex}', saved['reply.tex'])
        self.assertIn(b'strong and fast', saved['reply.tex'])
        self.assertEqual(saved['texscholar-excerpt.sty'], (self.root / 'texscholar-excerpt.sty').read_bytes())
        with self.assertRaisesRegex(Conflict, '备份不能省略或损坏摘录来源'):
            saved_sources(self.root, ['reply.tex', 'texscholar-excerpt.sty'], 'missing-git')
        _, without_style = saved_sources(self.root, ['main.tex', 'reply.tex'], 'missing-git')
        self.assertEqual(saved['reply.tex'], without_style['reply.tex'])
        from review_excerpts import prepare_build
        prepare_build(self.root / 'reply.tex')
        proc = subprocess.run(argv, cwd=self.root, capture_output=True)
        (destination.parent / (destination.name + '-ordinary.stdout.log')).write_bytes(proc.stdout)
        (destination.parent / (destination.name + '-ordinary.stderr.log')).write_bytes(proc.stderr)
        self.assertEqual(proc.returncode, 0, proc.stdout.decode('utf-8', errors='replace'))
        self.assertIn('strong and fast', ' '.join(page.extract_text() for page in PdfReader(self.root / 'reply.pdf').pages))
        self.assertEqual({f: (self.root / f).read_bytes() for f in before}, before)
        from review_archive import export_submission
        package = self.root.parent / (self.root.name + '-final.zip')
        packaged = export_submission(self.root, package, ['reply.tex'], latex, selected=['reply.tex'])
        import zipfile
        with zipfile.ZipFile(package) as z:
            self.assertEqual(set(z.namelist()), {'reply.tex', 'reply.pdf'})
            self.assertNotIn(b'TSExcerpt', z.read('reply.tex'))
            self.assertNotIn(b'TS-BLOCK', z.read('reply.tex'))
            self.assertIn('strong and fast', ' '.join(page.extract_text() for page in PdfReader(io.BytesIO(z.read('reply.pdf'))).pages))
        self.assertEqual(packaged['pdfs'], ['reply.pdf'])
        failed = self.root.parent / (self.root.name + '-compile-failed.zip')
        with patch('review_archive.subprocess.run', return_value=subprocess.CompletedProcess([], 1, b'', b'compile error')):
            with self.assertRaisesRegex(Conflict, '编译失败'):
                export_submission(self.root, failed, ['reply.tex'], latex, selected=['reply.tex'])
        self.assertFalse(failed.exists())
        raced = self.root.parent / (self.root.name + '-source-changed.zip')
        def source_changed(argv, **kwargs):
            out = Path(next(value.removeprefix('-outdir=') for value in argv if value.startswith('-outdir=')))
            (out / 'reply.pdf').write_bytes((self.root / 'reply.pdf').read_bytes())
            (self.root / 'main.tex').write_bytes(before['main.tex'].replace(b'strong', b'changed'))
            return subprocess.CompletedProcess(argv, 0, b'', b'')
        with patch('review_archive.subprocess.run', side_effect=source_changed):
            with self.assertRaisesRegex(Conflict, '编译期间源码或摘录位置变化'):
                export_submission(self.root, raced, ['reply.tex'], latex, selected=['reply.tex'])
        self.assertFalse(raced.exists())
        (self.root / 'main.tex').write_bytes(before['main.tex'])
        from review_archive import backup, restore
        archive = self.root.parent / (self.root.name + '-reference.zip')
        restored = self.root.parent / (self.root.name + '-reference-restored')
        backup(self.root, state, archive, 'missing-git')
        restore(archive, restored, 'missing-git')
        for file in names:
            self.assertEqual((restored / file).read_bytes(), (self.root / file).read_bytes())
        source_path = self.root / 'main.tex'
        source_path.write_bytes(before['main.tex'].replace(b'strong and fast', b'current and clear'))
        card = review().cards()['cards'][reply_edit['id']]
        self.assertIn('current and clear', card['excerpt_views'][0]['text'])
        source_path.write_bytes(b'Completely replaced outside the editor.\n')
        card = review().cards()['cards'][reply_edit['id']]
        self.assertFalse(card['source_match'])
        self.assertIn('摘录', card['excerpt_conflict'])
        source_path.write_bytes(before['main.tex'])
        self.assertTrue(review().cards()['cards'][reply_edit['id']]['source_match'])
        r = review(); updated, _ = r.begin('next-round', ['main.tex', 'reply.tex']); r.persist(updated, digest(r.raw))
        r = review()
        self.assertEqual(r.state['edits'], {})
        from review_excerpts import resolve
        linked = resolve(r.read('reply.tex'), r.read, r.locate_excerpt_block)
        self.assertEqual(linked[0]['block_id'], ids['main.tex'])
        self.assertIn('strong and fast', linked[0]['content'])

    def test_fixed_block_preview_uses_automatically_synchronized_source(self):
        from source_review import Review, digest
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def review(): return Review(self.root, '.codex-review/state.json', 'missing-git')
        r = review(); text = r.read('main.tex'); start = text.index('The model'); end = text.index('\n', start) + 1
        changed, block = r.prepare_block({'file':'main.tex','kind':'paragraph','start':start,'end':end,'source_revision':r.source_digest(text)})
        r.persist(changed,digest(r.raw)); r = review()
        changed, item = r.propose({'file':'main.tex','kind':'manuscript','block_id':block['block_id'],
                                  'before':'The model is strong and fast.','after':'The model is reliable and fast.'})
        r.persist(changed,digest(r.raw)); file = self.root / 'main.tex'
        file.write_bytes(file.read_bytes().replace(b'The model is strong',b'A model is strong'))
        source = file.read_bytes(); r = review(); changed, result = r.sync_saved({'main.tex':r.source_digest(r.read('main.tex'))})
        r.persist(changed,digest(r.raw)); version = result['items'][0]['version']
        rendered = preview(self.root,'.codex-review/state.json',file,item['id'],version,'missing-git',
                           str(BIN / ('latexdiff' + EXE)),str(BIN / ('latexmk' + EXE)))
        self.assertEqual(rendered['shown_ids'],[item['id']]); self.assertEqual(file.read_bytes(),source)
        self.assertIn('reliable', ' '.join(page.extract_text() for page in PdfReader(rendered['pdf']).pages))

    def test_formal_source_compiles_with_incomplete_review_state(self):
        state = self.root / '.codex-review' / 'state.json'
        state.write_bytes(b'{"schema":3,"transaction":')
        main = self.root / 'main.tex'
        result = preview(self.root, '.codex-review/state.json', main, 'formal', None, 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), source_only=True)
        self.assertEqual(result['kind'], 'formal-source')
        text = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('strong and fast', text)
        self.assertEqual(state.read_bytes(), b'{"schema":3,"transaction":')

    def test_source_pdf_ignores_unrelated_broken_candidates_and_preserves_old_pdf_on_failure(self):
        import review_pdf
        from unittest.mock import patch
        first = self.proposal()
        other = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'Unchanged context after.', 'after': 'Revised final context.'})['id']
        item = self.review().inspect(other)
        self.apply('feedback', {'id': other, 'version': item['version'], 'side': 'original',
            'start': 0, 'end': 9, 'quote': 'Unchanged', 'text': '保留此项，稍后再处理。'})
        main = self.root / 'main.tex'
        main.write_bytes(main.read_bytes().replace(b'Unchanged context after.', b'Author changed the final paragraph.'))
        before = {p: p.read_bytes() for p in [main, self.root / 'reply.tex']}
        args = (self.root, '.codex-review/state.json', main, first, self.review().inspect(first)['version'],
                'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        partial = preview(*args)
        self.assertEqual(partial['shown_ids'], [first])
        self.assertIn(other, partial['inputs']['conflicts'])
        self.assertIn(other, partial['warning'])
        partial_text = ' '.join(p.extract_text() for p in PdfReader(partial['pdf']).pages)
        self.assertIn('Author changed the final paragraph.', partial_text)
        result = preview(*args, source_only=True)
        self.assertEqual(result['shown_ids'], [])
        self.assertEqual(result['kind'], 'formal-source')
        text = ' '.join(p.extract_text() for p in PdfReader(result['pdf']).pages)
        self.assertIn('Author changed the final paragraph.', text)
        self.assertIn('strong and fast', text)
        self.assertNotIn('reliable and compact', text)
        self.assertEqual({p: p.read_bytes() for p in before}, before)
        current = self.review()
        self.assertFalse(current.inspect(other)['source_match'])
        self.assertEqual(current.state['edits'][other]['requests'][0]['text'], '保留此项，稍后再处理。')
        first_data = current.inspect(first)
        self.apply('feedback', {'id': first, 'version': first_data['version'], 'side': 'original',
            'start': 13, 'end': 19, 'quote': 'strong', 'text': '仅批注变化，不应阻断正式编译。'})
        self.assertTrue(preview(*args, source_only=True)['reused_pdf'])
        stable = {Path(result[k]): Path(result[k]).read_bytes() for k in ['pdf', 'navigation']}
        stable[Path(result['pdf']).with_suffix('.synctex.gz')] = Path(result['pdf']).with_suffix('.synctex.gz').read_bytes()
        main.write_bytes(main.read_bytes() + b'\n% Recompile isolated source.\n')
        execute = review_pdf.command
        def fail(args, cwd, log, **kwargs):
            if args[0] == str(BIN / ('latexmk' + EXE)):
                raise ValueError('isolated source compiler failure')
            return execute(args, cwd, log)
        with patch.object(review_pdf, 'command', fail):
            with self.assertRaisesRegex(ValueError, 'LaTeX 编译.*main.tex.*isolated source compiler failure'):
                preview(*args, source_only=True)
        self.assertEqual({p: p.read_bytes() for p in stable}, stable)

    def test_selected_missing_and_ambiguous_positions_report_file_id_and_stage_without_writes(self):
        from unittest.mock import patch
        import review_pdf
        first = self.proposal()
        main = self.root / 'main.tex'
        original = main.read_bytes()
        args = (self.root, '.codex-review/state.json', main, first, self.review().inspect(first)['version'],
                'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        body_text = original.split(b'\\begin{document}')[1].split(b'\\end{document}')[0]
        review = self.review()
        review.state['source_mirrors'].pop('main.tex')
        review.persist({}, review.source_digest(review.raw.decode('utf-8')))
        cases = [(original.replace(b'The model is strong and fast.', b'No original target remains.'), '原文缺失'),
                 (original.replace(body_text, body_text * 3), '无法唯一定位')]
        for raw, reason in cases:
            with self.subTest(reason=reason):
                main.write_bytes(raw)
                before = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
                with patch.object(review_pdf, 'command') as compiler:
                    with self.assertRaisesRegex(ValueError, '候选定位.*main.tex.*' + first + '.*' + reason):
                        preview(*args)
                    compiler.assert_not_called()
                self.assertEqual((main.read_bytes(), (self.root / 'reply.tex').read_bytes()), before)

    def test_acceptance_keeps_other_locations_and_notes_usable_by_the_pdf_renderer(self):
        first = self.proposal()
        other = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
            'before': 'Unchanged context after.', 'after': 'Revised final context.'})['id']
        item = self.review().inspect(other)
        self.apply('feedback', {'id': other, 'version': item['version'], 'side': 'original',
            'start': 0, 'end': 9, 'quote': 'Unchanged', 'text': '延期批注不能丢失。'})
        notes = self.review().state['edits'][other]['requests']
        self.apply('decide', [first], [])
        current = self.review()
        self.assertTrue(current.inspect(other)['source_match'])
        self.assertEqual(current.state['edits'][other]['requests'], notes)
        result = preview(self.root, '.codex-review/state.json', self.root / 'main.tex', first, current.inspect(first)['version'],
            'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), refresh_accepted=True)
        self.assertEqual(result['shown_ids'], [other])
        self.assertEqual(self.review().state['edits'][other]['requests'], notes)

    def test_new_pdf_request_during_compile_cannot_replace_the_published_generation(self):
        import review_pdf
        from unittest.mock import patch
        first = self.proposal()
        args = (self.root, '.codex-review/state.json', self.root / 'main.tex', first, self.review().inspect(first)['version'],
                'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        initial = preview(*args)
        stable = {Path(initial[k]): Path(initial[k]).read_bytes() for k in ['pdf', 'navigation']}
        stable[Path(initial['pdf']).with_suffix('.synctex.gz')] = Path(initial['pdf']).with_suffix('.synctex.gz').read_bytes()
        request = Path(initial['output']).parent / 'main-selection.json'
        request.write_text(json.dumps({'token': 'first', 'choices': {}}), encoding='utf-8')
        execute = review_pdf.command
        def newer(args, cwd, log, **kwargs):
            result = execute(args, cwd, log)
            if args[0] == str(BIN / ('latexmk' + EXE)):
                request.write_text(json.dumps({'token': 'newer', 'choices': {}}), encoding='utf-8')
            return result
        with patch.object(review_pdf, 'command', newer):
            with self.assertRaisesRegex(ValueError, 'PDF 结果协调.*main.tex.*已有更新的 PDF 请求'):
                preview(*args, style={'addedColor': '#008844'}, request_file=request)
        self.assertEqual({p: p.read_bytes() for p in stable}, stable)
        latest = preview(*args, style={'addedColor': '#008844'}, request_file=request)
        self.assertTrue(Path(latest['pdf']).is_file())

    def test_relocating_same_version_invalidates_the_pdf_and_moves_its_navigation_target(self):
        main = self.root / 'main.tex'
        main.write_bytes(main.read_bytes().replace(b'Unchanged context after.', b'The model is strong and fast.'))
        before = 'The model is strong and fast.'
        initial_text = self.review().read('main.tex')
        id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': before,
            'left': initial_text[:initial_text.index(before)], 'after': 'The model is reliable and compact.'})['id']
        version = self.review().inspect(id_)['version']
        args = (self.root, '.codex-review/state.json', main, id_, version, 'missing-git',
                str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        first = preview(*args)
        target = json.loads(Path(first['navigation']).read_text(encoding='utf-8'))['targets'][id_]
        raw = main.read_bytes()
        text = self.review().read('main.tex')
        second = text.rindex(before)
        r = self.review()
        self.apply('reassociate_block', {'file':'main.tex','block_id':r.state['edits'][id_]['block_id'],
            'start':second,'end':text.index('\n',second)+1,'source_revision':r.source_digest(text)})
        moved = preview(*args)
        self.assertFalse(moved['reused_pdf'], 'a new exact location must not reuse the old comparison')
        self.assertNotEqual(json.loads(Path(moved['navigation']).read_text(encoding='utf-8'))['targets'][id_]['line'], target['line'])
        self.assertEqual(main.read_bytes(), raw)
        self.assertEqual(self.review().inspect(id_)['version'], version)

    def test_custom_response_container_renders_independent_items_without_state_changes(self):
        path = self.root / 'reply.tex'
        path.write_text(path.read_text(encoding='utf-8').replace(r'\begin{document}',
            '\\newenvironment{answerbox}{\\begingroup\\itshape}{\\par\\endgroup}\n\\begin{document}')
            .replace('Thank you.', '{Previous request.\n\nLast request.\n}\n\\par\n'
                     '\\begin{answerbox}\nFirst response stays.\n\nSecond response stays.\n'
                     '\\begin{equation}x=1.\\end{equation}\nThe revised content is as follows:\n'
                     '\\begingroup\\color{black}\nExcerpt stays.\\par\\endgroup\n\\end{answerbox}')
            .replace(r'\documentclass{article}', r'\documentclass{article}\usepackage{color}'), encoding='utf-8')
        ids = []
        for before, after in [('First response stays.', 'First response changes.'),
                              ('Second response stays.', 'Second response changes.'),
                              (r'\begin{equation}x=1.\end{equation}', r'\begin{equation}x=2.\end{equation}')]:
            ids.append(self.apply('propose', {'file': 'reply.tex', 'kind': 'response',
                                             'before': before, 'after': after})['id'])
        raw = path.read_bytes()
        result = preview(self.root, '.codex-review/state.json', path, ids[0], self.review().inspect(ids[0])['version'],
                         'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertEqual(path.read_bytes(), raw)
        content = '\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for text in ['First response stays.', 'First response changes.', 'Second response stays.', 'Second response changes.']:
            self.assertEqual(content.count(text), 1)
        self.assertTrue(Path(result['pdf']).is_file())

    def test_build_cache_rotates_per_document_and_preserves_last_pdf_on_failure(self):
        import review_pdf
        from unittest.mock import patch
        id_ = self.proposal()
        response = self.apply('propose', {'file': 'reply.tex', 'kind': 'response', 'before': 'Thank you.', 'after': 'We thank the reviewer.'})['id']
        def build(item, file='main.tex', **kwargs):
            version = self.review().inspect(item)['version']
            return preview(self.root, '.codex-review/state.json', self.root / file, item, version, 'missing-git',
                           str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), **kwargs)
        source = {p: p.read_bytes() for p in [self.root / 'main.tex', self.root / 'reply.tex']}
        first = build(id_)
        reply = build(response, 'reply.tex')
        self.assertTrue(Path(first['output']).is_dir(), 'reply compilation preserves the referenced manuscript cache')
        stable = {Path(r[k]): Path(r[k]).read_bytes() for r in [first, reply] for k in ['pdf', 'navigation']}
        stable.update({Path(r['pdf']).with_suffix('.synctex.gz'): Path(r['pdf']).with_suffix('.synctex.gz').read_bytes() for r in [first, reply]})
        parent = Path(first['output']).parent
        with review_pdf.writer_lock_at(parent):
            with self.assertRaisesRegex(ValueError, '另一个审核'):
                build(id_)
        execute = review_pdf.command
        def fail_compiler(args, cwd, log, **kwargs):
            if args[0] == str(BIN / ('latexmk' + EXE)):
                log.with_suffix('.stderr.log').write_text('isolated compiler failure', encoding='utf-8')
                raise ValueError('isolated compiler failure')
            return execute(args, cwd, log)
        with patch.object(review_pdf, 'command', fail_compiler):
            with self.assertRaisesRegex(ValueError, 'isolated compiler failure'):
                build(id_, style={'addedColor': '#008844'})
        failed = [p for p in parent.iterdir() if p.is_dir() and p.name != 'current' and p not in [Path(first['output']), Path(reply['output'])]]
        self.assertEqual(len(failed), 1)
        self.assertTrue((failed[0] / 'compile.stderr.log').is_file())
        temporary = parent / 'current/main-aaaaaaaa.pdf.tmp'
        temporary.write_bytes(b'unpublished PDF fixture')
        unrelated = parent / 'current/author-file.tmp'
        unrelated.write_bytes(b'not a tool publication temporary')
        for p, raw in stable.items():
            self.assertEqual(p.read_bytes(), raw)
        compiler_failure = failed[0]
        replace = review_pdf.os.replace
        def locked_pdf(src, dst):
            if Path(dst) == Path(first['pdf']):
                raise PermissionError('isolated locked PDF')
            return replace(src, dst)
        with patch.object(review_pdf.os, 'replace', locked_pdf):
            with self.assertRaisesRegex(OSError, '发布失败'):
                build(id_, style={'addedColor': '#008844'})
        self.assertFalse(compiler_failure.exists())
        for p, raw in stable.items():
            self.assertEqual(p.read_bytes(), raw, 'failed publication restores navigation and SyncTeX with the old PDF')
        failed = [p for p in parent.iterdir() if p.is_dir() and p.name != 'current' and p not in [Path(first['output']), Path(reply['output'])]]
        self.assertEqual(len(failed), 1)
        updated = build(id_, style={'addedColor': '#008844'})
        self.assertFalse(failed[0].exists())
        self.assertFalse(temporary.exists())
        self.assertTrue(unrelated.exists())
        self.assertFalse(Path(first['output']).exists())
        self.assertTrue(Path(reply['output']).is_dir())
        self.assertTrue(Path(updated['output']).is_dir())
        self.assertEqual(len([p for p in parent.iterdir() if p.is_dir()]), 3, 'one active cache per document plus current')
        self.assertIn('reliable', ' '.join(p.extract_text() for p in PdfReader(updated['pdf']).pages))
        for p, raw in source.items():
            self.assertEqual(p.read_bytes(), raw)

    def test_cache_pruning_preflights_all_targets_and_stops_on_changed_references(self):
        import review_pdf
        import stat
        from unittest.mock import patch
        parent = self.root / '.latex-build/review-diff'
        current = parent / 'current'; current.mkdir(parents=True)
        def cache(name):
            out = parent / name; (out / 'pdf').mkdir(parents=True)
            (out / 'pdf/review.pdf').write_bytes(b'isolated cache')
            (out / 'comparison.json').write_text(json.dumps({'kind': 'full-paper-sentence-review', 'output': str(out), 'document': 'main.tex'}), encoding='utf-8')
            return out
        first, second = cache('1-aaaaaaaa'), cache('2-bbbbbbbb')
        readonly = second / 'pdf/review.pdf'; mode = readonly.stat().st_mode
        readonly.chmod(stat.S_IREAD)
        try:
            with self.assertRaisesRegex(ValueError, '只读'):
                review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
            self.assertTrue(first.exists(), 'complete batch preflight precedes the first deletion')
        finally:
            readonly.chmod(mode)
        is_symlink = Path.is_symlink
        with patch.object(Path, 'is_symlink', lambda p: p == first or is_symlink(p)):
            with self.assertRaisesRegex(ValueError, '链接'):
                review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
        self.assertTrue(first.exists())
        inspect = review_pdf.cache_tree
        changed = False
        def change_cache(path, device):
            nonlocal changed
            result = inspect(path, device)
            if path == first and not changed:
                changed = True
                (first / 'pdf/review.pdf').write_bytes(b'concurrent cache change')
            return result
        with patch.object(review_pdf, 'cache_tree', change_cache):
            with self.assertRaisesRegex(ValueError, '内容已变化'):
                review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
        self.assertTrue(first.exists())
        self.assertTrue(second.exists())
        (self.root / '.git').mkdir()
        with patch.object(review_pdf.subprocess, 'run', return_value=review_pdf.subprocess.CompletedProcess([], 0, b'tracked', b'')):
            with self.assertRaisesRegex(ValueError, 'Git 跟踪'):
                review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
        self.assertTrue(first.exists())
        with patch.object(review_pdf.subprocess, 'run', return_value=review_pdf.subprocess.CompletedProcess([], 1, b'', b'isolated Git failure')):
            with self.assertRaisesRegex(ValueError, 'isolated Git failure'):
                review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
        # Subsequent reference-race fixture is Git-independent, without deleting .git.
        actual_exists = Path.exists
        with patch.object(Path, 'exists', lambda p: False if p == self.root / '.git' else actual_exists(p)):
            actual_delete = review_pdf.shutil.rmtree
            def change_reference(target):
                actual_delete(target)
                (current / 'main-review.json').write_text(json.dumps({'compiled_pdf': str(second / 'pdf/review.pdf')}), encoding='utf-8')
            with patch.object(review_pdf.shutil, 'rmtree', change_reference):
                with self.assertRaisesRegex(ValueError, '引用已变化'):
                    review_pdf.prune_build_cache(self.review(), parent, self.root / 'main.tex')
        self.assertFalse(first.exists())
        self.assertTrue(second.exists(), 'newly referenced generation is never deleted')

    def test_overlay_restores_whole_choice_with_sync_and_warms_without_publishing(self):
        import review_pdf
        from unittest.mock import patch
        options = [{'label': k, 'after': f'The model has property {k}.', 'reason': k} for k in 'ABC']
        item = self.apply('propose', {'file':'main.tex', 'kind':'manuscript',
                          'before':'The model is strong and fast.', 'options':options})['id']
        version = self.review().inspect(item)['version']
        def show(label, **extra):
            return preview(self.root, '.codex-review/state.json', self.root / 'main.tex', item, version, 'unused-git',
                           str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), overlay=True,
                           choices={item:{'version':version,'option':label}}, **extra)
        first = show('A')
        files = [Path(first['pdf']), Path(first['navigation']), Path(first['pdf']).with_suffix('.synctex.gz')]
        snapshot = [p.read_bytes() for p in files]
        second = show('B', warm=lambda: None)
        self.assertFalse(second['reused_pdf'])
        self.assertEqual(snapshot, [p.read_bytes() for p in files])
        third = show('C')
        self.assertFalse(third['reused_pdf'])
        with patch.object(review_pdf, 'command', side_effect=AssertionError('unexpected TeX pass')):
            displayed = [p.read_bytes() for p in files]
            self.assertTrue(show('B', warm=lambda: None)['reused_pdf'])
            self.assertEqual(displayed, [p.read_bytes() for p in files])
            for label, saved in [('B', second), ('C', third), ('A', first)]:
                result = show(label)
                self.assertTrue(result['reused_pdf'])
                self.assertEqual(saved['output'], result['output'])
                nav = json.loads(files[1].read_bytes())
                self.assertEqual(nav['options'][item], label)
                self.assertEqual(Path(nav['compiled_pdf']).read_bytes(), files[0].read_bytes())
                self.assertEqual(Path(nav['compiled_pdf']).with_suffix('.synctex.gz').read_bytes(), files[2].read_bytes())
            self.assertEqual(snapshot, [p.read_bytes() for p in files])
        (Path(second['output']) / 'pdf/review.synctex.gz').write_bytes(b'invalid')
        with patch.object(review_pdf, 'command', side_effect=ValueError('needs rebuild')):
            with self.assertRaisesRegex(ValueError, 'needs rebuild'):
                show('B')
            with self.assertRaisesRegex(ValueError, 'needs rebuild'):
                show('C', style={'addedColor':'#008844'})
        self.assertEqual(snapshot, [p.read_bytes() for p in files])

    def test_selected_B_and_all_options_reuse_one_pdf_with_precise_reverse_metadata(self):
        import review_pdf
        from unittest.mock import patch
        options = [{'label': label, 'after': 'The model is ' + word + '.', 'reason': label}
                   for label, word in zip('ABC', ['reliable', 'compact', 'efficient'])]
        id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model is strong and fast.', 'options': options})['id']
        data = self.review().inspect(id_)
        before = {file: (self.root / file).read_bytes() for file in ['main.tex', 'reply.tex']}
        args = dict(repo=str(self.root), state='.codex-review/state.json', document=str(self.root / 'main.tex'), id_=id_, version=data['version'],
                    git='unused-git', latexdiff=str(BIN / ('latexdiff' + EXE)), latexmk=str(BIN / ('latexmk' + EXE)))
        choices = {id_: {'version': data['version'], 'option': 'B'}}
        selected = preview(**args, choices=choices)
        text = '\n'.join(p.extract_text() for p in PdfReader(selected['pdf']).pages)
        self.assertIn('compact', text); self.assertNotIn('efficient', text)
        self.assertEqual(text.count('Unchanged context before.'), 1)
        multiple = preview(**args, choices=choices, compare_id=id_)
        self.assertEqual(multiple['pdf'], selected['pdf'])
        text = '\n'.join(p.extract_text() for p in PdfReader(multiple['pdf']).pages)
        for word in ['reliable', 'compact', 'efficient']:
            self.assertIn(word, text)
        self.assertEqual(text.count('Unchanged context before.'), 1)
        self.assertEqual(text.count('The model is strong and fast.'), 1)
        nav = json.loads(Path(multiple['navigation']).read_text(encoding='utf-8'))
        self.assertEqual(nav['options'][id_], 'B')
        self.assertEqual(set(nav['option_targets'][id_]), set('ABC'))
        mapped = [item for source in nav['reverse'].values() for item in source['review_lines'].values()]
        self.assertEqual({m['option'] for m in mapped}, set('ABC'))
        self.assertTrue(all(m['id'] == id_ and m['version'] == data['version'] for m in mapped))
        stable = Path(multiple['pdf']).read_bytes()
        request = Path(multiple['pdf']).parent.parent / 'test-selection.json'
        request.write_text(json.dumps({'choices': choices}), encoding='utf-8')
        actual_command = review_pdf.command
        def change_selection(*cmd, **kwargs):
            result = actual_command(*cmd)
            if cmd[0][0] == args['latexmk']:
                request.write_text(json.dumps({'choices': choices, 'changed': True}), encoding='utf-8')
            return result
        with patch.object(review_pdf, 'command', change_selection):
            with self.assertRaisesRegex(ValueError, '变化'):
                preview(**args, choices=choices, request_file=str(request), style={'addedColor': '#008844'})
        self.assertEqual(Path(multiple['pdf']).read_bytes(), stable, 'a superseded generation never publishes over the previous PDF')
        for file, raw in before.items():
            self.assertEqual((self.root / file).read_bytes(), raw)

    def test_display_preferences_and_acceptance_refresh_preserve_source_and_remove_finished_pairs(self):
        first = self.proposal()
        second = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
                                       'before': 'Unchanged context after.', 'after': 'The final context is updated.'})['id']
        main = self.root / 'main.tex'
        first_data, second_data = self.review().inspect(first), self.review().inspect(second)
        style = {'removedColor': '#884400', 'addedColor': '#008844', 'unchangedColor': '#222222',
                 'strikeDeleted': False, 'showLegend': False}
        args = (self.root, '.codex-review/state.json', main, first, first_data['version'], 'missing-git',
                str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        source = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        result = preview(*args, style=style)
        derived = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertIn(r'\definecolor{codexremovedColor}{rgb}{0.533333,0.266667,0.000000}', derived)
        self.assertIn(r'\definecolor{codexaddedColor}{rgb}{0.000000,0.533333,0.266667}', derived)
        self.assertNotIn(r'\sout{##1}', derived)
        self.assertNotIn(r'\textbf{Legend:}', derived)
        self.assertEqual((main.read_bytes(), (self.root / 'reply.tex').read_bytes()), source)
        self.apply('decide', [first], [])
        accepted = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        with self.assertRaisesRegex(ValueError, '候选或原文已经变化'):
            preview(*args, style=style)
        updated = preview(*args, style=style, refresh_accepted=True)
        self.assertEqual(updated['shown_ids'], [second])
        text = ' '.join(page.extract_text() for page in PdfReader(updated['pdf']).pages)
        self.assertNotIn('strong and fast', text)
        self.assertIn('reliable and compact', text)
        self.assertEqual((main.read_bytes(), (self.root / 'reply.tex').read_bytes()), accepted)
        self.apply('decide', [second], [])
        all_accepted = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        finished = preview(self.root, '.codex-review/state.json', main, second, second_data['version'], 'missing-git',
                           str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), style=style, refresh_accepted=True)
        self.assertEqual(finished['shown_ids'], [])
        final_source = (Path(finished['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertNotIn('codexreviewold', final_source)
        self.assertEqual((main.read_bytes(), (self.root / 'reply.tex').read_bytes()), all_accepted)
        self.assertEqual(finished['pdf'], result['pdf'])

    def test_accepted_refresh_after_checkpoint_compaction_keeps_pending_candidate(self):
        from unittest.mock import patch
        from review_checkpoint import compact_automatic
        from source_review import Review, digest
        NativeReview.install_sidecar(self, dict(self.review().state, schema=3))
        def open_review(): return Review(self.root, '.codex-review/state.json', 'unused-git')
        def propose(before, after):
            r = open_review(); source = r.read('main.tex'); start = source.index(before); end = source.index('\n', start) + 1
            changed, block = r.prepare_block({'file':'main.tex', 'kind':'paragraph', 'start':start, 'end':end,
                                               'source_revision':r.source_digest(source)})
            r.persist(changed, digest(r.raw)); r = open_review()
            changed, item = r.propose({'file':'main.tex', 'kind':'manuscript', 'block_id':block['block_id'], 'before':before, 'after':after})
            r.persist(changed, digest(r.raw)); return item['id']
        first = propose('The model is strong and fast.', 'The model is reliable and compact.')
        second = propose('Unchanged context after.', 'The pending context changes.')
        r = open_review(); version = r.inspect(first)['version']
        changed, _ = r.decide([first], [], {first:version}); r.persist(changed, digest(r.raw))
        r = Review(self.root, '.codex-review/state.json', 'unused-git')
        r.backup_status = lambda: {'saved_done':{'commit':'fixture-commit', 'review':{
            'session':r.state['session'], 'accepted':{first:version}, 'sources':{'main.tex':{'blob':'fixture-blob'}}}}}
        r.git = lambda *args: ('fixture-blob' if args[-1].endswith(':main.tex') else 'fixture-commit').encode()
        changed, result = compact_automatic(r)
        self.assertEqual(result['compacted_ids'], [first])
        r.persist(changed, digest(r.raw))
        self.assertTrue(Review(self.root, '.codex-review/state.json', 'unused-git').inspect(first, version)['archived'])
        before = (self.root / 'main.tex').read_bytes(), (self.root / '.codex-review/state.json').read_bytes()
        with patch('review_pdf.prune_build_cache', return_value=[]):
            pdf = preview(self.root, '.codex-review/state.json', self.root / 'main.tex', first, version, 'unused-git',
                          str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), refresh_accepted=True)
        self.assertEqual(pdf['shown_ids'], [second])
        text = ' '.join(page.extract_text() for page in PdfReader(pdf['pdf']).pages)
        self.assertIn('reliable and compact', text)
        self.assertIn('pending context changes', text)
        self.assertEqual(before, ((self.root / 'main.tex').read_bytes(), (self.root / '.codex-review/state.json').read_bytes()))
        stable = Path(pdf['pdf']).read_bytes()
        with patch('review_pdf.prune_build_cache', return_value=[]):
            with self.assertRaisesRegex(ValueError, '候选或原文已经变化'):
                preview(self.root, '.codex-review/state.json', self.root / 'main.tex', first, 'wrong-version', 'unused-git',
                        str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), refresh_accepted=True)
            main = self.root / 'main.tex'
            main.write_text(main.read_text(encoding='utf-8').replace('reliable and compact', 'author edited'), encoding='utf-8')
            with self.assertRaisesRegex(ValueError, '正文已修改'):
                preview(self.root, '.codex-review/state.json', main, first, version, 'unused-git',
                        str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), refresh_accepted=True)
        self.assertEqual(Path(pdf['pdf']).read_bytes(), stable)

    def test_first_abstract_change_does_not_feed_a_paragraph_to_the_template_reader(self):
        main = self.root / 'main.tex'
        # Model the optional argument and non-long first token reader in CAS.
        source = r"""\documentclass{article}
\def\ReadFirst#1{#1}
\RenewDocumentEnvironment{abstract}{o}{\ReadFirst}{\par}
\begin{document}
\begin{abstract}
% Author note
Original opening. Context stays.
\end{abstract}
% 段落计划：保留注释。
Body stays.
\end{document}
"""
        main.write_text(source, encoding='utf-8', newline='')
        self.apply('begin', 'abstract-start', ['main.tex', 'reply.tex'])
        item = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript',
                                      'before': 'Original opening.', 'after': 'Revised opening.'})
        version = self.review().inspect(item['id'])['version']
        result = preview(self.root, '.codex-review/state.json', main, item['id'], version, 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        derived = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertIn('% 段落计划：保留注释。', derived)
        self.assertEqual(main.read_text(encoding='utf-8'), source)
        self.assertEqual(result['shown_ids'], [item['id']])
        text = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for phrase in ('Original', 'Revised', 'Context stays.', 'Body stays.'):
            self.assertIn(phrase, text)

    def test_unprinted_template_content_never_jumps_to_a_neighbouring_item(self):
        main = self.root / 'main.tex'
        source = r"""\documentclass{article}
\renewenvironment{quote}{\setbox0=\vbox\bgroup}{\egroup}
\begin{document}
\begin{quote}
Hidden text.
\end{quote}

Visible text.
\end{document}
"""
        main.write_text(source, encoding='utf-8')
        self.apply('begin', 'hidden-content', ['main.tex', 'reply.tex'])
        for old, new in [('Hidden', 'Suppressed'), ('Visible', 'Printed')]:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        result = preview(self.root, '.codex-review/state.json', main, '1', self.review().inspect('1')['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        nav = json.loads(Path(result['navigation']).read_bytes())
        self.assertEqual(set(nav['targets']), {'2'})
        self.assertIn('SyncTeX', result['warning'])

    def test_overlay_without_synctex_requires_unique_quote_before_viewer_lookup(self):
        main = self.root / 'main.tex'
        main.write_text(r"""\documentclass{article}
\newcommand{\storetext}[1]{\def\delayed{#1}}
\begin{document}
Repeated text.

\storetext{%
First wording. Second wording.
}
\delayed
\end{document}
""", encoding='utf-8')
        self.apply('begin', 'delayed-text', ['main.tex', 'reply.tex'])
        for old, new in [('First wording.', 'Unique sentence.'), ('Second wording.', 'Repeated text.')]:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        result = preview(self.root, '.codex-review/state.json', main, '1', self.review().inspect('1')['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)), overlay=True)
        nav = json.loads(Path(result['navigation']).read_bytes())
        self.assertEqual(nav['targets'], {})
        self.assertEqual(nav['text_targets'], ['1'])
        self.assertEqual(nav['quotes']['1'], 'Unique sentence.')
        self.assertTrue(result['warning'].endswith('：2'))

    def test_template_reader_error_precedes_secondary_unicode_error(self):
        import sys
        from review_pdf import command
        output = ('paper.tex:198: Paragraph ended before \\verbatim@start was complete.\n'
                  'paper.tex:818: LaTeX Error: Unicode character')
        with self.assertRaisesRegex(ValueError, 'paper.tex:198: Paragraph ended before') as caught:
            command([sys.executable, '-c', f'print({output!r}); raise SystemExit(1)'], self.root, self.root / 'failure')
        self.assertNotIn('paper.tex:818', str(caught.exception))

    def test_navigation_uses_emitted_ranges_not_source_comments_or_display_ids(self):
        main = self.root / 'main.tex'
        source = r"""\documentclass{article}
\title{Example}
\author{Author}
\def\ReadFirst#1{#1}
\RenewDocumentEnvironment{quote}{o}{\IfValueT{#1}{\textbf{#1}}\ReadFirst}{\par}
\begin{document}
% TEXSCHOLAR-SYNC-BEGIN 999
\textbf{[1]} Example text.
% TEXSCHOLAR-OPTION X
% TEXSCHOLAR-SYNC-END 999

\begin{quote}[First title]
Opening is short.
\end{quote}
\maketitle

\begin{quote}
% 中文注释不能变为正文
Closing is plain.
\end{quote}
\end{document}
"""
        main.write_text(source, encoding='utf-8', newline='\r\n')
        self.apply('begin', 'external-navigation', ['main.tex', 'reply.tex'])
        for old, new in [('short', 'compact'), ('plain', 'clear')]:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        before = main.read_bytes(), self.review().raw
        result = preview(self.root, '.codex-review/state.json', main, '1', self.review().inspect('1')['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        nav = json.loads(Path(result['navigation']).read_bytes())
        self.assertEqual(set(nav['targets']), {'1', '2'})
        self.assertEqual(nav['option_targets'], {})
        rows = Path(nav['targets']['1']['file']).read_bytes().decode('utf-8').splitlines()
        self.assertEqual([s for s in rows if 'TEXSCHOLAR-' in s],
                         [s for s in source.splitlines() if 'TEXSCHOLAR-' in s])
        self.assertEqual('\n'.join(rows).count('[First title]'), 1)
        for id_, sentence in [('1', 'Opening is short.'), ('2', 'Closing is plain.')]:
            target = nav['targets'][id_]
            entry = nav['reverse'][target['file']]
            line = target['line']
            self.assertIn(r'\mbox{\textbf{[' + id_ + ']}}', rows[line - 1])
            self.assertNotIn(r'\par', rows[line - 1])
            self.assertEqual(entry['lines'][line - 1], source.splitlines().index(sentence) + 1)
            self.assertEqual(entry['review_lines'][str(line)]['id'], id_)
            self.assertNotIn(str(rows.index(r'\textbf{[1]} Example text.') + 1), entry['review_lines'])
        self.assertEqual((main.read_bytes(), self.review().raw), before)

    def test_cas_title_keeps_both_highlight_lists_and_only_the_new_figure_label(self):
        # Like CAS, each highlights environment replaces the saved title box.
        (self.root / 'cas-dc.cls').write_text(r"""\ProvidesClass{cas-dc}
\LoadClass{article}
\newbox\savedhighlights
\newenvironment{highlights}{\global\setbox\savedhighlights=\vbox\bgroup\begin{itemize}}
  {\end{itemize}\egroup}
\renewcommand{\maketitle}{\unvbox\savedhighlights}
""", encoding='utf-8')
        main = self.root / 'main.tex'
        main.write_text(r"""\documentclass{cas-dc}
\usepackage{amsmath,hyperref}
\begin{document}
\begin{highlights}
\item Baseline result.
\end{highlights}
\maketitle

\begin{figure*}
\caption{Initial diagram.}
\label{fig:diagram}
\end{figure*}
\end{document}
""", encoding='utf-8')
        self.apply('begin', 'title-box', ['main.tex', 'reply.tex'])
        for old, new in [('Baseline', 'Updated'), ('Initial', 'Revised')]:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        result = preview(self.root, '.codex-review/state.json', main, '1', self.review().inspect('1')['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        text = ' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertIn('Baseline', text)
        self.assertIn('Updated', text)
        aux = (Path(result['output']) / 'pdf/review.aux').read_text(encoding='utf-8')
        labels = [line for line in aux.splitlines() if line.startswith(r'\newlabel{fig:diagram}')]
        self.assertEqual(len(labels), 1)
        self.assertIn('Revised', labels[0])

    def test_abstract_and_quote_keep_their_wrappers_once_and_compare_only_modified_sentences(self):
        main = self.root / 'main.tex'
        source = (r'\documentclass[twocolumn]{article}' + '\n' +
                  r'\usepackage{amsmath}' + '\n' +
                  r'\renewenvironment{abstract}{\par\noindent\bfseries\textit{Abstract}---}{\par}' + '\n' +
                  r'\begin{document}' + '\n' + r'\begin{abstract}' + '\n' +
                  'Clinical context stays. The model is weak under domain shift. The method overview stays. The outcome stays.\n' +
                  r'\end{abstract}' + '\n' + r'\section{Introduction}' + '\n' +
                  'Main context stays.\n\n' + r'\begin{quote}' + '\n' +
                  'The reply opening stays. The analysis is weak. The reply ending stays.\n' + r'\end{quote}' + '\n' +
                  r'\begin{equation}z=13\label{eq:kept}\end{equation}' + '\n' + r'\end{document}' + '\n')
        main.write_text(source, encoding='utf-8', newline='')
        self.apply('begin', 'prose-containers', ['main.tex', 'reply.tex'])
        for old, new in [('The model is weak under domain shift.', '% 局部逻辑\nThe model is robust under domain shift.'),
                         ('The analysis is weak.', 'The analysis is robust.')]:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        source_bytes, state_bytes = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        data = self.review().inspect('1')
        result = preview(self.root, '.codex-review/state.json', main, '1', data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        derived = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        for wrapper in ('abstract', 'quote'):
            self.assertEqual(derived.count('\\begin{' + wrapper + '}'), 1)
            self.assertEqual(derived.count('\\end{' + wrapper + '}'), 1)
        for context in ['Clinical context stays.', 'The method overview stays.', 'The outcome stays.',
                        'The reply opening stays.', 'The reply ending stays.', 'Main context stays.', r'\label{eq:kept}']:
            self.assertEqual(derived.count(context), 1, context)
        self.assertEqual(derived.count(r'\begin{codexreviewold}'), 2)
        for id_ in ('1', '2'):
            self.assertEqual(derived.count(r'\textbf{[' + id_ + ']}'), 1)
        self.assertNotIn('Environment |', derived)
        self.assertEqual(main.read_bytes(), source_bytes)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state_bytes)
        text = ' '.join(' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages).split())
        self.assertEqual(text.count('Abstract'), 1)
        for context in ['Clinical context stays.', 'The method overview stays.', 'The reply opening stays.']:
            self.assertEqual(text.count(context), 1)
        self.assertIn('weak', text)
        self.assertIn('robust', text)
        print('ABSTRACT_SENTENCE_PDF', result['pdf'])

    def test_incremental_review_reuses_unchanged_regions_and_bibliography_at_personal_scale(self):
        import time
        paragraphs = [f'The model for case {i} is strong.\nContext for case {i} remains unchanged.' for i in range(1, 101)]
        main = self.root / 'main.tex'
        main.write_text('\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n'
                        + '\n\n'.join(paragraphs) + '\n\nFixture citation \\cite{fixture}.\n'
                        + '\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n', encoding='utf-8')
        (self.root / 'refs.bib').write_text('@article{fixture, author={Fixture, Test}, title={Isolated compilation fixture}, journal={Fixture Journal}, year={2026}}\n', encoding='utf-8')
        self.apply('begin', 'incremental', ['main.tex', 'reply.tex'])
        for i in range(1, 101):
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': f'The model for case {i} is strong.',
                                   'after': f'The model for case {i} is reliable.'})
        def build():
            data = self.review().inspect('1')
            before = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
            start = time.perf_counter()
            result = preview(self.root, '.codex-review/state.json', main, '1', data['version'], 'missing-git',
                             str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
            elapsed = time.perf_counter() - start
            self.assertEqual((main.read_bytes(), (self.root / 'reply.tex').read_bytes()), before)
            return result, elapsed
        first, cold = build()
        from unittest.mock import patch
        with patch('review_pdf.command', side_effect=AssertionError('unchanged PDF must not restart diff or TeX')):
            unchanged, unchanged_seconds = build()
        self.assertEqual(unchanged['output'], first['output'])
        self.assertTrue(unchanged['reused_pdf'])
        bibliography = (Path(first['output']) / 'pdf/review.bbl').read_bytes()
        self.apply('propose', {'after': 'The model for case 1 is robust.'}, '1')
        one, one_seconds = build()
        self.assertEqual(one['reused_fragments'], 198)
        self.assertTrue(one['reused_auxiliary'])
        self.assertFalse(Path(first['output']).exists())
        self.assertEqual((Path(one['output']) / 'pdf/review.bbl').read_bytes(), bibliography)
        self.assertNotRegex((Path(one['output']) / 'compile.stdout.log').read_text(encoding='utf-8'), r"applying rule ['\"]bibtex")
        for i in range(2, 7):
            self.apply('propose', {'after': f'The model for case {i} is compact and reliable.'}, str(i))
        five, five_seconds = build()
        self.assertEqual(five['reused_fragments'], 190)
        self.assertFalse(Path(one['output']).exists())
        for result in [five]:
            out = Path(result['output'])
            self.assertEqual((out / 'pdf/review.bbl').read_bytes(), bibliography)
            self.assertNotRegex((out / 'compile.stdout.log').read_text(encoding='utf-8'), r"applying rule ['\"]bibtex")
        text = ' '.join(page.extract_text() for page in PdfReader(five['pdf']).pages)
        self.assertIn('compact and reliable', text)
        self.assertIn('Isolated compilation fixture', text)
        self.assertNotIn('citation [?]', text)
        self.assertEqual(first['pdf'], five['pdf'])
        print('INCREMENTAL_REVIEW_SECONDS', json.dumps({'items': 100, 'cold': cold, 'unchanged': unchanged_seconds, 'update_1': one_seconds,
                                                     'update_5': five_seconds, 'pdf': five['pdf']}))

    def test_missing_disposable_diff_metadata_rebuilds_and_foreign_auxiliary_path_is_refused(self):
        from unittest.mock import patch
        id_ = self.proposal(); data = self.review().inspect(id_)
        args = (self.root, '.codex-review/state.json', self.root / 'main.tex', id_, data['version'], 'missing-git',
                str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        first = preview(*args)
        missing = Path(first['output']) / 'comparison.json'
        is_file = Path.is_file
        # Simulate a disposable cache file being absent without deleting artifacts.
        with patch.object(Path, 'is_file', lambda path: False if path == missing else is_file(path)):
            rebuilt = preview(*args)
        self.assertEqual(rebuilt['reused_fragments'], 0)
        self.assertTrue(rebuilt['reused_auxiliary'])
        self.assertIn('reliable', ' '.join(page.extract_text() for page in PdfReader(rebuilt['pdf']).pages))
        visible = Path(rebuilt['pdf'])
        exists = Path.exists
        with patch.object(Path, 'is_file', lambda path: False if path == visible else is_file(path)), \
             patch.object(Path, 'exists', lambda path: False if path == visible else exists(path)):
            restored = preview(*args)
        self.assertEqual(restored['pdf'], str(visible))
        self.assertFalse(restored['reused_pdf'], 'missing stable PDF is rebuilt without touching the source')
        # A TeX package/font recorded by the compiler is a real render input,
        # even though it is outside the paper snapshot. Do not mutate that file.
        from types import SimpleNamespace
        dependency = Path(next(iter(restored['dependencies'])))
        original_stat = Path.stat
        def changed_dependency(path, *a, **kw):
            stat = original_stat(path, *a, **kw)
            return SimpleNamespace(st_mode=stat.st_mode, st_size=stat.st_size, st_mtime_ns=stat.st_mtime_ns + 1) if path == dependency else stat
        with patch.object(Path, 'stat', changed_dependency):
            dependency_update = preview(*args)
        self.assertFalse(dependency_update['reused_pdf'], 'changed compiler dependency invalidates whole-PDF reuse')
        pdf = Path(rebuilt['pdf']).read_bytes()
        source = (self.root / 'main.tex').read_bytes(), (self.root / 'reply.tex').read_bytes()
        navigation = Path(rebuilt['navigation'])
        metadata = json.loads(navigation.read_text(encoding='utf-8'))
        metadata['compiled_pdf'] = str(self.root / 'foreign-cache/pdf/review.pdf')
        navigation.write_text(json.dumps(metadata), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '越出专用目录'):
            preview(*args)
        self.assertEqual(Path(rebuilt['pdf']).read_bytes(), pdf)
        self.assertEqual(((self.root / 'main.tex').read_bytes(), (self.root / 'reply.tex').read_bytes()), source)

    def test_changed_citations_and_bibliography_are_not_hidden_by_incremental_auxiliary_state(self):
        main = self.root / 'main.tex'
        main.write_text(main.read_text(encoding='utf-8').replace(r'\end{document}',
            'Reference context \\cite{first}.\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}'), encoding='utf-8')
        bib = self.root / 'refs.bib'
        bib.write_text('@article{first,author={Fixture, First},title={First isolated reference},journal={Fixture},year={2026}}\n', encoding='utf-8')
        self.apply('begin', 'bibliography-invalidation', ['main.tex', 'reply.tex'])
        id_ = self.proposal()
        def build():
            data = self.review().inspect(id_)
            return preview(self.root, '.codex-review/state.json', main, id_, data['version'], 'missing-git',
                           str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        first = build()
        before = (Path(first['output']) / 'pdf/review.bbl').read_bytes()
        bib.write_text(bib.read_text(encoding='utf-8') + '@article{second,author={Fixture, Second},title={New isolated reference},journal={Fixture},year={2026}}\n', encoding='utf-8')
        self.apply('propose', {'after': r'The model is reliable and compact~\cite{second}.'}, id_)
        changed = build()
        self.assertTrue(changed['reused_auxiliary'])
        self.assertNotEqual((Path(changed['output']) / 'pdf/review.bbl').read_bytes(), before)
        self.assertIn('New isolated reference', ' '.join(page.extract_text() for page in PdfReader(changed['pdf']).pages))

    def test_positional_multi_sentence_item_repeats_only_changes_with_the_same_question_ids(self):
        main = self.root / 'main.tex'
        paragraph = 'The model is strong. The context remains unchanged. The model is fast.'
        after = 'The model is reliable. The context remains unchanged. The model is efficient.'
        main.write_text('\\documentclass{article}\n\\begin{document}\nOpening context.\n\n' + paragraph
                        + '\n\nEnding context.\n\\end{document}\n', encoding='utf-8')
        (self.root / 'questions.txt').write_text('Please clarify reliability.\nPlease explain efficiency.\n', encoding='utf-8')
        self.apply('begin', 'positional-round', ['main.tex', 'reply.tex'])
        id_ = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': paragraph, 'after': after})['id']
        data = self.review().inspect(id_)
        self.apply('update_questions', id_, data['version'], [
            {'id': 'R1-Q3', 'file': 'questions.txt', 'quote': 'Please clarify reliability.'},
            {'id': 'R4-Q5', 'file': 'questions.txt', 'quote': 'Please explain efficiency.'}])
        before = {p: (self.root / p).read_bytes() for p in ('main.tex', 'reply.tex')}
        result = preview(self.root, '.codex-review/state.json', main, id_, data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        source = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertEqual(source.count(r'\textbf{[' + id_ + ']}'), 2)
        self.assertEqual(source.count(r'\rule{\linewidth}{0.3pt}'), 2)
        self.assertNotIn('[' + id_ + '] Original', source)
        self.assertNotIn('[' + id_ + '] Proposed', source)
        text = ' '.join(' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages).split())
        self.assertIn('R1-Q3, R4-Q5', text)
        self.assertIn('Within paragraph', text)
        self.assertIn(r'\P{} Within paragraph', source)
        self.assertEqual(text.count('The context remains unchanged.'), 1)
        self.assertIn('The model is reliable.', text)
        self.assertEqual({p: (self.root / p).read_bytes() for p in before}, before)
        print('COMPACT_POSITIONAL_PDF', result['pdf'])

    def test_deletions_show_complete_surviving_candidate_and_explicit_empty_result(self):
        main = self.root / 'main.tex'
        text = ('\\documentclass[twocolumn]{article}\n\\title{Isolated review example}\n\\author{Test}\n\\date{}\n'
                '\\begin{document}\n\\maketitle\nOpening stays.\n\n'
                'The model uses an obsolete prior.\n\nRemove this sentence.\n\n'
                'The remaining context stays.\n\\end{document}\n')
        main.write_text(text, encoding='utf-8')
        self.apply('begin', 'deletions-round', ['main.tex', 'reply.tex'])
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'an obsolete prior', 'after': 'a prior'})
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'Remove this sentence.', 'after': ''})
        before, state = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        data = self.review().inspect('1')
        result = preview(self.root, '.codex-review/state.json', main, '1', data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        pdf_text = re.sub(r'(?<=\w)-\s+(?=\w)', '', ' '.join(' '.join(page.extract_text() for page in PdfReader(result['pdf']).pages).split()))
        self.assertIn('The model uses a prior.', pdf_text)
        self.assertIn('Sentence/item deleted. Remaining context continues below.', pdf_text)
        self.assertEqual(pdf_text.count('The remaining context stays.'), 1)
        self.assertEqual(pdf_text.count('Legend:'), 1)
        self.assertLess(pdf_text.index('Isolated review example'), pdf_text.index('Legend:'))
        self.assertLess(pdf_text.index('Legend:'), pdf_text.index('Opening stays.'))
        self.assertEqual(main.read_bytes(), before)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state)
        print('DELETION_PDF', result['pdf'])

    def test_comment_prefixed_replacements_and_addition_labels_in_complete_pdf(self):
        main = self.root / 'main.tex'
        first, second = 'The teacher uses three views.', 'Reliability uses mean probabilities.'
        diagram = self.root / 'diagram.pdf'
        writer = PdfWriter(); writer.add_blank_page(width=72, height=72)
        with diagram.open('wb') as stream:
            writer.write(stream)
        self.assertRaises(UnicodeDecodeError, diagram.read_bytes().decode, 'utf-8')
        main.write_text('\\documentclass[twocolumn]{article}\n\\usepackage{amsmath,graphicx}\n\\begin{document}\nUnique opening context.\n\n'
                        '\\section{Method}\n' + first + ' ' + second + ' Tail stays.\n'
                        '\\begin{equation}z=1\\label{eq:unchanged}\\end{equation}\n\\includegraphics[width=1cm]{diagram.pdf}\nUnique ending context.\n\\end{document}\n', encoding='utf-8')
        self.apply('begin', 'original-unit-round', ['main.tex', 'reply.tex'])
        plan = '% 中文逻辑注释，保留源文件。\n'
        first_id = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': first,
                                         'after': plan + 'The teacher predicts three probability maps.'})['id']
        second_id = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': second,
                                          'after': plan + 'Reliability uses the view mean and entropy.'})['id']
        addition = self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': ' ', 'left': first,
                                         'right': second, 'after': '\n' + plan + 'Before screening, soft targets are used.\n'})['id']
        source, owner = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        data = self.review().inspect(first_id)
        result = preview(self.root, '.codex-review/state.json', main, first_id, data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        tex = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertIn(r'\textbf{[' + first_id + ']}', tex)
        self.assertIn(r'\textbf{[' + second_id + ']}', tex)
        self.assertIn(r'\textbf{[' + addition + ']}', tex)
        self.assertIn('Addition only; no corresponding original text.', tex)
        self.assertNotRegex(tex, r'\[\d+,\d+')
        text = '\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        normalized = ' '.join(text.split())
        self.assertIn(first, normalized)
        self.assertIn(second, normalized)
        self.assertIn('Addition only; no corresponding original text.', normalized)
        self.assertEqual(normalized.count('Tail stays.'), 1)
        self.assertEqual(normalized.count('Unique opening context.'), 1)
        self.assertEqual(tex.count(r'\label{eq:unchanged}'), 1)
        self.assertIn('diagram.pdf', (Path(result['output']) / 'pdf/review.fls').read_text(encoding='utf-8'))
        navigation = json.loads(Path(result['navigation']).read_text(encoding='utf-8'))
        self.assertEqual(set(navigation['targets']), {first_id, second_id, addition})
        self.assertTrue(all(target['file'].endswith('.tex') for target in navigation['targets'].values()))
        self.assertTrue(Path(result['pdf']).with_suffix('.synctex.gz').is_file())
        self.assertIn('reverse', navigation)
        target = navigation['targets'][first_id]
        reverse = navigation['reverse'][target['file']]
        self.assertEqual(Path(reverse['file']), main)
        self.assertGreaterEqual(reverse['lines'][target['line'] - 1], 1)
        self.assertEqual(main.read_bytes(), source)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), owner)
        print('ORIGINAL_UNIT_PDF', result['pdf'])

    def test_complete_paper_sentence_environment_and_id_granularity(self):
        main = self.root / 'main.tex'
        text = r'''\documentclass{article}
\usepackage{amsmath,graphicx,hyperref}
\begin{document}
Unique opening context.

\section{Plain}
Plain anchor stays. The plain model is strong. Plain tail stays.

\section{Adjacent}
The adjacent model is weak.
\begin{equation}E_{\mathrm{adj}}=17\label{eq:adj}\end{equation}
Adjacent tail stays.

\section{Separate}
The separate model is slow.
\begin{equation}G=2\label{eq:changed}\end{equation}
Separate tail stays.

\section{Independent}
The first model is fragile. The second model is large. Independent tail stays.

\section{Protected}
At 1.5 mm, e.g. in Fig. 2, \cite{demo} uses $p=0.05$ and \(z=2.3\). The \textbf{first clause. Still one macro} stays. The protected model is noisy.

\section{Figures}
The figure model is crude.
\begin{figure}[h]\centering\fbox{Unique unchanged diagram}\caption{Unique unchanged caption.}\end{figure}
Figure tail stays.

\begin{equation}L=9\label{eq:last}\end{equation}
Unique ending context.
\begin{thebibliography}{1}
\bibitem{demo} Example reference.
\end{thebibliography}
\end{document}
'''
        main.write_text(text, encoding='utf-8', newline='')
        self.apply('begin', 'granularity-round', ['main.tex', 'reply.tex'])
        replacements = [('strong', 'reliable'), ('weak', 'robust'), ('slow', 'efficient'), ('G=2', 'G=3'),
                        ('fragile', 'highly stable'), ('large', 'compact'), ('noisy', 'precise'), ('crude', 'refined')]
        for old, new in replacements:
            self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': old, 'after': new})
        source_bytes, state_bytes = main.read_bytes(), (self.root / 'reply.tex').read_bytes()
        data = self.review().inspect('1')
        result = preview(self.root, '.codex-review/state.json', main, '1', data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        source = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        for unchanged in ['Plain anchor stays.', 'Plain tail stays.', 'Adjacent tail stays.', 'Separate tail stays.',
                          'Independent tail stays.', 'At 1.5 mm', 'first clause.', 'Figure tail stays.',
                          'Unique opening context.', 'Unique ending context.', 'Unique unchanged caption.',
                          r'\label{eq:adj}', r'\label{eq:last}']:
            self.assertEqual(source.count(unchanged), 1, unchanged)
        for id_ in map(str, range(1, 9)):
            self.assertEqual(source.count(r'\textbf{[' + id_ + ']}'), 1)
            self.assertNotIn('[' + id_ + '] Original', source)
            self.assertNotIn('[' + id_ + '] Proposed', source)
        self.assertNotIn('[5,6]', source)
        self.assertEqual(source.count(r'\begin{equation}'), 4)
        aux = (Path(result['output']) / 'pdf/review.aux').read_text(encoding='utf-8')
        self.assertRegex(aux, r'newlabel\{eq:last\}\{\{3\}')
        self.assertIn(r'\bibcite{demo}{1}', aux)
        pdf_text = '\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        for unchanged in ['Unique opening context.', 'Unique ending context.', 'Unique unchanged diagram', 'Plain anchor stays.']:
            self.assertEqual(pdf_text.count(unchanged), 1)
        self.assertEqual(set(result['shown_ids']), set(map(str, range(1, 9))))
        self.assertEqual(main.read_bytes(), source_bytes)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state_bytes)
        print('GRANULARITY_PDF', result['pdf'])

    def test_one_complete_pdf_keeps_context_and_only_marks_different_words(self):
        main = self.root / 'main.tex'
        main.write_text(main.read_text(encoding='utf-8').replace('The model is strong and fast.',
                        'The first sentence stays. The model is strong and fast. The last sentence stays.'), encoding='utf-8')
        id_ = self.proposal()
        data = self.review().inspect(id_)
        before = (self.root / 'main.tex').read_bytes()
        state = (self.root / 'reply.tex').read_bytes()
        result = preview(self.root, '.codex-review/state.json', self.root / 'main.tex', id_, data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        pdf = Path(result['pdf'])
        text = '\n'.join(page.extract_text() for page in PdfReader(pdf).pages)
        self.assertIn('Unchanged context before.', text)
        self.assertIn('Unchanged context after.', text)
        self.assertEqual(text.count('Unchanged context before.'), 1)
        self.assertEqual(text.count('Unchanged context after.'), 1)
        self.assertEqual(text.count('The first sentence stays.'), 1)
        self.assertEqual(text.count('The last sentence stays.'), 1)
        self.assertLess(text.index('strong'), text.index('reliable'))
        self.assertEqual(text.count('[' + id_ + ']'), 1)
        self.assertIn('strong', text)
        self.assertIn('reliable', text)
        self.assertEqual(len(list(pdf.parent.glob('*.pdf'))), 1)
        source = next((Path(result['output']) / 'source').glob('__codex_inline_review__.tex')).read_text(encoding='utf-8')
        self.assertIn('codexreviewold', source)
        self.assertNotRegex(source, r'\\DIFadd(?:FL)?\{[^{}]*\band\b')
        self.assertEqual((self.root / 'main.tex').read_bytes(), before)
        self.assertEqual((self.root / 'reply.tex').read_bytes(), state)
        self.assertFalse((self.root / '.git').exists())
        print('REVIEW_PDF', pdf)
        import json
        import subprocess
        meta = json.loads(Path(result['navigation']).read_text(encoding='utf-8'))
        target = meta['targets'][id_]
        sync = subprocess.run([str(BIN / ('synctex' + EXE)), 'view', '-i',
                               f"{target['line']}:0:{target['file']}", '-o', meta['compiled_pdf']], capture_output=True)
        self.assertEqual(sync.returncode, 0, sync.stderr.decode('utf-8', errors='replace'))
        self.assertRegex(sync.stdout.decode('utf-8'), r'Page:[1-9][0-9]*')
        from unittest.mock import patch
        import review_pdf
        old_pdf = pdf.read_bytes()
        original_command = review_pdf.command
        def compile_failure(args, cwd, log, **kwargs):
            if Path(args[0]).name.startswith('latexmk'):
                raise ValueError('isolated compile failure')
            return original_command(args, cwd, log)
        # A changed source must reach the compiler; identical inputs now reuse
        # the verified successful PDF instead of starting TeX again.
        (self.root / 'main.tex').write_bytes(before + b'\n% Changed isolated source for compile-failure coverage.\n')
        with patch.object(review_pdf, 'command', compile_failure):
            with self.assertRaisesRegex(ValueError, 'isolated compile failure'):
                preview(self.root, '.codex-review/state.json', self.root / 'main.tex', id_, data['version'], 'missing-git',
                        str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertEqual(pdf.read_bytes(), old_pdf)
        again = preview(self.root, '.codex-review/state.json', self.root / 'main.tex', id_, data['version'], 'missing-git',
                        str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertEqual(again['pdf'], str(pdf), 'subsequent generation updates the same viewer artifact')

    def test_sentence_boundaries_preserve_tex_math_and_abbreviations(self):
        text = r'Fig. 2 uses $x=1.5$. The model uses \textbf{a feature. Another feature}. It works.'
        self.assertEqual(len(sentences(text)), 3)
        self.assertEqual(''.join(sentences(text)), text)
        pairs = list(sentence_changes('First old sentence. Second old sentence.', 'First new sentence. Second new sentence.'))
        self.assertEqual(len(pairs), 2)

    def test_graphicx_hyperref_preamble_does_not_require_figure_markup_packages(self):
        main = self.root / 'main.tex'
        main.write_text(main.read_text(encoding='utf-8').replace(r'\documentclass{article}',
                        '\\documentclass{article}\n\\usepackage{graphicx}\n\\usepackage{hyperref}'), encoding='utf-8')
        id_ = self.proposal()
        data = self.review().inspect(id_)
        result = preview(self.root, '.codex-review/state.json', main, id_, data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertTrue(Path(result['pdf']).is_file())
        source = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertNotIn(r'\RequirePackage{settobox}', source)

    def test_independent_reply_changes_are_not_included_in_manuscript_pdf(self):
        id_ = self.proposal()
        self.apply('propose', {'file': 'reply.tex', 'kind': 'response', 'before': 'Thank you.',
                              'after': r'Thank you. \undefinedReplyTemplateMacro{reply only}'})
        data = self.review().inspect(id_)
        result = preview(self.root, '.codex-review/state.json', self.root / 'main.tex', id_, data['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertEqual(result['shown_ids'], ['1'])

    def test_review_pdf_keeps_accent_arguments_intact_in_display_math(self):
        main = self.root / 'main.tex'
        before = r'L=\frac{1}{K}\sum_{k=1}^{K}\left\|P_c^k-\operatorname{sg}(\bar{P}_c)\right\|_1,'
        after = (r'L=\frac1K\sum_{k=1}^K' + '\n'
                 + r'\big\langle |P_{c,v}^k-\operatorname{sg}(\bar P_{c,v})|\big\rangle_v.')
        main.write_text('\n'.join((r'\documentclass{article}', r'\usepackage{amsmath}', r'\begin{document}',
                                  r'\begin{equation}', before, r'\label{eq:accent}', r'\end{equation}',
                                  'Unchanged text after the equation.', r'\end{document}')), encoding='utf-8')
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': before, 'after': after})
        saved_source = main.read_bytes()
        state_path = self.root / 'reply.tex'
        saved_state = state_path.read_bytes()
        result = preview(self.root, '.codex-review/state.json', main, '1', self.review().inspect('1')['version'], 'missing-git',
                         str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        self.assertEqual(result['shown_ids'], ['1'])
        self.assertTrue(PdfReader(result['pdf']).pages)
        derived = (Path(result['output']) / 'source/__codex_inline_review__.tex').read_text(encoding='utf-8')
        self.assertIn(r'\bar{P}_c', derived)
        self.assertIn(r'\bar P_{c,v}', derived)
        self.assertEqual(main.read_bytes(), saved_source)
        self.assertEqual(state_path.read_bytes(), saved_state)

    def test_equation_numbers_and_unchanged_sections_are_not_duplicated(self):
        main = self.root / 'main.tex'
        main.write_text('\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n'
                        '\\section{Method}\nBefore the equation.\n\n\\begin{equation}x=1\\label{first}\\end{equation}\n\n'
                        '\\begin{equation}y=2\\label{second}\\end{equation}\n\nAfter both equations.\n\\end{document}\n', encoding='utf-8')
        self.apply('propose', {'file': 'main.tex', 'kind': 'manuscript', 'before': 'x=1', 'after': 'x=3', 'deferred': True})
        data = self.review().inspect('1')
        result = preview(self.root, '.codex-review/state.json', main, '1', data['version'], 'missing-git', str(BIN / ('latexdiff' + EXE)), str(BIN / ('latexmk' + EXE)))
        aux = (Path(result['output']) / 'pdf/review.aux').read_text(encoding='utf-8')
        self.assertRegex(aux, r'newlabel\{second\}\{\{2\}')
        text = '\n'.join(page.extract_text() for page in PdfReader(result['pdf']).pages)
        self.assertEqual(text.count('Method'), 1)
        self.assertIn('After both equations.', text)
        self.assertEqual(text.count('Before the equation.'), 1)
        self.assertEqual(text.count('After both equations.'), 1)


if __name__ == '__main__':
    unittest.main()
