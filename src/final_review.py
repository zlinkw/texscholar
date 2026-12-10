"""Read saved, author-confirmed TeX sources for an optional final review."""
import argparse
import hashlib
import json
import re
from pathlib import Path

from document_roles import relative_file, scan
from source_review import BEGIN, END, split_state
from terminology import literal_matches, read as read_terminology


def inspect(project, storage, check_duplicates=True, check_integrity=True):
    root = Path(project).resolve(strict=True)
    roles = scan(root, storage)
    if roles['status'] != 'confirmed':
        raise ValueError('论文文件角色尚未确认或结构已变化，请先核对文件角色。')
    facts = {entry['file']: entry for entry in roles['structure']}
    assigned = {entry['file']: entry['roles'] for entry in roles['files']}
    selected = {}
    for kind in ('manuscript', 'response'):
        roots = [entry['file'] for entry in roles['files'] if kind in entry['roles']]
        def visit(name):
            if kind in selected.setdefault(name, set()):
                return
            selected[name].add(kind)
            for child in facts[name]['includes']:
                if 'template' not in assigned.get(child, []):
                    visit(child)
        for name in roots:
            visit(name)
    if not selected:
        raise ValueError('已确认的文件角色中没有正文或回复信。')
    files, lines, integrity, labels, references, resources, terminology_candidates = [], {}, [], set(), [], [], []
    terms = read_terminology(root)['terms']
    for name, kinds in sorted(selected.items()):
        raw = relative_file(root, name).read_bytes()
        text = raw.decode('utf-8-sig')
        if BEGIN in text or END in text:
            before, state, after = split_state(text)
            text = before + re.sub(r'[^\r\n]', ' ', state) + after
        files.append({'file': name, 'roles': sorted(kinds), 'sha256': hashlib.sha256(raw).hexdigest(), 'lines': len(text.splitlines())})
        for index, term in enumerate(terms):
            rule = term.get('author_rule') or {}
            phrases = [('variant', value) for value in dict.fromkeys(term.get('variants', [])) if value]
            if rule.get('enforced') and set(rule['roles']).intersection(kinds):
                phrases += [('author_rule', value) for value in dict.fromkeys(rule['forbidden'])]
            exceptions = [(hit.start(), hit.end()) for value in rule.get('exceptions', [])
                          for hit in re.finditer(re.escape(value), text)]
            for origin, phrase in phrases:
                for hit in literal_matches(phrase, text)[0]:
                    if origin == 'author_rule' and any(a <= hit.start() and hit.end() <= b for a, b in exceptions):
                        continue
                    terminology_candidates.append({'file':name, 'line':text.count('\n', 0, hit.start())+1, 'entry':index+1,
                                                   'expression':phrase, 'preferred':term['preferred'], 'source':origin, 'status':'待核对'})
        if check_integrity:
            for number, line in enumerate(text.splitlines(), 1):
                # These are clues, not findings that the author must change.
                if re.search(r'\b(?:TODO|TBD|XXX|lorem\s+ipsum)\b|\\(?:todo|missingfigure)\s*(?:\[|\{)', line, re.I):
                    integrity.append({'file': name, 'line': number, 'status': '证据不足',
                                      'reason': '疑似占位或待办；须结合引用、注释和实际用途核对。'})
                if re.search(r'\\(?:includegraphics|bibliography|addbibresource)\s*(?:\[[^]]*\]\s*)?\{\s*\}', line):
                    integrity.append({'file': name, 'line': number, 'status': '证据不足',
                                      'reason': '资源参数为空；须核对是否为有效模板或实际缺漏。'})
                # Literal references only. TeX expansion, external labels and
                # graphic search paths require a separate semantic check.
                plain = re.split(r'(?<!\\)%', line, maxsplit=1)[0]
                for hit in re.finditer(r'\\(label|ref|eqref|autoref|cref|Cref)\s*\{([^{}\\%]+)\}', plain):
                    keys = [v.strip() for v in hit[2].split(',') if v.strip()]
                    if hit[1] == 'label': labels.update(keys)
                    else: references.extend((name, number, key) for key in keys)
                for hit in re.finditer(r'\\(?:cite|citep|citet)\s*(?:\[[^]]*\]\s*)?\{([^{}\\%]+)\}', plain):
                    integrity.append({'file':name,'line':number,'status':'未检查',
                                      'reason':'文献引用键需与实际文献源和现稿编译日志核对。'})
                for hit in re.finditer(r'\\(includegraphics|bibliography|addbibresource)\s*(?:\[[^]]*\]\s*)?\{([^{}\\%]+)\}', plain):
                    resources.extend((name, number, hit[1], value.strip()) for value in hit[2].split(',') if value.strip())
        for number, line in enumerate(text.splitlines(), 1) if check_duplicates else ():
            value = line.strip()
            # Only whole plain-text source lines are compared. Commands, comments,
            # and partial fragments need semantic review rather than a guess here.
            if not value or any(c in value for c in '\\%{}') or value[-1:] not in '.!?。！？':
                continue
            for kind in kinds:
                lines.setdefault((kind, value), []).append({'file': name, 'line': number})
    for name, number, key in references:
        if key not in labels:
            integrity.append({'file':name,'line':number,'status':'证据不足',
                              'reason':'未在已确认源文件找到标签 '+key+'；外部文档或动态定义需另行核对。'})
    for name, number, kind, target in resources:
        rel = Path(target)
        if rel.is_absolute() or '..' in rel.parts or ':' in target:
            continue
        extensions = (['.bib'] if kind != 'includegraphics' else ['.pdf','.png','.jpg','.jpeg','.eps']) if not rel.suffix else ['']
        candidates = [(parent / (target+ext)) for parent in ((root/name).parent,root) for ext in extensions]
        if not any(p.resolve().is_relative_to(root) and p.is_file() for p in candidates):
            integrity.append({'file':name,'line':number,'status':'证据不足',
                              'reason':'未在文档目录或项目根找到资源 '+target+'；自定义搜索路径或生成资源需另行核对。'})
    duplicates = [{'role': kind, 'text': text, 'locations': places}
                  for (kind, text), places in lines.items() if len(places) > 1]
    return {'files': files, 'duplicate_candidates': duplicates, 'duplicates_checked': check_duplicates,
            'integrity_candidates': integrity, 'integrity_checked': check_integrity,
            'terminology_candidates': terminology_candidates,
            'unresolved_inputs': [{'file': item['file'], 'inputs': item['unresolved']}
                                  for item in roles['structure'] if item['file'] in selected and item['unresolved']],
            'limits': ('本地仅比较完整纯文本源行；模板、引用和合理复用须人工或 AI 判断。' if check_duplicates else '本地未执行重复检查。') + '跨文件语义、完整重复和实际版面尚未检查。'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', required=True)
    parser.add_argument('--storage', required=True)
    parser.add_argument('--no-duplicates', action='store_true')
    parser.add_argument('--no-integrity', action='store_true')
    args = parser.parse_args()
    print(json.dumps(inspect(args.project, args.storage, not args.no_duplicates, not args.no_integrity), ensure_ascii=False))
