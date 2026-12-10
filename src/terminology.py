"""Current project terminology shared by the author and writing assistant."""
import json
from pathlib import Path
from source_review import Conflict, digest


def read(root):
    root = Path(root).resolve(strict=True)
    directory = root / '.codex-review'
    path = directory / 'terminology.json'
    for target in (directory, path):
        if target.is_symlink() or target.is_junction():
            raise Conflict('术语库不能使用链接。')
    if not path.exists():
        return {'file': '.codex-review/terminology.json', 'sha256': None, 'terms': []}
    if not directory.is_dir() or not path.is_file():
        raise Conflict('术语库路径类型异常。')
    raw = path.read_bytes()
    try:
        data = json.loads(raw.decode('utf-8-sig'))
    except (ValueError, UnicodeError) as error:
        raise Conflict('术语库必须是有效 UTF-8 JSON：' + str(error)) from error
    validate(data)
    return {'file': '.codex-review/terminology.json', 'sha256': digest(raw), 'terms': data['terms']}


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get('terms'), list):
        raise Conflict('术语库需要 terms 数组。')
    for term in data['terms']:
        if (not isinstance(term, dict) or not isinstance(term.get('preferred'), str)
                or not term['preferred'].strip()
                or any(not isinstance(term.get(key, ''), str) for key in ('meaning', 'scope', 'source'))
                or not isinstance(term.get('variants', []), list)
                or any(not isinstance(value, str) for value in term.get('variants', []))):
            raise Conflict('词条需要非空 preferred；meaning、scope、source 为文字，variants 为文字数组。')
