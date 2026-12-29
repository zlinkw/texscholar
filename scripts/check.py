"""Run one bounded validation group and retain its full logs and real status."""
from pathlib import Path
import argparse
import os
import site
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'src'))
from test_paths import prepare, run_directory
GROUPS = {
    'editor': ['writing_transfer.test.js', 'writing_transfer_host.test.js', 'library_review.test.js', 'terminology.test.js', 'review_host_edit.test.js', 'review_host_registry.test.js', 'review_host_transaction.test.js', 'core.test.js', 'extension.test.js', 'navigation.test.js', 'chktex_actions.test.js', 'quick_actions.test.js',
               'document_roles.test.js', 'inline_review.test.js', 'agent_handoff.test.js', 'review_workbench.test.js', 'review_math.test.js', 'setup.test.js', 'questions.test.js', 'writing.test.js', 'preferences_ui.test.js', 'preferences_transfer.test.js', 'pdf_navigation.test.js', 'menu_commands.test.js', 'final_review_requirements.test.js', 'review_list_view.test.js'],
    'backup': ['backup.test.js', 'export_groups.test.js'],
    'backend': ['library_transfer_test', 'project_transfer_test', 'writing_store_test', 'draft_engine_test', 'writing_tasks_test', 'terminology_test', 'document_roles_test', 'native_review_test', 'source_review_test', 'mcp_test', 'mcp_catalog_test', 'review_facts_test', 'review_excerpts_test', 'final_review_test', 'review_color_marks_test'],
    'pdf': ['review_pdf_test.ReviewUnits', 'review_pdf_test.ReviewPDF', 'review_pdf_batch_test'],
    'translation': ['review_translate_test'],
    'publish': ['publish_release_test', 'check_test'],
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--group', choices=GROUPS)
    action.add_argument('--prepare', action='store_true', help='Create a run and print its path')
    action.add_argument('--exec', dest='command', nargs=argparse.REMAINDER, help='Run a diagnostic from the run directory')
    parser.add_argument('--run-id')
    parser.add_argument('--node', default='node')
    parser.add_argument('tests', nargs='*', help='Optional group-specific test names and flags after --')
    args = parser.parse_args()
    if args.command == [] or (args.tests and not args.group):
        parser.error('Expected a diagnostic command or a test group')
    try:
        run = run_directory(args.run_id)
        paths = prepare(run)
    except ValueError as error:
        parser.error(str(error))
    if args.prepare:
        print(run)
        return 0
    env = {k: v for k, v in os.environ.items() if k.upper() not in
           {'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'}}
    modules = [ROOT / 'src']
    if args.group in ('backup', 'backend', 'pdf', 'translation'):
        modules.insert(0, ROOT / 'scripts' / 'test-support')
    # A simulated APPDATA hides user-installed test dependencies such as pypdf.
    if args.group in ('pdf', None) and site.getusersitepackages() in sys.path:
        modules.append(site.getusersitepackages())
    env.update(paths, PYTHONPATH=os.pathsep.join(map(str, modules)), PYTHONUTF8='1',
               PYTHONDONTWRITEBYTECODE='1', LOCAL_LATEX_PYTHON=sys.executable,
               GIT_CEILING_DIRECTORIES=str(run), GIT_CONFIG_GLOBAL=os.devnull)
    if os.name == 'nt':
        env['HOMEDRIVE'], env['HOMEPATH'] = os.path.splitdrive(env['USERPROFILE'])
    command, cwd = args.command, run
    if args.group:
        cwd = ROOT / ('scripts' if args.group == 'publish' else 'src')
        tests = args.tests or GROUPS[args.group]
        command = ([args.node, '--test', '--test-concurrency=1', *tests] if args.group in ('editor', 'backup')
                   else [sys.executable, '-B', '-X', 'utf8', '-m', 'unittest', '-v', *tests])
    out = run / 'logs' / f'{args.group or "diagnostic"}-{uuid.uuid4().hex[:8]}'
    out.mkdir()
    print('RUN', run, flush=True)
    print('LOGS', out, flush=True)
    with (out / 'stdout.log').open('xb') as stdout, (out / 'stderr.log').open('xb') as stderr:
        result = subprocess.run(command, cwd=cwd, env=env, stdout=stdout, stderr=stderr)
    (out / 'exit').write_text(str(result.returncode), encoding='utf-8')
    for name in ('stdout.log', 'stderr.log'):
        print((out / name).read_text(encoding='utf-8', errors='replace'))
    print('EXIT', result.returncode)
    return result.returncode


if __name__ == '__main__':
    sys.exit(main())
