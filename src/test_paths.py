"""Shared output boundary for development commands and test fixtures only."""
from pathlib import Path, PureWindowsPath
import os
import re
import stat
import uuid

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'temp' / 'latex-writing-checks'


def check_path(path):
    if not path.is_absolute() or not path.is_relative_to(BASE) or '..' in path.parts:
        raise ValueError(f'Expected an absolute test path below {BASE}, got {path}')
    parts = path.relative_to(BASE).parts
    if not parts:
        raise ValueError(f'Missing run ID below {BASE}')
    for name in parts:
        reserved = os.path.isreserved(name) if hasattr(os.path, 'isreserved') else PureWindowsPath(name).is_reserved()
        if not re.fullmatch(r'[\w-][\w.-]*', name) or name.endswith('.') or reserved:
            raise ValueError(f'Invalid test path component: {name!r}')
    current = ROOT
    for name in path.relative_to(ROOT).parts:
        current /= name
        try:
            info = current.lstat()
        except FileNotFoundError:
            break
        if not stat.S_ISDIR(info.st_mode) or getattr(info, 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
            raise ValueError(f'Expected a regular test directory: {current}')
    return BASE / parts[0]


def run_directory(run_id=None):
    if run_id is None and 'LOCAL_LATEX_TEST_ROOT' in os.environ:
        path = Path(os.environ['LOCAL_LATEX_TEST_ROOT'])
        run = check_path(path)
        if path not in (run, run / 'fixtures'):
            raise ValueError(f'Invalid LOCAL_LATEX_TEST_ROOT: {path}')
        return run
    name = uuid.uuid4().hex[:12] if run_id is None else run_id
    if not name or Path(name).name != name:
        raise ValueError(f'Invalid run ID: {name!r}')
    return check_path(BASE / name)


def directories(run):
    home = run / 'home'
    return {
        'TEXSCHOLAR_TEST_RUN': run,
        'LOCAL_LATEX_TEST_ROOT': run / 'fixtures',
        'SOURCE_REVIEW_FIXTURES': run / 'fixtures' / 'py',
        'TEMP': run / 'tmp', 'TMP': run / 'tmp', 'TMPDIR': run / 'tmp',
        'HOME': home, 'USERPROFILE': home, 'APPDATA': home / 'AppData' / 'Roaming',
        'LOCALAPPDATA': home / 'AppData' / 'Local', 'CODEX_HOME': home / 'codex',
        'XDG_CONFIG_HOME': home / 'config', 'XDG_CACHE_HOME': home / 'cache',
        'XDG_DATA_HOME': home / 'data', 'OPENSKYDIVE_TEST_HOME': run / 'vscode',
    }


def prepare(run):
    paths = directories(run)
    for key in ('LOCAL_LATEX_TEST_ROOT', 'SOURCE_REVIEW_FIXTURES'):
        if key in os.environ:
            value = Path(os.environ[key])
            if value != paths[key] and not (key == 'LOCAL_LATEX_TEST_ROOT' and value == run):
                raise ValueError(f'{key} conflicts with run directory {run}')
    targets = {*paths.values(), run / 'logs', run / 'scripts', run / 'build'}
    for path in targets:
        check_path(path)
    for path in targets:
        path.mkdir(parents=True, exist_ok=True)
    return {k: str(v) for k, v in paths.items()}


def fixture_root():
    """Direct test invocations must inherit the same prepared environment."""
    run = run_directory()
    paths = directories(run)
    for key, path in paths.items():
        if os.environ.get(key) != str(path) or not path.is_dir() or path.resolve() != path:
            raise ValueError(f'Invalid {key}. Run tests through scripts/check.py.')
    return paths['SOURCE_REVIEW_FIXTURES']


if __name__ == '__main__':
    fixture_root()
