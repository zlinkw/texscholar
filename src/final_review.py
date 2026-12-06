"""Read saved, author-confirmed TeX sources for an optional final review."""
import argparse
import json
import re
from pathlib import Path

from document_roles import relative_file, scan
from source_review import BEGIN, END, split_state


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
    files, lines, integrity = [], {}, []
    for name, kinds in sorted(selected.items()):
        text = relative_file(root, name).read_text(encoding='utf-8-sig')
        if BEGIN in text or END in text:
            before, state, after = split_state(text)
            text = before + re.sub(r'[^\r\n]', ' ', state) + after
        files.append({'file': name, 'roles': sorted(kinds)})
        if check_integrity:
            for number, line in enumerate(text.splitlines(), 1):
                # These are clues, not findings that the author must change.
                if re.search(r'\b(?:TODO|TBD|XXX|lorem\s+ipsum)\b|\\(?:todo|missingfigure)\s*(?:\[|\{)', line, re.I):
                    integrity.append({'file': name, 'line': number, 'status': '证据不足',
                                      'reason': '疑似占位或待办；须结合引用、注释和实际用途核对。'})
                if re.search(r'\\(?:includegraphics|bibliography|addbibresource)\s*(?:\[[^]]*\]\s*)?\{\s*\}', line):
                    integrity.append({'file': name, 'line': number, 'status': '证据不足',
                                      'reason': '资源参数为空；须核对是否为有效模板或实际缺漏。'})
        for number, line in enumerate(text.splitlines(), 1) if check_duplicates else ():
            value = line.strip()
            # Only whole plain-text source lines are compared. Commands, comments,
            # and partial fragments need semantic review rather than a guess here.
            if not value or any(c in value for c in '\\%{}') or value[-1:] not in '.!?。！？':
                continue
            for kind in kinds:
                lines.setdefault((kind, value), []).append({'file': name, 'line': number})
    duplicates = [{'role': kind, 'text': text, 'locations': places}
                  for (kind, text), places in lines.items() if len(places) > 1]
    return {'files': files, 'duplicate_candidates': duplicates, 'duplicates_checked': check_duplicates,
            'integrity_candidates': integrity, 'integrity_checked': check_integrity,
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
