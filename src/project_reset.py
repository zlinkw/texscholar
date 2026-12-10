"""Reset one paper's plugin-owned files while excluding concurrent writers."""
import os
from contextlib import ExitStack
from pathlib import Path
import shutil
import stat

from paper_background import project_reset_transaction
from source_review import WriterBusy, backup_ledger_lock, writer_lock_at

TARGETS = (('state.json', False), ('objects', True), ('terminology.json', False),
           ('automatic-backup.json', False), ('automatic-index', False), ('requests', True))


class ProjectResetNotStarted(ValueError):
    """A reset failed before deleting any project-owned data."""


def _inspect(path, directory):
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    if stat.S_ISLNK(info.st_mode) or path.is_junction():
        raise ValueError(f'项目数据不能是链接：{path.name}')
    if directory != stat.S_ISDIR(info.st_mode):
        raise ValueError(f'项目数据类型异常：{path.name}')
    if not directory and not stat.S_ISREG(info.st_mode):
        raise ValueError(f'项目数据不能是特殊文件：{path.name}')
    if directory:
        for child in path.iterdir():
            child_info = child.lstat()
            if stat.S_ISLNK(child_info.st_mode) or child.is_junction():
                raise ValueError(f'项目数据不能是链接：{child.name}')
            if not stat.S_ISDIR(child_info.st_mode) and not stat.S_ISREG(child_info.st_mode):
                raise ValueError(f'项目数据不能是特殊文件：{child.name}')
            child_is_dir = stat.S_ISDIR(child_info.st_mode)
            _inspect(child, child_is_dir)
    return True


def clear_project(root, storage, owner, roles_revision, background_revision):
    root = Path(root).resolve(strict=True)
    review = root / '.codex-review'
    try:
        review.lstat()
    except FileNotFoundError:
        review_exists = False
    else:
        review_exists = True
        if review.is_symlink() or review.is_junction() or not review.is_dir() or review.resolve(strict=True) != review:
            raise ValueError('项目审核目录不是核实的普通目录。')
    targets = [(review / name, is_dir) for name, is_dir in TARGETS]
    for target, is_dir in targets:
        if target.parent != review:
            raise ValueError('项目数据不在审核目录的直接子项位置。')
        _inspect(target, is_dir)
    mutation_started = False
    try:
        with project_reset_transaction(storage, root, owner, roles_revision, background_revision) as result:
            with ExitStack() as locks:
                if review_exists:
                    locks.enter_context(writer_lock_at(review))
                    locks.enter_context(backup_ledger_lock(review))
                for target, is_dir in targets:
                    _inspect(target, is_dir)
                # Taking either file lock creates .codex-review. A project with
                # no plugin state must remain untouched on disk during reset.
                for target, is_dir in targets:
                    if not _inspect(target, is_dir):
                        continue
                    parent = target.parent.resolve(strict=True)
                    if parent != review:
                        raise ValueError('项目数据父目录发生变化，停止清空。')
                    previous = Path.cwd()
                    try:
                        os.chdir(parent)
                        if Path.cwd().resolve(strict=True) != review:
                            raise ValueError('项目数据父目录核验失败。')
                        leaf = target.name
                        mutation_started = True
                        if is_dir:
                            shutil.rmtree('./' + leaf)
                        else:
                            Path('./' + leaf).unlink()
                    finally:
                        os.chdir(previous)
            # Database commit follows context exit. An error there must keep
            # the host reservation, even when no filesystem targets existed.
            mutation_started = True
        return result
    except WriterBusy as error:
        if mutation_started:
            raise
        raise ProjectResetNotStarted('PROJECT_RESET_NOT_STARTED: ' + str(error)) from error
    except Exception as error:
        if not mutation_started:
            raise ProjectResetNotStarted('PROJECT_RESET_NOT_STARTED: ' + str(error)) from error
        raise


def main():
    import sys
    try:
        print(clear_project(sys.argv[1], sys.argv[2], sys.argv[3],
                            int(sys.argv[4]), int(sys.argv[5])))
    except ProjectResetNotStarted as error:
        print(str(error), file=sys.stderr)
        return 3
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

