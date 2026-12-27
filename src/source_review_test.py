"""Native Git correctness fixtures. Artifacts are deliberately retained, never cleaned."""
import source_review as m
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
import uuid

HERE = Path(__file__).resolve().parent
GIT = os.environ.get("SOURCE_REVIEW_GIT", "git")
ROOT = Path(os.environ.get("SOURCE_REVIEW_FIXTURES", str(Path.cwd() / "source-review-validation"))) / uuid.uuid4().hex
ROOT.mkdir(parents=True)


class Flow(unittest.TestCase):
    def test_feedback_purposes_persist_and_reject_unknown_values(self):
        id_ = self.edit('main.tex', 'The model improves performance.', 'The model reliably improves performance.', deferred=True)
        review = self.review()
        version = review.state['edits'][id_]['versions'][-1]
        base = {'id':id_, 'version':version, 'side':'original', 'start':0, 'end':0, 'quote':'', 'text':'作者意见'}
        for purpose in ('revision', 'skill', 'personal', 'paper_requirements', 'paper_background', 'discussion'):
            self.runop('feedback', {**base, 'purpose':purpose})
        self.runop('feedback', base)
        review = self.review()
        self.assertEqual([n['purpose'] for n in review.state['edits'][id_]['requests']],
                         ['revision', 'skill', 'personal', 'paper_requirements', 'paper_background', 'discussion', 'revision'])
        before = review.raw
        with self.assertRaisesRegex(m.Conflict, 'Unknown feedback purpose'):
            self.runop('feedback', {**base, 'purpose':'unknown'})
        self.assertEqual(self.review().raw, before)
        note = review.state['edits'][id_]['requests'][0]
        with self.assertRaisesRegex(m.Conflict, 'purpose changed concurrently'):
            self.runop('feedback', {**base, 'request_id':note['id'], 'previous_text':note['text'],
                                    'previous_purpose':'personal', 'purpose':'discussion'})
        self.assertEqual(self.review().raw, before)

    def test_feedback_batch_is_atomic_and_preserves_existing_notes_and_sources(self):
        first = self.edit('main.tex', 'The model improves performance.', 'The model reliably improves performance.', deferred=True)
        second = self.edit('reply.tex', 'Thank you for the comment.', 'Thank you for this helpful comment.', deferred=True)
        review = self.review()
        ids = [first, second]
        items = [{'id': id_, 'version': review.state['edits'][id_]['versions'][-1]} for id_ in ids]
        before = review.raw
        original = {file: m.body(self.read(file)) for file in ('main.tex', 'reply.tex')}
        spec = {'session': review.state['session'], 'items': items, 'text': '共同要求'}
        for bad in [{**spec, 'session':'old'}, {**spec, 'items':[items[0], {**items[1], 'version':'stale'}]},
                    {**spec, 'items':[items[0], items[0]]}]:
            with self.assertRaises(m.Conflict): self.runop('feedback_batch', bad)
            self.assertEqual(self.review().raw, before)
        result = self.runop('feedback_batch', spec)
        self.assertEqual([item['id'] for item in result['items']], ids)
        for id_ in ids:
            self.assertEqual([note['text'] for note in self.review().state['edits'][id_]['requests']], ['共同要求'])
        self.assertEqual({file:m.body(self.read(file)) for file in original}, original)
        self.check_index()

    def test_revision_intent_and_tradeoffs_are_metadata_only(self):
        source = self.read('main.tex')
        intent = {'goal': '限定性能结论', 'preserve': '效率句和实验数值保持原样'}
        options = [{'label': label, 'after': text, 'summary': label + ' 的具体取舍', 'reason': '保留已证实的事实'}
                   for label, text in zip('ABC', ['The model may improve performance.',
                       'The model improves measured performance.', 'The model improves performance on this task.'])]
        spec = {'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model improves performance.',
                'intent': intent, 'options': options}
        id_ = self.runop('propose_options', spec)['id']
        data = self.review().inspect(id_)
        self.assertEqual(data['intent'], intent)
        self.assertEqual(data['options'][1]['summary'], options[1]['summary'])
        self.assertEqual(data['options'][0]['scope']['new_sentences'], 1)
        self.assertEqual(self.read('main.tex'), source)
        for bad in [{'goal': '', 'preserve': 'keep'}, {'goal': 'goal'}, 'wrong']:
            with self.assertRaises(m.Conflict): m.Review.validate_options({**spec, 'intent': bad})
        with self.assertRaises(m.Conflict):
            m.Review.validate_options({**spec, 'options': [{**options[0], 'summary': ''}]})
        self.check_index()

    def test_state_only_saves_are_atomic_without_interrupted_intent(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        review = self.review()
        original = self.read('main.tex')
        from review_host_test_support import fixture_operation
        updated, result = fixture_operation(review,'propose',{'file': 'main.tex', 'kind': 'manuscript', 'before': 'The model improves performance.',
                                          'after': 'The model improves measured performance.', 'deferred': True})
        self.assertEqual(updated, {})
        before = review.state_path.read_bytes()
        with patch.object(m.Review, 'write', side_effect=PermissionError('state file busy')):
            with self.assertRaisesRegex(PermissionError, 'state file busy'): review.persist(updated, m.digest(review.raw))
        self.assertEqual(review.state_path.read_bytes(), before)
        self.assertFalse(self.review().interrupted)
        with patch.object(m.Review, 'write', wraps=m.Review.write) as write:
            review.persist(updated, m.digest(review.raw))
            self.assertEqual(write.call_count, 1)
        fresh = self.review()
        self.assertNotIn('transaction', fresh.state)
        self.assertIn(result['id'], fresh.state['edits'])
        self.assertEqual(self.read('main.tex'), original)
        self.check_index()

    def test_edit_feedback(self):
        id_ = self.edit('main.tex', 'The model improves performance.', 'The model reliably improves performance.', deferred=True)
        data = self.review().inspect(id_)
        spec = {'id': id_, 'version': data['version'], 'side': 'candidate', 'start': 10, 'end': 18,
                'quote': data['candidate'][10:18], 'text': '错误输入'}
        request = self.runop('feedback', spec)['request']
        source = self.read('main.tex')
        versions = list(self.review().state['edits'][id_]['versions'])
        update = {**spec, 'request_id': request['id'], 'previous_text': request['text'], 'text': '正确的返修要求'}
        self.runop('feedback', update)
        current = self.review().state['edits'][id_]
        self.assertEqual(current['requests'], [{**request, 'text': update['text']}])
        self.assertEqual(current['versions'], versions)
        self.assertEqual(self.read('main.tex'), source)
        before = self.review().raw
        for bad in [update, {**update, 'previous_text': update['text'], 'quote': 'wrong'},
                    {**update, 'previous_text': update['text'], 'text': ' '},
                    {**update, 'previous_text': update['text'], 'version': 'stale'}]:
            with self.assertRaises(m.Conflict): self.runop('feedback', bad)
            self.assertEqual(self.review().raw, before)
        self.check_index()

    def test_question_and_translation_feedback_snapshots(self):
        id_ = self.edit('main.tex', 'The model improves performance.', 'The model reliably improves performance.', deferred=True)
        data = self.review().inspect(id_)
        question = {'id': 'R1-Q1', 'file': 'reply.tex', 'quote': 'Thank you for the comment.'}
        self.runop('update_questions', id_, data['version'], [question], True)
        source = self.read('main.tex')
        contexts = [
            {'kind': 'translation', 'source_side': 'original', 'source': data['original'], 'text': '模型提高性能。', 'provider': 'bing'},
            {'kind': 'translation', 'source_side': 'candidate', 'source': data['candidate'], 'text': '模型可靠地提高性能。', 'provider': 'bing'},
            {'kind': 'translation', 'source_side': 'candidate', 'source': data['candidate'], 'source_excerpt': 'reliably improves',
             'source_start': data['candidate'].index('reliably improves'), 'source_end': data['candidate'].index('reliably improves') + len('reliably improves'), 'text': '可靠地提高', 'provider': 'bing', 'review_question': question},
            {'kind': 'question', 'source_side': 'question', 'source': question['quote'], 'text': question['quote'], 'question': question},
            {'kind': 'translation', 'source_side': 'question', 'source': question['quote'], 'text': '感谢您的意见。', 'provider': 'bing', 'question': question},
        ]
        for ctx in contexts:
            ctx.update(start=0, end=2, quote=ctx['text'][:2])
            side = 'candidate' if ctx['source_side'] == 'candidate' else 'original'
            anchor = data[side]
            spec = {'id': id_, 'version': data['version'], 'side': side, 'start': 0, 'end': len(anchor), 'quote': anchor,
                    'text': '请按选区明确说明。', 'display_context': ctx}
            request = self.runop('feedback', spec)['request']
            self.assertEqual(request['display_context'], ctx)
            update = {**spec, 'request_id': request['id'], 'previous_text': request['text'], 'text': '调整后的要求'}
            self.runop('feedback', update)
            before = self.review().raw
            for bad in [{**spec, 'display_context': {**ctx, 'quote': 'wrong'}},
                        {**spec, 'display_context': {**ctx, 'source': 'changed'}},
                        {**spec, 'display_context': {**ctx, 'source_excerpt': 'not present'}},
                        {**spec, 'display_context': {**ctx, 'review_question': {**question, 'quote': 'stale'}}},
                        {**spec, 'version': 'stale'}, update]:
                with self.assertRaises(m.Conflict): self.runop('feedback', bad)
                self.assertEqual(self.review().raw, before)
        self.assertEqual(self.read('main.tex'), source)
        self.assertEqual(self.review().state['edits'][id_]['versions'], [data['version']])
        self.check_index()

    def setUp(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        host_patch = patch('review_host_client.HostSession', FakeHostSession)
        host_patch.start(); self.addCleanup(host_patch.stop)
        self.root = ROOT / self._testMethodName
        self.root.mkdir()
        self.env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
        self.g("init", "-b", "master")
        self.g("config", "user.name", "Isolated review fixture")
        self.g("config", "user.email", "fixture@localhost")
        self.g("config", "core.autocrlf", "false")
        self.write("main.tex", "\\documentclass{article}\n\\begin{document}\nThe model improves performance.\nIt remains efficient.\n\n\\input{section}\n\\end{document}\n")
        self.write("section.tex", "\\section{Method}\nThe estimator is robust.\nA value of 0.05 is used, e.g., for $p<0.05$.\n")
        self.write("reply.tex", "% CODEX-REVIEW-STATE-BEGIN\n% 保留作者的意见映射和中文注释。\n% CODEX-REVIEW-NEXT manuscript=1 response=a\n% CODEX-REVIEW-STATE-END\n\\documentclass{article}\n\\begin{document}\nThank you for the comment.\nThe explanation is complete.\n\\end{document}\n")
        self.write("other.txt", "original\n")
        self.g("add", ".")
        self.g("commit", "-m", "submitted fixture")
        self.submitted = self.g("rev-parse", "HEAD").strip()
        self.write("other.txt", "staged author content\n")
        self.g("add", "other.txt")
        self.write("other.txt", "unstaged author content\n")
        self.index = (self.root / ".git/index").read_bytes()
        self.runop("begin", "round-1", ["main.tex", "section.tex", "reply.tex"])

    def g(self, *args):
        p = subprocess.run([GIT, "-C", str(self.root), *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.env)
        self.assertEqual(p.returncode, 0, p.stderr.decode("utf-8", "replace"))
        return p.stdout.decode("utf-8")

    def write(self, rel, text):
        (self.root / rel).write_bytes(text.encode("utf-8"))

    def read(self, rel):
        return (self.root / rel).read_bytes().decode("utf-8-sig")

    def review(self):
        return m.Review(self.root, '.codex-review/state.json', GIT, initialize=True)

    def runop(self, op, *args):
        r = self.review()
        from review_host_test_support import fixture_operation
        updates, result = fixture_operation(r, op, *args)
        r.persist(updates, m.digest(r.raw))
        return result

    def edit(self, rel, before, after, **kwargs):
        return self.runop("propose", {"file": rel, "kind": "response" if rel == "reply.tex" else "manuscript",
                                      "before": before, "after": after, **kwargs})["id"]

    def check_index(self):
        self.assertEqual((self.root / ".git/index").read_bytes(), self.index)
        self.assertEqual(self.read("other.txt"), "unstaged author content\n")

    def test_inline_proposal_waits_for_acceptance_and_marks_only_changed_words(self):
        before = self.read("main.tex")
        id_ = self.edit("main.tex", "The model improves performance.", "The model may improve performance.", deferred=True)
        self.assertEqual(self.read("main.tex"), before)
        data = self.review().inspect(id_, source=True)
        self.assertEqual(data["source"]["side"], "original")
        self.assertEqual(data["source"]["text"][data["source"]["start"]:data["source"]["end"]], data["original"])
        for change in data["changes"]:
            self.assertNotIn("performance", data["original"][change["old_start"]:change["old_end"]])
            self.assertNotIn("performance", data["candidate"][change["new_start"]:change["new_end"]])
        self.runop("decide", [id_], [])
        self.assertIn("The model may improve performance.", self.read("main.tex"))
        self.assertEqual(self.review().status()["edits"][id_]["status"], "accepted")
        self.check_index()

    def test_inline_feedback_rework_retains_original_and_number_until_acceptance(self):
        original = self.read("reply.tex")
        id_ = self.edit("reply.tex", "The explanation is complete.", "The explanation is clearer.", deferred=True)
        self.assertEqual(m.body(self.read("reply.tex")), m.body(original))
        data = self.review().inspect(id_, source=True)
        self.runop("feedback", {"id": id_, "version": data["version"], "side": "original",
                               "start": 4, "end": 15, "quote": "explanation", "text": "只改这个词，保留其余原文。"})
        request = self.review().status()["edits"][id_]["requests"][0]
        self.runop("propose", {"after": "The rationale is complete.", "resolve_requests": [request["id"]]}, id_)
        updated = self.review().inspect(id_, source=True)
        self.assertEqual(updated["original"], "The explanation is complete.")
        self.assertEqual(updated["edit"]["status"], "rework")
        self.assertEqual(updated["edit"]["requests"][0]["status"], "addressed-pending-review")
        self.assertEqual(m.body(self.read("reply.tex")), m.body(original))
        self.runop("decide", [id_], [])
        self.assertIn("The rationale is complete.", self.read("reply.tex"))
        self.check_index()

    def test_inline_overlap_and_manual_edits_remain_protected(self):
        id_ = self.edit("main.tex", "The model improves performance.", "The model improves robustness.", deferred=True)
        with self.assertRaises(m.Conflict):
            self.edit("main.tex", "improves performance", "can improve performance", deferred=True)
        self.write("main.tex", self.read("main.tex").replace("The model improves performance.", "Author replaced this sentence."))
        with self.assertRaises(m.Conflict):
            self.runop("decide", [id_], [])
        self.assertIn("Author replaced this sentence.", self.read("main.tex"))
        self.check_index()

    def register_line(self, text):
        from review_host_test_support import fixture_block
        review = self.review()
        key, _, _ = fixture_block(review, {'file':'main.tex','before':text})
        review.persist({},m.digest(review.raw))
        return key

    def test_cli_new_proposals_default_to_inline_without_changing_source(self):
        block = self.register_line('It remains efficient.')
        before = self.read("main.tex")
        review = self.review()
        command = [sys.executable, "-X", "utf8", str(HERE / "source_review.py"), "--repo", str(self.root),
                   "--state", ".codex-review/state.json", "--git", GIT, "--apply", "--expect", m.digest(review.raw), "propose-options"]
        result = subprocess.run(command, input=json.dumps({"block_id":block,"file": "main.tex", "kind": "manuscript",
                                "before": "It remains efficient.", "options": [{"label":"A","after":"It remains efficient in this setting.","reason":"隔离样例"}], "fewer_options_reason":"隔离测试仅检查一个选项的正文保护"}).encode("utf-8"),
                                capture_output=True, env=self.env)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.read("main.tex"), before)
        self.assertTrue(self.review().status()["edits"]["1"]["deferred"])

    def test_cross_file_partial_accept_reject_rework(self):
        self.assertEqual(self.edit("main.tex", "The model improves performance.", "The model may improve performance."), "1")
        self.assertEqual(self.edit("section.tex", "The estimator is robust.", "The estimator can be robust."), "2")
        self.assertEqual(self.edit("main.tex", "It remains efficient.", "It uses a compact representation."), "3")
        self.assertEqual(self.edit("reply.tex", "Thank you for the comment.", "Thank you for this helpful suggestion.", deps=["1", "2"]), "a")
        self.assertEqual(self.edit("reply.tex", "The explanation is complete.", "The concern is fully resolved."), "b")
        self.runop("decide", ["1", "3"], ["b"])
        self.runop("propose", {"after": "The estimator is robust under the evaluated conditions."}, "2")
        s = self.review().status()
        self.assertEqual({k: e["status"] for k, e in s["edits"].items()}, {"1": "accepted", "2": "rework", "3": "accepted", "a": "pending", "b": "rejected"})
        self.assertEqual(s["edits"]["a"]["freshness"], "needs-recheck")
        self.assertEqual(self.review().payload(s["edits"]["2"])["before"], "The estimator is robust.")
        self.assertIn("The explanation is complete.", self.read("reply.tex"))
        acc = self.review().contents(s["accepted"], "section.tex")
        self.assertIn("The estimator is robust.", acc)
        self.assertNotIn("under the evaluated", acc)
        self.check_index()

    def test_commit_format_and_restart_do_not_accept(self):
        self.edit("main.tex", "The model improves performance.", "The model can improve performance.")
        base = self.review().state["rounds"][0]["baseline"]
        self.g("add", "main.tex", "reply.tex")
        self.g("commit", "-m", "candidate prose checkpoint")
        self.write("main.tex", self.read("main.tex").replace("\\input{section}", "  \\input{section}"))
        self.g("add", "main.tex")
        self.g("commit", "-m", "indentation only")
        # New process recovery, independent of module instance or HEAD.
        p = subprocess.run([sys.executable, "-X", "utf8", str(HERE / "source_review.py"), "--repo", str(self.root),
                            "--state", ".codex-review/state.json", "--git", GIT, "status"], capture_output=True, env=self.env)
        self.assertEqual(p.returncode, 0, p.stderr)
        s = json.loads(p.stdout)
        self.assertEqual(s["rounds"][0]["baseline"], base)
        self.assertNotEqual(self.g("rev-parse", "HEAD").strip(), base)
        self.assertEqual(s["edits"]["1"]["status"], "pending")
        self.assertTrue(s["edits"]["1"]["source_match"])
        card = self.review().inspect("1")
        self.assertEqual(card["original"], "The model improves performance.")
        self.assertEqual(card["candidate"], "The model can improve performance.")
        self.runop("decide", [], ["1"])
        self.assertIn("  \\input{section}", self.read("main.tex"))

    def test_new_round_protects_unpublished_results_and_keeps_pending_work(self):
        self.edit("main.tex", "The model improves performance.", "The model may improve performance.")
        self.edit("section.tex", "The estimator is robust.", "The estimator can be robust.")
        self.runop("decide", ["1"], [])
        with self.assertRaisesRegex(m.Conflict,'提交与推送'):
            self.runop("begin", "round-2", ["main.tex", "section.tex", "reply.tex"], None)
        self.assertIn("The model may improve performance.", self.read("main.tex"))
        self.assertEqual(self.review().state["edits"]["2"]["status"], "pending")
        self.assertEqual(self.review().state["next"], [3, 1])
        self.check_index()

    def test_author_edits_line_drift_and_partial_staging_survive(self):
        self.edit("section.tex", "The estimator is robust.", "The estimator can be robust.")
        self.g("add", "section.tex")
        staged = self.g("show", ":section.tex")
        self.index = (self.root / ".git/index").read_bytes()
        self.write("section.tex", "% Author note\n" * 20 + self.read("section.tex") + "% manual addition\n")
        self.runop("decide", [], ["1"])
        self.assertTrue(self.read("section.tex").startswith("% Author note\n" * 20))
        self.assertTrue(self.read("section.tex").endswith("% manual addition\n"))
        self.assertEqual(self.g("show", ":section.tex"), staged)
        self.check_index()

    def test_overlapping_manual_edit_stops_without_overwrite(self):
        self.edit("section.tex", "The estimator is robust.", "The estimator can be robust.")
        self.write("section.tex", self.read("section.tex").replace("is robust", "may be reliable"))
        raw = (self.root / "section.tex").read_bytes()
        state = (self.root / "reply.tex").read_bytes()
        with self.assertRaises(m.Conflict):
            self.runop("decide", ["1"], [])
        self.assertEqual((self.root / "section.tex").read_bytes(), raw)
        self.assertEqual((self.root / "reply.tex").read_bytes(), state)
        self.assertFalse(self.review().status()["edits"]["1"]["source_match"])
        self.check_index()

    def test_overlap_and_ambiguous_text_are_rejected(self):
        self.edit("main.tex", "The model improves performance.", "The model may improve performance.")
        with self.assertRaises(m.Conflict):
            self.edit("main.tex", "improves", "could improve")
        self.write("section.tex", "Repeat.\nRepeat.\n")
        with self.assertRaises(m.Conflict):
            self.edit("section.tex", "Repeat.", "Different.")
        self.check_index()

    def test_insert_delete_bom_crlf_and_unicode_preserved(self):
        raw = (b"\xef\xbb\xbf" + "\\section{Method}\r\n测试文字。\r\nKeep this.\r\n".encode("utf-8"))
        (self.root / "section.tex").write_bytes(raw)
        self.runop("begin", "round-2", ["main.tex", "section.tex", "reply.tex"], None)
        self.edit("section.tex", "测试文字。", "中文新文字。")
        self.runop("decide", [], ["1"])
        self.assertEqual((self.root / "section.tex").read_bytes(), raw)
        self.edit("section.tex", "", "Added sentence.\r\n", left="测试文字。\r\n", right="Keep this.")
        self.runop("decide", [], ["2"])
        self.assertEqual((self.root / "section.tex").read_bytes(), raw)
        self.edit("section.tex", "Keep this.", "")
        self.runop("decide", [], ["3"])
        self.assertEqual((self.root / "section.tex").read_bytes(), raw)
        self.edit("section.tex", "", "Added sentence.\r\n", left="测试文字。\r\n", right="Keep this.")
        self.runop("decide", ["4"], [])
        self.edit("section.tex", "Keep this.", "")
        self.runop("decide", ["5"], [])
        self.assertIn("Added sentence.", self.review().contents(self.review().state["accepted"], "section.tex"))
        self.assertNotIn("Keep this.", self.review().contents(self.review().state["accepted"], "section.tex"))
        self.check_index()

    def test_main_owner_and_single_counter_survive_recovery(self):
        # Separate no-response project; the former response file is outside its scope.
        root = self.root / "no-response"
        root.mkdir()
        subprocess.run([GIT, "-C", str(root), "init", "-b", "master"], check=True, capture_output=True, env=self.env)
        text = "% CODEX-RULES-BEGIN\n% 作者约定。\n% CODEX-RULES-END\n% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-NEXT manuscript=1 response=z\n% CODEX-REVIEW-STATE-END\n\\documentclass{article}\n\\begin{document}\nAn original sentence.\n\\end{document}\n"
        (root / "article.tex").write_bytes(text.encode("utf-8"))
        from review_host_test_support import fixture_operation
        r = m.Review(root, ".codex-review/state.json", GIT, initialize=True)
        updates, _ = r.begin("first", ["article.tex"])
        r.persist(updates, m.digest(r.raw))
        r = m.Review(root, ".codex-review/state.json", GIT, initialize=True)
        updates, result = fixture_operation(r,'propose',{"file": "article.tex", "kind": "manuscript", "before": "An original sentence.", "after": "A proposed sentence."})
        r.persist(updates, m.digest(r.raw))
        r = m.Review(root, ".codex-review/state.json", GIT, initialize=True)
        updates, _ = fixture_operation(r,'decide',['1'],[])
        r.persist(updates, m.digest(r.raw))
        r = m.Review(root, ".codex-review/state.json", GIT, initialize=True)
        self.assertEqual(r.state["next"], [2, 1])
        self.assertEqual(r.state["edits"]["1"]["status"], "accepted")
        self.assertEqual(json.loads(r.raw)['next'], [2,1])
        self.assertIn("% 作者约定。", (root / 'article.tex').read_text(encoding='utf-8'))
        self.assertEqual(m.letters(26), "z")
        self.assertEqual(m.letters(27), "aa")
        # A user-maintained counter that would reuse an issued ID blocks mutation.
        r.state['next'][0] = 1
        r.state_path.write_bytes(r.state_bytes())
        with self.assertRaises(m.Conflict):
            m.Review(root, '.codex-review/state.json', GIT)

    def test_anchored_feedback_is_durable_and_not_a_rewrite(self):
        self.edit("section.tex", "The estimator is robust.", "The estimator can be robust.")
        r = self.review()
        info = r.inspect("1")
        original = (self.root / "section.tex").read_bytes()
        quote = "can be robust"
        start = info["candidate"].index(quote)
        result = self.runop("feedback", {"id":"1", "version":info["version"], "side":"candidate", "start":start,
                            "end":start+len(quote), "quote":quote, "text":"语气弱一点，保留公式。🙂\n不要改 % CODEX-REVIEW-STATE-BEGIN 或 % CODEX-REVIEW-STATE-END。"})
        self.assertFalse(result["rewritten"])
        self.assertEqual((self.root / "section.tex").read_bytes(), original)
        state = self.review().state
        note = state["edits"]["1"]["requests"][0]
        self.assertEqual(note["quote"], quote)
        self.assertEqual(note["status"], "open")
        self.assertEqual(state["edits"]["1"]["status"], "rework")
        self.assertEqual(state["next"], [2, 1])
        self.runop("propose", {"after":"The estimator is robust under the evaluated conditions.","resolve_requests":[note["id"]]}, "1")
        r = self.review()
        self.assertEqual(r.state["edits"]["1"]["requests"][0]["status"], "addressed-pending-review")
        self.assertEqual(r.payload(r.state["edits"]["1"])["before"], "The estimator is robust.")
        self.runop("decide", ["1"], [], {"1":r.state["edits"]["1"]["versions"][-1]})
        self.assertFalse(self.review().state["edits"]["1"].get("requests"))
        self.check_index()

    def test_stale_diff_decisions_and_invalid_selection_are_blocked(self):
        self.edit("reply.tex", "Thank you for the comment.", "Thank you for this suggestion.")
        r = self.review(); old = r.inspect("a")
        bad = {"id":"a", "version":old["version"], "side":"original", "start":0, "end":3, "quote":"wrong", "text":"请简短一些"}
        before = (self.root / "reply.tex").read_bytes()
        with self.assertRaises(m.Conflict): self.runop("feedback", bad)
        self.assertEqual((self.root / "reply.tex").read_bytes(), before)
        self.runop("propose", {"after":"Thank you for this useful suggestion."}, "a")
        before = (self.root / "reply.tex").read_bytes()
        with self.assertRaises(m.Conflict): self.runop("decide", [], ["a"], {"a":old["version"]})
        bad.update({"start":0,"end":0,"quote":""})
        with self.assertRaises(m.Conflict): self.runop("feedback", bad)
        self.assertEqual((self.root / "reply.tex").read_bytes(), before)
        self.check_index()

    def test_missing_objects_and_recovery_manual_conflict_are_explicit(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        self.edit("main.tex", "The model improves performance.", "The model may improve performance.")
        r = self.review()
        updates, _ = r.decide(['1'], [], {'1':r.state['edits']['1']['versions'][-1]})
        original_write = FakeHostSession.write
        count = 0
        def interrupt(path, raw):
            nonlocal count
            count += 1
            if count == 2:
                raise OSError("simulated interruption")
            original_write(path, raw)
        with patch.object(FakeHostSession, 'write', side_effect=interrupt):
            with self.assertRaisesRegex(m.Conflict, 'simulated interruption'):
                r.persist(updates, m.digest(r.raw))
        self.write("main.tex", self.read("main.tex") + "% concurrent author text\n")
        fresh = self.review()
        raw = (self.root / "main.tex").read_bytes()
        with self.assertRaises(m.Conflict):
            fresh.recover(m.digest(fresh.raw))
        self.assertEqual((self.root / "main.tex").read_bytes(), raw)
        with self.assertRaises(m.Conflict):
            fresh.contents("f" * 40, "main.tex")
        self.check_index()

    def test_preview_stale_state_path_and_legacy_guards(self):
        block = self.register_line('It remains efficient.')
        raw = self.review().raw
        p = subprocess.run([sys.executable, "-X", "utf8", str(HERE / "source_review.py"), "--repo", str(self.root),
                            "--state", ".codex-review/state.json", "--git", GIT, "propose-options"], input=json.dumps({"block_id":block,"file": "main.tex", "kind": "manuscript", "before": "It remains efficient.", "options": [{"label":"A","after":"It is efficient.","reason":"隔离样例"}],"fewer_options_reason":"隔离测试"}).encode('utf-8'), capture_output=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertFalse(json.loads(p.stdout)["applied"])
        self.assertEqual(self.review().raw, raw)
        r = self.review()
        updates, _ = r.propose({"block_id":block,"file": "main.tex", "kind": "manuscript", "before": "It remains efficient.", "after": "It is efficient."})
        with self.assertRaises(m.Conflict):
            r.persist(updates, "stale")
        with self.assertRaises(m.Conflict):
            r.path("../outside.tex")
        self.write("section.tex", "\\codexreplace{4}{new}{old}\n")
        with self.assertRaises(m.Conflict):
            self.runop("begin", "round-2", ["main.tex", "section.tex", "reply.tex"], None)
        self.check_index()

    def test_interrupted_multi_file_transaction_recovers(self):
        from unittest.mock import patch
        from review_host_test_support import FakeHostSession
        self.edit("main.tex", "The model improves performance.", "The model may improve performance.")
        self.edit("section.tex", "The estimator is robust.", "The estimator can be robust.")
        r = self.review()
        updates, _ = r.decide(['1','2'], [], {i:r.state['edits'][i]['versions'][-1] for i in ['1','2']})
        original_write = FakeHostSession.write
        count = 0

        def interrupt(path, raw):
            nonlocal count
            count += 1
            if count == 3:
                raise OSError("simulated process interruption")
            return original_write(path, raw)

        with patch.object(FakeHostSession, 'write', side_effect=interrupt):
            with self.assertRaisesRegex(m.Conflict, 'simulated process interruption'):
                r.persist(updates, m.digest(r.raw))
        fresh = self.review()
        self.assertTrue(fresh.interrupted)
        fresh.recover(m.digest(fresh.raw))
        self.assertIn("The model may improve performance.", self.read("main.tex"))
        self.assertIn("The estimator can be robust.", self.read("section.tex"))
        self.assertNotIn("transaction", self.review().state)
        self.check_index()


class ChangeScope(unittest.TestCase):
    def test_changed_sentences_and_environments_only(self):
        def scope(a, b): return m.change_scope(a, b, m.word_changes(a, b))
        a = r'We use 0.05, e.g., for $p<0.05$ and Fig.~\ref{fig:a}. It is robust. Other text stays.'
        self.assertEqual(scope(a, a.replace('robust', 'reliable')),
                         dict(old_sentences=1, new_sentences=1, old_environments=0, new_environments=0))
        self.assertEqual(scope(a, a)['new_sentences'], 0)
        self.assertEqual(scope(a, a + '\n')['new_sentences'], 0)
        self.assertEqual(scope('', 'A new sentence.')['new_sentences'], 1)
        self.assertEqual(scope('A removed sentence.', '')['old_sentences'], 1)
        eq = r'\begin{equation}x=1.2\end{equation}'
        self.assertEqual(scope(eq, eq.replace('1.2', '2.4')),
                         dict(old_sentences=0, new_sentences=0, old_environments=1, new_environments=1))
        self.assertIn('error', scope(r'\[broken', r'\[changed'))


if __name__ == "__main__":
    print("Retained isolated fixtures: " + str(ROOT), flush=True)
    unittest.main(verbosity=2)
