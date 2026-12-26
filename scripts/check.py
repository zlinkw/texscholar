"""Run one bounded validation group and retain its full logs and real status."""
from pathlib import Path
import argparse
import os
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parent.parent
GROUPS = {
    'editor': ['library_review.test.js', 'terminology.test.js', 'review_host_edit.test.js', 'review_host_registry.test.js', 'review_host_transaction.test.js', 'review_host_legacy.test.js', 'core.test.js', 'extension.test.js', 'navigation.test.js', 'chktex_actions.test.js', 'quick_actions.test.js',
               'document_roles.test.js', 'inline_review.test.js', 'agent_handoff.test.js', 'candidate_panel.test.js', 'review_workbench.test.js', 'review_math.test.js', 'setup.test.js', 'questions.test.js', 'writing.test.js', 'preferences_ui.test.js', 'preferences_transfer.test.js', 'pdf_navigation.test.js', 'menu_commands.test.js', 'final_review_report.test.js', 'final_review_requirements.test.js', 'final_review_skill.test.js', 'review_list_view.test.js'],
    'backup': ['backup.test.js', 'export_groups.test.js'],
    'backend': ['writing_store_test', 'draft_engine_test', 'writing_tasks_test', 'terminology_test', 'document_roles_test', 'native_review_test', 'source_review_test', 'mcp_test', 'review_facts_test', 'review_excerpts_test', 'final_review_test', 'review_color_marks_test', 'review_header_migration_test', 'review_option_migration_test'],
    'pdf': ['review_pdf_test.ReviewUnits', 'review_pdf_test.ReviewPDF', 'review_pdf_batch_test'],
    'translation': ['review_translate_test'],
}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--group', choices=GROUPS, required=True)
parser.add_argument('--node', default='node')
args = parser.parse_args()
env = {k: v for k, v in os.environ.items() if k.upper() not in
       {'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'}}
if 'LOCAL_LATEX_TEST_ROOT' not in env or 'latex-writing-checks' not in env['LOCAL_LATEX_TEST_ROOT']:
    raise SystemExit('Set LOCAL_LATEX_TEST_ROOT to an isolated latex-writing-checks directory, never a paper project.')
out = Path(env['LOCAL_LATEX_TEST_ROOT']) / (args.group + '-' + uuid.uuid4().hex)
out.mkdir(parents=True)
env.setdefault('SOURCE_REVIEW_FIXTURES', str(out / 'fixtures'))
env['PYTHONPATH'] = os.pathsep.join(([str(ROOT / 'scripts' / 'test-support')] if args.group != 'editor' else []) + [str(ROOT / 'src')])
env['PYTHONUTF8'] = '1'
env['LOCAL_LATEX_PYTHON'] = sys.executable
command = ([args.node, '--test', '--test-concurrency=1', *GROUPS[args.group]] if args.group in ('editor', 'backup')
           else [sys.executable, '-X', 'utf8', '-m', 'unittest', *GROUPS[args.group], '-v'])
result = subprocess.run(command, cwd=ROOT / 'src', env=env, capture_output=True)
(out / 'stdout.log').write_bytes(result.stdout)
(out / 'stderr.log').write_bytes(result.stderr)
print(result.stdout.decode('utf-8', errors='replace'))
print(result.stderr.decode('utf-8', errors='replace'))
print('LOGS', out)
print('EXIT', result.returncode)
sys.exit(result.returncode)
