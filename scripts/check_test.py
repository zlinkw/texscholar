"""Check the development runner without writing to a real external path."""
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from build import build
from test_paths import BASE, ROOT, fixture_root, prepare, run_directory


class TestDirectories(unittest.TestCase):
    def test_group_and_child_process_share_one_run(self):
        run = run_directory()
        self.assertEqual(run.parent, BASE)
        self.assertEqual(fixture_root(), run / 'fixtures' / 'py')
        self.assertEqual(Path(tempfile.gettempdir()), run / 'tmp')
        self.assertEqual(Path.home(), run / 'home')
        self.assertEqual(Path(os.environ['OPENSKYDIVE_TEST_HOME']), run / 'vscode')
        subprocess.run([sys.executable, '-B', '-X', 'utf8', str(ROOT / 'src/test_paths.py')], check=True)

    def test_unsafe_paths_rejected_before_creation(self):
        with patch.object(Path, 'mkdir', side_effect=AssertionError('unexpected mkdir')):
            for name in ('', '.', '..', '../escape', 'a/b', 'bad.', 'C:run'):
                with self.subTest(name=name), self.assertRaises(ValueError):
                    run_directory(name)
            for path in (Path(ROOT.anchor), Path('latex-writing-checks/relative'), BASE,
                         ROOT / 'other-latex-writing-checks' / 'run', BASE / 'run' / '..' / 'escape'):
                with self.subTest(path=path), patch.dict(os.environ, LOCAL_LATEX_TEST_ROOT=str(path)):
                    with self.assertRaises(ValueError):
                        prepare(run_directory())
                    with self.assertRaises(ValueError):
                        build(path)
            with patch.dict(os.environ, SOURCE_REVIEW_FIXTURES=str(ROOT)):
                with self.assertRaises(ValueError):
                    prepare(run_directory())

    def test_direct_tests_reject_missing_or_redirected_environment(self):
        with patch.dict(os.environ):
            del os.environ['SOURCE_REVIEW_FIXTURES']
            with self.assertRaises(ValueError):
                fixture_root()
        with patch.dict(os.environ, TEMP=str(ROOT)):
            with self.assertRaises(ValueError):
                fixture_root()

    def test_redirected_subdirectory_stops_the_whole_preflight(self):
        run = run_directory()
        original = Path.lstat

        def inspect(path):
            if path == run / 'home' / 'AppData':
                return SimpleNamespace(st_mode=stat.S_IFDIR, st_file_attributes=stat.FILE_ATTRIBUTE_REPARSE_POINT)
            return original(path)

        with patch.object(Path, 'lstat', inspect), patch.object(Path, 'mkdir', side_effect=AssertionError('unexpected mkdir')):
            with self.assertRaisesRegex(ValueError, 'AppData'):
                prepare(run)
