'use strict';
const testRoot = require('./test_root');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path');
const {activate, confirmedRoot, structuralText} = require('./document_roles');
const {run} = require('./backup');
// This UI fixture has no VS Code extension host; exercise the real host separately.
process.env.PYTHONPATH = [path.join(__dirname, '..', 'scripts', 'test-support'), __dirname].join(path.delimiter);
const dispose = () => ({dispose() {}});

async function fixture(tex = true, withProfile = true) {
    const root = await fs.mkdtemp(path.join(testRoot, 'role-ui-'));
    const file = path.join(root, tex ? 'arbitrary.tex' : 'draft.typ');
    const text = tex ? '% !TeX program = pdflatex\n\\documentclass{article}\n\\begin{document}\nOriginal sentence.\n\\end{document}\n' : '= Typst stays unchanged\n';
    await fs.writeFile(file, text, 'utf8');
    const notices = [], calls = [], handlers = new Map();
    let changed, action = '确认并保存', modalHook, selectionHook, page;
    const uri = p => ({scheme: 'file', fsPath: p});
    const document = {isDirty: false, uri: uri(file)};
    const folder = {uri: uri(root)};
    const vscode = {ViewColumn:{One:1}, RelativePattern: class {}, workspace: {isTrusted: true, workspaceFolders: [folder], textDocuments: [document],
        getConfiguration: () => ({get: key => key === 'pythonPath' ? process.env.LOCAL_LATEX_PYTHON || 'python' : undefined}),
        getWorkspaceFolder: () => folder, findFiles: async () => tex ? [uri(file)] : [],
        createFileSystemWatcher: () => ({dispose() {}, onDidChange: f => {changed = f; return dispose();}, onDidCreate: dispose, onDidDelete: dispose}),
        onDidChangeWorkspaceFolders: dispose},
        window: {async showInformationMessage(message, ...buttons) {notices.push({message, buttons});
            if (buttons[0]?.modal) {if (modalHook) await modalHook(); return action;}
        }, showErrorMessage: message => notices.push({error: message}), showQuickPick: async () => undefined,
        createWebviewPanel() {
            let receive, disposed;
            const panel = {onDidDispose:fn=>{disposed=fn;return dispose();},dispose:()=>disposed(),webview:{onDidReceiveMessage:fn=>{receive=fn;return dispose();},set html(value){
                page=value;
                const model=JSON.parse(value.match(/<script id="role-model" type="application\/json">([\s\S]*?)<\/script>/)[1]);
                void Promise.resolve().then(async()=>{if(modalHook)await modalHook();receive(action ? {type:'save',selections:selectionHook?selectionHook(model):model.selections}:{type:'cancel'});});
            }}};
            return panel;
        }},
        commands: {registerCommand: (id, handler) => {handlers.set(id, handler); return dispose();}}};
    const execute = (...args) => {calls.push(args); return run(...args);};
    const ui = activate({subscriptions: [], ...(withProfile ? {globalStorageUri:{fsPath:path.join(root,'profile')}} : {})}, vscode, execute);
    await ui.ready;
    return {root, file, text, notices, calls, handlers, document, vscode, ui, execute,
        change: () => changed(uri(file)), set action(value) {action = value;}, set modalHook(value) {modalHook = value;}, set selectionHook(value){selectionHook=value;}, get page(){return page;}};
}

test('an open role page rejects a concurrent MCP plan without saving and releases on cancel',async()=>{
    const f=await fixture(true,true);
    f.action=undefined;
    let conflict;
    f.modalHook=async()=>{
        try {await f.ui.confirm(f.root,{});} catch(error) {conflict=error;}
    };
    await f.ui.confirm(f.root);
    assert.match(conflict.message,/已有文件角色确认正在进行/);
    assert.equal(f.calls.some(args=>args[1].includes('save')),false);
    f.modalHook=undefined;
    f.action='确认并保存';
    assert.equal((await f.ui.confirm(f.root)).saved,true);
});

test('three fixed roles save together with same-file defaults and preserve custom roots on reopen', async () => {
    const f = await fixture(true,true);
    await fs.writeFile(path.join(f.root,'reply.tex'), 'Reviewer comments.\n','utf8');
    await fs.writeFile(path.join(f.root,'empty.tex'), '', 'utf8');
    f.selectionHook = model => {
        assert.deepEqual(Object.keys(model.selections),['manuscript','response','review']);
        assert.equal(model.selections.manuscript[0].root,'arbitrary.tex');
        return {manuscript:[{file:'empty.tex',root:'empty.tex'}],response:[{file:'reply.tex',root:'arbitrary.tex'}],review:[{file:'reply.tex',root:'arbitrary.tex'}]};
    };
    await f.ui.confirm(f.root);
    f.selectionHook = model => {assert.equal(model.selections.response[0].root,'arbitrary.tex');assert.equal(model.selections.manuscript[0].root,'empty.tex');return model.selections;};
    const saved = await f.ui.confirm(f.root);
    assert.deepEqual(saved.files.find(item=>item.file==='reply.tex').roles,['response','review']);
    assert.equal(await fs.readFile(f.file,'utf8'), f.text);
    assert.equal(await fs.readFile(path.join(f.root,'empty.tex'),'utf8'), '');
    f.selectionHook = model => ({...model.selections,response:[{file:'../escape.tex',root:null}]});
    await assert.rejects(f.ui.confirm(f.root), /项目内/);
});

test('MCP file-role changes require explicit confirmation before persistence',async()=>{
    const f=await fixture(true,true),saved=[];
    f.selectionHook=model=>model.selections;
    const data=await require('./document_roles').call(f.vscode,f.root,'scan',undefined,f.execute,path.join(f.root,'profile'));
    const spec={owner:data.owner||'arbitrary.tex',previous_owner:data.owner,previous_files:data.files,owner_sha256:require('node:crypto').createHash('sha256').update(await fs.readFile(path.join(f.root,data.owner||'arbitrary.tex'))).digest('hex'),structure:data.structure,files:data.suggested.map(({file,roles,root})=>({root,roles,file})),revision:data.revision};
    f.vscode.window.showWarningMessage=async()=> '确认保存';
    const result=await f.ui.confirm(f.root,spec,async value=>{saved.push(value);return {saved:true};});
    assert.equal(result.saved,true);assert.equal(saved.length,1);
    f.vscode.window.showWarningMessage=async()=>undefined;
    const cancelled=await f.ui.confirm(f.root,spec,async value=>{saved.push(value);return {saved:true};});
    assert.equal(cancelled.status,'cancelled');assert.equal(saved.length,1);
    assert.equal(await fs.readFile(f.file,'utf8'),f.text);
});

test('source comments cannot replace project role registration', async () => {
    const f=await fixture(true,true);
    const storage=path.join(f.root,'profile');
    const scan=()=>require('./document_roles').call(f.vscode,f.root,'scan',undefined,f.execute,storage);
    const {structure}=await scan();
    const files=[{file:'arbitrary.tex',roles:['manuscript'],root:'arbitrary.tex'}];
    const text='% CODEX-FILE-ROLES-BEGIN\n% '+JSON.stringify({schema:1,structure,files})+'\n% CODEX-FILE-ROLES-END\n'+f.text;
    await fs.writeFile(f.file,text,'utf8');
    await fs.writeFile(path.join(f.root,'second.tex'),'Extra text.\n','utf8');
    assert.equal((await scan()).status,'unconfirmed');
    assert.equal(await fs.readFile(f.file,'utf8'),text);
});

test('confirmation stores roles in profile without injecting source comments', async () => {
    const f = await fixture(true, true);
    await f.ui.confirm(f.root);
    assert.equal(await fs.readFile(f.file, 'utf8'), f.text);
    const data = await require('./document_roles').call(f.vscode, f.root, 'scan', undefined, f.execute, path.join(f.root,'profile'));
    assert.equal(data.authority, 'paper');
    assert.equal(data.status, 'confirmed');
    assert.equal(await confirmedRoot(f.vscode, f.root, f.file, f.execute, path.join(f.root,'profile')), f.file);
});

test('first confirmation persists project roles; only structural changes request confirmation again', async () => {
    const f = await fixture();
    assert.equal(f.notices.length, 1);
    assert.equal(await fs.readFile(f.file, 'utf8'), f.text, 'startup only proposes roles');
    assert.equal(f.calls.length, 1);
    await f.ui.confirm(f.root);
    const saved = await fs.readFile(f.file, 'utf8');
    assert.equal(saved, f.text);
    assert(!saved.includes('CODEX-REVIEW-DATA'));
    assert(!saved.includes('CODEX-REVIEW-STATE-BEGIN'));
    assert.equal(await confirmedRoot(f.vscode, f.root, f.file, f.execute, path.join(f.root,'profile')), f.file);
    await f.change();
    const count = f.calls.length, notices = f.notices.length;
    await fs.writeFile(f.file, saved.replace('Original sentence.', 'Revised sentence.'), 'utf8');
    await f.change();
    assert.equal(f.calls.length, count, 'ordinary prose does not invoke another full role scan');
    assert.equal(f.notices.length, notices);
    await fs.writeFile(f.file, saved + '\n\\input{new-section}\n', 'utf8');
    await f.change();
    assert(f.notices.at(-1).message.includes('需要重新确认'));
    await assert.rejects(confirmedRoot(f.vscode, f.root, f.file, f.execute, path.join(f.root,'profile')), /文件或编译关系已变化/);
    const before = f.notices.length;
    await f.change();
    assert.equal(f.notices.length, before, 'identical change is not announced twice');
    assert.equal((await fs.readdir(f.root)).some(n => n.endsWith('.md')), false);
});

test('cancel, dirty author buffers and stale confirmation never overwrite source', async () => {
    const f = await fixture(); f.action = undefined;
    await f.ui.confirm(f.root);
    assert.equal(await fs.readFile(f.file, 'utf8'), f.text);
    assert.deepEqual(await fs.readdir(f.root), ['arbitrary.tex']);
    f.document.isDirty = true;
    await assert.rejects(f.ui.confirm(f.root), /请先保存/);
    f.document.isDirty = false; f.action = '确认并保存';
    f.modalHook = () => fs.writeFile(f.file, f.text + '\\input{added}\n', 'utf8');
    await assert.rejects(f.ui.confirm(f.root), /文件或编译关系变化/);
    assert.equal(await fs.readFile(f.file, 'utf8'), f.text + '\\input{added}\n');
});

test('Typst/code-only and untrusted projects are not scanned or written', async () => {
    const f = await fixture(false);
    assert.deepEqual(f.calls, []); assert.deepEqual(f.notices, []);
    assert.equal(await fs.readFile(f.file, 'utf8'), f.text);
    f.vscode.workspace.isTrusted = false;
    await assert.rejects(f.ui.confirm(f.root), /先信任/);
    assert.deepEqual(f.calls, []);
});

test('the event key ignores review ledgers but detects includes, classes, root directives and role-map edits', () => {
    const source = '\\documentclass{article}\n\\input{part}\n% !TeX root = paper.tex\nText.';
    assert.equal(structuralText(source), structuralText('% CODEX-REVIEW-STATE-BEGIN\n% CODEX-REVIEW-DATA {"text":"\\\\input{fake}"}\n% CODEX-REVIEW-STATE-END\n' + source.replace('Text.', 'Other text.')));
    for (const changed of [source.replace('article', 'letter'), source.replace('{part}', '{other}'), source.replace('paper.tex', 'other.tex'),
        '% CODEX-FILE-ROLES-BEGIN\n% {"schema":1}\n% CODEX-FILE-ROLES-END\n' + source]) assert.notEqual(structuralText(source), structuralText(changed));
});
