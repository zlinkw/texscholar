"""Read saved, author-confirmed TeX sources for an optional final review."""
import argparse
import json
from pathlib import Path

from document_roles import relative_file, scan


def inspect(project, storage, check_duplicates=True):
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
    files, lines = [], {}
    for name, kinds in sorted(selected.items()):
        text = relative_file(root, name).read_text(encoding='utf-8-sig')
        files.append({'file': name, 'roles': sorted(kinds)})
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
            'unresolved_inputs': [{'file': item['file'], 'inputs': item['unresolved']}
                                  for item in roles['structure'] if item['file'] in selected and item['unresolved']],
            'limits': ('本地仅比较完整纯文本源行；模板、引用和合理复用须人工或 AI 判断。' if check_duplicates else '本地未执行重复检查。') + '跨文件语义、完整重复和实际版面尚未检查。'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--project', required=True)
    parser.add_argument('--storage', required=True)
    parser.add_argument('--no-duplicates', action='store_true')
    args = parser.parse_args()
    print(json.dumps(inspect(args.project, args.storage, not args.no_duplicates), ensure_ascii=False))
