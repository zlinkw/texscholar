"""Stable Codex STDIO endpoint. Only a request worker imports the installed plugin."""
from pathlib import Path
import json
import os
import subprocess
import sys


class Connection:
    def __init__(self):
        self.file = Path(__file__).with_name('connection.json')
        self.protocol = None
        self.contract = None
        self.target = None
        self.catalog = None

    def message(self, request):
        if 'id' not in request:
            return None
        method = request['method']
        reply = {'jsonrpc': '2.0', 'id': request['id']}
        if method == 'ping':
            return {**reply, 'result': {}}
        if method not in ('initialize', 'tools/list', 'tools/call'):
            return {**reply, 'error': {'code': -32601, 'message': 'Method not found'}}

        # Take a single snapshot. An activation during a call affects only the next request.
        target = json.loads(self.file.read_text(encoding='utf-8'))
        if method == 'tools/list' and target == self.target:
            return {**reply, 'result': self.catalog}
        server = Path(target['server']).resolve(strict=True)
        protocol = request.get('params', {}).get('protocolVersion') if method == 'initialize' else self.protocol
        packet = {'request': request, 'protocol': protocol, 'contract': self.contract,
                  'version': target['version'], 'registrations': target['registrations'],
                  'pid': os.getpid(), 'parent_pid': os.getppid()}
        # Wait for exit before replying. A lost response can follow a committed write:
        # never retry the call, including against a previous installation.
        worker = subprocess.run([sys.executable, '-X', 'utf8', str(server), '--on-demand'],
                                input=json.dumps(packet, ensure_ascii=False).encode('utf-8'),
                                stdout=subprocess.PIPE,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        if worker.returncode:
            raise ValueError(f'MCP 请求进程退出码 {worker.returncode}')
        result = json.loads(worker.stdout)
        if 'catalog' in result:
            self.protocol = protocol
            self.contract = result['contract']
            self.catalog = result['catalog']
        if 'error' not in result['reply']:
            self.target = target
        return result['reply']

    def handle(self, line):
        request = {}
        try:
            request = json.loads(line)
            reply = self.message(request)
        except (OSError, ValueError, KeyError, TypeError) as error:
            reply = {'jsonrpc': '2.0', 'id': request.get('id') if isinstance(request, dict) else None,
                     'error': {'code': -32603, 'message': f'TeXScholar MCP 调用失败：{error}。请核对插件和实际保存状态，勿直接重放写入。'}}
        if reply is not None:
            print(json.dumps(reply, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    connection = Connection()
    for line in sys.stdin:
        connection.handle(line)
        del line
