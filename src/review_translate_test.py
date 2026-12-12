"""Translation contracts, using synthetic text and no remote services."""
import io
import json
import os
import re
import unittest
import urllib.error
import urllib.parse
import urllib.request
from unittest.mock import patch
from review_translate import Provider, chunks, protect_tex, restore_tex, translate_many, translate_text


class Translation(unittest.TestCase):
    def test_native_bing_array_keeps_row_and_tex_identity(self):
        engine = Provider('bing', '')
        items = [{'key':'source', 'text':'Test the $x$ variable.'},
                 {'key':'A','kind':'candidate','option':'A','text':r'Option A: See \ref{eq:a}.'},
                 {'key':'B','text':'Second version.'}, {'key':'C','text':'Third version.'},
                 {'key':'local','text':'$$x^2$$'}]
        def request(url, rows, headers):
            self.assertIn('edge.microsoft.com', url)
            self.assertEqual(len(rows), 4)
            self.assertNotIn('eq:a', str(rows))
            self.assertNotIn('Option A:', str(rows))
            return [{'translations':[{'text':row.replace('See','见').replace('Test','检查')}]} for row in reversed(rows)]
        with patch.object(engine,'json_request',side_effect=request) as call:
            result = translate_many('bing',items,provider=engine,batch=True,native=True)
            call.assert_called_once()
            self.assertEqual(result['errors'], {})
            self.assertEqual(result['results']['source'], '检查 the $x$ variable.')
            self.assertEqual(result['results']['A'],r'Option A: 见 \ref{eq:a}.')
            self.assertEqual(result['results']['B'],'Second version.')
            self.assertEqual(result['results']['C'],'Third version.')
            self.assertIn('local',result['skipped'])
        with patch.object(engine,'bing_rows',side_effect=lambda rows:[rows[0],rows[0],rows[2],'unmatched']):
            result=translate_many('bing',items,provider=engine,batch=True,native=True)
            self.assertEqual(set(result['errors']),{'source','A','C'})
            self.assertEqual(result['results']['B'],'Second version.')
        with patch.object(engine,'json_request',return_value=[]):
            result=translate_many('bing',items,provider=engine,batch=True,native=True)
            self.assertEqual(set(result['results']),{'local'})
            self.assertEqual(set(result['errors']),{'source','A','B','C'})
        limited=urllib.error.HTTPError('https://example.invalid/',429,'Busy',{'Retry-After':'42'},None)
        with patch.object(engine,'bing_rows',side_effect=limited) as call:
            result=translate_many('bing',items,provider=engine,batch=True,native=True)
            call.assert_called_once()
            self.assertEqual((result['httpStatus'],result['retryAfter']),(429,'42'))
            self.assertEqual(set(result['results']),{'local'})

    def test_worker_keeps_https_connection_only_for_matching_route(self):
        from review_translate import ReusableHTTPS
        transport=ReusableHTTPS()
        with patch('review_translate.http.client.HTTPSConnection') as connect, \
                patch('review_translate.select.select',return_value=([],[],[])):
            def call(host, proxy=None):
                req=urllib.request.Request('https://'+host+'/test')
                req.timeout=20
                if proxy:
                    req.set_proxy(proxy,'http')
                    req.add_header('Proxy-authorization','Basic fixture')
                transport.https_open(req)
            call('one.invalid');call('one.invalid')
            self.assertEqual(connect.call_count,1)
            call('two.invalid','proxy.invalid:8080')
            self.assertEqual(connect.call_count,2)
            connect.return_value.set_tunnel.assert_called_once_with('two.invalid',headers={'Proxy-Authorization':'Basic fixture'})
            self.assertNotIn('Basic fixture',str(connect.return_value.request.call_args))
            call('one.invalid','proxy.invalid:8080')
            self.assertEqual(connect.call_count,3)
            transport.close()

    def test_batch_keeps_attributable_partial_translation(self):
        class Engine:
            def translate(self, text):
                return re.sub(r'0XTEX0XEND', '0XTEX99XEND', text.replace('First', '第一').replace('Second', '第二'))
        result = translate_many('bing', [{'key':'one', 'text':r'First $x$.'}, {'key':'two', 'text':'Second text.'}], provider=Engine(), batch=True)
        self.assertIn('第一', result['results']['one'])
        self.assertIn('缺失', result['results']['one'])
        self.assertIn('翻译不完整', result['warnings']['one'])
        self.assertEqual(result['results']['two'], '第二 text.')

    def test_batch_missing_segments_are_not_assigned_to_other_items(self):
        items = [{'key':'one', 'text':'First text.'}, {'key':'two', 'text':'Second text.'}]
        class Engine:
            def __init__(self, mode): self.mode = mode
            def translate(self, text):
                if self.mode == 'empty': return ''
                if self.mode == 'missing': return text.replace('0XBEGIN', '0XLOST').replace('First text.', '无法归属的中文').replace('Second text.', '第二段')
                if self.mode == 'extra': return text + '\n无法归属的附加译文'
                blocks = re.findall(r'(TEXSCHOLARBATCH[A-F0-9]+X\d+XBEGIN\n.*?\nTEXSCHOLARBATCH[A-F0-9]+X\d+XEND)', text, re.S)
                return '\n'.join(reversed(blocks)).replace('First text.', '第一段').replace('Second text.', '第二段')
        missing = translate_many('bing', items, provider=Engine('missing'), batch=True)
        self.assertIn('无法归属的中文', missing['errors']['one'])
        self.assertIn('不代表本项', missing['errors']['one'])
        self.assertEqual(missing['results']['two'], '第二段')
        reordered = translate_many('bing', items, provider=Engine('reordered'), batch=True)
        self.assertEqual(reordered['results'], {'one':'第一段', 'two':'第二段'})
        extra = translate_many('bing', items, provider=Engine('extra'), batch=True)
        self.assertIn('无法归属的附加译文', extra['warnings']['one'])
        self.assertEqual(set(translate_many('bing', items, provider=Engine('empty'), batch=True)['errors']), {'one','two'})

    def test_numbered_batch_is_one_request_and_rejects_damaged_markers(self):
        items = [{'key':'one', 'text':r'First $x$.'}, {'key':'two', 'kind':'candidate', 'option':'A', 'text':r'Option A: Second \cite{k}.'}]
        class Engine:
            def __init__(self, damage=None): self.calls = []; self.damage = damage
            def translate(self, text):
                self.calls.append(text)
                if self.damage == 'missing': return text.replace('0XBEGIN', '0XLOST')
                if self.damage == 'duplicate': return text + text
                if self.damage == 'formula': return re.sub(r'0XTEX0XEND', '1XTEX0XEND', text)
                return text.replace('First', '第一').replace('Second', '第二')
        engine = Engine()
        result = translate_many('bing', items, provider=engine, batch=True)
        self.assertEqual(len(engine.calls), 1)
        self.assertEqual(result['errors'], {})
        self.assertEqual(result['results'], {'one':r'第一 $x$.', 'two':r'Option A: 第二 \cite{k}.'})
        result = translate_many('bing', items, provider=Engine('missing'), batch=True)
        self.assertEqual(set(result['errors']), {'one'})
        self.assertIn('Second', result['results']['two'])
        result = translate_many('bing', items, provider=Engine('duplicate'), batch=True)
        self.assertEqual(set(result['errors']), {'one','two'})
        result = translate_many('bing', items, provider=Engine('formula'), batch=True)
        self.assertIn('First', result['results']['one'])
        self.assertIn('翻译不完整', result['warnings']['one'])
        self.assertIn('Second', result['results']['two'])
        class Limited:
            def translate(self, text):
                raise urllib.error.HTTPError('https://example.invalid/', 429, 'limited', None, None)
        result = translate_many('bing', items + [{'key':'math','text':r'$$x=1$$'}], provider=Limited(), batch=True)
        self.assertEqual(result['results']['math'], r'$$x=1$$')
        self.assertEqual(set(result['errors']), {'one','two'})
        self.assertIn('429', result['errors']['one'])

    def test_math_lists_and_structured_candidate_prefix_use_exact_request_boundary(self):
        calls = []
        class Engine:
            def translate(self, value):
                calls.append(value)
                return value.replace('Useful text', '有用文字').replace('Candidate prose', '候选正文')
        items = [
            {'key':'pure', 'text':r'\begin{align}x &= 1\\ y &= 2\end{align}'},
            {'key':'pure_candidate', 'kind':'candidate', 'option':'A', 'text':r'Option A: $$x=1$$'},
            {'key':'mixed', 'text':r'Useful text $x+\text{mean}$ before \[y=2\] after $$z=3$$.'},
            {'key':'list', 'text':r'\begin{itemize}\item Useful text $x$.\begin{enumerate}\item More text.\end{enumerate}\end{itemize}'},
            {'key':'candidate', 'kind':'candidate', 'option':'A', 'text':'Option A: Candidate prose.'},
            {'key':'ordinary', 'kind':'candidate', 'option':'A', 'text':'A is a variable.'},
            {'key':'title', 'kind':'title', 'text':'R2-Q1 Useful text'},
        ]
        result = translate_many('bing',items,provider=Engine())
        self.assertEqual(result['errors'], {})
        self.assertIn('无需翻译',result['skipped']['pure'])
        self.assertIn('无需翻译',result['skipped']['pure_candidate'])
        self.assertEqual(len(calls),5)
        self.assertNotIn('mean', calls[0]); self.assertNotIn('y=2',calls[0]);self.assertNotIn('z=3',calls[0])
        self.assertIn('Useful text',calls[0]);self.assertIn(r'$x+\text{mean}$',result['results']['mixed'])
        self.assertIn(r'\[y=2\]',result['results']['mixed']);self.assertIn('$$z=3$$',result['results']['mixed'])
        self.assertIn('Useful text',calls[1]);self.assertIn('More text',calls[1]);self.assertNotIn('itemize',calls[1])
        self.assertIn(r'\begin{itemize}',result['results']['list']);self.assertIn(r'\end{enumerate}',result['results']['list'])
        self.assertIn(r'$x$',result['results']['list']);self.assertNotIn('Option A:',calls[2])
        self.assertEqual(result['results']['candidate'],'Option A: 候选正文.')
        self.assertIn('A is a variable',calls[3]);self.assertNotIn('R2-Q1',calls[4])
        self.assertIn('Useful text',calls[4]);self.assertIn('R2-Q1',result['results']['title'])

    def test_chinese_titles_preserve_reviewer_section_and_model_terms(self):
        class Engine:
            def translate(self, text):
                self.prepared = text
                return text.replace('contribution response', '贡献回复')
        engine = Engine()
        text = 'R2-Q1 / IV-C / GMP and GMM contribution response'
        result = translate_many('bing', [{'key': 'title', 'text': text, 'kind': 'title'}], provider=engine)
        self.assertEqual(result['results']['title'], 'R2-Q1 / IV-C / GMP and GMM 贡献回复')
        for term in ['R2-Q1', 'IV-C', 'GMP', 'GMM']:
            self.assertNotIn(term, engine.prepared)

    def test_default_proxy_uses_os_settings_despite_inherited_proxy_environment(self):
        system = {'http': 'http://system-proxy.invalid:8000', 'https': 'http://system-proxy.invalid:8000'}
        for platform, lookup in [('win32', 'getproxies_registry'), ('darwin', 'getproxies_macosx')]:
            with self.subTest(platform=platform), patch('review_translate.sys.platform', platform), \
                    patch.dict(os.environ, {'NO_PROXY': 'localhost', 'HTTPS_PROXY': 'http://inherited.invalid:9000'}), \
                    patch.object(urllib.request, lookup, return_value=system, create=True) as discover:
                provider = Provider('google')
                handler = next(item for item in provider.opener.handlers if isinstance(item, urllib.request.ProxyHandler))
                self.assertEqual(handler.proxies, system)
                discover.assert_called_once_with()
                explicit = Provider('bing', 'http://explicit.invalid:7000')
                handler = next(item for item in explicit.opener.handlers if isinstance(item, urllib.request.ProxyHandler))
                self.assertEqual(handler.proxies['https'], 'http://explicit.invalid:7000')

    def test_tex_and_unicode_are_preserved_and_formatting_words_can_be_translated(self):
        text = r'Use $p_{i}=0.5$ and \(x+y\), see \cite [Sec. 2] {key_a} and \textbf{useful features}. 😀'
        prepared, kept, pattern = protect_tex(text)
        self.assertNotIn('key_a', prepared)
        self.assertNotIn('p_{i}', prepared)
        self.assertEqual(restore_tex(prepared, kept, pattern), text)
        literal = 'TEXSCHOLARX and $TEXSCHOLARXX$ are literal.'
        prepared_literal, kept_literal, pattern_literal = protect_tex(literal)
        self.assertEqual(restore_tex(prepared_literal, kept_literal, pattern_literal), literal)
        class Engine:
            def translate(self, value):
                return value.replace('Use', '使用').replace('useful features', '有用的特征')
        translated = translate_text(text, Engine())
        self.assertIn(r'\textbf{有用的特征}', translated)
        for literal in (r'$p_{i}=0.5$', r'\(x+y\)', r'\cite [Sec. 2] {key_a}', '😀'):
            self.assertIn(literal, translated)
        warnings = []
        partial = restore_tex(prepared.replace('TEXSCHOLARX0XEND', ''), kept, pattern, warnings)
        self.assertIn(r'\cite [Sec. 2] {key_a}', partial)
        self.assertEqual(len(warnings), 1, 'incomplete formatting is a reading notice, not a failed translation')
        plain, formulas, tokens = protect_tex('Use $a$ and $b$.')
        warnings = []
        reordered = restore_tex('先 TEXSCHOLARX1XEND，后 TEXSCHOLARX0XEND。', formulas, tokens, warnings)
        self.assertEqual(reordered, '先 $b$，后 $a$。')
        self.assertEqual(warnings, [], 'natural Chinese ordering does not have to match English placeholder order')
        self.assertIn('缺失', restore_tex('译文 TEXSCHOLARX99XEND', formulas, tokens, warnings))
        with self.assertRaisesRegex(ValueError, '未闭合'):
            protect_tex('Broken $math')

    def test_complete_long_content_is_chunked_without_cutting_protected_markers(self):
        source = ('The full content must survive. ' * 80) + r'Use \ref{sec:one} and $x=3.14$.'
        text, kept, pattern = protect_tex(source)
        pieces = list(chunks(text, pattern))
        self.assertEqual(''.join(pieces), text)
        self.assertTrue(all(len(part) <= 500 for part in pieces))
        self.assertEqual(restore_tex(''.join(pieces), kept, pattern), source)
        calls = []
        class Engine:
            def translate(self, value):
                calls.append(value)
                return value
        self.assertEqual(translate_text(source, Engine()), source)
        self.assertEqual(calls, [text], 'send a full excerpt once, not one request per 500 characters')
        class NoNetwork:
            def translate(self, value):
                raise AssertionError('math-only content must stay local')
        self.assertEqual(translate_text(r'$x+y$', NoNetwork()), r'$x+y$')

    def test_each_provider_uses_its_selected_service_and_validates_output(self):
        for name in ('google', 'googleapi', 'bing', 'deepl', 'transmart'):
            with self.subTest(name=name):
                provider = Provider(name, '')
                requests = []
                def request(url, data=None, content_type=None, headers=None):
                    requests.append((url, data))
                    responses = {'google': [[['合成', 'Synthetic'], None, ['译文', 'text.']]],
                                 'googleapi': [[['合成', 'Synthetic'], None, ['译文', 'text.']]],
                                 'bing': [{'translations': [{'text': '合成译文'}]}],
                                 'deepl': {'translations': [{'text': '合成译文'}]},
                                 'transmart': {'auto_translation': ['合成译文']}}
                    return json.dumps(responses[name])
                provider.request = request
                self.assertEqual(provider.translate('Synthetic text.'), '合成译文')
                expected = {'google': 'translate.google.com', 'googleapi': 'translate.googleapis.com',
                            'bing': 'edge.microsoft.com/translate/translatetext',
                            'deepl': 'oneshot-free.www.deepl.com', 'transmart': 'transmart.qq.com'}[name]
                self.assertTrue(all(expected in url for url, _ in requests), 'no unselected service receives the text')
                if name == 'bing':
                    self.assertEqual(len(requests), 1, 'no legacy Bing page, token or cookie request')
                    self.assertEqual(json.loads(requests[0][1]), ['Synthetic text.'])
                provider.request = lambda *a, **kw: '{}'
                with self.assertRaises(ValueError):
                    provider.translate('Another synthetic text.')

    def test_zotero_compatible_http_requests_preserve_unicode_and_keep_hosts_explicit(self):
        source = 'Medical segmentation: café 😀.'
        requests = []
        class Opener:
            def open(self, request, timeout):
                requests.append(request)
                response = [{'translations': [{'text': '医学分割'}]}] if request.get_method() == 'POST' else [[['医学分割', source]]]
                return io.BytesIO(json.dumps(response).encode('utf-8'))
        for name, host in [('google', 'translate.google.com'), ('googleapi', 'translate.googleapis.com')]:
            provider = Provider(name, '')
            provider.opener = Opener()
            self.assertEqual(provider.translate(source), '医学分割')
            request = requests[-1]
            url = urllib.parse.urlsplit(request.full_url)
            query = urllib.parse.parse_qs(url.query)
            self.assertEqual((url.scheme, url.netloc, url.path), ('https', host, '/translate_a/single'))
            self.assertEqual(request.get_method(), 'GET')
            self.assertIsNone(request.data)
            self.assertEqual(query['q'], [source])
            self.assertEqual(query['client'], ['gtx'])
            self.assertEqual(query['tk'], ['776745.912989'])
            self.assertEqual((query['sl'], query['tl']), (['en'], ['zh-CN']))
            self.assertEqual(query['dt'], ['at', 'bd', 'ex', 'ld', 'md', 'qca', 'rw', 'rm', 'ss', 't'])
        provider = Provider('bing', '')
        provider.opener = Opener()
        self.assertEqual(provider.translate(source), '医学分割')
        request = requests[-1]
        self.assertEqual(request.get_method(), 'POST')
        self.assertEqual(json.loads(request.data), [source])
        self.assertEqual(request.get_header('Content-type'), 'application/json')
        self.assertIn('Edg/113.0.1774.42', request.get_header('User-agent'))
        self.assertIsNone(request.get_header('Cookie'), 'never imports browser credentials')
        self.assertIsNone(request.get_header('Authorization'))
        self.assertEqual(len(requests), 3, 'each selected source sends exactly one request for this short input')
        provider = Provider('transmart', '')
        class TencentOpener:
            def open(self, request, timeout):
                requests.append(request)
                return io.BytesIO(json.dumps({'auto_translation': ['医学分割']}).encode('utf-8'))
        provider.opener = TencentOpener()
        self.assertEqual(provider.translate(source), '医学分割')
        request = requests[-1]
        self.assertEqual(request.get_header('Referer'), 'https://transmart.qq.com/zh-CN/index')
        self.assertIn('Chrome/110.0.0.0', request.get_header('User-agent'))
        payload = json.loads(request.data)
        self.assertEqual(payload['source'], {'lang': 'en', 'text_list': [source]})
        self.assertEqual(set(payload['header']), {'fn', 'client_key'})

    def test_success_deduplication_and_partial_failure_do_not_retry_or_switch_source(self):
        calls = []
        class Engine:
            def translate(self, text):
                calls.append(text)
                if text == 'Second text.':
                    raise urllib.error.HTTPError('https://example.invalid/?private=not-for-errors', 429, 'limited', None, None)
                return '中文译文'
        result = translate_many('google', [{'key': 'original', 'text': 'First text.'},
                                          {'key': 'candidate', 'text': 'First text.'},
                                          {'key': 'question0', 'text': 'Second text.'},
                                          {'key': 'question1', 'text': 'Third text.'}], provider=Engine())
        self.assertEqual(calls, ['First text.', 'Second text.'])
        self.assertEqual(result['results'], {'original': '中文译文', 'candidate': '中文译文'})
        self.assertEqual(set(result['errors']), {'question0', 'question1'})
        self.assertIn('429', result['errors']['question0'])
        self.assertNotIn('private', result['errors']['question0'])
        with self.assertRaisesRegex(ValueError, '不能重复'):
            translate_many('google', [{'key': 'x', 'text': 'one'}, {'key': 'x', 'text': 'two'}], provider=Engine())

    def test_display_format_damage_keeps_chinese_and_does_not_block_other_card_parts(self):
        class Engine:
            def translate(self, text):
                return '这是便于阅读的中文。' if 'TEXSCHOLAR' in text else '原始意见的中文。'
        result = translate_many('bing', [{'key': 'original', 'text': 'The score is $x_i$.'},
                                         {'key': 'question0', 'text': 'Please clarify the score.'}], provider=Engine())
        self.assertIn('这是便于阅读的中文。', result['results']['original'])
        self.assertIn('缺失', result['results']['original'])
        self.assertEqual(result['results']['question0'], '原始意见的中文。')
        self.assertEqual(result['errors'], {})
        self.assertEqual(set(result['warnings']), {'original'})


if __name__ == '__main__':
    unittest.main()
