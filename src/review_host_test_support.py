"""In-process host fixture for backend tests; real editor tests are separate."""
import base64
import json
from pathlib import Path
from review_host_client import HostError


class FakeHostSession:
    def __init__(self, root, *, storage=None, reserve=True):
        self.root = Path(root)
        self.storage = Path(storage) if storage else self.root
        self.reserve = reserve

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def check(self):
        pass

    def editor_command(self, operation):
        raise HostError('Editor commands require a registered VS Code host')

    def management_operation(self, method):
        raise HostError('Editor management requires a registered VS Code host')

    def plugin_operation(self, operation):
        if operation.get('action') == 'paper_background':
            import paper_background
            method = paper_background.read if operation.get('method') == 'read' else paper_background.write
            if operation.get('method') == 'read':
                return method(self.storage, self.root, operation['state'])
            return method(self.storage, self.root, operation['state'], operation['revision'], operation['entries'])
        raise HostError('Plugin host operation is unavailable in this fixture')

    @staticmethod
    def write(path, raw):
        path.write_bytes(raw)

    def object(self, commit):
        value = json.loads((self.root / '.codex-review' / 'objects' / f'{commit}.json').read_bytes())
        return {key: base64.b64decode(data, validate=True) for key, data in value['files'].items()}

    def apply_roles(self, plan):
        decode = lambda value: base64.b64decode(value, validate=True)
        owner = self.root / plan['owner']
        if plan['kind'] != 'profile-check' or plan['files'] or plan['owner_before'] != plan['owner_after']:
            raise HostError('expected read-only role check')
        checks = [(self.root / item['file'], decode(item['before'])) for item in plan['checks']]
        if owner.read_bytes() != decode(plan['owner_before']) or any(path.read_bytes() != before for path, before in checks):
            raise HostError('fixture source changed')
        return {'owner': plan['owner']}

    def apply(self, state_sha, commit, final_raw, recover=False):
        from source_review import digest
        state_path = self.root / '.codex-review' / 'state.json'
        state_raw = state_path.read_bytes()
        if digest(state_raw) != state_sha:
            raise HostError('fixture state changed')
        state, obj = json.loads(state_raw), self.object(commit)
        files = []
        for index, rel in enumerate(state['transaction']['files']):
            path = self.root / rel
            before, after = obj[f'{index}-old'], obj[f'{index}-new']
            actual = path.read_bytes()
            if actual != before and not (recover and actual == after):
                raise HostError('author/concurrent edits')
            files.append((path, actual, after))
        for index, rel in enumerate(state['transaction'].get('checks', [])):
            if (self.root / rel).read_bytes() != obj[f'check-{index}']:
                raise HostError('fixture check changed')
        resources = []
        for index, rel in enumerate(state['transaction'].get('created', [])):
            path, after = self.root / rel, obj[f'resource-{index}-new']
            if Path(rel).name != 'texscholar-excerpt.sty' or '..' in Path(rel).parts or path.is_symlink():
                raise HostError('fixture resource path')
            if path.exists() and not (recover and path.is_file() and path.read_bytes() == after):
                raise HostError('fixture resource changed')
            resources.append((path, after))
        for path, after in resources:
            if not path.exists():
                with path.open('xb') as stream:
                    stream.write(after)
        for path, actual, after in files:
            if actual != after:
                self.write(path, after)
        self.write(state_path, final_raw)
        return {'sha256':digest(final_raw)}


def fixture_block(review, spec):
    """Register the complete source lines around a fixture's exact excerpt."""
    from source_review import locate
    name = spec['file']
    source = review.read(name)
    a, b = locate(source, spec['before'], spec.get('left', ''), spec.get('right', ''))
    from review_blocks import safe_boundaries
    boundaries = sorted(safe_boundaries(source))
    start = max(x for x in boundaries if x <= a)
    end = min(x for x in boundaries if x >= b and x > start)
    for key, block in review.state.get('blocks', {}).items():
        if block['file'] == name:
            row = review.block_row(source, name, key)
            if row['start'] <= a <= b <= row['end']:
                return key, a, b
    _, result = review.prepare_block({'file':name, 'start':start, 'end':end,
        'kind':'group' if '\n\n' in source[start:end] else 'paragraph',
        'source_revision':review.source_digest(source)})
    return result['block_id'], a, b


def fixture_operation(review, method, *args):
    if method in ('propose', 'propose_options') and len(args) == 1 and 'block_id' not in args[0]:
        spec = dict(args[0])
        spec['block_id'], a, b = fixture_block(review, spec)
        row = review.block_row(review.read(spec['file']), spec['file'], spec['block_id'])
        spec['left'] = review.read(spec['file'])[row['start']:a]
        spec['right'] = review.read(spec['file'])[b:row['end']]
        args = (spec,)
    if method == 'decide' and len(args) == 2:
        args = (*args, {i:review.state['edits'][i]['versions'][-1] for i in args[0]+args[1]})
    return getattr(review, method)(*args)
