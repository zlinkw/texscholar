"""On-demand review-display translation. No project reads, writes or AI calls."""
import argparse
import http.client
import http.cookiejar
import json
import re
import select
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

PROVIDERS = {'google': 'Google', 'googleapi': 'Google（googleapis）', 'bing': 'Bing',
             'deepl': 'DeepL 网页版', 'transmart': '腾讯 TranSmart'}
TEXT_ENVIRONMENTS = {'abstract', 'quote', 'quotation', 'itemize', 'enumerate', 'description'}
DISPLAY_ENVIRONMENTS = {'equation', 'align', 'alignat', 'gather', 'multline', 'flalign', 'eqnarray', 'displaymath'}
# Retain the standalone chunk helper for callers; service requests use complete
# text like Translate for Zotero, not automatic 500-character fragments.
REQUEST_CHARS = 500


def protect_tex(text, title=False, option=None):
    # Plain text and simple dollar math need no PDF/review module imports.
    if '\\' in text:
        from review_pdf import _command, _environment_end
    prefix = 'TEXSCHOLARX'
    while prefix in text:
        prefix += 'X'
    kept, output, cursor = [], [], 0
    references = {r'\cite', r'\citep', r'\citet', r'\ref', r'\eqref', r'\cref', r'\Cref', r'\label', r'\url', r'\autoref'}
    while cursor < len(text):
        end = cursor
        prefix_match = re.match(r'(?:方案\s*([ABC])|Option\s+([ABC]))\s*[:：]\s*', text[cursor:], re.I) if cursor == 0 and option in ('A','B','C') else None
        if prefix_match and (prefix_match[1] or prefix_match[2]).upper() == option:
            end = prefix_match.end()
        elif text.startswith(r'\begin{', cursor):
            full_end = _environment_end(text, cursor)
            opening = re.match(r'\\begin\{([^{}]+)\}(?:\[[^]\n]*\])?', text[cursor:])
            end = cursor + opening.end() if opening[1] in TEXT_ENVIRONMENTS else full_end
        elif text.startswith(r'\end{', cursor):
            closing = re.match(r'\\end\{([^{}]+)\}', text[cursor:])
            if closing and closing[1] in TEXT_ENVIRONMENTS:
                end = cursor + closing.end()
        elif text.startswith((r'\(', r'\['), cursor):
            closing = r'\)' if text[cursor + 1] == '(' else r'\]'
            stop = text.find(closing, cursor + 2)
            if stop < 0:
                raise ValueError('待翻译内容有未闭合数学区域；未发送该项。')
            end = stop + 2
        elif text[cursor] == '$':
            delimiter = '$$' if text.startswith('$$', cursor) else '$'
            end = cursor + len(delimiter)
            while end < len(text) and not text.startswith(delimiter, end):
                end = _command(text, end)[1] if text[end] == '\\' else end + 1
            if end == len(text):
                raise ValueError('待翻译内容有未闭合数学区域；未发送该项。')
            end += len(delimiter)
        elif text[cursor] == '\\':
            token, end = _command(text, cursor)
            if token == r'\item' and end < len(text) and text[end] == '[':
                stop = text.find(']', end + 1)
                if stop < 0:
                    raise ValueError('列表标签未闭合；未发送该项。')
                end = stop + 1
            if token.rstrip('*') in references:
                while end < len(text):
                    argument = end
                    while argument < len(text) and text[argument].isspace():
                        argument += 1
                    if argument == len(text) or text[argument] not in '[{':
                        break
                    end = argument
                    opening, closing = text[end], ']' if text[end] == '[' else '}'
                    depth, end = 1, end + 1
                    while end < len(text) and depth:
                        if text[end] == '\\':
                            end = _command(text, end)[1]
                            continue
                        if text[end] == opening:
                            depth += 1
                        elif text[end] == closing:
                            depth -= 1
                        end += 1
                    if depth:
                        raise ValueError('待翻译引用或命令参数未闭合；未发送该项。')
        elif text[cursor] in '{}':
            end = cursor + 1
        if title and end == cursor and (cursor == 0 or not text[cursor-1].isalnum()):
            term = re.match(r'(?:R\d+-Q\d+|[IVXLCDM]+(?:-[A-Z])?|[A-Z][A-Z0-9]{1,}|(?:Eq\.|Fig\.)\s*\d+)(?![\w-])', text[cursor:])
            if term:
                end = cursor + len(term[0])
        if end > cursor:
            output.append(prefix + str(len(kept)) + 'XEND')
            kept.append(text[cursor:end])
            cursor = end
        else:
            output.append(text[cursor])
            cursor += 1
    pattern = re.compile(re.escape(prefix) + r'\s*(\d+)\s*XEND', re.I)
    return ''.join(output), kept, pattern


def display_math_only(text, option=None):
    prepared, kept, pattern = protect_tex(text, option=option)
    if not kept or pattern.sub('', prepared).strip():
        return False
    if option and re.fullmatch(r'(?:方案\s*'+option+r'|Option\s+'+option+r')\s*[:：]\s*', kept[0], re.I):
        kept = kept[1:]
    def display(value):
        if value.startswith('$$') and value.endswith('$$') or value.startswith(r'\[') and value.endswith(r'\]'):
            return True
        match = re.match(r'\\begin\{([^{}]+)\}', value)
        return bool(match and match[1].rstrip('*') in DISPLAY_ENVIRONMENTS)
    return bool(kept) and all(display(value) for value in kept)


def restore_tex(text, kept, pattern, warnings=None):
    matches = list(pattern.finditer(text))
    # Chinese grammar may legitimately reorder formulas/references. Display
    # translations are reading aids, never source replacements or valid TeX.
    damaged = sorted(int(match[1]) for match in matches) != list(range(len(kept)))
    prefix = pattern.pattern.split(r'\s*', 1)[0]
    pieces, cursor, residue = [], 0, 0
    for match in matches:
        gap, count = re.subn(prefix + r'[A-Za-z0-9]*', '[公式或引用缺失，请见原文]', text[cursor:match.start()], flags=re.I)
        pieces.extend((gap, kept[int(match[1])] if int(match[1]) < len(kept) else '[公式或引用缺失，请见原文]'))
        cursor, residue = match.end(), residue + count
    gap, count = re.subn(prefix + r'[A-Za-z0-9]*', '[公式或引用缺失，请见原文]', text[cursor:], flags=re.I)
    value, residue = ''.join(pieces) + gap, residue + count
    damaged = damaged or bool(residue)
    if damaged and warnings is not None:
        warnings.append('翻译不完整：部分公式或 LaTeX 标记缺失或错位，请对照原文。')
    if damaged:
        value += ' [公式或引用缺失，请见原文]'
    return value


def chunks(text, pattern, limit=REQUEST_CHARS):
    start = 0
    while start < len(text):
        end = min(start + limit, len(text))
        if end < len(text):
            space = max(text.rfind(' ', start, end), text.rfind('\n', start, end))
            if space > start:
                end = space + 1
            for match in pattern.finditer(text, start):
                if match.start() < end < match.end():
                    end = match.start() if match.start() > start else match.end()
                    break
                if match.start() >= end:
                    break
        yield text[start:end]
        start = end


def google_token(text):
    """Compute the gtx request token over UTF-8 bytes with 32-bit arithmetic."""
    value = 406644
    for byte in text.encode('utf-8'):
        value = (value + byte) & 0xffffffff
        value = (value + (value << 10)) & 0xffffffff
        value ^= value >> 6
    value = (value + (value << 3)) & 0xffffffff
    value ^= value >> 11
    value = (value + (value << 15)) & 0xffffffff
    value = (value ^ 3293161072) % 1000000
    return f'{value}.{value ^ 406644}'


class ReusableHTTPS(urllib.request.HTTPSHandler):
    """One serial worker owns one connection. Keep urllib's proxy selection."""
    connection = None
    route = None

    def close(self):
        if self.connection:
            self.connection.close()
            self.connection = None

    def https_open(self, request):
        headers = dict(request.header_items())
        # ProxyHandler has resolved bypass rules and any CONNECT credentials.
        tunnel = request._tunnel_host
        auth = headers.pop('Proxy-authorization', None)
        route = (request.host, tunnel, auth)
        conn = self.connection
        if (not conn or route != self.route or conn.sock is None
                or select.select([conn.sock], [], [], 0)[0]):
            self.close()
            conn = http.client.HTTPSConnection(request.host, timeout=request.timeout)
            if tunnel:
                conn.set_tunnel(tunnel, headers={'Proxy-Authorization': auth} if auth else {})
            self.connection, self.route = conn, route
        try:
            conn.request(request.get_method(), request.selector, request.data, headers)
            reply = conn.getresponse()
        except (OSError, http.client.HTTPException) as error:
            self.close()
            raise urllib.error.URLError(error) from error
        reply.url = request.full_url
        reply.msg = reply.reason
        return reply


class Provider:
    def __init__(self, name, proxy=None, transport=None):
        if name not in PROVIDERS:
            raise ValueError('未知翻译来源。')
        self.name = name
        if proxy is None:
            # Inherited NO_PROXY alone makes getproxies() skip the OS lookup.
            # Read current desktop settings rather than a stale process env.
            if sys.platform == 'win32':
                proxies = urllib.request.getproxies_registry()
            elif sys.platform == 'darwin':
                proxies = urllib.request.getproxies_macosx()
            else:
                proxies = urllib.request.getproxies()
        else:
            proxies = {'http': proxy, 'https': proxy} if proxy else {}
        handler = urllib.request.ProxyHandler(proxies)
        self.opener = urllib.request.build_opener(handler, urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
                                                  *([transport] if transport else []))

    def request(self, url, data=None, content_type=None, headers=None):
        request_headers = {'User-Agent': 'Mozilla/5.0', **(headers or {})}
        if content_type:
            request_headers['Content-Type'] = content_type
        request = urllib.request.Request(url, data=data, headers=request_headers)
        # Bound an unavailable remote request, not the author's work or output.
        with self.opener.open(request, timeout=20) as response:
            return response.read().decode('utf-8')

    def json_request(self, url, value, headers=None):
        return json.loads(self.request(url, json.dumps(value, ensure_ascii=False).encode('utf-8'), 'application/json', headers))

    def bing_rows(self, texts):
        url = 'https://edge.microsoft.com/translate/translatetext?' + urllib.parse.urlencode({'from': 'en', 'to': 'zh-Hans', 'isEnterpriseClient': 'false'})
        result = self.json_request(url, texts, {'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/113.0.0.0 Safari/537.36 Edg/113.0.1774.42'})
        if not isinstance(result, list) or len(result) != len(texts):
            raise ValueError('Bing 返回条数不一致或要求验证，未分配译文。')
        values = []
        for row in result:
            choices = row.get('translations') if isinstance(row, dict) else None
            if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
                raise ValueError('Bing 返回验证要求或未知结果。')
            values.append(choices[0].get('text'))
        return values

    def translate(self, text):
        if self.name in ('google', 'googleapi'):
            # Match Translate for Zotero's public request protocol. The two
            # hosts are explicit choices, never an automatic fallback.
            host = 'translate.google.com' if self.name == 'google' else 'translate.googleapis.com'
            params = [('client', 'gtx'), ('sl', 'en'), ('tl', 'zh-CN'), ('hl', 'en')]
            params += [('dt', part) for part in ('at', 'bd', 'ex', 'ld', 'md', 'qca', 'rw', 'rm', 'ss', 't')]
            params += [('source', 'bh'), ('ssel', '0'), ('tsel', '0'), ('kc', '1'), ('tk', google_token(text)), ('q', text)]
            query = urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
            result = json.loads(self.request('https://' + host + '/translate_a/single?' + query))
            rows = result[0] if isinstance(result, list) and result else None
            if not isinstance(rows, list) or any(row and (not isinstance(row, list) or not isinstance(row[0], (str, type(None)))) for row in rows):
                raise ValueError('Google 返回格式已变化。')
            value = ''.join(row[0] for row in rows if row and row[0])
        elif self.name == 'bing':
            # Same anonymous endpoint and Edge User-Agent as Translate for
            # Zotero; no page scraping or browser credentials.
            value, = self.bing_rows([text])
        elif self.name == 'transmart':
            result = self.json_request('https://transmart.qq.com/api/imt', {
                'header': {'fn': 'auto_translation',
                           'client_key': 'browser-chrome-110.0.0-Mac OS-df4bd4c5-a65d-44b2-a40f-42f34f3535f2-1677486696487'},
                'type': 'plain', 'model_category': 'normal',
                'source': {'lang': 'en', 'text_list': [text]}, 'target': {'lang': 'zh'}}, {
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36',
                    'Referer': 'https://transmart.qq.com/zh-CN/index'})
            parts = result.get('auto_translation') if isinstance(result, dict) else None
            if not isinstance(parts, list) or not all(isinstance(part, str) for part in parts):
                raise ValueError('腾讯 TranSmart 未返回有效译文。')
            value = '\n'.join(parts)
        else:
            # Current anonymous endpoint, not retired JSON-RPC or a public relay.
            raw = self.request('https://oneshot-free.www.deepl.com/v1/translate',
                json.dumps({'text': [text], 'source_lang': 'en', 'target_lang': 'zh-Hans', 'usage_type': 'translate'}).encode('utf-8'),
                'application/json', {'Authorization': 'None'})
            result = json.loads(raw)
            rows = result.get('translations') if isinstance(result, dict) else None
            if not rows or not isinstance(rows, list) or not isinstance(rows[0], dict):
                raise ValueError('DeepL 匿名接口拒绝请求或接口已变化；可手动选择其他来源。')
            value = rows[0].get('text')
        if not isinstance(value, str) or not value.strip():
            raise ValueError(PROVIDERS[self.name] + ' 没有返回译文。')
        return value


def translate_text(text, provider, warnings=None, title=False, option=None):
    prepared, kept, pattern = protect_tex(text, title, option)
    if not re.search(r'[A-Za-z]', pattern.sub('', prepared)):
        return text
    leading = re.match(r'^\s*', prepared)[0]
    trailing = re.search(r'\s*$', prepared)[0]
    translated = provider.translate(prepared.strip()).strip()
    return leading + restore_tex(translated, kept, pattern, warnings) + trailing


def failure(error):
    if isinstance(error, urllib.error.HTTPError):
        if error.code == 429:
            return 'HTTP 429：翻译服务限流，本次已停止请求。请稍后再试，或点击“切换翻译源”；不会自动换源。'
        return 'HTTP ' + str(error.code) + ('：服务要求验证或限制匿名请求，可手动换源。' if error.code in (401, 403) else '：翻译服务请求失败。')
    if isinstance(error, (urllib.error.URLError, TimeoutError, OSError)):
        return '翻译连接失败或超时；请检查网络、代理及所选服务。'
    return str(error)


def rate_signal(error):
    if isinstance(error, urllib.error.HTTPError):
        return {'httpStatus': error.code, 'retryAfter': (error.headers or {}).get('Retry-After')}
    return {}


def translate_many(provider_name, items, proxy=None, provider=None, batch=False, native=False):
    if not isinstance(items, list) or any(not isinstance(item, dict) or not isinstance(item.get('key'), str) or not isinstance(item.get('text'), str) for item in items):
        raise ValueError('翻译输入须为带 key/text 的数组。')
    if len({item['key'] for item in items}) != len(items):
        raise ValueError('翻译位置标识不能重复。')
    engine = provider or Provider(provider_name, proxy)
    if batch:
        return translate_batch(provider_name, items, engine, native)
    results, errors, warnings, skipped, translated = {}, {}, {}, {}, {}
    signal = {}
    for index, item in enumerate(items):
        try:
            text = item['text']
            option = item.get('option') if item.get('kind') == 'candidate' else None
            if option is not None and option not in ('A','B','C'):
                raise ValueError('候选方案标识无效。')
            key = (text, item.get('kind') == 'title', option)
            if key not in translated:
                notes = []
                translated[key] = (translate_text(text, engine, notes, title=key[1], option=option), ' '.join(notes))
            results[item['key']], note = translated[key]
            if display_math_only(text, option):
                skipped[item['key']] = '纯行间公式无需翻译。'
            if note:
                warnings[item['key']] = note
        except (ValueError, OSError, http.client.HTTPException) as error:
            message = failure(error)
            signal = rate_signal(error)
            if isinstance(error, urllib.error.HTTPError):
                error.close()
            # Stop this click on failure/rate limiting, no repeated requests to
            # the same unavailable service and no switch to another recipient.
            errors.update({remaining['key']: message for remaining in items[index:]})
            break
    return {'provider': provider_name, 'results': results, 'errors': errors, 'warnings': warnings, 'skipped': skipped, **signal}


def bing_batch(engine, pending, results, errors, warnings):
    # The anonymous endpoint has no stable per-row ID. Never assign by index
    # alone: translation can reorder, duplicate or damage row identifiers.
    prefix = 'TSROW'
    while any(prefix in text.upper() for _, text, _, _ in pending):
        prefix += 'X'
    rows = [f'{prefix}{i}XEND ' + text.strip() for i, (_, text, _, _) in enumerate(pending)]
    marker = re.compile(prefix + r'(\d+)XEND', re.I)
    assigned = {}
    for value in engine.bing_rows(rows):
        if not isinstance(value, str):
            continue
        match = marker.match(value.strip())
        if match:
            text = value.strip()[match.end():].strip()
            assigned.setdefault(match[1], []).append(text if not marker.search(text) else '')
    for i, (item, prepared, kept, pattern) in enumerate(pending):
        key = item['key']
        values = assigned.get(str(i), [])
        if len(values) != 1 or not values[0]:
            errors[key] = '翻译不完整：分段编号缺失、重复或内容为空，无法确定归属，请重试。'
            continue
        notes = []
        text = restore_tex(values[0], kept, pattern, notes)
        results[key] = re.match(r'^\s*', prepared)[0] + text + re.search(r'\s*$', prepared)[0]
        if notes:
            warnings[key] = ' '.join(notes)


def translate_batch(provider_name, items, engine, native=False):
    results, errors, warnings, skipped, pending = {}, {}, {}, {}, []
    signal = {}
    try:
        for item in items:
            text = item['text']
            option = item.get('option') if item.get('kind') == 'candidate' else None
            if option is not None and option not in ('A', 'B', 'C'):
                raise ValueError('候选方案标识无效。')
            try:
                prepared, kept, pattern = protect_tex(text, item.get('kind') == 'title', option)
            except ValueError as error:
                errors[item['key']] = str(error)
                continue
            if not re.search(r'[A-Za-z]', pattern.sub('', prepared)):
                results[item['key']] = text
                if display_math_only(text, option):
                    skipped[item['key']] = '纯行间公式无需翻译。'
            else:
                pending.append((item, prepared, kept, pattern))
        if pending and native and provider_name == 'bing':
            bing_batch(engine, pending, results, errors, warnings)
        elif pending:
            token = 'TEXSCHOLARBATCH' + uuid.uuid4().hex.upper() + 'X'
            payload = '\n'.join(f'{token}{i}XBEGIN\n' + pattern.sub(lambda m: f'{token}{i}XTEX{m[1]}XEND', prepared.strip()) +
                                f'\n{token}{i}XEND' for i, (_, prepared, _, pattern) in enumerate(pending))
            translated = engine.translate(payload)
            marker = re.compile(re.escape(token) + r'(\d+)X(BEGIN|END)')
            matches = list(marker.finditer(translated))
            pairs = {}
            for left, right in zip(matches, matches[1:]):
                if left[2] == 'BEGIN' and right[2] == 'END' and left[1] == right[1]:
                    pairs.setdefault(int(left[1]), []).append((left, right))
            tex_marker = re.compile(re.escape(token) + r'(\d+)XTEX(\d+)XEND')
            unassigned = translated
            safe_pairs = [pair[0] for number, pair in pairs.items() if number < len(pending) and len(pair) == 1 and sum(m[1] == str(number) for m in matches) == 2]
            for left, right in sorted(safe_pairs, key=lambda pair: pair[0].start(), reverse=True):
                unassigned = unassigned[:left.start()] + unassigned[right.end():]
            unassigned = re.sub(re.escape(token) + r'[A-Za-z0-9]*', '[标识缺失]', unassigned, flags=re.I).strip()
            for i, (item, prepared, kept, pattern) in enumerate(pending):
                key = item['key']
                if len(pairs.get(i, [])) != 1 or sum(m[1] == str(i) for m in matches) != 2:
                    errors[key] = '翻译不完整：分段编号缺失或重复，无法确定归属，请重试。' + (('\n无法归属的服务返回（不代表本项）：' + unassigned) if unassigned else '')
                    continue
                left, right = pairs[i][0]
                value = translated[left.end():right.start()].strip()
                if not value:
                    errors[key] = '翻译不完整：服务返回空分段，请重试。'
                    continue
                tex_matches = list(tex_marker.finditer(value))
                damaged = any(int(m[1]) != i for m in tex_matches) or sorted(int(m[2]) for m in tex_matches) != list(range(len(kept)))
                value = tex_marker.sub(lambda m: kept[int(m[2])] if int(m[1]) == i and int(m[2]) < len(kept) else '[公式或引用缺失，请见原文]', value)
                value, count = re.subn(re.escape(token) + r'[A-Za-z0-9]*', '[公式或引用缺失，请见原文]', value, flags=re.I)
                if damaged or count:
                    warnings[key] = '翻译不完整：公式或引用标识缺失或错位，请对照原文并重试。'
                    value += ' [公式或引用缺失，请见原文]'
                results[key] = re.match(r'^\s*', prepared)[0] + value + re.search(r'\s*$', prepared)[0]
            if unassigned and not errors:
                key = pending[0][0]['key']
                warnings[key] = (warnings.get(key, '翻译不完整：服务返回包含无法归属的内容，请重试。') +
                                 '\n无法归属的服务返回（不代表本项）：' + unassigned)
    except (ValueError, OSError, http.client.HTTPException) as error:
        message = failure(error)
        signal = rate_signal(error)
        if isinstance(error, urllib.error.HTTPError):
            error.close()
        errors.update({item['key']: message for item in items if item['key'] not in results and item['key'] not in errors})
    return {'provider': provider_name, 'results': results, 'errors': errors, 'warnings': warnings, 'skipped': skipped, **signal}


def serve():
    transport = ReusableHTTPS()
    try:
        print('ready', flush=True)
        for line in sys.stdin:
            request = json.loads(line)
            name, items = request['provider'], request['items']
            engine = Provider(name, request.get('proxy'), transport)
            result = translate_many(name, items, provider=engine, batch=len(items) > 1, native=True)
            if result['errors']:
                transport.close()
            print(json.dumps(result, ensure_ascii=False), flush=True)
    finally:
        transport.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--worker', action='store_true')
    args = parser.parse_args()
    try:
        if args.worker:
            serve()
            sys.exit(0)
        request = json.load(sys.stdin)
        print(json.dumps(translate_many(request['provider'], request['items'], request.get('proxy'), batch=request.get('batch', False)), ensure_ascii=False))
    except (ValueError, OSError, KeyError) as error:
        print(failure(error), file=sys.stderr)
        sys.exit(2)
