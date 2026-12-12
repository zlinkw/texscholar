"""One STDIO process per Codex connection. Activation replaces connection.json atomically."""
from pathlib import Path
from threading import Lock, Thread
import importlib
import json
import os
import sys
from texscholar_mcp_io import open_snapshot


def directory_changes(folder):
    """Arm before the initial read, then sleep in the OS without a polling timer."""
    if sys.platform == 'win32':
        import ctypes
        from ctypes import wintypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        first = kernel.FindFirstChangeNotificationW
        first.argtypes = [wintypes.LPCWSTR, wintypes.BOOL, wintypes.DWORD]
        first.restype = wintypes.HANDLE
        kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        kernel.FindNextChangeNotification.argtypes = [wintypes.HANDLE]
        kernel.FindCloseChangeNotification.argtypes = [wintypes.HANDLE]
        handle = first(str(folder), False, 1)  # FILE_NOTIFY_CHANGE_FILE_NAME
        if handle == wintypes.HANDLE(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            while True:
                yield
                if kernel.WaitForSingleObject(handle, 0xffffffff) != 0 or not kernel.FindNextChangeNotification(handle):
                    raise ctypes.WinError(ctypes.get_last_error())
        finally:
            kernel.FindCloseChangeNotification(handle)
    else:  # macOS
        import select
        fd = os.open(folder, os.O_EVTONLY)
        try:
            with select.kqueue() as queue:
                queue.control([select.kevent(fd, filter=select.KQ_FILTER_VNODE,
                                            flags=select.KQ_EV_ADD | select.KQ_EV_CLEAR,
                                            fflags=select.KQ_NOTE_WRITE)], 0)
                while True:
                    yield
                    queue.control(None, 1)
        finally:
            os.close(fd)


class Session:
    def __init__(self, file):
        self.file = file
        self.lock = Lock()
        self.identity = self.directory = self.contract = self.protocol = None
        self.error = None

    def activate(self):
        # The runtime report and other files share this directory. Read the
        # launcher target only when VS Code has replaced the registration.
        # Windows can deliver the event while the rename handle is still open.
        # Read identity and data from one handle with FILE_SHARE_DELETE.
        with open_snapshot(self.file) as stream:
            info = os.fstat(stream.fileno())
            identity = (info.st_ino, info.st_mtime_ns)
            if identity == self.identity:
                return
            self.identity = identity
            raw = stream.read()
        with self.lock:
            self.server = None
            try:
                target = json.loads(raw)
                source = Path(target['server']).resolve(strict=True)
                if source.name != 'mcp_server.py' or Path(target['registrations']) != self.file.parent / 'mcp-workspaces':
                    raise ValueError('MCP 启动文件或工作区登记位置不符')
                # The installed modules use sibling imports, including lazy imports
                # inside tool calls. Switch the entire plugin directory between calls.
                if self.directory:
                    for name, module in tuple(sys.modules.items()):
                        filename = vars(module).get('__file__') if module is not None else None
                        if filename and Path(filename).parent == self.directory:
                            del sys.modules[name]
                    sys.path.remove(str(self.directory))
                    importlib.invalidate_caches()
                self.directory = source.parent
                sys.path.insert(0, str(self.directory))
                module = importlib.import_module('mcp_server')
                if Path(module.__file__).resolve() != source or module.VERSION != target['version']:
                    raise ValueError('MCP 实际版本或来源与启动登记不符')
                server = module.Server(target['registrations'])
                changed = self.contract is not None and self.contract != module.interface(server, self.protocol)
                from mcp_runtime import report
                report(server.registrations, module.VERSION, source, session=True, reconnect=changed)
                if changed:
                    raise ValueError('工具或初始化协议已变化，请重新连接 TeXScholar MCP')
                self.module, self.server, self.error = module, server, None
            except Exception as error:
                # Import or registration failures must not dispatch into a partially
                # switched module set. A later activation can repair the same pipe.
                self.error = f'TeXScholar MCP 更新失败：{error}。本次请求未执行。'
                print(self.error, file=sys.stderr, flush=True)

    def watch(self, events):
        try:
            for _ in events:
                self.activate()
        except OSError as error:
            with self.lock:
                self.error = f'MCP 无法监听插件启动，请重新连接：{error}'
                print(self.error, file=sys.stderr, flush=True)

    def message(self, request):
        if 'id' not in request:
            return None
        with self.lock:
            if self.error:
                return {'jsonrpc': '2.0', 'id': request['id'], 'error': {'code': -32000, 'message': self.error}}
            if request['method'] == 'initialize':
                self.protocol = request.get('params', {}).get('protocolVersion')
                self.contract = self.module.interface(self.server, self.protocol)
            return self.server.message(request)


def main():
    file = Path(__file__).with_name('connection.json')
    events = directory_changes(file.parent)
    next(events)
    session = Session(file)
    session.activate()
    Thread(target=session.watch, args=(events,), daemon=True).start()
    for line in sys.stdin:
        try:
            reply = session.message(json.loads(line))
        except (ValueError, KeyError, TypeError) as error:
            reply = {'jsonrpc': '2.0', 'id': None, 'error': {'code': -32600, 'message': str(error)}}
        if reply is not None:
            print(json.dumps(reply, ensure_ascii=False), flush=True)
        del line, reply


if __name__ == '__main__':
    main()
