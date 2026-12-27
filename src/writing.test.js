'use strict';
const testRoot = require('./test_root');
const test = require('node:test');
const assert = require('node:assert/strict');
const {activate} = require('./writing');
const {activate: aiSetup, buildPrompt} = require('./ai_setup');

test('actual MCP process reports its version; absent, outdated and exited reports are distinct', async () => {
    const fs = require('node:fs/promises'), path = require('node:path'), cp = require('node:child_process');
    const {once} = require('node:events'), {createInterface} = require('node:readline');
    const version = require('./mcp_version');
    const root = await fs.mkdtemp(path.join(testRoot, 'mcp-runtime-'));
    const registrations = path.join(root, 'registrations'); await fs.mkdir(registrations);
    const initial=await version.inspect(root,undefined,{available:true,clients:[{pid:process.pid,client:'vscode'}]});
    assert.equal(initial.state, 'unknown');assert.match(initial.reason,/首次请求核验/);assert.doesNotMatch(initial.reason,/重启/);
    const child = cp.spawn(process.env.LOCAL_LATEX_PYTHON, ['-X', 'utf8', path.join(__dirname, 'mcp_server.py'), '--registrations', registrations], {windowsHide: true});
    const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]();
    let stderr = ''; child.stderr.on('data', data => {stderr += data;});
    try {
        child.stdin.write(JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-03-26'}}) + '\n');
        const reply = JSON.parse((await lines.next()).value);
        assert.equal(reply.result.serverInfo.version, require('../package.json').version);
        assert.equal((await version.inspect(root)).state, 'matched');
        const peers = {available: true, clients: [{pid: child.pid, client: 'vscode'}, {pid: child.pid + 1, client: 'desktop'}]};
        const mixed = await version.inspect(root, undefined, peers);
        assert.equal(mixed.state, 'unknown', 'a current IDE process cannot certify an independent desktop connection');
        assert.match(mixed.reason, /不要求仅因连接数量重启/); assert.equal(mixed.desktop, true);
        assert.equal((await version.inspect(root, undefined, {available: true, clients: [peers.clients[0]]})).state, 'matched');
        assert.equal((await version.inspect(root, undefined, {available: false, reason: 'unavailable fixture'})).state, 'unknown');

        const old = {pid: child.pid, version: '0.0.1', server: path.join(__dirname, 'mcp_server.py')};
        await fs.writeFile(path.join(root, 'mcp-runtime.json'), JSON.stringify(old), 'utf8');
        assert.equal((await version.inspect(root)).state, 'mismatch');
        assert.equal((await version.inspect(root, () => false)).state, 'unknown');
        child.stdin.write(JSON.stringify({jsonrpc: '2.0', id: 2, method: 'tools/list'}) + '\n');
        await lines.next();
        assert.equal((await version.inspect(root)).state, 'matched');
    } finally {
        const closed = once(child, 'close'); child.stdin.end(); await closed;
    }
    assert.equal(stderr, '');
    assert.equal((await version.inspect(root)).state, 'unknown');
});

test('idle on-demand connections await the next call while incompatible or legacy connections still warn', async () => {
    const fs = require('node:fs/promises'), path = require('node:path');
    const version = require('./mcp_version');
    const root = await fs.mkdtemp(path.join(testRoot, 'demand-'));
    const expected = require('../package.json').version;
    const current = {pid: 1, version: expected, server: path.join(__dirname, 'mcp_server.py'), mode: 'on-demand'};
    const previous = {...current, pid: 2, version: '0.0.1', server: path.join(root, 'old', 'mcp_server.py')};
    const inspect = async (...instances) => {
        await fs.writeFile(path.join(root, 'mcp-runtime.json'), JSON.stringify({instances}), 'utf8');
        return version.inspect(root, () => true, {available:true, clients:instances.map(({pid}) => ({pid, client:'desktop'}))});
    };
    const idle = await inspect(current, previous);
    assert.equal(idle.state, 'unknown');
    assert.equal(idle.verified, 1);
    assert.match(idle.reason, /下次工具调用/);
    assert.doesNotMatch(idle.reason, /重启/);
    const switching = await inspect({...previous, mode:'session'});
    assert.equal(switching.state, 'unknown');
    assert.match(switching.reason, /VS Code 启动更新/);
    assert.doesNotMatch(switching.reason, /下次工具调用|重启/);
    assert.equal((await inspect(previous, {...previous, pid: 3, mode: undefined})).state, 'mismatch');
    const incompatible = await inspect({...current, mode: 'reconnect'});
    assert.equal(incompatible.state, 'mismatch');
    assert.match(incompatible.reason, /重新连接/);
    assert.equal((await inspect(current, {...current, pid: 2})).state, 'matched');
});

test('two live MCP processes keep separate version reports and an old peer cannot be hidden by a new one', async () => {
    const fs = require('node:fs/promises'), path = require('node:path'), cp = require('node:child_process');
    const {once} = require('node:events'), {createInterface} = require('node:readline');
    const version = require('./mcp_version');
    const root = await fs.mkdtemp(path.join(testRoot, 'mcp-peers-'));
    const registrations = path.join(root, 'mcp-workspaces'); await fs.mkdir(registrations);
    const peers = Array.from({length: 2}, () => {
        const child = cp.spawn(process.env.LOCAL_LATEX_PYTHON, ['-X', 'utf8', path.join(__dirname, 'mcp_server.py'), '--registrations', registrations], {windowsHide: true});
        const entry = {child, lines: createInterface({input: child.stdout})[Symbol.asyncIterator](), stderr: ''};
        child.stderr.on('data', data => {entry.stderr += data;}); return entry;
    });
    const ask = async (peer, method, id) => {peer.child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params: {protocolVersion: '2025-03-26'}}) + '\n'); return JSON.parse((await peer.lines.next()).value);};
    const clients = peers.map(p => ({pid: p.child.pid, client: 'vscode'}));
    const close = async peer => {if (peer.child.exitCode === null) {const ended = once(peer.child, 'close'); peer.child.stdin.end(); await ended;}};
    try {
        await Promise.all(peers.map((peer, i) => ask(peer, 'initialize', i + 1)));
        assert.equal((await version.inspect(root, undefined, {available: true, clients})).state, 'matched', 'two correctly reported peers are normal');
        const file = path.join(root, 'mcp-runtime.json'), data = JSON.parse(await fs.readFile(file, 'utf8'));
        assert.equal(data.instances.length, 2, 'simultaneous startup reports are merged under the metadata lock');
        data.instances[0].version = '0.0.1'; await fs.writeFile(file, JSON.stringify(data), 'utf8');
        const stale = await version.inspect(root, undefined, {available: true, clients});
        assert.equal(stale.state, 'mismatch'); assert.equal(stale.actual, '0.0.1');
        await Promise.all(peers.map((peer, i) => ask(peer, 'tools/list', i + 3)));
        assert.equal((await version.inspect(root, undefined, {available: true, clients})).state, 'matched');
        await close(peers[0]); await ask(peers[1], 'tools/list', 6);
        assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).instances.length, 1, 'exited process records do not accumulate');
        assert.equal((await version.inspect(root, undefined, {available: true, clients: [clients[1]]})).state, 'matched');
    } finally {await Promise.all(peers.map(close));}
    for (const peer of peers) assert.equal(peer.stderr, '');
});

test('hourly release checks are throttled across activation, honor disablement and keep manual checks available', async () => {
    const {activate, newer} = require('./updates');
    const state = new Map(), subscriptions = [], notices = [], errors = [];
    let callback, interval, enabled = true, requests = 0, cleared = false, failure = false, prerelease = false;
    const ctx = {subscriptions, globalState: {get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value)}};
    const vscode = {workspace: {getConfiguration: () => ({get: () => enabled})},
        commands: {registerCommand: () => ({dispose() {}})},
        window: {showInformationMessage: (text, ...actions) => {notices.push({text, actions});}, showErrorMessage: text => errors.push(text)}};
    const ui = activate(ctx, vscode, {fetchRelease: async () => {requests++; if (failure) throw Error('HTTP 429'); return {tag_name: 'v99.0.0', html_url: 'https://github.com/zlinkw/texscholar/releases/tag/v99.0.0', draft: false, prerelease};},
        setInterval: (fn, ms) => {callback = fn; interval = ms; return 1;}, clearInterval: () => {cleared = true;}});
    await ui.ready;
    assert.equal(interval, 3600000); assert.equal(requests, 1);
    assert.deepEqual(notices[0].actions, ['下载并安装', '打开发布页']);
    assert.equal(newer('v0.10.0', '0.9.31'), true); assert.equal(newer('v0.9.31', '0.9.31'), false);
    await callback(); assert.equal(requests, 1, 'no duplicate request within the hour');
    state.set('releaseCheckAt', 0); await callback(); assert.equal(requests, 2); assert.equal(notices.length, 1, 'same release notification is not repeated');
    enabled = false; state.set('releaseCheckAt', 0); await callback(); assert.equal(requests, 2);
    await ui.check(true); assert.equal(requests, 3, 'manual check works while hourly checks disabled');
    failure = true; enabled = true; state.set('releaseCheckAt', 0); await callback();
    assert.equal(errors.length, 1); assert(errors[0].includes('429'));
    await callback(); assert.equal(requests, 4, 'failed checks do not immediately retry');
    failure = false; prerelease = true; await ui.check(true); assert.equal(notices.length, 2); assert.equal(errors.length, 2);
    for (const sub of subscriptions) sub.dispose(); assert.equal(cleared, true);
});

test('update buttons verify the downloaded bytes, invoke VS Code install and offer MCP reload; failures never install', async () => {
    const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
    for (const mode of ['success', 'prepare-restart', 'changed', 'download-failed', 'install-failed']) {
        const root = await fs.mkdtemp(path.join(testRoot, 'updater-'));
        const calls = [], errors = [], state = new Map();
        let complete; const finished = new Promise(resolve => {complete = resolve;});
        const context = {subscriptions: [], globalStorageUri: {fsPath: root}, globalState: {get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value)}};
        const vscode = {workspace: {getConfiguration: () => ({get: () => true})}, ProgressLocation: {Notification: 15}, Uri: {file: fsPath => ({fsPath})},
            window: {withProgress: async (_, fn) => fn(), showInformationMessage: async (text, ...actions) => actions.includes('下载并安装') ? '下载并安装' : mode === 'prepare-restart' ? '保存文件，准备完整重启' : '保存文件并重载 VS Code', showErrorMessage: text => {errors.push(text); complete();}},
            commands: {registerCommand: () => ({dispose() {}}), executeCommand: async (...args) => {calls.push(args); if (args[0] === 'workbench.extensions.installExtension' && mode === 'install-failed') throw Error('installer refused'); if (args[0] === 'localLatex.reloadForMCP') complete();}}};
        const ui = require('./updates').activate(context, vscode, {
            fetchRelease: async () => ({tag_name: 'v99.0.0', html_url: 'https://github.com/zlinkw/texscholar/releases/tag/v99.0.0', draft: false, prerelease: false}),
            downloadRelease: async (_, folder) => {if (mode === 'download-failed') throw Error('download failed'); const file = path.join(folder, 'pending.vsix'), raw = Buffer.from('verified fixture'); await fs.writeFile(file, mode === 'changed' ? 'changed' : raw); return {path: file, version: '99.0.0', sha256: crypto.createHash('sha256').update(raw).digest('hex')};},
            setInterval: () => 1, clearInterval: () => {}});
        await ui.ready; await finished;
        if (mode === 'success' || mode === 'prepare-restart') {
            assert.deepEqual(calls.map(c => c[0]), ['workbench.extensions.installExtension', 'localLatex.reloadForMCP']);
            assert.equal(calls[0][1].fsPath, path.join(root, 'update-download', 'pending.vsix')); assert.equal(errors.length, 0);
            if (mode === 'prepare-restart') assert.deepEqual(calls[1][1], {saveOnly: true});
        } else {assert.equal(errors.length, 1); assert(!calls.some(c => c[0] === 'localLatex.reloadForMCP')); if (mode !== 'install-failed') assert.equal(calls.length, 0);}
        for (const sub of context.subscriptions) sub.dispose();
    }
});
test('installed update is reported pending activation and can be explicitly reinstalled', async () => {
    const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
    const root=await fs.mkdtemp(path.join(testRoot,'pending-update-'));
    const state=new Map(), notices=[], calls=[]; let reinstall=false, completed;
    const done=()=>new Promise(resolve=>{completed=resolve;}); let wait=done();
    const context={subscriptions:[],globalStorageUri:{fsPath:root},globalState:{get:(key,fallback)=>state.get(key)??fallback,update:async(key,value)=>state.set(key,value)}};
    const vscode={workspace:{getConfiguration:()=>({get:()=>false})},ProgressLocation:{Notification:1},Uri:{file:fsPath=>({fsPath})},
        window:{withProgress:async(_,fn)=>fn(),showInformationMessage:async(text,...actions)=>{notices.push({text,actions});
            if(actions.includes('下载并安装')) return '下载并安装';
            if(actions.includes('重新安装此版本')) return reinstall ? '重新安装此版本' : undefined;
            completed(); return undefined;},showErrorMessage:text=>{throw Error(text);}},
        commands:{registerCommand:()=>({dispose(){}}),executeCommand:async(...args)=>calls.push(args)}};
    const ui=require('./updates').activate(context,vscode,{fetchRelease:async()=>({tag_name:'v99.0.0',html_url:'https://github.com/zlinkw/texscholar/releases/tag/v99.0.0',draft:false,prerelease:false}),
        downloadRelease:async(_,dir)=>{const data=Buffer.from('fixture'),file=path.join(dir,'pending.vsix');await fs.writeFile(file,data);return {path:file,version:'99.0.0',sha256:crypto.createHash('sha256').update(data).digest('hex')};},setInterval:()=>1,clearInterval:()=>{}});
    await ui.ready; await ui.check(true); await wait;
    await ui.check(true); assert.equal(calls.length,1); assert.match(notices.at(-1).text,/已安装.*当前窗口运行.*MCP/);
    reinstall=true; wait=done(); await ui.check(true); await wait;
    assert.equal(calls.filter(c=>c[0]==='workbench.extensions.installExtension').length,2);
    assert(!calls.some(c=>c[0]==='localLatex.reloadForMCP'));
});
test('writing context delegates one precise source scope to the current Codex chat', async () => {
    const handlers = new Map(), calls = [], messages = [];
    const source = {scheme: 'file', fsPath: '/paper/new-paper.tex'};
    const vscode = {Uri: {file: file => ({scheme: 'file', fsPath: file})}, extensions: {onDidChange: () => ({dispose() {}})}, workspace: {onDidChangeConfiguration: () => ({dispose() {}}), isTrusted: true, findFiles: async () => [],
        getWorkspaceFolder: () => ({uri: {fsPath: '/paper'}}),
        createFileSystemWatcher: () => ({dispose() {}, onDidCreate: () => ({dispose() {}})}), onDidChangeWorkspaceFolders: () => ({dispose() {}})},
        window: {onDidChangeWindowState: () => ({dispose() {}}), activeTextEditor: {selection: {start: 0, end: 5}, document: {uri: source, languageId: 'latex', getText: () => 'First sentence.', offsetAt: x => x}},
            showInformationMessage: text => messages.push(text), showErrorMessage: text => {throw new Error(text);}},
        commands: {registerCommand: (id, handler) => {handlers.set(id, handler); return {dispose() {}};},
            getCommands: async () => ['chatgpt.addFileToThread'], executeCommand: async (...args) => calls.push(args)}};
    await activate({subscriptions: [], globalState: {get: (_, fallback) => fallback}}, vscode).ready;
    await handlers.get('localLatex.addWritingContext')();
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'localLatex.startPaperTask');
    assert.equal(calls[0][1].keepCurrentChat, true);
    assert.deepEqual(calls[0][1].readRequest.scopes, [{file: 'new-paper.tex', quote: 'First', left: '', right: ' sentence.'}]);
});

test('selected source omits machine state, preserves Unicode and rejects dirty or ledger selections', () => {
    const {selectedScope} = require('./writing');
    const state = '% CODEX-REVIEW-STATE-BEGIN\r\n% CODEX-REVIEW-DATA private fixture\r\n% CODEX-REVIEW-STATE-END\r\n';
    const text = state + '中文😀 selected text.';
    const editor = {document: {uri: {fsPath: '/paper/main.tex'}, getText: () => text, offsetAt: x => x},
        selection: {start: state.length, end: state.length + 4}};
    const folder = {uri: {fsPath: '/paper'}};
    assert.equal(selectedScope(editor, folder).scopes[0].quote, '中文😀');
    assert(!JSON.stringify(selectedScope(editor, folder)).includes('CODEX-REVIEW-DATA'));
    editor.selection.end = editor.selection.start;
    assert.equal(selectedScope(editor, folder).scopes[0].quote, '');
    editor.selection.start = editor.selection.end = 5;
    assert.throws(() => selectedScope(editor, folder), /状态记录/);
    editor.document.isDirty = true;
    assert.throws(() => selectedScope(editor, folder), /先保存/);
    const boundary='A😀'+'x'.repeat(119)+'Selected'+'y'.repeat(119)+'😀Z', at=boundary.indexOf('Selected');
    const near={document:{uri:{fsPath:'/paper/main.tex'},getText:()=>boundary,offsetAt:x=>x},selection:{start:at,end:at+8}};
    const scope=selectedScope(near,folder).scopes[0];
    assert(scope.left.startsWith('😀'));assert(scope.right.endsWith('😀'));assert.equal(Array.from(scope.left).length,120);assert.equal(Array.from(scope.right).length,120);
});

test('task materials retain multiple source selections and code point evidence offsets', async () => {
    const writing=require('./writing'), handlers=new Map(), folder={name:'paper',uri:{scheme:'file',fsPath:'/paper'}};
    let text='前😀A 后 B',editor={document:{uri:{scheme:'file',fsPath:'/paper/main.tex'},languageId:'latex',getText:()=>text,offsetAt:x=>x},
        selections:[{start:0,end:3,isEmpty:false},{start:7,end:8,isEmpty:false}]};
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},extensions:{onDidChange:()=>({dispose(){}})},
        workspace:{isTrusted:true,workspaceFolders:[folder],getWorkspaceFolder:()=>folder,onDidChangeConfiguration:()=>({dispose(){}}),findFiles:async()=>[],
            createFileSystemWatcher:()=>({dispose(){},onDidCreate:()=>({dispose(){}})}),onDidChangeWorkspaceFolders:()=>({dispose(){}})},
        window:{get activeTextEditor(){return editor;},onDidChangeWindowState:()=>({dispose(){}}),showInformationMessage:()=>{},showErrorMessage:m=>{throw Error(m);}},
        commands:{registerCommand:(id,fn)=>{handlers.set(id,fn);return {dispose(){}};},getCommands:async()=>[],executeCommand:async()=>{}}};
    await writing.activate({subscriptions:[],globalState:{get:(_,fallback)=>fallback}},vscode).ready;
    await handlers.get('localLatex.addTaskMaterial')();
    text='前😀,42\n';editor={document:{uri:{scheme:'file',fsPath:'/paper/results.csv'},getText:()=>text,offsetAt:x=>x},selections:[{start:4,end:6,isEmpty:false}]};
    await handlers.get('localLatex.addTaskMaterial')();
    const entries=writing.projectMaterials('/paper'), request=writing.materialRequest('/paper');
    const shared=writing.manageMcpMaterial(vscode,'/paper',{method:'list'}).materials;
    assert(shared.every(item=>typeof item.id==='string' && item.id));
    assert.equal(new Set(shared.map(item=>item.id)).size,3);
    assert.equal(entries.length,3);assert.equal(request.scopes[0].quote,'前😀');assert.equal(request.evidence_scopes[0].quote,'42');
    assert.equal(request.evidence_scopes[0].start,3);assert.deepEqual(request.ids,[]);
    assert.throws(()=>writing.selectedMaterial(editor,folder,{start:2,end:3,isEmpty:false}),/Unicode/);
    const picks=[items=>items[0],items=>items.find(item=>item.id==='down'),items=>items[2],items=>items.find(item=>item.id==='remove'),()=>undefined];
    vscode.window.showQuickPick=async items=>picks.shift()(items);
    await handlers.get('localLatex.manageTaskMaterials')();
    assert.deepEqual(writing.projectMaterials('/paper').map(item=>item.value.quote),['B','前😀']);
    writing.consumeMaterials(entries);assert.equal(writing.projectMaterials('/paper').length,0);
});

test('MCP task materials use the current editor version and remain in-memory',()=>{
    const writing=require('./writing'),path=require('node:path'),root=path.join(testRoot,'mcp-material-project');
    require('node:fs').mkdirSync(root,{recursive:true});const file=path.join(root,'main.tex');require('node:fs').writeFileSync(file,'fixture');
    const text='Before 😀. Selected text. After.',version=7,hash=require('node:crypto').createHash('sha256').update(text).digest('hex'),start=Array.from(text.slice(0,text.indexOf('Selected'))).length,end=Array.from(text.slice(0,text.indexOf('Selected')+'Selected text'.length)).length;
    const doc={uri:{scheme:'file',fsPath:file},languageId:'latex',version,isDirty:false,isClosed:false,getText:()=>text,positionAt(offset){return {offset};},offsetAt(position){return position.offset;}};
    const vscode={workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}],textDocuments:[doc],getWorkspaceFolder:()=>({uri:{fsPath:root}})},Range:class{constructor(start,end){this.start=start;this.end=end;}}};
    assert.deepEqual(writing.manageMcpMaterial(vscode,root,{method:'list'}).materials,[]);
    assert.throws(()=>writing.manageMcpMaterial(vscode,root,{method:'add',file:'main.tex',expected_editor_version:version-1,expected_editor_sha256:hash,start,end}),/已变化/);
    const hostRoot=process.platform==='win32'?root.toLowerCase():root;
    const add={method:'add',file:'main.tex',expected_editor_version:version,expected_editor_sha256:hash,start,end};
    assert.throws(()=>writing.manageMcpMaterial(vscode,hostRoot,{...add,end:Array.from(text).length+1}),/范围超出/);
    const added=writing.manageMcpMaterial(vscode,hostRoot,add);
    assert.equal(added.material.position,1);
    assert.deepEqual(writing.manageMcpMaterial(vscode,hostRoot,{method:'list'}).materials,[added.material]);
    assert.equal(added.status,'completed');assert.equal(added.persisted,false);assert.equal(added.material.quote,'Selected text');
    const id=added.material.id;assert.equal(writing.manageMcpMaterial(vscode,root,{method:'move',id,direction:'up'}).materials[0].id,id);
    assert.equal(writing.projectMaterials(root).length,1);
    writing.manageMcpMaterial(vscode,root,{method:'remove',id});assert.equal(writing.projectMaterials(root).length,0);
});

test('response task instructs the actual accepted manuscript and update path', async () => {
    const {TASKS,taskRequest}=require('./mcp_setup');
    const response=TASKS.find(task=>task.id==='response');
    const packet=await taskRequest(response.goal,['/paper'],false,undefined,{project:'/paper',ids:['a']},'response');
    assert.match(packet,/正文和回复可联合或独立准备/);assert.match(packet,/已接收回复需更新时基于保存内容另建新编号/);
    assert.match(packet,/关联不足如实说明，不猜测/);assert.match(packet,/"ids":\["a"\]/);
});

test('reference handoff preserves explicitly selected keys and source files', async () => {
    const {chooseTask}=require('./mcp_setup'), folder={uri:{scheme:'file',fsPath:'/paper'}}, selection={isEmpty:false};
    const editor={document:{uri:{scheme:'file',fsPath:'/paper/main.tex'},languageId:'latex',isDirty:false,getText:()=> 'one, two'},selection};
    const choices=['discuss','references','citation'],vscode={RelativePattern:class {},workspace:{workspaceFolders:[folder],getWorkspaceFolder:()=>folder,textDocuments:[],findFiles:async()=>[{fsPath:'/paper/a.bib'},{fsPath:'/paper/b.bib'}]},commands:{getCommands:async()=>[]},window:{activeTextEditor:editor,showQuickPick:async (items,config)=>{if(config?.canPickMany)return items;if(items[0].edit===false)return items[0];const value=choices.shift();return items.find(item=>item.id===value || item.kind===value);},showInformationMessage:async()=> '确认加入'}};
    const task=await chooseTask({globalState:{get:()=>undefined}},vscode,async()=>({status:'unconfirmed',files:[]}));
    assert.deepEqual(task.readRequest.references,[{kind:'citation',key:'one',files:['a.bib','b.bib']},{kind:'citation',key:'two',files:['a.bib','b.bib']}]);
});

test('task chooses only selected materials and retains unselected items', async () => {
    const writing=require('./writing'), {chooseTask}=require('./mcp_setup'), handlers=new Map(), folder={uri:{scheme:'file',fsPath:'/paper'}};
    let editor;
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},RelativePattern:class{},extensions:{onDidChange:()=>({dispose(){}})},
        workspace:{isTrusted:true,workspaceFolders:[folder],getWorkspaceFolder:()=>folder,onDidChangeConfiguration:()=>({dispose(){}}),findFiles:async pattern=>typeof pattern==='string'?[]:['main.tex'],createFileSystemWatcher:()=>({dispose(){},onDidCreate:()=>({dispose(){}})}),onDidChangeWorkspaceFolders:()=>({dispose(){}})},
        window:{get activeTextEditor(){return editor;},onDidChangeWindowState:()=>({dispose(){}}),showInformationMessage:async()=> '确认加入',showErrorMessage:m=>{throw Error(m);}},
        commands:{registerCommand:(id,fn)=>{handlers.set(id,fn);return {dispose(){}};},getCommands:async()=>[],executeCommand:async()=>{}}};
    await writing.activate({subscriptions:[],globalState:{get:(_,fallback)=>fallback}},vscode).ready;
    for(const file of ['one.bib','two.sty','three.cls','four.csv','five.md']) {
        editor={document:{uri:{scheme:'file',fsPath:'/paper/'+file},getText:()=>file,offsetAt:x=>x},selection:{start:0,end:file.length,isEmpty:false},selections:[{start:0,end:file.length,isEmpty:false}]};
        await handlers.get('localLatex.addTaskMaterial')();
    }
    const picks=['discuss','materials'];vscode.window.showQuickPick=async (items,config)=>{if(config?.title==='选择 Agent 交接方式')return items[0];if(config?.canPickMany)return [items[1],items[3]];if(items[0].edit===false)return items[0];const id=picks.shift();return items.find(item=>item.id===id);};
    const task=await chooseTask({globalState:{get:()=>undefined}},vscode,async()=>({status:'unconfirmed',files:[]}));
    assert.deepEqual(task.readRequest.evidence_scopes.map(item=>item.file),['two.sty','four.csv']);
    assert.deepEqual(task.readRequest.material_order,[{kind:'evidence_scopes',index:1},{kind:'evidence_scopes',index:2}]);
    writing.consumeMaterials(task.materialEntries);assert.deepEqual(writing.projectMaterials('/paper').map(item=>item.value.file),['one.bib','three.cls','five.md']);
    writing.consumeMaterials(writing.projectMaterials('/paper'));
});

test('writing mode and optional template references belong only to the selected target', async () => {
    const {chooseTask, taskRequest} = require('./mcp_setup');
    const folder = {uri:{scheme:'file', fsPath:'/paper'}};
    const editor = {document:{uri:{scheme:'file', fsPath:'/paper/main.tex'}, languageId:'latex',
        getText:()=> '已写\n\n原文', offsetAt:x=>x}, selection:{start:4,end:4,isEmpty:true}};
    const context = {globalState:{get:()=>undefined}};
    const roles = async()=>({status:'confirmed',files:[{file:'main.tex',roles:['manuscript']}]});
    let picks, preview;
    const vscode = {RelativePattern:class {}, commands:{getCommands:async()=>[]},
        workspace:{workspaceFolders:[folder],getWorkspaceFolder:()=>folder,findFiles:async()=>['main.tex']},
        window:{activeTextEditor:editor, showInformationMessage:async text=>{preview=text; return '确认加入';},
            showInputBox:async()=> '3', showQuickPick:async choices=>{
                const key = picks.shift();
                return key === undefined ? choices[0] : choices.find(item=>item.id===key || item.label===key);
            }}};
    const packet = task=>taskRequest(task.goal, task.roots, false, undefined, task.readRequest, task.taskKind);
    picks = ['draft','cursor'];
    const draft = await chooseTask(context,vscode,roles);
    assert.deepEqual(draft.readRequest,{project:'/paper',mode:'draft',projection:'compact',draft:{profile:'method_experiment'},
        scopes:[{file:'main.tex',quote:'',left:'已写\n\n',right:'原文'}]});
    assert.match(preview,/当前光标位置/);
    assert.match(await packet(draft),/prepare_block.*render_draft.*submit_options.*sentences/);
    picks = ['revise','candidate','参考模板'];
    const rework = await chooseTask(context,vscode,roles);
    assert.match(preview,/参考局部模板.*[\s\S]*待审候选编号：3/);
    assert.deepEqual(rework.readRequest,{project:'/paper',mode:'revise',projection:'compact',ids:['3'],reference_templates:true});
    editor.selection = {start:4,end:6,isEmpty:false};
    picks = ['revise','selection'];
    const revise = await chooseTask(context,vscode,roles);
    assert.equal(revise.readRequest.scopes[0].quote,'原文');
    assert.equal(revise.readRequest.mode,'revise');
    assert.doesNotMatch(await packet(revise), /reference_templates|render_draft|library_query/);
    picks = ['revise','selection','cancel'];
    assert.equal(await chooseTask(context,vscode,roles),undefined);
    picks = ['library','project'];
    const library = await chooseTask(context,vscode,()=>assert.fail('building a library does not need manuscript roles'));
    assert.match(await packet(library), /"project":"\/paper"[\s\S]*action=patch/);
});

test('MCP previews use the same scope and writing protocol without delivery',async()=>{
    const {prepareTask}=require('./mcp_setup');
    const prepare=task=>prepareTask({}, {}, 'D:/fixture',task,()=>true);
    const draft=await prepare({mode:'draft',ids:['3']});
    assert.equal(draft.status,'preview');
    assert.match(draft.text,/render_draft/);
    assert.match(draft.text,/"ids":\["3"\]/);
    assert.match((await prepare({mode:'revise',scopes:[{file:'sample.tex',quote:'exact'}],reference_templates:true})).text,/"reference_templates":true/);
    const personal=await prepare({mode:'library',scope:'personal'});
    assert.match(personal.text,/action=propose/);
    assert(!personal.text.includes('fixture'));
    await assert.rejects(prepare({mode:'draft',ids:['0']}),/候选/);
});

test('task choices retain exact selection, project identity and distinct instructions', async () => {
    const {chooseTask, taskRequest} = require('./mcp_setup');
    const folder = {name:'paper', uri:{scheme:'file', fsPath:'/paper'}};
    const editor = {document:{uri:{scheme:'file', fsPath:'/paper/main.tex'}, languageId:'latex', getText:() => '原文内容', offsetAt:x => x},
        selection:{start:0, end:2, isEmpty:false}};
    let picks = [], preview = '';
    const vscode = {RelativePattern:class {}, workspace:{workspaceFolders:[folder], getWorkspaceFolder:() => folder, findFiles:async () => ['main.tex']},
        commands:{getCommands:async () => ['chatgpt.addFileToThread'], executeCommand:async (...args) => {assert.deepEqual(args,['localLatex.prepareResponseFromAssistant','/paper',true]);return {goal:'问题 Q2 · 正文待处理',preview:'Q2 · 正文待处理\nExact question.',readRequest:{project:'/paper',ids:['2'],scopes:[{file:'review.tex',quote:'Exact question.',question_id:'Q2'}]},verify:async()=>{}};}},
        window:{activeTextEditor:editor, showQuickPick:async (choices, config) => {if (config?.title==='选择 Agent 交接方式') return choices[0]; if (choices[0].edit === false) return choices[0]; const id = picks.shift(); return choices.find(c => c.id === id);},
            showInputBox:async () => '', showInformationMessage:async value => {if (value === '核对本论文文件角色') return '使用现有角色'; preview=value; return '确认加入';}}};
    const context = {globalState:{get:() => undefined}};
    const readRoles = async () => ({status:'confirmed',authority:'paper',files:[{file:'main.tex',roles:['manuscript'],root:'main.tex'}]});
    picks = ['polish','selection'];
    const polish = await chooseTask(context, vscode, readRoles);
    assert.equal(polish.readRequest.scopes[0].quote, '原文');
    assert(preview.includes('/paper/main.tex') || preview.includes('main.tex'));
    assert(preview.includes('保留原意'));
    assert(preview.includes('选中原文：\n原文'));
    assert(!/read_context|expected_plugin_version|"scopes"/.test(preview));
    const packet = await taskRequest(polish.goal, polish.roots, false, undefined, polish.readRequest, polish.taskKind);
    assert(packet.includes('read_context') && packet.includes('expected_plugin_version') && packet.includes('"quote":"原文"'));
    assert(packet.includes('sci-paper-writing') && packet.includes('rules_receipt') && packet.includes('读取不授权修改正文'));
    assert.match(packet, /候选保存前按 read_context 返回的 writing_guidance/);
    const slim = await taskRequest('明确目标', ['/paper'], false, undefined, polish.readRequest, 'polish', {personal_prompts:{entries:['私人哨兵']},entries:[{text:'历史迁移哨兵'}]}, {files:[{file:'无关哨兵.tex'}]});
    assert(slim.includes('明确目标') && slim.includes('"quote":"原文"') && slim.includes('read_personal_prompts'));
    assert(!slim.includes('私人哨兵') && !slim.includes('历史迁移哨兵') && !slim.includes('无关哨兵.tex'));
    picks = ['discuss','later'];
    const discuss = await chooseTask(context, vscode, readRoles);
    assert.notEqual(discuss.goal, polish.goal);
    const discussionPacket = await taskRequest(discuss.goal, discuss.roots, false, undefined, undefined, discuss.taskKind);
    assert.match(discussionPacket, /不自动创建候选/);
    assert.doesNotMatch(discussionPacket, /候选保存前/);
    const pickTask = vscode.window.showQuickPick;
    vscode.window.showQuickPick = async (choices, options) => options?.title === '选择用于起稿的正文文件' ? choices[0] : pickTask(choices, options);
    picks = ['new-paper'];
    const newPaper = await chooseTask(context, vscode, readRoles);
    assert.deepEqual(newPaper.readRequest, {project:'/paper',ids:[],files:['main.tex']});
    assert.match(preview,/保留模板结构/);assert.doesNotMatch(preview,/prepare_block|kind=slot/);
    const newPacket = await taskRequest(newPaper.goal,newPaper.roots,false,undefined,newPaper.readRequest,newPaper.taskKind);
    assert.match(newPacket,/mode=draft.*render_draft.*context_revision.*sentences/);
    for (const text of ['prepare_block','kind=slot','before=""','propose_options/submit_options','writing_guidance','不自动接收','模板导言区','unsupported','人工保存','章节安排']) assert(newPacket.includes(text),text);
    vscode.window.showQuickPick = async (choices, options) => options?.title === '选择用于起稿的正文文件' ? undefined : pickTask(choices, options);
    picks = ['new-paper'];assert.equal(await chooseTask(context,vscode,readRoles),undefined);
    vscode.window.showQuickPick = pickTask;
    const oldFind = vscode.workspace.findFiles, oldPick = vscode.window.showQuickPick;
    vscode.workspace.findFiles = async () => [{fsPath:'/paper/main.tex'}, {fsPath:'/paper/reply.tex'}];
    vscode.workspace.textDocuments = [];
    vscode.window.showQuickPick = async (choices, options) => options?.canPickMany ? choices : oldPick(choices, options);
    picks = ['polish','chooseFile'];
    const multi = await chooseTask(context, vscode, async () => ({status:'confirmed',authority:'paper',files:[
        {file:'main.tex',roles:['manuscript'],root:'main.tex'}, {file:'reply.tex',roles:['response'],root:null}]}));
    assert.match(preview, /reply\.tex：回复信/);
    assert.deepEqual(multi.readRequest.files, ['main.tex','reply.tex']);
    assert((await taskRequest(multi.goal, multi.roots, false, undefined, multi.readRequest, multi.taskKind, undefined, multi.roles)).includes('reply.tex'));
    vscode.workspace.findFiles = oldFind; vscode.window.showQuickPick = oldPick;
    picks = ['custom','later']; vscode.window.showInputBox = async () => undefined;
    assert.equal(await chooseTask(context, vscode, readRoles), undefined);
    vscode.window.showInputBox = async () => '请讨论局限';
    picks = ['response'];
    const response = await chooseTask(context, vscode, readRoles);
    assert.match(response.goal,/问题 Q2/);assert.deepEqual(response.readRequest.ids,['2']);assert.match(preview,/精确问题与阶段：\nQ2 · 正文待处理\nExact question\./);assert.doesNotMatch(preview,/undefined/);
    for (const id of ['rewrite','selection','custom']) {
        picks = id === 'selection' ? [id] : [id,'later'];
        const value = await chooseTask(context, vscode, readRoles);
        assert(value && value.goal.length, id + ' has a real instruction');
        if (id === 'selection') assert.equal(value.readRequest.scopes[0].quote,'原文');
    }
    editor.selection.isEmpty = true;
    picks = ['selection'];
    await assert.rejects(chooseTask(context, vscode, readRoles), /请先.*选中文字/);
    editor.document.isDirty = true;
    picks = ['polish','file'];
    await assert.rejects(chooseTask(context, vscode, readRoles), /未保存/);
});

test('read-only tasks accept explicit project text selections without confirming roles', async () => {
    const {chooseTask} = require('./mcp_setup');
    const folder = {name:'paper', uri:{scheme:'file', fsPath:'/paper'}};
    const editor = {document:{uri:{scheme:'file', fsPath:'/paper/reviewer.md'}, languageId:'markdown', getText:()=>'前文 审稿意见 后文', offsetAt:x=>x},
        selection:{start:3,end:7,isEmpty:false}};
    let picks, preview, confirmations = 0;
    const vscode = {RelativePattern:class {}, workspace:{workspaceFolders:[folder], getWorkspaceFolder:()=>folder, findFiles:async()=>['main.tex']},
        commands:{getCommands:async()=>[], executeCommand:async()=>{throw Error('must not confirm roles');}},
        window:{activeTextEditor:editor, showQuickPick:async (choices,config)=>{if (config?.title==='选择 Agent 交接方式') return choices[0]; if (choices[0].edit === false) return choices[0]; const id=picks.shift(); return choices.find(c=>c.id===id);},
            showInformationMessage:async value=>{if (value === '核对本论文文件角色') {confirmations++; return undefined;} preview=value; return '确认加入';}}};
    const context={globalState:{get:()=>undefined}}, roles=async()=>({status:'unconfirmed',authority:null,files:[]});
    picks=['selection'];
    const selected=await chooseTask(context,vscode,roles);
    assert.equal(selected.readRequest.scopes[0].quote,'审稿意见');
    assert.match(preview,/文件角色：未确认/);
    picks=['discuss','selection'];
    assert.equal((await chooseTask(context,vscode,roles)).readRequest.scopes[0].file,'reviewer.md');
    assert.equal(confirmations,0);
    vscode.commands.executeCommand=async (...args)=>{assert.deepEqual(args,['localLatex.confirmFileRoles','/paper']);confirmations++;};
    picks=['polish'];
    assert.equal(await chooseTask(context,vscode,roles),undefined);
    assert.equal(confirmations,1);
    editor.document.isDirty=true; picks=['selection'];
    await assert.rejects(chooseTask(context,vscode,roles),/先保存/);
    editor.document.isDirty=false; editor.document.uri.fsPath='/other/reviewer.txt'; picks=['selection'];
    await assert.rejects(chooseTask(context,vscode,roles),/不在所选论文工作区/);
});

test('AI setup prompt is portable, complete and reuses one configuration/shortcut authority', async () => {
    const prompt = await buildPrompt();
    assert(prompt.includes('全局 SKILL'));
    assert(prompt.includes('不要修改或安装全局 SKILL'));
    assert(prompt.includes('propose-options'));
    assert(prompt.includes('先检测系统'));
    assert(prompt.includes('不是让我反复手动安装技能的教程'));
    for (let n = 1; n <= 40; n++) assert(prompt.includes('\n' + n + '. '), 'missing approved migration group ' + n);
    assert(!/[CD]:[\\/]/.test(prompt), 'no author machine paths or executable locations');
    assert(!prompt.includes('127.0.0.1:7897'));
    assert(prompt.includes('不自动发送'));
    assert(prompt.includes('discard_annotations'));
    const translation = require('../package.json').contributes.configuration.properties;
    assert.equal(translation['localLatex.translation.provider'].default, 'bing');
    assert.equal(translation['localLatex.translation.autoTranslate'].default, true);
    assert(prompt.includes('默认来源 Bing'));
    const rows = [...require('./writing-presets.json').settings, ...require('./setup').bindings({})];
    const keys = rows.map(row => (row.language || '') + ':' + row.key);
    assert.equal(new Set(keys).size, keys.length, 'one definition per setting and language');
    assert(!rows.some(row => row.key.startsWith('bookmarks.')));
    assert(rows.some(row => row.key.startsWith('todo-tree.')));
});

test('configuration status is event-driven, readonly and cannot be acknowledged into success', async () => {
    const handlers = new Map(), notices = [], events = [];
    let tex = true, scans = 0;
    const context = {subscriptions: [], globalState: {get: () => true}};
    const event = cb => {events.push(cb); return {dispose() {}};};
    const vscode = {commands: {registerCommand: (id, fn) => {handlers.set(id,fn); return {dispose() {}};}, getCommands: async () => []},
        extensions: {getExtension: () => undefined, onDidChange: event},
        workspace: {isTrusted: true, findFiles: async () => {scans++; return tex ? ['paper.tex'] : []}, getConfiguration: () => ({get: key => key === 'pythonPath' ? '/missing-python-for-test' : undefined}),
            onDidChangeConfiguration: event, onDidChangeWorkspaceFolders: event,
            createFileSystemWatcher: () => ({dispose() {}, onDidCreate: event})},
        window: {onDidChangeWindowState: event, showInformationMessage: async (text,...buttons) => {notices.push({text,buttons});}, showErrorMessage: text => {throw Error(text);}}};
    let registered;
    const registrationReady = new Promise(resolve => {registered = resolve;});
    const activation = aiSetup(context,vscode,registrationReady);
    assert(handlers.has('localLatex.checkAIConfiguration'), 'commands register before MCP discovery finishes');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(scans, 0, 'configuration inspection waits for MCP workspace registration');
    registered();
    await activation.ready;
    assert.equal(require('./ai_setup').status().ready,false);
    assert(notices[0].text.includes('配置不完整')); assert(!notices[0].buttons.includes('已配置，不再提示'));
    const scansBefore = scans; await events[0]({scheme: 'file', fsPath: '/paper/.latex-build/review/main.tex'});
    assert.equal(scans, scansBefore, 'generated TeX never starts configuration scans');
    const count = notices.length; await events[0]({scheme: 'file', fsPath: '/paper/main.tex'}); assert.equal(notices.length,count,'unchanged missing items do not repeat notifications');
    await handlers.get('localLatex.checkAIConfiguration')(); assert.equal(notices.length,count+1);
    tex=false; await events[0]({scheme: 'file', fsPath: '/paper/main.tex'}); assert.equal(notices.length,count+1,'non-TeX projects do not check');
});

test('one AI assistant prepares one packet, connects safely, respects cancellation and keeps setup optional', async () => {
    const fs = require('node:fs/promises'), path = require('node:path');
    const root = await fs.mkdtemp(path.join(testRoot, 'assistant-'));
    const home = path.join(root, 'codex-home'), paper = path.join(root, 'paper'), storage = path.join(root, 'storage');
    await fs.mkdir(home); await fs.mkdir(paper);
    const source = '\\documentclass{article}\nOriginal paper stays unchanged.\n';
    await fs.writeFile(path.join(paper, 'paper.tex'), source, 'utf8');
    const unrelated = 'model = "keep-author-model"\n[mcp_servers.other]\ncommand = "keep-service"\n';
    await fs.writeFile(path.join(home, 'config.toml'), unrelated, 'utf8');
    const previousHome = process.env.CODEX_HOME; process.env.CODEX_HOME = home;
    const handlers = new Map(), state = new Map(), workspaceState = new Map(), calls = [], notices = [], copied = [];
    let desktopClient = false, warningActions = [], roleStatus = 'confirmed';
    let goal, available = ['chatgpt.newChat', 'chatgpt.addFileToThread'], copyChoice, python = process.env.LOCAL_LATEX_PYTHON;
    const folder = {uri: {scheme: 'file', fsPath: paper}};
    const vscode = {extensions: {getExtension: () => ({}), onDidChange: () => ({dispose() {}})}, Uri: {file: fsPath => ({scheme: 'file', fsPath})}, RelativePattern: class {},
        workspace: {isTrusted: true, workspaceFolders: [folder], textDocuments: [], saveAll: async () => true, findFiles: async () => [path.join(paper, 'paper.tex')], openTextDocument:async uri=>({uri}),
            getConfiguration: () => ({get: (key, fallback) => key === 'pythonPath' ? python : fallback}),
            createFileSystemWatcher: () => ({dispose() {}, onDidCreate: () => ({dispose() {}}), onDidChange: () => ({dispose() {}}), onDidDelete: () => ({dispose() {}})}),
            onDidChangeWorkspaceFolders: () => ({dispose() {}})},
        env: {clipboard: {writeText: async text => copied.push(text)}},
        window: {showInputBox: async () => goal, showInformationMessage: text => notices.push(text),showTextDocument:async doc=>calls.push(['showTextDocument',doc]),
            showWarningMessage: async (text, ...actions) => {notices.push(text); warningActions = actions; return copyChoice;},
            showErrorMessage: text => {throw new Error(text);}},
        commands: {registerCommand: (id, handler) => {handlers.set(id, handler); return {dispose() {}};},
            getCommands: async () => available, executeCommand: async (...args) => calls.push(args)}};
    const context = {subscriptions: [], globalStorageUri: {fsPath: storage},
        globalState: {get: (key, fallback) => state.get(key) ?? fallback, update: async (key, value) => state.set(key, value)},
        workspaceState: {get: key => workspaceState.get(key), update: async (key, value) => workspaceState.set(key, value)}};
    try {
        let scans = 0;
        const setupMCP = require('./mcp_setup').activate(context, vscode, {scanClients: async () => {
            scans++;
            return {available: true, clients: [{pid: process.pid, client: desktopClient ? 'desktop' : 'vscode'}]};
        }, readRoles:async () => ({status:roleStatus,authority:'paper',files:[{file:'paper.tex',roles:['manuscript'],root:'paper.tex'}]})});
        await setupMCP.ready;
        const seed = "from paper_background import write,write_personal; import sys; write(sys.argv[1],sys.argv[2],'reply.tex',0,[{'kind':'other','text':'迁移历史哨兵','evidence':'source','source':'legacy:1'}]); write_personal(sys.argv[1],None,0,[{'category':'writing','text':'个人习惯哨兵','enabled':True}])";
        require('node:child_process').execFileSync(process.env.LOCAL_LATEX_PYTHON || 'python', ['-B','-X','utf8','-c',seed,storage,paper], {cwd:__dirname});
        assert(!notices.some(text => text.includes('MCP 运行版本待核验')), 'startup without a report is a quiet pending state');
        const start = handlers.get('localLatex.startPaperTask');
        await start({goal:''});
        assert.equal(await fs.readFile(path.join(home, 'config.toml'), 'utf8'), unrelated, 'cancel before connecting');
        assert.equal(calls.length, 0);
        let verification = 0, steps = ['library','personal','manual'];
        const execute = vscode.commands.executeCommand;
        vscode.commands.executeCommand = async (...args) => args[0] === 'localLatex.prepareResponseFromAssistant'
            ? {goal:'精确问题 Q2：正文待处理，先返修正文',preview:'Q2 · 正文待处理',readRequest:{project:paper,ids:['2']},verify:async()=>{verification++;}}
            : execute(...args);
        vscode.window.showQuickPick = async (options,config) => {let item=steps.shift();if(config?.title==='选择 Agent 交接方式')item=({'新建聊天':'codex-new','加入当前聊天':'codex'})[item] || item;return item === undefined ? undefined : options.find(option => option.id === item || option.label === item);};
        const initialInfo = vscode.window.showInformationMessage;
        vscode.window.showInformationMessage = async (text, options) => text === '核对本论文文件角色' ? '使用现有角色' : options?.modal ? '确认加入' : initialInfo(text);
        const paperFiles = vscode.workspace.findFiles;
        vscode.workspace.workspaceFolders = [];
        vscode.workspace.findFiles = async()=>[];
        goal = '仅为本机添加模板';
        await start();
        const library = await fs.readFile(calls.find(c=>c[0]==='showTextDocument')[1].uri.fsPath,'utf8');
        assert.match(library,/"scope":"personal"[\s\S]*library_query.*library_change[\s\S]*action=propose/);
        assert(!library.includes(paper));
        assert.doesNotMatch(library,/read_context|read_file_roles/);
        assert(!calls.some(c=>c[0].startsWith('chatgpt.')));
        assert.equal(await fs.readFile(path.join(home, 'config.toml'), 'utf8'), unrelated);
        calls.length = 0;
        vscode.workspace.workspaceFolders = [folder];
        vscode.workspace.findFiles = paperFiles;
        steps = ['response','无需补充，继续','新建聊天'];
        await start();
        let responsePacket = await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
        assert.match(responsePacket,/精确问题 Q2：正文待处理/);assert.match(responsePacket,/"ids":\["2"\]/);assert.equal(verification,2);
        assert(calls.some(c=>c[0]==='chatgpt.newChat'));assert(notices.at(-1).includes('首次连接'));
        calls.length=0;steps=['library','personal','加入当前聊天'];await start();
        const personal = await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
        assert(personal.includes('"expected_plugin_version":"' + require('../package.json').version + '"'));
        assert(!personal.includes(paper));
        assert.doesNotMatch(personal,/read_context|read_file_roles/);
        calls.length=0;steps=['response','无需补充，继续','加入当前聊天'];await start();
        responsePacket=await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');assert.match(responsePacket,/Q2/);assert(!calls.some(c=>c[0]==='chatgpt.newChat'));
        calls.length=0;steps=['response','无需补充，继续'];await start();assert.equal(calls.length,0,'cancel chat selection before connecting or attaching');
        vscode.commands.executeCommand=execute;vscode.window.showInformationMessage=initialInfo;calls.length=0;
        vscode.window.showQuickPick=async options=>options[0];
        goal = '完善引言，保留证据'; await start({goal});
        const attachments = calls.filter(c => c[0] === 'chatgpt.addFileToThread');
        assert.equal(attachments.length, 1, 'task and rules are a single attachment');
        const initial = await fs.readFile(attachments[0][1].fsPath, 'utf8');
        assert(initial.includes(goal)); assert(initial.includes('read_context')); assert(!initial.includes('\n40. '), 'first writing task is not a machine migration');
        assert(!initial.includes('迁移历史哨兵') && !initial.includes('个人习惯哨兵'));
        assert(initial.includes('插件版本：' + require('../package.json').version));
        assert(initial.includes('expected_plugin_version'));
        assert(!initial.includes('# TeXScholar 当前任务协作协议：'), 'MCP provides the actual applicable protocol once');
        assert(initial.includes('read_file_roles') && initial.includes('read_paper_background'));
        assert(!notices.at(-1).includes('首次连接需重启 Codex'));
        const scope = {project:paper,scopes:[{file:'paper.tex',quote:'Original paper',left:'',right:' stays unchanged.'}]};
        await start({goal:'只查看选区',readRequest:scope,keepCurrentChat:true});
        let quick = await fs.readFile(calls.filter(c => c[0] === 'chatgpt.addFileToThread').at(-1)[1].fsPath,'utf8');
        assert(quick.includes('read_file_roles')); assert(quick.includes('不自动创建候选或修改正文'));
        roleStatus = 'changed'; await start({goal:'只查看选区',readRequest:scope,keepCurrentChat:true});
        quick = await fs.readFile(calls.filter(c => c[0] === 'chatgpt.addFileToThread').at(-1)[1].fsPath,'utf8');
        assert(notices.some(text => text.includes('文件角色尚未确认或文件结构已变化')));
        assert(quick.includes('read_file_roles')); roleStatus = 'confirmed';
        const messages = vscode.window.showInformationMessage;
        steps = ['discuss','later','无需补充，继续','加入当前聊天'];
        vscode.window.showQuickPick = async (options,config) => {if(config?.canPickMany) return options;let item=steps.shift();if(config?.title==='选择 Agent 交接方式')item=({'新建聊天':'codex-new','加入当前聊天':'codex'})[item] || item || options[0].id;return options.find(option => option.id === item || option.label === item);};
        vscode.window.showInformationMessage = async (text, options) => text === '核对本论文文件角色' ? '使用现有角色' : options?.modal ? '确认加入' : messages(text);
        await start();
        const prepared = await fs.readFile(calls.filter(c => c[0] === 'chatgpt.addFileToThread').at(-1)[1].fsPath,'utf8');
        assert(prepared.includes('先分析并讨论')); assert(prepared.includes('不自动创建候选'));
        assert.equal(state.get('paperTaskKind'),'discuss');
        assert(!calls.some(c => /send|submit/i.test(c[0])));
        calls.length=0;steps=['new-paper','paper.tex','无需补充，继续','加入当前聊天'];
        await start();
        const starter=await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
        assert.match(starter,/从作者提供的模板或空稿/);assert.match(starter,/"files":\["paper.tex"\]/);
        assert.match(starter,/prepare_block/);assert.equal(await fs.readFile(path.join(paper,'paper.tex'),'utf8'),source);
        assert(!calls.some(c=>/send|submit/i.test(c[0])));
        const writing=require('./writing'), oldMaterials=writing.projectMaterials, oldRequest=writing.materialRequest, oldConsume=writing.consumeMaterials;
        const materialItems=[{kind:'evidence',value:{file:'data.csv',start:0,end:8,quote:'Sample42'}},{kind:'scope',value:{file:'paper.tex',quote:'Original paper',left:'',right:' stays unchanged.'}},{kind:'evidence',value:{file:'data.json',start:0,end:3,quote:'123'}}];
        writing.projectMaterials=()=>materialItems;writing.materialRequest=()=>({project:paper,ids:[],scopes:[materialItems[1].value],evidence_scopes:[materialItems[0].value,materialItems[2].value],material_order:[{kind:'evidence_scopes',index:1},{kind:'scopes',index:1},{kind:'evidence_scopes',index:2}]});writing.consumeMaterials=()=>{};
        try {
            calls.length=0;steps=['discuss','materials','补充本次要求','加入当前聊天'];goal='只分析变化';await start();
            const attached=await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
            const task=attached.split('本次任务：\n')[1].split('\n\n当前工作区：')[0];
            assert(task.includes('只分析变化'));assert(!task.includes('Sample42'));
            assert.match(attached,/材料顺序[^\n]*\n1\. evidence_scopes\[1\]\n2\. scopes\[1\]\n3\. evidence_scopes\[2\]/);
            assert.equal((attached.match(/Sample42/g)||[]).length,1);assert(!calls.some(c=>/send|submit/i.test(c[0])));
            available=[];steps=['discuss','materials','无需补充，继续','manual'];await start();
            const copiedPacket=await fs.readFile(calls.findLast(c=>c[0]==='showTextDocument')[1].uri.fsPath,'utf8');assert.match(copiedPacket,/1\. evidence_scopes\[1\]\n2\. scopes\[1\]\n3\. evidence_scopes\[2\]/);
            assert.equal((copiedPacket.match(/Sample42/g)||[]).length,1);assert(!copiedPacket.split('本次任务：\n')[1].split('\n\n当前工作区：')[0].includes('Sample42'));
            available=['chatgpt.newChat','chatgpt.addFileToThread'];calls.length=0;
            const sectionFile=path.join(paper,'chapter.tex');await fs.writeFile(sectionFile,'\\section{Methods}\nSection text.\n\\subsection{Detail}\nMore.\n','utf8');
            const oldFind=vscode.workspace.findFiles;vscode.workspace.findFiles=async()=>[{fsPath:sectionFile}];
            steps=['discuss','section','chapter.tex','\\section{Methods}','仅本级正文，不含下级章节','将章节与本次任务材料清单一起使用','无需补充，继续','加入当前聊天'];
            await start();vscode.workspace.findFiles=oldFind;
            const combined=await fs.readFile(calls.find(c=>c[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
            assert.match(combined,/1\. evidence_scopes\[1\]\n2\. scopes\[1\]\n3\. evidence_scopes\[2\]\n4\. scopes\[2\]/);
            assert(combined.includes('Methods'));assert.match(combined,/"include_subsections":false/);assert(!combined.split('本次任务：\n')[1].split('\n\n当前工作区：')[0].includes('Sample42'));
        } finally {writing.projectMaterials=oldMaterials;writing.materialRequest=oldRequest;writing.consumeMaterials=oldConsume;available=['chatgpt.newChat','chatgpt.addFileToThread'];copyChoice=undefined;}
        copied.length=0;
        vscode.window.showInformationMessage = messages;
        const configured = await fs.readFile(path.join(home, 'config.toml'), 'utf8');
        assert(configured.includes(unrelated.trim())); assert(configured.includes('[mcp_servers.texscholar]'));
        assert.equal(scans, 1, 'ordinary task handoffs must not rescan MCP clients');
        assert.deepEqual(await fs.readFile(path.join(storage, 'texscholar-mcp.py')), await fs.readFile(path.join(__dirname, 'mcp_session.py')));
        assert.deepEqual(await fs.readFile(path.join(storage, 'texscholar_mcp_io.py')), await fs.readFile(path.join(__dirname, 'review_state_io.py')));
        assert.equal(require('./mcp_setup').launcher, await fs.readFile(path.join(__dirname, 'mcp_launcher.py'), 'utf8'));
        assert.deepEqual(JSON.parse(await fs.readFile(path.join(storage, 'connection.json'), 'utf8')), {
            server: path.join(__dirname, 'mcp_server.py'), version: require('../package.json').version,
            registrations: path.join(storage, 'mcp-workspaces')
        });
        const target = path.join(storage, 'connection.json'), registered = await fs.readFile(target, 'utf8');
        const newerWindow = JSON.stringify({...JSON.parse(registered), version: '9.9.9'});
        await fs.writeFile(target, newerWindow, 'utf8');
        await setupMCP.register(false);
        await setupMCP.register(true);
        assert.equal(await fs.readFile(target, 'utf8'), newerWindow, 'older window must not undo the startup update');
        assert.equal(scans, 1);
        await fs.writeFile(target, registered, 'utf8');
        const runtimeFile = path.join(storage, 'mcp-runtime.json');
        await fs.writeFile(runtimeFile, JSON.stringify({pid: process.pid, version: '0.0.1', server: path.join(__dirname, 'mcp_server.py')}), 'utf8');
        copyChoice = undefined;
        assert.equal((await handlers.get('localLatex.checkMCPVersion')(false)).state, 'mismatch');
        await Promise.resolve();
        assert.equal(copied.length, 0, 'MCP recovery uses plugin buttons, not copied prompts');
        const warned = notices.length;
        await handlers.get('localLatex.checkMCPVersion')(false);
        assert.equal(notices.length, warned, 'unchanged stale process does not repeat its notice');
        desktopClient = true; copyChoice = '查看桌面端重启步骤';
        await handlers.get('localLatex.checkMCPVersion')(true); await Promise.resolve();
        assert.deepEqual(warningActions, ['查看桌面端重启步骤', '重新检查']);
        assert(notices.at(-1).includes('仅关闭 VS Code 不会重启桌面端连接'));
        desktopClient = false;

        copied.length = 0; copyChoice = undefined;
        await fs.writeFile(runtimeFile, JSON.stringify({pid: process.pid, version: require('../package.json').version, server: path.join(__dirname, 'mcp_server.py')}), 'utf8');
        assert.equal((await handlers.get('localLatex.checkMCPVersion')(false)).state, 'matched');
        if (process.platform === 'win32') {
            await fs.writeFile(runtimeFile, JSON.stringify({pid: process.pid, version: require('../package.json').version, server: path.join(__dirname, 'mcp_server.py').toUpperCase()}), 'utf8');
            assert.equal((await handlers.get('localLatex.checkMCPVersion')(false)).state, 'matched', 'Windows path case must not report a false version mismatch');
        }
        available.push('localLatex.checkReviewBeforeReload');
        const runCommand = vscode.commands.executeCommand;
        vscode.commands.executeCommand = async (...args) => {if (args[0] === 'localLatex.checkReviewBeforeReload') throw Error('审核页有未保存的候选编辑或返修批注'); return runCommand(...args);};
        calls.length = 0;
        await assert.rejects(handlers.get('localLatex.reloadForMCP')(), /未保存的候选/);
        assert.equal(calls.length, 0, 'draft protection runs before saving files or reloading');
        vscode.commands.executeCommand = runCommand;
        calls.length = 0;
        vscode.workspace.saveAll = async () => {calls.push(['saveAll']); return false;};
        await assert.rejects(handlers.get('localLatex.reloadForMCP')(), /未保存文件/);
        assert(!calls.some(c => c[0] === 'workbench.action.reloadWindow'));
        calls.length = 0;
        vscode.workspace.saveAll = async () => {calls.push(['saveAll']); return true;};
        vscode.workspace.textDocuments = [{isDirty: true}];
        await assert.rejects(handlers.get('localLatex.reloadForMCP')(), /未保存文件/);
        assert(!calls.some(c => c[0] === 'workbench.action.reloadWindow'));
        vscode.workspace.textDocuments = [];
        calls.length = 0; await handlers.get('localLatex.reloadForMCP')();
        assert(calls.findIndex(c => c[0] === 'saveAll') < calls.findIndex(c => c[0] === 'workbench.action.reloadWindow'));
        let draftDuringSave = false;
        vscode.workspace.saveAll = async () => {calls.push(['saveAll']); draftDuringSave = true; return true;};
        vscode.commands.executeCommand = async (...args) => {if (args[0] === 'localLatex.checkReviewBeforeReload' && draftDuringSave) throw Error('保存期间新增未保存批注'); return runCommand(...args);};
        calls.length = 0;
        await assert.rejects(handlers.get('localLatex.reloadForMCP')(), /保存期间新增/);
        assert(calls.some(c => c[0] === 'saveAll'));
        assert(!calls.some(c => c[0] === 'workbench.action.reloadWindow'));
        vscode.commands.executeCommand = runCommand;
        vscode.workspace.saveAll = async () => {calls.push(['saveAll']); return true;};
        calls.length = 0;
        await handlers.get('localLatex.reloadForMCP')({saveOnly: true});
        assert(calls.some(c => c[0] === 'saveAll'));
        assert(!calls.some(c => c[0] === 'workbench.action.reloadWindow'), 'full-restart preparation never closes or reloads the window');
        assert(notices.at(-1).includes('正常退出所有 VS Code 窗口'));
        state.set('aiSetupConfigured', true); calls.length = 0; notices.length = 0;
        goal = '修改回复信'; await start({goal});
        const everyday = await fs.readFile(calls.find(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
        assert(everyday.includes(goal)); assert(everyday.includes('作者决定是否接收')); assert(!everyday.includes('\n40. '));
        assert(everyday.includes('get_instructions'));
        assert(!everyday.includes('工具升级后读取同目录 source_review.py 的 --help'));
        assert.equal(await fs.readFile(path.join(home, 'config.toml'), 'utf8'), configured, 'repeat setup is idempotent');
        assert(!notices.at(-1).includes('首次连接'));
        calls.length = 0;
        const readRequest = {project: paper, scopes: [{file: 'paper.tex', quote: 'Original paper stays unchanged.'}]};
        await start({readRequest, goal: '读取当前选区', keepCurrentChat: true});
        assert(!calls.some(c => c[0] === 'chatgpt.newChat'));
        assert.equal(calls.filter(c => c[0] === 'chatgpt.addFileToThread').length, 1);
        const selected = await fs.readFile(calls.find(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
        assert(selected.includes(JSON.stringify({...readRequest, expected_plugin_version: require('../package.json').version})));
        assert(!selected.includes('\\documentclass{article}'));
        available = []; calls.length = 0; await start({goal});
        const manual=await fs.readFile(calls.find(c=>c[0]==='showTextDocument')[1].uri.fsPath,'utf8');
        assert.equal(copied.length, 0); assert(manual.includes(goal)); assert(manual.includes('作者决定是否接收'));
        assert(!calls.some(c=>c[0]==='chatgpt.addFileToThread'), 'no unavailable command or automatic sending');
        available = ['chatgpt.addFileToThread']; python = path.join(root, 'missing-python');
        await start({goal});
        const repair = await fs.readFile(calls.find(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
        assert(repair.includes('MCP 尚未连接成功')); assert(!repair.includes('\n40. '), 'connection repair does not request unrelated compiler installation');
        assert.equal(await fs.readFile(path.join(home, 'config.toml'), 'utf8'), configured, 'connection failure preserves configuration');
        calls.length = 0; python = process.env.LOCAL_LATEX_PYTHON;
        goal = '配置新电脑'; await start({setup: true, goal});
        const setup = await fs.readFile(calls.find(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
        assert(setup.includes('\n40. '), 'explicit setup retains all approved migration groups');
        assert.equal(await fs.readFile(path.join(paper, 'paper.tex'), 'utf8'), source);
        assert(!calls.some(c => /send|submit/i.test(c[0])));
    } finally {
        if (previousHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previousHome;
    }
});

test('missing compiler tools do not make a configured writing connection unavailable', async () => {
    const tools = require('./tools'), backup = require('./backup');
    const fs = require('node:fs/promises'), path = require('node:path');
    const root = await fs.mkdtemp(path.join(testRoot, 'capabilities-'));
    await fs.mkdir(path.join(root, 'mcp-workspaces'));
    await fs.writeFile(path.join(root, 'mcp-workspaces', 'test.json'), JSON.stringify({roots: [root]}), 'utf8');
    await fs.writeFile(path.join(root, 'texscholar-mcp.py'), '# test launcher', 'utf8');
    const saved = {discover: tools.discover, searchDirectories: tools.searchDirectories, findExecutable: tools.findExecutable, version: tools.version, run: backup.run};
    try {
        tools.discover = () => ({found: {pythonPath: process.env.LOCAL_LATEX_PYTHON}});
        tools.searchDirectories = () => []; tools.findExecutable = () => undefined;
        tools.version = async () => 'Python 3.14.0'; backup.run = async () => JSON.stringify({connected: true});
        const vscode = {RelativePattern: class {}, extensions: {getExtension: () => ({})},
            commands: {getCommands: async () => ['chatgpt.addFileToThread']}, workspace: {
                getConfiguration: () => ({get: () => undefined}), findFiles: async () => ['paper.tex'],
                workspaceFolders: [{uri: {scheme: 'file', fsPath: root}}]}};
        const result = await require('./ai_setup').inspectConfiguration({globalStorageUri: {fsPath: root}, workspaceState: {get: () => 'test'}}, vscode);
        assert.equal(result.ready, false);
        assert.equal(result.writingReady, true);
        assert.deepEqual(result.writingIssues, []);
        assert(result.compileIssues.some(issue => issue.includes('SyncTeX')));
    } finally {
        Object.assign(tools, {discover: saved.discover, searchDirectories: saved.searchDirectories, findExecutable: saved.findExecutable, version: saved.version});
        backup.run = saved.run;
    }
});
