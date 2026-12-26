"""Resolve a paragraph against a local library snapshot. No source or state writes."""
import re
from collections import defaultdict

from source_review import Conflict
from writing_store import DEFAULT_PROFILE, FIELD

_PREVIEW = 8


def _name(value, label):
    if not isinstance(value, str) or not value or value != value.strip():
        raise Conflict(f'{label} 需要非空 ID。')
    return value


def _names(value, label):
    if not isinstance(value, list):
        raise Conflict(f'{label} 需要 ID 数组。')
    return [_name(item, label) for item in value]


def _object(value, label):
    if not isinstance(value, dict):
        raise Conflict(f'{label} 需要对象。')
    return value


def _request(request):
    _object(request, '起稿任务')
    unknown = request.keys() - {'slots', 'profile', 'section', 'group', 'locked', 'bindings', 'defined',
                                'previous', 'next', 'facts', 'used', 'expand', 'term_ids'}
    if unknown:
        raise Conflict(f"未知的起稿字段 {', '.join(sorted(unknown))}。")
    slots = _names(request.get('slots'), 'slots')
    if not slots or len(slots) != len(set(slots)):
        raise Conflict('slots 需要按顺序提供互不重复的句位。')
    for key in ('profile', 'section', 'group'):
        if key in request:
            _name(request[key], key)
    for key in ('locked', 'bindings'):
        for slot, value in _object(request.get(key, {}), key).items():
            if slot not in slots:
                raise Conflict(f'{key} 含任务外的句位 {slot}。')
            (_name if key == 'locked' else _object)(value, key)
    for key in ('defined', 'used', 'expand', 'term_ids'):
        _names(request.get(key, []), key)
    for key in ('previous', 'next'):
        if key in request:
            boundary = _object(request[key], key)
            if set(boundary) != {'slot', 'variant'}:
                raise Conflict(f'{key} 需要 slot 和 variant。')
            for value in boundary.values():
                _name(value, key)
    facts = _object(request.get('facts', {}), 'facts')
    if any(type(value) not in (str, int, float, bool) for value in facts.values()):
        raise Conflict('facts 仅支持字符串、数值和布尔值。')
    return slots


def _missing(when, facts):
    """None indicates a contradiction. Unknown facts must survive discovery."""
    for key in when.keys() & facts.keys():
        if when[key] != facts[key] or isinstance(when[key], bool) != isinstance(facts[key], bool):
            return None
    return when.keys() - facts.keys()


def _sentences(slots, sentences):
    if not isinstance(sentences, list) or len(sentences) != len(slots):
        raise Conflict('sentences 需要按顺序为每个句位提供一个选择。')
    for slot, sentence in zip(slots, sentences):
        if (set(_object(sentence, slot)) != {'slot', 'variant', 'fills'}
                or sentence['slot'] != slot):
            raise Conflict(f'句位 {slot} 只接受匹配的 slot、variant 和 fills。')
        _name(sentence['variant'], slot)
        _object(sentence['fills'], slot)


def _leaf(row, variants):
    chain, seen = [], set()
    while True:
        if row['id'] in seen:
            raise Conflict(f"变体 {row['id']} 的父链循环。")
        chain.append(row)
        seen.add(row['id'])
        if not row.get('parent'):
            break
        parent = variants.get(row['parent'])
        if not parent or parent['slot'] != row['slot']:
            raise Conflict(f"变体 {row['id']} 缺少同句位的父项 {row['parent']}。")
        row = parent
    fields, when, groups = {}, {}, []
    for node in reversed(chain):
        fields.update(node.get('fields', {}))
        when.update(node.get('when', {}))
    for node in chain:
        if node is not chain[0]:
            groups.append(node['id'])
        if node.get('group'):
            groups.append(node['group'])
    keys = set(FIELD.findall(chain[0]['text']))
    if keys - fields.keys():
        raise Conflict(f"变体 {chain[0]['id']} 有未声明的空位。")
    leaf = dict(chain[0], fields={k: fields[k] for k in sorted(keys)},
                when=when, groups=list(dict.fromkeys(groups)))
    for key in ('requires', 'defines'):
        leaf[key] = sorted({item for node in chain for item in node.get(key, [])})
    return leaf


def _specificity(leaf, endpoint):
    if endpoint == '*':
        return (0, 0, 0)
    if endpoint == leaf['id']:
        return (1, 1, 0)
    if endpoint in leaf['groups']:
        return (0, 1, -leaf['groups'].index(endpoint))
    return None


def _edge(left, right, rules, facts):
    # Leaf exceptions precede group and wildcard rules. A tie cannot undo a ban.
    matches = []
    for rule in rules:
        a = _specificity(left, rule['from_id'])
        b = _specificity(right, rule['to_id'])
        if a is None or b is None:
            continue
        unknown = _missing(rule.get('when', {}), facts)
        if unknown is not None:
            rank = tuple(x + y for x, y in zip(a, b)) + (int(rule['rule'] == 'deny'),)
            matches.append((rank, unknown, rule))
    certain = max((rank for rank, missing, _ in matches if not missing), default=())
    relevant = [(missing, rule) for rank, missing, rule in matches if rank >= certain]
    allowed = [rule for _, rule in relevant if rule['rule'] in ('allow', 'prefer')]
    if not allowed:
        return None
    # An unresolved recommendation cannot invalidate an already allowed transition.
    assured = any(not missing and rule['rule'] != 'deny' for missing, rule in relevant)
    return {'preferred': any(rule['rule'] == 'prefer' for missing, rule in relevant if not missing),
            'missing': sorted({key for missing, rule in relevant
                               if not assured or rule['rule'] == 'deny' for key in missing}),
            'rules': sorted(rule['id'] for missing, rule in relevant if not missing)}


def _connections(layers, links, facts):
    """Prune backwards from the locked suffix, then forwards from the prefix."""
    outgoing = defaultdict(list)
    for link in links:
        outgoing[link['from_slot'], link['to_slot']].append(link)
    edges = [{} for _ in layers[1:]]
    for i in reversed(range(len(edges))):
        left, right = layers[i], layers[i + 1]
        a, b = left[0]['slot'], right[0]['slot']
        for source in left:
            targets = {}
            for dest in right:
                edge = _edge(source, dest, outgoing[a, b], facts)
                if edge:
                    targets[dest['id']] = edge
            if targets:
                edges[i][source['id']] = targets
        if not edges[i]:
            raise Conflict(f'句位 {a} → {b} 没有可行的衔接。请核对连接条件或调整未锁定的选择。')
        layers[i] = [v for v in left if v['id'] in edges[i]]
    for i, layer in enumerate(edges):
        reachable = {target for v in layers[i] for target in layer[v['id']]}
        layers[i + 1] = [v for v in layers[i + 1] if v['id'] in reachable]
    return edges


def _plain(text, label):
    if (not isinstance(text, str) or not text.strip() or not text.isprintable()
            or re.search(r'[\\%$&#^~_{}]', text)):
        raise Conflict(f'{label} 必须是单行纯文本，不能含 TeX 控制字符。')
    return text


class _Terms:
    """Resolve only referenced concepts, their ancestry and local paper names."""

    def __init__(self, store, terms, facts):
        self.store = store
        self.facts = facts
        self.paper = {t['id']: t for t in terms if t.get('id')}
        self.global_terms = {}
        self.forms = {}

    def load(self, ids):
        pending = set(ids)
        visited = set()
        while pending:
            visited.update(pending)
            missing = pending - self.global_terms.keys()
            if missing:
                for term in self.store.rows('concept', ids=sorted(missing)):
                    self.global_terms[term['id']] = term
            pending = {p for key in pending for p in self.parents(key)} - visited

    def parents(self, key):
        term = self.paper.get(key, self.global_terms.get(key, {}))
        parents = list(term.get('parents', []))
        if term.get('concept'):
            parents.append(term['concept'])
        return parents

    def matches(self, key, concept):
        if not concept:
            return True
        seen = set()
        queue = [key]
        while queue:
            current = queue.pop()
            if current == concept:
                return True
            if current not in seen:
                seen.add(current)
                queue.extend(self.parents(current))
        return False

    def load_forms(self, keys):
        pending = sorted(set(keys) - self.forms.keys())
        if pending:
            self.forms.update((key, []) for key in pending)
            for row in sorted(self.store.rows('expression', concept=pending), key=lambda e: e['id']):
                if _missing(row.get('when', {}), self.facts) is not None:
                    self.forms[row['concept']].append(row)

    def expressions(self, key):
        self.load_forms([key])
        return self.forms[key]

    def resolve(self, spec, value, label):
        if set(_object(value, label)) - {'term', 'form', 'expression'}:
            raise Conflict(f'{label} 仅接受 term、form 和 expression。')
        key = _name(value.get('term'), label)
        form = value.get('form', spec.get('form', 'preferred'))
        if 'expression' in value:
            expression_id = _name(value['expression'], label)
            if key in self.global_terms and 'form' not in value and 'form' not in spec:
                form = next((item['form'] for item in self.expressions(key)
                             if item['id'] == expression_id), None)
                if not form:
                    raise Conflict(f'{label} 找不到适用的表达 {expression_id}。')
        _name(form, label)
        if spec.get('form') and form != spec['form']:
            raise Conflict(f"{label} 需要词形 {spec['form']}。")
        if 'choices' in spec and key not in spec['choices']:
            raise Conflict(f'{label} 不允许术语 {key}。')
        if not self.matches(key, spec.get('concept')):
            raise Conflict(f"{label} 的术语 {key} 不属于概念 {spec['concept']}。")
        if key in self.paper and key in self.global_terms:
            raise Conflict(f'{label} 的术语 ID {key} 在论文和全局库中重名。')
        term = self.paper.get(key, self.global_terms.get(key))
        if not term:
            raise Conflict(f'{label} 找不到术语 {key}。')
        record = {'term': key, 'form': form, 'scope': 'paper' if key in self.paper else 'global'}
        if form == 'preferred' or key in self.paper:
            text = term['preferred'] if form == 'preferred' else term.get('forms', {}).get(form)
            if not text or 'expression' in value:
                raise Conflict(f'{label} 没有可用的规范词形 {key}.{form}。')
        else:
            choices = [e for e in self.expressions(key) if e['form'] == form
                       and ('expression' not in value or e['id'] == value['expression'])]
            if len(choices) != 1:
                raise Conflict(f'{label} 需要唯一适用的表达 {key}.{form}，请核对 expression ID。')
            expression = choices[0]
            unknown = _missing(expression.get('when', {}), self.facts)
            if unknown:
                raise Conflict(f"{label} 缺少表达条件 {', '.join(sorted(unknown))}。")
            text = expression['text']
            record['expression'] = expression['id']
        return _plain(text, label), record


_KEY = r'[A-Za-z0-9][A-Za-z0-9.:_+/-]*'


def _fill(terms, spec, value, label):
    kind = spec['type']
    if kind == 'term':
        return terms.resolve(spec, value, label)
    if kind == 'number' and type(value) in (float, int):
        value = str(value)
    if not isinstance(value, str) or ('choices' in spec and value not in spec['choices']):
        raise Conflict(f'{label} 需要允许的 {kind} 值。')
    if kind == 'number' and re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?', value):
        return value, None
    if kind == 'symbol' and re.fullmatch(r'[A-Za-zΑ-Ωα-ω][A-Za-z0-9]*(?:_[A-Za-z0-9])?', value):
        return '$' + value + '$', None
    if kind in ('citation', 'reference'):
        pattern = _KEY + (f'(?:,{_KEY})*' if kind == 'citation' else '')
        if re.fullmatch(pattern, value):
            return ('\\cite{' if kind == 'citation' else '\\ref{') + value + '}', None
    if kind == 'phrase' and value in spec.get('choices', []):
        return _plain(value, label), None
    raise Conflict(f'{label} 不符合空位类型 {kind}。')


def _path(store, request, slots, selections=None):
    profile = request.get('profile', DEFAULT_PROFILE)
    locked = request.get('locked', {})
    steps = []
    if 'previous' in request:
        steps.append(request['previous'])
    for i, slot in enumerate(slots):
        choice = selections[i]['variant'] if selections else locked.get(slot)
        if slot in locked and choice != locked[slot]:
            raise Conflict(f'句位 {slot} 已锁定为 {locked[slot]}。')
        steps.append({'slot': slot, 'variant': choice})
    if 'next' in request:
        steps.append(request['next'])
    ids = [step['slot'] for step in steps]
    filters = {k: request[k] for k in ('section', 'group') if k in request}
    metadata = {r['id']: r for r in store.rows('slot', profile=profile, ids=slots, **filters)}
    for slot in slots:
        if slot not in metadata:
            raise Conflict(f'当前类型、章节或段落任务下没有句位 {slot}。')
    variants = {v['id']: v for v in store.rows('variant', profile=profile, slots=ids)}
    parents = {v.get('parent') for v in variants.values()}
    by_slot = defaultdict(list)
    for key, v in sorted(variants.items()):
        if key not in parents and v.get('text'):
            by_slot[v['slot']].append(v)
    facts = request.get('facts', {})
    layers = []
    for i, step in enumerate(steps):
        slot, selected = step['slot'], step['variant']
        interior = int('previous' in request) <= i < len(slots) + int('previous' in request)
        bound = request.get('bindings', {}).get(slot, {}) if interior else {}
        layer = []
        for row in by_slot[slot]:
            if selected and selected != row['id']:
                continue
            leaf = _leaf(row, variants)
            if bound.keys() <= leaf['fields'].keys() and _missing(leaf['when'], facts) is not None:
                layer.append(leaf)
        if not layer:
            raise Conflict(f"句位 {slot} 没有满足条件的模板叶子 {selected or ''}，请核对变体、绑定或 facts。")
        layers.append(layer)
    links = store.rows('link', profile=profile, slots=ids[:-1]) if len(ids) > 1 else []
    return metadata, layers, _connections(layers, links, facts)


def _term_ids(fields):
    return {value['term'] for value in fields.values()
            if isinstance(value, dict) and isinstance(value.get('term'), str)}


def _term_view(store, terms, request, specs):
    if not specs:
        return {'terms': []}
    catalog = _Terms(store, terms, request.get('facts', {}))
    requested = set(request.get('term_ids', []))
    ids = requested | {s['concept'] for s in specs if s.get('concept')}
    ids.update(key for spec in specs for key in spec.get('choices', []))
    for fields in request.get('bindings', {}).values():
        ids.update(_term_ids(fields))
    # An open field does not justify loading all global ancestors of every paper entry.
    paper_ids = sorted(catalog.paper.keys() - ids)
    if any(s.get('concept') and 'choices' not in s for s in specs):
        catalog.load(ids | catalog.paper.keys())
        paper_ids = [key for key in paper_ids if any('choices' not in s and catalog.matches(key, s.get('concept'))
                                                    for s in specs)]
    else:
        catalog.load(ids)
        if all('choices' in s for s in specs):
            paper_ids = []
    hidden = paper_ids[_PREVIEW:]
    relevant = {}
    for key in sorted(ids | set(paper_ids[:_PREVIEW])):
        if key in catalog.global_terms or key in catalog.paper:
            forms = {s.get('form') for s in specs if ('choices' not in s or key in s['choices'])
                     and catalog.matches(key, s.get('concept'))}
            if forms:
                relevant[key] = forms
    catalog.load_forms(key for key, forms in relevant.items()
                       if key in catalog.global_terms and forms != {'preferred'})
    result = []
    for key, forms in relevant.items():
        term = catalog.paper.get(key, catalog.global_terms.get(key))
        view = {k: term[k] for k in ('id', 'preferred', 'concept', 'parents', 'meaning', 'scope', 'author_rule')
                if term.get(k)}
        view['library'] = 'paper' if key in catalog.paper else 'global'
        if key in catalog.paper:
            view['forms'] = {k: v for k, v in term.get('forms', {}).items() if None in forms or k in forms}
        elif forms != {'preferred'}:
            view['expressions'] = [{k: e[k] for k in ('id', 'form', 'text', 'when') if k in e}
                                   for e in catalog.expressions(key) if None in forms or e['form'] in forms]
        result.append(view)
    view = {'terms': result}
    if hidden:
        view['term_page'] = {'remaining': len(hidden), 'next': {'term_ids': sorted(requested) + hidden[:_PREVIEW]}}
    return view


def _link_view(layers, edges, visible):
    result = []
    for i, layer in enumerate(edges):
        grouped = defaultdict(list)
        for v in layers[i]:
            if v['id'] in visible[i]:
                signature = tuple((key, edge['preferred'], tuple(edge['missing']))
                                  for key, edge in layer[v['id']].items() if key in visible[i + 1])
                if signature:
                    grouped[signature].append(v['id'])
        for signature, sources in grouped.items():
            row = {'from_slot': layers[i][0]['slot'], 'to_slot': layers[i + 1][0]['slot'],
                   'from': sources, 'to': [key for key, _, _ in signature]}
            preferred = [key for key, flag, _ in signature if flag]
            missing = {key: list(keys) for key, _, keys in signature if keys}
            if preferred:
                row['prefer'] = preferred
            if missing:
                row['needs_facts'] = missing
            result.append(row)
    return result


def prepare(store, terms, request):
    """Return a deterministic local view. Expanding groups never changes reachability."""
    slots = _request(request)
    metadata, layers, edges = _path(store, request, slots)
    visible = [{v['id'] for v in layer} for layer in layers]
    reachable = visible[0]
    expand, used = set(request.get('expand', [])), set(request.get('used', []))
    views, specs = [], []
    for index, slot in enumerate(slots, start=int('previous' in request)):
        options, hidden = [], defaultdict(int)
        candidates = layers[index]
        if index:
            # Keep at least one visible complete path even when IDs sort differently across slots.
            reachable = {key for source in reachable & visible[index - 1] for key in edges[index - 1][source]}
            candidates = sorted(candidates, key=lambda item: item['id'] not in reachable)
        for i, leaf in enumerate(candidates):
            key = leaf['id']
            groups = leaf['groups'] or [key]
            if i >= _PREVIEW and key not in expand and expand.isdisjoint(groups):
                hidden[groups[0]] += 1
                visible[index].remove(key)
                continue
            option = {k: leaf[k] for k in ('id', 'text', 'fields', 'groups', 'when', 'requires', 'defines')
                      if leaf[k] or k == 'fields'}
            if key in used:
                option['used'] = True
            options.append(option)
            specs.extend(field for field in leaf['fields'].values() if field['type'] == 'term')
        view = {key: metadata[slot][key] for key in ('id', 'section', 'group', 'role') if key in metadata[slot]}
        view['options'] = options
        if slot in request.get('bindings', {}):
            view['bindings'] = request['bindings'][slot]
        if hidden:
            view['collapsed'] = [{'group': group, 'count': n, 'expand': [group]} for group, n in hidden.items()]
        views.append(view)
    return {'profile': request.get('profile', DEFAULT_PROFILE), 'slots': views,
            **_term_view(store, terms, request, specs), 'links': _link_view(layers, edges, visible)}


def render(store, terms, request, sentences):
    """Re-resolve and validate the submitted path, retaining only chosen definitions."""
    slots = _request(request)
    _sentences(slots, sentences)
    _, layers, edges = _path(store, request, slots, sentences)
    facts = request.get('facts', {})
    catalog = _Terms(store, terms, facts)
    fields = [sentence['fills'] for sentence in sentences] + list(request.get('bindings', {}).values())
    catalog.load({key for values in fields for key in _term_ids(values)})
    defined = set(request.get('defined', []))
    used = set(request.get('used', []))
    warnings, records, lines, links = [], [], [], []
    for i, (leaf,) in enumerate(layers):
        slot, key = leaf['slot'], leaf['id']
        previous = i == 0 and 'previous' in request
        following = i == len(layers) - 1 and 'next' in request
        unknown = _missing(leaf['when'], facts)
        if i:
            edge = edges[i - 1][layers[i - 1][0]['id']][key]
            unknown.update(edge['missing'])
            links.extend(edge['rules'])
        if unknown:
            raise Conflict(f"句位 {slot} 缺少条件 {', '.join(sorted(unknown))}。")
        missing = set(leaf['requires']) - defined
        if missing and not previous:
            raise Conflict(f"句位 {slot} 尚未定义 {', '.join(sorted(missing))}。")
        defined.update(leaf['defines'])
        if previous or following:
            continue
        fills = sentences[i - int('previous' in request)]['fills']
        bound = request.get('bindings', {}).get(slot, {})
        if any(fills[name] != bound[name] for name in fills.keys() & bound.keys()):
            raise Conflict(f'句位 {slot} 含已绑定的空位，不能改值。')
        fills = {**fills, **bound}
        difference = fills.keys() ^ leaf['fields'].keys()
        if difference:
            raise Conflict(f"句位 {slot} 缺少或多出空位 {', '.join(sorted(difference))}。")
        values, resolved = {}, {}
        for name, spec in leaf['fields'].items():
            values[name], term = _fill(catalog, spec, fills[name], f'{slot}.{name}')
            if term:
                resolved[name] = term
        text = leaf['text']
        line = FIELD.sub(lambda match: values[match[1]], text)
        if key in used or line in lines:
            warnings.append(f'句位 {slot} 重复使用了变体或相同句子 {key}。')
        used.add(key)
        lines.append(line)
        records.append({'slot': slot, 'variant': key, 'template': text, 'fills': fills,
                        'values': values, 'terms': resolved})
    provenance = {'profile': request.get('profile', DEFAULT_PROFILE), 'sentences': records, 'links': links}
    return {'text': '\n'.join(lines), 'provenance': provenance, 'warnings': warnings}
