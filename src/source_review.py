#!/usr/bin/env python3
"""Original-source author review. Immutable local snapshots, one embedded state, no index writes.

All mutators preview by default; apply requires the exact SHA256 of the state file.
This is an author-decision ledger and conservative scoped patcher, not a merge tool.
"""
import argparse
import base64
import copy
import difflib
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid
from contextlib import contextmanager, nullcontext, ExitStack
from review_state_io import read_snapshot_bytes, replace_open_file

BEGIN = "% CODEX-REVIEW-STATE-BEGIN"
END = "% CODEX-REVIEW-STATE-END"
DATA = "% CODEX-REVIEW-DATA "


def protected_feedback(edit):
    notes = edit.get('requests', [])
    identities = {(n.get('id'), n.get('version')) for n in notes if n.get('id') and n.get('version')}
    previous = (edit.get('previous_feedback') or {}).get('requests', [])
    if edit.get('status') in ('accepted', 'rejected'):
        return any(n.get('held', False) for n in [*notes, *previous])
    closed = {'resolved', 'closed-by-author-acceptance', 'closed-by-author-rejection'}
    return any(n.get('status') not in closed or n.get('held', False) for n in notes) or any(
        n.get('held', False) or (n.get('id'), n.get('version')) not in identities and n.get('status') not in closed for n in previous)
PENDING = {"pending", "rework"}


def feedback_notes(edit):
    """Return unresolved notes, preferring a held mirror of the same identity."""
    notes = [*edit.get('requests', []), *(edit.get('previous_feedback') or {}).get('requests', [])]
    selected = {}
    for note in notes:
        if not note.get('held', False) and (edit.get('status') not in PENDING or note.get('status') not in ('open', 'addressed-pending-review')):
            continue
        key = (note.get('id'), note.get('version'))
        if key not in selected or note.get('held', False) and not selected[key].get('held', False):
            selected[key] = note
    return list(selected.values())


def discard_completed_feedback(edit):
    """Discard decided notes while preserving all explicitly held notes."""
    if edit.get('status') not in ('accepted', 'rejected'):
        return []
    removed = []
    for source, container in (('requests', edit), ('previous_feedback', edit.get('previous_feedback') or {})):
        key = 'requests'
        if key not in container:
            continue
        notes = container[key]
        removed.extend({'source':source, 'id':n.get('id'), 'version':n.get('version')} for n in notes if not n.get('held', False))
        container[key] = [n for n in notes if n.get('held', False)]
        if source == 'previous_feedback' and not container[key]:
            edit.pop('previous_feedback', None)
    return removed


class Conflict(ValueError):
    pass


def source_line_ending(text, empty='\n'):
    endings = set(re.findall(r'\r\n|\r|\n', text))
    if '\r' in endings or len(endings) > 1:
        return None
    return next(iter(endings), empty)


def with_line_ending(value, ending):
    return re.sub(r'\r\n|\r|\n', lambda _: ending, value)

class BatchConflict(Conflict):
    def __init__(self, conflicts):
        self.conflicts = conflicts
        super().__init__('Batch preflight failed; no decisions saved: ' + json.dumps(conflicts, ensure_ascii=False))


class SyncConflict(Conflict):
    """An individual saved item needs author reconciliation."""


class FieldConflict(Conflict):
    def __init__(self, field, message):
        super().__init__(message)
        self.field = field


class OverlapConflict(Conflict):
    def __init__(self, id_, version, file):
        super().__init__(f'Overlapping unresolved edits: existing ID {id_}; rework that item if appropriate, never auto-merge or accept')
        self.id, self.version, self.file = id_, version, file


class WriterBusy(Conflict):
    pass


class DecisionEntryBusy(Conflict):
    pass


class DecisionSourceChanged(Conflict):
    pass


class TransactionLineEndingBeforeStart(Conflict):
    pass


@contextmanager
def writer_lock_at(parent, name='writer.lock'):
    """Share the existing project writer lock with metadata-only configuration."""
    if parent.is_symlink() or parent.is_junction():
        raise Conflict('审核锁目录不能是链接。')
    parent.mkdir(exist_ok=True)
    lock = parent / name
    if lock.is_symlink() or lock.is_junction():
        raise Conflict('审核锁文件不能是链接。')
    with lock.open('a+b') as stream:
        if os.name == 'nt':
            import msvcrt
            acquire = lambda: msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            release = lambda: msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            acquire = lambda: fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            release = lambda: fcntl.flock(stream.fileno(), fcntl.LOCK_UN)
        stream.seek(0)
        try:
            acquire()
        except OSError as error:
            if error.errno not in ((errno.EACCES,) if os.name == 'nt' else (errno.EACCES, errno.EAGAIN)):
                raise
            raise WriterBusy('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。') from error
        try:
            yield
        finally:
            stream.seek(0)
            release()


def backup_ledger_lock(parent):
    return writer_lock_at(parent, 'backup-ledger.lock')


@contextmanager
def decision_entry_lock(review):
    with ExitStack() as stack:
        try:
            stack.enter_context(review.writer_lock())
        except WriterBusy as error:
            raise DecisionEntryBusy(str(error)) from error
        yield


def snapshot_bytes(files):
    return json.dumps({'files': {name: base64.b64encode(data).decode('ascii') for name, data in sorted(files.items())}},
                      ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')


def store_file_snapshot(object_root, files):
    """Write one immutable local review object shared by source transactions."""
    for component in (object_root, object_root.parent):
        if component.is_symlink() or component.is_junction():
            raise Conflict('Review object storage cannot be a link')
    raw = snapshot_bytes(files)
    oid = digest(raw)
    object_root.mkdir(parents=True, exist_ok=True)
    target = object_root / (oid + '.json')
    if target.exists():
        if target.is_symlink() or target.is_junction() or target.read_bytes() != raw:
            raise Conflict('Immutable review object does not match its identity')
    else:
        with target.open('xb') as stream:
            stream.write(raw); stream.flush(); os.fsync(stream.fileno())
    return oid


def digest(data):
    return hashlib.sha256(data).hexdigest()


def letters(n):
    result = ""
    while n:
        n, r = divmod(n - 1, 26)
        result = chr(97 + r) + result
    return result


def word_changes(before, after):
    """Word/punctuation-level spans; equal tokens are never included in markup."""
    pattern = r"\\[A-Za-z@]+|[^\W_]+|_+|\s+|."
    a, b = re.findall(pattern, before, re.S), re.findall(pattern, after, re.S)
    offsets_a, offsets_b = [0], [0]
    for token in a:
        offsets_a.append(offsets_a[-1] + len(token))
    for token in b:
        offsets_b.append(offsets_b[-1] + len(token))
    return [{"kind": tag, "old_start": offsets_a[i], "old_end": offsets_a[j],
             "new_start": offsets_b[k], "new_end": offsets_b[l]}
            for tag, i, j, k, l in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes()
            if tag != "equal"]


def change_scope(before, after, changes):
    """Display-only counts using the PDF's TeX-aware boundaries; never a size gate."""
    from review_pdf import _unit_spans
    counts = {}
    try:
        for side, text in (('old', before), ('new', after)):
            units = _unit_spans(text)
            for kind, name in (('prose', 'sentences'), ('environment', 'environments')):
                counts[side + '_' + name] = sum(
                    1 for unit in units if unit['kind'] == kind and unit['text'].strip() and any(
                        max(unit['start'], change[side + '_start']) < min(unit['end'], change[side + '_end'])
                        and before[change['old_start']:change['old_end']].strip() != after[change['new_start']:change['new_end']].strip()
                        for change in changes))
    except ValueError as error:
        return {'error': str(error)}
    return counts


def review_visible(text):
    lines = []
    for line in text.splitlines():
        comment_only = False
        for pos, char in enumerate(line):
            if char != '%':
                continue
            slashes, previous = 0, pos - 1
            while previous >= 0 and line[previous] == '\\':
                slashes += 1
                previous -= 1
            if slashes % 2 == 0:
                comment_only = not line[:pos].strip()
                line = line[:pos]
                break
        if not comment_only:
            lines.append(line)
    return '\n'.join(lines).strip()


def complete_review_list(text):
    visible = review_visible(text)
    match = re.match(r'^\\begin\{(itemize|enumerate|description)\}', visible)
    if not match or not visible.endswith('\\end{' + match[1] + '}'):
        return False
    try:
        validate_review_group(text)
    except Conflict:
        return False
    # The matching outer environment must cover the entire selection.
    stack = []
    for token in re.finditer(r'\\(begin|end)\{([^{}]+)\}', visible):
        if token[1] == 'begin': stack.append(token[2])
        elif not stack or stack.pop() != token[2]: return False
        if not stack and token.end() != len(visible): return False
    return not stack


def validate_review_group(text):
    """Validate one explicitly selected prose/list group without independent displays."""
    visible = review_visible(text)
    if re.search(r'\\\[|\\\]|\$\$', visible) or any(
            token[2] not in {'itemize', 'enumerate', 'description'}
            for token in re.finditer(r'\\(begin|end)\{([^{}]+)\}', visible)):
        raise Conflict('整组审核只能包含连续正文或标准列表；公式、图表等独立内容请单独审核。')
    from review_blocks import safe_boundaries
    try:
        safe_boundaries(text)
    except ValueError as error:
        raise Conflict('整组审核的 LaTeX 结构不完整：' + str(error)) from error


def validate_review_unit(text):
    """A new decision normally contains one paragraph or one complete display/list."""
    visible = review_visible(text)
    if not visible:
        return
    if complete_review_list(text):
        return
    stack, whole_environment = [], False
    tokens = list(re.finditer(r'\\(begin|end)\{([^{}]+)\}', visible))
    if tokens and tokens[0].start() == 0 and tokens[0][1] == 'begin':
        for token in tokens:
            if token[1] == 'begin':
                stack.append(token[2])
            elif not stack or stack.pop() != token[2]:
                break
            if not stack:
                whole_environment = token.end() == len(visible) and tokens[0][2] in {
                    'equation', 'equation*', 'align', 'align*', 'alignat', 'alignat*', 'flalign', 'flalign*', 'aligned', 'gather', 'gather*', 'gathered',
                    'multline', 'multline*', 'displaymath', 'math', 'split', 'array',
                    'figure', 'figure*', 'table', 'table*', 'tabular', 'tabular*', 'tabularx',
                    'algorithm', 'algorithm*', 'tikzpicture', 'picture'}
                break
    whole_display = ((visible.startswith(r'\[') and visible.endswith(r'\]') and visible.count(r'\[') == 1)
                     or (visible.startswith('$$') and visible.endswith('$$') and visible.count('$$') == 2))
    if whole_environment or whole_display:
        return
    if re.search(r'\n[ \t]*\n', visible) or re.search(r'\\(?:begin|end)\{|\\par\b|\\\[|\\\]|\$\$', visible):
        raise Conflict('修订范围过大：普通审核最多一个自然段；作者明确选定的连续多段可使用整组审核。公式、图注、表注或其他独立格式必须单独编号，不能与前后正文打包。原文和已发编号未改变。')


def validate_response_content(text):
    """Keep a complete response structurally inside its existing source boundary."""
    from review_blocks import safe_boundaries
    try:
        safe_boundaries(text)
    except ValueError as error:
        raise Conflict('回复内容的 LaTeX 结构不完整：' + str(error)) from error


def split_state(text):
    starts = list(re.finditer(r"(?m)^" + re.escape(BEGIN) + r"(?=\r?$)", text))
    ends = list(re.finditer(r"(?m)^" + re.escape(END) + r"(?=\r?$)", text))
    if len(starts) != 1 or len(ends) != 1 or ends[0].start() < starts[0].start():
        raise Conflict("Exactly one existing canonical CODEX-REVIEW-STATE block is required")
    a = starts[0].start()
    b = ends[0].end()
    # Include the line break after the block; keep all other bytes/lines intact.
    if text[b:b + 2] == "\r\n":
        b += 2
    elif text[b:b + 1] == "\n":
        b += 1
    return text[:a], text[a:b], text[b:]


def body(text):
    if BEGIN in text or END in text:
        a, _, b = split_state(text)
        return a + b
    return text


def locate(text, needle, left="", right=""):
    """Exact text plus contextual anchors, never a saved line number or fuzzy overwrite."""
    hits = []
    start = 0
    while start <= len(text):
        i = text.find(needle, start) if needle else start
        if i < 0:
            break
        left_ok = bool(left) and text[:i].endswith(left)
        right_ok = bool(right) and text[i + len(needle):].startswith(right)
        if ((left_ok or right_ok) if needle else ((not left or left_ok) and (not right or right_ok))):
            hits.append((int(left_ok) + int(right_ok), i))
        elif needle and not left and not right:
            hits.append((0, i))
        start = i + max(1, len(needle))
    if hits:
        score = max(h[0] for h in hits)
        hits = [i for s, i in hits if s == score]
    if len(hits) != 1:
        raise Conflict(f"Exact anchored span is missing or ambiguous ({len(hits)} matches); preserve source and reconcile")
    return hits[0], hits[0] + len(needle)


def locate_question(text, quote):
    """Locate original reviewer text while retaining offsets past generated link comments."""
    excluded = [m.span() for m in re.finditer(r'(?m)^[ \t]*%[ \t]*CODEX-QUESTION[^\r\n]*', text)]
    hits, at = [], 0
    while quote and (at := text.find(quote, at)) >= 0:
        if not any(at < end and at + len(quote) > start for start, end in excluded):
            hits.append(at)
        at += 1
    if len(hits) != 1:
        raise Conflict('Reviewer question quote must match its actual source uniquely')
    return hits[0], hits[0] + len(quote)


def question_source(repo, name):
    relative = Path(name)
    if relative.is_absolute() or '..' in relative.parts:
        raise Conflict('Reviewer question source must be inside this paper project')
    target = repo / relative
    for component in [target, *target.parents]:
        if component == repo:
            break
        if component.is_symlink() or component.is_junction():
            raise Conflict('Reviewer question source cannot be a link')
    if not target.resolve(strict=True).is_relative_to(repo) or not target.is_file():
        raise Conflict('Reviewer question source is not a regular project file')
    if target.suffix.lower() not in ('.tex', '.txt', '.md'):
        raise Conflict('Exact reviewer-question links currently require a UTF-8 .tex, .txt or .md source')
    return target.read_bytes()


class Review:
    def __init__(self, repo, state, git="git", storage=None, initialize=False):
        started = time.perf_counter()
        self.repo = Path(repo).resolve(strict=True)
        self.git_exe = git
        self.env = {k: v for k, v in os.environ.items() if not k.upper().startswith("GIT_")}
        self.env.update({"GIT_AUTHOR_NAME": "Codex local review", "GIT_AUTHOR_EMAIL": "review@localhost",
                         "GIT_COMMITTER_NAME": "Codex local review", "GIT_COMMITTER_EMAIL": "review@localhost",
                         "GIT_OPTIONAL_LOCKS": "0"})
        self.sidecar = str(state).replace('\\', '/') == '.codex-review/state.json'
        external_state = self.repo / '.codex-review' / 'state.json'
        if not self.sidecar and external_state.exists():
            try:
                pending = json.loads(external_state.read_bytes())
            except (json.JSONDecodeError, UnicodeDecodeError):
                raise Conflict('外置状态损坏或迁移未完成；请预览迁移恢复，不能初始化旧状态。')
            if isinstance(pending, dict) and isinstance(pending.get('transaction'), dict) and pending['transaction'].get('kind') == 'migration':
                raise Conflict('迁移事务未完成；请显式预览并恢复迁移。')
            old_owner = self.path(state)
            if re.search(r'(?m)^% CODEX-REVIEW-DATA ', old_owner.read_text(encoding='utf-8-sig')):
                raise Conflict('外置审核状态已存在且正文仍有活跃状态；请先核对双状态。')
            self.sidecar = True
        if self.sidecar:
            self.state_path = self.repo / '.codex-review' / 'state.json'
            for component in (self.state_path.parent, self.state_path):
                if component.is_symlink() or component.is_junction():
                    raise Conflict('Review state cannot be a link')
            if not self.state_path.is_file() and not (initialize and not self.state_path.exists()):
                raise Conflict('Review state is missing; use explicit initialization or migration')
        else:
            self.state_path = self.path(state)
        self.state_rel = self.state_path.relative_to(self.repo).as_posix()
        self.new_sidecar = self.sidecar and not self.state_path.exists()
        self.raw = b'' if self.new_sidecar else read_snapshot_bytes(self.state_path)
        self.text = self.raw.decode("utf-8-sig")
        self.bom = self.raw.startswith(b"\xef\xbb\xbf")
        self.eol = "\r\n" if "\r\n" in self.text else "\n"
        if self.new_sidecar:
            self.state = None
            next_ids = [1, 1]
        elif self.sidecar:
            self.state = json.loads(self.text)
            if not isinstance(self.state, dict) or self.state.get('schema') != 3:
                raise Conflict('Unsupported review-state schema')
            next_ids = self.state.get('next')
            if not isinstance(next_ids, list) or len(next_ids) != 2 or any(type(n) is not int or n < 1 for n in next_ids):
                raise Conflict('Invalid next-ID counter')
        else:
            _, block, _ = split_state(self.text)
            counters = re.findall(r"CODEX-REVIEW-NEXT manuscript=([1-9][0-9]*) response=([a-z]+)", block)
            if len(counters) != 1:
                raise Conflict("Exactly one reconciled next-ID counter is required")
            n, alpha = counters[0]
            alpha_value = 0
            for char in alpha:
                alpha_value = alpha_value * 26 + ord(char) - 96
            next_ids = [int(n), alpha_value]
            rows = [line[len(DATA):] for line in block.splitlines() if line.startswith(DATA)]
            if len(rows) > 1:
                raise Conflict("Duplicate machine state")
            self.state = json.loads(rows[0]) if rows else None
        if self.state and self.state.get("schema") not in ((3,) if self.sidecar else (1, 2)):
            raise Conflict("Unsupported review-state schema")
        if self.sidecar and self.state and not self.state.get('transaction'):
            rounds = self.state.get('rounds', [])
            registered = set(rounds[-1].get('files', [])) if rounds else set()
            if self.state.get('legacy_owner'):
                registered.add(self.state['legacy_owner'])
            for file in registered:
                try:
                    source = self.path(file).read_text(encoding='utf-8-sig')
                except FileNotFoundError:
                    continue
                if re.search(r'(?m)^% CODEX-REVIEW-DATA ', source):
                    raise Conflict('外置审核状态与正文内活跃状态同时存在；请先核对双状态。')
        self.storage = storage or ("git" if self.state and self.state["schema"] == 1 else "files")
        if self.storage not in ("git", "files"):
            raise Conflict("Unknown review object storage")
        if self.storage == "git":
            root = Path(self.git("rev-parse", "--show-toplevel").decode().strip()).resolve()
            if root != self.repo:
                raise Conflict("Use the verified legacy repository root")
        self.object_root = self.repo / ".codex-review" / "objects"
        for component in [self.object_root, self.object_root.parent]:
            if component.is_symlink() or component.is_junction():
                raise Conflict("Review object storage cannot be a link")
        if self.state:
            if "next" in self.state and self.state["next"] != next_ids:
                raise Conflict("Counter disagrees with stored state; reconcile before allocation")
            self.state["next"] = next_ids
        if self.state and any(not re.fullmatch(r"[1-9][0-9]*|[a-z]+", k) for k in self.state.get("edits", {})):
            raise Conflict("Invalid edit ID in state")
        if self.state:
            for id_ in self.state["edits"]:
                if id_.isdigit():
                    issued, unused = int(id_), next_ids[0]
                else:
                    issued = 0
                    for char in id_:
                        issued = issued * 26 + ord(char) - 96
                    unused = next_ids[1]
                if issued >= unused:
                    raise Conflict("Counter would reuse an issued ID")
        if self.state and self.state.get('transaction') and not isinstance(self.state['transaction'], dict):
            raise Conflict('审核事务状态无效；请保留文件并核对。')
        if self.state and self.state.get("transaction"):
            # Only explicit recover/status may continue; mutators check this again.
            self.interrupted = True
        else:
            self.interrupted = False
        self.original = {}
        self.resource_original = {}
        self.new_resources = {}
        self.question_original = {}
        self.evidence_original = {}
        self._feedback_commit = None
        self._objects = {}
        self._prepared_snapshots = None
        self._read_cache = None
        self._raw_sources = {}
        self._source_digests = {}
        self._block_indexes = {}
        from chapter_index import ChapterIndex
        self.chapter_index = ChapterIndex()
        self._chapter_witnesses = set()
        self._mapped_blocks = {}
        self._editor_witnesses = {}
        self._block_changes = {}
        self.migration_entries = None
        if self.state:
            backup = self.backup_status()
            for id_, version in backup.get('published', {}).items():
                edit = self.state['edits'].get(id_)
                if edit and edit['status'] == 'accepted' and edit['versions'] and edit['versions'][-1] == version:
                    edit['published_version'] = version
        self.timings = {'state_read_parse_s': time.perf_counter() - started,
                        'source_read_s': 0.0, 'object_read_s': 0.0, 'locate_s': 0.0, 'diff_scope_s': 0.0}

    def backup_status(self):
        path = self.object_root.parent / 'automatic-backup.json'
        if path.is_symlink() or path.is_junction() or path.exists() and not path.is_file():
            raise Conflict('后台备份日志不是普通文件')
        data = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
        session = self.state.get('session') if self.state else None
        if data.get('session') == session:
            return data
        return {key:data[key] for key in ('saved_status', 'saved_job', 'saved_done', 'saved_pending') if key in data}

    def backup_packet(self):
        data = self.backup_status()
        saved = data.get('saved_status')
        if not saved and data.get('saved_job'):
            job = data['saved_job']
            saved = {'status':'local' if job.get('commit') else 'queued',
                     'message':'本地备份已提交，远端待上传' if job.get('commit') else '后台 Git 备份排队中',
                     **({'commit':job['commit']} if job.get('commit') else {})}
        elif not saved and data.get('saved_done'):
            commit = data['saved_done']['commit']
            saved = {'status':'done', 'commit':commit, 'message':'已备份 ' + commit[:8]}
        return {'auto_backup': saved or data.get('status', {}), 'auto_backup_job': data.get('job'),
                'auto_backup_done': data.get('done'), 'saved_backup_job': data.get('saved_job'),
                'saved_backup_done': data.get('saved_done')}

    def writer_lock(self):
        return writer_lock_at(self.object_root.parent)

    def git(self, *args, data=None):
        # Per-invocation Windows long-path support; do not mutate user/repository config.
        p = subprocess.run([self.git_exe, "-c", "core.longpaths=true", "-C", str(self.repo), *args], input=data,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=self.env)
        if p.returncode:
            raise Conflict(p.stderr.decode("utf-8", "replace").strip())
        return p.stdout

    def path(self, name):
        p = Path(name)
        if p.is_absolute() or ".." in p.parts or any(c in str(name) for c in "\x00\n\r"):
            raise Conflict("Use a repository-relative .tex path without traversal")
        p = self.repo / p
        cur = p
        while cur != self.repo:
            if cur.is_symlink() or (hasattr(cur, "is_junction") and cur.is_junction()):
                raise Conflict("Symlink/junction targets are not supported")
            cur = cur.parent
        p = p.resolve(strict=True)
        if not p.is_relative_to(self.repo) or ".git" in p.relative_to(self.repo).parts:
            raise Conflict("Path escapes source root")
        if not p.is_file() or p.suffix.lower() != ".tex":
            raise Conflict("Existing regular .tex files only")
        return p

    def read(self, rel):
        if self._read_cache is not None and rel in self._read_cache:
            return self._read_cache[rel]
        started = time.perf_counter()
        p = self.path(rel)
        raw = read_snapshot_bytes(p)
        self.original.setdefault(rel, raw)
        self._raw_sources[rel] = raw.decode("utf-8-sig")
        text = self._raw_sources[rel] if self.sidecar else body(self._raw_sources[rel])
        if self._read_cache is not None:
            self._read_cache[rel] = text
        self.timings['source_read_s'] += time.perf_counter() - started
        return text

    def source_digest(self, text):
        if text not in self._source_digests:
            self._source_digests[text] = digest(text.encode('utf-8'))
        return self._source_digests[text]

    def block_changes(self, before, after):
        from review_blocks import changes
        key = (before, after)
        if key not in self._block_changes:
            self._block_changes[key] = changes(before, after)
        return self._block_changes[key]

    def prepare_excerpt_support(self, document):
        """Include the shipped paper source resource in the same host transaction."""
        path = self.path(document).parent / 'texscholar-excerpt.sty'
        relative = path.relative_to(self.repo).as_posix()
        expected = (Path(__file__).resolve().parent / path.name).read_bytes()
        if path.is_symlink() or path.is_junction():
            raise Conflict('摘录支持文件不能是链接。')
        if path.exists():
            from review_excerpts import shipped_support
            if not path.is_file() or not shipped_support(path.read_bytes()):
                raise Conflict('摘录支持文件已存在但内容不同；请先人工核对。')
            self.resource_original[relative] = path.read_bytes()
        else:
            self.new_resources[relative] = expected

    def prepare_excerpt(self, spec, roles, apply=False):
        """Preview or write an explicit, version-checked reference in a response block."""
        from review_excerpts import references, resolve, safe_source
        self.assert_ready()
        if not self.sidecar or roles.get('status') != 'confirmed':
            raise Conflict('动态摘录需要外置审核状态和已确认的论文文件角色。')
        entries = {item['file']: item for item in roles['files']}
        target = spec.get('file')
        entry = entries.get(target, {})
        document = entry.get('root')
        if 'response' not in entry.get('roles', []) or 'template' in entry.get('roles', []) or not document:
            raise Conflict('请先确认回复文件和唯一编译入口。')
        target_text = self.read(target)
        root_text = self.read(document)
        if spec.get('source_revision') != self.source_digest(target_text) or spec.get('root_revision') != self.source_digest(root_text):
            raise Conflict('回复文件或编译入口已变化；请重新预览。')
        block_id = spec.get('block_id')
        registered = self.state.get('blocks', {}).get(block_id)
        if not registered or registered['file'] != target:
            raise Conflict('请指定回复文件中已登记的固定块。')
        row = self.block_row(target_text, target, block_id)
        from review_blocks import kind_matches
        if not kind_matches(registered['kind'], row['kind']):
            raise Conflict('回复块类型与登记不一致。')
        start, end = spec.get('start'), spec.get('end')
        if type(start) is not int or type(end) is not int or not row['start'] <= start <= end <= row['end']:
            raise Conflict('摘录范围必须在指定回复块内。')
        old = target_text[start:end]
        if old != spec.get('before') or '% TS-BLOCK-' in old:
            raise Conflict('摘录选区已变化或跨越固定块；请重新预览。')
        mode, sources = spec.get('mode'), spec.get('sources')
        if mode not in ('insert', 'convert', 'update') or not isinstance(sources, list) or not sources:
            raise Conflict('请明确插入、转换或更新及有序来源。')
        if mode == 'insert' and start != end or mode == 'convert' and not old:
            raise Conflict('插入需要空选区；转换需要原有摘录。')
        slots = references(target_text)
        overlapping = [slot for slot in slots if max(start, slot['start']) < min(end, slot['end']) or
                       start == end and slot['start'] < start < slot['end']]
        if mode == 'update':
            if not overlapping or old != ''.join(slot['reference'] for slot in overlapping):
                raise Conflict('更新范围必须精确覆盖完整摘录引用。')
        elif overlapping:
            raise Conflict('选区包含既有摘录引用；请使用更新入口。')
        pending_spans = []
        for id_, edit in self.state['edits'].items():
            if edit['file'] != target or edit['status'] not in PENDING:
                continue
            a, b = self.locate_edit(target_text, edit)
            if max(a, start) < min(b, end) or start == end and a <= start <= b or a == b and start <= a <= end:
                raise Conflict('摘录选区与待审项 ' + id_ + ' 重叠；请先处理该项。')
            pending_spans.append((edit, a, b))
        refs, parts = [], []
        for source in sources:
            if not isinstance(source, dict):
                raise Conflict('摘录来源格式无效。')
            file = safe_source(source.get('file', ''))
            source_entry = entries.get(file, {})
            if not {'manuscript', 'chapter'}.intersection(source_entry.get('roles', [])) or 'template' in source_entry.get('roles', []):
                raise Conflict('摘录来源不是已确认的正文文件：' + file)
            text = self.read(file)
            if source.get('source_revision') != self.source_digest(text):
                raise Conflict('摘录来源已变化：' + file)
            identity = source.get('block_id')
            source_block = self.state.get('blocks', {}).get(identity)
            if not source_block or source_block.get('file') != file:
                raise Conflict('摘录来源不是已登记的正文块：' + str(identity))
            block = self.block_row(text, file, identity)
            if not kind_matches(source_block['kind'], block['kind']):
                raise Conflict('摘录来源块类型与登记不一致：' + identity)
            if file == target and (max(start, block['start']) < min(end, block['end']) or
                                   start == end and block['start'] <= start <= block['end']):
                raise Conflict('摘录不能引用包含自身的正文块。')
            ref = r'\TSExcerpt{' + file + '}{' + identity + '}'
            try:
                content = resolve(ref, lambda _: text, self.locate_excerpt_block)[0]['content']
            except ValueError as error:
                raise Conflict(str(error)) from error
            refs.append(ref)
            parts.append({'file': file, 'block_id': identity, 'source_revision': source['source_revision'], 'text': content})
        if mode == 'convert':
            def logical_text(value):
                value = value.replace('\r\n', '\n')
                return value[:-1] if value.endswith('\n') else value
            if logical_text(old) != logical_text(''.join(part['text'] for part in parts)):
                raise Conflict('原有摘录与指定正文不逐字一致；保留原文，请确认具体位置。')
        replacement = ''.join(refs)
        if mode == 'convert' and old.endswith('\n'):
            replacement += '\r\n' if old.endswith('\r\n') else '\n'
        elif mode == 'insert' and (start == 0 or target_text[start-1] == '\n') and target_text.startswith('% TS-BLOCK-', start):
            replacement += '\r\n' if '\r\n' in target_text else '\n'
        updated = {target: target_text[:start] + replacement + target_text[end:]}
        inserted = [item for item in references(updated[target]) if start <= item['start'] < start + len(replacement)]
        if [item['reference'] for item in inserted] != refs or not inserted or inserted[0]['start'] != start:
            raise Conflict('摘录位置处于注释、verbatim 或不可分割的 TeX 命令内。')
        changed_root = updated.get(document, root_text)
        masked = list(changed_root)
        pos = 0
        while pos < len(changed_root):
            if changed_root[pos] == '\\':
                match = re.match(r'\\(?:[A-Za-z@]+|.)', changed_root[pos:])
                pos += len(match.group()) if match else 1
            elif changed_root[pos] == '%':
                stop = changed_root.find('\n', pos)
                stop = len(changed_root) if stop < 0 else stop
                masked[pos:stop] = ' ' * (stop-pos)
                pos = stop
            else:
                pos += 1
        visible = ''.join(masked)
        begins = list(re.finditer(r'\\begin\s*\{document\}', visible))
        if len(begins) != 1:
            raise Conflict('编译入口没有唯一的 document 环境；请人工核对。')
        preamble, position = visible[:begins[0].start()], begins[0].start()
        packages = re.findall(r'\\usepackage\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}', preamble)
        installed = any('texscholar-excerpt' in package.split(',') for package in packages)
        base = '../' * len(Path(document).parent.parts)
        roots = re.findall(r'\\TSExcerptRoot\s*\{([^{}]*)\}', preamble)
        if len(roots) > 1 or roots and roots[0] != base:
            raise Conflict('编译入口的摘录根路径不一致；请人工核对。')
        additions = ([] if installed else [r'\usepackage{texscholar-excerpt}']) + ([] if roots or not base else [r'\TSExcerptRoot{' + base + '}'])
        if additions:
            eol = '\r\n' if '\r\n' in root_text else '\n'
            preamble_change = eol.join(additions) + eol
            updated[document] = changed_root[:position] + preamble_change + changed_root[position:]
        self.prepare_excerpt_support(document)
        evidence = {'file': target, 'block_id': block_id, 'start': start, 'end': end, 'before': old,
                    'source_revision': spec['source_revision'], 'document': document,
                    'root_revision': spec['root_revision'], 'sources': parts, 'replacement': replacement, 'mode': mode}
        approval = digest(json.dumps(evidence, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8'))
        if apply and mode == 'convert' and spec.get('approved_preview') != approval:
            raise Conflict('转换旧摘录需要作者明确确认当前精确来源预览。')
        for edit, a, b in pending_spans:
            shift = len(replacement) - (end - start) if a >= end else 0
            a, b = a + shift, b + shift
            if additions and document == target and position <= a:
                a, b = a + len(preamble_change), b + len(preamble_change)
            self.bind(edit, updated[target], a, b)
        projection = self.state.get('auto_backup_projection', self.state['accepted'])
        round_files = self.state['rounds'][-1]['files']
        changed_files = [file for file in updated if file in round_files]
        if (not self.state.get('auto_backup_projection_error') and not self.state.get('auto_backup_projection_frozen') and
                all(self.contents(projection, file) == self.read(file) for file in changed_files)):
            files = {file: (updated[file] if file in updated else self.contents(projection, file)).encode('utf-8')
                     for file in round_files}
            self.state['auto_backup_projection'] = self.snapshot(files, 'accepted projection excerpt reference')
        return updated, {**evidence, 'preview_id': approval, 'support_added': list(self.new_resources),
                         'preamble_added': additions, 'accepted': False}

    def locate_edit(self, text, edit, item=None):
        started = time.perf_counter()
        try:
            return self._locate_edit(text, edit, item)
        finally:
            self.timings['locate_s'] += time.perf_counter() - started

    def protect_excerpt_slots(self, file, text, start, end, replacement):
        from review_excerpts import protect
        try:
            spans = self.chapter_index.excerpt_spans(file, text, self.source_digest(text), start, end)
            protect(text, start, end, replacement, spans)
        except ValueError as error:
            raise Conflict(str(error)) from error

    def block_row(self, text, file, block_id):
        if self.sidecar and file not in self.chapter_index.files:
            self.load_chapter_index(file, text)
        indexed = self.chapter_index.files.get(file)
        block = self.state.get('blocks', {}).get(block_id)
        signature = digest(json.dumps(block, sort_keys=True, ensure_ascii=False).encode('utf-8')) if block and block.get('external') else None
        if indexed and indexed['revision'] == self.source_digest(text) and signature:
            cached = indexed['blocks'].get(block_id)
            if cached and cached['signature'] == signature and cached['row'] is not None:
                return dict(cached['row'])
        row = self._block_row(text, file, block_id)
        if indexed and indexed['revision'] == self.source_digest(text) and signature:
            self.chapter_index.remember_block(file, block_id, row['start'], row['end'], dict(row), signature)
        return row

    def load_chapter_index(self, file, text, structural=False):
        revision = self.source_digest(text)
        key = (file, revision, structural)
        if key in self._chapter_witnesses:
            return
        self._chapter_witnesses.add(key)
        from review_host_client import HostError, HostSession
        try:
            with HostSession(self.repo, reserve=False) as host:
                witness = host.plugin_operation({'action':'review', 'method':'chapter_index', 'file':file,
                                                 **({'structural_only':True} if structural else {})})
        except (HostError, OSError):
            return
        if (not isinstance(witness, dict) or witness.get('session') != self.state.get('session') or
                (not structural and witness.get('state_revision') != digest(self.raw)) or witness.get('file') != file):
            return
        entry = witness.get('entry')
        if (not isinstance(entry, dict) or entry.get('revision') != revision or entry.get('length') != len(text) or
                not isinstance(entry.get('headings'), list) or not isinstance(entry.get('includes'), list) or
                not isinstance(entry.get('blocks'), dict) or type(entry.get('documentclass')) is not bool):
            return
        # The live host returned a packet prepared by the background index for
        # these exact source and state revisions.  Missing entries take the old
        # full verification path; they are never inferred from an offset.
        if 'newlines' not in entry:
            entry = {**entry, 'newlines':[at for at,char in enumerate(text) if char == '\n']}
        self.chapter_index.files[file] = entry

    def _block_row(self, text, file, block_id):
        from review_blocks import index, index_target
        mapped = self._mapped_blocks.get((file, block_id))
        if mapped and mapped[0] == text:
            return mapped[1]
        if self.state.get('blocks', {}).get(block_id, {}).get('external'):
            try:
                return self.external_block(text, file, block_id)
            except ValueError as error:
                raise Conflict(str(error)) from error
        def indexed(name, source):
            cached = self._block_indexes.get(name)
            if cached is None or cached[0] != source:
                cached = (source, index(source))
                self._block_indexes[name] = cached
            return cached[1]
        try:
            try:
                try:
                    row = indexed(file, text)[block_id]
                except ValueError:
                    row = index_target(text, block_id)
            except (ValueError, KeyError):
                row = self.quoted_block(text, file, block_id)
            for other in self.state['rounds'][-1]['files']:
                if other == file:
                    continue
                source = self.read(other)
                if block_id in source:
                    try:
                        duplicate = block_id in indexed(other, source)
                    except ValueError:
                        duplicate = any(block_id in line for line in source.splitlines() if line.startswith('% TS-BLOCK-'))
                    if duplicate:
                        raise Conflict('审核块 ID 在多个文件中重复：' + block_id)
            return row
        except Conflict:
            raise
        except (ValueError, KeyError) as error:
            raise Conflict(str(error) or '审核块标记缺失、重复或错配：' + str(block_id)) from error

    def external_block(self, text, file, block_id):
        """Resolve a sidecar-owned block from its current quote and context."""
        block = self.state['blocks'][block_id]
        selector = block.get('locator')
        if block['file'] != file or not selector or selector.get('quote') is None:
            raise ValueError('外置审核块缺少当前定位状态')
        if selector.get('conflict') and selector.get('source') != self.source_digest(text):
            raise ValueError(selector['conflict'])
        quote = selector['quote']
        if selector.get('source') == self.source_digest(text):
            start, end = selector['start'], selector['end']
            if text[start:end] != quote:
                raise Conflict('外置审核块位置与当前源码不一致')
        else:
            mirror = self.state.get('source_mirrors', {}).get(file)
            if mirror is not None and selector.get('source') == self.source_digest(mirror):
                # Empty insertion points retain map_block's existing ambiguity rules.
                witness = self.editor_witness(file, mirror, text) if selector['start'] != selector['end'] else None
                entry = witness.get('blocks', {}).get(block_id) if witness else None
                if entry is not None and entry.get('base') == {'start':selector['start'], 'end':selector['end']}:
                    span = entry.get('current')
                    if span is None:
                        raise ValueError('编辑跨越审核块边界；请重新关联。')
                    if (type(span.get('start')) is not int or type(span.get('end')) is not int or
                            not 0 <= span['start'] <= span['end'] <= len(text) or
                            mirror[selector['start']:selector['end']] != selector['quote']):
                        raise Conflict('编辑器范围见证与审核基准不一致。')
                    return {'id':block_id, 'kind':block['kind'], 'start':span['start'], 'end':span['end'],
                            'marker_start':span['start'], 'marker_end':span['end'], 'parent':None}
                from review_blocks import map_block
                start, end = map_block(mirror, text, selector['start'], selector['end'], self.block_changes)
                return {'id': block_id, 'kind': block['kind'], 'start': start, 'end': end,
                        'marker_start': start, 'marker_end': end, 'parent': None}
            left, right = selector.get('left', ''), selector.get('right', '')
            hits, position = [], 0
            while position <= len(text):
                start = text.find(quote, position) if quote else position
                if start < 0:
                    break
                end = start + len(quote)
                left_match = bool(left) and text[:start].endswith(left)
                right_match = bool(right) and text[end:].startswith(right)
                if (left_match or right_match) if quote else ((not left or left_match) and (not right or right_match)):
                    hits.append((int(left_match) + int(right_match), start, end))
                position = start + 1
            if hits:
                best = max(hit[0] for hit in hits)
                hits = [hit for hit in hits if hit[0] == best]
            if len(hits) != 1 and quote:
                exact, position = [], 0
                while (position := text.find(quote, position)) >= 0:
                    exact.append((0, position, position + len(quote)))
                    position += max(1, len(quote))
                if len(exact) == 1:
                    hits = exact
            if len(hits) != 1:
                raise ValueError('外置审核块原文缺失或无法唯一定位')
            _, start, end = hits[0]
        return {'id': block_id, 'kind': block['kind'], 'start': start, 'end': end,
                'marker_start': start, 'marker_end': end, 'parent': None}

    def editor_witness(self, file, mirror, text):
        key = (file, self.source_digest(mirror), self.source_digest(text))
        if key not in self._editor_witnesses:
            from review_host_client import HostError, HostSession
            try:
                with HostSession(self.repo, reserve=False) as host:
                    result = host.plugin_operation({'action':'review', 'method':'mapped_positions', 'file':file})
            except (HostError, OSError):
                result = None
            if not isinstance(result, dict) or result.get('session') != self.state.get('session') or \
                    result.get('state_revision') != digest(self.raw) or result.get('base_revision') != key[1] or \
                    result.get('source_revision') != key[2] or not isinstance(result.get('blocks'), dict):
                result = None
            self._editor_witnesses[key] = result
        return self._editor_witnesses[key]

    def locate_excerpt_block(self, file, text, block_id):
        """Resolve excerpt sources through the same sidecar locator as review items."""
        registration = self.state.get('blocks', {}).get(block_id)
        if not registration or not registration.get('external'):
            return None
        try:
            row = self.block_row(text, file, block_id)
        except Conflict:
            return False
        return {**row, 'content': text[row['start']:row['end']]}

    def quoted_block(self, text, file, block_id):
        """Recover exact block content using its saved quote and surrounding text."""
        from review_blocks import without_markers
        block = self.state['blocks'][block_id]
        selector = block.get('locator')
        mentions = [line for line in text.splitlines() if line.startswith('% TS-BLOCK-') and block_id in line]
        if block['file'] != file or not selector or len(mentions) >= 2:
            raise ValueError('没有唯一的原文定位依据')
        quote = self.contents(selector['snapshot'], 'block.tex')
        if selector['source'] == self.source_digest(text):
            a, b = selector['start'], selector['end']
            if text[a:b] != quote:
                raise Conflict('已记录的位置与原文快照不一致。')
        elif not quote:
            plain = without_markers(text)
            context = selector['left'] + selector['right']
            point = plain.find(context)
            if not context or point < 0 or plain.find(context, point+1) >= 0:
                raise ValueError('插入点上下文缺失或不唯一')
            a = point + len(selector['left'])
            for marker in re.finditer(r'(?m)^% TS-BLOCK-(?:BEGIN|END)\b[^\r\n]*(?:\r?\n|$)', text):
                if marker.start() > a:
                    break
                a += len(marker.group())
            b = a
        else:
            hits, position = [], 0
            while position <= len(text):
                a = text.find(quote, position)
                if a < 0:
                    break
                b = a + len(quote)
                left = without_markers(text[:a]).endswith(selector['left']) if selector['left'] else a == 0
                right = without_markers(text[b:]).startswith(selector['right']) if selector['right'] else b == len(text)
                if left or right:
                    hits.append((int(left) + int(right), a, b))
                position = a + len(quote)
            if hits:
                hits = [hit for hit in hits if hit[0] == max(value[0] for value in hits)]
            if len(hits) != 1:
                raise ValueError('原文引用缺失或不唯一')
            _, a, b = hits[0]
        return {'id': block_id, 'kind': block['kind'], 'start': a, 'end': b,
                'marker_start': a, 'marker_end': b, 'parent': None}

    def remember_block(self, text, file, row):
        from review_blocks import without_markers
        block = self.state['blocks'][row['id']]
        quote = text[row['start']:row['end']]
        if block.get('external'):
            block['locator'] = {'quote': quote, 'source': self.source_digest(text),
                                'start': row['start'], 'end': row['end'],
                                'left': text[:row['start']][-120:], 'right': text[row['end']:][:120]}
            return quote
        snapshot = self.snapshot({'block.tex': quote.encode('utf-8')}, 'verified review block')
        block['locator'] = {'snapshot': snapshot, 'source': self.source_digest(text), 'start': row['start'], 'end': row['end'],
                            'left': without_markers(text[:row['start']])[-120:], 'right': without_markers(text[row['end']:])[:120]}
        return snapshot

    def map_blocks(self, file, before, after, operations):
        """Transform block boundaries through our verified source replacements."""
        for block_id, block in self.state.get('blocks', {}).items():
            if block['file'] != file:
                continue
            try:
                row = self.block_row(before, file, block_id)
            except Conflict:
                continue
            def mapped(position, end=False):
                shift = 0
                for a,b,value,*identity in operations:
                    owns = (self.state['edits'][identity[0]].get('block_id') == block_id if identity
                            else a == row['start'] and b == row['end'])
                    if b < position or b == position and (a < b or (owns if end else not owns)):
                        shift += len(value) - (b-a)
                return position + shift
            updated = {**row, 'start': mapped(row['start']), 'end': mapped(row['end'], True),
                       'marker_start': mapped(row['marker_start']), 'marker_end': mapped(row['marker_end'], True)}
            self._mapped_blocks[(file, block_id)] = (after, updated)
            self.remember_block(after, file, updated)
        if file in self.state.get('source_mirrors', {}):
            self.state['source_mirrors'][file] = after

    def _locate_edit(self, text, edit, item=None):
        item = item if item is not None else self.payload(edit)
        if self.sidecar:
            block_id = edit.get('block_id')
            block = self.state.get('blocks', {}).get(block_id)
            if not block:
                raise Conflict('审核项没有已登记的固定块；请明确修复，不会猜测位置。')
            row = self.block_row(text, edit['file'], block_id)
            from review_blocks import kind_matches
            if block['file'] != edit['file'] or not kind_matches(block['kind'], row['kind']):
                raise Conflict('审核块文件或类型不一致：' + block_id)
            anchor = edit.get('anchor', {})
            if anchor.get('conflict'):
                raise Conflict(anchor['conflict'])
            old_block = anchor.get('block_text')
            if old_block is None:
                old_block = self.contents(anchor['block_snapshot'], 'block.tex')
            current = text[row['start']:row['end']]
            start, end = anchor['start'], anchor['end']
            if current != old_block:
                from review_blocks import map_span
                try:
                    start, end = map_span(old_block, current, start, end, self.block_changes)
                except ValueError as error:
                    raise Conflict(str(error) + '：' + block_id) from error
            a, b = row['start'] + start, row['start'] + end
            if text[a:b] != self.live_excerpt(edit, item):
                raise Conflict('审核块中的候选范围与原文不一致：' + block_id)
            return a, b
        anchor = edit.get('anchor')
        needle = self.live_excerpt(edit, item)
        version = edit['versions'][-1] if edit['versions'] else edit['accepted_fact']['version']
        if anchor and anchor['version'] == version:
            if anchor.get('conflict'):
                raise Conflict(anchor['conflict'])
            if anchor['source'] == self.source_digest(text):
                a, b = anchor['start'], anchor['end']
                if text[a:b] != needle:
                    raise Conflict('Recorded location disagrees with immutable candidate')
                return a, b
            context = self.anchor_context(edit, item)
            return locate(text, needle, context['left'], context['right'])
        return locate(text, needle, item['left'], item['right'])

    def anchor_context(self, edit, fallback):
        anchor = edit.get('anchor')
        if anchor and anchor.get('context'):
            return {side: self.contents(anchor['context'], side + '.txt') for side in ('left', 'right')}
        return fallback

    def bind(self, edit, text, a, b, left_size=120, right_size=120):
        if self.sidecar:
            row = self.block_row(text, edit['file'], edit['block_id'])
            if not row['start'] <= a <= b <= row['end']:
                raise Conflict('候选范围超出固定审核块。')
            snapshot = self.remember_block(text, edit['file'], row)
            anchor = {'version': edit['versions'][-1] if edit['versions'] else edit['accepted_fact']['version'],
                      'start': a-row['start'], 'end': b-row['start']}
            if self.state['blocks'][edit['block_id']].get('external'):
                anchor['block_text'] = snapshot
            else:
                anchor['block_snapshot'] = snapshot
            edit['anchor'] = anchor
            return
        context = self.snapshot({'left.txt': text[max(0, a-left_size):a].encode('utf-8'),
                                 'right.txt': text[b:b+right_size].encode('utf-8')}, 'verified location context')
        edit['anchor'] = {'version': edit['versions'][-1] if edit['versions'] else edit['accepted_fact']['version'], 'source': self.source_digest(text),
                          'start': a, 'end': b, 'context': context}

    def prepare_block(self, spec, roles=None):
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('固定块需先显式迁移到外置状态。')
        from review_blocks import safe_boundaries
        rel = spec['file']
        if rel not in self.state['rounds'][-1]['files']:
            raise Conflict('文件不在当前审核范围。')
        text = self.read(rel)
        if spec.get('source_revision') != self.source_digest(text):
            raise Conflict('正文已变化；请重新预览标记。')
        if type(spec.get('start')) is not int or type(spec.get('end')) is not int:
            raise Conflict('审核块边界必须是整数。')
        if spec['kind'] not in ('slot', 'question'):
            try:
                (validate_review_group if spec['kind'] == 'group' else validate_review_unit)(text[spec['start']:spec['end']])
            except Conflict:
                roles = roles() if callable(roles) else roles
                entry = next((item for item in (roles or {}).get('files', []) if item['file'] == rel), None)
                if (spec['kind'] != 'paragraph' or not roles or roles.get('status') != 'confirmed'
                        or not entry or 'response' not in entry['roles'] or 'template' in entry['roles']
                        or not self.question_links(spec.get('questions', []))):
                    raise
                validate_response_content(text[spec['start']:spec['end']])
        try:
            if spec.get('block_id'):
                block_id = spec['block_id']
            else:
                import uuid
                block_id = str(uuid.uuid4())
            if spec['kind'] not in {'paragraph', 'group', 'display', 'slot', 'question'}:
                raise ValueError('审核块类型无效。')
            if not re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', block_id):
                raise ValueError('审核块 ID 格式无效。')
            boundaries = safe_boundaries(text)
            if not 0 <= spec['start'] <= spec['end'] <= len(text) or spec['start'] not in boundaries or spec['end'] not in boundaries:
                raise ValueError('审核块范围必须位于安全的完整行边界。')
            if spec['kind'] != 'slot' and spec['start'] == spec['end']:
                raise ValueError('只有插入槽可以为空。')
            if block_id in self.state.get('blocks', {}):
                raise ValueError('审核块 ID 已存在。')
            row = {'id': block_id, 'kind': spec['kind'], 'start': spec['start'], 'end': spec['end']}
        except ValueError as error:
            raise Conflict(str(error)) from error
        for file in self.state['rounds'][-1]['files']:
            if block_id in self.read(file):
                raise Conflict('审核块 ID 已在其他文件使用。')
        self.advance_external_mirrors({rel: spec['source_revision']})
        self.check_block_overlap(rel, text, row)
        registration = {'file': rel, 'kind': spec['kind'], 'external': True}
        if spec.get('mode', 'revise') not in ('draft','revise'):
            raise Conflict('未知写作模式。')
        if spec.get('mode') == 'draft':
            if row['kind'] != 'slot' or row['start'] != row['end']:
                raise Conflict('起稿需要空插入槽。')
            registration['mode'] = 'draft'
        if 'questions' in spec:
            registration['questions'] = self.question_links(spec['questions'])
        self.state.setdefault('blocks', {})[row['id']] = registration
        self.state.setdefault('source_mirrors', {})[rel] = text
        self.remember_block(text, rel, row)
        # Registering external anchors leaves the accepted source snapshot intact.
        return {}, {'block_id': row['id'], 'file': rel, 'kind': spec['kind'],
                                'start': spec['start'], 'end': spec['end'], 'source_revision': spec['source_revision'],
                                'before': text[spec['start']:spec['end']],
                                'marked': ''}

    def check_block_overlap(self, file, text, row):
        for identity, registered in self.state.get('blocks', {}).items():
            if identity == row['id'] or registered['file'] != file:
                continue
            try:
                other = self.block_row(text, file, identity)
            except Conflict:
                continue
            a, b, x, y = row['start'], row['end'], other['start'], other['end']
            overlap = max(a,x) < min(b,y) or a == b and x < a < y or x == y and a < x < b or a == b == x == y
            contained = row['kind'] == 'question' and a <= x <= y <= b or registered['kind'] == 'question' and x <= a <= b <= y
            if overlap and not contained:
                raise Conflict('审核块范围重叠；请复用现有块。')

    def save_block_source(self, id_, version, spec):
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('编辑当前原文需要固定块模式。')
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING or edit['versions'][-1] != version:
            raise Conflict('审核项已变化；请重新打开。')
        block_id = edit['block_id']
        if spec.get('block_id') != block_id or not isinstance(spec.get('text'), str):
            raise Conflict('必须提供当前块身份和作者填写的原文。')
        text = self.read(edit['file'])
        if spec.get('source_revision') != self.source_digest(text):
            raise Conflict('正文已变化；请重新读取后编辑。')
        row = self.block_row(text, edit['file'], block_id)
        if '% TS-BLOCK-' in text[row['start']:row['end']]:
            raise Conflict('此容器含子审核块；请分别编辑子块，不能覆盖其标记。')
        replacement = spec['text']
        if '\r\n' in text:
            replacement = replacement.replace('\r\n', '\n').replace('\n', '\r\n')
        if '% TS-BLOCK-' in replacement or replacement and not replacement.endswith('\n'):
            raise Conflict('原文不能包含审核标记，且必须保留标记前的换行。')
        if row['kind'] not in ('slot', 'question'):
            validator = validate_response_content if edit['kind'] == 'response' and edit.get('questions') else validate_review_group if edit.get('scope_policy') == 'group' or self.state['blocks'][block_id]['kind'] == 'group' else validate_review_unit
            validator(replacement)
        self.protect_excerpt_slots(edit['file'], text, row['start'], row['end'], replacement)
        if text[row['start']:row['end']] == replacement:
            return {}, {'id': id_, 'block_id': block_id, 'changed': False}
        updated = text[:row['start']] + replacement + text[row['end']:]
        self.map_blocks(edit['file'], text, updated, [(row['start'], row['end'], replacement)])
        return {edit['file']: updated}, {
            'id': id_, 'block_id': block_id, 'changed': True, 'accepted': False}

    def reassociate_block(self, spec):
        """Rebind a uniquely located external block or repair a legacy marker pair."""
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('重新关联需要外置审核状态。')
        from review_blocks import index, prepare
        block_id, rel = spec.get('block_id'), spec.get('file')
        block = self.state.get('blocks', {}).get(block_id)
        if not block or rel not in self.state['rounds'][-1]['files']:
            raise Conflict('审核块或目标文件未登记。')
        texts = {name:self.read(name) for name in self.state['rounds'][-1]['files']}
        if spec.get('source_revision') != self.source_digest(texts[rel]):
            raise Conflict('目标文件已变化；请重新预览。')
        if block.get('external'):
            from review_blocks import safe_boundaries
            text = texts[rel]
            start, end = spec.get('start'), spec.get('end')
            if type(start) is int and type(end) is int:
                if not 0 <= start <= end <= len(text) or start not in safe_boundaries(text) or end not in safe_boundaries(text):
                    raise Conflict('外置审核块范围必须位于安全的完整行边界。')
                if block['kind'] != 'slot' and start == end:
                    raise Conflict('只有插入槽可以为空。')
                if block['kind'] not in ('slot', 'question'):
                    related = [edit for edit in self.state['edits'].values()
                               if edit.get('block_id') == block_id and edit['status'] in PENDING]
                    response = related and all(edit['kind'] == 'response' and edit.get('questions') for edit in related)
                    (validate_response_content if response else validate_review_group
                     if block['kind'] == 'group' else validate_review_unit)(text[start:end])
                row = {'id': block_id, 'kind': block['kind'], 'start': start, 'end': end,
                       'marker_start': start, 'marker_end': end, 'parent': None}
            else:
                quote = spec.get('quote')
                if not isinstance(quote, str) or not quote:
                    raise Conflict('外置审核块重新关联需要明确范围或精确原文。')
                hits, at = [], 0
                while (at := text.find(quote, at)) >= 0:
                    hits.append((at, at + len(quote))); at += len(quote)
                if len(hits) != 1:
                    raise Conflict('精确原文缺失或重复；请在正文中明确选择范围。')
                start, end = hits[0]
                if start not in safe_boundaries(text) or end not in safe_boundaries(text):
                    raise Conflict('外置审核块原文未占据安全的完整行边界。')
                row = {'id': block_id, 'kind': block['kind'], 'start': start, 'end': end,
                       'marker_start': start, 'marker_end': end, 'parent': None}
            previous = block['file']
            affected = [id_ for id_, edit in self.state['edits'].items()
                        if edit.get('block_id') == block_id and edit['status'] in PENDING]
            self.advance_external_mirrors({rel: spec['source_revision']})
            self.check_block_overlap(rel, text, row)
            block['file'] = rel
            block['locator'] = {'quote': text[start:end], 'source': self.source_digest(text),
                                'start': start, 'end': end,
                                'left': text[:start][-120:], 'right': text[end:][:120]}
            self.state.setdefault('source_mirrors', {})[rel] = text
            for id_ in affected:
                self.state['edits'][id_]['file'] = rel
            if previous != rel:
                for edit in self.state['edits'].values():
                    if edit.get('block_id') != block_id or edit.get('file') != previous or edit['status'] != 'accepted':
                        continue
                    candidate = {**edit, 'file': rel}
                    try:
                        self.locate_edit(text, candidate)
                    except Conflict:
                        continue
                    edit['file'] = rel
            return {}, {'block_id': block_id, 'file': rel, 'previous_file': previous, 'ids': affected,
                        'restored': bool(spec.get('restore')), 'changed': True, 'external': True, 'start': start, 'end': end, 'marked': ''}
        try:
            rows = [(name, index(text).get(block_id)) for name, text in texts.items()]
        except ValueError as error:
            raise Conflict('审核标记不完整或错配，请先核对标记：' + str(error)) from error
        hits = [(name,row) for name,row in rows if row is not None]
        updated = {}
        if spec.get('restore') is True:
            if hits:
                raise Conflict('该块标记仍存在，不能重复建立。')
            start, end = spec.get('start'), spec.get('end')
            if type(start) is not int or type(end) is not int:
                raise Conflict('恢复标记需要明确的完整行边界。')
            if block['kind'] not in ('slot', 'question'):
                related = [edit for edit in self.state['edits'].values() if edit.get('block_id') == block_id and edit['status'] in PENDING]
                response = related and all(edit['kind'] == 'response' and edit.get('questions') for edit in related)
                (validate_response_content if response else validate_review_group if block['kind'] == 'group' else validate_review_unit)(texts[rel][start:end])
            try:
                updated[rel], row = prepare(texts[rel],start,end,block['kind'],block_id)
            except ValueError as error:
                raise Conflict(str(error)) from error
        else:
            if len(hits) != 1 or hits[0][0] != rel:
                raise Conflict('目标文件中没有唯一的完整块标记；不能猜测位置。')
            row = hits[0][1]
            from review_blocks import kind_matches
            if not kind_matches(block['kind'], row['kind']):
                raise Conflict('目标块类型与登记不一致。')
        previous = block['file']
        affected = [id_ for id_, edit in self.state['edits'].items() if edit.get('block_id') == block_id and edit['status'] in PENDING]
        block['file'] = rel
        for id_ in affected:
            self.state['edits'][id_]['file'] = rel
        if previous != rel:
            for edit in self.state['edits'].values():
                if edit.get('block_id') != block_id or edit.get('file') != previous or edit['status'] != 'accepted':
                    continue
                candidate = {**edit, 'file': rel}
                try:
                    self.locate_edit(updated.get(rel, texts[rel]), candidate)
                except Conflict:
                    continue
                edit['file'] = rel
        return updated, {'block_id':block_id, 'file':rel, 'previous_file':previous, 'ids':affected,
                         'restored':bool(updated), 'changed':bool(updated) or previous != rel,
                         'marked':updated.get(rel, '')[row['marker_start']:row['marker_end']] if updated else ''}

    def sync_block(self, id_, version, source_revision):
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('同步需要固定块模式。')
        from review_blocks import reconcile
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING or edit['versions'][-1] != version:
            raise Conflict('审核项已变化；请重新打开。')
        text = self.read(edit['file'])
        if self.source_digest(text) != source_revision:
            raise Conflict('正文已变化；请重新预览同步。')
        self.advance_external_mirrors({edit['file']: source_revision})
        try:
            row = self.block_row(text, edit['file'], edit['block_id'])
        except Conflict as error:
            raise SyncConflict(str(error)) from error
        anchor = edit['anchor']
        if anchor.get('conflict'):
            raise SyncConflict(anchor['conflict'])
        old_block = anchor.get('block_text')
        if old_block is None:
            old_block = self.contents(anchor['block_snapshot'], 'block.tex')
        current = text[row['start']:row['end']]
        item = self.payload(edit)
        options = copy.deepcopy(item.get('options', [{'label': 'A', 'after': item['after'], 'reason': '已有单方案'}]))
        try:
            result = reconcile(old_block, current, anchor['start'], anchor['end'], options)
        except ValueError as error:
            raise SyncConflict(str(error)) from error
        if result is None:
            return {}, {'id': id_, 'version': version, 'changed': False}
        start, end, before, options = result
        previous_options = item.get('options', [{'label': 'A', 'after': item['after'], 'reason': '已有单方案'}])
        if before == item['before'] and options == previous_options:
            # An author edit outside this candidate only moves its anchor.
            # Keep the reviewed version, notes and queued acceptance valid.
            self.bind(edit, text, row['start'] + start, row['start'] + end)
            return {}, {'id': id_, 'version': version, 'previous_version': version, 'changed': True,
                        'before': before, 'options': options, 'source_revision': source_revision}
        try:
            carried = self.carried_option_migration(edit, version, options)
        except Conflict as error:
            raise SyncConflict(str(error)) from error
        updated = {**item, 'before': before, 'after': options[0]['after'], 'options': options,
                   'left': text[max(0, row['start'] + start - 120):row['start'] + start],
                   'right': text[row['start'] + end:row['start'] + end + 120]}
        updated.pop('fulfillment', None)
        updated.pop('fact_evidence', None)
        if 'draft_origin' in updated:
            updated['draft_origin'] = {**updated['draft_origin'], 'revised':True}
        new_version = self.snapshot({'original.tex': before.encode('utf-8'), 'candidate.tex': options[0]['after'].encode('utf-8'),
                                     'span.json': json.dumps(updated, ensure_ascii=False).encode('utf-8')}, 'synchronized review item ' + id_)
        edit['generation'] = edit.get('generation', len(edit['versions'])) + 1
        edit['versions'].append(new_version)
        self.record_option_migration(edit, new_version, carried)
        self.bind(edit, text, row['start'] + start, row['start'] + end)
        self.mark_original_stale(edit, before, version, item['before'])
        previous_options = item.get('options', [{'label': 'A', 'after': item['after']}])
        if before != item['before'] or [(o['label'], o['after']) for o in options] != [(o['label'], o['after']) for o in previous_options]:
            self.stale({id_})
        self.retain_active_versions(edit)
        return {}, {'id': id_, 'version': new_version, 'previous_version': version, 'changed': True,
                    'before': before, 'options': options, 'source_revision': source_revision}

    def mark_original_stale(self, edit, before, previous_version, previous_before):
        from review_blocks import changes
        for note in edit.get('requests', []):
            if note.get('side') != 'original':
                continue
            a, b = note['start'], note['end']
            note_before = previous_before if note['version'] == previous_version else json.loads(self.contents(note['version'], 'span.json'))['before']
            edits = changes(note_before, before)
            if any((x < b and y > a) or (x == y and a < x < b) for x, y, _ in edits):
                note['source_stale'] = True
                continue
            shift = sum(len(value) - (y - x) for x, y, value in edits if y <= a)
            if before[a + shift:b + shift] != note['quote']:
                note['source_stale'] = True

    def advance_external_mirrors(self, sources, positions=None):
        mirrors = self.state.setdefault('source_mirrors', {})
        changed = False
        for rel in sources:
            current = self.read(rel)
            previous = mirrors.get(rel)
            if previous == current:
                continue
            supplied = (positions or {}).get(rel)
            if supplied is not None and (not isinstance(supplied, dict) or previous is None or
                    supplied.get('base_revision') != self.source_digest(previous) or not isinstance(supplied.get('blocks'), dict)):
                raise Conflict('编辑器定位基准已变化；请重新同步。')
            for block_id, block in self.state.get('blocks', {}).items():
                if block.get('file') != rel or not block.get('external'):
                    continue
                try:
                    row = self.external_block(current, rel, block_id)
                except ValueError as error:
                    block['locator']['conflict'] = str(error)
                else:
                    self.remember_block(current, rel, row)
            mirrors[rel] = current
            changed = True
        return changed

    def sync_saved(self, sources, positions=None):
        """Reconcile pending items in saved files, retaining independent conflicts."""
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('自动同步需要固定块模式。')
        if not isinstance(sources, dict) or any(not isinstance(k, str) or not isinstance(v, str) for k, v in sources.items()):
            raise Conflict('自动同步需要文件及其已保存版本。')
        for rel, revision in sources.items():
            if rel not in self.state['rounds'][-1]['files']:
                raise Conflict('文件不在当前审核范围。')
            if self.source_digest(self.read(rel)) != revision:
                raise Conflict('正文已再次变化；未保存自动同步结果。')
        if positions is not None and (not isinstance(positions, dict) or not set(positions) <= set(sources)):
            raise Conflict('编辑器定位文件与保存范围不一致。')
        mirrors_changed = self.advance_external_mirrors(sources, positions)
        results, conflicts = [], []
        for id_, edit in self.state['edits'].items():
            if edit['status'] not in PENDING or edit.get('file') not in sources:
                continue
            original = copy.deepcopy(edit)
            try:
                _, result = self.sync_block(id_, edit['versions'][-1], sources[edit['file']])
                if result['changed']:
                    results.append(result)
            except SyncConflict as error:
                self.state['edits'][id_] = original
                conflicts.append({'id': id_, 'message': str(error)})
        return {}, {'changed': mirrors_changed or bool(results), 'items': results, 'conflicts': conflicts}

    def relocate(self, id_, version, spec):
        self.assert_ready()
        if self.sidecar:
            raise Conflict('固定块模式不能按文字重新定位；请修复或重新关联块标记。')
        if not isinstance(spec, dict) or not isinstance(spec.get('before'), str) or any(not isinstance(spec.get(k, ''), str) for k in ('left', 'right')):
            raise FieldConflict('spec', 'Relocation needs exact before/left/right strings')
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING or edit['versions'][-1] != version:
            raise Conflict('Displayed candidate is stale or already decided')
        text, item = self.read(edit['file']), self.payload(edit)
        if spec.get('before') != self.live_excerpt(edit, item):
            raise Conflict('Relocation must preserve the exact original candidate text')
        a, b = locate(text, spec['before'], spec.get('left', ''), spec.get('right', ''))
        self.bind(edit, text, a, b, max(120, len(spec.get('left', ''))), max(120, len(spec.get('right', ''))))
        return {}, {'id': id_, 'version': version, 'relocated': True}

    def blob(self, raw):
        return self.git("hash-object", "-w", "--stdin", data=raw).decode().strip()

    def snapshot(self, files, label):
        """Immutable local snapshot; legacy storage uses scoped Git plumbing without HEAD/index writes."""
        if self.storage == "files":
            return self.snapshot_files(files)
        tree = {}
        for name, raw in sorted(files.items()):
            node = tree
            parts = Path(name).as_posix().split("/")
            for part in parts[:-1]:
                node = node.setdefault(part, {})
            node[parts[-1]] = self.blob(raw)

        def make(node):
            entries = []
            for name, value in sorted(node.items()):
                oid = make(value) if isinstance(value, dict) else value
                mode, typ = ("040000", "tree") if isinstance(value, dict) else ("100644", "blob")
                entries.append(f"{mode} {typ} {oid}\t{name}".encode("utf-8") + b"\0")
            return self.git("mktree", "-z", data=b"".join(entries)).decode().strip()

        oid = self.git("commit-tree", make(tree), "-m", label).decode().strip()
        ref = f"refs/codex-review/{self.state['session'][:8]}/{uuid.uuid4().hex[:12]}"
        self.git("update-ref", ref, oid, "0" * len(oid))
        return oid

    def snapshot_files(self, files):
        if self._prepared_snapshots is not None:
            raw = snapshot_bytes(files)
            oid = digest(raw)
            self._prepared_snapshots[oid] = dict(files)
            self._objects[oid] = json.loads(raw)['files']
            return oid
        return store_file_snapshot(self.object_root, files)

    def contents(self, commit, rel):
        if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", commit):
            raise Conflict("Invalid immutable object identity")
        return self.object_bytes(commit, rel).decode("utf-8")

    def object_bytes(self, commit, rel):
        if self.storage == "git":
            return self.git("show", f"{commit}:{rel}")
        if not re.fullmatch(r"[a-f0-9]{64}", commit):
            raise Conflict("Invalid local snapshot identity; legacy Git records require migration")
        if commit not in self._objects:
            started = time.perf_counter()
            raw = (self.object_root / (commit + ".json")).read_bytes()
            if digest(raw) != commit:
                raise Conflict("Local review snapshot integrity check failed")
            self._objects[commit] = json.loads(raw)['files']
            self.timings['object_read_s'] += time.perf_counter() - started
        return base64.b64decode(self._objects[commit][rel], validate=True)

    def migrate_storage(self, defer_pending=False):
        """One-time conversion of legacy objects; preserve IDs, notes and source."""
        self.assert_ready()
        if self.storage != "git":
            updated = self.defer_pending() if defer_pending else {}
            return updated, {"migrated": bool(updated), "storage": "files"}
        refs = {self.state["accepted"]}
        if self.state.get('auto_backup_projection'):
            refs.add(self.state['auto_backup_projection'])
        if self.state.get("submission"):
            refs.add(self.state["submission"])
        for rnd in self.state["rounds"]:
            refs.update([rnd["baseline"], rnd["accepted_start"]])
        for edit in self.state["edits"].values():
            refs.update(edit["versions"])
        converted = {}
        for old in refs:
            files = {}
            for row in self.git("ls-tree", "-rz", old).split(b"\0"):
                if not row:
                    continue
                meta, name = row.split(b"\t", 1)
                if meta.split()[1] != b"blob":
                    raise Conflict("Legacy review snapshot contains a non-file object")
                files[name.decode("utf-8")] = self.git("show", old + ":" + name.decode("utf-8"))
            self.storage = "files"
            converted[old] = self.snapshot(files, "migrated legacy snapshot")
            self.storage = "git"
        ref_fields = {"accepted", "baseline", "accepted_start", "submission", "version", "addressed_version", "auto_backup_projection"}
        def replace(value, field=None):
            if isinstance(value, dict):
                return {k: replace(v, k) for k, v in value.items()}
            if isinstance(value, list):
                return [converted.get(v, v) if field == "versions" else replace(v) for v in value]
            return converted.get(value, value) if field in ref_fields else value
        self.state = replace(self.state)
        self.state["schema"] = 2
        self.storage = "files"
        updated = self.defer_pending() if defer_pending else {}
        return updated, {"migrated": True, "storage": "files", "objects": len(converted), "source_changed": bool(updated)}

    def defer_pending(self):
        updated = {}
        for edit in self.state["edits"].values():
            if edit["status"] not in PENDING or edit.get("deferred", False):
                continue
            text = updated.get(edit["file"], self.read(edit["file"]))
            item = self.payload(edit)
            start, end = locate(text, item["after"], item["left"], item["right"])
            updated[edit["file"]] = text[:start] + item["before"] + text[end:]
            edit["deferred"] = True
        return updated

    def payload(self, edit):
        if not edit['versions'] and edit['status'] == 'accepted':
            if edit.get('accepted_fact'):
                return {'after': edit['accepted_fact']['after']}
            raise Conflict('已接收的旧审核项缺少保留事实；请核对原文，不能猜测位置。')
        item = json.loads(self.contents(edit["versions"][-1], "span.json"))
        if edit.get('accepted_option'):
            item['after'] = self.option_effect(edit, item, edit['versions'][-1], edit['accepted_option'])
        fact = edit.get('accepted_fact')
        if edit['status'] == 'accepted' and fact and fact['version'] == edit['versions'][-1] and fact['option'] == edit.get('accepted_option'):
            item['after'] = fact['after']
        return item

    def option_effect(self, edit, item, version, label):
        """Read the exact visible effect of a legacy option without replacing its object."""
        raw = self.option(item, label)['after']
        migrations = edit.get('option_migration', {})
        version_map = migrations.get(version)
        manifest = self.state.get('option_migration_manifest', {})
        matching = [key for key, versions in manifest.items() if version in versions and
                    self.state['edits'].get(key, {}).get('block_id') == edit.get('block_id')]
        item_id = edit.get('migration_item_id')
        if (version_map is not None or matching) and (item_id not in matching or not isinstance(version_map, dict) or
                                                     sorted(version_map) != sorted(manifest[item_id][version])):
            raise Conflict('候选的旧注释迁移清单不完整；未执行。')
        if version_map is None:
            if (self.state.get('option_migration_complete') or migrations or item_id is not None) and re.search(r'(?m)^\s*%\s*CODEX-', raw):
                raise Conflict(f'候选的旧注释没有该版本的精确迁移资料；文件 {edit["file"]}，版本 {version}，方案 {label}；未执行。请核对该候选及其迁移资料，外置状态无需再次执行内嵌状态迁移。')
            return raw
        proof = version_map.get(label)
        if proof is None:
            if re.search(r'(?m)^\s*%\s*CODEX-', raw):
                raise Conflict('候选的旧注释缺少精确迁移资料；未执行。')
            return raw
        origin = proof.get('origin_version', version) if isinstance(proof, dict) else None
        if not isinstance(proof, dict) or proof.get('rule_source') != f"candidate:{self.state['session']}:{item_id}:{origin}:{label}":
            raise Conflict('候选的旧注释来源与版本或方案不一致；未执行。')
        from review_option_migration import CandidateMigrationError, project
        try:
            visible = project(raw, {key: value for key, value in proof.items() if key not in ('rule_source', 'origin_version')})
            if origin != version:
                origin_proof = migrations.get(origin, {}).get(label)
                if not origin_proof or origin not in edit['versions']:
                    raise CandidateMigrationError('原候选及其迁移资料不可用')
                original = json.loads(self.contents(origin, 'span.json'))
                project(self.option(original, label)['after'], {key:value for key,value in origin_proof.items() if key != 'rule_source'})
                if (origin_proof.get('rule_source') != proof['rule_source'] or
                    [p['text'] for p in origin_proof['fragments']] != [p['text'] for p in proof['fragments']] or
                    origin_proof['question'] != proof['question'] or origin_proof['dependencies'] != proof['dependencies']):
                    raise CandidateMigrationError('候选规则或问题来源已变化')
            return visible
        except CandidateMigrationError as error:
            raise Conflict(str(error)) from error

    def carried_option_migration(self, edit, version, options):
        """Retain only unchanged legacy intent, bound to its immutable original."""
        from review_option_migration import CandidateMigrationError, prepare
        existing = edit.get('option_migration', {}).get(version, {})
        carried = {}
        original_item = json.loads(self.contents(version, 'span.json')) if existing else None
        for label, proof in existing.items():
            self.option_effect(edit, original_item, version, label)
            choice = next((item for item in options if item.get('label') == label), None)
            if choice is None:
                raise Conflict('候选方案已变化，无法保留其旧版规则。')
            try:
                candidate = prepare(choice['after'])
            except CandidateMigrationError as error:
                raise Conflict('候选旧版规则无法准确保留；未保存。') from error
            if ([p['text'] for p in candidate['fragments']] != [p['text'] for p in proof['fragments']] or
                candidate['question'] != proof['question'] or candidate['dependencies'] != proof['dependencies']):
                raise Conflict('候选旧版规则或问题关系已变化；未保存。')
            candidate['rule_source'] = proof['rule_source']
            candidate['origin_version'] = proof.get('origin_version', version)
            carried[label] = candidate
        return carried

    def record_option_migration(self, edit, version, carried):
        if carried:
            edit.setdefault('option_migration', {})[version] = carried
            self.state['option_migration_manifest'][edit['migration_item_id']][version] = list(carried)

    def option_view(self, edit, item, version, option):
        result = {**option, 'after': self.option_effect(edit, item, version, option['label'])}
        proof = edit.get('option_migration', {}).get(version, {}).get(option['label'])
        if proof:
            result['migration'] = {'rule_source':proof['rule_source'], 'fragments':copy.deepcopy(proof['fragments']),
                                   'origin_version':proof.get('origin_version', version),
                                   'status':'accepted' if edit.get('status') == 'accepted' and edit.get('accepted_option') == option['label'] else 'pending'}
        return result

    @staticmethod
    def option(item, label):
        options = item.get('options', [{'label': 'A', 'after': item['after'], 'reason': '已有单方案'}])
        for option in options:
            if option['label'] == label:
                return option
        raise Conflict('Unknown candidate option: ' + str(label))

    @staticmethod
    def validate_options(spec, required=False):
        if 'options' not in spec:
            if required:
                raise FieldConflict('spec.options', 'Provide ranked options A/B/C in one request')
            return None
        options = spec['options']
        if not isinstance(options, list) or not 1 <= len(options) <= 3:
            raise FieldConflict('spec.options', 'Provide one to three ranked options')
        if len(options) < 3 and not str(spec.get('fewer_options_reason', '')).strip():
            raise FieldConflict('spec.fewer_options_reason', 'Fewer than three options requires fewer_options_reason; do not invent filler variants')
        for i, option in enumerate(options):
            prefix = f'spec.options[{i}]'
            if not isinstance(option, dict):
                raise FieldConflict(prefix, 'Each ranked option must be an object')
            if option.get('label') != 'ABC'[i]:
                raise FieldConflict(prefix + '.label', 'Each ranked option needs sequential label A/B/C')
            if not isinstance(option.get('after'), str):
                raise FieldConflict(prefix + '.after', 'Candidate after must be complete LaTeX text')
            if not isinstance(option.get('reason'), str) or not option['reason'].strip():
                raise FieldConflict(prefix + '.reason', 'Each ranked option needs a nonempty reason')
            if 'summary' in option and (not isinstance(option['summary'], str) or not option['summary'].strip()):
                raise FieldConflict(prefix + '.summary', 'Option summary must describe the actual tradeoff in nonempty text')
        if 'intent' in spec:
            intent = spec['intent']
            if not isinstance(intent, dict) or set(intent) != {'goal', 'preserve'} or any(
                    not isinstance(intent[k], str) or not intent[k].strip() for k in ('goal', 'preserve')):
                raise FieldConflict('spec.intent', 'Revision intent needs nonempty goal and preserve text')
        if len({o['after'] for o in options}) != len(options):
            raise FieldConflict('spec.options', 'Options must contain distinct text, not duplicate candidates')
        return copy.deepcopy(options)

    def propose_options(self, spec, id_=None, version=None, roles=None, candidate_check=None, draft_origin=None):
        self.validate_options(spec, required=True)
        edit = None
        if id_:
            edit = self.state['edits'].get(id_)
            if not edit or edit['versions'][-1] != version:
                raise Conflict('Displayed candidate is stale; reread before replacing options')
        spec = {**spec, 'deferred': True}
        return self.propose(spec, id_, color_roles=roles, candidate_check=candidate_check, draft_origin=draft_origin)

    def merge_color_options(self, file, original, options, roles, spec=None, source=None, offset=None, manual=False):
        from review_color_marks import confirmed_source, merge, supported_marks

        unchanged = copy.deepcopy(options)
        if source is None or offset is None:
            return unchanged, '无法确认独立段落边界；保留原标记。', False
        left = source[:offset].replace('\r\n', '\n')
        right = source[offset + len(original):].replace('\r\n', '\n')
        block_left = re.search(r'(?m)^% TS-BLOCK-BEGIN id=[0-9a-f-]+ kind=paragraph\n$', left)
        block_right = re.match(r'\n?% TS-BLOCK-END id=[0-9a-f-]+(?:\n|$)', right)
        plain_left = re.sub(r'(?m)^% TS-BLOCK-(?:BEGIN|END)[^\n]*\n', '', left)
        plain_right = re.sub(r'(?m)^% TS-BLOCK-(?:BEGIN|END)[^\n]*\n', '', right)
        left_boundary = not plain_left or plain_left.endswith('\n\n') or plain_left.endswith('\\begin{document}\n')
        right_boundary = not plain_right or plain_right.startswith('\n\n') or plain_right.startswith('\n\\end{document}')
        if not left_boundary or not right_boundary or block_left and not block_right:
            return unchanged, '范围不是明确的独立段落；保留原标记。', False
        if re.search(r'[\\%$]|\r?\n[ \t]*\r?\n', original):
            return unchanged, '原段包含已有标记或复杂结构；保留原标记。', False
        if spec and any(spec.get(key) for key in ('fulfillment', 'fact_evidence')):
            return unchanged, '候选含精确履行或证据定位；保留原标记。', False
        graph = confirmed_source(roles, file, source, offset, self.read)
        marks = supported_marks(*graph) if graph is not None else set()
        if not marks and not manual:
            return unchanged, '修订宏定义或作用范围无法确认；保留原标记，可手动编辑。', False
        def words(value):
            return set(re.findall(r'[\u3400-\u9fff]|[^\W\d_]+|\d+', value.casefold()))
        old_words = words(original)
        unknown = False
        for option in unchanged:
            new_words = words(re.sub(r'\\[A-Za-z]+', '', option['after']))
            if not old_words.intersection(new_words):
                first = re.match(r'\s*(\\[A-Za-z]+)\{', option['after'])
                command = first.group(1) if first else None
                available = marks | ({command} if manual and command else set())
                merged = merge(option['after'], available)
                unknown = unknown or merged != option['after'] and command not in marks
                option['after'] = merged
        if len({o['after'] for o in unchanged}) != len(unchanged):
            return copy.deepcopy(options), '合并后方案不再互异；保留原标记。', False
        if unknown:
            return unchanged, '此模板的宏含义未能自动核实；仅当它是单参数纯颜色标记时才应用。保存本方案即确认已核实。', True
        return unchanged, '已合并连续同类修订标记。' if unchanged != options else '没有可安全合并的完整新增段落。', False

    def preview_color_marks(self, id_, version, label, roles):
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING or edit['versions'][-1] != version:
            raise Conflict('审核项已更新；请重新打开当前版本。')
        item = self.payload(edit)
        option = self.option(item, label)
        if edit.get('option_migration', {}).get(version, {}).get(label):
            return {'after':option['after'], 'changed':False, 'message':'候选含旧版迁移定位；保留原标记，可手动编辑。'}
        text = self.read(edit['file'])
        start, _ = self.locate_edit(text, edit, item)
        from review_color_marks import confirmed_source
        graph = confirmed_source(roles, edit['file'], text, start, self.read)
        if graph is None:
            return {'after':option['after'], 'changed':False, 'message':'无法确认编译入口或输入文件；保留原标记，可手动编辑。'}
        values, reason, warning = self.merge_color_options(edit['file'], item['before'], [option], roles, item, text, start, manual=True)
        return {'after': values[0]['after'], 'changed': values[0]['after'] != option['after'], 'message': reason,
                'requiresConfirmation': warning, 'sourceRevision':digest(graph[0].encode('utf-8')),
                'macro': re.match(r'\s*(\\[A-Za-z]+)\{', option['after']).group(1) if values[0]['after'] != option['after'] else None}

    @staticmethod
    def live_excerpt(edit, item):
        if edit['status'] == 'accepted':
            return item['after']
        return item["before"] if edit.get("deferred", False) else item["after"]

    def assert_ready(self):
        if not self.state or not self.state.get("rounds"):
            raise Conflict("Begin a review round first")
        if self.interrupted:
            if self.state['transaction'].get('kind') == 'migration':
                raise Conflict('迁移事务未完成；请显式预览并恢复迁移。')
            raise Conflict("Interrupted transaction: inspect status then explicitly recover")

    def begin(self, name, files, submission=None):
        if self.interrupted:
            raise Conflict("Recover the existing transaction first")
        if self.state is None:
            if self.sidecar:
                n, value = 1, 1
                for directory, folders, names in os.walk(self.repo, followlinks=False):
                    folders[:] = [f for f in folders if f not in {'.git', '.codex-review', '.latex-build', 'node_modules', 'clean_dir'}
                                  and not (Path(directory) / f).is_symlink() and not (Path(directory) / f).is_junction()]
                    for filename in names:
                        path = Path(directory) / filename
                        if path.suffix.lower() == '.tex' and not path.is_symlink() and not path.is_junction():
                            if DATA in path.read_text(encoding='utf-8-sig'):
                                raise Conflict('Existing embedded review state requires explicit migration')
            else:
                _, block, _ = split_state(self.text)
                counters = re.findall(r"CODEX-REVIEW-NEXT manuscript=(\d+) response=([a-z]+)", block)
                if len(counters) != 1:
                    raise Conflict("Supply/reconcile the one actual next-ID counter before initialization")
                n, s = counters[0]
                value = 0
                for c in s:
                    value = value * 26 + ord(c) - 96
            self.state = {"schema": 3 if self.sidecar else 2 if self.storage == "files" else 1, "session": uuid.uuid4().hex, "next": [int(n), value],
                          "rounds": [], "edits": {}, "submission": None}
        if self.storage == 'files':
            from auto_backup import ledger
            ledger(self)  # Reject an unfinished automatic job from another session.
            backup = self.backup_status()
            if (backup.get('job') or backup.get('saved_job') or backup.get('saved_pending') or
                    (backup.get('saved_status') or {}).get('status') in ('queued', 'running')):
                raise Conflict('后台备份尚未结束，请先核对其检查点，再开始新批次。')
            saved_done = backup.get('saved_done') or {}
            saved = saved_done.get('review') or {}
            if (saved.get('accepted') or saved.get('history')) and saved.get('session') == self.state['session'] and saved_done.get('commit'):
                for ref in ('HEAD', 'origin/master'):
                    check = subprocess.run([self.git_exe, '-C', str(self.repo), 'merge-base', '--is-ancestor', saved_done['commit'], ref],
                                           env=self.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                    if check.returncode == 1:
                        saved = {}
                        break
                    if check.returncode:
                        raise Conflict('无法核对已备份成果的 Git 历史：' + check.stderr.decode('utf-8', 'replace').strip())
            published = saved.get('accepted', {}) if saved.get('session') == self.state['session'] else {}
            if self.state.get('pending_backup') or any(
                    e['status'] == 'accepted' and e['versions'] and e.get('published_version') != e['versions'][-1]
                    and published.get(id_) != e['versions'][-1]
                    and not (saved.get('session') == self.state['session'] and e['versions'][-1] in saved.get('history', {}).get(id_, {}))
                    for id_, e in self.state['edits'].items()):
                raise Conflict('请先完成已接收成果的提交与推送，再开始新批次；未清除任何旧记录。')
            if any(e['status'] in PENDING and not e.get('deferred', False) for e in self.state['edits'].values()):
                raise Conflict('旧式候选仍在正文中，请先核对并转换为候选与正文分离的审核方式。')
        elif name in [r["name"] for r in self.state["rounds"]]:
            raise Conflict("Round names must not be reused")
        if not self.sidecar and self.state_rel not in files:
            raise Conflict("Include the canonical state owner in the round's file scope")
        if self.storage != 'files' and any(e["file"] not in files for e in self.state["edits"].values() if e["status"] in PENDING):
            raise Conflict("Carry every unresolved file into the next round")
        if self.storage == 'files' and any(protected_feedback(edit) for edit in self.state['edits'].values()):
            raise Conflict('仍有未处理或暂留批注；请先处理，不能开始新批次并丢失旧批注。')
        current = {p: self.read(p) for p in sorted(set(files))}
        if any(BEGIN in self.original[p].decode("utf-8-sig") for p in current if not self.sidecar and p != self.state_rel):
            raise Conflict("A second review-state owner exists; reconcile pointers first")
        if any(re.search(r"\\codex(?:replace|add|delete)\s*\{", t) for t in current.values()):
            raise Conflict("Unresolved legacy colored marks: migration requires an explicit preservation plan")
        if submission:
            if self.storage == "files":
                if not re.fullmatch(r"[a-f0-9]{64}", submission) or not (self.object_root / (submission + ".json")).is_file():
                    raise Conflict("Submitted identity must be an existing local snapshot; migrate legacy Git records first")
                oid = submission
            else:
                oid = self.git("rev-parse", "--verify", f"{submission}^{{commit}}").decode().strip()
            if self.state["submission"] and self.state["submission"] != oid:
                raise Conflict("Do not silently change the submitted baseline")
            self.state["submission"] = oid
        accepted = current.copy()
        for e in self.state["edits"].values():
            if e["status"] in PENDING and not e.get("deferred", False):
                item = self.payload(e)
                a, b = locate(accepted[e["file"]], item["after"], item["left"], item["right"])
                accepted[e["file"]] = accepted[e["file"]][:a] + item["before"] + accepted[e["file"]][b:]
        base = self.snapshot({p: t.encode("utf-8") for p, t in current.items()}, "review round baseline " + name)
        acc = self.snapshot({p: t.encode("utf-8") for p, t in accepted.items()}, "accepted projection at round start " + name)
        if self.storage == 'files':
            # Explicit begin replaces disposable pending work, not accepted prose.
            # Fixed-size batch identity keeps an old button/version from targeting
            # an identical candidate reissued as 1/a in a later batch.
            self.state.update(session=uuid.uuid4().hex, next=[1, 1], edits={}, rounds=[])
            for block in self.state.get('blocks', {}).values():
                dependencies = block.get('response_dependencies')
                if isinstance(dependencies, list) and all(isinstance(id_, str) for id_ in dependencies):
                    block.pop('response_dependencies')
            self.state['auto_backup_projection'] = acc
            self.state['auto_backup_base'] = acc
            for field in ('auto_backup_requested', 'auto_backup_done', 'auto_backup_items', 'auto_backup_projection_error', 'auto_backup_projection_frozen'):
                self.state.pop(field, None)
            self.state.pop('response_exceptions', None)
            self.state.pop('option_migration_manifest', None)
            self.state.pop('option_migration_complete', None)
            self.state.pop('recent_decisions', None)
        self.state["rounds"].append({"name": name, "baseline": base, "accepted_start": acc, "ids": [], "files": sorted(current)})
        if self.sidecar:
            self.advance_external_mirrors({file:self.source_digest(text) for file,text in current.items()})
            self.state['source_mirrors'] = {file:text for file,text in current.items()}
        self.state["accepted"] = acc
        return {}, {"round": name, "baseline": base, "accepted": acc}

    def question_source(self, name):
        return question_source(self.repo, name)

    def question_links(self, questions):
        if not isinstance(questions, list):
            raise Conflict('questions must be a list of verified original reviewer excerpts')
        normalized = []
        for question in questions:
            if not isinstance(question, dict) or not all(isinstance(question.get(k), str) and question[k].strip() for k in ('id', 'file', 'quote')):
                raise Conflict('Each reviewer question needs id, file and exact quote')
            raw = self.question_source(question['file'])
            previous = self.question_original.setdefault(question['file'], raw)
            if previous != raw:
                raise Conflict('Concurrent reviewer-question source modification')
            # Embedded state and generated linkage comments are not original
            # reviewer prose and can repeat the stored quote verbatim.
            source = body(raw.decode('utf-8-sig'))
            locate_question(source, question['quote'])
            entry = {k: question[k] for k in ('id', 'file', 'quote')}
            if entry not in normalized:
                normalized.append(entry)
        return normalized

    def response_readiness(self, questions, deps=(), basis=None):
        """Summarize manuscript associations without gating author decisions."""
        edits = self.state['edits']
        known = [q for e in edits.values() for q in e.get('questions', [])]
        known += [q for block in self.state.get('blocks', {}).values() for q in block.get('questions', [])]
        if not questions:
            unknown = bool(known or basis and basis.get('questions'))
            return {'ready': True, 'reason': '关联问题待核对' if unknown else '', 'blockers': [], 'basis': {}}
        try:
            questions = self.question_links(questions)
        except (Conflict, OSError, UnicodeError):
            return {'ready': True, 'reason': '关联问题待核对', 'blockers': [], 'basis': {}}
        exceptions = self.state.get('response_exceptions', [])
        question_deps = {q['id'] + '\0' + q['file'] + '\0' + q['quote']: set() for q in questions}
        for block in self.state.get('blocks', {}).values():
            for question in questions:
                if question in block.get('questions', []):
                    values = block.get('response_dependencies', [])
                    if not isinstance(values, list) or any(not isinstance(value, str) for value in values):
                        return {'ready': True, 'reason': '关联问题待核对', 'blockers': [], 'basis': {}}
                    question_deps[question['id'] + '\0' + question['file'] + '\0' + question['quote']].update(values)
        declared = {id_ for id_ in deps if id_ not in edits or edits[id_].get('kind') == 'manuscript'}
        declared.update(*question_deps.values())
        related = {id_: e for id_, e in edits.items() if e.get('kind') == 'manuscript' and
                   (id_ in declared or any(q in e.get('questions', []) for q in questions))}
        blockers, accepted = sorted(declared - set(related)), {}
        for id_, edit in related.items():
            successor = edits.get(edit.get('superseded_by'))
            linked = [q for q in questions if q in edit.get('questions', []) or
                      id_ in question_deps[q['id'] + '\0' + q['file'] + '\0' + q['quote']]]
            if successor and successor['status'] == 'accepted' and linked and all(q in successor.get('questions', []) for q in linked):
                continue
            if edit['status'] != 'accepted':
                linked = linked or questions
                if edit['status'] != 'rejected' or not linked or not all(q in exceptions for q in linked):
                    blockers.append(id_)
                continue
            fact = edit.get('accepted_fact') or {}
            accepted[id_] = {'version': edit['versions'][-1] if edit['versions'] else fact.get('version'),
                             'option': fact['option'] if fact else edit.get('accepted_option')}
        missing = [q['id'] for q in questions if not question_deps[q['id'] + '\0' + q['file'] + '\0' + q['quote']] and
                   not any(q in e.get('questions', []) for e in related.values()) and q not in exceptions]
        current_basis = {'questions': questions, 'accepted': accepted,
                         'exceptions': [q for q in questions if q in exceptions]}
        if blockers or missing:
            return {'ready': True, 'reason': '关联正文尚待审核或核对', 'blockers': blockers, 'questions': missing, 'basis': current_basis}
        if basis is not None and basis != current_basis:
            return {'ready': True, 'reason': '关联正文接收结果已变化，请核对回复', 'blockers': [], 'basis': current_basis}
        return {'ready': True, 'reason': '', 'blockers': [], 'basis': current_basis}

    def update_questions(self, id_, version, questions, replace=False):
        self.assert_ready()
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING:
            raise Conflict('Question metadata requires an existing unresolved candidate ID')
        if version != edit['versions'][-1]:
            raise Conflict('Displayed candidate is stale; reread the latest version before linking questions')
        data = self.inspect(id_, version)
        if not data['source_match']:
            raise Conflict(data['conflict'])
        incoming = self.question_links(questions)
        combined = incoming if replace else self.question_links(edit.get('questions', [])) + incoming
        merged = []
        for question in combined:
            if question not in merged:
                merged.append(question)
        edit['questions'] = merged
        return {}, {'id': id_, 'version': version, 'mode': 'replace' if replace else 'append', 'questions': merged}

    def manual_rebase(self, id_, version, spec):
        self.assert_ready()
        if not isinstance(spec, dict):
            raise Conflict('人工更新需要准确的块、选区和候选方案。')
        edit = self.state['edits'].get(id_)
        if not edit or edit['status'] not in PENDING or edit['versions'][-1] != version:
            raise Conflict('审核项已变化；请重新打开。')
        old = self.payload(edit)
        original_options = old.get('options', [{'label': 'A', 'after': old['after'], 'reason': '已有单方案'}])
        values = spec.get('options')
        if not isinstance(values, list) or len(values) != len(original_options) or any(
                not isinstance(value, dict) or value.get('label') != old_option['label'] or not isinstance(value.get('after'), str)
                for value, old_option in zip(values, original_options)):
            raise Conflict('必须提交当前全部候选方案。')
        options = copy.deepcopy(original_options)
        for option, value in zip(options, values):
            proof = edit.get('option_migration', {}).get(version, {}).get(option['label'])
            visible = self.option_effect(edit, old, version, option['label'])
            if visible.replace('\r\n', '\n') != value['after'].replace('\r\n', '\n'):
                option['after'] = (''.join(part['text'] for part in proof['fragments']) if proof else '') + value['after']
                option['manually_edited'] = True
        carried = self.carried_option_migration(edit, version, options)
        revised = {'options': options, 'fewer_options_reason': old.get('fewer_options_reason') or '人工更新已有候选'}
        if 'intent' in old:
            revised['intent'] = old['intent']
        return self.propose(revised, id_, manual_anchor=spec, migration_carry=carried)

    def propose(self, spec, rework=None, manual_anchor=None, migration_carry=None, color_roles=None, candidate_check=None, draft_origin=None):
        self.assert_ready()
        discard_annotations = spec.get('discard_annotations', False)
        if type(discard_annotations) is not bool or (discard_annotations and not rework):
            raise Conflict('discard_annotations is a boolean option for rework only')
        if discard_annotations and spec.get('resolve_requests'):
            raise Conflict('Choose annotation discard or individual request resolution, not both')
        questions = self.question_links(spec['questions']) if 'questions' in spec else None
        edits = self.state["edits"]
        if rework:
            if rework not in edits or edits[rework]["status"] not in PENDING:
                raise Conflict("Only unresolved IDs can be reworked; accepted text needs a new ID")
            edit = edits[rework]
            old = self.payload(edit)
            rel = edit["file"]
            before, left, right = self.live_excerpt(edit, old), old["left"], old["right"]
            original = old["before"]
            deferred = edit.get("deferred", False)
        else:
            rel = spec["file"]
            if rel not in self.state["rounds"][-1]["files"]:
                raise Conflict("File is outside the registered round")
            if spec.get("kind") not in ("manuscript", "response"):
                raise Conflict("kind must be manuscript or response")
            if 'before' in spec and not isinstance(spec['before'], str):
                raise FieldConflict('spec.before', 'Provide before as a string')
            before, left, right = spec.get("before"), spec.get("left", ""), spec.get("right", "")
            if before is None and (not self.sidecar or not isinstance(spec.get('block_id'), str) or not isinstance(spec.get('source_revision'), str)):
                raise FieldConflict('spec.before', 'Provide before, or a registered block_id and the source_revision read for drafting')
            original = before
            deferred = spec.get("deferred", self.storage == "files")
            if type(deferred) is not bool:
                raise Conflict("deferred must be a boolean")
            if self.storage == 'files' and not deferred:
                raise Conflict("新候选必须 deferred=true；接收后才替换正文。旧记录仍可读取。")
        text = self.read(rel)
        if 'source_revision' in spec and spec['source_revision'] != self.source_digest(text):
            raise Conflict('正文版本已变化；请重新读取后拟写候选。')
        if manual_anchor is not None:
            if not self.sidecar or not rework or not deferred or manual_anchor.get('block_id') != edit.get('block_id'):
                raise Conflict('人工更新需要当前待审项的固定块。')
            if manual_anchor.get('source_revision') != self.source_digest(text):
                raise Conflict('正文已变化；请重新选择范围。')
            row = self.block_row(text, rel, edit['block_id'])
            start, end = manual_anchor.get('start'), manual_anchor.get('end')
            current = text[row['start']:row['end']]
            normalized = current.replace('\r\n', '\n')
            if type(start) is not int or type(end) is not int or not 0 <= start <= end <= len(normalized) or normalized[start:end] != manual_anchor.get('quote'):
                raise Conflict('选区与当前审核块不一致；请重新选择。')
            offsets = [0]
            pos = 0
            while pos < len(current):
                pos += 2 if current[pos:pos + 2] == '\r\n' else 1
                offsets.append(pos)
            a, b = row['start'] + offsets[start], row['start'] + offsets[end]
            before = original = text[a:b]
            if '% TS-BLOCK-' in before:
                raise Conflict('选区不能跨越固定审核块标记。')
            left, right = text[max(0, a - 120):a], text[b:b + 120]
        elif rework and any(k in spec for k in ('before', 'left', 'right')):
            if spec.get('before', before) != before:
                raise Conflict('Rework relocation cannot change original text')
            left, right = spec.get('left', left), spec.get('right', right)
            a, b = self.locate_edit(text, edit, old) if self.sidecar else locate(text, before, left, right)
        elif rework:
            a, b = self.locate_edit(text, edit, old)
            anchor = self.anchor_context(edit, old)
            left, right = anchor['left'], anchor['right']
        elif self.sidecar:
            block_id = spec.get('block_id')
            block = self.state.get('blocks', {}).get(block_id)
            if not block or block['file'] != rel:
                raise Conflict('必须指定该文件已登记的固定审核块。')
            row = self.block_row(text, rel, block_id)
            from review_blocks import kind_matches
            if not kind_matches(block['kind'], row['kind']):
                raise Conflict('审核块类型已变化：' + block_id)
            if before is None:
                before = original = text[row['start']:row['end']]
                a, b = row['start'], row['end']
            else:
                a, b = locate(text[row['start']:row['end']], before, left, right)
                a, b = a + row['start'], b + row['start']
        else:
            a, b = locate(text, before, left, right)
        from document_roles import block_span, BEGIN as ROLE_BEGIN, END as ROLE_END
        protected = block_span(text)
        if protected and (a < protected[1] and b > protected[0] or a == b and protected[0] <= a < protected[1]):
            raise Conflict('文件角色登记是项目配置，不是正文候选；请通过文件角色确认入口更新。')
        options = self.validate_options(spec)
        color_reason = None
        if options is not None and color_roles is not None:
            options, color_reason, _ = self.merge_color_options(rel, original, options, color_roles, spec, text, a)
        requested_options = {option['label']: option['after'] for option in options or []}
        if not rework and self.state.get('option_migration_complete') and any(
                isinstance(value, str) and re.search(r'(?m)^\s*%\s*CODEX-', value)
                for value in ([spec.get('after', '')] if options is None else [option['after'] for option in options])):
            raise Conflict('新候选含未迁移的旧版机器注释；请先明确方案内容，未保存。')
        if rework and (edit.get('option_migration') or self.state.get('option_migration_complete')):
            if migration_carry is not None:
                if options is None or self.carried_option_migration(edit, edit['versions'][-1], options) != migration_carry:
                    raise Conflict('候选旧版规则与原方案不一致；未保存。')
                if any(option['label'] not in migration_carry and re.search(r'(?m)^\s*%\s*CODEX-', option['after']) for option in options):
                    raise Conflict('候选含未关联的旧版机器注释；未保存。')
            elif any(isinstance(value, str) and re.search(r'(?m)^\s*%\s*CODEX-', value) for value in
                     ([spec.get('after', '')] if options is None else [option['after'] for option in options])):
                raise Conflict('新返修方案含旧版机器注释；请先明确方案内容，未替换候选。')
        after = options[0]['after'] if options else spec["after"]
        ending = source_line_ending(text) if self.sidecar else None
        if ending:
            def source_eol(value):
                return with_line_ending(value, ending)
            after = source_eol(after)
            if options:
                for option in options:
                    proof = (migration_carry or {}).get(option['label'])
                    if proof:
                        from review_option_migration import project
                        visible = project(option['after'], {key:value for key,value in proof.items() if key not in ('rule_source', 'origin_version')})
                        option['after'] = ''.join(part['text'] for part in proof['fragments']) + source_eol(visible)
                    else:
                        option['after'] = source_eol(option['after'])
                after = options[0]['after']
                if migration_carry:
                    migration_carry = self.carried_option_migration(edit, edit['versions'][-1], options)
                if len({option['after'] for option in options}) != len(options):
                    raise FieldConflict('spec.options', 'Options become identical with the source line endings')
        if any('% TS-BLOCK-' in value for value in [before, original, after, *[o['after'] for o in options or []]]):
            raise Conflict('候选范围和内容不能包含固定审核块标记。')
        if any(marker in value for value in [before, after, *[o['after'] for o in options or []]] for marker in (ROLE_BEGIN, ROLE_END)):
            raise Conflict('不能把文件角色登记混入正文候选。')
        for replacement in ([o['after'] for o in options] if options else [after]):
            self.protect_excerpt_slots(rel, text, a, b, replacement)
        if (not options and (before == after or (rework and old["after"] == after))) or (options and all(o['after'] == original for o in options)):
            raise Conflict("No content change")
        if rework and options and options == old.get('options') and manual_anchor is None and spec.get('fact_evidence', old.get('fact_evidence', [])) == old.get('fact_evidence', []):
            raise Conflict('No content change')
        requested_scope = spec.get('review_scope')
        if requested_scope not in (None, 'group'):
            raise Conflict('review_scope 只能显式指定 group。')
        block_identity = edit.get('block_id') if rework else spec.get('block_id')
        block = self.state.get('blocks', {}).get(block_identity, {})
        block_kind = block.get('kind')
        group_scope = (requested_scope == 'group' or rework and edit.get('scope_policy') == 'group' or block_kind == 'group'
                       or complete_review_list(original))
        # A pending draft has an empty baseline. Its rendered candidate owns
        # the paragraph separators until acceptance transfers them to the source.
        separators = original if block_kind != 'slot' or 'draft_origin' in block else ''
        if rework and not original and 'draft_origin' in old and not draft_origin:
            separators = old['after']
        if separators and (edit['kind'] if rework else spec['kind']) == 'manuscript' and not group_scope:
            leading = re.match(r'^(?:\r\n|\r|\n)*', separators)[0]
            trailing = re.search(r'(?:\r\n|\r|\n)*$', separators)[0]
            boundary = len(leading) + len(trailing)
            if boundary <= len(separators):
                def keep_source_breaks(value):
                    return leading + re.sub(r'^(?:\r\n|\r|\n)+|(?:\r\n|\r|\n)+$', '', value) + trailing
                if options:
                    for option in options:
                        option['after'] = keep_source_breaks(option['after'])
                    if len({o['after'] for o in options}) != len(options):
                        raise FieldConflict('spec.options', 'Options become identical with the paragraph separators')
                    after = options[0]['after']
                else:
                    after = keep_source_breaks(after)
        if not group_scope and (edit['kind'] if rework else spec['kind']) == 'manuscript' and any(
                complete_review_list(value) for value in ([o['after'] for o in options] if options else [after])):
            validate_review_unit(original)
            group_scope = True
        if group_scope and self.sidecar and block_kind == 'group':
            row = self.block_row(text, rel, block_identity)
            if original.strip() != text[row['start']:row['end']].strip():
                raise Conflict('整组审核范围须覆盖作者选择的整个固定块；未保存候选。')
        if self.storage == 'files' and (not rework or edit.get('scope_policy') in ('single-unit', 'group')):
            kind = edit['kind'] if rework else spec['kind']
            linked = questions if questions is not None else edit.get('questions', []) if rework else []
            response_scope = kind == 'response' and self.sidecar and bool(linked)
            # A new item must start inside a separately prepared single unit;
            # existing items retain their original fixed-block anchor.
            registered_questions = self.state.get('blocks', {}).get(spec.get('block_id'), {}).get('questions', []) if not rework else []
            if response_scope and registered_questions and any(q not in registered_questions for q in linked):
                raise Conflict('回复候选的问题关联超出已登记的固定范围。')
            if not response_scope or not rework and not registered_questions:
                (validate_review_group if group_scope else validate_review_unit)(original)
            elif response_scope:
                validate_response_content(original)
            validate_candidate = validate_response_content if response_scope else validate_review_group if group_scope else validate_review_unit
            if options:
                for i, option in enumerate(options):
                    try:
                        validate_candidate(option['after'])
                    except Conflict as error:
                        raise FieldConflict(f'spec.options[{i}].after', str(error)) from error
            else:
                validate_candidate(after)
        # Refuse overlap with another unresolved edit, including insertion boundaries.
        for id_, other in edits.items():
            if id_ == rework or other["file"] != rel or other["status"] not in PENDING:
                continue
            obj = self.payload(other)
            try:
                x, y = self.locate_edit(text, other, obj)
            except Conflict:
                if self.sidecar:
                    target_block = edit.get('block_id') if rework else spec.get('block_id')
                    if other.get('block_id') != target_block:
                        try:
                            other_row = self.block_row(text, rel, other.get('block_id'))
                            target_row = self.block_row(text, rel, target_block)
                            if other_row['end'] <= target_row['start'] or target_row['end'] <= other_row['start']:
                                continue
                        except Conflict:
                            # An unresolvable unrelated item has no trustworthy
                            # range to overlap the explicitly selected block.
                            continue
                    raise Conflict('相关审核块存在失配候选或位置不明；请先核对该候选。')
                # Consider all exact possible spans of the broken item. It cannot
                # block a disjoint new target merely because it shares the file.
                needle = self.live_excerpt(other, obj)
                possible = []
                if needle:
                    at = text.find(needle)
                    while at >= 0:
                        possible.append((at, at + len(needle)))
                        at = text.find(needle, at + 1)
                else:
                    context = self.anchor_context(other, obj)
                    for side in ('left', 'right'):
                        value = context[side]
                        if not value:
                            continue
                        at = text.find(value)
                        while at >= 0:
                            point = at + len(value) if side == 'left' else at
                            possible.append((point, point))
                            at = text.find(value, at + 1)
                    if not context['left'] and not context['right']:
                        possible.append((a, b))
                if not any(max(a, x) < min(b, y) or a == b and x <= a <= y or x == y and a <= x <= b
                           for x, y in possible):
                    continue
                raise OverlapConflict(id_, other['versions'][-1], rel)
            if max(a, x) < min(b, y) or (a == b and x < a < y) or (x == y and a < x < b):
                raise OverlapConflict(id_, other['versions'][-1], rel)
        deps = spec.get("deps", edit.get("deps", []) if rework else [])
        if any(d not in edits or d == rework for d in deps):
            raise Conflict("Dependencies must refer to other existing IDs")
        # A revision of an existing item may not introduce a dependency cycle.
        def reaches(id_, target, seen):
            if id_ == target:
                return True
            if id_ in seen:
                return False
            seen.add(id_)
            return any(reaches(d, target, seen) for d in edits[id_].get("deps", []))
        if rework and any(reaches(d, rework, set()) for d in deps):
            raise Conflict("Dependency cycle")
        kind = edit['kind'] if rework else spec['kind']
        if candidate_check:
            candidate_check(rel, kind, text, a, b, before, options, block_kind)
        effective_questions = questions if questions is not None else edit.get('questions', []) if rework else []
        response_basis = None
        if kind == 'response':
            readiness = self.response_readiness(effective_questions, deps)
            response_basis = readiness['basis']
        id_ = rework
        if not id_:
            which = 0 if spec["kind"] == "manuscript" else 1
            id_ = str(self.state["next"][0]) if which == 0 else letters(self.state["next"][1])
            if id_ in edits:
                raise Conflict("ID counter collides with issued history")
            self.state["next"][which] += 1
            edit = {"file": rel, "kind": spec["kind"], "status": "pending", "versions": [], "deps": []}
            if self.sidecar:
                edit['block_id'] = block_id
            if self.storage == 'files':
                edit['scope_policy'] = 'group' if group_scope else 'single-unit'
            if deferred:
                edit["deferred"] = True
            edits[id_] = edit
        if rework and group_scope and edit.get('scope_policy') == 'single-unit':
            edit['scope_policy'] = 'group'
        item = {"before": original, "after": after, "left": text[max(0, a - max(120,len(left))):a], "right": text[b:b + max(120,len(right))]}
        if draft_origin:
            item['draft_origin'] = draft_origin
        elif rework and 'draft_origin' in old:
            item['draft_origin'] = {**old['draft_origin'], 'revised': True}
        if options:
            item['options'] = options
            item['fewer_options_reason'] = spec.get('fewer_options_reason', '')
        if 'intent' in spec:
            item['intent'] = copy.deepcopy(spec['intent'])
        terms = spec.get('protected_terms', old.get('protected_terms', []) if rework else [])
        if not isinstance(terms, list) or any(not isinstance(term, str) or not term.strip() for term in terms) or len(set(terms)) != len(terms):
            raise FieldConflict('spec.protected_terms', 'Protected terms must be distinct nonempty strings')
        if terms:
            item['protected_terms'] = terms.copy()
        if 'fact_evidence' in spec:
            from reference_context import evidence_range, evidence_source
            from review_facts import changes as fact_changes
            entries = spec['fact_evidence']
            if not isinstance(entries, list):
                raise FieldConflict('spec.fact_evidence', 'Evidence must be an array')
            choices = {o['label']:o['after'] for o in options or []}
            checked = []
            for entry in entries:
                if not isinstance(entry, dict) or set(entry) != {'option','change_index','kind','change_old','change_new','file','start','end','quote','source_revision'}:
                    raise FieldConflict('spec.fact_evidence', 'Each evidence entry needs an exact change and source range')
                if any(not isinstance(entry[k], str) for k in ('option','kind','file','quote','source_revision')) or any(type(entry[k]) is not int for k in ('change_index','start','end')):
                    raise FieldConflict('spec.fact_evidence', 'Evidence identity and offsets have invalid types')
                candidate = choices.get(entry['option'])
                changes = fact_changes(original, candidate, terms) if candidate is not None else []
                i = entry['change_index']
                if (not 0 <= i < len(changes) or changes[i]['kind'] != entry['kind']
                        or entry['change_old'] != [list(value) for value in changes[i]['old']]
                        or entry['change_new'] != [list(value) for value in changes[i]['new']]):
                    raise FieldConflict('spec.fact_evidence', 'Evidence does not identify a current option change')
                path, raw, evidence_text = evidence_source(self.repo, entry['file'])
                if digest(raw) != entry['source_revision'] or not evidence_range(evidence_text, entry['start'], entry['end']) or evidence_text[entry['start']:entry['end']] != entry['quote']:
                    raise FieldConflict('spec.fact_evidence', 'Evidence source revision, range or quote changed')
                previous = self.evidence_original.setdefault(entry['file'], raw)
                if previous != raw:
                    raise Conflict('Evidence changed during candidate preparation')
                checked.append(copy.deepcopy(entry))
            item['fact_evidence'] = checked
        if 'fulfillment' in spec:
            if not rework or not isinstance(spec['fulfillment'], list):
                raise FieldConflict('spec.fulfillment', 'Fulfillment applies to existing review requests only')
            requests = {r['id']: r for r in feedback_notes(edit) if r.get('status') == 'open'}
            choices = {o['label']: o['after'] for o in options or []}
            mappings = []
            for mapping in spec['fulfillment']:
                if not isinstance(mapping, dict) or set(mapping) != {'request','request_version','request_text','option','start','end','quote','explanation','status'}:
                    raise FieldConflict('spec.fulfillment', 'Each mapping needs the exact request, option, range and explanation')
                if any(not isinstance(mapping[k], str) for k in ('request','request_version','request_text','option','quote','explanation','status')):
                    raise FieldConflict('spec.fulfillment', 'Mapping identity and explanation must be text')
                request = requests.get(mapping['request'])
                candidate = requested_options.get(mapping['option'])
                a_, b_ = mapping['start'], mapping['end']
                if not request or request['version'] != mapping['request_version'] or request['text'] != mapping['request_text']:
                    raise FieldConflict('spec.fulfillment', 'Request identity or text has changed')
                if candidate is None or type(a_) is not int or type(b_) is not int or not 0 <= a_ < b_ <= len(candidate) or candidate[a_:b_] != mapping['quote']:
                    raise FieldConflict('spec.fulfillment', 'Range must match the complete selected option')
                if mapping['status'] not in ('attempted','partial','author','evidence') or not isinstance(mapping['explanation'], str) or not mapping['explanation'].strip():
                    raise FieldConflict('spec.fulfillment', 'Mapping needs a valid status and explanation')
                saved = copy.deepcopy(mapping)
                stored = choices[mapping['option']]
                if stored != candidate:
                    normalized = source_eol(candidate) if ending else candidate
                    if normalized.strip('\r\n') != stored.strip('\r\n'):
                        raise FieldConflict('spec.fulfillment', 'Range cannot be mapped to the saved option')
                    if ending and any(source_eol(candidate[:point]) + source_eol(candidate[point:]) != normalized for point in (a_, b_)):
                        raise FieldConflict('spec.fulfillment', 'Range splits a line ending in the saved option')
                    # Preserve the exact range through line-ending conversion and
                    # any paragraph separators restored around the option body.
                    stored_prefix = len(stored) - len(stored.lstrip('\r\n'))
                    input_prefix = len(normalized) - len(normalized.lstrip('\r\n'))
                    shift = stored_prefix - input_prefix
                    start = (len(source_eol(candidate[:a_])) if ending else a_) + shift
                    quote = source_eol(mapping['quote']) if ending else mapping['quote']
                    if start < 0 or stored[start:start + len(quote)] != quote:
                        raise FieldConflict('spec.fulfillment', 'Range cannot be mapped to the saved option')
                    saved.update(start=start, end=start + len(quote), quote=quote)
                mappings.append(saved)
            item['fulfillment'] = mappings
        if self.storage == 'files':
            item['batch'] = self.state['session']
        if manual_anchor is not None:
            item['manual_revision'] = uuid.uuid4().hex
        if rework and any(not r.get('id') or not r.get('version') for r in [*edit.get('requests', []), *(edit.get('previous_feedback') or {}).get('requests', [])]):
            raise Conflict('旧批注身份不完整；请先核对，未替换候选或批注。')
        if rework and any(r['id'] in spec.get('resolve_requests', []) and r.get('held', False) for r in edit.get('requests', [])):
            raise Conflict('暂留批注请先由作者取消暂留。')
        commit = self.snapshot({"original.tex": original.encode("utf-8"), "candidate.tex": after.encode("utf-8"),
                                "span.json": json.dumps(item, ensure_ascii=False).encode("utf-8")}, "review item " + id_)
        if rework:
            notes = [r for r in edit.get('requests', []) if r['status'] in ('open', 'addressed-pending-review') or r.get('held', False)]
            current_ids = {(r['id'], r['version']) for r in notes}
            older = [r for r in (edit.get('previous_feedback') or {}).get('requests', [])
                     if (r['id'], r['version']) not in current_ids and (r.get('status') in ('open', 'addressed-pending-review') or r.get('held', False))]
            notes = [*older, *notes]
            if notes:
                edit['previous_feedback'] = {'version': edit['versions'][-1], 'requests': copy.deepcopy(notes)}
            else:
                edit.pop('previous_feedback', None)
        edit['generation'] = edit.get('generation', len(edit['versions'])) + 1
        edit["versions"].append(commit)
        if migration_carry:
            self.record_option_migration(edit, commit, migration_carry)
        if deferred:
            self.bind(edit, text, a, b, len(item['left']), len(item['right']))
        edit.update({"deps": deps, "location": spec.get("location", edit.get("location", ""))})
        if kind == 'response':
            edit['response_basis'] = response_basis
            edit.pop('freshness', None)
        elif rework:
            edit.pop('freshness', None)
        if 'location_zh' in spec:
            if not isinstance(spec['location_zh'], str):
                raise Conflict('location_zh must be a string')
            edit['location_zh'] = spec['location_zh']
        elif 'location' in spec:
            edit.pop('location_zh', None)
        if questions is not None:
            edit['questions'] = questions
        if rework:
            edit["status"] = "rework"
            if manual_anchor is not None and original != old['before']:
                self.mark_original_stale(edit, original, edit['versions'][-2], old['before'])
            if discard_annotations:
                edit['requests'] = [r for r in edit.get('requests', []) if r.get('held', False)]
            resolved = spec.get("resolve_requests", [])
            available = {r["id"] for r in edit.get("requests", []) if r["status"] == "open"}
            if not set(resolved) <= available:
                raise Conflict("Unknown or already closed feedback request")
            for request in edit.get("requests", []):
                if request["id"] in resolved:
                    request["status"] = "addressed-pending-review"
                    request["addressed_version"] = commit
            self.stale({id_})
        self.retain_active_versions(edit)
        if id_ not in self.state["rounds"][-1]["ids"]:
            self.state["rounds"][-1]["ids"].append(id_)
        result = {"id": id_, "status": edit["status"]}
        if color_reason is not None:
            result['color_marks'] = color_reason
        return ({} if deferred else {rel: text[:a] + after + text[b:]}), result

    @staticmethod
    def retain_active_versions(edit):
        """Retain the current snapshot and snapshots referenced by review material."""
        keep = {edit['versions'][-1]}
        for note in edit.get('requests', []):
            keep.add(note['version'])
            if note.get('addressed_version'):
                keep.add(note['addressed_version'])
        previous = edit.get('previous_feedback')
        if previous:
            keep.add(previous['version'])
            for note in previous['requests']:
                keep.add(note['version'])
                if note.get('addressed_version'):
                    keep.add(note['addressed_version'])
        if edit.get('published_version'):
            keep.add(edit['published_version'])
        for versions in edit.get('option_migration', {}).values():
            keep.update(proof['origin_version'] for proof in versions.values() if proof.get('origin_version'))
        if edit.get('option_migration', {}).get(edit['versions'][-1]):
            keep.add(edit['versions'][-1])
        for version, versions in edit.get('option_migration', {}).items():
            if any(not proof.get('origin_version') for proof in versions.values()):
                keep.add(version)
        edit['versions'] = [version for version in edit['versions'] if version in keep]

    def stale(self, changed):
        seen = set(changed)
        while True:
            more = {k for k, e in self.state["edits"].items() if set(e.get("deps", [])) & seen} - seen
            if not more:
                break
            for k in more:
                self.state["edits"][k]["freshness"] = "needs-recheck"
            seen |= more

    def projection_span(self, text, item):
        """Use exact original text or the immutable candidate's two source boundaries."""
        try:
            return locate(text, item['before'], item['left'], item['right'])
        except Conflict:
            if not item['before'].strip():
                raise
        left, right = item['left'], item['right']
        a, b = text.find(left) if left else -1, text.find(right) if right else -1
        bounded = (a >= 0 and b >= a + len(left)
                   and text.find(left, a + 1) < 0 and text.find(right, b + 1) < 0)
        if bounded:
            if item.get('batch') != self.state['session']:
                raise Conflict('候选缺少当前批次的不可变来源关系；不推断投影范围。')
            return a + len(left), b
        # Retain exact-content projection when only the surrounding manual edits
        # differ. A changed original needs both boundaries; never align by similarity.
        return locate(text, item['before'])

    def decide(self, accept, reject, expected_versions=None, option=None, saved_backup=False, *, preserve_feedback=False):
        previous = self.state
        previous_cache = self._read_cache
        self._read_cache = {}
        self.state = copy.deepcopy(previous)
        try:
            return self._decide(accept, reject, expected_versions, option, saved_backup, preserve_feedback)
        except Exception:
            # Restore the in-memory ledger too; no partial decisions on failure.
            self.state = previous
            raise
        finally:
            self._read_cache = previous_cache

    def delete_items(self, items, session):
        """Remove exact pending review records without changing source or objects."""
        self.assert_ready()
        if not session or session != self.state['session']:
            raise Conflict('审核批次已变化；未删除任何项。')
        ids = [item['id'] for item in items]
        if not ids or len(set(ids)) != len(ids):
            raise Conflict('请指定不重复的审核项。')
        selected = set(ids)
        for item in items:
            edit = self.state['edits'].get(item['id'])
            if not edit or edit['status'] not in PENDING or not edit.get('versions') or edit['versions'][-1] != item['version']:
                raise Conflict('审核项已变化：' + item['id'] + '；未删除任何项。')
        for id_, edit in self.state['edits'].items():
            if id_ in selected:
                continue
            references = set(edit.get('deps', [])) | set((edit.get('response_basis') or {}).get('accepted', {}))
            if edit.get('superseded_by'):
                references.add(edit['superseded_by'])
            if selected & references:
                raise Conflict('审核项仍被 ' + id_ + ' 引用；未删除任何项。')
        for block in self.state.get('blocks', {}).values():
            if selected & set(block.get('response_dependencies', [])):
                raise Conflict('审核项仍被固定块的问题依赖引用；未删除任何项。')
        # Keep questions that would otherwise disappear with the last item on
        # its already registered source block; legacy state has no such slot.
        surviving_questions = [q for id_, edit in self.state['edits'].items() if id_ not in selected for q in edit.get('questions', [])]
        surviving_questions += [q for block in self.state.get('blocks', {}).values() for q in block.get('questions', [])]
        registrations = []
        for id_ in ids:
            edit = self.state['edits'][id_]
            for question in edit.get('questions', []):
                if question in surviving_questions:
                    continue
                block = self.state.get('blocks', {}).get(edit.get('block_id'))
                if not block:
                    raise Conflict('问题关联没有可保留的固定块；未删除任何项。')
                registrations.append((block, question))
                surviving_questions.append(question)
        for block, question in registrations:
            block.setdefault('questions', []).append(question)
        for id_ in ids:
            edit = self.state['edits'].pop(id_)
            self.state.get('option_migration_manifest', {}).pop(edit.get('migration_item_id', id_), None)
        return {}, {'deleted': ids}

    def _decide(self, accept, reject, expected_versions=None, option=None, saved_backup=False, preserve_feedback=False):
        self.assert_ready()
        ids = accept + reject
        if not ids or len(set(ids)) != len(ids):
            raise Conflict("Specify distinct exact IDs")
        if self.sidecar and (expected_versions is None or any(not expected_versions.get(id_) for id_ in ids)):
            raise Conflict('固定块审核必须提供每项准确版本。')
        updated, accepted, decisions, operations, conflicts = {}, {}, {}, {}, []
        sources, source_endings, spans = {}, {}, {}
        inline_files = {e['file'] for e in self.state['edits'].values()
                        if e['status'] in PENDING and not e.get('deferred', False)}
        # All decisions are checked against the same source/state version.
        for id_ in ids:
            try:
                edit = copy.deepcopy(self.state['edits'].get(id_))
                if not edit or edit['status'] not in PENDING:
                    raise Conflict('ID is missing or already decided')
                if expected_versions is not None and expected_versions.get(id_) != edit['versions'][-1]:
                    raise Conflict('Displayed candidate is stale; reopen the latest version before deciding')
                rel = edit['file']
                if rel not in sources:
                    sources[rel] = self.read(rel)
                    if self.sidecar:
                        source_endings[rel] = source_line_ending(sources[rel])
                text, item = sources[rel], self.payload(edit)
                if id_ in accept or not edit.get('deferred', False):
                    try:
                        a, b = self.locate_edit(text, edit, item)
                    except Conflict as error:
                        raise Conflict(f'当前正文失配：审核项 {id_}，文件 {rel}；{error}') from error
                    label = option.get(id_) if isinstance(option, dict) else option
                    if id_ in accept:
                        if self.sidecar:
                            from review_excerpts import resolve
                            row = self.block_row(text, rel, edit['block_id'])
                            try:
                                resolve(text[row['start']:row['end']], self.read, self.locate_excerpt_block)
                            except (ValueError, OSError) as error:
                                raise Conflict('正文摘录无法读取；未接收：' + str(error)) from error
                        if item.get('options') and label is None:
                            raise Conflict('Choose an explicit option A/B/C before accepting')
                        if label is not None:
                            item['after'] = self.option_effect(edit, item, edit['versions'][-1], label)
                            edit['accepted_option'] = label
                            proof = edit.get('option_migration', {}).get(edit['versions'][-1], {}).get(label)
                            if proof:
                                if self.migration_entries is None:
                                    raise Conflict('接收旧注释候选需要当前论文资料；未接收。')
                                entries = [entry for entry in self.migration_entries if entry.get('source') == proof['rule_source']]
                                plans = [part['text'] for part in proof['fragments'] if part['kind'] == 'plan']
                                origin_version = proof.get('origin_version', edit['versions'][-1])
                                expected_scope = f"仅本论文审核批次 {self.state['session']} 的 {id_} 版本 {origin_version} 方案 {label}；作者未接收此方案前仅作候选意图，不是当前规则。"
                                if (len(entries) != 1 or len(plans) != 1 or entries[0].get('text') != plans[0] or
                                    entries[0].get('evidence') != 'source' or entries[0].get('kind') != 'other' or entries[0].get('scope') != expected_scope):
                                    raise Conflict('候选的论文资料已变化或缺失；未接收。')
                                if proof['question'] is not None:
                                    if proof['question'] not in edit.get('questions', []) or proof['dependencies'] != edit.get('deps', []):
                                        raise Conflict('候选的问题或依赖已变化；未接收。')
                                    self.question_links([proof['question']])
                                from paper_background import candidate_entry_digest
                                edit['_migration_rule_approval'] = {'source':proof['rule_source'], 'session':self.state['session'],
                                    'id':id_, 'version':edit['versions'][-1], 'origin_version':origin_version, 'option':label,
                                    'entry_digest':candidate_entry_digest(entries[0])}
                    replacement = item['after'] if id_ in accept else item['before']
                    if id_ in accept and self.sidecar and edit.get('deferred', False):
                        ending = source_endings[rel]
                        if ending:
                            replacement = with_line_ending(replacement, ending)
                            if replacement != item['after']:
                                edit['accepted_fact'] = {'version': edit['versions'][-1], 'option': label, 'after': replacement}
                    if id_ in accept and ('% TS-BLOCK-' in replacement or '% TS-BLOCK-' in text[a:b]):
                        raise Conflict('候选包含固定审核块标记；未接收。')
                    self.protect_excerpt_slots(rel, text, a, b, replacement)
                    if edit.get('deferred', False) or id_ in reject:
                        operations.setdefault(rel, []).append((a, b, replacement, id_))
                    spans[id_] = (a, b)
                edit['status'] = 'accepted' if id_ in accept else 'rejected'
                if not preserve_feedback:
                    discard_completed_feedback(edit)
                decisions[id_] = edit
            except Conflict as error:
                conflicts.append({'id': id_, 'error': str(error)})
        for rel, ops in operations.items():
            for i, (a, b, _, id_) in enumerate(ops):
                for x, y, _, other in ops[i+1:]:
                    if max(a, x) < min(b, y) or a == b and x < a < y or x == y and a < x < b:
                        conflicts.append({'id': id_, 'other': other, 'error': 'Overlapping selected edits'})
        if conflicts:
            raise BatchConflict(conflicts)
        # Locate remaining items before applying any edits, then transform exact
        # offsets through the verified patch. Same-point insertions follow request order.
        remaining = {}
        for id_, edit in self.state['edits'].items():
            rel = edit['file']
            if id_ in decisions or edit['status'] not in PENDING and edit['status'] != 'accepted' or rel not in operations or not (edit.get('versions') or edit.get('accepted_fact')):
                continue
            try:
                remaining[id_] = self.locate_edit(sources[rel], edit)
            except Conflict:
                pass
        for rel, ops in operations.items():
            text = sources[rel]
            # Reverse the complete stable order, including ties, so the first
            # explicitly listed insertion remains first in the resulting source.
            for a, b, replacement, _ in reversed(sorted(ops, key=lambda op: (op[0], op[1]))):
                text = text[:a] + replacement + text[b:]
            updated[rel] = text
            if self.sidecar:
                self.map_blocks(rel, sources[rel], text, ops)
            shift = 0
            for a, b, replacement, id_ in sorted(ops, key=lambda op: (op[0], op[1])):
                if id_ in accept:
                    context = self.anchor_context(decisions[id_], self.payload(decisions[id_]))
                    self.bind(decisions[id_], text, a + shift, a + shift + len(replacement),
                              max(120, len(context['left'])), max(120, len(context['right'])))
                shift += len(replacement) - (b-a)
        for id_ in accept:
            edit, item = decisions[id_], self.payload(decisions[id_])
            block = self.state.get('blocks', {}).get(edit.get('block_id'))
            if block and block.get('mode') == 'draft':
                block.pop('mode')
                origin = item.get('draft_origin')
                if origin:
                    label = edit.get('accepted_option') or 'A'
                    block['draft_origin'] = {k:v for k,v in origin.items() if k != 'options'}
                    if not origin.get('revised'):
                        block['draft_origin']['selection'] = origin['options'][label]
            elif block and 'draft_origin' in block:
                block['draft_origin']['revised'] = True
            rel = edit['file']
            if self.storage == 'files' and rel not in inline_files:
                accepted[rel] = updated.get(rel, sources[rel])
            else:
                base = accepted.get(rel, self.contents(self.state['accepted'], rel))
                try:
                    x, y = self.projection_span(base, item)
                except Conflict as error:
                    raise Conflict(f'已接收投影失配：审核项 {id_}，文件 {rel}；{error}') from error
                accepted[rel] = base[:x] + item['after'] + base[y:]
        for id_, (a, b) in remaining.items():
            edit = self.state['edits'][id_]
            ops = operations[edit['file']]
            replacements = [other for x,y,_,other in ops if other in accept and x <= a and b <= y and x < y
                            and any(q in decisions[other].get('questions', []) for q in edit.get('questions', []))]
            if edit['status'] == 'accepted' and replacements:
                edit['superseded_by'] = replacements[-1]
                continue
            if any(max(a, x) < min(b, y) or a == b and x < a < y or x == y and a < x < b for x, y, _, _ in ops):
                edit['anchor'] = {'version': edit['versions'][-1] if edit['versions'] else edit['accepted_fact']['version'], 'conflict': 'Source changed across this pending location; relocate explicitly'}
                continue
            start_shift = sum(len(value)-(y-x) for x,y,value,_ in ops if y <= a)
            end_shift = sum(len(value)-(y-x) for x,y,value,_ in ops if y <= b and (x < b or a == b))
            old = self.anchor_context(edit, self.payload(edit))
            self.bind(edit, updated[edit['file']], a+start_shift, b+end_shift,
                      max(120,len(old.get('left',''))), max(120,len(old.get('right',''))))
        if accept and self.storage == 'files' and saved_backup:
            # Preserve any complete legacy request, without adding later saved-file decisions.
            self.state['auto_backup_projection_frozen'] = True
        elif accept and self.storage == 'files' and not self.state.get('auto_backup_projection_frozen'):
            projection = self.state.get('auto_backup_projection', self.state['accepted'])
            self.state.setdefault('auto_backup_base', projection)
            projected, projection_ops = {}, {}
            try:
                if self.state.get('auto_backup_projection_error'):
                    raise Conflict(self.state['auto_backup_projection_error'])
                for id_ in accept:
                    edit, item = decisions[id_], self.payload(decisions[id_])
                    rel = edit['file']
                    base = self.contents(projection, rel)
                    # Fixed-block records must never be projected by finding matching
                    # prose in another block of an older snapshot.
                    a, b = self.locate_edit(base, self.state['edits'][id_], item)
                    projection_ops.setdefault(rel, []).append((a, b, item['after']))
                for rel, ops in projection_ops.items():
                    base = self.contents(projection, rel)
                    for a, b, value in reversed(sorted(ops, key=lambda op: (op[0], op[1]))):
                        base = base[:a] + value + base[b:]
                    projected[rel] = base
                all_files = {p: (projected[p] if p in projected else self.contents(projection, p)).encode('utf-8')
                             for p in self.state['rounds'][-1]['files']}
                self.state['auto_backup_projection'] = self.snapshot(all_files, 'automatic accepted projection')
                self.state['auto_backup_requested'] = self.state['auto_backup_projection']
                self.state.setdefault('auto_backup_items', {}).update({i: decisions[i]['versions'][-1] for i in accept})
                self.state.pop('auto_backup_projection_error', None)
            except Conflict as error:
                self.state['auto_backup_projection_error'] = str(error)
        if accepted:
            files = {p: (accepted[p] if p in accepted else self.contents(self.state['accepted'], p)).encode('utf-8')
                     for p in self.state['rounds'][-1]['files']}
            self.state['accepted'] = self.snapshot(files, 'explicit author acceptance ' + ','.join(accept))
        self.state['edits'].update(decisions)
        recent = self.state.get('recent_decisions', [])
        self.state['recent_decisions'] = ([id_ for id_ in recent if id_ not in decisions] + ids)[-20:]
        for edit in decisions.values():
            approval = edit.pop('_migration_rule_approval', None)
            if approval:
                self.state.setdefault('approved_migration_rules', {})[approval['source']] = approval
        if reject:
            self.stale(set(reject))
        return updated, {'accepted': accept, 'rejected': reject,
                         'accepted_source': self.state['accepted'] if accept else None}

    def evidence_status(self, entries):
        if not entries:
            return []
        from reference_context import evidence_range, evidence_source
        result = []
        for entry in entries:
            try:
                path, raw, text = evidence_source(self.repo, entry['file'])
                valid = (digest(raw) == entry['source_revision'] and evidence_range(text, entry['start'], entry['end'])
                         and text[entry['start']:entry['end']] == entry['quote'] and path.read_bytes() == raw)
            except (Conflict, OSError, UnicodeError):
                valid = False
            result.append({**entry, 'location_checked':valid})
        return result

    def verify_evidence_sources(self):
        if not self.evidence_original:
            return
        from reference_context import evidence_source
        for file, expected in self.evidence_original.items():
            _, raw, _ = evidence_source(self.repo, file)
            if raw != expected:
                raise Conflict('Evidence source changed during saving; reread it before retrying')

    def inspect(self, id_, version=None, source=False, reuse_diff=False):
        self.assert_ready()
        edit = self.state["edits"][id_]
        if not edit['versions'] and edit.get('checkpoint'):
            return {'id': id_, 'edit': copy.deepcopy(edit), 'sha256': digest(self.raw),
                    'archived': True, 'checkpoint': edit['checkpoint'],
                    'message': '已完结候选已精简；此处仅保留依赖身份，成功成果请查看 Git 提交。'}
        version = version or edit["versions"][-1]
        if version not in edit["versions"]:
            raise Conflict("Version does not belong to the selected review item")
        result = {"id": id_, "edit": copy.deepcopy(edit), "version": version, "sha256": digest(self.raw),
                  "original": self.contents(version, "original.tex"), "candidate": self.contents(version, "candidate.tex")}
        if edit.get('kind') == 'response':
            readiness = self.response_readiness(edit.get('questions', []), edit.get('deps', []), edit.get('response_basis'))
            if edit.get('freshness') == 'needs-recheck':
                readiness['reason'] = '关联正文或依赖已变化，请核对回复'
            result['response_readiness'] = readiness
        shown = json.loads(self.contents(version, 'span.json'))
        started = time.perf_counter()
        options = shown.get('options', [{'label': 'A', 'after': result['candidate'], 'reason': '已有单方案；可由 AI 重新生成三方案'}])
        result['explicit_options'] = 'options' in shown
        projected = [self.option_view(edit, shown, version, o) for o in options]
        result['options'] = [dict(o) if reuse_diff else {**o, 'changes': word_changes(result['original'], o['after'])} for o in projected]
        result['fewer_options_reason'] = shown.get('fewer_options_reason', '')
        result['intent'] = shown.get('intent')
        result['fulfillment'] = shown.get('fulfillment', [])
        # Only an unchanged complete source establishes that an old selection
        # still denotes the same range. Repeated quotes alone are not evidence.
        associations = []
        for note in feedback_notes(edit):
            if not note.get('id') or note.get('display_context') or note.get('source_stale') or note.get('side') not in ('original', 'candidate'):
                continue
            old_version = note.get('version')
            if old_version not in edit['versions']:
                continue
            if note['side'] == 'original':
                old_text = self.contents(old_version, 'original.tex')
                current_text = result['original']
            else:
                old_span = json.loads(self.contents(old_version, 'span.json'))
                old_options = old_span.get('options', [{'label': 'A', 'after': self.contents(old_version, 'candidate.tex')}])
                old_text = next((o['after'] for o in old_options if o['label'] == note.get('option')), None)
                current_text = next((o['after'] for o in result['options'] if o['label'] == note.get('option')), None)
            a, b = note.get('start'), note.get('end')
            if (old_text is not None and old_text == current_text and type(a) is int and type(b) is int
                    and 0 <= a <= b <= len(old_text) and old_text[a:b] == note.get('quote')):
                associations.append({'id': note['id'], 'version': old_version})
        result['feedback_associations'] = associations
        result['fact_evidence'] = self.evidence_status(shown.get('fact_evidence', []))
        if reuse_diff:
            result['diff_reused'] = True
        else:
            for option in result['options']:
                option['scope'] = change_scope(result['original'], option['after'], option['changes'])
                from review_facts import changes as fact_changes
                option['fact_changes'] = fact_changes(result['original'], option['after'], shown.get('protected_terms', []))
        self.timings['diff_scope_s'] += time.perf_counter() - started
        if edit.get('accepted_option'):
            result['candidate'] = self.option_effect(edit, shown, version, edit['accepted_option'])
        elif result['options']:
            result['candidate'] = result['options'][0]['after']
        obj = self.payload(edit)
        if edit['status'] == 'accepted' and edit['versions'] and version == edit['versions'][-1]:
            result['candidate'] = obj['after']
        if self.sidecar:
            text = self.read(edit['file'])
            try:
                block_id = edit.get('block_id')
                if not block_id:
                    raise Conflict('审核项没有已登记的固定块；请明确修复，不会猜测位置。')
                row = self.block_row(text, edit['file'], block_id)
                result['block'] = {**row, 'text': text[row['start']:row['end']], 'source_revision': self.source_digest(text)}
            except Conflict as error:
                result['block_conflict'] = str(error)
        try:
            self.locate_edit(self.read(edit["file"]), edit, obj)
            result["source_match"] = True
        except Conflict as exc:
            result.update({"source_match": False, "conflict": str(exc)})
        if self.sidecar and result.get('block'):
            from review_excerpts import references, resolve
            result['excerpt_views'], result['excerpt_files'] = [], []
            try:
                block_text = result['block']['text']
                result['excerpt_files'] = list(dict.fromkeys(ref['file'] for ref in references(block_text)))
                sources = {}
                def excerpt_source(file):
                    if file not in sources:
                        sources[file] = self.read(file)
                    return sources[file]
                for ref in resolve(block_text, excerpt_source, self.locate_excerpt_block):
                    result['excerpt_views'].append({'file':ref['file'], 'block_id':ref['block_id'], 'text':ref['content'],
                                                    'source_revision':self.source_digest(sources[ref['file']])})
            except (ValueError, OSError) as error:
                result.update(source_match=False, conflict='正文摘录无法读取：' + str(error), excerpt_conflict=str(error))
        if source and result["source_match"]:
            raw = self._raw_sources[edit['file']]
            start, end = self.locate_edit(raw if self.sidecar else body(raw), edit, obj)
            if not self.sidecar and BEGIN in raw:
                prefix, block, _ = split_state(raw)
                if start >= len(prefix):
                    start, end = start + len(block), end + len(block)
            result["source"] = {"text": raw, "start": start, "end": end,
                                "side": "original" if edit.get("deferred", False) else "candidate"}
            if not reuse_diff:
                result["changes"] = word_changes(result["original"], result["candidate"])
        return result

    def feedback(self, spec):
        """An author's anchored annotation/request; no prose rewrite or AI invocation."""
        self.assert_ready()
        if 'expected_session' in spec and spec['expected_session'] != self.state['session']:
            raise Conflict('Review session changed; reopen the annotation')
        id_ = spec["id"]
        edit = self.state["edits"][id_]
        if edit["status"] not in PENDING:
            raise Conflict("Feedback requires an unresolved review item")
        if spec["version"] != edit["versions"][-1]:
            raise Conflict("Annotation targets an old candidate; reopen and select again")
        side = spec["side"]
        if side not in ("original", "candidate"):
            raise Conflict("Annotation side must be original or candidate")
        option = spec.get('option')
        payload = self.payload(edit)
        if side == 'candidate' and payload.get('options') and option is None:
            raise Conflict('Candidate annotations must name their exact option')
        raw_selected = self.option(payload, option)['after'] if side == 'candidate' and option else self.contents(spec["version"], side + ".tex")
        proof = edit.get('option_migration', {}).get(spec['version'], {}).get(option) if side == 'candidate' else None
        editing = bool(spec.get('request_id'))
        selected = self.option_effect(edit, payload, spec['version'], option) if proof and not editing else raw_selected
        start, end = spec["start"], spec["end"]
        if type(start) is not int or type(end) is not int or not 0 <= start <= end <= len(selected):
            raise Conflict("Invalid Unicode code-point selection offsets")
        segments = spec.get('segments') if editing else None
        if segments is not None:
            if not proof or not isinstance(segments, list) or not segments or any(
                    not isinstance(part, dict) or set(part) != {'start', 'end'} or
                    type(part['start']) is not int or type(part['end']) is not int or
                    not 0 <= part['start'] <= part['end'] <= len(raw_selected) for part in segments):
                raise Conflict('Invalid immutable selection segments')
            quoted = ''.join(raw_selected[part['start']:part['end']] for part in segments)
        else:
            quoted = selected[start:end]
        if quoted != spec["quote"]:
            raise Conflict("Selection does not match the immutable excerpt")
        context = spec.get('display_context')
        if context is not None:
            if not isinstance(context, dict) or context.get('kind') not in ('question', 'translation'):
                raise Conflict('Invalid annotation display context')
            source_side = context.get('source_side')
            if source_side == 'question':
                question = context.get('question')
                if question not in edit.get('questions', []):
                    raise Conflict('Annotation reviewer question is no longer linked')
                self.question_links([question])
                source = question['quote']
            elif source_side in ('original', 'candidate') and source_side == side:
                source = self.option_effect(edit, payload, spec['version'], option) if proof else selected
                if editing and proof and context.get('source') == raw_selected:
                    source = raw_selected
            else:
                raise Conflict('Invalid annotation source context')
            if context.get('source') != source:
                raise Conflict('Annotation context source changed')
            if 'review_question' in context:
                question = context['review_question']
                if context['kind'] != 'translation' or question not in edit.get('questions', []):
                    raise Conflict('Annotation reviewer question is no longer linked')
                self.question_links([question])
            if any(key in context for key in ('source_excerpt', 'source_start', 'source_end')):
                a, b = context.get('source_start'), context.get('source_end')
                if (context['kind'] != 'translation' or type(a) is not int or type(b) is not int or
                        not 0 <= a < b <= len(source) or context.get('source_excerpt') != source[a:b]):
                    raise Conflict('Translation excerpt does not match its source')
            display = context.get('text')
            a, b = context.get('start'), context.get('end')
            if not isinstance(display, str) or type(a) is not int or type(b) is not int or not 0 <= a < b <= len(display):
                raise Conflict('Invalid display selection offsets')
            if display[a:b] != context.get('quote'):
                raise Conflict('Display selection does not match its snapshot')
            if context['kind'] == 'question' and (source_side != 'question' or display != source):
                raise Conflict('Question annotation must select the exact reviewer excerpt')
            if context['kind'] == 'translation' and (not isinstance(context.get('provider'), str) or not context['provider'].strip()):
                raise Conflict('Translation annotation requires its provider')
        text = spec["text"]
        if not isinstance(text, str) or not text.strip():
            raise Conflict("A nonempty revision request is required")
        purpose = spec.get('purpose', 'revision')
        if purpose not in ('revision', 'skill', 'personal', 'paper_requirements', 'paper_background', 'discussion'):
            raise Conflict('Unknown feedback purpose')
        # Validate live source too: notes must not silently target a manually changed proposal.
        live = self.read(edit["file"])
        revision = spec.get('expected_source_revision')
        if revision is not None and self.source_digest(self._raw_sources[edit['file']]) != revision:
            raise Conflict('Annotation source changed after it was displayed; reopen and select again')
        self.locate_edit(live, edit, payload)
        if spec.get('request_id'):
            matches = [r for r in edit.get('requests', []) if r['id'] == spec['request_id']]
            if len(matches) != 1:
                raise Conflict('Feedback request no longer exists')
            request = matches[0]
            if request['status'] != 'open' or request['version'] != spec['version']:
                raise Conflict('Only open feedback on the current candidate can be edited')
            if request['text'] != spec.get('previous_text'):
                raise Conflict('Feedback changed concurrently; reread before editing')
            if 'previous_purpose' in spec and request.get('purpose', 'revision') != spec['previous_purpose']:
                raise Conflict('Feedback purpose changed concurrently; reread before editing')
            if any(request.get(key) != spec.get(key) for key in ('side', 'start', 'end', 'quote', 'option', 'display_context', 'segments')):
                raise Conflict('Editing feedback must preserve its exact selection')
            request['text'] = text.strip()
            if 'purpose' in spec:
                request['purpose'] = purpose
            return {}, {'id': id_, 'request': request, 'rewritten': False}
        if proof:
            from review_option_migration import CandidateMigrationError, selection_segments
            try:
                segments = selection_segments(raw_selected, {key:value for key,value in proof.items() if key not in ('rule_source', 'origin_version')}, start, end)
            except CandidateMigrationError as error:
                raise Conflict(str(error)) from error
            start, end = segments[0]['start'], segments[-1]['end']
        request = {"id": uuid.uuid4().hex[:12], "text": text.strip(), "status": "open", "side": side,
                   "version": spec["version"], "start": start, "end": end, "quote": spec["quote"], 'purpose': purpose}
        if segments is not None and len(segments) > 1:
            request['segments'] = segments
        if option:
            self.option(payload, option)
            request['option'] = option
        if context is not None:
            request['display_context'] = context
        edit.setdefault("requests", []).append(request)
        edit["status"] = "rework"
        return {}, {"id": id_, "request": request, "rewritten": False}

    def feedback_batch(self, spec):
        """Validate all selected generations and persist their independent notes together."""
        self.assert_ready()
        items = spec.get('items')
        if not isinstance(items, list) or not items or any(not isinstance(item, dict) or
                not all(isinstance(item.get(k), str) and item[k] for k in ('id', 'version')) for item in items):
            raise Conflict('Provide exact selected item identities and versions')
        if len({item['id'] for item in items}) != len(items):
            raise Conflict('A review item may occur only once')
        if not spec.get('session') or spec['session'] != self.state.get('session'):
            raise Conflict('Review batch changed; select again')
        text = spec.get('text')
        if not isinstance(text, str) or not text.strip():
            raise Conflict('A nonempty revision request is required')
        purpose = spec.get('purpose', 'revision')
        if purpose not in ('revision', 'skill', 'personal', 'paper_requirements', 'paper_background', 'discussion'):
            raise Conflict('Unknown feedback purpose')
        results = []
        for item in items:
            edit = self.state['edits'].get(item['id'])
            if not edit or not edit['versions'] or edit['versions'][-1] != item['version']:
                raise Conflict('Selected item is stale: ' + item['id'])
            payload = self.payload(edit)
            option = item.get('option')
            side = 'candidate' if option else 'original'
            anchor = self.option_effect(edit, payload, item['version'], option) if option else payload['before']
            _, result = self.feedback({'id': item['id'], 'version': item['version'], 'side': side,
                'option': option, 'start': 0, 'end': len(anchor), 'quote': anchor, 'text': text, 'purpose': purpose})
            results.append(result)
        return {}, {'items': results}

    def manage_feedback(self, spec):
        """Preflight exact selected feedback snapshots before changing any of them."""
        self.assert_ready()
        if not self.sidecar:
            raise Conflict('旧内嵌审核状态请先显式迁移；未更改批注。')
        if spec.get('session') != self.state.get('session'):
            raise Conflict('审核批次已变化，请重新选择批注。')
        action, items = spec.get('action'), spec.get('items')
        if action not in ('hold', 'release', 'delete') or not isinstance(items, list) or not items:
            raise Conflict('请选择批注及有效操作。')
        selected, seen = [], set()
        for item in items:
            if not isinstance(item, dict) or set(item) != {'id', 'version', 'file', 'note', 'source'} or item['source'] not in ('requests', 'previous_feedback') or not isinstance(item['note'], dict):
                raise Conflict('批注身份或快照无效。')
            edit = self.state['edits'].get(item['id'])
            if not edit or edit['file'] != item['file'] or (edit['versions'][-1] if edit['versions'] else None) != item['version']:
                raise Conflict('审核项已变化，请重新选择批注。')
            note = item['note']
            identity = (item['id'], note.get('id'), note.get('version'))
            if not all(isinstance(value, str) and value for value in identity) or identity in seen:
                raise Conflict('批注身份缺失或重复。')
            seen.add(identity)
            previous = (edit.get('previous_feedback') or {}).get('requests', [])
            collection = edit.get('requests', []) if item['source'] == 'requests' else previous
            matches = [value for value in collection if value.get('id') == note['id'] and value.get('version') == note['version']]
            if len(matches) != 1 or matches[0] != note:
                raise Conflict('批注已变化或不唯一，请重新选择。')
            other = previous if item['source'] == 'requests' else edit.get('requests', [])
            mirrors = [value for value in other if value.get('id') == note['id'] and value.get('version') == note['version']]
            if len(mirrors) > 1:
                raise Conflict('上一版批注身份不唯一，请先核对。')
            selected.append((edit, collection, matches[0], mirrors))
        for edit, collection, note, mirrors in selected:
            if action == 'delete' or action == 'release' and edit.get('status') in ('accepted', 'rejected'):
                collection.remove(note)
                for mirror in mirrors:
                    other = edit['previous_feedback']['requests'] if collection is edit.get('requests') else edit.get('requests', [])
                    other.remove(mirror)
            else:
                for value in [note, *mirrors]:
                    if action == 'hold':
                        value['held'] = True
                    else:
                        value.pop('held', None)
        return {}, {'count': len(selected), 'action': action}

    def embedded(self, content=None):
        a, block, b = split_state(self.text)
        lines = [l for l in block.splitlines() if not l.startswith(DATA) and "CODEX-REVIEW-NEXT " not in l]
        at = lines.index(END)
        mechanical = {k: v for k, v in self.state.items() if k != "next"}
        lines[at:at] = [f"% CODEX-REVIEW-NEXT manuscript={self.state['next'][0]} response={letters(self.state['next'][1])}",
                        DATA + json.dumps(mechanical, ensure_ascii=False, separators=(",", ":"))]
        block = self.eol.join(lines) + self.eol
        if content is None:
            return a + block + b
        # The state block's original insertion point is before the document body.
        if not content.startswith(a):
            raise Conflict("A source edit crosses the state header insertion point")
        return content[:len(a)] + block + content[len(a):]

    def persist(self, updated, expect):
        if expect != digest(self.raw):
            raise Conflict("Stale/missing --expect state-file SHA256")
        self.verify_evidence_sources()
        self.trim_history()
        if self.sidecar:
            return self.persist_sidecar(updated)
        targets = {}
        for rel, text in updated.items():
            if rel == self.state_rel:
                continue
            raw = self.original[rel]
            targets[rel] = (b"\xef\xbb\xbf" if raw.startswith(b"\xef\xbb\xbf") else b"") + text.encode("utf-8")
        if read_snapshot_bytes(self.state_path) != self.raw or any(self.path(p).read_bytes() != raw for p, raw in self.original.items()):
            raise Conflict("Concurrent source/state modification; no source writes")
        if any(self.question_source(p) != raw for p, raw in self.question_original.items()):
            raise Conflict('Concurrent reviewer-question source modification; no source writes')
        from review_host_client import HostError, HostSession
        try:
            with HostSession(self.repo) as host:
                intent_raw = None
                if updated:
                    intent_files = {}
                    for i, (rel, raw) in enumerate(targets.items()):
                        intent_files[f"{i}-old"] = self.original[rel]
                        intent_files[f"{i}-new"] = raw
                    if updated.get(self.state_rel) is not None:
                        intent_files["owner-old"] = body(self.text).encode("utf-8")
                        intent_files["owner-new"] = updated[self.state_rel].encode("utf-8")
                    intent = self.snapshot(intent_files or {"empty": b""}, "review transaction recovery")
                    self.state["transaction"] = {"commit": intent, "files": list(targets), "owner": self.state_rel in updated}
                    intent_raw = self.encode(self.embedded())
                    self.state.pop('transaction')
                final_raw = self.encode(self.embedded(updated.get(self.state_rel)))
                owner_and_targets = {os.path.normcase(str(self.state_path))} | {os.path.normcase(str(self.path(rel))) for rel in targets}
                checks = {}
                for rel, raw in list(self.original.items()) + list(self.question_original.items()):
                    identity = os.path.normcase(str(self.repo / rel))
                    if identity not in owner_and_targets:
                        if identity in checks and checks[identity][1] != raw:
                            raise Conflict('Concurrent reviewer-question source modification')
                        checks[identity] = (rel, raw)
                encode = lambda raw: base64.b64encode(raw).decode('ascii')
                plan = {'kind': 'legacy-review', 'owner': self.state_rel, 'owner_before': encode(self.raw),
                        'owner_intent': encode(intent_raw) if intent_raw is not None else None, 'owner_after': encode(final_raw),
                        'files': [{'file': rel, 'before': encode(self.original[rel]), 'after': encode(raw)} for rel, raw in targets.items()],
                        'checks': [{'file': rel, 'before': encode(raw)} for rel, raw in checks.values()]}
                plan_id = self.snapshot_files({'host-plan': json.dumps(plan, ensure_ascii=False, separators=(',', ':')).encode('utf-8')})
                if read_snapshot_bytes(self.state_path) != self.raw or any(self.path(p).read_bytes() != raw for p, raw in self.original.items()):
                    raise Conflict('Concurrent source/state modification; no source writes')
                if any(self.question_source(p) != raw for p, raw in self.question_original.items()):
                    raise Conflict('Concurrent reviewer-question source modification; no source writes')
                host.check()
                host.apply_legacy(plan_id)
        except (HostError, OSError) as error:
            raise Conflict(f'旧审核宿主事务失败；请核对是否存在待恢复意图：{error}') from error

    def state_bytes(self):
        return json.dumps(self.state, ensure_ascii=False, separators=(',', ':')).encode('utf-8')

    def persist_sidecar(self, updated):
        targets = {}
        for rel, text in updated.items():
            raw = self.original[rel]
            after_eol = source_line_ending(text, empty='')
            before_eol = source_line_ending(raw.decode('utf-8-sig'), empty='')
            if after_eol is None or before_eol and after_eol and before_eol != after_eol:
                raise TransactionLineEndingBeforeStart('事务结果换行与源文件不兼容；未开始事务，请先核对文件换行：' + rel)
            targets[rel] = (b'\xef\xbb\xbf' if raw.startswith(b'\xef\xbb\xbf') else b'') + text.encode('utf-8')
        if (self.state_path.exists() if self.new_sidecar else read_snapshot_bytes(self.state_path) != self.raw) or any(self.path(p).read_bytes() != raw for p, raw in self.original.items()):
            raise Conflict('Concurrent source/state modification; no source writes')
        if any(self.question_source(p) != raw for p, raw in self.question_original.items()):
            raise Conflict('Concurrent reviewer-question source modification; no source writes')
        if any((self.repo / p).read_bytes() != raw for p, raw in self.resource_original.items()) or any((self.repo / p).exists() or (self.repo / p).is_symlink() for p in self.new_resources):
            raise Conflict('摘录支持文件已变化；未写入正文。')
        self.verify_evidence_sources()
        if not targets:
            if self._feedback_commit:
                from review_host_client import HostError, HostSession
                checks = {}
                for rel, raw in list(self.original.items()) + list(self.question_original.items()):
                    identity = os.path.normcase(str(self.repo / rel))
                    if identity in checks and checks[identity][1] != raw:
                        raise Conflict('Concurrent reviewer-question source modification')
                    checks[identity] = (rel, raw)
                final = self.state_bytes()
                operation = {'action':'review', 'method':'commit_note', **self._feedback_commit,
                             'state':digest(self.raw), 'checks':[{'file':rel, 'sha256':digest(raw)} for rel,raw in checks.values()],
                             'final':base64.b64encode(final).decode('ascii')}
                try:
                    with HostSession(self.repo, reserve=False) as host:
                        receipt = host.plugin_operation(operation)
                    if receipt.get('sha256') != digest(final):
                        raise Conflict('批注提交回执不匹配；请核对实际状态，勿重复保存。')
                except (HostError, OSError) as error:
                    # The host may have renamed the state file before the connection was lost.
                    if final == self.raw or read_snapshot_bytes(self.state_path) != final:
                        raise Conflict(f'批注宿主提交未确认；请核对实际状态，勿重复保存：{error}') from error
            else:
                self.write(self.state_path, self.state_bytes())
            return
        from review_host_client import HostError, HostSession
        try:
            with HostSession(self.repo) as host:
                intent_files = {}
                for i, (rel, raw) in enumerate(targets.items()):
                    intent_files[f'{i}-old'] = self.original[rel]
                    intent_files[f'{i}-new'] = raw
                for i, (_, raw) in enumerate(self.new_resources.items()):
                    intent_files[f'resource-{i}-new'] = raw
                target_paths = {os.path.normcase(str(self.path(rel))) for rel in targets}
                checks = {}
                for rel, raw in list(self.original.items()) + list(self.question_original.items()):
                    identity = os.path.normcase(str(self.repo / rel))
                    if identity not in target_paths:
                        if identity in checks and checks[identity][1] != raw:
                            raise Conflict('Concurrent reviewer-question source modification')
                        checks[identity] = (rel, raw)
                for rel, raw in self.resource_original.items():
                    checks[os.path.normcase(str(self.repo / rel))] = (rel, raw)
                for i, (_, raw) in enumerate(checks.values()):
                    intent_files[f'check-{i}'] = raw
                intent = self.snapshot(intent_files, 'review transaction recovery')
                final_raw = self.state_bytes()
                self.state['transaction'] = {'commit': intent, 'files': list(targets),
                                             'checks': [rel for rel, _ in checks.values()], 'owner': False}
                if self.new_resources:
                    self.state['transaction']['created'] = list(self.new_resources)
                intent_raw = self.state_bytes()
                if (self.state_path.exists() if self.new_sidecar else read_snapshot_bytes(self.state_path) != self.raw) or any(self.path(p).read_bytes() != raw for p, raw in self.original.items()):
                    raise Conflict('Concurrent source/state modification; no source writes')
                if any(self.question_source(p) != raw for p, raw in self.question_original.items()):
                    raise Conflict('Concurrent reviewer-question source modification; no source writes')
                if any((self.repo / p).read_bytes() != raw for p, raw in self.resource_original.items()) or any((self.repo / p).exists() or (self.repo / p).is_symlink() for p in self.new_resources):
                    raise Conflict('摘录支持文件已变化；未写入正文。')
                host.check()
                self.write(self.state_path, intent_raw)
                host.apply(digest(intent_raw), intent, final_raw)
                self.state.pop('transaction')
        except (HostError, OSError) as error:
            raise Conflict(f'审核宿主事务失败；请核对是否存在待恢复意图：{error}') from error

    def recover(self, expect):
        if not self.interrupted or expect != digest(self.raw):
            raise Conflict("No transaction or stale state SHA256")
        tr = self.state["transaction"]
        if tr.get('kind') == 'migration':
            raise Conflict('请先预览迁移恢复，并通过 recover-migration 显式确认。')
        if self.sidecar:
            from review_host_client import HostError, HostSession
            final = dict(self.state)
            final.pop('transaction')
            final_raw = json.dumps(final, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
            try:
                with HostSession(self.repo) as host:
                    host.apply(digest(self.raw), tr['commit'], final_raw, recover=True)
            except (HostError, OSError) as error:
                raise Conflict(f'审核宿主恢复失败；事务保留待核对：{error}') from error
            self.state = final
            return {'recovered': True}
        planned = []
        for i, rel in enumerate(tr["files"]):
            old = self.object_bytes(tr['commit'], f"{i}-old")
            new = self.object_bytes(tr['commit'], f"{i}-new")
            actual = self.path(rel).read_bytes()
            if actual not in (old, new):
                raise Conflict("Recovery found author/concurrent edits; preserve all files and reconcile manually")
            planned.append((self.path(rel), actual, new))
        content = None
        if tr["owner"]:
            old = self.contents(tr["commit"], "owner-old")
            content = self.contents(tr["commit"], "owner-new")
            if body(self.text) not in (old, content):
                raise Conflict("State-owner source changed during transaction")
        from review_host_client import HostError, HostSession
        self.state.pop('transaction')
        final_raw = self.encode(self.embedded(content))
        encode = lambda raw: base64.b64encode(raw).decode('ascii')
        plan = {'kind': 'legacy-recovery', 'owner': self.state_rel, 'owner_before': encode(self.raw),
                'owner_intent': None, 'owner_after': encode(final_raw),
                'files': [{'file': rel, 'before': encode(actual), 'after': encode(new)}
                          for rel, (_, actual, new) in zip(tr['files'], planned)], 'checks': []}
        try:
            with HostSession(self.repo) as host:
                plan_id = self.snapshot_files({'host-plan': json.dumps(plan, ensure_ascii=False, separators=(',', ':')).encode('utf-8')})
                if read_snapshot_bytes(self.state_path) != self.raw or any(path.read_bytes() != actual for path, actual, _ in planned):
                    raise Conflict('Concurrent recovery edit; transaction retained')
                host.check()
                host.apply_legacy(plan_id)
        except (HostError, OSError) as error:
            raise Conflict(f'旧审核宿主恢复失败；事务保留待核对：{error}') from error
        return {"recovered": True}

    def encode(self, text):
        return (b"\xef\xbb\xbf" if self.bom else b"") + text.encode("utf-8")

    @staticmethod
    def write(path, raw):
        # Same-directory atomic replacement; retain any interrupted temporary artifact.
        temp = path.with_name(path.name + ".codex-write-" + uuid.uuid4().hex)
        with temp.open("xb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.replace(temp, path)
        except PermissionError as error:
            if os.name != 'nt' or error.winerror not in (5, 32) or not path.is_file():
                raise
            replace_open_file(temp, path)

    def status(self):
        if not self.state:
            return {"initialized": False, "sha256": digest(self.raw), **self.backup_packet()}
        result = copy.deepcopy(self.state)
        result["sha256"] = digest(self.raw)
        if self.interrupted:
            result['interrupted'] = True
            result['transaction_state'] = 'incomplete; decisions are provisional until explicit recovery'
            return result
        result.update(self.backup_packet())
        for id_, edit in result["edits"].items():
            if edit["status"] in PENDING:
                try:
                    obj = self.payload(edit)
                    self.locate_edit(self.read(edit["file"]), edit, obj)
                    edit["source_match"] = True
                except Conflict as exc:
                    edit["source_match"] = False
                    edit["conflict"] = str(exc)
        return result

    def cards(self, reuse=None):
        """One read-only UI packet; shared source text occurs once per file."""
        self.assert_ready()
        self._read_cache = {}
        result = copy.deepcopy(self.state)
        result.update(sha256=digest(self.raw), cards={}, sources={}, excerpt_sources={}, acceptance_sources={}, acceptance_dependencies={}, **self.backup_packet())
        if self.sidecar:
            result['sources'] = {file:self.read(file) for file in self.state['rounds'][-1]['files']}
        result['question_stages'] = []
        questions = []
        for edit in self.state['edits'].values():
            for question in edit.get('questions', []):
                if question not in questions:
                    questions.append(question)
        for block in self.state.get('blocks', {}).values():
            for question in block.get('questions', []):
                if question not in questions:
                    questions.append(question)
        stage_files = {q['file'] for q in questions}
        for question in questions:
            declared = set()
            for block in self.state.get('blocks', {}).values():
                values = block.get('response_dependencies', [])
                if question in block.get('questions', []) and isinstance(values, list) and all(isinstance(value, str) for value in values):
                    declared.update(values)
            entries = [(id_, edit) for id_, edit in self.state['edits'].items() if question in edit.get('questions', []) or id_ in declared]
            stage_files.update(edit['file'] for _, edit in entries)
            manuscript = [(id_, edit) for id_, edit in entries if edit['kind'] == 'manuscript']
            responses = [(id_, edit) for id_, edit in entries if edit['kind'] == 'response']
            responses = [(id_, edit) for id_, edit in responses if not (
                edit.get('superseded_by') in self.state['edits'] and
                self.state['edits'][edit['superseded_by']]['status'] == 'accepted' and
                question in self.state['edits'][edit['superseded_by']].get('questions', []))]
            active_responses = [(id_, edit) for id_, edit in responses if edit['status'] != 'rejected']
            unresolved = any(edit['status'] in PENDING for _, edit in entries)
            completed = not unresolved and bool(active_responses)
            readiness = {'ready': True, 'reason': '', 'blockers': [], 'basis': {}} if completed else self.response_readiness([question])
            needs_review = not completed and any(edit.get('freshness') == 'needs-recheck' or
                               'response_basis' not in edit or
                               bool(self.response_readiness(edit.get('questions', []), edit.get('deps', []), edit.get('response_basis'))['reason'])
                               for _, edit in active_responses if edit['status'] in PENDING)
            if any(edit['status'] in PENDING for _, edit in manuscript):
                phase = '正文审核中'
            elif any(edit['status'] in PENDING for _, edit in responses):
                phase = '回复审核中'
            elif active_responses and needs_review:
                phase = '回复待更新'
            elif completed:
                phase = '本轮审核结束'
            else:
                phase = '可撰写回复'
            result['question_stages'].append({'question': question, 'phase': phase, 'readiness': readiness,
                                              'needs_review': needs_review})
        stage_sources = {**self.original, **self.question_original}
        result['stage_sources'] = {rel: raw.decode('utf-8-sig') for rel, raw in stage_sources.items() if rel in stage_files}
        for id_, edit in result['edits'].items():
            if edit['status'] not in PENDING:
                continue
            reuse_diff = bool(reuse and reuse.get(id_) == edit['versions'][-1])
            data = self.inspect(id_, source=True, reuse_diff=True) if reuse_diff else self.inspect(id_, source=True)
            edit['source_match'] = data['source_match']
            if 'response_readiness' in data:
                edit['response_readiness'] = data['response_readiness']
            if not data['source_match']:
                edit['conflict'] = data['conflict']
                data['source'] = {'start': 0, 'end': 0, 'side': 'original', 'text': self.original[edit['file']].decode('utf-8-sig')}
                if not data.get('diff_reused'):
                    data['changes'] = word_changes(data['original'], data['candidate'])
            text = data['source'].pop('text')
            file = edit['file']
            if file in result['sources'] and result['sources'][file] != text:
                raise Conflict('审核卡片读取期间原文发生变化，请重新打开；未修改正文或决定。')
            result['sources'][file] = text
            for view in data.get('excerpt_views', []):
                result['excerpt_sources'][view['file']] = self.read(view['file'])
            result['cards'][id_] = data
        # Accepted dependencies retain their decision identity. Actual excerpts
        # still guard current source bytes, without re-locating old accepted prose.
        related, pending = set(), [id_ for id_, edit in self.state['edits'].items() if edit['status'] in PENDING]
        while pending:
            id_ = pending.pop()
            if id_ in related or id_ not in self.state['edits']:
                continue
            related.add(id_)
            edit = self.state['edits'][id_]
            pending.extend(dep if isinstance(dep, str) else dep['id'] for dep in edit.get('deps', []))
            try:
                self.read(edit['file'])
            except FileNotFoundError:
                if edit['status'] == 'accepted':
                    result['acceptance_dependencies'][id_] = False
                continue
            result['acceptance_sources'][edit['file']] = self._raw_sources[edit['file']]
            if edit['status'] == 'accepted':
                result['acceptance_dependencies'][id_] = True
        for file in result['excerpt_sources']:
            result['acceptance_sources'][file] = self._raw_sources[file]
        if any(self.path(rel).read_bytes() != raw for rel, raw in self.original.items()):
            raise Conflict('审核卡片读取期间原文发生变化，请重新打开；未修改正文或决定。')
        if any(self.question_source(rel) != raw for rel, raw in self.question_original.items()):
            raise Conflict('审核卡片读取期间审稿问题发生变化，请重新打开；未修改正文或决定。')
        self._read_cache = None
        return result

    def chapter_packet(self, state_revision):
        """Prepare current chapter metadata outside the review writer."""
        self.assert_ready()
        if state_revision != digest(self.raw):
            raise Conflict('审核状态已变化；章节索引未发布。')
        from document_roles import EXCLUDE
        names = []
        for directory, folders, files in os.walk(self.repo, followlinks=False):
            folders[:] = sorted(name for name in folders if name not in EXCLUDE and
                                not Path(directory, name).is_symlink() and not Path(directory, name).is_junction())
            names.extend(Path(directory, name).relative_to(self.repo).as_posix() for name in sorted(files)
                         if Path(name).suffix.lower() == '.tex' and not Path(directory, name).is_symlink() and
                         not Path(directory, name).is_junction())
        for file in names:
            text = self.read(file)
            self.load_chapter_index(file, text, structural=True)
            self.chapter_index.update(file, text)
            for block_id, block in self.state.get('blocks', {}).items():
                if block.get('external') and block.get('file') == file:
                    try:
                        self.block_row(text, file, block_id)
                    except (Conflict, ValueError):
                        # The existing resolver reports this item as a conflict;
                        # a chapter index must never manufacture its location.
                        continue
        if read_snapshot_bytes(self.state_path) != self.raw or any(self.path(file).read_bytes() != raw for file, raw in self.original.items()):
            raise Conflict('读取期间文件或审核状态变化；章节索引未发布。')
        return {'session':self.state.get('session'), 'state_revision':state_revision,
                'roots':{root:self.chapter_index.occurrences(root) for root in names
                         if self.chapter_index.files[root]['documentclass']},
                'files':self.chapter_index.files}

    def trim_history(self):
        """Keep twenty finished decisions plus state still needed by active work."""
        if not self.state or self.interrupted:
            return {}, {'changed': False, 'removed_ids': [], 'unlinked_questions': []}
        edits = self.state['edits']
        questions = []
        for row in [*edits.values(), *self.state.get('blocks', {}).values()]:
            for question in row.get('questions', []):
                if question not in questions:
                    questions.append(question)
        completed = []
        for question in questions:
            blocks = {id_:block for id_, block in self.state.get('blocks', {}).items() if question in block.get('questions', [])}
            declared = {id_ for block in blocks.values() for id_ in block.get('response_dependencies', [])}
            related = [edit for id_, edit in edits.items() if question in edit.get('questions', [])
                       or id_ in declared or edit.get('block_id') in blocks]
            if (not any(edit['status'] in PENDING for edit in related) and
                    any(edit['kind'] == 'response' and edit['status'] == 'accepted' for edit in related)):
                completed.append(question)
        for row in [*edits.values(), *self.state.get('blocks', {}).values()]:
            if 'questions' in row:
                row['questions'] = [q for q in row['questions'] if q not in completed]
                if not row['questions']:
                    row.pop('response_dependencies', None)
            basis = row.get('response_basis')
            if basis and any(q in completed for q in basis.get('questions', [])):
                basis['questions'] = [q for q in basis['questions'] if q not in completed]
                basis['exceptions'] = [q for q in basis.get('exceptions', []) if q not in completed]
                if not basis['questions']:
                    row.pop('response_basis')
        if 'response_exceptions' in self.state:
            self.state['response_exceptions'] = [q for q in self.state['response_exceptions'] if q not in completed]
        closed = [id_ for id_, edit in edits.items() if edit['status'] in ('accepted', 'rejected')]
        recent = [id_ for id_ in self.state.get('recent_decisions', []) if id_ in closed]
        recent = ([id_ for id_ in closed if id_ not in recent] + recent)[-20:]
        needed = {id_ for id_, edit in edits.items() if edit['status'] in PENDING or protected_feedback(edit)
                  or edit['status'] == 'accepted' and (edit.get('questions') or
                      edit['versions'] and edit.get('published_version') != edit['versions'][-1])}
        pending_backup = self.state.get('pending_backup') or {}
        needed.update(id_ for id_ in pending_backup.get('closed', {}) if id_ in edits)
        queue = list(needed)
        while queue:
            edit = edits[queue.pop()]
            dependencies = set(edit.get('deps', [])) | set((edit.get('response_basis') or {}).get('accepted', {}))
            successor = edit.get('superseded_by')
            if successor:
                dependencies.add(successor)
            if edit['status'] in PENDING and edit.get('kind') == 'response':
                questions = edit.get('questions', [])
                dependencies.update(id_ for id_, other in edits.items() if other.get('kind') == 'manuscript'
                                    and any(q in other.get('questions', []) for q in questions))
                for block in self.state.get('blocks', {}).values():
                    if any(q in block.get('questions', []) for q in questions):
                        dependencies.update(block.get('response_dependencies', []))
            for id_ in dependencies - needed:
                if id_ in edits:
                    needed.add(id_)
                    queue.append(id_)
        removed = [id_ for id_ in closed if id_ not in needed and id_ not in recent]
        for id_ in removed:
            edit = edits.pop(id_)
            self.state.get('option_migration_manifest', {}).pop(edit.get('migration_item_id', id_), None)
            if not self.state.get('auto_backup_projection_frozen'):
                self.state.get('auto_backup_items', {}).pop(id_, None)
        # Source files and immutable candidate objects are unchanged.
        for edit in edits.values():
            if 'deps' in edit:
                edit['deps'] = [id_ for id_ in edit['deps'] if id_ not in removed]
            if edit.get('superseded_by') in removed:
                edit.pop('superseded_by')
            if 'response_basis' in edit:
                accepted = edit['response_basis'].get('accepted', {})
                for id_ in removed:
                    accepted.pop(id_, None)
        for block in self.state.get('blocks', {}).values():
            if 'response_dependencies' in block:
                block['response_dependencies'] = [id_ for id_ in block['response_dependencies'] if id_ not in removed]
        for round_ in self.state['rounds']:
            round_['ids'] = [id_ for id_ in round_['ids'] if id_ in edits]
        if removed:
            self.state['recent_decisions'] = recent
        return {}, {'changed': bool(removed or completed), 'removed_ids': removed, 'unlinked_questions': completed}

    def feedback_context(self, ids=None):
        """Read exact immutable old/new text for each open note generation."""
        self.assert_ready()
        if ids is not None:
            if not ids or len(set(ids)) != len(ids):
                raise Conflict('Select distinct review items for feedback')
            for id_ in ids:
                if id_ not in self.state['edits']:
                    raise Conflict('Selected review item no longer exists')
                if not self.state['edits'][id_]['versions']:
                    raise Conflict('所选审核项没有可用版本，无法交接批注。')
        selected = set(ids) if ids is not None else None
        groups = {}
        for id_, edit in self.state['edits'].items():
            if selected is not None and id_ not in selected:
                continue
            notes = feedback_notes(edit)
            if any(not n.get('id') or not n.get('version') for n in notes):
                raise Conflict('旧批注身份不完整；请先核对，无法安全交接。')
            for note in notes:
                if not (note.get('held', False) or note['status'] in ('open', 'addressed-pending-review')):
                    continue
                version = note['version']
                if version not in edit['versions']:
                    raise Conflict('Feedback refers to a missing candidate generation; preserve it for reconciliation')
                option = note.get('option')
                key = (id_, version, option)
                if key not in groups:
                    saved = json.loads(self.contents(version, 'span.json'))
                    saved_options = saved.get('options', [{'label':'A', 'after':saved['after'], 'reason':'已有单方案'}])
                    groups[key] = {'id': id_, 'file': edit['file'], 'version': version,
                                   'current_version': edit['versions'][-1],
                                   'original': self.contents(version, 'original.tex'),
                                   'candidate': self.option_effect(edit, saved, version, option or 'A'),
                                   'option': option, 'requests': []}
                    groups[key]['options'] = [self.option_view(edit,saved,version,o) for o in saved_options]
                    if option and edit.get('option_migration', {}).get(version, {}).get(option):
                        groups[key]['immutable_candidate_for_note'] = {
                            'text':self.option(saved, option)['after'],
                            'scope':'仅用于核对批注原版选区；其中旧机器注释不是当前正文或已批准规则。'}
                groups[key]['requests'].append({**copy.deepcopy(note), 'purpose': note.get('purpose', 'revision')})
        if read_snapshot_bytes(self.state_path) != self.raw:
            raise Conflict('Concurrent review modification while reading feedback context')
        current_ids = {id_ for id_, edit in self.state['edits'].items() if (selected is None or id_ in selected) and edit['status'] in PENDING
                       and any(n['status'] == 'open' for n in edit.get('requests', []))
                        and all(n['version'] == edit['versions'][-1] for n in edit.get('requests', []) if n['status'] == 'open')
                        and not any((n.get('held', False) or n.get('status') == 'open') and (n['id'], n['version']) not in {(r['id'], r['version']) for r in edit.get('requests', [])}
                                    for n in (edit.get('previous_feedback') or {}).get('requests', []))}
        return {'items': list(groups.values()), 'sha256': digest(self.raw), 'session': self.state.get('session'),
                'current_versions': {id_: self.state['edits'][id_]['versions'][-1] for id_ in ids} if ids is not None else {},
                'known_feedback': [self.feedback_receipt(id_) for id_ in sorted(current_ids)]}

    def feedback_receipt(self, id_):
        """Reuse only the full prose/notes actually included in a current feedback attachment."""
        edit = self.state['edits'][id_]
        payload = self.payload(edit)
        options = payload.get('options')
        content = {'session': self.state.get('session'), 'id': id_, 'version': edit['versions'][-1],
                   'original': payload['before'], 'options': [self.option_view(edit,payload,edit['versions'][-1],o) for o in options] if options is not None else None,
                   'requests': [n for n in edit.get('requests', []) if n['status'] == 'open']}
        return {'id': id_, 'version': edit['versions'][-1],
                'fingerprint': digest(json.dumps(content, ensure_ascii=False, sort_keys=True).encode('utf-8'))}

    def view(self, id_, code=None):
        self.assert_ready()
        if code:
            raise Conflict('旧独立差异窗口已停用，请使用原文件中的审核卡片与逐项接收按钮。')
        edit = self.state["edits"][id_]
        if not edit['versions'] and edit.get('checkpoint'):
            return self.inspect(id_)
        obj = self.payload(edit)
        folder = self.repo / ".codex-review" / "views" / self.state["session"] / (id_ + "-" + uuid.uuid4().hex)
        folder.mkdir(parents=True, exist_ok=False)
        # Only the selected edit's excerpts; never a second full manuscript or state table.
        generation = edit.get('generation', len(edit['versions']))
        old, new = folder / (id_ + "-original.tex"), folder / (id_ + f"-candidate-v{generation}.tex")
        old.write_bytes(obj["before"].encode("utf-8"))
        new.write_bytes(obj["after"].encode("utf-8"))
        old.chmod(0o444)
        new.chmod(0o444)
        result = {"id": id_, "original": str(old), "candidate": str(new), "file": edit["file"],
                  "status": edit["status"], "generation": generation, "source_match": self.status()["edits"][id_].get("source_match")}
        # Retired old-window launch; retain commented until the next confirmed cleanup.
        # if code:
        #     subprocess.run([code, "--reuse-window", "--diff", str(old), str(new)], check=True)
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", "--repo", dest="repo", required=True)
    parser.add_argument("--state", required=True)
    parser.add_argument("--git", default="git")
    parser.add_argument('--profile-storage', help='Exact VS Code profile storage for migrated candidate rules')
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--expect")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("begin")
    p.add_argument("--round", required=True)
    p.add_argument("--files", nargs="+", required=True)
    p.add_argument("--submission")
    sub.add_parser('prepare-block', help='Preview or explicitly apply a fixed block around safe line boundaries; JSON on stdin')
    sub.add_parser('reassociate-block', help='Preview or explicitly repair/reassociate a fixed block; JSON on stdin')
    p = sub.add_parser('save-block-source', help='Explicit author save of current block text; JSON on stdin')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    p = sub.add_parser('sync-block', help='Preview or explicitly synchronize non-overlapping changes; JSON on stdin')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    sub.add_parser('sync-saved', help='Reconcile pending fixed-block items against saved files; JSON on stdin')
    p = sub.add_parser('manual-rebase', help='Explicitly bind existing options to the author-selected current block range')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    sub.add_parser('collaboration-contract', help='Read the current plugin-owned AI contract; no SKILL edits')
    sub.add_parser('propose-options', help='Ranked options A/B/C in one UTF-8 JSON spec')
    p = sub.add_parser('rework-options', help='Replace an unresolved group with ranked A/B/C options')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    p = sub.add_parser('edit-option', help='Save a manually edited option, preserving other alternatives')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    p.add_argument('--option', required=True, choices=list('ABC'))
    p = sub.add_parser('preview-color-marks', help='Preview merging safely recognized color marks')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    p.add_argument('--option', required=True, choices=list('ABC'))
    p = sub.add_parser('link-questions', help='Update only verified questions metadata; UTF-8 JSON {questions:[...]} on stdin')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    p.add_argument('--replace', action='store_true', help='Explicitly replace all existing associations; otherwise append/deduplicate')
    p = sub.add_parser("decide")
    p.add_argument("--accept", nargs="*", default=[])
    p.add_argument("--reject", nargs="*", default=[])
    p.add_argument("--version", help="Displayed immutable version, for a single-item GUI decision")
    p.add_argument('--option', choices=list('ABC'), help='Explicit candidate option to accept')
    p.add_argument('--return-cards', action='store_true', help='Return a fresh post-commit card packet; optional immutable versions in JSON stdin')
    p = sub.add_parser('decide-batch', help='UTF-8 JSON {items:[{id,version,option}]} in explicit insertion order')
    p.add_argument('--return-cards', action='store_true', help='Return a fresh post-commit card packet')
    p.add_argument('--saved-backup', action='store_true', help='The editor backs up saved files independently of the legacy accepted projection')
    p.add_argument('--durable-receipt', action='store_true', help='Emit the durable decision before preparing the requested card packet')
    p = sub.add_parser('review-batch', help='Reject or delete exact selected review items')
    p.add_argument('--return-cards', action='store_true')
    p = sub.add_parser('relocate', help='Repair only the exact location; preserve candidate versions and annotations')
    p.add_argument('--id', required=True)
    p.add_argument('--version', required=True)
    sub.add_parser("status")
    p = sub.add_parser("cards", help="Read pending UI cards with shared live-source text; no PDF or writes")
    p.add_argument('--reuse-diffs', action='store_true', help='Read immutable item versions from JSON stdin and omit their unchanged diffs')
    sub.add_parser('chapter-index', help='Read current versioned chapter and block metadata outside the review writer')
    sub.add_parser('trim-history', help='Keep twenty finished decisions and state needed by active work')
    p = sub.add_parser('feedback-context', help='Read open notes with their exact original/candidate generation; no writes')
    p.add_argument('--id', dest='ids', action='append')
    sub.add_parser("feedback", help="UTF-8 JSON anchored author annotation on stdin")
    sub.add_parser('feedback-batch', help='Atomically add independent whole-item or explicit-option notes')
    sub.add_parser('manage-feedback', help='Atomically hold, release or delete exact selected feedback snapshots')
    p = sub.add_parser("inspect")
    p.add_argument("--id", required=True)
    p.add_argument("--version")
    p.add_argument("--source", action="store_true", help="Include live-file offsets and word-level changes for inline cards")
    sub.add_parser("recover")
    sub.add_parser('migrate-state', help='Preview or explicitly apply external state migration; approved preview JSON on stdin')
    sub.add_parser('recover-migration', help='Preview or explicitly resume interrupted migration; approved preview JSON on stdin')
    p = sub.add_parser("migrate", help="Convert legacy Git review objects into independent local snapshots")
    p.add_argument("--defer-pending", action="store_true", help="Restore pending originals, retaining candidate versions and IDs")
    p = sub.add_parser("show")
    p.add_argument("--id", required=True)
    p.add_argument("--code", help="Retired window-launch option; use original-file review cards")
    args = parser.parse_args()
    if getattr(args, 'durable_receipt', False) and not (args.apply and args.return_cards):
        raise Conflict('Durable receipt requires an applied batch and a post-commit card packet')
    if args.command in ('migrate-state', 'recover-migration'):
        from review_migration import preview as migration_preview, apply as migration_apply, recovery_preview, recover as migration_recover
        root = Path(args.repo).resolve(strict=True)
        approved = json.load(sys.stdin) if args.apply else None
        with writer_lock_at(root / '.codex-review') if args.apply else nullcontext():
            if args.command == 'migrate-state':
                review = Review(root, args.state, args.git)
                result = migration_apply(review, approved) if args.apply else migration_preview(review)
            else:
                owner = None if args.state.replace('\\', '/') == '.codex-review/state.json' else args.state
                result = migration_recover(root, approved) if args.apply else recovery_preview(root, owner)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    initialize = args.command == 'begin' and args.state.replace('\\', '/') == '.codex-review/state.json'
    r = Review(args.repo, args.state, args.git, initialize=initialize)
    prepared_chapters = None
    if args.apply and args.command in ('feedback', 'feedback-batch') and r.sidecar:
        import io
        incoming = sys.stdin.read()
        spec = json.loads(incoming)
        sys.stdin = io.StringIO(incoming)
        items = spec.get('items') if isinstance(spec, dict) else None
        identities = ([spec.get('id')] if isinstance(spec, dict) and args.command == 'feedback' else
                      [item.get('id') for item in items if isinstance(item, dict)] if isinstance(items, list) else [])
        files = {r.state['edits'][id_]['file'] for id_ in identities if isinstance(id_, str) and id_ in r.state['edits']}
        for file in files:
            r.load_chapter_index(file, r.read(file))
        prepared_chapters = (r.raw, r.chapter_index, r._chapter_witnesses)
    # Prepare decisions and their new objects in memory. The writer protects
    # object publication against cleanup as well as the exact source transaction.
    decision = args.command in ('decide', 'decide-batch')
    optimistic = decision or args.command == 'sync-saved'
    lock = r.writer_lock() if args.apply and not optimistic else nullcontext()
    with lock:
        if args.apply and not optimistic:
            r = Review(args.repo, args.state, args.git, initialize=initialize)
            if prepared_chapters and prepared_chapters[0] == r.raw:
                r.chapter_index, r._chapter_witnesses = prepared_chapters[1:]
        if args.apply and optimistic and r.storage == 'files':
            r._prepared_snapshots = {}
        started = time.perf_counter()
        with migration_paper_lock(r, args):
            result = dispatch(r, args)
        if args.command != 'status':
            result['timings'] = {**r.timings, **result.get('timings', {}), 'operation_s': time.perf_counter() - started}
    if getattr(args, 'durable_receipt', False):
        items = []
        for id_ in result['accepted']:
            edit = r.state['edits'][id_]
            fact = {'version':edit['versions'][-1], 'option':edit['accepted_option']} if edit.get('versions') else edit['accepted_fact']
            items.append({'id':id_, 'version':fact['version'], 'option':fact['option']})
        print(json.dumps({'type':'durable', 'applied':result['applied'], 'session':r.state['session'],
                          'base_state':result['expected_sha256'], 'items':items,
                          'saved_sources':result.get('saved_sources', {})}, ensure_ascii=False), flush=True)
    # Rendering cards is read-only. Do not keep the source writer while preparing
    # the UI receipt; the next exact acceptance or PDF publication can proceed.
    reuse = result.pop('_return_cards', None)
    if reuse is not None:
        try:
            current = Review(r.repo, r.state_rel, r.git_exe)
            result['cards_packet'] = current.cards(reuse)
        except (Conflict, OSError, ValueError, KeyError) as error:
            result['cards_error'] = str(error)
    print(json.dumps(result, ensure_ascii=False, indent=2))


@contextmanager
def migration_paper_lock(review, args):
    """Keep paper entries stable while a migrated option is decided and written."""
    if args.command not in ('decide', 'decide-batch') or not args.profile_storage or not review.state.get('option_migration_manifest'):
        yield
        return
    import sqlite3
    from paper_background import identity
    storage = Path(args.profile_storage).resolve(strict=True)
    database = storage / 'paper-background.sqlite3'
    if database.is_symlink() or database.is_junction() or not database.is_file():
        raise Conflict('论文资料不可用；未接收旧注释候选。')
    project, owner = identity(review.repo, review.state_rel)
    db = sqlite3.connect(database)
    try:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT p.entries FROM papers p JOIN aliases a ON a.paper_id=p.id WHERE a.root=? AND a.owner=?', (project, owner)).fetchone()
        if row is None:
            raise Conflict('论文资料身份未关联；未接收旧注释候选。')
        review.migration_entries = json.loads(row[0])
        yield
    finally:
        db.rollback()
        db.close()


def dispatch(r, args):
    if args.command == 'collaboration-contract':
        result = {'protocol': 'ranked-options-v1', 'guide': str(Path(__file__).with_name('collaboration-guide.md')),
                  'rules': Path(__file__).with_name('collaboration-guide.md').read_text(encoding='utf-8')}
    elif args.command == "status":
        result = r.status()
    elif args.command == "cards":
        result = r.cards(json.loads(sys.stdin.read()) if args.reuse_diffs else None)
    elif args.command == 'chapter-index':
        result = r.chapter_packet(json.loads(sys.stdin.read())['state_revision'])
    elif args.command == 'feedback-context':
        result = r.feedback_context(args.ids)
    elif args.command == "inspect":
        result = r.inspect(args.id, args.version, args.source)
    elif args.command == "show":
        result = r.view(args.id, args.code)
    elif args.command == 'preview-color-marks':
        from document_roles import scan
        roles = scan(r.repo, args.profile_storage) if args.profile_storage else None
        result = r.preview_color_marks(args.id, args.version, args.option, roles)
    elif args.command == "recover":
        result = r.recover(args.expect) if args.apply else {"preview": r.state.get("transaction")}
    else:
        # Preview validates using the same object-building code, but writes no Git/source files.
        if args.apply and args.expect != digest(r.raw):
            raise Conflict("Stale/missing --expect state-file SHA256")
        if not args.apply:
            r.snapshot = lambda files, label: "0" * 40
        if args.command == "begin":
            updated, result = r.begin(args.round, args.files, args.submission)
        elif args.command == 'trim-history':
            updated, result = r.trim_history()
        elif args.command == 'prepare-block':
            spec = json.loads(sys.stdin.read())
            if args.apply and not spec.get('block_id'):
                raise Conflict('Apply requires the block ID from the preview')
            roles = None
            if args.profile_storage:
                from document_roles import scan
                roles = lambda: scan(r.repo, args.profile_storage)
            updated, result = r.prepare_block(spec, roles)
        elif args.command == 'reassociate-block':
            updated, result = r.reassociate_block(json.loads(sys.stdin.read()))
        elif args.command == 'save-block-source':
            updated, result = r.save_block_source(args.id, args.version, json.loads(sys.stdin.read()))
        elif args.command == 'sync-block':
            updated, result = r.sync_block(args.id, args.version, json.loads(sys.stdin.read())['source_revision'])
        elif args.command == 'sync-saved':
            saved = json.loads(sys.stdin.read())
            updated, result = r.sync_saved(saved['sources'], saved.get('positions'))
        elif args.command == 'manual-rebase':
            updated, result = r.manual_rebase(args.id, args.version, json.loads(sys.stdin.read()))
        elif args.command == "migrate":
            updated, result = r.migrate_storage(args.defer_pending)
        elif args.command in ('propose-options', 'rework-options', 'edit-option'):
            spec = json.loads(sys.stdin.read())
            if args.command in ('rework-options', 'edit-option'):
                edit = r.state['edits'].get(args.id)
                if not edit or edit['versions'][-1] != args.version:
                    raise Conflict('Displayed candidate is stale; reread before replacing options')
            if args.command == 'edit-option':
                old = r.payload(edit)
                if spec.get('color_source_revision') is not None:
                    from document_roles import scan
                    from review_color_marks import confirmed_source
                    roles = scan(r.repo, args.profile_storage) if args.profile_storage else None
                    text = r.read(edit['file'])
                    start, _ = r.locate_edit(text, edit, old)
                    graph = confirmed_source(roles, edit['file'], text, start, r.read)
                    if graph is None or digest(graph[0].encode('utf-8')) != spec['color_source_revision']:
                        raise Conflict('模板或输入文件在预览后变化；请重新预览，未保存候选。')
                options = copy.deepcopy(old.get('options', [{'label': 'A', 'after': old['after'], 'reason': '已有单方案'}]))
                selected = next((o for o in options if o['label'] == args.option), None)
                if selected is None or not isinstance(spec.get('after'), str):
                    raise Conflict('Manual edit needs an existing option and after text')
                proof = edit.get('option_migration', {}).get(args.version, {}).get(args.option)
                selected['after'] = (''.join(part['text'] for part in proof['fragments']) if proof else '') + spec['after']
                selected['manually_edited'] = True
                carried = r.carried_option_migration(edit, args.version, options)
                spec = {'options': options, 'fewer_options_reason': (old.get('fewer_options_reason') or '手动编辑已有候选，不自动生成备选') if len(options) < 3 else ''}
                if 'intent' in old:
                    spec['intent'] = old['intent']
            if args.command in ('propose-options', 'rework-options'):
                r.validate_options(spec, required=True)
            if args.command == 'propose-options':
                spec.setdefault("deferred", True)
                if spec['deferred'] is False:
                    raise Conflict("新候选必须 deferred=true；接收后才替换正文。旧记录仍可读取。")
            if args.command == 'edit-option':
                updated, result = r.propose(spec, args.id, migration_carry=carried)
            else:
                from document_roles import scan
                roles = scan(r.repo, args.profile_storage) if args.profile_storage else None
                updated, result = r.propose_options(spec, getattr(args, 'id', None), getattr(args, 'version', None), roles)
        elif args.command == "feedback":
            spec = json.loads(sys.stdin.read())
            updated, result = r.feedback(spec)
            if args.apply and r.sidecar and 'host_commit' in spec:
                ticket = spec['host_commit']
                if not isinstance(ticket, str) or not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', ticket):
                    raise Conflict('Invalid annotation host commit identity')
                if spec.get('expected_session') != r.state['session'] or not isinstance(spec.get('expected_source_revision'), str):
                    raise Conflict('Annotation host commit requires an exact session and source')
                r._feedback_commit = {'ticket':ticket, 'file':r.state['edits'][spec['id']]['file'],
                                      'source_revision':spec['expected_source_revision']}
        elif args.command == 'feedback-batch':
            updated, result = r.feedback_batch(json.loads(sys.stdin.read()))
        elif args.command == 'manage-feedback':
            updated, result = r.manage_feedback(json.loads(sys.stdin.read()))
        elif args.command == 'link-questions':
            spec = json.loads(sys.stdin.read())
            updated, result = r.update_questions(args.id, args.version, spec['questions'], replace=args.replace)
        elif args.command == 'relocate':
            updated, result = r.relocate(args.id, args.version, json.loads(sys.stdin.read()))
        elif args.command == 'review-batch':
            spec = json.loads(sys.stdin.read())
            items = spec.get('items')
            if (not isinstance(items, list) or not items or any(not isinstance(i, dict) or
                    not all(isinstance(i.get(k), str) and i[k] for k in ('id', 'version')) for i in items)):
                raise Conflict('Provide nonempty items with exact id/version')
            if not spec.get('session') or spec['session'] != r.state['session']:
                raise Conflict('审核批次已变化；未更改任何项。')
            if spec.get('action') == 'reject':
                updated, result = r.decide([], [i['id'] for i in items], {i['id']:i['version'] for i in items})
            elif spec.get('action') == 'delete':
                updated, result = r.delete_items(items, spec['session'])
            else:
                raise Conflict('Unknown review batch action')
        elif args.command == 'decide-batch':
            spec = json.loads(sys.stdin.read())
            items = spec['items']
            if not isinstance(items, list) or not items or any(not isinstance(i, dict) or
                    not all(isinstance(i.get(k), str) and i[k] for k in ('id', 'version', 'option')) for i in items):
                raise Conflict('Provide nonempty items with exact id/version/option')
            expected_sources = spec.get('expected_sources', {})
            if not isinstance(expected_sources, dict) or any(not isinstance(rel, str) or not isinstance(value, str) or
                    not re.fullmatch(r'[a-f0-9]{64}', value) for rel, value in expected_sources.items()):
                raise Conflict('Invalid expected source digests')
            for rel, expected in expected_sources.items():
                try:
                    raw = r.path(rel).read_bytes()
                except FileNotFoundError as error:
                    raise DecisionSourceChanged('无法核实相关文件：' + rel + '；未接收任何项。') from error
                if digest(raw) != expected:
                    raise DecisionSourceChanged('相关文件已变化：' + rel + '；未接收任何项。')
                r.original[rel] = raw
            expected_questions = spec.get('expected_question_sources', {})
            if not isinstance(expected_questions, dict) or any(not isinstance(rel, str) or not isinstance(value, str) or
                    not re.fullmatch(r'[a-f0-9]{64}', value) for rel, value in expected_questions.items()):
                raise Conflict('Invalid expected question source digests')
            for rel, expected in expected_questions.items():
                try:
                    raw = r.question_source(rel)
                except FileNotFoundError as error:
                    raise DecisionSourceChanged('无法核实关联问题文件：' + rel + '；未接收任何项。') from error
                if digest(raw) != expected or rel in r.original and r.original[rel] != raw:
                    raise DecisionSourceChanged('关联问题文件已变化：' + rel + '；未接收任何项。')
                r.question_original[rel] = raw
            updated, result = r.decide([i['id'] for i in items], [],
                                      {i['id']: i['version'] for i in items}, {i['id']: i['option'] for i in items}, args.saved_backup,
                                      preserve_feedback=spec.get('preserve_feedback') is True)
        else:
            ids = args.accept + args.reject
            if args.version and len(ids) != 1:
                raise Conflict("--version requires exactly one decision ID")
            if args.option and len(args.accept) != 1:
                raise Conflict('--option requires exactly one accepted ID')
            spec = json.loads(sys.stdin.read()) if args.return_cards else {}
            updated, result = r.decide(args.accept, args.reject, {ids[0]: args.version} if args.version else None, args.option)
        if args.apply and not (args.command in ('save-block-source', 'sync-block', 'sync-saved', 'reassociate-block') and not result['changed']):
            started = time.perf_counter()
            with decision_entry_lock(r) if args.command in ('decide', 'decide-batch') else r.writer_lock() if args.command == 'sync-saved' else nullcontext():
                if r._prepared_snapshots is not None:
                    if args.command == 'sync-saved' and read_snapshot_bytes(r.state_path) != r.raw:
                        raise Conflict('Concurrent source/state modification; no source writes')
                    for files in r._prepared_snapshots.values():
                        store_file_snapshot(r.object_root, files)
                    r._prepared_snapshots = None
                r.persist(updated, args.expect)
            result['timings'] = {'persistence_s': time.perf_counter() - started}
            if args.command in ('decide', 'decide-batch'):
                result['saved_sources'] = {rel: digest(text.encode('utf-8')) for rel, text in updated.items()}
            if args.command in ('feedback', 'rework-options', 'edit-option', 'manual-rebase'):
                # The workbench holds the exact candidate it used to authorize this note.
                # Recompute the anchor and note associations, reuse only its immutable text diff.
                if args.command == 'feedback' and 'host_commit' in spec and r.sidecar:
                    result['card'] = r.inspect(result['id'], source=True, reuse_diff=True)
                else:
                    result['card'] = r.inspect(result['id'], source=True)
                result['owner_text'] = (r.state_bytes() if r.sidecar else r.encode(r.embedded())).decode('utf-8-sig')
                if r.sidecar:
                    result['card']['sha256'] = digest(result['owner_text'].encode('utf-8'))
            if args.command in ('decide', 'decide-batch', 'review-batch') and args.return_cards:
                result['_return_cards'] = spec.get('reuse', {})
        result.update({"applied": args.apply, "expected_sha256": digest(r.raw)})
    return result


if __name__ == "__main__":
    try:
        main()
    except (Conflict, KeyError, OSError, json.JSONDecodeError) as exc:
        result = {"error": str(exc)}
        if isinstance(exc, DecisionEntryBusy):
            result['code'] = 'decision_writer_busy_before_start'
        if isinstance(exc, DecisionSourceChanged):
            result['code'] = 'decision_source_changed_before_start'
        if isinstance(exc, TransactionLineEndingBeforeStart):
            result['code'] = 'transaction_invalid_eol_before_start'
        if isinstance(exc, BatchConflict):
            result['conflicts'] = exc.conflicts
        print(json.dumps(result, ensure_ascii=False), file=sys.stderr)
        sys.exit(2)
