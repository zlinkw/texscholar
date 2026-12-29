'use strict';
const testRoot = require('./test_root');
// Host boundary for the bottom ID list and the single review page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createInlineReview, markedWords, displayText, summary, deletionPreview} = require('./inline_review');
const disposable = () => ({dispose() {}});
const fileWatcher = () => ({dispose() {}, onDidChange: disposable, onDidCreate: disposable, onDidDelete: disposable});
// Wait for real fixture reads instead of spinning through the checks while Windows
// is still servicing the first read. Test-controlled gates stay outside this hook.
const fixtureReads = new Set();
const readFile = fs.promises.readFile;
test.before(() => {
    fs.promises.readFile = async function (...args) {
        const read = readFile.apply(this, args);
        fixtureReads.add(read);
        try {return await read;} finally {fixtureReads.delete(read);}
    };
});
test.after(() => {fs.promises.readFile = readFile;});
async function waitUntil(predicate) {
    for(let i=0;i<1000 && !predicate();i++) {
        if (fixtureReads.size) await Promise.allSettled([...fixtureReads]);
        else await new Promise(resolve=>setImmediate(resolve));
    }
    assert(predicate());
}
const {view, locateDisplay} = require('./review_positions');
test('whole lines include only their own line ending and keep Unicode block offsets', () => {
    const {blockRange} = require('./review_positions');
    for (const newline of ['\n','\r\n']) {
        const text = '😀' + newline + '甲😀' + newline + newline + '末';
        const start = text.indexOf('甲'), next = start + 3 + newline.length;
        const expected = {start:start - 1, end:next - 2};
        assert.deepEqual(blockRange(text,start,start+3,'paragraph'),expected);
        assert.deepEqual(blockRange(text,start,next,'paragraph'),expected);
        assert.throws(()=>blockRange(text,start,start+1,'paragraph'),/行尾/);
        assert.throws(()=>blockRange(text,start+1,next,'paragraph'),/行首/);
        assert.throws(()=>blockRange(text,start,start,'paragraph'),/完整行/);
        assert.deepEqual(blockRange(text,next,next,'slot'),{start:expected.end,end:expected.end});
        assert.equal(blockRange(text,text.length-1,text.length,'paragraph').end,Array.from(text).length);
    }
});

test('mapRange tracks edits before and inside a block and rejects boundary crossings', () => {
    const {mapRange} = require('./review_positions');
    assert.deepEqual(mapRange(10, 20, [{rangeOffset:0,rangeLength:0,text:'xx'}, {rangeOffset:12,rangeLength:2,text:'long'}]), {start:12,end:24});
    assert.equal(mapRange(10, 20, [{rangeOffset:8,rangeLength:4,text:'cross'}]), undefined);
    assert.deepEqual(mapRange(10, 10, [{rangeOffset:10,rangeLength:0,text:'insert'}]), {start:10,end:16});
});

test('saved editor changes expose Unicode block positions through the host witness', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false}); await f.ui.ready;
    const base=f.original, start=base.indexOf('First'), end=base.length;
    const hash=text=>require('node:crypto').createHash('sha256').update(text,'utf8').digest('hex');
    f.cardsTransform=packet=>({...packet,sha256:hash('{}'),source_mirrors:{'paper.tex':base},rounds:[{files:['paper.tex']}],blocks:{b:{external:true,file:'paper.tex',kind:'paragraph',locator:{source:hash(base),start:Array.from(base.slice(0,start)).length,end:Array.from(base).length}}}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const prefix='% 作者😀\n'; f.document.isDirty=true; f.value=prefix+f.value;
    await f.edited([{rangeOffset:0,rangeLength:0,text:prefix}]);
    const at=f.value.indexOf('Second');f.value=f.value.slice(0,at)+'Manual'+f.value.slice(at+6);
    await f.edited([{rangeOffset:at,rangeLength:6,text:'Manual'}]);
    assert.equal(f.data.source.text,base);
    let resolve;const synced=new Promise(r=>resolve=r);
    f.syncHook=async(_,input)=>{resolve(input);return {changed:false,items:[],conflicts:[]};};
    fs.writeFileSync(f.file,f.value,'utf8'); f.document.isDirty=false;
    await f.edited([]); await f.saved();t.mock.timers.tick(0);
    const witness=await require('./plugin_control').execute(f.vscode,f.context,f.root,{action:'review',method:'mapped_positions',file:'paper.tex'},()=>true);
    assert.equal(witness.base_revision,hash(base)); assert.equal(witness.source_revision,hash(f.value));
    assert.deepEqual(witness.blocks.b,{base:{start:Array.from(base.slice(0,start)).length,end:Array.from(base).length},
        current:{start:Array.from((prefix+base).slice(0,prefix.length+start)).length,end:Array.from(f.value).length}});
    const input=await synced;
    assert.equal(input.sources['paper.tex'],hash(f.value));
    assert.equal(input.positions,undefined);
    const operation={action:'review',method:'mapped_positions',file:'paper.tex'};
    const getWitness=()=>require('./plugin_control').execute(f.vscode,f.context,f.root,operation,()=>true);
    f.document.isDirty=true;
    assert.equal(await getWitness(),null);
    f.document.isDirty=false;
    fs.writeFileSync(f.file,f.value+'external','utf8');
    assert.equal(await getWitness(),null);
    fs.writeFileSync(f.file,f.value,'utf8');
    f.value+='missed event';
    assert.equal(await getWitness(),null);
    for(const item of f.context.subscriptions)item.dispose();
});

test('chapter index witness binds source and state, and stale state exposes structure only', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false}); await f.ui.ready;
    const hash=text=>require('node:crypto').createHash('sha256').update(text,'utf8').digest('hex');
    const entry={revision:hash(f.original),length:Array.from(f.original).length,headings:[],includes:[],blocks:{b:{signature:'proof'}}};
    f.cardsTransform=packet=>({...packet,sha256:hash('{}'),chapter_index:{'paper.tex':entry}});
    f.indexHook=()=>({'paper.tex':entry});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const get=structural_only=>require('./plugin_control').execute(f.vscode,f.context,f.root,
        {action:'review',method:'chapter_index',file:'paper.tex',structural_only},()=>true);
    assert.deepEqual((await get(false)).entry,entry);
    fs.writeFileSync(path.join(f.root,'.codex-review','state.json'),'{"changed":true}','utf8');
    assert.equal(await get(false),null);
    assert.deepEqual((await get(true)).entry.blocks,{});
    f.document.isDirty=true;assert.equal(await get(true),null);f.document.isDirty=false;
    fs.writeFileSync(f.file,f.original+' external','utf8');assert.equal(await get(true),null);
    for(const item of f.context.subscriptions)item.dispose();
});

test('chapter index reuses an unchanged packet and refreshes after a source save', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const scope={repo:f.root,owner:'.codex-review/state.json'};
    f.indexHook=()=>({});
    await f.ui.refresh(scope);
    await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('chapter-index')));
    await new Promise(resolve=>setImmediate(resolve));
    const count=()=>f.backendCalls.filter(call=>call.args.includes('chapter-index')).length;
    const initial=count();await f.ui.refresh(scope);await new Promise(resolve=>setImmediate(resolve));
    assert.equal(count(),initial);
    await f.texChanged(path.join(f.root,'.latex-build','review-diff','generated.tex'));
    assert.equal(count(),initial);
    f.value+='\nNew saved text.\n';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    await waitUntil(()=>count()>initial);
    for(const item of f.context.subscriptions)item.dispose();
});

test('editor range tracking retains duplicate identity, undo and boundary conflicts without a log',()=>{
    const {trackChanges,mapRange}=require('./review_positions');
    const text='Same.\nSame.\n';let tracker={base:text,text,blocks:{a:{start:0,end:6},b:{start:6,end:12}}};
    tracker=trackChanges(tracker,'New.\nSame.\n',[{rangeOffset:0,rangeLength:5,text:'New.'}]);
    assert.deepEqual(tracker.blocks,{a:{start:0,end:5},b:{start:5,end:11}});
    tracker=trackChanges(tracker,text,[{rangeOffset:0,rangeLength:4,text:'Same.'}]);
    assert.deepEqual(tracker.blocks,{a:{start:0,end:6},b:{start:6,end:12}});
    assert.equal(mapRange(4,8,[{rangeOffset:2,rangeLength:10,text:'replacement'}]),undefined);
    assert.equal(trackChanges(tracker,'missed event',[]),undefined);
    assert.deepEqual(Object.keys(tracker).sort(),['base','blocks','text']);
});

test('uncertain batch reconciliation requires exact session, version and chosen option', () => {
    const {reconcileBatch} = require('./inline_review');
    const attempt={repo:'/paper',owner:'state',session:'round',items:['1','2','3','4','5'].map(id=>({id,version:'v1',option:'B'}))};
    const state={session:'round',edits:{
        '1':{status:'accepted',versions:['v1'],accepted_option:'B'},
        '2':{status:'pending',versions:['v1']},
        '3':{status:'accepted',versions:[],accepted_fact:{version:'v1',option:'B'}},
        '4':{status:'accepted',versions:['v1'],accepted_option:'A'},
        '5':{status:'accepted',versions:[]}
    }};
    const results=(scope,s)=>reconcileBatch(attempt,scope,s).map(row=>row.result);
    const scope={repo:'/paper',owner:'state'};
    assert.deepEqual(results(scope,state),['该版本及方案已接收','仍待审','该版本及方案已接收','证据不足','证据不足']);
    for (const [s,t] of [[{...scope,repo:'/other'},state],[scope,{...state,session:'next'}],[scope,{...state,interrupted:true}]])
        assert(results(s,t).every(value=>value==='证据不足'));
    assert.equal(results(scope,{...state,edits:{'2':{status:'pending',versions:['v2']}}})[1],'证据不足');
});

test('one PDF queue coalesces pending document updates and preserves running work and errors', async () => {
    const text = fs.readFileSync(require.resolve('./inline_review'), 'utf8');
    const scheduler = text.slice(text.indexOf('    function schedulePDF('), text.indexOf('    async function queueAcceptedPDF('));
    const schedule = new Function('stopWarming', 'const pdfRequests = new Map(), pdfGenerations = new Map(), pdfRuns = new Map(), preparingPDF = new Map(); ' + scheduler + '; return schedulePDF;')(()=>{});
    const events = []; let release, runningCurrent;
    const running = schedule('paper', async isCurrent => {runningCurrent = isCurrent; events.push('running'); await new Promise(r => {release = r;});});
    await Promise.resolve();
    const obsolete = schedule('paper', async () => events.push('obsolete manual'));
    const latest = schedule('paper', async isCurrent => {assert(isCurrent()); events.push('latest accepted');});
    assert.equal(runningCurrent(), false, 'an older completion cannot mark the newer PDF request current');
    const other = schedule('response', async () => events.push('response'));
    release(); await Promise.all([running, obsolete, latest, other]);
    assert.deepEqual(events, ['running', 'latest accepted', 'response']);
    await assert.rejects(schedule('paper', async () => {throw Error('compile failed');}), /compile failed/);
    await schedule('paper', async () => events.push('recovered'));
    assert.equal(events.at(-1), 'recovered');
    let releaseOther;
    const held=schedule('paper',()=>new Promise(resolve=>{releaseOther=resolve;}),'project-a');
    await Promise.resolve();
    await schedule('other',async()=>events.push('other project'),'project-b');
    assert.equal(events.at(-1),'other project');releaseOther();await held;
});

function hostFixture({tex = true, state = true, sidecar = state, autoPDF = true, questionStore = false, initialMode, trimHistory, beforeFeedback, afterPDFReceipt} = {}) {
    const root = fs.mkdtempSync(path.join(testRoot, 'review-list-'));
    const file = path.join(root, tex ? 'paper.tex' : 'main.js'), owner = path.join(root, 'reply.tex');
    let value = tex ? '\\documentclass{article}\n😀 First sentence. Second sentence.' : 'const x = 1;';
    fs.writeFileSync(file, value, 'utf8');
    if (state) fs.writeFileSync(owner, '\\documentclass{article}\n', 'utf8');
    if (sidecar) {fs.mkdirSync(path.join(root,'.codex-review')); fs.writeFileSync(path.join(root,'.codex-review','state.json'),'{}','utf8');}
    const calls = [], notices = [], backendCalls = [], handlers = new Map(), packets = [], trees = [], listPackets = [], reveals = [];
    const acceptedStatus = {visible:false, show() {this.visible=true;}, hide() {this.visible=false;}, dispose() {}}, queueStatus = {show() {}, hide() {}, dispose() {}};
    let statusItems=0;
    let receive, panelDispose, panelObject, panels = 0, provider, viewReceive, fileChanged, texChanged, saveHandler, documentChanged, configurationChanged, selectionHandler, activeEditorHandler, workspaceChanged, sourceValue, cardsHook, cardsTransform, indexHook, inspectHook, pdfHook, batchPDFHook, rolesHook, manualHook, syncHook, saveSourceHook, batchHook, decideHook, revealHook, statusHook, relocationHook, finalHook, statusSession = 'batch';
    const original = value, edit = {file: path.basename(file), kind: 'manuscript', deferred: true, status: 'pending', versions: ['v1'], requests: [], questions: []};
    const start = Array.from(original.slice(0, original.indexOf('First'))).length;
    const data = {version: 'v1', edit, original: 'First sentence.', candidate: 'Better sentence.', options: [
        {label: 'A', after: 'Better sentence.', reason: 'Direct', changes: []},
        {label: 'B', after: 'Clearer sentence.', reason: 'Precise', changes: []},
        {label: 'C', after: 'Short sentence.', reason: 'Short', changes: []}],
        source_match: true, source: {text: original, start, end: start + 15, side: 'original'}, changes: [], sha256: 'fresh'};
    class Range {constructor(start, end) {Object.assign(this, {start, end});}}
    const uri = p => ({scheme: 'file', fsPath: p, with:({fragment})=>({toString:()=>`file://${p}#${fragment}`})});
    const document = {uri: uri(file), languageId: tex ? 'latex' : 'javascript', isDirty: false,
        getText: r => r ? value.slice(r.start, r.end) : value, positionAt: x => x, offsetAt: x => x};
    const editor = {document, viewColumn:2, selection: {start: 0, end: 0, isEmpty: true, isEqual(other) {return this.start === other.start && this.end === other.end;}}, setDecorations() {}, revealRange() {}};
    const pdfGroup = {tabs: [{input: {uri: uri(file)}}], viewColumn: 2};
    const vscode = {
        Range, Selection: Range, ThemeColor: class {constructor(id) {this.id = id;}}, Uri: {file: uri}, RelativePattern: class {}, ViewColumn: {One: 1, Beside: -2},
        TreeItem: class {constructor(label, collapsibleState) {Object.assign(this, {label, collapsibleState});}},
        TreeItemCollapsibleState: {None: 0, Expanded: 2}, TreeItemCheckboxState:{Unchecked:0,Checked:1},
        EventEmitter: class {event = () => disposable(); fire() {} dispose() {}},
        // Accessing native comments is a regression: old inline boxes must never be registered.
        get comments() {throw new Error('Retired native comments must not be created');},
        TextEditorRevealType: {InCenterIfOutsideViewport: 1}, ProgressLocation: {Notification: 15},
        window: {activeTextEditor: editor, visibleTextEditors: [editor], tabGroups: {all: [pdfGroup], activeTabGroup: pdfGroup}, createStatusBarItem:()=>statusItems++ ? queueStatus : acceptedStatus,
            registerWebviewViewProvider(id, supplied) {trees.push(id);supplied.resolveWebviewView({webview:{options:{},postMessage:m=>listPackets.push(m),onDidReceiveMessage:f=>{viewReceive=f;}},onDidDispose:disposable});return disposable();},
            createWebviewPanel() {panels++; return panelObject={visible: true, onDidChangeViewState: disposable, webview: {html: '', cspSource: 'vscode-webview:', asWebviewUri: uri => ({toString: () => 'vscode-resource:' + uri.fsPath}), postMessage: m => packets.push(m), onDidReceiveMessage: f => {receive = f;}}, reveal() {}, onDidDispose(f) {panelDispose=f;}, dispose() {panelDispose?.();}};},
            createTextEditorDecorationType: disposable, registerUriHandler: disposable, onDidChangeActiveTextEditor: f => {activeEditorHandler = f; return disposable();},
            onDidChangeTextEditorSelection: f => {selectionHandler = f; return disposable();},
            async showTextDocument(target, options) {calls.push(['showTextDocument', target, options]); return editor;},
            withProgress: async (_, action) => action({}, {isCancellationRequested:false,onCancellationRequested:disposable}), setStatusBarMessage: m => notices.push(m), showInformationMessage: m => notices.push(m), showOpenDialog:async()=>undefined, showQuickPick: async (choices, options) => options?.canPickMany ? choices.slice(0,1) : choices[0],
            showWarningMessage: async m => {notices.push(m);}, showErrorMessage: m => notices.push(m)},
        workspace: {isTrusted: true, workspaceFolders: [{uri: uri(root)}], textDocuments: [document],
            getWorkspaceFolder: () => ({uri: uri(root)}),
            findFiles: async () => tex ? [uri(file), ...(state ? [uri(owner)] : [])] : [],
            getConfiguration: () => ({get: (key, fallback) => key === 'translation.autoTranslate' ? false : key === 'reviewPDF.autoUpdateAfterAccept' ? autoPDF : fallback, inspect: () => ({globalValue: undefined})}),
            openTextDocument: async () => document, onDidChangeTextDocument: f=>{documentChanged=f;return disposable();}, onDidChangeWorkspaceFolders:f=>{workspaceChanged=f;return disposable();}, onDidSaveTextDocument: f => {saveHandler = f; return disposable();},
            onDidChangeConfiguration: f => {configurationChanged = f; return disposable();},
            createFileSystemWatcher: () => ({dispose() {}, onDidChange: f => {if (!texChanged) texChanged = f; fileChanged = f; return disposable();}, onDidCreate: disposable, onDidDelete: disposable})},
        commands: {registerCommand: (id, handler) => {handlers.set(id, handler); return disposable();}, getCommands: async () => ['chatgpt.addFileToThread', 'workbench.action.moveEditorToNewWindow'],
            async executeCommand(...args) {calls.push(args); if (args[0] === 'vscode.openWith') {
                const tab = {input: {uri: args[1]}, group: pdfGroup}; pdfGroup.tabs.push(tab); pdfGroup.activeTab = tab;
            }}},
    };
    const allCards = {'1': data};
    const backend = async (_, args, cwd, input, _env, onReceipt, warmSignal) => {
        backendCalls.push({args, input, cwd});
        if (args.includes('trim-history')) return JSON.stringify(trimHistory ? await trimHistory(args) : {changed:false});
        if (finalHook && args.some(x=>String(x).endsWith('paper_background.py') || String(x).endsWith('final_review.py'))) return JSON.stringify(await finalHook(args));
        if (args.includes('manual-rebase')) return JSON.stringify(await manualHook(args,input));
        if (args.includes('save-block-source')) return JSON.stringify(await saveSourceHook(args,input));
        if (args.includes('sync-saved')) return JSON.stringify(await syncHook(args,input));
        if (args.includes('reassociate-block')) return JSON.stringify(await relocationHook(args,input));
        if (args.some(x => String(x).endsWith('document_roles.py'))) return JSON.stringify(rolesHook ? await rolesHook() : {status: 'unconfirmed'});
        if (args.includes('cards')) {
            const packet = {session: 'batch', sha256: 'fresh', edits: Object.fromEntries(Object.entries(allCards).map(([id, item]) => [id, item.edit])),
                cards: Object.fromEntries(Object.entries(allCards).filter(([, item]) => ['pending', 'rework'].includes(item.edit.status))), sources: {[path.basename(file)]: sourceValue ?? value}};
            const snapshot = JSON.stringify(cardsTransform ? cardsTransform(structuredClone(packet), args, input, cwd) : packet);
            if (cardsHook) await cardsHook();
            return snapshot;
        }
        if (args.includes('chapter-index')) return JSON.stringify({session:'batch',state_revision:input.state_revision,files:indexHook ? await indexHook() : {}});
        if (args.includes('inspect')) return JSON.stringify(inspectHook ? await inspectHook(cwd,args) : allCards[args[args.indexOf('--id') + 1]]);
        if (args.includes('feedback')) {
            if (beforeFeedback) await beforeFeedback(input);
            const request={...input,id:'note-'+(edit.requests.length+1),version:input.version,status:'open'};
            edit.requests.push(request);
            const card = structuredClone(data);
            if (input.host_commit) {
                card.diff_reused = true;
                delete card.changes;
                for (const option of card.options) {
                    delete option.changes; delete option.scope; delete option.fact_changes;
                }
            }
            return JSON.stringify({card, request, owner_text: 'fixture owner'});
        }
        if (args.at(-1)==='status') {const result=JSON.stringify({session:statusSession,sha256:'fixture',edits:Object.fromEntries(Object.entries(allCards).map(([id,item])=>[id,item.edit]))}); if (statusHook) await statusHook(); return result;}
        if (args.includes('feedback-context')) {
            const ids = args.flatMap((value, i) => value === '--id' ? [args[i + 1]] : []);
            const items = [
            {id: '1', file: edit.file, version: 'v1', current_version: 'v1', original: data.original, candidate: data.candidate, options: data.options, requests: edit.requests},
            {id: '1', file: edit.file, version: 'v1', current_version: 'v1', original: data.original, candidate: data.options[1].after, options: data.options,
                requests: [{option: 'B', side: 'candidate', quote: 'Clearer', text: '同一版本另一个方案的要求'}]},
            {id: 'other', file: edit.file, version: 'v9', current_version: 'v9', original: 'Other original', candidate: 'Other candidate', requests: [{text: 'other item'}]}];
            for (let n = 2; n <= 29; n++) items.push({id:String(n), file:edit.file, version:'v1', current_version:'v1', original:`Original ${n}`, candidate:`Candidate ${n}`, requests:[{text:`Note ${n}`}]});
            return JSON.stringify({session:'batch', sha256:'fixture', current_versions:Object.fromEntries(ids.map(id => [id, id === 'other' ? 'v9' : 'v1'])),
                items: ids.length ? items.filter(item => ids.includes(item.id)) : items,
                known_feedback: [{id: '1', version: 'v1', fingerprint: 'first-receipt'}, {id: 'other', version: 'v9', fingerprint: 'other-receipt'}]});
        }
        if (args.includes('decide-batch')) {
            if(batchHook) return JSON.stringify(await batchHook(args,input,onReceipt));
            for(const item of input.items) {
                if(decideHook) await decideHook();
                const target=allCards[item.id] || data;target.edit.status='accepted';
                value=value.replace(target.original,target.options.find(o=>o.label===item.option).after);
            }
            fs.writeFileSync(file,value,'utf8');for(const card of Object.values(allCards))card.source.text=value;
            return JSON.stringify({accepted:input.items.map(i=>i.id)});
        }
        if (args.includes('review-batch')) return JSON.stringify(await batchHook(args,input));
        if (args.includes('decide')) {if (decideHook) await decideHook(); const action=args.includes('--accept')?'--accept':'--reject', target=allCards[args[args.indexOf(action)+1]] || data;
            target.edit.status = action === '--accept' ? 'accepted' : 'rejected';
            if (target.edit.status === 'accepted') value = value.replace(target.original, target.options.find(o => o.label === args[args.indexOf('--option') + 1]).after);
            return '{}';}
        if (args.some(x => String(x).endsWith('review_pdf.py'))) {
            const reply=result=>{
                if (!args.includes('--prepare')) return JSON.stringify(result);
                for (const row of Array.isArray(result)?result:[{result}]) {
                    if (row.result) row.result.output ||= path.join(root,'primary');
                }
                onReceipt(result);
                if (afterPDFReceipt) return afterPDFReceipt(args,warmSignal);
                return '[]';
            };
            if (args.includes('--batch') && batchPDFHook) return reply(await batchPDFHook(args,input));
            const fixtureResult = pdfHook && await pdfHook(args,input,warmSignal);
            if (args.includes('--warm')) {
                const id=args[args.indexOf('--id')+1];
                return JSON.stringify({reused_pdf:false,output:path.join(root,id+input[id].option)});
            }
            const directory = path.join(path.dirname(file), '.latex-build', 'review-diff');
            fs.mkdirSync(directory, {recursive:true});
            const navigation = path.join(directory, 'review.json'), pdf = path.join(directory, 'review.pdf');
            fs.writeFileSync(navigation, JSON.stringify({document: file,...fixtureResult?.navigationMetadata}), 'utf8'); fs.writeFileSync(pdf, 'viewer fixture', 'utf8');
            return reply({pdf, navigation, shown_ids: ['1'], ...fixtureResult});
        }
        throw new Error('Unexpected backend operation: ' + args.join(' '));
    };
    const storage = () => {const values = new Map(); return {get:(key,fallback)=>values.has(key) ? values.get(key) : fallback, update:async(key,value)=>{values.set(key,value);}};};
    const context = {subscriptions: [], globalStorageUri:{fsPath:path.join(testRoot,'final-review-global')}, ...(questionStore ? {workspaceState:storage(), globalState:storage()} : {})};
    if (initialMode) context.globalState.update('reviewMode',initialMode);
    if (sidecar) syncHook=async()=>({changed:false,items:[],conflicts:[]});
    const ui = createInlineReview(vscode, context, backend);
    provider=ui.listProvider;
    const reveal=ui.reviewList.reveal;
    ui.reviewList.reveal=async(item,options)=>{if(revealHook)await revealHook(item,provider);assert(provider.getParent(item));reveals.push({item,options});return reveal(item,options);};
    return {root, file, original, editor, document, vscode, context, data, edit, allCards, calls, notices, backendCalls, handlers, packets, trees, listPackets, reveals, acceptedStatus, ui,
        get value() {return value;}, set value(text) {value = text;}, set sourceValue(text) {sourceValue = text;}, set cardsHook(fn) {cardsHook = fn;}, set cardsTransform(fn) {cardsTransform = fn;}, set indexHook(fn) {indexHook = fn;}, set inspectHook(fn) {inspectHook = fn;}, set pdfHook(fn) {pdfHook = fn;}, set batchPDFHook(fn) {batchPDFHook = fn;}, set rolesHook(fn) {rolesHook = fn;}, set manualHook(fn) {manualHook = fn;}, set syncHook(fn) {syncHook = fn;}, set saveSourceHook(fn) {saveSourceHook = fn;}, set batchHook(fn) {batchHook = fn;}, set decideHook(fn) {decideHook = fn;}, set revealHook(fn) {revealHook = fn;}, set statusHook(fn) {statusHook = fn;}, set finalHook(fn) {finalHook = fn;}, set statusSession(value) {statusSession = value;},
        rows: () => provider.getChildren(), receive: m => receive(m), navigate:row=>viewReceive({type:'activate',key:require('./review_list_view').rowKey(row)}), check:items=>{for(const [row,state] of items)viewReceive({type:'check',key:require('./review_list_view').rowKey(row),checked:!!state});}, select:items=>{ui.reviewList.selection=items;for(const row of items)viewReceive({type:'check',key:require('./review_list_view').rowKey(row),checked:true});}, closePanel: () => panelDispose(), workspaceChanged:event=>workspaceChanged(event), activeEditor:editor=>{vscode.window.activeTextEditor=editor;activeEditorHandler(editor);}, set relocationHook(fn) {relocationHook=fn;},
        config: (changed = 'localLatex.reviewStyle.removedColor') => configurationChanged({affectsConfiguration: key => changed === key || changed.startsWith(key + '.')}),
        edited: changes=>documentChanged({document,contentChanges:changes}), changed: () => fileChanged(uri(path.join(root,'.codex-review','state.json'))), saved: () => saveHandler(document), savedDocument: doc => saveHandler(doc), texChanged: (changed = file) => texChanged(uri(changed)), get selectionHandler() {return selectionHandler;}, get panelObject() {return panelObject;}, get panels() {return panels;}};
}

test('startup trims finished history with the preview version before loading cards', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false,trimHistory:async args=>args.includes('--apply')?{changed:true}:{changed:true,expected_sha256:'history-version'}});
    await f.ui.ready;
    const trims=f.backendCalls.filter(call=>call.args.includes('trim-history'));
    assert.equal(trims.length,2);
    assert(!trims[0].args.includes('--apply'));
    assert(trims[1].args.includes('--apply'));
    assert.equal(trims[1].args[trims[1].args.indexOf('--expect')+1],'history-version');
    assert(f.backendCalls.indexOf(trims[1])<f.backendCalls.findIndex(call=>call.args.includes('cards')));
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    assert.equal(f.backendCalls.filter(call=>call.args.includes('trim-history')).length,2);
    f.context.subscriptions.forEach(x=>x.dispose());
});

test('review opens its empty page before any review state exists', async () => {
    const f=hostFixture({state:false,questionStore:true});await f.ui.ready;
    await f.ui.open();assert.equal(f.panels,1);
    assert.equal(fs.existsSync(path.join(f.root,'.codex-review','state.json')),false);
});

for(const state of [false,true]) for(const enabled of [false,true]) test(`final review hands off enabled requirements without a report (${state?'state':'no state'}, skill ${enabled})`,async()=>{
    const f=hostFixture({state,sidecar:state,questionStore:true});await f.ui.ready;
    const config=f.vscode.workspace.getConfiguration;
    f.vscode.workspace.getConfiguration=(...args)=>{const original=config(...args);return {...original,inspect:key=>key==='feedbackHandoffDestination'?{globalValue:'codex'}:original.inspect(key)};};
    f.vscode.window.showOpenDialog=async()=>{throw Error('unexpected file picker');};
    const openDocument=f.vscode.workspace.openTextDocument;
    f.vscode.workspace.openTextDocument=async input=>{if(input.content)throw Error('unexpected report');return openDocument(input);};
    const prefs={entries:enabled?[]:[{kind:'constraints',source:'final-review/skill-review',scope:'最终审核（停用）',text:'DISABLED SKILL RULE'}],personal_prompts:{entries:[]}};
    f.finalHook=async args=>{assert(args.some(x=>String(x).endsWith('paper_background.py')));return prefs;};
    const before=fs.readFileSync(f.file),statePath=path.join(f.root,'.codex-review','state.json'),stateBefore=state?fs.readFileSync(statePath):null;
    if(state){await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const c=f.rows()[0].children[0].reviewTarget;await f.ui.open(c);await f.receive({type:'ready',instance:'page'});}
    else {await f.ui.open();await f.receive({type:'emptyReady',instance:'page'});}
    assert.doesNotMatch(f.panelObject.webview.html,/导入最终报告|importFinalReview/);
    await f.receive({type:'finalReview',instance:'page',repo:f.root,owner:'.codex-review/state.json'});
    const attachment=f.calls.find(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath;
    assert(!attachment.startsWith(f.root));
    const request=fs.readFileSync(attachment,'utf8');
    assert.match(request,/占位、缺漏/);assert.match(request,/新一轮批注/);assert.match(request,/不要把 AI 意见写成作者留言/);
    assert.match(request,/不调用外部服务或上传论文材料，不自动编译/);
    if(enabled){assert.match(request,/逐条对照最新已保存正文及回复/);assert.match(request,/无法读取时说明具体缺项/);}
    else {assert.doesNotMatch(request,/DISABLED SKILL RULE|逐条对照最新已保存正文及回复/);}
    assert.deepEqual(fs.readFileSync(f.file),before);
    if(state)assert.deepEqual(fs.readFileSync(statePath),stateBefore);else assert(!fs.existsSync(path.dirname(statePath)));
    assert(!f.backendCalls.some(call=>call.args.some(x=>String(x).endsWith('final_review.py'))));
    f.context.subscriptions.forEach(x=>x.dispose());
});

test('review list batch commands use only exact selected review rows', async () => {
    const f=hostFixture({autoPDF:false}); await f.ui.ready;
    const tree=f.ui.reviewList, row=f.rows()[0].children[0], group=f.rows()[0];
    tree.selection=[row];
    f.batchHook=async ()=>{throw Error('decision boundary');};
    await f.handlers.get('localLatex.reviewListReject')(row);
    let call=f.backendCalls.findLast(c=>c.args.includes('review-batch'));
    assert.equal(call.input.action,'reject'); assert.deepEqual(call.input.items,[{id:'1',version:'v1'}]);
    assert.equal(call.input.session,'batch');
    const count=f.backendCalls.length;
    tree.selection=[row,group]; await f.handlers.get('localLatex.reviewListDelete')();
    assert(!f.backendCalls.slice(count).some(c=>c.args.includes('review-batch')));
    tree.selection=[row]; await f.handlers.get('localLatex.reviewListDelete')(row);
    assert(!f.backendCalls.slice(count).some(c=>c.args.includes('review-batch')), 'cancel does not write');
    f.vscode.window.showQuickPick=async choices=>choices.find(x=>x.label==='删除审核项');
    await f.handlers.get('localLatex.reviewListDelete')(row);
    call=f.backendCalls.findLast(c=>c.args.includes('review-batch'));
    assert.equal(call.input.action,'delete'); assert.deepEqual(call.input.items,[{id:'1',version:'v1'}]);
    f.edit.versions.push('v2'); const start=f.backendCalls.length;
    await f.handlers.get('localLatex.reviewListReject')(row);
    assert(!f.backendCalls.slice(start).some(c=>c.args.includes('review-batch')));
});

test('webview context menu rejects a stale rendered version before resolving the latest row', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    const old=f.rows()[0].children[0], oldKey=require('./review_list_view').rowKey(old);
    f.edit.versions.push('v2');f.data.version='v2';
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const current=f.rows()[0].children[0], currentKey=require('./review_list_view').rowKey(current);
    assert.notEqual(oldKey,currentKey);
    f.batchHook=async()=>{throw Error('decision boundary');};
    const start=f.backendCalls.length;
    await f.handlers.get('localLatex.reviewListReject')({rowKey:oldKey});
    assert(!f.backendCalls.slice(start).some(c=>c.args.includes('review-batch')));
    await f.handlers.get('localLatex.reviewListReject')({rowKey:currentKey});
    assert.deepEqual(f.backendCalls.findLast(c=>c.args.includes('review-batch')).input.items,[{id:'1',version:'v2'}]);
});

test('single acceptance reports a saved decision when the subsequent refresh fails', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    f.cardsHook=async()=>{if(f.edit.status==='accepted')throw Error('fixture refresh failed');};
    await f.receive({type:'accept',id:'1',version:'v1',option:'A',instance:'page'});
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(p=>p.includes('fixture refresh failed')));
    assert.equal(f.edit.status,'accepted');assert.match(f.value,/Better sentence/);
    assert.match(f.notices.findLast(p=>p.includes('fixture refresh failed')),/接收已保存.*勿重复接收.*fixture refresh failed/);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('PDF update and recovery remain available after a committed single decision cannot refresh', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    fs.mkdirSync(path.join(f.root,'.latex-build','review-diff'),{recursive:true});
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children.find(row=>row.reviewTarget?.id==='1').command.arguments[0];
    const navigation=path.join(f.root,'affected.json');fs.writeFileSync(navigation,JSON.stringify({document:path.join(f.root,'one.tex')}));
    await f.context.workspaceState.update('reviewPDFMeta',{[JSON.stringify([f.root,c.owner,'batch','1'])]:navigation});
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    f.cardsHook=async()=>{if(f.edit.status==='accepted')throw Error('fixture refresh failed');};
    await f.receive({type:'accept',id:'1',version:'v1',option:'A',instance:'page'});
    t.mock.timers.tick(0);
    await waitUntil(()=>f.notices.some(message=>message.includes('fixture refresh failed')));
    await f.ui.whenPDFPrepared();await f.ui.whenPDFIdle();
    assert.equal(f.backendCalls.filter(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))).length,1);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    f.cardsHook=undefined;await f.receive({type:'recoverReview',id:'1',version:'v1',instance:'page'});
    assert.equal(f.ui.records.get('2').c.version,'v2');
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('closing a project invalidates the running accepted PDF publication intent', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    fs.mkdirSync(path.join(f.root,'.latex-build','review-diff'),{recursive:true});
    await f.ui.open();await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].reviewTarget;
    const navigation=path.join(f.root,'fixture-nav.json');fs.writeFileSync(navigation,JSON.stringify({document:f.file}));
    await f.context.workspaceState.update('reviewPDFMeta',{[JSON.stringify([f.root,c.owner,'batch','1'])]:navigation});
    let release,entered;const waiting=new Promise(resolve=>{entered=resolve;});
    f.pdfHook=async args=>{const file=args[args.indexOf('--request-file')+1],token=args[args.indexOf('--request-token')+1];entered({file,token});await new Promise(resolve=>{release=resolve;});};
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'accept',id:'1',version:'v1',option:'A',instance:'page'});t.mock.timers.tick(0);
    const intent=await waiting;assert.equal(JSON.parse(fs.readFileSync(intent.file,'utf8')).token,intent.token);
    assert.equal(f.acceptedStatus.visible,true);
    f.workspaceChanged({removed:[{uri:{fsPath:f.root}}]});
    assert.equal(f.acceptedStatus.visible,false);
    try {await waitUntil(()=>fs.readFileSync(intent.file,'utf8').includes('"token":null'));}
    catch (error) {throw new Error('publication intent was not invalidated: '+JSON.stringify(f.notices),{cause:error});}
    release();await f.ui.whenPDFIdle();
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('single acceptance preserves the real precommit error without reporting a saved decision', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    f.decideHook=async()=>{throw Error('fixture write failed');};
    await f.receive({type:'accept',id:'1',version:'v1',option:'A',instance:'page'});
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(p=>p.includes('fixture write failed')));
    assert.equal(f.edit.status,'pending');assert.equal(f.value,f.original);
    assert.match(JSON.stringify(f.notices),/fixture write failed/);assert.doesNotMatch(JSON.stringify(f.notices),/接收已保存/);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('successful decisions accumulate one expandable saved summary with exact choices', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children.find(row=>row.reviewTarget?.id==='1').command.arguments[0];
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'accept',id:'1',version:'v1',option:'B',instance:'page'});
    t.mock.timers.tick(0);await waitUntil(()=>f.edit.status==='accepted');
    f.batchHook=async()=>{f.allCards['2'].edit.status='accepted';return {accepted:['2']};};
    f.ui.reviewList.selection=[f.rows()[0].children.find(row=>row.reviewTarget?.id==='2')];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    await f.handlers.get('localLatex.reviewListAccept')();
    await waitUntil(()=>f.acceptedStatus.text?.includes('2 项'));
    assert.match(f.acceptedStatus.text,/已接收 2 项/);assert(!f.notices.some(message=>/已接收并保存/.test(message)));
    const suspend=f.handlers.get('localLatex.suspendProjectReviewForReset'), reset=f.handlers.get('localLatex.resetProjectReviewMemory');
    const other=path.join(f.root,'other');
    await suspend(other);await reset(other);
    assert.equal(f.acceptedStatus.visible,true);
    let details;f.vscode.window.showQuickPick=async choices=>{details=choices;};
    await f.handlers.get('localLatex.reviewAcceptedDetails')();
    assert.deepEqual(details.map(row=>[row.label,row.description]),[['1 · B','paper.tex'],['2 · A','paper.tex']]);
    await suspend(f.root);await reset(f.root);
    assert.equal(f.acceptedStatus.visible,false);
    assert.equal(f.acceptedStatus.text,'');
    assert.equal(f.acceptedStatus.tooltip,undefined);
    details=undefined;
    await f.handlers.get('localLatex.reviewAcceptedDetails')();
    assert.equal(details,undefined,'a stale click must not open details after the reset');
    for(const item of f.context.subscriptions)item.dispose();
});

test('open all PDF entry reuses live tabs and opens only missing verified targets',async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.rolesHook=async()=>({status:'confirmed',files:[{file:'paper.tex',root:'paper.tex',roles:['manuscript']},{file:'reply.tex',root:'reply.tex',roles:['response']}]});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children[0].reviewTarget;
    await f.ui.open(row);await f.receive({type:'ready',instance:'page'});
    const dir=path.join(f.root,'.latex-build','review-diff','current');fs.mkdirSync(dir,{recursive:true});
    const files=[];for(const stem of ['paper','reply'])for(const kind of ['review','source']){
        const pdf=path.join(dir,`${stem}-${kind}.pdf`),bytes=Buffer.from('fixture '+stem+kind);fs.writeFileSync(pdf,bytes);
        fs.writeFileSync(pdf.replace(/\.pdf$/,'.json'),JSON.stringify({pdf,document:path.join(f.root,stem+'.tex'),pdf_digest:require('node:crypto').createHash('sha256').update(bytes).digest('hex')}),'utf8');files.push(pdf);
    }
    const group=f.vscode.window.tabGroups.all[0],other={viewColumn:5,tabs:[]},calls=[];group.activeTab=group.tabs[0];
    group.tabs.push(...files.slice(0,2).map(fsPath=>({input:{uri:{scheme:'file',fsPath}},group})));
    other.tabs.push(...files.slice(2).map(fsPath=>({input:{uri:{scheme:'file',fsPath}},group:other})));f.vscode.window.tabGroups.all.push(other);
    f.vscode.commands.executeCommand=async(...args)=>{calls.push(args);if(args[0]==='vscode.openWith'){
        const target=f.vscode.window.tabGroups.all.find(g=>g.viewColumn===args[3].viewColumn);
        let tab=target.tabs.find(t=>t.input.uri.fsPath===args[1].fsPath);
        if(!tab){tab={input:{uri:args[1]},group:target};target.tabs.push(tab);}target.activeTab=tab;f.vscode.window.tabGroups.activeTabGroup=target;
    }};
    const reopen=()=>f.receive({type:'reopen',instance:'page',id:row.id,version:row.version});
    await reopen();assert.deepEqual(calls.filter(c=>c[0]==='vscode.openWith').map(c=>c[1].fsPath),[files[0]]);
    assert.equal(group.tabs.filter(t=>t.input.uri.fsPath===files[0]).length,1);calls.length=0;
    await reopen();assert.equal(calls.filter(c=>c[0]==='vscode.openWith').length,0);
    f.vscode.window.showQuickPick=async choices=>{
        assert.deepEqual(choices.map(item=>item.file),[files[0],files[2]]);
        return choices[0];
    };
    await f.handlers.get('localLatex.inlineReopenPreview')();
    assert.deepEqual(calls.filter(c=>c[0]==='vscode.openWith').map(c=>c[1].fsPath),[files[0]]);
    calls.length=0;
    other.tabs.splice(0,1);await Promise.all([reopen(),reopen()]);
    assert.deepEqual(calls.filter(c=>c[0]==='vscode.openWith').map(c=>c[1].fsPath),[files[2],files[0]]);
    assert.equal(other.tabs.filter(t=>t.input.uri.fsPath===files[3]).length,1);
    fs.writeFileSync(files[0],'changed fixture');let jobs;
    f.batchPDFHook=async(_,input)=>{jobs=input.jobs;const bytes=fs.readFileSync(files[0]);const metaFile=files[0].replace(/\.pdf$/,'.json');
        const meta=JSON.parse(fs.readFileSync(metaFile,'utf8'));meta.pdf_digest=require('node:crypto').createHash('sha256').update(bytes).digest('hex');fs.writeFileSync(metaFile,JSON.stringify(meta),'utf8');
        return [{document:path.join(f.root,'paper.tex'),source_only:false,result:{pdf:files[0],navigation:metaFile}}];};
    calls.length=0;await reopen();assert.equal(jobs.length,1);assert.equal(jobs[0].source_only,false);
    assert.equal(jobs[0].document,path.join(f.root,'paper.tex'));assert.equal(calls.filter(c=>c[0]==='vscode.openWith').length,0);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('update all builds the four targets before checking their published PDFs',async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.rolesHook=async()=>({status:'confirmed',files:[{file:'paper.tex',root:'paper.tex',roles:['manuscript']},{file:'reply.tex',root:'reply.tex',roles:['response']}]});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const c=f.rows()[0].children[0].reviewTarget;
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    const dir=path.join(f.root,'.latex-build','review-diff','current');fs.mkdirSync(dir,{recursive:true});
    const files=[];for(const stem of ['paper','reply'])for(const kind of ['review','source']){
        const pdf=path.join(dir,`${stem}-${kind}.pdf`),bytes=Buffer.from('fixture '+stem+kind);fs.writeFileSync(pdf,bytes);
        fs.writeFileSync(pdf.replace(/\.pdf$/,'.json'),JSON.stringify({pdf,document:path.join(f.root,stem+'.tex'),pdf_digest:require('node:crypto').createHash('sha256').update(bytes).digest('hex')}),'utf8');files.push(pdf);
    }
    let built=false,jobs;const reads=[],promises=require('node:fs/promises'),read=promises.readFile;
    promises.readFile=async function(file,...args){if(files.includes(String(file)))reads.push(built?'after':'before');return read.call(this,file,...args);};
    try {
        f.batchPDFHook=async(_,input)=>{jobs=input.jobs;built=true;return jobs.map(job=>({document:job.document,source_only:job.source_only,result:{pdf:files.find(p=>path.basename(p)===path.basename(job.document,'.tex')+(job.source_only?'-source.pdf':'-review.pdf')),navigation:files.find(p=>path.basename(p)===path.basename(job.document,'.tex')+(job.source_only?'-source.pdf':'-review.pdf')).replace(/\.pdf$/,'.json')}}));};
        await f.receive({type:'pdf',instance:'page',id:c.id,version:c.version});
        assert.equal(jobs.length,4);assert.deepEqual(reads,['after','after','after','after']);
    } finally {promises.readFile=read;f.context.subscriptions.forEach(x=>x.dispose());}
});

test('open all waits for the first floating PDF group before opening missing targets',async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.rolesHook=async()=>({status:'confirmed',files:[{file:'paper.tex',root:'paper.tex',roles:['manuscript']},{file:'reply.tex',root:'reply.tex',roles:['response']}]});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const c=f.rows()[0].children[0].reviewTarget;
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    const dir=path.join(f.root,'.latex-build','review-diff','current');fs.mkdirSync(dir,{recursive:true});
    const files=[];for(const stem of ['paper','reply'])for(const kind of ['review','source']){
        const pdf=path.join(dir,`${stem}-${kind}.pdf`),bytes=Buffer.from('fixture '+stem+kind);fs.writeFileSync(pdf,bytes);
        fs.writeFileSync(pdf.replace(/\.pdf$/,'.json'),JSON.stringify({pdf,document:path.join(f.root,stem+'.tex'),pdf_digest:require('node:crypto').createHash('sha256').update(bytes).digest('hex')}),'utf8');files.push(pdf);
    }
    const tabs=f.vscode.window.tabGroups,main=tabs.all[0],floating={viewColumn:7,tabs:[]},listeners=[],calls=[];
    const event=fn=>{listeners.push(fn);return {dispose(){listeners.splice(listeners.indexOf(fn),1);}};};
    tabs.onDidChangeTabs=event;tabs.onDidChangeTabGroups=event;
    f.vscode.window.withProgress=async(_,action)=>action({}, {isCancellationRequested:false,onCancellationRequested:()=>({dispose(){}})});
    f.vscode.commands.executeCommand=async(...args)=>{calls.push(args);if(args[0]==='vscode.openWith'){
        const group=args[3].viewColumn===7?floating:main;let tab=group.tabs.find(t=>t.input?.uri?.fsPath===args[1].fsPath);
        if(!tab){tab={input:{uri:args[1]},group};group.tabs.push(tab);}group.activeTab=tab;tabs.activeTabGroup=group;
    }};
    const opening=f.receive({type:'reopen',instance:'page',id:c.id,version:c.version});
    await waitUntil(()=>calls.some(call=>call[0]==='workbench.action.moveEditorToNewWindow'));
    const early=calls.filter(call=>call[0]==='vscode.openWith').length;
    const tab=main.activeTab;main.tabs.splice(main.tabs.indexOf(tab),1);tab.group=floating;floating.tabs.push(tab);floating.activeTab=tab;tabs.all.push(floating);tabs.activeTabGroup=floating;
    for(const listener of [...listeners])listener({opened:[tab],closed:[],changed:[]});
    await opening;
    assert.equal(early,1);assert.deepEqual(new Set(floating.tabs.map(t=>t.input.uri.fsPath)),new Set(files));
    assert.equal(calls.filter(call=>call[0]==='workbench.action.moveEditorToNewWindow').length,1);
});

function delegated(f,operations,overrides={},authority=()=>true) {
    return require('./plugin_control').execute(f.vscode,f.context,f.root,{
        action:'review',method:'accept_options',state:'.codex-review/state.json',session:'batch',
        expected_plugin_version:require('../package.json').version,expected_sha256:'fresh',operations,apply:true,...overrides
    },authority);
}
test('delegated acceptance validates exact identities, source, unsaved edits, authority and pending status before writing',async()=>{
    const f=hostFixture({sidecar:true});await f.ui.ready;
    const row={id:'1',version:'v1',option:'B'};
    const cases=[{session:'old'},{state:'reply.tex'},{expected_sha256:'stale'},{expected_plugin_version:'0.0.0'},
        {operations:[]},{operations:[row,row]},...['version','id','option'].map(k=>({operations:[{...row,[k]:'*'}]}))];
    for(const overrides of cases) assert.equal((await delegated(f,[row],overrides)).status,'conflict');
    assert.equal((await delegated(f,[row],{},()=>false)).status,'conflict');
    f.document.isDirty=true;
    const dirty=await delegated(f,[row]);assert.equal(dirty.conflicts[0].id,'1');assert.match(dirty.conflicts[0].error,/未保存/);
    f.document.isDirty=false;f.data.source_match=false;
    assert.match((await delegated(f,[row])).conflicts[0].error,/锚点/);
    f.data.source_match=true;f.edit.status='accepted';
    assert.equal((await delegated(f,[row])).status,'conflict');
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,0);
    for(const item of f.context.subscriptions)item.dispose();
});
test('delegated acceptance preview is read only and unknown results cannot be replayed',async()=>{
    const f=hostFixture({sidecar:true});await f.ui.ready;
    const rows=[{id:'1',version:'v1',option:'C'}];
    let writes=0;
    f.batchHook=async(args,input)=>{
        assert.deepEqual(input.items,rows);
        assert.equal(input.preserve_feedback,true);
        if(!args.includes('--apply'))return {accepted:['1'],applied:false,expected_sha256:'fresh'};
        writes++;throw Error('lost receipt');
    };
    assert.deepEqual(await delegated(f,rows,{apply:false}),{status:'preflight',would_accept:rows});
    assert.equal(writes,0);assert.equal(f.edit.status,'pending');
    assert.equal((await delegated(f,rows)).status,'unknown');
    assert.equal((await delegated(f,rows)).status,'conflict');assert.equal(writes,1);
    for(const item of f.context.subscriptions)item.dispose();
});
test('delegated acceptance uses the GUI batch, refreshes pending records and coalesces one document PDF',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    const rows=[{id:'1',version:'v1',option:'B'},{id:'2',version:'v2',option:'C'}];
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];
    f.allCards['3']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    fs.mkdirSync(path.join(f.root,'.latex-build','review-diff'),{recursive:true});
    const nav=path.join(f.root,'nav.json');
    fs.writeFileSync(nav,JSON.stringify({document:f.file}),'utf8');
    await f.context.workspaceState.update('reviewPDFMeta',Object.fromEntries(rows.map(r=>[JSON.stringify([f.root,'.codex-review/state.json','batch',r.id]),nav])));
    f.batchHook=async(args,input)=>{
        assert.equal(args[args.indexOf('--expect')+1],'fresh');assert.deepEqual(input.items,rows);
        for(const row of rows) f.allCards[row.id].edit.status='accepted';
        return {accepted:rows.map(r=>r.id)};
    };
    const result=await delegated(f,rows);
    assert.equal(result.status,'completed',result.error);assert.deepEqual(result.accepted,rows);
    assert.deepEqual([...f.ui.records.keys()],['3']);
    assert.equal(f.ui.records.get('3').c.option,undefined);
    const builds=()=>f.backendCalls.filter(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py')));
    await waitUntil(()=>builds().length>0);
    await f.ui.whenPDFPrepared();await f.ui.whenPDFIdle();assert.equal(builds().length,1);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

for (const onlySecond of [false,true]) test(`batch refreshes the PDFs associated with ${onlySecond?'only the second item':'both documents'}`,async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    fs.mkdirSync(path.join(f.root,'.latex-build','review-diff'),{recursive:true});
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),items=rows.map(row=>row.reviewTarget);
    const nav1=path.join(f.root,'nav-one.json'),nav2=path.join(f.root,'nav-two.json');
    fs.writeFileSync(nav1,JSON.stringify({document:path.join(f.root,'one.tex')}));fs.writeFileSync(nav2,JSON.stringify({document:path.join(f.root,'two.tex')}));
    const meta={[JSON.stringify([f.root,'.codex-review/state.json','batch','2'])]:nav2};
    if(!onlySecond)meta[JSON.stringify([f.root,'.codex-review/state.json','batch','1'])]=nav1;
    await f.context.workspaceState.update('reviewPDFMeta',meta);
    // The command only queues acceptance. Observe the requested PDFs after file preflight.
    let prepared, count=0;
    const preparing=new Promise(resolve=>{prepared=resolve;});
    f.pdfHook=async()=>{if(++count===(onlySecond?1:2))prepared();};
    f.batchHook=async()=>{for(const item of items)f.allCards[item.id].edit.status='accepted';return {accepted:['1','2']};};
    f.ui.reviewList.selection=rows;f.check(f.ui.reviewList.selection.map(row=>[row,1]));await f.handlers.get('localLatex.reviewListAccept')();
    await preparing;
    await f.ui.whenPDFPrepared();await f.ui.whenPDFIdle();
    const calls=f.backendCalls.filter(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py')));
    assert.deepEqual(calls.map(call=>[path.basename(call.args[call.args.indexOf('--document')+1]),call.args[call.args.indexOf('--id')+1],call.args[call.args.indexOf('--version')+1]]).sort(),onlySecond?[['two.tex','2','v2']]:[['one.tex','1','v1'],['two.tex','2','v2']]);
    for(const item of f.context.subscriptions)item.dispose();
});

test('batch schedules both associated PDFs even when returned cards fail', async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    fs.mkdirSync(path.join(f.root,'.latex-build','review-diff'),{recursive:true});
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),meta={};
    for(const [id,document] of [['1','one.tex'],['2','two.tex']]) {
        const navigation=path.join(f.root,id+'.json');fs.writeFileSync(navigation,JSON.stringify({document:path.join(f.root,document)}));
        meta[JSON.stringify([f.root,'.codex-review/state.json','batch',id])]=navigation;
    }
    await f.context.workspaceState.update('reviewPDFMeta',meta);
    f.batchHook=async()=>{f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2'],cards_error:'fixture cards failed'};};
    f.ui.reviewList.selection=rows;f.check(f.ui.reviewList.selection.map(row=>[row,1]));await f.handlers.get('localLatex.reviewListAccept')();await waitUntil(()=>f.notices.some(message=>message.includes('fixture cards failed')));await f.ui.whenPDFPrepared();await f.ui.whenPDFIdle();
    assert.match(f.notices.findLast(message=>message.includes('fixture cards failed')),/接收已保存/);
    assert.deepEqual(f.backendCalls.filter(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))).map(call=>call.args[call.args.indexOf('--id')+1]).sort(),['1','2']);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('workbench navigation reveals the active item without changing checked items', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);f.allCards['3']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});f.check([[rows[0],true],[rows[1],true]]);
    const start=f.listPackets.length;await f.ui.workbench.show(rows[2].reviewTarget);await new Promise(r=>setImmediate(r));
    const packet=f.listPackets.slice(start).findLast(p=>p.type==='reveal');assert.equal(packet?.id,rows[2].id);
    assert.match(f.ui.reviewList.message,/已勾选 2 项/);assert.equal(f.ui.workbench.active.id,'3');
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('a hidden pending active item no longer leaves a stale list highlight',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const row=f.rows()[0].children[0].reviewTarget;await f.ui.open(row);await f.receive({type:'ready',instance:'page'});await new Promise(r=>setImmediate(r));
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});await new Promise(r=>setImmediate(r));
    assert.equal(f.rows().length,0);assert.equal(f.ui.reviewList.current,undefined);
    assert(f.listPackets.some(p=>p.type==='selection' && p.id===undefined));f.context.subscriptions.forEach(item=>item.dispose());
});

for (const command of ['reviewCheckedAccept','reviewListAccept']) test(command+' advances from a completed last row to the remaining review', async () => {
    const f=hostFixture({autoPDF:false,questionStore:true}); await f.ui.ready;
    try {
        f.allCards.a=structuredClone(f.data); f.allCards.a.edit.kind='response';
        await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
        const row=f.rows()[0].children.find(item=>item.reviewTarget?.id==='a');
        await f.ui.open(row.reviewTarget); await f.receive({type:'ready',instance:'page'});
        f.check([[row,1]]);
        await f.handlers.get('localLatex.'+command)();
        await waitUntil(()=>f.ui.workbench.active?.id==='1');
        await waitUntil(()=>f.ui.reviewList.current===f.rows()[0].children[0].id);
        assert.equal(f.packets.findLast(m=>m.type==='content').c.id,'1');
        assert.equal(f.edit.status,'pending');
        assert.equal(f.allCards.a.edit.status,'accepted');
    } finally {f.context.subscriptions.forEach(item=>item.dispose());}
});

test('multi-selection survives page reveal and passes all exact targets in one batch', async () => {
    const f=hostFixture({autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); f.allCards['2'].version='v2'; f.allCards['2'].edit.versions=['v2'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const [one,two]=f.rows()[0].children, tree=f.ui.reviewList;
    f.select([one,two]); f.batchHook=async ()=>{throw Error('decision boundary');};
    await f.ui.open(one.command.arguments[0]);
    assert.deepEqual(tree.selection,[one,two]);
    await f.handlers.get('localLatex.reviewListAccept')();
    await waitUntil(()=>f.backendCalls.some(c=>c.args.includes('decide-batch')));
    const call=f.backendCalls.findLast(c=>c.args.includes('decide-batch'));
    assert.deepEqual(call.input.items,[{id:'1',version:'v1',option:'A'},{id:'2',version:'v2',option:'A'}]);
    await f.handlers.get('localLatex.reviewListReject')(two,[one,two]);
    assert.deepEqual(f.backendCalls.findLast(c=>c.args.includes('review-batch')).input.items,[{id:'1',version:'v1'},{id:'2',version:'v2'}]);
});

test('checkboxes and explicit multi-selection retain exact targets while browsing', async () => {
    const f=hostFixture({autoPDF:false}); await f.ui.ready;
    for (const id of ['2','3','4']) {f.allCards[id]=structuredClone(f.data);f.allCards[id].version='v'+id;f.allCards[id].edit.versions=['v'+id];}
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.select([rows[0],rows[2]]);
    rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.check([[rows[1],1]]);
    rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.check([[rows[2],0]]);
    rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.navigate(rows[3]);
    assert.match(f.ui.reviewList.message,/已勾选 2 项/);
    const checkedContext=()=>f.calls.findLast(([cmd,key])=>cmd==='setContext' && key==='localLatex.hasCheckedItems')?.[2];
    assert.equal(checkedContext(),true);
    f.batchHook=async()=>{throw Error('decision boundary');};
    await f.handlers.get('localLatex.reviewCheckedAccept')(rows[3]);
    await waitUntil(()=>f.backendCalls.some(c=>c.args.includes('decide-batch')));
    assert.deepEqual(f.backendCalls.findLast(c=>c.args.includes('decide-batch')).input.items.map(item=>item.id).sort(),['1','2']);
    rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.check([[rows[0],0],[rows[1],0]]);
    assert.equal(checkedContext(),false);
    const calls=f.backendCalls.length;
    await f.handlers.get('localLatex.reviewCheckedAccept')(rows[3]);
    assert.equal(f.backendCalls.length,calls);
    for(const item of f.context.subscriptions)item.dispose();
});

test('list batch cannot accept postponed items until the author restores them', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'postpone',instance:'page',id:c.id,version:c.version});
    const row=f.rows()[0].children.find(value=>value.reviewTarget?.id==='1');
    assert.match(row.description,/已暂缓/);
    f.ui.reviewList.selection=[row];f.check(f.ui.reviewList.selection.map(row=>[row,1])); f.batchHook=async()=>{throw Error('decision boundary');};
    await f.handlers.get('localLatex.reviewListAccept')();
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));
    await f.ui.open(c); await f.receive({type:'restorePostponed',instance:'page',id:c.id,version:c.version});
    f.ui.reviewList.selection=[f.rows()[0].children.find(value=>value.reviewTarget?.id==='1')];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    await f.handlers.get('localLatex.reviewListAccept')();
    await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));
    assert(f.backendCalls.some(call=>call.args.includes('decide-batch')));
});

test('list selection opens the existing batch directory with exact unique items', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    await f.ui.open(f.ui.records.get('1').c); await f.receive({type:'ready',instance:'page'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.ui.reviewList.selection=[rows[0],rows[1],rows[0]];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    await f.handlers.get('localLatex.reviewListPrepare')();
    const packet=f.packets.findLast(p=>p.type==='selectedDirectory');
    assert.deepEqual(packet.items.map(i=>i.id),['1','2']);
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch') || call.args.includes('feedback-batch')));
});

test('list selection supersedes an older unfinished item open', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),c=rows[0].command.arguments[0];
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);let once=true;
    f.inspectHook=async()=>{if(once){once=false;started();await gate;}return f.data;};
    const opening=f.handlers.get('localLatex.reviewWorkbench')(c);await running;
    f.ui.reviewList.selection=rows;f.check(f.ui.reviewList.selection.map(row=>[row,1]));const preparing=f.handlers.get('localLatex.reviewListPrepare')();
    await preparing;release();await opening;await f.receive({type:'ready',instance:'page'});
    assert.deepEqual(f.packets.findLast(p=>p.type==='selectedDirectory')?.items.map(item=>item.id),['1','2'],JSON.stringify({notices:f.notices,packets:f.packets}));
    assert(!f.notices.some(message=>message.includes('所选项已变化')));
    for(const item of f.context.subscriptions)item.dispose();
});

test('clicking a review row keeps its highlight and opens the verified card without refreshing the project', async () => {
    const f = hostFixture();
    f.allCards['2'] = structuredClone(f.data);
    const owner = path.join(f.root,'.codex-review/state.json');
    const savedState = fs.readFileSync(owner);
    const digest = require('node:crypto').createHash('sha256').update(savedState).digest('hex');
    f.cardsTransform = packet => {
        packet.sha256 = digest;
        for (const card of Object.values(packet.cards)) card.sha256 = digest;
        return packet;
    };
    await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const [first,second] = f.rows()[0].children;
    await f.ui.workbench.show(first.reviewTarget);
    await f.receive({type:'ready',instance:'rows'});
    const execute = f.vscode.commands.executeCommand;
    f.vscode.commands.executeCommand = (name,...args) => name === 'localLatex.reviewListOpenItem'
        ? f.handlers.get(name)(...args) : execute(name,...args);
    const packetStart = f.listPackets.length, backendStart = f.backendCalls.length;
    await f.navigate(second);
    const highlights = f.listPackets.slice(packetStart).filter(p=>['rows','selection','reveal'].includes(p.type));
    assert.deepEqual([...new Set(highlights.map(p=>p.type==='rows' ? p.selected : p.id))],[second.id]);
    assert(!highlights.some(p=>p.type==='rows'),'a normal click does not redraw the tree');
    assert.equal(f.ui.workbench.active.id,'2');
    assert.deepEqual(f.backendCalls.slice(backendStart),[]);
    await f.receive({type:'dirty',instance:'rows',id:'2',version:'v1',dirty:true,noteDirty:false});
    const switching=f.navigate(first);
    await waitUntil(()=>f.packets.some(m=>m.type==='switchDraft'));
    await f.receive({type:'switchDraft',instance:'rows',token:f.packets.findLast(m=>m.type==='switchDraft').token,answer:'stay'});
    await switching;
    assert.equal(f.ui.workbench.active.id,'2','cancelling the switch leaves the loaded card active');
    assert.equal(f.ui.reviewList.selection[0].id,second.id);
});

test('reopening the active review row does not start an unrelated PDF update', async () => {
    const f=hostFixture({autoPDF:false});
    f.allCards['2']=structuredClone(f.data);
    f.vscode.extensions={getExtension:id=>id==='james-yu.latex-workshop'?{}:undefined};
    await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const [first]=f.rows()[0].children;
    await f.ui.workbench.show(first.reviewTarget);
    const start=f.backendCalls.length;
    await f.handlers.get('localLatex.reviewListOpenItem')(first.command.arguments[0]);
    assert.equal(f.ui.workbench.active.id,'1');
    assert.equal(f.backendCalls.slice(start).some(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))),false);
    assert.equal(f.calls.slice().some(call=>call[0]==='localLatex.openFloatingPDF'),false);
});

test('forgetting a project PDF index removes only that project workspace metadata', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    const keepRoot=path.join(testRoot,'another-paper');
    const ownKey=JSON.stringify([f.root,'.codex-review/state.json','batch','1']);
    const otherKey=JSON.stringify([keepRoot,'.codex-review/state.json','batch','2']);
    await f.context.workspaceState.update('reviewPDFMeta',{[ownKey]:'paper-review.json',[otherKey]:'other-review.json'});
    await f.context.workspaceState.update('reviewPDFs',[path.join(f.root,'.latex-build','review-diff','paper.pdf'),path.join(keepRoot,'.latex-build','review-diff','other.pdf')]);
    await f.handlers.get('localLatex.forgetProjectPDFIndex')(f.root);
    assert.deepEqual(f.context.workspaceState.get('reviewPDFMeta'),{[otherKey]:'other-review.json'});
    assert.deepEqual(f.context.workspaceState.get('reviewPDFs'),[path.join(keepRoot,'.latex-build','review-diff','other.pdf')]);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('palette PDF index cleanup selects a local folder, respects cancellation and defaults only for one project',async()=>{
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    const other={uri:{scheme:'file',fsPath:path.join(testRoot,'second-paper')}};
    const own=path.join(f.root,'my.pdf'),foreign=path.join(other.uri.fsPath,'their.pdf');
    const state=f.context.workspaceState;
    await state.update('reviewPDFs',[own,foreign]);
    const clear=f.handlers.get('localLatex.forgetProjectPDFIndex');
    f.vscode.workspace.workspaceFolders.push(other);
    f.vscode.window.showWorkspaceFolderPick=async()=>undefined;
    await clear();
    assert.deepEqual(state.get('reviewPDFs'),[own,foreign]);
    f.vscode.window.showWorkspaceFolderPick=async()=>other;
    await clear();
    assert.deepEqual(state.get('reviewPDFs'),[own]);
    f.vscode.workspace.workspaceFolders.pop();
    await clear();
    assert.deepEqual(state.get('reviewPDFs'),[]);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('a pending row click keeps its highlight during a concurrent refresh', async () => {
    const f = hostFixture();
    f.allCards['2'] = structuredClone(f.data);
    await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const [first,second] = f.rows()[0].children;
    await f.ui.workbench.show(first.reviewTarget);
    const execute = f.vscode.commands.executeCommand;
    f.vscode.commands.executeCommand = (name,...args) => name === 'localLatex.reviewListOpenItem'
        ? f.handlers.get(name)(...args) : execute(name,...args);
    let started, release;
    const reading = new Promise(resolve=>{started=resolve;});
    const gate = new Promise(resolve=>{release=resolve;});
    f.inspectHook = async () => {started();await gate;return f.allCards['2'];};
    const packetStart = f.listPackets.length;
    const opening = f.navigate(second);
    await reading;
    try {
        await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
        assert.equal(f.ui.workbench.active.id,'1');
        assert.equal(f.ui.reviewList.selection[0].id,second.id);
    } finally {release();await opening;}
    assert.equal(f.ui.workbench.active.id,'2');
    const highlights = f.listPackets.slice(packetStart).filter(p=>['rows','selection','reveal'].includes(p.type));
    assert.deepEqual([...new Set(highlights.map(p=>p.type==='rows' ? p.selected : p.id))],[second.id]);
});

test('question view deduplicates one review item selected under two questions', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question',autoPDF:false});
    f.edit.questions=[{id:'Q1',file:'review.txt',quote:'First question'}, {id:'Q2',file:'review.txt',quote:'Second question'}];
    await f.ui.ready; const rows=f.rows().flatMap(group=>group.children||[]).filter(row=>row.reviewTarget);
    assert.equal(rows.length,1); f.ui.reviewList.selection=rows;f.check(f.ui.reviewList.selection.map(row=>[row,1])); f.batchHook=async()=>{throw Error('decision boundary');};
    await f.handlers.get('localLatex.reviewListReject')();
    assert.deepEqual(f.backendCalls.findLast(c=>c.args.includes('review-batch')).input.items,[{id:'1',version:'v1'}]);
});

test('repair actions retain the explicitly selected editor across webview focus and reject stale targets', async () => {
    const f=hostFixture(); await f.ui.ready;
    f.edit.block_id='block-1';
    const c=f.rows()[0].children[0].command.arguments[0]; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    f.editor.selection={start:f.original.indexOf('First'),end:f.original.indexOf('First')+15,
        isEqual(other){return this.start===other.start && this.end===other.end;}};
    f.activeEditor(f.editor); f.activeEditor(undefined);
    let commits=0;
    f.relocationHook=async ()=>{commits++;return {changed:false};};
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(commits,1);
    f.document.isClosed=true;
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(commits,1);
    f.document.isClosed=false;
    const group=f.vscode.window.tabGroups.all[0], tabs=group.tabs; group.tabs=[];
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(commits,1); group.tabs=tabs;
    const other={...f.editor,document:{...f.document,uri:{scheme:'file',fsPath:path.join(f.root,'..','other','paper.tex')}}};
    f.activeEditor(other); f.activeEditor(undefined);
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(commits,1);
    f.activeEditor(f.editor); f.activeEditor(undefined);
    f.relocationHook=async ()=>{f.document.version=2;return {changed:true,previous_file:'paper.tex',file:'paper.tex',ids:['1']};};
    f.vscode.window.showQuickPick=async choices=>choices[0];
    f.vscode.window.showWarningMessage=async()=>assert.fail('unexpected confirmation');
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(f.backendCalls.filter(call=>call.args.includes('reassociate-block')).length,2,'changed source cannot be committed after preview');
    f.document.version=1;
    f.relocationHook=async ()=>{f.activeEditor(other);f.activeEditor(f.editor);f.activeEditor(undefined);return {changed:true,previous_file:'paper.tex',file:'paper.tex',ids:['1']};};
    await f.receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(f.backendCalls.filter(call=>call.args.includes('reassociate-block')).length,3,'switching away and back cannot commit the old preview');
});

test('legacy state boundary preserves the immediately preceding review range', () => {
    const prefix='Original sentence.\n', state='% CODEX-REVIEW-STATE-BEGIN\n% private\n% CODEX-REVIEW-STATE-END\n';
    const text=prefix+state+'Next sentence.\n';
    const data={source:{text,start:0,end:prefix.length,side:'original'},original:prefix};
    assert.deepEqual(locateDisplay(data,view(text)),{start:0,end:prefix.length});
    const across={...data,source:{...data.source,end:text.length},original:text};
    assert.equal(locateDisplay(across,view(text)),undefined);
});

test('workbench follows selected project without mixing matching item ids', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question'});f.edit.questions=[{id:'Q1',file:'review.txt',quote:'A question'}];await f.ui.ready;const other=fs.mkdtempSync(path.join(testRoot,'other-project-'));
    fs.copyFileSync(f.file,path.join(other,'paper.tex'));fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const uri=fsPath=>({scheme:'file',fsPath}),folderA={uri:uri(f.root)},folderB={uri:uri(other)};
    f.vscode.workspace.workspaceFolders=[folderA,folderB];f.vscode.RelativePattern=class {constructor(base){this.base=base;}};
    f.vscode.workspace.findFiles=async pattern=>[uri(path.join(pattern.base,'paper.tex')),uri(path.join(pattern.base,'reply.tex'))];
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.toLowerCase().startsWith(other.toLowerCase())?folderB:folderA;
    const documentB={...f.document,uri:uri(path.join(other,'paper.tex'))},editorB={...f.editor,document:documentB};
    f.vscode.workspace.openTextDocument=async u=>u.fsPath.toLowerCase().startsWith(other.toLowerCase())?documentB:f.document;
    f.cardsTransform=(packet,args,input,cwd)=>{if(cwd===other){packet.session='other-batch';packet.cards['1'].options[0].after='Other project option';packet.cards['1'].candidate='Other project option';}return packet;};
    f.inspectHook=(cwd)=>{const data=structuredClone(f.data);if(cwd===other){data.options[0].after='Other project option';data.candidate='Other project option';}return data;};
    await f.ui.open();await f.receive({type:'ready',instance:'page'});assert.equal(f.ui.workbench.active.repo,f.root);
    await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{c:f.ui.workbench.active,drafts:{A:'unsaved'}}});
    f.vscode.window.activeTextEditor=editorB;
    const switchProject=f.ui.open();
    await waitUntil(()=>f.packets.some(m=>m.type==='switchDraft'));
    await f.receive({type:'switchDraft',instance:'page',token:f.packets.findLast(m=>m.type==='switchDraft').token,answer:'stay'});
    await switchProject;assert.equal(f.ui.workbench.active.repo,f.root);assert.equal(f.ui.records.get('1').c.repo,f.root);
    await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:false,state:{c:f.ui.workbench.active,drafts:{}}});
    f.vscode.window.activeTextEditor=editorB;await f.handlers.get('localLatex.openReviewList')();
    assert.equal(f.ui.workbench.active.repo,other);assert.equal(f.packets.findLast(m=>m.type==='content').options[0].after,'Other project option');
    const target=f.rows()[0].children[0].command.arguments[0];assert.equal(target.repo,other);
    await f.handlers.get('localLatex.reviewListOpenItem')(target);assert.equal(f.ui.workbench.active.repo,other);
    assert.equal(f.packets.findLast(m=>m.type==='content').options[0].after,'Other project option');
    f.vscode.window.activeTextEditor=f.editor;await f.ui.open();assert.equal(f.ui.workbench.active.repo,f.root);
    f.vscode.window.activeTextEditor=editorB;await f.ui.open({repo:f.root,owner:'.codex-review/state.json',id:'1',version:'v1'});assert.equal(f.ui.workbench.active.repo,f.root);
    const empty=fs.mkdtempSync(path.join(testRoot,'no-review-'));
    fs.writeFileSync(path.join(empty,'paper.tex'),'Plain manuscript.\n','utf8');fs.writeFileSync(path.join(empty,'reply.tex'),'Plain reply.\n','utf8');
    const emptyFolder={uri:uri(empty)};f.vscode.workspace.workspaceFolders.push(emptyFolder);
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.startsWith(empty)?emptyFolder:u.fsPath.startsWith(other)?folderB:folderA;
    f.vscode.window.activeTextEditor={...f.editor,document:{...f.document,uri:uri(path.join(empty,'paper.tex'))}};
    await f.ui.open();assert.equal(f.ui.records.size,0);assert.match(f.packets.findLast(m=>m.type==='unavailable').message,/尚无审核状态/);
    f.vscode.window.activeTextEditor=f.editor;await f.ui.open();assert.equal(f.ui.records.get('1').c.repo,f.root);
    await f.receive({type:'ready',instance:'page-again'});
    f.vscode.workspace.workspaceFolders=[folderB];f.workspaceChanged({removed:[folderA],added:[]});assert.equal(f.ui.records.size,0);
    assert.match(f.packets.findLast(m=>m.type==='unavailable').message,/项目已关闭/);
    const packetsBefore=f.packets.length;await f.receive({type:'ready',instance:'stale-page'});assert.equal(f.packets.length,packetsBefore);
    f.vscode.window.activeTextEditor=undefined;f.vscode.workspace.workspaceFolders=[folderB,{uri:uri(path.join(other,'another'))}];
    let picked=0;f.vscode.window.showWorkspaceFolderPick=async()=>{picked++;return undefined;};
    await f.ui.open();assert.equal(picked,1);assert.equal(f.ui.records.size,0);
});

test('reopening PDF after a project switch cannot open the other project PDF', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    const other=fs.mkdtempSync(path.join(testRoot,'other-project-'));
    fs.copyFileSync(f.file,path.join(other,'paper.tex')); fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const uri=fsPath=>({scheme:'file',fsPath}), a={uri:uri(f.root)}, b={uri:uri(other)};
    f.vscode.workspace.workspaceFolders=[a,b]; f.vscode.RelativePattern=class{constructor(base){this.base=base;}};
    f.vscode.workspace.findFiles=async p=>[uri(path.join(p.base,'paper.tex')),uri(path.join(p.base,'reply.tex'))];
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.startsWith(other)?b:a;
    const documentB={...f.document,uri:uri(path.join(other,'paper.tex'))};
    f.vscode.workspace.openTextDocument=async u=>u.fsPath.startsWith(other)?documentB:f.document;
    await f.ui.open(); await f.receive({type:'ready',instance:'page'}); await f.ui.preview(f.ui.records.get('1').c);
    f.vscode.window.activeTextEditor={...f.editor,document:documentB}; await f.handlers.get('localLatex.openReviewList')();
    const start=f.calls.length; assert.equal(f.ui.workbench.active.repo,other);
    f.vscode.window.showQuickPick=async choices=>{assert.equal(choices[0].description,'其他论文'); return undefined;};
    await f.handlers.get('localLatex.inlineReopenPreview')();
    assert(!f.calls.slice(start).some(call=>call[0]==='vscode.openWith' && call[1].fsPath.startsWith(f.root)));
    f.vscode.window.showQuickPick=async choices=>choices[0];
    await f.handlers.get('localLatex.inlineReopenPreview')();
    assert(f.calls.slice(start).some(call=>call[0]==='vscode.openWith' && call[1].fsPath.startsWith(f.root)));
});

test('reopening a PDF uses the current project when it has a saved PDF', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    await f.ui.open(); await f.receive({type:'ready',instance:'page'});
    await f.ui.preview(f.ui.records.get('1').c);
    const start=f.calls.length;
    await f.handlers.get('localLatex.inlineReopenPreview')();
    assert(f.calls.slice(start).some(call=>call[0]==='vscode.openWith' && call[1].fsPath.startsWith(f.root)));
});

test('all-PDF build cannot reopen or register an item rejected during compilation', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    f.rolesHook=async()=>({status:'confirmed',files:[{file:'paper.tex',roles:['manuscript'],root:'paper.tex'}]});
    let release,started;const gate=new Promise(resolve=>{release=resolve;}), running=new Promise(resolve=>{started=resolve;});
    f.batchPDFHook=async()=>{started();await gate;return [];};
    await f.ui.open();await f.receive({type:'ready',instance:'page'});
    const c=f.ui.records.get('1').c;
    const operation=f.receive({type:'reopen',instance:'page',repo:c.repo,owner:c.owner,id:c.id,version:c.version});
    await running;
    try {await f.ui.reject(c);} finally {release();}
    await operation;
    assert(!f.calls.some(call=>call[0]==='vscode.openWith'));
    assert.deepEqual(f.context.workspaceState.get('reviewPDFMeta',{}),{});
    assert(f.packets.some(packet=>packet.error && /变化/.test(packet.message)));
});

test('all-PDF opening stops if the author switches projects while roles are loading', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    const other=fs.mkdtempSync(path.join(testRoot,'pdf-switch-'));
    fs.copyFileSync(f.file,path.join(other,'paper.tex'));fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const uri=fsPath=>({scheme:'file',fsPath}),a={uri:uri(f.root)},b={uri:uri(other)};
    f.vscode.workspace.workspaceFolders=[a,b];f.vscode.RelativePattern=class{constructor(base){this.base=base;}};
    f.vscode.workspace.findFiles=async p=>[uri(path.join(p.base,'paper.tex')),uri(path.join(p.base,'reply.tex'))];
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.startsWith(other)?b:a;
    const documentB={...f.document,uri:uri(path.join(other,'paper.tex'))};
    f.vscode.workspace.openTextDocument=async u=>u.fsPath.startsWith(other)?documentB:f.document;
    let release,started;const gate=new Promise(resolve=>{release=resolve;}),running=new Promise(resolve=>{started=resolve;});
    f.rolesHook=async()=>{started();await gate;return {status:'confirmed',files:[{file:'paper.tex',roles:['manuscript'],root:'paper.tex'}]};};
    await f.ui.open();await f.receive({type:'ready',instance:'page'});const c=f.ui.records.get('1').c;
    const operation=f.receive({type:'reopen',instance:'page',repo:c.repo,owner:c.owner,id:c.id,version:c.version});await running;
    try {f.vscode.window.activeTextEditor={...f.editor,document:documentB};await f.handlers.get('localLatex.openReviewList')();}
    finally {release();}
    await operation;
    assert.equal(f.ui.workbench.active.repo,other);
    assert(!f.calls.some(call=>call[0]==='vscode.openWith'));
    assert(!f.backendCalls.some(call=>call.args.includes('--batch')));
});

test('page handoff uses its own project when another editor is active', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const note={id:'n',version:'v1',side:'original',start:0,end:5,quote:'First',text:'Revise',status:'open'};f.edit.requests=[note];
    await f.ui.open();await f.receive({type:'ready',instance:'page'});
    const other=fs.mkdtempSync(path.join(testRoot,'handoff-other-'));fs.copyFileSync(f.file,path.join(other,'paper.tex'));fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const uri=fsPath=>({scheme:'file',fsPath}),a={uri:uri(f.root)},b={uri:uri(other)};f.vscode.workspace.workspaceFolders=[a,b];
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.startsWith(other)?b:a;f.vscode.window.activeTextEditor={...f.editor,document:{...f.document,uri:uri(path.join(other,'paper.tex'))}};
    const before=f.backendCalls.length;await f.receive({type:'handoff',instance:'page',id:'1',version:'v1'});
    assert.equal(f.backendCalls.slice(before).find(call=>call.args.at(-1)==='status').cwd,f.root);
    const file=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath;
    assert(fs.readFileSync(file,'utf8').includes(JSON.stringify({project:f.root,state:'.codex-review/state.json',ids:['1'],include_feedback:false,expected_plugin_version:require('../package.json').version})));
});

test('saved related sources refresh stages even without pending cards', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const questions=['review.txt','review.md','review.tex'].map((file,i)=>({id:'Q'+i,file,quote:'Question '+i}));
    for(const q of questions)fs.writeFileSync(path.join(f.root,q.file),q.quote,'utf8');
    f.edit.status='accepted';f.edit.questions=questions;
    f.cardsTransform=p=>({...p,sources:{},stage_sources:Object.fromEntries([f.file,...questions.map(q=>path.join(f.root,q.file))].map(file=>[path.basename(file),fs.readFileSync(file,'utf8')])),
        question_stages:questions.map(q=>({question:q,phase:fs.readFileSync(path.join(f.root,q.file),'utf8')===q.quote?'本轮审核结束':'正文待处理',readiness:{ready:fs.readFileSync(path.join(f.root,q.file),'utf8')===q.quote,blockers:[]}}))});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});await f.ui.open();await f.receive({type:'emptyReady',instance:'phase'});
    let count=f.backendCalls.length;const unrelated=path.join(f.root,'unrelated.txt');fs.writeFileSync(unrelated,'Other','utf8');
    await f.savedDocument({...f.document,uri:{scheme:'file',fsPath:unrelated}});assert.equal(f.backendCalls.length,count);
    f.value=f.value.replace('First sentence.','Changed sentence.');fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    assert(f.backendCalls.slice(count).some(call=>call.args.includes('cards')));count=f.backendCalls.length;
    for(const q of questions){const file=path.join(f.root,q.file);fs.writeFileSync(file,'Changed '+q.quote,'utf8');
        await f.savedDocument({...f.document,uri:{scheme:'file',fsPath:file}});
        assert(f.backendCalls.slice(count).some(call=>call.args.includes('cards')));count=f.backendCalls.length;}
    assert.equal(f.packets.findLast(packet=>packet.type==='emptyContent').questions[0].phase,'正文待处理');
});

test('workbench reopens the empty review and preserves exact registered questions', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const question={id:'Q2',file:path.basename(f.file),quote:'Precise reviewer question'};
    f.edit.status='accepted';f.cardsTransform=packet=>({...packet,question_stages:[{question,phase:'可撰写回复',readiness:{ready:true,blockers:[]}}]});
    const scope={repo:f.root,owner:'.codex-review/state.json'};await f.ui.refresh(scope);await f.ui.open();await f.receive({type:'emptyReady',instance:'empty'});
    assert.equal(f.packets.findLast(m=>m.type==='emptyContent').questions[0].question.id,'Q2');
    f.closePanel();await f.ui.open();await f.receive({type:'emptyReady',instance:'reopened'});
    assert.equal(f.packets.findLast(m=>m.type==='emptyContent').questions[0].question.id,'Q2');
});

test('empty directory hides unmatched questions', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const q={id:'Q1',file:'paper.tex',quote:'First sentence.'};f.edit.status='accepted';f.edit.questions=[q];
    let reason='关联问题待核对';f.cardsTransform=p=>({...p,question_stages:[{question:q,phase:'正文待处理',readiness:{ready:false,reason,blockers:[]}}]});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    assert.equal(f.rows().length,0);
    assert(!f.rows().some(row=>row.command?.arguments?.[0]?.action==='exception'));
    reason='正文修改被拒绝';await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    assert.equal(f.rows().length,0);
});

test('question row opens the exact question in the normal review', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const q={id:'Q1',file:'paper.tex',quote:'First'};f.edit.questions=[q];
    f.cardsTransform=p=>({...p,question_stages:[{question:q,phase:'正文审核中',readiness:{ready:true,blockers:[]}}]});
    const scope={repo:f.root,owner:'.codex-review/state.json'};await f.ui.refresh(scope);
    const target={...f.rows()[0].children[0].command.arguments[0],question:q};
    await f.handlers.get('localLatex.openReviewQuestion')(target);
    await f.receive({type:'ready',instance:'candidate'});
    const packet=f.packets.findLast(m=>m.type==='content');assert.equal(packet.c.id,'1');assert.equal(packet.mode,'question');assert.equal(packet.questionPosition,JSON.stringify([q.id,q.file,q.quote]));
});

test('assistant routes shared reply through the other question prerequisite', async () => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    const q1={id:'Q1',file:'paper.tex',quote:'First sentence.'},q2={id:'Q2',file:'paper.tex',quote:'Second sentence.'};
    f.edit.status='accepted';f.edit.questions=[q1];
    f.allCards['3']={...structuredClone(f.data),edit:{...structuredClone(f.edit),status:'pending',questions:[q2]}};
    f.allCards.a={...structuredClone(f.data),edit:{...structuredClone(f.edit),kind:'response',status:'pending',questions:[q1,q2],response_readiness:{ready:false,reason:'等待正文接收或核对关联',blockers:['3'],questions:[]}}};
    f.cardsTransform=p=>({...p,question_stages:[{question:q1,phase:'回复审核中',readiness:{ready:true,blockers:[]}},{question:q2,phase:'正文审核中',readiness:{ready:false,blockers:['3']}}]});
    f.vscode.window.showQuickPick=async choices=>choices.find(x=>x.row?.question.id==='Q1');
    const task=await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root,true);
    assert(task.goal.includes('待审回复及批注准备返修'));assert(task.goal.includes('read_review_question'));assert(task.goal.includes('read_context'));assert(task.readRequest.ids.includes('a'));assert(task.preview.includes('Q1'));
    f.allCards.a.edit.response_readiness={ready:true,blockers:[]};f.allCards['3'].edit.status='accepted';
    const ready=await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root,true);assert(ready.goal.includes('待审回复及批注准备返修'));assert(ready.readRequest.ids.includes('a'));
});

test('assistant response command selects exact problem and routes blocked and update stages', async () => {
    const f=hostFixture(); await f.ui.ready;
    const q={id:'Q2',file:path.basename(f.file),quote:'Precise reviewer question'};
    f.edit.questions=[q]; let ready=false;
    f.cardsTransform = packet => ({...packet,sha256:'fixture',question_stages:[{question:q,phase:ready?'回复待更新':'正文审核中',readiness:{ready,blockers:ready?[]:['1']}}]});
    f.vscode.window.showQuickPick = async choices => choices.find(choice=>choice.row?.question.id==='Q2') || choices.find(choice=>choice.id==='codex');
    await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root);
    let attachment=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath;
    let text=fs.readFileSync(attachment,'utf8');
    assert.match(text,/准备回复候选/); assert.match(text,/每次撰写或返修先调用 read_review_question/); assert.match(text,/Precise reviewer question/); assert.match(text,/"ids":\["1"\]/);
    assert.match(text,/候选保存前按 read_context 返回的 writing_guidance/);
    f.edit.status='accepted'; ready=true;
    await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root);
    attachment=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath; text=fs.readFileSync(attachment,'utf8');
    assert.match(text,/使用新编号，保留旧已接收回复/); assert.match(text,/回复待更新/);
    const deferred=await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root,true);
    assert.match(deferred.preview,/Q2 · 回复待更新/);await deferred.verify();
    f.document.isDirty=true;await assert.rejects(deferred.verify(),/未保存/);f.document.isDirty=false;
    f.statusSession='newer';await assert.rejects(deferred.verify(),/审核状态已变化/);f.statusSession='batch';
    const count=f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length;
    f.document.isDirty=true; await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,count);assert(f.notices.some(message=>/未保存/.test(message)));
    f.document.isDirty=false;
    f.cardsTransform = packet => ({...packet,sha256:'fixture',question_stages:[{question:q,phase:'本轮审核结束',readiness:{ready:true,blockers:[]}}]});
    await f.handlers.get('localLatex.prepareResponseFromAssistant')(f.root);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,count+1);
});

test('selected earlier feedback is handed off for current-source adaptation without rebinding it', async () => {
    const f=hostFixture(); await f.ui.ready;
    const current=f.rows()[0].children[0].command.arguments[0];
    const old={id:'earlier',version:'old-generation',side:'original',start:2,end:7,quote:'First',text:'保留这条要求',status:'open'};
    const other={id:'other',version:'v1',side:'candidate',option:'B',quote:'other',text:'同项另一方案',status:'open'};
    f.edit.versions=['old-generation','v1']; f.edit.previous_feedback={requests:[old]}; f.edit.requests=[other];
    const row={id:'1',version:'v1',file:f.edit.file,kind:f.edit.kind,source:'previous_feedback',note:old};
    const before=structuredClone(f.edit);
    await f.ui.addRequests(current,[row],'batch',true);
    const file=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath;
    const text=fs.readFileSync(file,'utf8');
    assert.match(text,/此前内容，需结合现稿重新定位/); assert.match(text,/read_context/);
    assert.match(text,/旧内容，不能直接套用于新文字/); assert.match(text,/无法唯一对应时保留要求/);
    assert.match(text,/fulfillment 契约/); assert.match(text,/部分处理或需要作者、证据时如实标记/);
    assert.match(text,/不自动接收、关闭批注或覆盖现稿/); assert.match(text,/"version":"old-generation"/);
    assert(text.includes('保留这条要求')); assert(!text.includes('同项另一方案')); assert.deepEqual(f.edit,before);
    const sent=f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length;
    let observed=0; f.statusHook=()=>{if (++observed===1) f.edit.versions.push('new-generation');};
    await assert.rejects(f.ui.addRequests(current,[row],'batch',true),/候选已更新或批次已变化/);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,sent);
    assert.equal(old.version,'old-generation'); assert.equal(other.text,'同项另一方案');
    f.edit.versions=['old-generation','v1']; observed=0;
    f.statusHook=()=>{if (++observed===1) f.statusSession='new-batch';};
    await assert.rejects(f.ui.addRequests(current,[row],'batch',true),/候选已更新或批次已变化/);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,sent);
});

test('response feedback handoff carries the exact blocked question stage', async () => {
    const f=hostFixture(); await f.ui.ready;
    const q={id:'Q1',file:'review.tex',quote:'Explain this.'};
    const note={id:'n',version:'v1',side:'original',start:0,end:0,quote:'',text:'Please revise',status:'open'};
    f.edit.kind='response';f.edit.questions=[q];f.edit.requests=[note];
    f.cardsTransform=packet=>({...packet,sha256:'fixture',edits:{...packet.edits,'1':{...packet.edits['1'],response_readiness:{ready:false,reason:'等待正文',blockers:['1']}}},question_stages:[{question:q,phase:'正文审核中',readiness:{ready:false,blockers:['1']}}]});
    const row={id:'1',version:'v1',file:f.edit.file,kind:'response',source:'requests',note};
    await f.ui.addRequests({repo:f.root,owner:'.codex-review/state.json',id:'1',version:'v1'},[row],'batch');
    const file=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,text=fs.readFileSync(file,'utf8');
    assert(text.includes('Explain this.'));assert(text.includes('正文审核中'));assert(text.includes('read_review_question'));assert(text.includes('按真实正文来源和范围读取最新现稿'));assert(text.includes('区分已写入正文与待审方案'));
});

test('selected discussion and revision handoffs preserve purpose and do not write candidates', async () => {
    const f=hostFixture(); await f.ui.ready;
    const current=f.rows()[0].children[0].command.arguments[0];
    const note={id:'n',version:'v1',side:'original',start:0,end:5,quote:'First',text:'Explain the evidence',status:'open',purpose:'discussion'};
    f.edit.requests=[note]; const row={id:'1',version:'v1',file:f.edit.file,kind:f.edit.kind,source:'requests',note};
    const before=structuredClone(f.edit), count=f.backendCalls.length;
    await f.ui.addRequests(current,[row],'batch');
    let text=fs.readFileSync(f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
    assert.match(text,/意见用途：discussion/); assert.match(text,/讨论或规则诊断只在其范围内处理，不自动改写/);
    assert.match(text,/sci-paper-writing/); assert.match(text,/候选保存前按 read_context 返回的 writing_guidance/); assert.match(text,/"id":"n","version":"v1"/);
    note.purpose='revision'; await f.ui.addRequests(current,[row],'batch');
    text=fs.readFileSync(f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
    assert.match(text,/意见用途：revision/); assert.match(text,/获授权返修且确认位置后按原编号/);
    assert(!f.backendCalls.slice(count).some(call=>call.args.includes('--apply') || call.args.some(arg=>/rework|propose/.test(String(arg)))));
    assert.deepEqual({...f.edit,requests:[{...note,purpose:'discussion'}]},before);
});

test('any note hands off only current new notes and retry rereads them', async () => {
    const f=hostFixture();await f.ui.ready;
    const c=f.rows()[0].children[0].command.arguments[0];
    const notes=[
        {id:'a',version:'v1',side:'candidate',option:'A',start:0,end:2,quote:'Be',text:'同一意见',status:'open'},
        {id:'b',version:'v1',side:'candidate',option:'B',start:0,end:2,quote:'Cl',text:'同一意见',status:'open'},
        {id:'whole',version:'v1',side:'original',start:0,end:5,quote:'First',text:'整项意见',status:'open',purpose:'discussion'}
    ];
    f.edit.requests=notes;
    const heldHistory={...notes[0],id:'held-old',version:'v0',held:true,text:'旧版本暂留'};
    const addressed={...notes[0],id:'addressed',status:'addressed-pending-review',text:'已处理待审核'};
    const old={...notes[0],id:'old',version:'v0',text:'旧版本要求'};
    notes.push(heldHistory,addressed);
    f.edit.versions=['v0','v1'];
    f.edit.previous_feedback={requests:[old]};
    f.allCards['2']={...f.data,edit:{...f.edit,file:'other.tex',requests:[{...notes[0],id:'other',text:'干扰项哨兵'}]}};
    const row=note=>({id:'1',version:'v1',file:f.edit.file,kind:f.edit.kind,source:note===old?'previous_feedback':'requests',note});
    for (const selected of [notes[0],notes[1],notes[2],old]) {
        await f.ui.addRequests(c,[row(selected)],'batch');
        const text=fs.readFileSync(f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
        const request=JSON.parse(text.match(/read_feedback (\{[^\n]*?\})；/)[1]);
        assert.deepEqual(request.notes.map(n=>n.request),['a','b','whole']);
        assert.equal((text.match(/作者意见：同一意见/g)||[]).length,2);
        assert(text.includes('所选 1 项，共 3 条') && !/干扰项哨兵|旧版本|已处理待审核/.test(text));
    }
    notes.push({id:'new',version:'v1',side:'original',start:6,end:14,quote:'sentence',text:'后来新增',status:'open'});
    await f.ui.addRequests(c,null,'batch');
    const text=fs.readFileSync(f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
    assert(text.includes('所选 1 项，共 4 条') && text.includes('后来新增') && !text.includes('干扰项哨兵'));
    f.edit.requests=[heldHistory,addressed];
    const sent=f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length;
    await assert.rejects(f.ui.addRequests(c,null,'batch'),/没有.*新增批注/);
    await assert.rejects(f.ui.addRequests(c,[row(old)],'batch'),/没有.*新增批注/);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,sent);
});

test('selected question annotation handoff retains exact question identity', async () => {
    const f=hostFixture();await f.ui.ready;const current=f.rows()[0].children[0].command.arguments[0];
    const question={id:'Q1',file:'review.txt',quote:'Full reviewer question.'};
    const note={id:'n',version:'v1',side:'original',start:0,end:5,quote:'First',text:'Clarify this',status:'open',
        display_context:{kind:'question',source_side:'question',start:0,end:4,quote:'Full',question}};
    f.edit.requests=[note];const row={id:'1',version:'v1',file:f.edit.file,kind:f.edit.kind,source:'requests',note};
    await f.ui.addRequests(current,[row],'batch');
    const text=fs.readFileSync(f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath,'utf8');
    assert(text.includes(JSON.stringify(question)));assert.match(text,/审稿问题选区：Full/);
});

test('adaptation command opens the selected item and rejects changed batches', async () => {
    const f = hostFixture(); await f.ui.ready;
    f.edit.versions = ['old', 'v1'];
    f.edit.previous_feedback = {requests:[{id:'old-note',version:'old',side:'original',quote:'First',text:'旧要求',status:'open'}]};
    f.vscode.window.showQuickPick = async choices => choices[0];
    assert(require('../package.json').contributes.commands.some(c => c.command === 'localLatex.adaptOldFeedback'));
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.panels, 1);
    await f.receive({type:'ready',instance:'adapt'});
    assert(f.packets.some(p => p.type === 'openAdaptation' && p.c.id === '1' && p.c.version === 'v1' && p.session === 'batch'));
    const contentCount=f.packets.filter(p=>p.type==='content').length;
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.packets.filter(p=>p.type==='content').length,contentCount,'opening the current picker must not replace unsaved page state');
    const before = f.packets.filter(p => p.type === 'openAdaptation').length;
    let count = 0; f.statusHook = () => {if (++count === 1) f.statusSession = 'new-batch';};
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.packets.filter(p => p.type === 'openAdaptation').length, before);
    assert(f.notices.some(message => message.includes('审核状态已变化')));
});

test('adaptation command cancellation leaves the existing page unchanged', async () => {
    const f=hostFixture(); await f.ui.ready;
    const original=f.rows()[0].children[0].command.arguments[0];
    await f.ui.open(original); await f.receive({type:'ready',instance:'existing'});
    const before=structuredClone(f.edit), packets=f.packets.filter(p=>p.type==='openAdaptation').length;
    f.vscode.window.showQuickPick=async()=>undefined;
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.ui.workbench.active.id,original.id); assert.deepEqual(f.edit,before);
    assert.equal(f.packets.filter(p=>p.type==='openAdaptation').length,packets);
});

test('adaptation command uses the chosen project instead of the active editor', async () => {
    const f=hostFixture(); await f.ui.ready;
    const other=fs.mkdtempSync(path.join(testRoot,'other-paper-'));
    fs.copyFileSync(f.file,path.join(other,'paper.tex')); fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const folder={uri:{scheme:'file',fsPath:other}};
    f.vscode.workspace.workspaceFolders.push(folder);
    f.vscode.window.showWorkspaceFolderPick=async()=>folder;
    f.vscode.window.showQuickPick=async choices=>choices[0];
    f.vscode.RelativePattern=class {constructor(base){this.base=base;}};
    f.vscode.workspace.findFiles=async pattern=>[path.join(pattern.base,'paper.tex'),path.join(pattern.base,'reply.tex')].map(fsPath=>({scheme:'file',fsPath}));
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.ui.workbench.active.repo,other); assert.equal(f.ui.workbench.active.owner,'.codex-review/state.json');
    assert(f.backendCalls.some(call=>call.args.at(-1)==='status' && call.cwd===other));
    assert.equal(f.vscode.window.activeTextEditor.document.uri.fsPath,f.file);
});

test('a newer navigation cancels a queued adaptation request', async () => {
    const f = hostFixture(); await f.ui.ready;
    f.allCards['2'] = {...structuredClone(f.data), version:'v2', edit:{...structuredClone(f.edit),versions:['v2']}};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const first=f.rows()[0].children.find(item=>item.command.arguments[0].id==='1').command.arguments[0];
    const second=f.rows()[0].children.find(item=>item.command.arguments[0].id==='2').command.arguments[0];
    await f.ui.open(first); f.ui.workbench.focusAdaptation({...first,session:'batch'});
    await f.ui.open(second); await f.receive({type:'ready',instance:'newer'});
    assert.equal(f.ui.workbench.active.id,'2');
    assert(!f.packets.some(p=>p.type==='openAdaptation'));
});

test('a newer explicit navigation wins while the adaptation picker is preparing', async () => {
    const f=hostFixture(); await f.ui.ready;
    f.allCards['2']={...structuredClone(f.data),version:'v2',edit:{...structuredClone(f.edit),versions:['v2']}};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const items=f.rows()[0].children, first=items.find(item=>item.command.arguments[0].id==='1').command.arguments[0];
    const second=items.find(item=>item.command.arguments[0].id==='2').command.arguments[0];
    await f.ui.open(first); await f.receive({type:'ready',instance:'current'});
    f.vscode.window.showQuickPick=async choices=>choices.find(item=>item.id==='1');
    let count=0; f.statusHook=async()=>{if (++count===1) await f.ui.open(second);};
    await f.handlers.get('localLatex.adaptOldFeedback')();
    assert.equal(f.ui.workbench.active.id,'2');
    assert(!f.packets.some(packet=>packet.type==='openAdaptation'));
    assert(f.notices.some(message=>message.includes('审核状态已变化')));
});

test('question directory opens a cold workbench before focusing its exact item', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question'});
    f.edit.questions=[{id:'R1',file:'one.txt',quote:'first'}];
    await f.ui.ready; await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const target={...f.rows()[0].children[0].command.arguments[0],questionKey:JSON.stringify(['R1','one.txt','first'])};
    await f.handlers.get('localLatex.reviewQuestionDirectory')(target);
    assert(!f.notices.some(message=>message.includes('审核模式或批次已变化')), f.notices.join('\n'));
    assert.equal(f.panels,1);
    await f.receive({type:'ready',instance:'cold'});
    assert(f.packets.some(p=>p.type==='focusQuestion' && p.target==='1' && p.questionKey===target.questionKey));
});

test('question groups and remaining notes reopen the right question without accepting stale targets', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question'});
    const q={id:'R1',file:'one.txt',quote:'first'};
    f.edit.questions=[q]; f.edit.requests.push({id:'old',version:'v1',side:'original',quote:'First',text:'剩余批注',status:'open'});
    await f.ui.ready; await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const group=f.rows()[0], item=group.children[0], note=item.children[0];
    assert.equal(note.command.command,'localLatex.reviewListOpenNote');
    assert.equal(note.command.arguments[0].noteId,'old');
    assert.deepEqual(note.command.arguments,[{...item.command.arguments[0],noteId:'old'}]);
    const run=f.handlers.get('localLatex.reviewQuestionDirectory'),target={...item.command.arguments[0],questionKey:JSON.stringify([q.id,q.file,q.quote])};
    await run({...target,version:'stale'});
    await run({...target,session:'old'});
    await run({...target,repo:f.root+'-other'});
    await run({...target,owner:'other.tex'});
    await run({...target,questionKey:'missing'});
    assert.equal(f.panels,0); assert.equal(f.notices.length,5);
    await run({...target,id:undefined,version:undefined}); assert.equal(f.panels,1);
    await f.receive({type:'ready',instance:'group'});
    assert.deepEqual(f.packets.findLast(p=>p.type==='focusQuestion'),{type:'focusQuestion',session:'batch',questionKey:target.questionKey,target:undefined,version:undefined});
    f.closePanel();
    await run(target); assert.equal(f.panels,2);
    await f.receive({type:'ready',instance:'reopened'});
    assert.equal(f.packets.findLast(p=>p.type==='focusQuestion').target,'1');
    assert.equal(f.edit.requests[0].text,'剩余批注');
});

test('newer explicit navigation supersedes a cold directory focus before the page is ready', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question'});
    f.edit.questions=[{id:'R1',file:'q.txt',quote:'first'}];
    f.allCards['2']={...structuredClone(f.data),edit:{...structuredClone(f.edit),questions:[{id:'R2',file:'q.txt',quote:'second'}]}};
    await f.ui.ready; await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const items=f.rows()[0].children, one={...items[0].command.arguments[0],questionKey:JSON.stringify(['R1','q.txt','first'])}, two=items[1].command.arguments[0];
    await f.handlers.get('localLatex.reviewQuestionDirectory')(one);
    await f.ui.open(two);
    await f.receive({type:'ready',instance:'latest'});
    assert.equal(f.packets.findLast(p=>p.type==='content').c.id,'2');
    assert(!f.packets.some(p=>p.type==='focusQuestion' && p.target==='1'));
});

test('latest directory click wins while the page is opening', async () => {
    const f=hostFixture({questionStore:true,initialMode:'question'});
    f.edit.questions=[{id:'R1',file:'q.txt',quote:'first'}];
    f.allCards['2']={...structuredClone(f.data),edit:{...structuredClone(f.edit),questions:[{id:'R2',file:'q.txt',quote:'second'}]}};
    await f.ui.ready; await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const items=f.rows()[0].children, one={...items[0].command.arguments[0],questionKey:JSON.stringify(['R1','q.txt','first'])}, two={...items[1].command.arguments[0],questionKey:JSON.stringify(['R2','q.txt','second'])};
    const run=f.handlers.get('localLatex.reviewQuestionDirectory');
    await run(one); await run(two);
    await f.receive({type:'ready',instance:'latest-directory'});
    assert.equal(f.packets.findLast(p=>p.type==='focusQuestion').target,'2');
    assert.equal(f.packets.findLast(p=>p.type==='focusQuestion').questionKey,two.questionKey);
});

test('clicking a review note only switches review selection and never requests PDF follow', async () => {
    const f=hostFixture({autoPDF:true});
    f.edit.requests=[{id:'note-1',status:'open',version:'v1',text:'Keep this scoped.'}];
    f.allCards['2']={...structuredClone(f.data),edit:{...structuredClone(f.edit),requests:[{id:'note-2',status:'open',version:'v1',text:'Second note.'}]}};
    await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children[0],note=row.children[0];
    assert.equal(note.command.command,'localLatex.reviewListOpenNote');
    assert.equal(note.command.arguments[0].noteId,'note-1');
    await f.handlers.get(note.command.command)(note.command.arguments[0]);
    assert.equal(f.ui.workbench.active.id,'1');
    const second=f.rows()[0].children.find(item=>item.command.arguments[0].id==='2').children[0];
    await f.handlers.get(second.command.command)({...second.command.arguments[0],noteId:'closed-note'});
    assert.equal(f.ui.workbench.active.id,'1','a stale note must not change the page before reporting its error');
    assert(f.notices.some(message=>message.includes('批注已关闭')));
    await f.handlers.get(second.command.command)(second.command.arguments[0]);
    assert.equal(f.ui.workbench.active.id,'2');
    assert(!f.backendCalls.some(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))));
});

test('MCP sees an external candidate revision before the owner watcher fires',async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const {execute}=require('./plugin_control');
    const list=()=>execute(f.vscode,f.context,f.root,{action:'review',method:'list'},()=>true);
    const owner=path.join(f.root,'.codex-review','state.json');
    f.cardsTransform=packet=>({...packet,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex')});
    assert.equal((await list()).items[0].version,'v1');
    f.data.version='v2';f.edit.versions.push('v2');
    fs.writeFileSync(owner,'{"revision":2}','utf8');
    assert.equal((await list()).items[0].version,'v2');
});

test('MCP opens only an exact editor review identity without PDF follow', async () => {
    const f=hostFixture({autoPDF:true});await f.ui.ready;
    const {execute}=require('./plugin_control');
    const listed=await execute(f.vscode,f.context,f.root,{action:'review',method:'list'});
    const target={owner:listed.owner,session:listed.session,id:listed.items[0].id,version:listed.items[0].version};
    await assert.rejects(execute(f.vscode,f.context,f.root,{action:'review',method:'open',target:{...target,version:'obsolete'}}),/版本已变化/);
    const result=await execute(f.vscode,f.context,f.root,{action:'review',method:'open',target});
    assert.equal(result.status,'completed');assert.equal(f.ui.workbench.active.id,target.id);
    assert(!f.backendCalls.some(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))));
    const compiled=await execute(f.vscode,f.context,f.root,{action:'review',method:'update_pdf',target});
    assert.equal(compiled.status,'completed');assert(compiled.pdf.endsWith('.pdf'));
});

test('MCP review decisions validate exact targets without prompting and return the durable result', async () => {
    for (const method of ['accept','reject']) {
        const f=hostFixture({autoPDF:false});await f.ui.ready;
        const {execute}=require('./plugin_control');
        const listed=await execute(f.vscode,f.context,f.root,{action:'review',method:'list'});
        const target={owner:listed.owner,session:listed.session,id:listed.items[0].id,version:listed.items[0].version};
        const operation={action:'review',method,target,option:'A'};
        f.vscode.window.showWarningMessage=async()=>assert.fail('unexpected confirmation');
        await assert.rejects(execute(f.vscode,f.context,f.root,{...operation,target:{...target,version:'stale'}}),/版本/);
        assert.equal(f.edit.status,'pending');
        const saved=await execute(f.vscode,f.context,f.root,operation,()=>true);
        assert.equal(saved.decision,method==='accept'?'accepted':'rejected');
        assert.equal(f.edit.status,saved.decision);
        if(method==='accept'){
            assert.equal(f.acceptedStatus.visible,true);
            f.cardsTransform=packet=>({...packet,session:'next-batch'});
            await f.ui.refresh({repo:f.root,owner:listed.owner});
            assert.equal(f.acceptedStatus.visible,false,'a new batch must not show the old count');
        }
    }
});

test('bottom directory stays grouped by file in both modes and navigates exact shared items', async () => {
    const f = hostFixture({questionStore:true});
    const q1={id:'R1',file:'one.txt',quote:'first'}, q2={id:'R1',file:'two.txt',quote:'second'};
    f.edit.questions=[q1,q2];
    f.allCards['2']={...structuredClone(f.data),edit:{...structuredClone(f.edit),file:'reply.tex',kind:'response',questions:[q1]}};
    f.allCards['3']={...structuredClone(f.data),edit:{...structuredClone(f.edit),questions:[]}};
    f.cardsTransform=packet=>{packet.sources['reply.tex']=f.original;return packet;};
    await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'directory'});
    const qkey=JSON.stringify([q1.id,q1.file,q1.quote]);
    await f.receive({type:'reviewMode',instance:'directory',repo:c.repo,owner:c.owner,id:c.id,version:c.version,mode:'question',questionKey:qkey,viewStyle:'full'});
    const groups=f.rows();assert.equal(groups.length,2);
    assert.deepEqual(groups.flatMap(row=>row.children.map(item=>item.reviewTarget.id)).sort(),['1','2','3']);
    const second=groups.flatMap(row=>row.children).find(item=>item.reviewTarget.id==='2');
    await f.handlers.get('localLatex.reviewListOpenItem')(second.command.arguments[0]);
    assert.deepEqual(f.packets.findLast(p=>p.type==='focusQuestion'),{type:'focusQuestion',session:'batch',questionKey:qkey,target:'2',version:'v1'});
    await f.handlers.get('localLatex.reviewQuestionDirectory')({...second.command.arguments[0],questionKey:qkey,version:'old'});
    assert(f.notices.some(message=>message.includes('已变化')));
    await f.receive({type:'reviewMode',instance:'directory',repo:c.repo,owner:c.owner,id:c.id,version:c.version,mode:'paragraph',questionKey:qkey,viewStyle:'full'});
    assert(f.rows().every(row=>!row.command));
});

test('hidden compatibility commands remain registered and review aliases open the workbench', async () => {
    const f=hostFixture(); await f.ui.ready; await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];
    for (const id of ['localLatex.inlineEditCandidate','localLatex.inlineTranslate','localLatex.inlineQuestions']) {
        assert.equal(typeof f.handlers.get(id),'function');
        await f.handlers.get(id)(c);
    }
    assert.equal(f.panels,1);
    for (const id of ['localLatex.prepareReviewBlock'])
        assert.equal(typeof f.handlers.get(id),'function');
});

test('review list shortcut opens the existing panel or explains a missing paper', async () => {
    const f=hostFixture(); await f.ui.ready;
    await f.handlers.get('localLatex.openReviewList')();
    assert(f.calls.some(call=>call[0]==='texscholar.reviewList.focus'));
    const empty=hostFixture({tex:false,state:false}); await empty.ui.ready;
    await empty.handlers.get('localLatex.openReviewList')();
    assert(empty.notices.some(message=>message.includes('请先打开包含 LaTeX 文件的论文文件夹')));
    assert(!empty.calls.some(call=>call[0]==='texscholar.reviewList.focus'));
});

test('compacted closed items do not prevent the pending directory from loading its selected option', async () => {
    const f = hostFixture();
    f.allCards['2'] = {edit:{...structuredClone(f.edit), status:'accepted', versions:[]}};
    await f.ui.ready; await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const c = f.rows()[0].children[0].command.arguments[0];
    await f.ui.open({...c, option:'B'}); await f.receive({type:'ready',instance:'page'});
    const content = f.packets.findLast(packet=>packet.type==='content');
    assert(content);
    assert.deepEqual(content.directory.map(item=>item.id), ['1']);
    assert.equal(content.directory[0].option, 'B');
    f.edit.versions.push('v2'); f.data.version='v2';
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const next=f.rows()[0].children[0].command.arguments[0];
    await f.ui.open(next);
    assert.equal(f.packets.findLast(packet=>packet.type==='content').directory[0].option, 'A');
});

test('refresh reuses only exact immutable option differences and keeps fresh source metadata', async () => {
    const f=hostFixture(); await f.ui.ready;
    f.data.options.forEach((option,i)=>{option.changes=[{old_start:i,new_start:i}];option.scope={old_start:i};});
    const scope={repo:f.root,owner:'.codex-review/state.json'};await f.ui.refresh(scope);
    f.cardsTransform=(packet,args,input)=>{
        assert(args.includes('--reuse-diffs')); assert.equal(input['1'],'v1');
        packet.cards['1'].diff_reused=true;
        packet.cards['1'].options.forEach(option=>{delete option.changes;delete option.scope;});
        delete packet.cards['1'].changes;
        return packet;
    };
    await f.ui.refresh(scope);
    assert.deepEqual(f.ui.records.get('1').data.options[1].changes,[{old_start:1,new_start:1}]);
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    assert.deepEqual(f.packets.filter(m=>m.type==='content').at(-1).options[1].changes,[{old_start:1,new_start:1}]);
    f.cardsTransform=(packet)=>{packet.cards['1'].diff_reused=true;packet.cards['1'].options[0].after='unexpected';return packet;};
    await assert.rejects(f.ui.refresh(scope),/不可变候选版本/);
});

test('batch preflight reuses only immutable display data and still sends exact decision identities', async () => {
    const f = hostFixture(); await f.ui.ready;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const c = f.rows()[0].children[0].command.arguments[0];
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    f.batchHook = async () => {throw new Error('fixture stopped at decision boundary');};
    const start = f.backendCalls.length;
    await f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'B'}]});
    await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));
    const calls = f.backendCalls.slice(start), preflight = calls.find(call => call.args.includes('cards'));
    assert(preflight.args.includes('--reuse-diffs')); assert.deepEqual(preflight.input, {'1':'v1'});
    const decide = calls.find(call => call.args.includes('decide-batch'));
    assert(decide.args.includes('--saved-backup'));
    assert.deepEqual(decide.input.items, [{id:'1',version:'v1',option:'B'}]);
    assert(decide.args.includes('--expect')); assert.equal(f.edit.status,'pending');
    f.edit.versions.push('v2');
    const again = f.backendCalls.length;
    await f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'B'}]});
    assert(!f.backendCalls.slice(again).some(call => call.args.includes('decide-batch')));
    assert.equal(f.edit.status,'pending');
});

test('a durable batch receipt reaches the workbench while the card packet is still held', async () => {
    const f=hostFixture();await f.ui.ready;
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'reply.tex'))).digest('hex');
    f.data.sha256=digest;f.cardsTransform=packet=>({...packet,sha256:digest});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let release, returned;const gate=new Promise(resolve=>{release=resolve;}), done=new Promise(resolve=>{returned=resolve;});
    f.batchHook=async (_args,input,onReceipt)=>{
        f.edit.status='accepted';
        onReceipt({type:'durable',applied:true,session:'batch',base_state:digest,items:input.items,saved_sources:{}});
        await gate;returned();return {accepted:['1']};
    };
    await f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'B'}]});
    await waitUntil(()=>f.packets.some(packet=>packet.type==='batchAccepted'));
    assert.equal(f.packets.filter(packet=>packet.type==='batchAccepted').length,1);
    release();await done;await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.packets.filter(packet=>packet.type==='batchAccepted').length,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('a failed batch without a durable receipt is never announced as accepted', async () => {
    const f=hostFixture();await f.ui.ready;
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    f.batchHook=async()=>{throw Error('save failed before receipt');};
    await f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'B'}]});
    await waitUntil(()=>f.notices.some(message=>message.includes('save failed before receipt')));
    assert(!f.packets.some(packet=>packet.type==='batchAccepted'));
    assert.deepEqual(f.ui.closedPDFItems({repo:f.root,state:'reply.tex',session:'batch',versions:{1:'v1'}}),[]);
    for(const item of f.context.subscriptions)item.dispose();
});

test('a note requested after durable receipt waits for the card packet then saves', async () => {
    const f=hostFixture();await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'reply.tex'))).digest('hex');
    for(const data of Object.values(f.allCards))data.sha256=digest;
    f.cardsTransform=packet=>({...packet,sha256:digest});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget), c=rows.find(row=>row.reviewTarget.id==='2').reviewTarget;
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let release;const gate=new Promise(resolve=>{release=resolve;});
    f.batchHook=async (_args,input,onReceipt)=>{
        f.allCards['1'].edit.status='accepted';onReceipt({type:'durable',applied:true,session:'batch',base_state:digest,items:input.items});
        await gate;return {accepted:['1']};
    };
    await f.receive({type:'acceptBatch',instance:'page',id:'2',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'}]});
    await waitUntil(()=>f.packets.some(packet=>packet.type==='batchAccepted'));
    const note=f.receive({type:'note',instance:'page',id:'2',version:'v1',side:'original',text:'After receipt'});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,0);
    release();await note;
    assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,1);
    assert(f.packets.some(packet=>packet.type==='noteSaved'));
    for(const item of f.context.subscriptions)item.dispose();
});

test('batch uses owner-verified current records while retaining buffer and session guards', async () => {
    const f=hostFixture();await f.ui.ready;
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'reply.tex'))).digest('hex');
    f.data.sha256=digest;f.cardsTransform=p=>({...p,sha256:digest});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const c=f.rows()[0].children[0].command.arguments[0];
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});f.batchHook=async()=>{throw Error('stop at decision');};
    const msg={type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'B'}]};
    f.document.isDirty=true;let start=f.backendCalls.length;await f.receive(msg);let calls=f.backendCalls.slice(start);
    assert(!calls.some(x=>x.args.includes('decide-batch')));assert(f.packets.some(x=>x.error&&x.message.includes('未保存编辑')));
    f.document.isDirty=false;start=f.backendCalls.length;await f.receive({...msg,session:'old'});
    assert(!f.backendCalls.slice(start).some(x=>x.args.includes('decide-batch')));
    start=f.backendCalls.length;await f.receive(msg);await waitUntil(()=>f.backendCalls.slice(start).some(x=>x.args.includes('decide-batch')));calls=f.backendCalls.slice(start);
    assert(calls.some(x=>x.args.includes('cards')));assert.deepEqual(calls.find(x=>x.args.includes('decide-batch')).input.items,msg.items);
});

test('advance can display a pending card while its editor buffer is dirty', async () => {
    const f=hostFixture();await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];
    f.document.isDirty=true; f.value += ' Unsaved';
    await f.ui.workbench.show(c,undefined,true);
    assert.equal(f.ui.workbench.active.id,'1');
    assert.equal(f.edit.status,'pending');
});

test('related review shows pending items and excludes completed history', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    const question={id:'R1-Q1',file:'reply.tex',quote:'Reviewer question.'};
    f.edit.questions=[question];
    f.allCards['2']={...f.data,id:'2',edit:{...f.edit,status:'accepted',questions:[question],versions:['v1']}};
    f.vscode.window.showQuickPick=async choices=>choices.find(c=>c.id==='2');
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0], command=f.handlers.get('localLatex.inlineRelatedChanges');
    await command(c);assert(!f.calls.some(x=>x[0]==='showTextDocument'));assert(f.notices.some(x=>x.includes('没有其他')));
    f.allCards['2'].edit.status='pending';
    await command(c);assert.equal(f.ui.workbench.active.id,'2');
});

test('workbench source save remains immediate and reconciles on the next event-loop turn', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture({sidecar:true}); await f.ui.ready;
    f.data.block={id:'block-1',text:'First sentence.',source_revision:'r1'};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0]; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    f.saveSourceHook=async (_,input)=>{f.value=f.value.replace('First sentence.',input.text); fs.writeFileSync(f.file,f.value,'utf8'); return {changed:true};};
    f.syncHook=async ()=>{f.data.version='v2';f.edit.versions.push('v2');f.data.original='Manual sentence.';f.data.block={id:'block-1',text:'Manual sentence.',source_revision:'r2'};return {changed:true,items:[{id:'1',version:'v2'}],conflicts:[]};};
    const beforeSave=f.backendCalls.length;
    await f.receive({type:'saveSource',instance:'page',id:'1',version:'v1',value:'Manual sentence.'});
    assert(!f.backendCalls.slice(beforeSave).some(call=>call.args.includes('sync-saved')));
    t.mock.timers.tick(0);await waitUntil(()=>f.edit.versions.includes('v2'));
    await waitUntil(()=>f.packets.filter(m=>m.type==='content').at(-1)?.c.version==='v2');
    const operations=f.backendCalls.slice(beforeSave).map(call=>call.args.find(arg=>['save-block-source','sync-saved','cards'].includes(arg))).filter(Boolean);
    assert(operations.indexOf('sync-saved')>operations.indexOf('save-block-source'), JSON.stringify({c, operations, notices:f.notices, packets:f.packets.slice(-3)}));
    assert.equal(f.packets.filter(m=>m.type==='content').at(-1).c.version,'v2');
    assert.equal(f.edit.status,'pending');
});

test('own acceptance save events do not repeat reconciliation but a later manual save does', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const one=f.rows()[0].children.find(row=>row.reviewTarget.id==='1');let reconciled;const manual=new Promise(resolve=>reconciled=resolve);
    f.syncHook=async()=>{reconciled();return {changed:false,items:[],conflicts:[]};};
    f.batchHook=async()=>{
        f.value+=' accepted';fs.writeFileSync(f.file,f.value,'utf8');f.edit.status='accepted';
        f.allCards['2'].source.text=f.value;await f.saved();
        return {accepted:['1'],saved_sources:{'paper.tex':require('node:crypto').createHash('sha256').update(f.value).digest('hex')}};
    };
    await f.handlers.get('localLatex.inlineAccept')({...one.reviewTarget,option:'A'});t.mock.timers.tick(0);
    await waitUntil(()=>f.ui.records.size===1);t.mock.timers.tick(0);await new Promise(resolve=>setImmediate(resolve));
    assert(!f.backendCalls.some(call=>call.args.includes('sync-saved')));
    f.value+=' manual';fs.writeFileSync(f.file,f.value,'utf8');f.allCards['2'].source.text=f.value;await f.saved();t.mock.timers.tick(0);await manual;
    assert.equal(f.backendCalls.filter(call=>call.args.includes('sync-saved')).length,1);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('saved fixed-block sources synchronize once while dirty buffers wait', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    let count = 0;
    f.syncHook = async (_, input) => {count++; assert.deepEqual(Object.keys(input.sources), ['paper.tex']); return {changed:false, items:[], conflicts:[]};};
    f.value = f.original + ' Saved.'; fs.writeFileSync(f.file, f.value, 'utf8');
    await Promise.all([f.saved(), f.texChanged()]);
    t.mock.timers.tick(0);await waitUntil(()=>count===1);
    assert.equal(count, 1);
    await f.texChanged(); assert.equal(count, 1);
    f.document.isDirty = true; f.value += ' Unsaved.';
    await f.texChanged(); assert.equal(count, 1);
    f.document.isDirty = false; fs.writeFileSync(f.file, f.value, 'utf8');
    await f.saved(); t.mock.timers.tick(0);await waitUntil(()=>count===2);assert.equal(count, 2);
});

test('saved source waits for a dirty sidecar and resumes on its save event', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    const owner = path.join(f.root,'.codex-review','state.json'); fs.writeFileSync(owner,'state','utf8');
    const stateDoc = {uri:{scheme:'file',fsPath:owner},isDirty:true,getText:()=> 'state'};
    f.vscode.workspace.textDocuments.push(stateDoc);
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    let count = 0; f.syncHook = async () => {count++; return {changed:false,items:[],conflicts:[]};};
    f.value = f.original + ' Saved.'; fs.writeFileSync(f.file,f.value,'utf8');
    await f.saved();t.mock.timers.tick(0);await waitUntil(()=>f.backendCalls.some(c=>c.args.includes('cards')));assert.equal(count,0);
    await new Promise(resolve=>setImmediate(resolve));stateDoc.isDirty = false; await f.savedDocument(stateDoc);await waitUntil(()=>count===1);assert.equal(count,1);
});

test('saved source coalesces same-turn changes without a fixed delay', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    await f.ui.open(f.rows()[0].children[0].command.arguments[0]);await f.receive({type:'ready',instance:'page'});
    let calls=0, resolveDone;const done=new Promise(resolve=>{resolveDone=resolve;});
    f.syncHook=async(_,input)=>{calls++;resolveDone(input);return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' first';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    const firstStatus=f.packets.findLast(packet=>packet.type==='syncStatus').message;
    assert.match(firstStatus,/1 个文件等待同步/);
    f.value=f.original+' latest';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    assert.equal(f.packets.findLast(packet=>packet.type==='syncStatus').message,firstStatus);
    assert.equal(calls,0);t.mock.timers.tick(0);
    const input=await done;
    assert.equal(input.sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex'));
    assert.equal(calls,1);for(const item of f.context.subscriptions)item.dispose();
});

test('an unchanged file event does not schedule synchronization', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let count=0,finished;const done=new Promise(resolve=>finished=resolve);
    f.syncHook=async()=>{count++;finished();return {changed:false,items:[],conflicts:[]};};
    await f.texChanged();t.mock.timers.tick(0);await new Promise(resolve=>setImmediate(resolve));assert.equal(count,0);
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    t.mock.timers.tick(0);await done;assert.equal(count,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('same-turn saves merge files and retain a later save', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;
    const second=path.join(f.root,'other.tex');let other='Other original.';fs.writeFileSync(second,other,'utf8');
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.file='other.tex';f.allCards['2'].source.text=other;
    const otherDoc={uri:{scheme:'file',fsPath:second},isDirty:false,getText:()=>other};f.vscode.workspace.textDocuments.push(otherDoc);
    f.cardsTransform=packet=>{packet.sources['other.tex']=other;return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const inputs=[];let started,release,secondDone;
    const running=new Promise(r=>started=r),done=new Promise(r=>secondDone=r);
    f.syncHook=async(_,input)=>{inputs.push(input);if(inputs.length===1){started();await new Promise(r=>release=r);}else secondDone();return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' first';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    other='Other changed.';fs.writeFileSync(second,other,'utf8');await f.savedDocument(otherDoc);
    t.mock.timers.tick(0);await running;
    assert.deepEqual(Object.keys(inputs[0].sources).sort(),['other.tex','paper.tex']);
    f.value=f.original+' later';fs.writeFileSync(f.file,f.value,'utf8');const later=f.saved();release();await later;
    t.mock.timers.tick(0);await done;assert.equal(inputs[1].sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex'));
    for(const item of f.context.subscriptions)item.dispose();
});

test('saved synchronization resumes after a competing writer', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    await f.ui.open(f.rows()[0].children[0].command.arguments[0]);await f.receive({type:'ready',instance:'page'});
    let calls=0, locked, completed;const first=new Promise(r=>locked=r),done=new Promise(r=>completed=r);
    f.syncHook=async()=>{calls++;if(calls===1){locked();throw Error('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。');}completed();return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    t.mock.timers.tick(0);await first;await new Promise(r=>setImmediate(r));
    assert(f.packets.some(packet=>packet.type==='syncStatus' && /正在同步/.test(packet.message)));
    assert.match(f.packets.findLast(packet=>packet.type==='syncStatus').message,/1 个文件等待写锁/);
    t.mock.timers.tick(250);await done;assert.equal(calls,2);
    for(const item of f.context.subscriptions)item.dispose();
});

test('switching batch cancels a pending synchronization window', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0;f.syncHook=async()=>{calls++;return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    f.cardsTransform=packet=>({...packet,session:'new-batch'});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));assert.equal(calls,0);
    for(const item of f.context.subscriptions)item.dispose();
});

test('completed synchronization does not block the first batch acceptance while cards refresh', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select(rows);
    let started,release,synced=false;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{synced=true;return {changed:false,items:[],conflicts:[]};};
    f.cardsHook=async()=>{if(synced){synced=false;started();await gate;}};
    f.batchHook=async()=>{f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2']};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();
    t.mock.timers.tick(0);await running;
    const decision=f.handlers.get('localLatex.reviewCheckedAccept')();
    try {
        await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')) || f.notices.length>0);
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1,JSON.stringify(f.notices));
        assert(!f.notices.some(n=>n.includes('本次操作未执行')));
    } finally {release();await decision;for(const item of f.context.subscriptions)item.dispose();}
});

for (const change of ['none','source','question','owner','dirty']) test(`batch reuses only current complete card evidence (${change})`, async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const owner=path.join(f.root,'.codex-review/state.json'),question=path.join(f.root,'question.tex');
    fs.writeFileSync(question,'review question','utf8');
    f.edit.questions=[{id:'Q1',file:'question.tex',quote:'review question'}];
    const hash=()=>require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex');
    f.cardsTransform=packet=>({...packet,sha256:hash(),excerpt_sources:{},acceptance_sources:{'paper.tex':packet.sources['paper.tex']},stage_sources:{'question.tex':'review question'}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(item=>item.reviewTarget);f.select([row]);
    if(change==='source')fs.writeFileSync(f.file,f.value+' external','utf8');
    if(change==='question')fs.writeFileSync(question,'changed question','utf8');
    if(change==='owner')fs.writeFileSync(owner,'{"changed":true}','utf8');
    if(change==='dirty')f.document.isDirty=true;
    f.batchHook=async()=>{throw Error('stop after preflight');};
    const start=f.backendCalls.length;await f.handlers.get('localLatex.reviewCheckedAccept')();
    await waitUntil(()=>f.backendCalls.slice(start).some(call=>call.args.includes('decide-batch')) || f.notices.length>0);
    const calls=f.backendCalls.slice(start),decision=calls.findIndex(call=>call.args.includes('decide-batch'));
    const fresh=calls.findIndex(call=>call.args.includes('cards'));
    if(change==='none') {
        assert(decision>=0 && (fresh<0 || decision<fresh));
        assert.equal(calls[decision].input.expected_question_sources['question.tex'],require('node:crypto').createHash('sha256').update('review question').digest('hex'));
    }
    else assert(fresh>=0 || change==='dirty' && f.notices.some(n=>n.includes('未保存')));
    f.context.subscriptions.forEach(item=>item.dispose());
});

for (const change of ['unrelated-dirty','related-dirty','related-stale','dependency-question']) test(`batch guards only related question sources (${change})`, async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const owner=path.join(f.root,'.codex-review/state.json'),question=path.join(f.root,'question.md'),other=path.join(f.root,'other-question.txt');
    fs.writeFileSync(question,'related question','utf8');fs.writeFileSync(other,'independent question','utf8');
    f.edit.questions=[{id:'Q1',file:'question.md',quote:'related question'}];
    if(change==='dependency-question') {
        f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.status='accepted';
        f.edit.questions=[];f.edit.deps=['2'];
    }
    const hash=()=>require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex');
    f.cardsTransform=packet=>({...packet,sha256:hash(),excerpt_sources:{},acceptance_sources:{'paper.tex':packet.sources['paper.tex']},
        acceptance_dependencies:{'2':true},stage_sources:{'question.md':fs.readFileSync(question,'utf8'),'other-question.txt':'independent question'}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(item=>item.reviewTarget);f.select([row]);
    if(change.endsWith('dirty')) {
        const file=change==='related-dirty'?question:other;
        f.vscode.workspace.textDocuments.push({uri:{scheme:'file',fsPath:file},isDirty:true,getText:()=>fs.readFileSync(file,'utf8')+' unsaved'});
    } else if(change==='related-stale') fs.writeFileSync(question,'changed question','utf8');
    let decisions=0;f.batchHook=async(_,input)=>{decisions++;f.edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    await waitUntil(()=>decisions || f.notices.some(message=>/未保存|已变化/.test(message)));
    if(change==='unrelated-dirty' || change==='dependency-question') {
        assert.equal(decisions,1);
        const input=f.backendCalls.findLast(call=>call.args.includes('decide-batch')).input;
        assert.equal(input.expected_question_sources['question.md'],require('node:crypto').createHash('sha256').update('related question').digest('hex'));
        assert.equal(input.expected_question_sources['other-question.txt'],undefined);
        assert.equal(input.expected_sources['question.md'],undefined);
    } else {assert.equal(decisions,0);assert.equal(f.edit.status,'pending');}
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('a question already missing from the card packet remains reviewable', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const owner=path.join(f.root,'.codex-review/state.json');
    f.edit.questions=[{id:'Q1',file:'missing.md',quote:'unavailable question'}];
    f.cardsTransform=packet=>({...packet,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex'),
        excerpt_sources:{},acceptance_sources:{'paper.tex':packet.sources['paper.tex']},stage_sources:{}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(item=>item.reviewTarget);f.select([row]);
    let done=false;f.batchHook=async(_,input)=>{done=true;f.edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.reviewCheckedAccept')();await waitUntil(()=>done || f.notices.length);
    assert(done);const input=f.backendCalls.findLast(call=>call.args.includes('decide-batch')).input;
    assert.equal(input.expected_question_sources,undefined);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('one file can be both a manuscript and a question CAS source', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const owner=path.join(f.root,'.codex-review/state.json');
    f.edit.questions=[{id:'Q1',file:'paper.tex',quote:'First'}];
    f.cardsTransform=packet=>({...packet,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex'),
        excerpt_sources:{},acceptance_sources:{'paper.tex':packet.sources['paper.tex']},stage_sources:{'paper.tex':packet.sources['paper.tex']}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(item=>item.reviewTarget);f.select([row]);
    let done=false;f.batchHook=async(_,input)=>{done=true;f.edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.reviewCheckedAccept')();await waitUntil(()=>done || f.notices.length);
    assert(done);const input=f.backendCalls.findLast(call=>call.args.includes('decide-batch')).input;
    assert.equal(input.expected_sources['paper.tex'],input.expected_question_sources['paper.tex']);
    f.context.subscriptions.forEach(item=>item.dispose());
});

for(const firstEntry of ['list','directory']) test(`two batches queued during sync proceed before its refresh (${firstEntry})`,async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(r=>r.reviewTarget),row=id=>rows.find(r=>r.reviewTarget.id===id);
    await f.ui.open(row('1').reviewTarget);await f.receive({type:'ready',instance:'page'});
    let enterSync,releaseSync,enterRefresh,releaseRefresh,afterSync=false;
    const syncing=new Promise(r=>enterSync=r),syncGate=new Promise(r=>releaseSync=r);
    const refreshing=new Promise(r=>enterRefresh=r),refreshGate=new Promise(r=>releaseRefresh=r);
    f.syncHook=async()=>{enterSync();await syncGate;afterSync=true;return {changed:false,items:[],conflicts:[]};};
    f.cardsHook=async()=>{if(afterSync){afterSync=false;enterRefresh();await refreshGate;}};
    f.batchHook=async(_,input)=>{for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();t.mock.timers.tick(0);await syncing;
    const list=async id=>{f.select([row(id)]);await f.handlers.get('localLatex.reviewCheckedAccept')();};
    const directory=async id=>f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id,version:'v1',option:'A'}]});
    if(firstEntry==='list'){await list('1');await directory('2');}else{await directory('1');await list('2');}
    assert.equal(f.backendCalls.filter(c=>c.args.includes('decide-batch')).length,0);
    releaseSync();await refreshing;
    try {
        await waitUntil(()=>f.backendCalls.filter(c=>c.args.includes('decide-batch')).length===2 || f.notices.some(n=>n.includes('未接收')));
        assert.deepEqual(f.backendCalls.filter(c=>c.args.includes('decide-batch')).map(c=>c.input.items.map(i=>i.id)),[['1'],['2']],JSON.stringify(f.notices));
    } finally {releaseRefresh();f.context.subscriptions.forEach(item=>item.dispose());}
});

test('a refresh failure after successful synchronization reports the completed write accurately',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let synced=false;f.syncHook=async()=>{synced=true;return {changed:false,items:[],conflicts:[]};};
    const failure='另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。';
    let reported;const notice=new Promise(resolve=>{reported=resolve;});
    f.vscode.window.showErrorMessage=message=>{f.notices.push(message);reported(message);};
    f.cardsHook=async()=>{if(synced){synced=false;throw Error(failure);}};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');f.data.source.text=f.value;await f.saved();t.mock.timers.tick(0);
    assert.match(await notice,new RegExp(failure));
    assert(f.notices.some(n=>n.includes('自动同步已完成，但刷新失败')));
    assert(!f.notices.some(n=>n.includes('自动同步未完成：'+failure)));
    f.context.subscriptions.forEach(item=>item.dispose());
});

for (const entry of ['list', 'directory']) test(`first ${entry} batch acceptance is not blocked by a pending selection preparation`, async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select(rows);
    if (entry==='directory') {await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});}
    let started,release,reads=0;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.cardsHook=async()=>{if(++reads===1){started();await gate;}};
    f.batchHook=async()=>{f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2']};};
    const prepare=f.handlers.get('localLatex.reviewCheckedPrepare')();await running;
    try {
        const decision=entry==='list' ? f.handlers.get('localLatex.reviewCheckedAccept')() :
            f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'},{id:'2',version:'v1',option:'A'}]});
        await decision;await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
        assert(!f.notices.some(n=>n.includes('本次操作未执行')));
        assert(!f.packets.some(p=>p.error && p.message?.includes('本次操作未执行')));
    } finally {release();await prepare;for(const item of f.context.subscriptions)item.dispose();}
});

for (const command of ['localLatex.inlineReview','localLatex.inlineReviewAt']) test(`batch acceptance can proceed while ${command} reads`, async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select(rows);
    let started,release,reads=0;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.cardsHook=async()=>{if(++reads===1){started();await gate;}};
    f.batchHook=async()=>{f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2']};};
    const opening=f.handlers.get(command)(rows[0].reviewTarget);await running;
    const decision=f.handlers.get('localLatex.reviewCheckedAccept')();
    try {
        await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')) || f.notices.some(n=>n.includes('本次操作未执行')));
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
        assert(!f.notices.some(n=>n.includes('本次操作未执行')));
    } finally {release();await Promise.all([opening,decision]);for(const item of f.context.subscriptions)item.dispose();}
});

for (const entry of ['list', 'directory']) test(`first ${entry} batch acceptance proceeds during saved-source synchronization`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select(rows);
    if (entry==='directory') {await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});}
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{started();await gate;return {changed:false,items:[],conflicts:[]};};
    f.batchHook=async()=>{f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2']};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();t.mock.timers.tick(0);await running;
    const decide=()=>entry==='list' ? f.handlers.get('localLatex.reviewCheckedAccept')() :
        f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'},{id:'2',version:'v1',option:'A'}]});
    const first=decide();
    try {
        await first;
        await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));
        assert(!f.notices.some(n=>n.includes('本次操作未执行')));
        assert(!f.packets.some(p=>p.error && p.message?.includes('本次操作未执行')));
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
    } finally {release();await first;}
    await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));for(const item of f.context.subscriptions)item.dispose();
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1,JSON.stringify(f.packets.filter(p=>p.error)));
});

for (const change of ['duplicate','selection','version','buffer','session','failed sync']) test(`batch preflight handles ${change} without an unsafe write`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);if(change==='selection')f.allCards['3']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children.filter(row=>row.reviewTarget && row.reviewTarget.id!=='3'));
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{started();await gate;if(change==='failed sync')throw Error('fixture sync failed');return {changed:false,items:[],conflicts:[]};};
    f.batchHook=async()=>{if(change==='version' && f.allCards['2'].edit.versions.at(-1)!=='v1')throw Error('fixture authoritative version changed');return {accepted:['1','2']};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();t.mock.timers.tick(0);await running;
    let beginPreflight,releasePreflight;const preflight=new Promise(r=>beginPreflight=r),preflightGate=new Promise(r=>releasePreflight=r);
    f.cardsHook=async()=>{f.cardsHook=undefined;beginPreflight();await preflightGate;};
    const first=f.handlers.get('localLatex.reviewCheckedAccept')();await preflight;
    if(change==='duplicate') await f.handlers.get('localLatex.reviewCheckedAccept')();
    if(change==='selection') {const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.check([[rows[0],0]]);}
    if(change==='version') {f.allCards['2'].version='v2';f.allCards['2'].edit.versions=['v2'];}
    if(change==='buffer') f.document.isDirty=true;
    if(change==='session') {f.cardsTransform=packet=>({...packet,session:'new-batch'});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});}
    releasePreflight();release();await first;await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')) || change!=='failed sync' && f.notices.some(n=>/变化|未同步|未保存|未完成/.test(n)));
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,['duplicate','selection','version','failed sync'].includes(change)?1:0);
    if(change==='selection') assert.deepEqual(f.backendCalls.findLast(call=>call.args.includes('decide-batch')).input.items.map(i=>i.id),['1','2']);
    if(change==='duplicate') assert(!f.rows().flatMap(g=>g.children).some(r=>['1','2'].includes(r.reviewTarget?.id)));
    else if(change==='version') assert.equal(f.allCards['2'].edit.status,'pending');
    else if(change==='failed sync') assert(f.notices.some(n=>n.includes('自动同步未完成')));
    else if(change!=='selection') assert(f.notices.some(n=>/变化|未同步|未保存|未完成/.test(n)));
    for(const item of f.context.subscriptions)item.dispose();
});

test('a saved batch refreshing its display does not block an independent selected batch', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select([rows[0]]);
    let started,release,secondStarted,releaseSecond,blockRefresh=false;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    const secondRunning=new Promise(r=>secondStarted=r),secondGate=new Promise(r=>releaseSecond=r);
    f.cardsHook=async()=>{if(blockRefresh){blockRefresh=false;started();await gate;}};
    f.batchHook=async(_,input)=>{const ids=input.items.map(i=>i.id);if(ids.includes('2')){secondStarted();await secondGate;}for(const id of ids)f.allCards[id].edit.status='accepted';if(ids.includes('1'))blockRefresh=true;return {accepted:ids};};
    const first=f.handlers.get('localLatex.reviewCheckedAccept')();await running;
    f.check([[rows[0],0],[rows[1],1]]);
    const second=f.handlers.get('localLatex.reviewCheckedAccept')();
    try {
        await waitUntil(()=>f.backendCalls.filter(call=>call.args.includes('decide-batch')).length===2 || f.notices.some(n=>n.includes('本次操作未执行')));
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,2);
        await secondRunning;release();await first;
        await f.handlers.get('localLatex.reviewCheckedAccept')();
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,2);
        assert(!f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='2'));
    } finally {release();releaseSecond();await Promise.all([first,second]);for(const item of f.context.subscriptions)item.dispose();}
});

test('same-turn single clicks are saved without waiting', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    for(const id of ['2','3']) f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),target=id=>rows.find(row=>row.reviewTarget.id===id).reviewTarget;
    let started;const entered=new Promise(r=>started=r);f.batchHook=async(_,input)=>{started();for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    const click=(id,option)=>f.handlers.get('localLatex.inlineAccept')({...target(id),option});
    const first=click('1','A');await new Promise(r=>setImmediate(r));
    const second=click('2','B'),third=click('3','C');await new Promise(r=>setImmediate(r));
    assert.equal(f.backendCalls.filter(c=>c.args.includes('decide-batch')).length,0);
    t.mock.timers.tick(0);await entered;await Promise.all([first,second,third]);await waitUntil(()=>f.allCards['3'].edit.status==='accepted');
    const calls=f.backendCalls.filter(c=>c.args.includes('decide-batch'));assert.equal(calls.length,1);
    assert.deepEqual(calls[0].input.items.map(({id,option})=>[id,option]),[['1','A'],['2','B'],['3','C']]);
    for(const item of f.context.subscriptions)item.dispose();
});

test('queued items leave the review list immediately, stay hidden on refresh, and return on cancellation',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false,questionStore:true});await f.ui.ready;
    for(const id of ['2','3'])f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget),one=rows.find(r=>r.reviewTarget.id==='1'),two=rows.find(r=>r.reviewTarget.id==='2');
    f.select([one,two]);await f.ui.open(one.reviewTarget);await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});
    const ids=()=>f.rows().flatMap(group=>group.children.map(row=>row.reviewTarget.id));assert.deepEqual(ids(),['2','3']);
    assert.match(f.ui.reviewList.message,/已勾选 1 项/);assert.equal(f.ui.workbench.active.id,'2');
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});assert.deepEqual(ids(),['2','3']);
    assert(!f.packets.findLast(p=>p.type==='directory').directory.some(row=>row.id==='1'));
    await f.receive({type:'cancelQueuedAcceptances',instance:'page'});assert.deepEqual(ids(),['1','2','3']);assert.match(f.ui.reviewList.message,/已勾选 1 项/);
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));f.context.subscriptions.forEach(item=>item.dispose());
});

for (const change of ['disjoint','overlap','candidate','dependency','buffer']) test(`queued fixed-block acceptance preserves a saved author edit: ${change}`, async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    const start=f.data.source.start;
    f.data.source.end=start+Array.from(f.data.original).length;
    f.data.block={id:'block',kind:'paragraph',start,end:Array.from(f.value).length,text:Array.from(f.value).slice(start).join('')};
    f.edit.block_id='block';f.edit.anchor={version:'v1',block_snapshot:'old',start:0,end:f.data.original.length};
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.status='accepted';f.edit.deps=['2'];
    f.cardsTransform=packet=>({...packet,acceptance_dependencies:{'2':true}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let finished;const completed=new Promise(resolve=>finished=resolve);
    f.vscode.window.showWarningMessage=async message=>{f.notices.push(message);finished();};
    f.vscode.window.showErrorMessage=message=>{f.notices.push(message);finished();};
    f.batchHook=async(_,input)=>{f.edit.status='accepted';finished();return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...f.ui.records.get('1').c,option:'A'});
    f.value=f.value.replace('Second sentence.','Author revised second sentence.');fs.writeFileSync(f.file,f.value,'utf8');
    f.data.source.text=f.value;f.data.block={...f.data.block,end:Array.from(f.value).length,text:Array.from(f.value).slice(start).join('')};
    f.edit.anchor={...f.edit.anchor,block_snapshot:'author-saved'};
    if(change==='overlap')f.data.source_match=false;
    if(change==='candidate')f.data.options[0].after='Unreviewed replacement.';
    if(change==='dependency')f.allCards['2'].edit.versions=['v2'];
    if(change==='buffer')f.document.isDirty=true;
    t.mock.timers.tick(0);await completed;
    assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,change==='disjoint'?1:0,JSON.stringify(f.notices));
    assert(fs.readFileSync(f.file,'utf8').includes('Author revised second sentence.'));
});

test('a second group waits for the previous write and keeps its own exact items', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    for(const id of ['2','3']) f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),target=id=>rows.find(row=>row.reviewTarget.id===id).reviewTarget;
    let release,started,calls=0;const entered=new Promise(r=>started=r);
    f.batchHook=async(_,input)=>{if(++calls===1)await new Promise(r=>{release=r;started();});for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    const click=id=>f.handlers.get('localLatex.inlineAccept')({...target(id),option:'A'});
    const first=click('1');await new Promise(r=>setImmediate(r));t.mock.timers.tick(0);await entered;
    const second=click('2'),third=click('3');await new Promise(r=>setImmediate(r));t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));assert.equal(calls,1);
    release();await Promise.all([first,second,third]);await waitUntil(()=>calls===2);assert.equal(calls,2);
    assert.deepEqual(f.backendCalls.filter(c=>c.args.includes('decide-batch')).map(c=>c.input.items.map(i=>i.id)),[['1'],['2','3']]);
    for(const item of f.context.subscriptions)item.dispose();
});

test('cancelling the pending window prevents all writes and permits a new request', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});
    const click=()=>f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});
    const pending=click();await pending;await f.receive({type:'cancelQueuedAcceptances',instance:'page'});t.mock.timers.tick(0);
    assert.equal(f.backendCalls.filter(c=>c.args.includes('decide-batch')).length,0);assert.equal(f.packets.findLast(p=>p.type==='queueStatus').pending,0);
    let started;const entered=new Promise(r=>started=r);f.batchHook=async(_,input)=>{started();f.edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    const next=click();await new Promise(r=>setImmediate(r));t.mock.timers.tick(0);await entered;await next;await waitUntil(()=>f.edit.status==='accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

for (const change of ['source','state','version','session','buffer','draft','duplicate','different option']) test(`pending next-turn acceptance protects ${change}`, async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);if(change==='draft'){await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    let calls=0;f.batchHook=async(_,input)=>{calls++;f.edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    const click=option=>f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option});const pending=click('A');await new Promise(r=>setImmediate(r));
    if(change==='source'){f.value+=' changed';fs.writeFileSync(f.file,f.value,'utf8');}
    if(change==='state')f.cardsTransform=packet=>{packet.sha256='different';packet.edits['1'].requests.push({id:'new',text:'changed'});return packet;};
    if(change==='version')f.edit.versions.push('v2');
    if(change==='session')f.cardsTransform=packet=>({...packet,session:'different'});
    if(change==='buffer')f.document.isDirty=true;
    if(change==='draft')await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:false});
    if(change==='duplicate'||change==='different option')await click(change==='duplicate'?'A':'B');
    t.mock.timers.tick(0);await pending;await waitUntil(()=>calls>0 || f.notices.some(n=>/未接收|未保存/.test(n)));
    if(change==='duplicate'||change==='different option'){assert.equal(calls,1);assert(f.notices.some(n=>n.includes(change==='duplicate'?'未重复提交':'其他方案')));}
    else {assert.equal(calls,0);assert.equal(f.edit.status,'pending');assert(f.notices.some(n=>/未接收|未保存/.test(n)));}
    for(const item of f.context.subscriptions)item.dispose();
});

test('unrelated state changes do not invalidate a precise queued intent', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget.id==='1');let calls=0;
    f.batchHook=async(_,input)=>{calls++;f.edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'B'});
    f.cardsTransform=packet=>{packet.sha256='backup-changed';packet.edits['2'].metadata={compacted:true};return packet;};
    t.mock.timers.tick(0);await waitUntil(()=>calls===1 || f.notices.length>0);
    assert.equal(calls,1);assert.equal(f.backendCalls.find(call=>call.args.includes('decide-batch')).input.items[0].option,'B');
    f.context.subscriptions.forEach(item=>item.dispose());
});

function expectSingleAcceptance(f) {
    let calls = 0;
    const written = new Promise(resolve => {
        f.batchHook = async (_, input) => {
            calls++;
            f.edit.status = 'accepted';
            resolve();
            return {accepted: input.items.map(item => item.id)};
        };
    });
    return async () => {
        await written;
        assert.equal(calls, 1, JSON.stringify(f.notices));
    };
}

for (const initial of [true,false]) test(`accepted dependency uses its authoritative source when pending projection ${initial?'disappears':'appears'}`, async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.file='dependency.tex';f.allCards['2'].edit.status='accepted';f.edit.deps=['2'];
    fs.writeFileSync(path.join(f.root,'dependency.tex'),'Fictional dependency.','utf8');let pendingProjection=initial;
    f.cardsTransform=packet=>{packet.acceptance_sources={...packet.sources,'dependency.tex':'Fictional dependency.'};packet.acceptance_dependencies={'2':true};
        if(pendingProjection)packet.sources['dependency.tex']='Fictional dependency.';return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children.find(r=>r.reviewTarget.id==='1').reviewTarget;
    const checkAcceptance = expectSingleAcceptance(f);
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});pendingProjection=!initial;
    t.mock.timers.tick(0);
    await checkAcceptance();
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('unrelated changes in an accepted dependency do not invalidate a stable resolved excerpt', async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const file=path.join(f.root,'dependency.tex');fs.writeFileSync(file,'Stable excerpt.\n','utf8');
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.file='dependency.tex';f.allCards['2'].edit.status='accepted';f.edit.deps=['2'];f.data.excerpt_files=['dependency.tex'];
    f.cardsTransform=packet=>{const raw=fs.readFileSync(file,'utf8');packet.acceptance_sources={...packet.sources,'dependency.tex':raw};packet.acceptance_dependencies={'2':true};packet.excerpt_sources={'dependency.tex':raw};
        packet.cards['1'].excerpt_views=[{file:'dependency.tex',block_id:'stable',text:'Stable excerpt.',source_revision:raw}];return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children.find(r=>r.reviewTarget.id==='1').reviewTarget;
    const checkAcceptance = expectSingleAcceptance(f);
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});fs.appendFileSync(file,'Unrelated text.\n','utf8');
    t.mock.timers.tick(0);
    await checkAcceptance();
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('queued acceptance compares authoritative reused cards rather than derived display fields',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.data.options.forEach(option=>Object.assign(option,{scope:{sentences:1},fact_changes:[]}));
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children[0].reviewTarget;
    const checkAcceptance = expectSingleAcceptance(f);
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'B'});
    f.cardsTransform=packet=>{const card=packet.cards['1'];delete card.source.text;card.diff_reused=true;
        for(const option of card.options){delete option.changes;delete option.scope;delete option.fact_changes;}return packet;};
    t.mock.timers.tick(0);
    await checkAcceptance();
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('independent queued clicks preserve valid items when one candidate changed',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    for(const id of ['2','3'])f.allCards[id]=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(r=>r.reviewTarget);let wrote;const done=new Promise(resolve=>wrote=resolve);
    f.batchHook=async(_,input)=>{for(const item of input.items)f.allCards[item.id].edit.status='accepted';wrote(input.items);return {accepted:input.items.map(i=>i.id)};};
    for(const [id,option] of [['1','A'],['2','B'],['3','C']])await f.handlers.get('localLatex.inlineAccept')({...rows.find(r=>r.reviewTarget.id===id).reviewTarget,option});
    f.cardsTransform=packet=>{packet.sha256='changed';packet.edits['2'].versions.push('v2');packet.cards['2'].version='v2';return packet;};
    t.mock.timers.tick(0);const items=await done;assert.deepEqual(items.map(i=>[i.id,i.option]),[['1','A'],['3','C']]);
    assert(f.notices.some(n=>n.includes('2 未接收')));assert.equal(f.allCards['2'].edit.status,'pending');
    f.context.subscriptions.forEach(item=>item.dispose());
});

for(const change of ['dependency','candidate','excerpt','resolved-excerpt','evidence']) test(`queued acceptance rejects a changed ${change}`,async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    if(change==='dependency')f.edit.deps=['2'];
    if(change==='excerpt'||change==='resolved-excerpt'){f.data.excerpt_files=['excerpt.tex'];fs.writeFileSync(path.join(f.root,'excerpt.tex'),'old','utf8');}
    f.cardsTransform=packet=>{if(change==='excerpt'||change==='resolved-excerpt')packet.excerpt_sources={'excerpt.tex':'old'};
        if(change==='resolved-excerpt')packet.cards['1'].excerpt_views=[{file:'excerpt.tex',block_id:'e',text:'old',source_revision:'old'}];return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children.find(r=>r.reviewTarget.id==='1');
    await f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});
    f.cardsTransform=packet=>{packet.sha256='changed';if(change==='dependency')packet.edits['2'].location='changed';
        if(change==='candidate')packet.cards['1'].options[0].after='changed';if(change==='excerpt')packet.excerpt_sources={'excerpt.tex':'new'};
        if(change==='resolved-excerpt')packet.cards['1'].excerpt_views=[{file:'excerpt.tex',block_id:'e',text:'new',source_revision:'new'}];
        if(change==='evidence')packet.cards['1'].fact_evidence=[{status:'changed'}];return packet;};
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(n=>n.includes('未接收')));
    const reasons={dependency:'关联依赖',candidate:'候选原文或方案',excerpt:'摘录或依据','resolved-excerpt':'摘录或依据',evidence:'摘录或依据'};
    assert(f.notices.some(n=>n.includes(reasons[change])),JSON.stringify(f.notices));
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));f.context.subscriptions.forEach(item=>item.dispose());
});

test('a related excerpt changed after preflight is rejected before the write',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const excerpt=path.join(f.root,'excerpt.tex');fs.writeFileSync(excerpt,'old','utf8');f.data.excerpt_files=['excerpt.tex'];
    f.cardsTransform=packet=>{packet.excerpt_sources={'excerpt.tex':'old'};return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children[0].reviewTarget;
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});f.cardsHook=async()=>fs.writeFileSync(excerpt,'new','utf8');
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(n=>n.includes('未接收')));
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));f.context.subscriptions.forEach(item=>item.dispose());
});

test('a dirty related excerpt blocks queued acceptance',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const excerpt=path.join(f.root,'excerpt.tex');fs.writeFileSync(excerpt,'old','utf8');f.data.excerpt_files=['excerpt.tex'];
    f.cardsTransform=packet=>{packet.excerpt_sources={'excerpt.tex':'old'};return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children[0].reviewTarget;
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});f.vscode.workspace.textDocuments.push({uri:{scheme:'file',fsPath:excerpt},isDirty:true});
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(n=>n.includes('未保存')));
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));f.context.subscriptions.forEach(item=>item.dispose());
});

for (const outcome of ['accepted','pending','insufficient']) test(`unknown batch result reconciles ${outcome} through the review page`, async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget),first=rows[0].reviewTarget,second=rows[1].reviewTarget;
    await f.ui.open(first);await f.receive({type:'ready',instance:'page'});let calls=0, notifyUnknown, notifySaved, notifyBlocked;
    const unknown=new Promise(resolve=>notifyUnknown=resolve),saved=new Promise(resolve=>notifySaved=resolve),blocked=new Promise(resolve=>notifyBlocked=resolve);
    f.vscode.window.showWarningMessage=async message=>{f.notices.push(message);if(message.includes('结果未知'))notifyUnknown();if(message.includes('上一批结果尚未确认'))notifyBlocked();};
    f.batchHook=async(_,input)=>{calls++;if(calls===1){if(outcome==='accepted'){f.edit.status='accepted';f.edit.accepted_option='A';}throw new Error('reply lost');}
        for(const item of input.items)f.allCards[item.id].edit.status='accepted';notifySaved();return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...first,option:'A'});t.mock.timers.tick(0);
    await unknown;
    assert(!f.rows().flatMap(group=>group.children).some(row=>row.reviewTarget.id==='1'));
    assert(!f.notices.some(n=>n.includes('未接收：reply lost')));
    if(outcome==='insufficient')f.statusSession='different';
    await f.receive({type:'checkLastBatch',instance:'page',repo:f.root,owner:'.codex-review/state.json'});
    const result=f.packets.findLast(p=>p.type==='batchCheck');assert.equal(result.rows[0].result,outcome==='accepted'?'该版本及方案已接收':outcome==='pending'?'仍待审':'证据不足');
    assert.equal(f.rows().flatMap(group=>group.children).some(row=>row.reviewTarget.id==='1'),outcome==='pending');
    const next=outcome==='pending'?first:second;
    await f.handlers.get('localLatex.inlineAccept')({...next,option:'A'});t.mock.timers.tick(0);
    if(outcome==='insufficient') {await blocked;assert.equal(calls,1);}
    else {await saved;assert.equal(calls,2);}
});

test('excerpt verification uses the saved reply source',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({autoPDF:false});await f.ui.ready;f.data.excerpt_files=['reply.tex'];
    f.cardsTransform=packet=>({...packet,excerpt_sources:{'reply.tex':require('./review_positions').view(fs.readFileSync(path.join(f.root,'reply.tex'),'utf8')).body}});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const row=f.rows()[0].children[0].reviewTarget;
    let completed;const written=new Promise(r=>completed=r);f.batchHook=async(_,input)=>{f.edit.status='accepted';completed();return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});t.mock.timers.tick(0);await written;
    assert.equal(f.edit.status,'accepted');assert.equal(f.backendCalls.filter(c=>c.args.includes('decide-batch')).length,1);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('a conflict-shaped unknown error never causes an automatic second write',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    let calls=0,notify;const unknown=new Promise(r=>notify=r);
    f.vscode.window.showWarningMessage=async m=>{f.notices.push(m);if(m.includes('结果未知'))notify();};
    f.batchHook=async()=>{calls++;const error=new Error(JSON.stringify({error:'unknown failure',conflicts:[{id:'1',error:'conflict'}]}));error.exitCode=2;throw error;};
    for(const row of rows)await f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});
    t.mock.timers.tick(0);await unknown;assert.equal(calls,1);
    assert.equal(f.rows().length,0);f.context.subscriptions.forEach(item=>item.dispose());
});

test('MCP checks checked IDs and refuses a changed selection before dispatch',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    f.vscode.window.activeTextEditor=undefined;
    f.check([[rows[0],1]]);
    f.vscode.window.showQuickPick=async()=>assert.fail('unexpected confirmation');
    queueMicrotask(()=>f.check([[rows[0],0],[rows[1],1]]));
    await assert.rejects(require('./plugin_control').execute(f.vscode,f.context,f.root,
        {action:'request_editor_action',button:'reject_checked'},()=>true),/勾选的审核项已变化/);
    assert(!f.calls.some(([id])=>id==='localLatex.reviewCheckedReject'));
});

test('sidebar command opens the full workbench without changing manuscript or review data',async()=>{
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    const before=fs.readFileSync(f.file),data=JSON.stringify(f.allCards);
    await f.handlers.get('localLatex.reviewWorkbench')({sidebarCommand:'localLatex.paperBackground'});
    assert(f.calls.some(([command])=>command==='workbench.action.closePanel'));
    await f.receive({type:'ready',instance:'sidebar'});
    assert.equal(f.packets.findLast(m=>m.type==='sidebarFocus').command,'localLatex.paperBackground');
    assert(f.packets.some(m=>m.type==='content'));
    assert.deepEqual(fs.readFileSync(f.file),before);assert.equal(JSON.stringify(f.allCards),data);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('an unknown result in one project does not block a different project',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({autoPDF:false});await f.ui.ready;const first=f.rows()[0].children[0].reviewTarget;
    let calls=0,notify;const unknown=new Promise(r=>notify=r);f.vscode.window.showWarningMessage=async m=>{f.notices.push(m);if(m.includes('结果未知'))notify();};f.batchHook=async(_,input)=>{if(++calls===1)throw new Error('reply lost');return {accepted:input.items.map(item=>item.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...first,option:'A'});t.mock.timers.tick(0);await unknown;
    const other=fs.mkdtempSync(path.join(testRoot,'other-project-'));
    fs.copyFileSync(f.file,path.join(other,'paper.tex'));fs.copyFileSync(path.join(f.root,'reply.tex'),path.join(other,'reply.tex'));
    fs.mkdirSync(path.join(other,'.codex-review'),{recursive:true}); fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}');
    const uri=fsPath=>({scheme:'file',fsPath}),folderA={uri:uri(f.root)},folderB={uri:uri(other)};
    f.vscode.workspace.workspaceFolders=[folderA,folderB];f.vscode.RelativePattern=class {constructor(base){this.base=base;}};
    f.vscode.workspace.findFiles=async pattern=>[uri(path.join(pattern.base,'paper.tex')),uri(path.join(pattern.base,'reply.tex'))];
    f.vscode.workspace.getWorkspaceFolder=u=>u.fsPath.startsWith(other)?folderB:folderA;
    const documentB={...f.document,uri:uri(path.join(other,'paper.tex'))};f.vscode.workspace.openTextDocument=async u=>u.fsPath.startsWith(other)?documentB:f.document;
    f.vscode.workspace.textDocuments.push(documentB);f.vscode.window.activeTextEditor={...f.editor,document:documentB};
    await f.handlers.get('localLatex.openReviewList')();const second=f.rows()[0].children[0].reviewTarget;assert.equal(second.repo,other);
    await f.handlers.get('localLatex.inlineAccept')({...second,option:'A'});t.mock.timers.tick(0);await waitUntil(()=>calls===2 || f.notices.some(n=>n.includes('上一批结果尚未确认')));
    assert.equal(calls,2);f.context.subscriptions.forEach(item=>item.dispose());
});

test('a late reconciliation cannot clear an unknown result after its project closes',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const row=f.rows()[0].children[0].reviewTarget;await f.ui.open(row);await f.receive({type:'ready',instance:'page'});
    let calls=0;f.batchHook=async()=>{calls++;throw new Error('reply lost');};
    let reported;const unknown=new Promise(resolve=>reported=resolve),showWarning=f.vscode.window.showWarningMessage;
    f.vscode.window.showWarningMessage=message=>{const result=showWarning(message);if(message.includes('结果未知'))reported();return result;};
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});t.mock.timers.tick(0);await unknown;
    let release,started;const entered=new Promise(resolve=>started=resolve);f.statusHook=async()=>{started();await new Promise(resolve=>release=resolve);};
    const check=f.receive({type:'checkLastBatch',instance:'page',repo:f.root,owner:'.codex-review/state.json'});await entered;
    f.workspaceChanged({removed:[{uri:{fsPath:f.root}}]});release();await check;f.statusHook=undefined;
    await f.handlers.get('localLatex.openReviewList')();assert(!f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='1'));
    await f.handlers.get('localLatex.inlineAccept')({...row,option:'A'});t.mock.timers.tick(0);
    await waitUntil(()=>f.notices.some(n=>/待核对|尚未确认/.test(n)));assert.equal(calls,1);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('explicit batch is immediate and rejects any item already waiting', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(row=>row.reviewTarget),one=rows.find(r=>r.reviewTarget.id==='1'),two=rows.find(r=>r.reviewTarget.id==='2');
    const pending=f.handlers.get('localLatex.inlineAccept')({...one.reviewTarget,option:'A'});await new Promise(r=>setImmediate(r));
    f.select([one]);await f.handlers.get('localLatex.reviewCheckedAccept')();assert.equal(f.backendCalls.filter(c=>c.args.includes('decide-batch')).length,0);assert(!f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='1'));
    f.check([[one,false],[two,true]]);let calls=0, accepted;const saved=new Promise(resolve=>accepted=resolve);f.batchHook=async(_,input)=>{calls++;f.allCards[input.items[0].id].edit.status='accepted';accepted();return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.reviewCheckedAccept')();await saved;assert.equal(calls,1);assert.equal(f.allCards['2'].edit.status,'accepted');
    f.context.subscriptions.forEach(item=>item.dispose());await pending;assert.equal(f.allCards['1'].edit.status,'pending');
});

test('cancelling a waiting batch does not bypass an active write',async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    for(const id of ['2','3'])f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(r=>r.reviewTarget),row=id=>rows.find(r=>r.reviewTarget.id===id);
    let release,started,writes=0;const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    let finished;
    const second=new Promise(resolve=>{finished=resolve;});
    f.batchHook=async(_,input)=>{if(++writes===1){started();await gate;}for(const item of input.items)f.allCards[item.id].edit.status='accepted';if(writes===2)finished();return {accepted:input.items.map(item=>item.id)};};
    f.select([row('1')]);await f.handlers.get('localLatex.reviewCheckedAccept')();await entered;
    f.check([[row('1'),false],[row('2'),true]]);await f.handlers.get('localLatex.reviewCheckedAccept')();
    await f.handlers.get('localLatex.cancelQueuedAcceptance')();
    f.check([[row('2'),false],[row('3'),true]]);await f.handlers.get('localLatex.reviewCheckedAccept')();
    await new Promise(r=>setImmediate(r));assert.equal(writes,1);
    release();await second;assert.equal(writes,2);assert.equal(f.allCards['2'].edit.status,'pending');
    assert.deepEqual(f.backendCalls.filter(c=>c.args.includes('decide-batch')).map(c=>c.input.items.map(i=>i.id)),[['1'],['3']]);
    f.context.subscriptions.forEach(item=>item.dispose());
});

for(const readResult of ['success','failure']) test(`cancelled preflight ${readResult} does not hold later batches or report failure`,async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(r=>r.reviewTarget),row=id=>rows.find(r=>r.reviewTarget.id===id);
    let release,entered,hold=true,writes=0;
    const blocked=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
    f.cardsHook=async()=>{if(hold){hold=false;entered();await gate;if(readResult==='failure')throw Error('fixture late read failure');}};
    f.batchHook=async(_,input)=>{writes++;for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    f.select([row('1')]);await f.handlers.get('localLatex.reviewCheckedAccept')();await blocked;
    await f.handlers.get('localLatex.cancelQueuedAcceptance')();
    assert(f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='1'));
    f.check([[row('1'),false],[row('2'),true]]);await f.handlers.get('localLatex.reviewCheckedAccept')();
    try {await waitUntil(()=>writes===1);assert.equal(f.allCards['2'].edit.status,'accepted');assert.equal(f.allCards['1'].edit.status,'pending');}
    finally {release();f.context.subscriptions.forEach(item=>item.dispose());}
    await new Promise(r=>setImmediate(r));assert.equal(writes,1);assert(!f.notices.some(n=>n.includes('fixture late read failure')));
});

test('explicit batch remains atomic when one queued item changes', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;for(const id of ['2','3'])f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(row=>row.reviewTarget);
    let release,started,calls=0;const entered=new Promise(resolve=>started=resolve);
    f.batchHook=async(_,input)=>{calls++;await new Promise(resolve=>{release=resolve;started();});f.allCards['3'].edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...rows.find(r=>r.reviewTarget.id==='3').reviewTarget,option:'A'});
    t.mock.timers.tick(0);await entered;
    f.select(rows.filter(r=>['1','2'].includes(r.reviewTarget.id)));await f.handlers.get('localLatex.reviewCheckedAccept')();
    f.cardsTransform=packet=>{packet.edits['2'].versions.push('v2');packet.cards['2'].version='v2';return packet;};
    release();await waitUntil(()=>f.notices.some(n=>n.includes('本批未接收任何项')));
    assert.equal(calls,1);assert.equal(f.allCards['1'].edit.status,'pending');assert.equal(f.allCards['2'].edit.status,'pending');
    assert(f.notices.some(n=>n.includes('2 未接收：候选版本已变化')));f.context.subscriptions.forEach(item=>item.dispose());
});

test('visible workbench and explicit batch register during a held write in transaction order', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;for(const id of ['2','3'])f.allCards[id]=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});
    let release,started,calls=0;const entered=new Promise(r=>started=r);
    f.batchHook=async(_,input)=>{if(++calls===1)await new Promise(r=>{release=r;started();});for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    await f.receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});assert.equal(f.ui.workbench.active.id,'2');
    t.mock.timers.tick(0);await entered;
    await f.receive({type:'accept',instance:'page',id:'2',version:'v1',option:'B'});assert.equal(f.ui.workbench.active.id,'3');
    f.select([rows.find(r=>r.reviewTarget.id==='3')]);await f.handlers.get('localLatex.reviewCheckedAccept')();
    t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));assert.equal(calls,1);
    release();await waitUntil(()=>calls===3);
    const callsMade=f.backendCalls.filter(c=>c.args.includes('decide-batch')).map(c=>c.input.items.map(i=>[i.id,i.option]));
    assert.deepEqual(callsMade,[[['1','A']],[['3','A']],[['2','B']]]);
    for(const item of f.context.subscriptions)item.dispose();
});

test('cancelling a waiting explicit batch restores its rows before the earlier write completes', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});
    let release,started,calls=0;const entered=new Promise(r=>started=r);
    f.batchHook=async(_,input)=>{calls++;await new Promise(r=>{release=r;started();});f.edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...rows[0].reviewTarget,option:'A'});t.mock.timers.tick(0);await entered;
    f.select([rows[1]]);await f.handlers.get('localLatex.reviewCheckedAccept')();
    assert(!f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='2'));
    await f.receive({type:'cancelQueuedAcceptances',instance:'page'});
    assert(f.rows().flatMap(g=>g.children).some(r=>r.reviewTarget?.id==='2'));
    assert.equal(calls,1);release();await waitUntil(()=>f.edit.status==='accepted');
    assert.equal(calls,1);for(const item of f.context.subscriptions)item.dispose();
});

test('an expired second window remains cancellable while an earlier write is held', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    await f.ui.open(rows[0].reviewTarget);await f.receive({type:'ready',instance:'page'});
    let release,started,calls=0;const entered=new Promise(r=>started=r);
    f.batchHook=async(_,input)=>{calls++;if(calls===1)await new Promise(r=>{release=r;started();});for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...rows[0].reviewTarget,option:'A'});t.mock.timers.tick(0);await entered;
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'B'});t.mock.timers.tick(0);assert.equal(calls,1);await f.receive({type:'cancelQueuedAcceptances',instance:'page'});
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'B'});
    release();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
    assert.equal(calls,1);assert.equal(f.allCards['2'].edit.status,'pending');
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'B'});
    assert(f.notices.some(n=>n.includes('已待接收')));
    t.mock.timers.tick(0);await waitUntil(()=>calls===2);assert.equal(f.allCards['2'].edit.status,'accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

test('later queued intent follows a verified earlier own commit without accepting external source changes', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    let release,started,calls=0,completed;const entered=new Promise(r=>started=r),saved=new Promise(r=>completed=r);
    f.batchHook=async(_,input)=>{if(++calls===1){await new Promise(r=>{release=r;started();});f.edit.status='accepted';f.value+=' first accepted';fs.writeFileSync(f.file,f.value,'utf8');
        f.allCards['2'].source.text=f.value;f.cardsTransform=packet=>({...packet,sha256:'post-first',sources:{'paper.tex':f.value}});
        return {accepted:['1'],cards_packet:{session:'batch',sha256:'post-first',sources:{'paper.tex':f.value},edits:{'1':f.edit,'2':f.allCards['2'].edit},cards:{'2':f.allCards['2']}}};}
        f.allCards['2'].edit.status='accepted';completed();return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...rows[0].reviewTarget,option:'A'});t.mock.timers.tick(0);await entered;
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'B'});t.mock.timers.tick(0);release();await saved;assert.equal(calls,2);
    assert.equal(f.allCards['2'].edit.status,'accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

test('continuous acceptance rebases a queued independent item in the same block',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const second=structuredClone(f.data);second.original='Second sentence.';second.options=second.options.map(o=>({...o,after:o.label+' second.'}));
    second.candidate=second.options[0].after;second.source.start=Array.from(f.original.slice(0,f.original.indexOf(second.original))).length;second.source.end=second.source.start+second.original.length;f.allCards['2']=second;
    for(const card of Object.values(f.allCards)) {
        card.block={id:'same-block',kind:'paragraph',start:0,end:Array.from(f.value).length,marker_start:0,marker_end:Array.from(f.value).length,text:f.value,source_revision:'before'};
        card.edit.block_id='same-block';card.edit.anchor={start:card.source.start,end:card.source.end,block_snapshot:'before'};
    }
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);let release,started,finished,calls=0;
    const entered=new Promise(r=>started=r),done=new Promise(r=>finished=r);
    f.batchHook=async(_,input)=>{
        if(++calls===1)await new Promise(r=>{release=r;started();});
        const chosen=input.items[0],card=f.allCards[chosen.id],after=card.options.find(o=>o.label===chosen.option).after;
        f.value=f.value.replace(card.original,after);card.edit.status='accepted';fs.writeFileSync(f.file,f.value,'utf8');
        for(const peer of Object.values(f.allCards)) {
            peer.source.text=f.value;peer.block={...peer.block,text:f.value,end:Array.from(f.value).length,marker_end:Array.from(f.value).length};
            if(peer.edit.status==='pending') {
                peer.source.start=Array.from(f.value.slice(0,f.value.indexOf(peer.original))).length;peer.source.end=peer.source.start+peer.original.length;
                peer.edit.anchor={start:peer.source.start,end:peer.source.end,block_snapshot:'after'};
            }
        }
        const owner=path.join(f.root,'.codex-review/state.json');fs.writeFileSync(owner,'saved '+calls,'utf8');
        const packet={session:'batch',sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex'),sources:{'paper.tex':f.value},
            edits:Object.fromEntries(Object.entries(f.allCards).map(([id,c])=>[id,c.edit])),cards:Object.fromEntries(Object.entries(f.allCards).filter(([,c])=>c.edit.status==='pending'))};
        if(calls===2)finished();return {accepted:[chosen.id],cards_packet:structuredClone(packet)};
    };
    await f.handlers.get('localLatex.inlineAccept')({...rows[0].reviewTarget,option:'B'});t.mock.timers.tick(0);await entered;
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'A'});t.mock.timers.tick(0);release();await done;
    assert.equal(calls,2);assert.match(f.value,/Clearer sentence\. A second\./);assert(!f.notices.some(n=>n.includes('未接收')));
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('an own commit cannot advance a queued item whose block content changed',async t=>{
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].block={id:'block-2',start:0,end:1,marker_start:0,marker_end:1,text:'old',source_revision:'before'};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});const rows=f.rows()[0].children.filter(r=>r.reviewTarget);
    let release,started,calls=0;const entered=new Promise(r=>started=r);
    f.batchHook=async(_,input)=>{calls++;if(calls===1){await new Promise(r=>{release=r;started();});f.edit.status='accepted';
        f.allCards['2'].block.text='changed';f.cardsTransform=packet=>({...packet,sha256:'after'});
        return {accepted:['1'],cards_packet:{session:'batch',sha256:'after',sources:{'paper.tex':f.value},edits:{'1':f.edit,'2':f.allCards['2'].edit},cards:{'2':f.allCards['2']}}};}
        return {accepted:input.items.map(i=>i.id)};};
    await f.handlers.get('localLatex.inlineAccept')({...rows[0].reviewTarget,option:'A'});t.mock.timers.tick(0);await entered;
    await f.handlers.get('localLatex.inlineAccept')({...rows[1].reviewTarget,option:'B'});t.mock.timers.tick(0);release();
    await waitUntil(()=>f.notices.some(n=>n.includes('未接收')));assert.equal(calls,1);assert.equal(f.allCards['2'].edit.status,'pending');
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('acceptance queues during saved source synchronization and writes after it releases', async t => {
    t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');f.data.source.text=f.value;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(r=>r.reviewTarget);let started,release,written,calls=0;const entered=new Promise(r=>started=r),writeDone=new Promise(r=>written=r);
    f.syncHook=async()=>{await new Promise(r=>{release=r;started();});return {changed:false,items:[],conflicts:[]};};
    f.batchHook=async(_,input)=>{calls++;f.edit.status='accepted';written();return {accepted:input.items.map(i=>i.id)};};
    await f.saved();t.mock.timers.tick(0);await entered;
    await f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));assert.equal(calls,0);
    release();await writeDone;assert.equal(calls,1);assert.equal(f.edit.status,'accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

for(const mode of ['list','directory']) test(`${mode} prewrite EOL rejection leaves the batch available`,async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);f.select([row]);
    if(mode==='directory'){await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    let calls=0, accepted;
    const retried=new Promise(resolve=>{accepted=resolve;});
    f.batchHook=async(_,input)=>{
        if(++calls===1){const e=new Error(JSON.stringify({error:'fixture EOL rejected before transaction',code:'transaction_invalid_eol_before_start'}));e.exitCode=2;throw e;}
        f.edit.status='accepted';accepted();return {accepted:input.items.map(i=>i.id)};
    };
    const decide=()=>mode==='list'?f.handlers.get('localLatex.reviewCheckedAccept')():f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'}]});
    await decide();await waitUntil(()=>f.notices.length || f.packets.some(p=>p.error));
    if(mode==='directory')await waitUntil(()=>f.packets.findLast(p=>p.type==='busy')?.action===false);
    assert.equal(calls,1);assert.equal(f.edit.status,'pending');assert(!f.notices.some(n=>n.includes('结果未知')));
    assert(f.rows().flatMap(group=>group.children).some(item=>item.reviewTarget?.id==='1'));
    if(mode==='list')f.select(f.rows()[0].children.filter(item=>item.reviewTarget));
    await decide();await retried;assert.equal(calls,2);assert.equal(f.edit.status,'accepted');
    f.context.subscriptions.forEach(item=>item.dispose());
});

for(const invalid of ['exit','missing message']) test(`invalid EOL failure ${invalid} remains unknown`,async()=>{
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(item=>item.reviewTarget);f.select([row]);let calls=0;
    f.batchHook=async()=>{calls++;const detail={code:'transaction_invalid_eol_before_start'};if(invalid!=='missing message')detail.error='fixture';
        const e=new Error(JSON.stringify(detail));e.exitCode=invalid==='exit'?1:2;throw e;};
    await f.handlers.get('localLatex.reviewCheckedAccept')();await waitUntil(()=>f.notices.some(n=>n.includes('结果未知')));
    assert.equal(calls,1);assert.equal(f.edit.status,'pending');f.context.subscriptions.forEach(item=>item.dispose());
});

for (const mode of ['single','batch','directory']) test(`a ${mode} acceptance cancels a persistent writer wait and releases the operation`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);f.select([row]);let attempts=0, cancel, listener;
    let registered;
    const listening=new Promise(resolve=>{registered=resolve;});
    f.vscode.window.withProgress=async(options,action)=>{
        assert.equal(options.cancellable,true);
        const token={isCancellationRequested:false,onCancellationRequested:fn=>{
            if(options.title.includes('写锁')){listener=fn;registered();}
            return disposable();
        }};
        if(options.title.includes('写锁'))cancel=()=>{token.isCancellationRequested=true;listener?.();};
        return action({report(){}},token);
    };
    if(mode==='directory') {await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    const conflict=()=>{const e=new Error(JSON.stringify({error:'fixture writer busy',code:'decision_writer_busy_before_start'}));e.exitCode=2;return e;};
    let accepted;
    const retried=new Promise(resolve=>{accepted=resolve;});
    f.batchHook=async()=>{if(++attempts===1)throw conflict();f.edit.status='accepted';accepted();return {accepted:['1']};};
    const decide=()=>mode==='single'?f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'}):mode==='batch'?f.handlers.get('localLatex.reviewCheckedAccept')():
        f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'}]});
    const pending=decide();await pending;if(mode==='single')t.mock.timers.tick(0);await listening;assert(listener);cancel();
    assert.equal(attempts,1);assert.equal(f.edit.status,'pending');
    await waitUntil(()=>f.notices.some(message=>message.includes('已取消等待')) || f.packets.some(packet=>JSON.stringify(packet).includes('已取消等待')));
    if(mode==='batch')f.select(f.rows()[0].children.filter(r=>r.reviewTarget));
    await decide();if(mode==='single')t.mock.timers.tick(0);await retried;assert.equal(attempts,2);assert.equal(f.edit.status,'accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

for (const mode of ['single','batch','directory']) test(`a ${mode} acceptance retries only a proven pre-entry writer lock conflict`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);f.select([row]);let attempts=0, started;const firstAttempt=new Promise(r=>started=r);
    if(mode==='directory') {await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    const conflict=()=>{const e=new Error(JSON.stringify({error:'fixture writer busy',code:'decision_writer_busy_before_start'}));e.exitCode=2;return e;};
    f.batchHook=async()=>{if(++attempts===1){started();throw conflict();}f.edit.status='accepted';return {accepted:['1']};};
    const decide=()=>mode==='single'?f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'}):mode==='batch'?f.handlers.get('localLatex.reviewCheckedAccept')():
        f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'}]});
    const pending=decide();await pending;if(mode==='single')t.mock.timers.tick(0);
    await firstAttempt;for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    await decide();assert.equal(attempts,1);
    t.mock.timers.tick(250);await waitUntil(()=>attempts===2);
    assert.equal(attempts,2);assert.equal(f.edit.status,'accepted');
    for(const item of f.context.subscriptions)item.dispose();
});

test('cancellation after a retried write starts preserves its actual result', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);let attempts=0,cancel,listener,release,writeStarted,waitStarted;const writing=new Promise(r=>writeStarted=r), waiting=new Promise(r=>waitStarted=r);
    f.vscode.window.withProgress=async(options,action)=>{const token={isCancellationRequested:false,onCancellationRequested:fn=>{if(options.title.includes('写锁')){listener=fn;waitStarted();}return disposable();}};if(options.title.includes('写锁'))cancel=()=>{token.isCancellationRequested=true;listener?.();};return action({report(){}},token);};
    f.batchHook=async()=>{if(++attempts===1){const e=new Error(JSON.stringify({code:'decision_writer_busy_before_start'}));e.exitCode=2;throw e;}await new Promise(r=>{release=r;writeStarted();});f.edit.status='accepted';return {accepted:['1']};};
    const pending=f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});await pending;t.mock.timers.tick(0);await waiting;t.mock.timers.tick(250);await writing;
    cancel();release();await waitUntil(()=>f.edit.status==='accepted');assert.equal(attempts,2);assert(!f.notices.some(message=>message.includes('已取消等待')));
    for(const item of f.context.subscriptions)item.dispose();
});

for (const change of ['unknown error','wrong exit','wrong code','source','buffer','version','session','project','draft']) test(`single acceptance does not replay after ${change}`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);let attempts=0, signalAttempt;const attempted=new Promise(resolve=>signalAttempt=resolve);
    if(change==='draft') {await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    f.batchHook=async()=>{attempts++;signalAttempt();const error=new Error(change==='unknown error'?'disconnected':JSON.stringify({error:'fixture',code:change==='wrong code'?'other':'decision_writer_busy_before_start'}));error.exitCode=change==='wrong exit'?1:2;throw error;};
    const pending=f.handlers.get('localLatex.inlineAccept')({...row.reviewTarget,option:'A'});await pending;t.mock.timers.tick(0);await attempted;
    for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    if(change==='source') {f.value+=' changed';fs.writeFileSync(f.file,f.value,'utf8');}
    if(change==='buffer') f.document.isDirty=true;
    if(change==='version') f.edit.versions.push('v2');
    if(change==='session') {f.cardsTransform=packet=>({...packet,session:'next'});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});}
    if(change==='project') f.workspaceChanged({removed:[{uri:{fsPath:f.root}}]});
    if(change==='draft') await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:false});
    t.mock.timers.tick(250);await waitUntil(()=>f.notices.length>0);assert.equal(attempts,1);assert.equal(f.edit.status,'pending');
    assert(f.notices.some(message=>/fixture|disconnected|变化|新版|未保存|失配|同步|草稿/.test(message)));
    for(const item of f.context.subscriptions)item.dispose();
});

for (const mode of ['list','directory']) for (const change of ['source','buffer','version','session','project','draft','unknown']) test(`${mode} batch retry rejects ${change}`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children.find(row=>row.reviewTarget);f.select([row]);
    if(mode==='directory'||change==='draft') {await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});}
    let attempts=0,started;const entered=new Promise(r=>started=r);f.batchHook=async()=>{attempts++;started();const e=new Error(change==='unknown'?'connection lost':JSON.stringify({error:'fixture',code:'decision_writer_busy_before_start'}));e.exitCode=2;throw e;};
    const pending=mode==='list'?f.handlers.get('localLatex.reviewCheckedAccept')():f.receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'batch',items:[{id:'1',version:'v1',option:'A'}]});
    await entered;for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));
    if(change==='source') {f.value+=' changed';fs.writeFileSync(f.file,f.value,'utf8');}
    if(change==='buffer') f.document.isDirty=true;
    if(change==='version') f.edit.versions.push('v2');
    if(change==='session') {f.cardsTransform=packet=>({...packet,session:'next'});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});}
    if(change==='project') f.workspaceChanged({removed:[{uri:{fsPath:f.root}}]});
    if(change==='draft') await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:false});
    t.mock.timers.tick(250);await pending;await waitUntil(()=>f.notices.length || f.packets.some(p=>p.error));assert.equal(attempts,1);assert.equal(f.edit.status,'pending');
    assert(f.notices.length || f.packets.some(p=>p.error));
    for(const item of f.context.subscriptions)item.dispose();
});

test('a saved single acceptance refreshing its display does not block another exact acceptance', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const other=path.join(f.root,'other.tex');fs.writeFileSync(other,f.original,'utf8');
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.file='other.tex';
    const doc={uri:{scheme:'file',fsPath:other},isDirty:false,getText:()=>f.original,positionAt:x=>x,offsetAt:x=>x};
    f.vscode.workspace.textDocuments.push(doc);f.vscode.workspace.openTextDocument=async uri=>uri.fsPath===other?doc:f.document;
    f.cardsTransform=packet=>{packet.sources['other.tex']=f.original;return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const one={...f.ui.records.get('1').c,option:'A'},two={...f.ui.records.get('2').c,option:'A'};
    let refreshStart,releaseRefresh,secondStart,releaseSecond,block=false,calls=0;
    const refreshRunning=new Promise(r=>refreshStart=r),refreshGate=new Promise(r=>releaseRefresh=r),secondRunning=new Promise(r=>secondStart=r),secondGate=new Promise(r=>releaseSecond=r);
    f.cardsHook=async()=>{if(block){block=false;refreshStart();await refreshGate;}};
    f.batchHook=async(_,input)=>{if(++calls===1)block=true;else if(calls===2){secondStart();await secondGate;}for(const item of input.items)f.allCards[item.id].edit.status='accepted';return {accepted:input.items.map(i=>i.id)};};
    const first=f.handlers.get('localLatex.inlineAccept')(one);await first;t.mock.timers.tick(0);await refreshRunning;
    const second=f.handlers.get('localLatex.inlineAccept')(two);
    try {
        await second;t.mock.timers.tick(0);
        await secondRunning;assert.equal(calls,2,JSON.stringify(f.notices));releaseRefresh();await first;
        await f.handlers.get('localLatex.inlineAccept')(two);assert.equal(calls,2);
        assert(f.notices.some(n=>n.includes('本次操作未执行')));
    } finally {releaseRefresh();releaseSecond();await Promise.all([first,second]);for(const item of f.context.subscriptions)item.dispose();}
});

test('a repeated batch acceptance during a real write reports no second action and retains selection', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children.filter(row=>row.reviewTarget));
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.batchHook=async()=>{started();await gate;f.edit.status='accepted';f.allCards['2'].edit.status='accepted';return {accepted:['1','2']};};
    const first=f.handlers.get('localLatex.reviewCheckedAccept')();await running;
    try {
        await f.handlers.get('localLatex.reviewCheckedAccept')();
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
        assert(!f.rows().flatMap(g=>g.children).some(r=>['1','2'].includes(r.reviewTarget?.id)));
        assert.match(f.ui.reviewList.message,/已勾选 0 项/);
    } finally {release();await first;for(const item of f.context.subscriptions)item.dispose();}
});

test('a batch writer starting during sync preflight retains its lock and defers synchronization', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children.filter(row=>row.reviewTarget));
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();
    let preflight,releasePreflight,writing,releaseWrite,synchronized,reads=0,syncCalls=0;
    const preflightRunning=new Promise(r=>preflight=r),preflightGate=new Promise(r=>releasePreflight=r);
    const writeRunning=new Promise(r=>writing=r),writeGate=new Promise(r=>releaseWrite=r),syncDone=new Promise(r=>synchronized=r);
    const originalRead=fs.promises.readFile;let preflightBytes;
    fs.promises.readFile=async(...args)=>{
        if (path.resolve(String(args[0]))===path.resolve(f.file)) {
            reads++;
            if (reads===2) {preflightBytes=await originalRead(args[0]);preflight();await preflightGate;}
            if (reads>=2) return args[1] ? preflightBytes.toString('utf8') : preflightBytes;
        }
        return originalRead(...args);
    };
    f.batchHook=async()=>{writing();await writeGate;return {accepted:[]};};
    f.syncHook=async()=>{syncCalls++;synchronized();return {changed:false,items:[],conflicts:[]};};
    let first;
    try {
        t.mock.timers.tick(0);await preflightRunning;
        first=f.handlers.get('localLatex.reviewCheckedAccept')();await writeRunning;
        releasePreflight();for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
        assert.equal(syncCalls,0,'sync must not write while the batch owns the lock');
        await f.handlers.get('localLatex.reviewCheckedAccept')();
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
        assert(!f.rows().flatMap(g=>g.children).some(r=>['1','2'].includes(r.reviewTarget?.id)));
    } finally {
        releasePreflight();releaseWrite();if(first)await first;fs.promises.readFile=originalRead;
    }
    await syncDone;assert.equal(syncCalls,1);
    for(const item of f.context.subscriptions)item.dispose();
});

test('a finished sync refresh cannot make a later batch writer look like synchronization', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children.filter(row=>row.reviewTarget));
    let refreshStart,releaseRefresh,writeStart,releaseWrite,synced=false,writes=0,secondDone=false;
    const refreshRunning=new Promise(r=>refreshStart=r),refreshGate=new Promise(r=>releaseRefresh=r);
    const writeRunning=new Promise(r=>writeStart=r),writeGate=new Promise(r=>releaseWrite=r);
    f.syncHook=async()=>{synced=true;return {changed:false,items:[],conflicts:[]};};
    f.cardsHook=async()=>{if(synced){synced=false;refreshStart();await refreshGate;}};
    f.batchHook=async()=>{if(++writes===1){writeStart();await writeGate;}return {accepted:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();
    t.mock.timers.tick(0);await refreshRunning;
    const first=f.handlers.get('localLatex.reviewCheckedAccept')();await writeRunning;
    const second=f.handlers.get('localLatex.reviewCheckedAccept')().then(()=>{secondDone=true;});
    try {
        await waitUntil(()=>secondDone || f.notices.some(n=>n.includes('等待正文同步')));
        assert(secondDone,'a real batch writer must be rejected immediately');
        assert(!f.rows().flatMap(g=>g.children).some(r=>['1','2'].includes(r.reviewTarget?.id)));
        assert(!f.notices.some(n=>n.includes('等待正文同步')));
    } finally {releaseWrite();releaseRefresh();await Promise.all([first,second]);for(const item of f.context.subscriptions)item.dispose();}
    assert.equal(writes,1,'the rejected click must not execute after the refresh');
});

test('PDF sidebar resolves live cards, binds the exact option and refuses stale or foreign previews',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',versions:{1:'v1'},
        options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    const call=(overrides,action='review',option='B')=>f.ui.pdfReview({...meta,...overrides},'1',action,option,'请保留此处的定义');
    assert.equal((await call({})).options[1].label,'B');
    assert.equal((await call({anchorText:'original',quotes:{1:f.data.original}})).original,f.data.original);
    for(const change of [{repo:path.join(f.root,'other')},{state:'another.tex'},{session:'old'},{versions:{1:'v0'}},{quotes:{1:'stale'}}]){
        await assert.rejects(call(change,'note'));
        await assert.rejects(call(change,'handoff'));
        await assert.rejects(call(change,'accept'));
        await assert.rejects(call(change,'preview'));
    }
    await assert.rejects(call({},'accept','D'));
    assert(!f.backendCalls.some(x=>x.args.includes('decide-batch')||x.args.includes('feedback')));
    const saved=await call({},'note');
    assert.equal(saved.text,'请保留此处的定义');
    const input=f.backendCalls.find(x=>x.args.includes('feedback')).input;
    assert.equal(input.option,'B'); assert.equal(input.side,'candidate');
    assert.equal(input.quote,f.data.options[1].after);
    assert.equal(input.expected_session,'batch');
    assert.equal(input.purpose,'revision');
});
test('PDF sidebar shares workbench purposes and retries only the saved feedback handoff',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',versions:{1:'v1'},
        options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    const read=()=>f.ui.pdfReview(meta,'1','review');
    const handoff=()=>f.ui.pdfReview(meta,'1','handoff','B');
    assert.deepEqual(Object.keys((await read()).purposes),['revision','skill','personal','paper_requirements','paper_background','discussion']);
    await f.ui.pdfReview(meta,'1','note','B','这个公式怎么理解？','discussion');
    assert.deepEqual((await read()).notes,[{option:'B',text:'这个公式怎么理解？',purpose:'discussion'}]);
    const execute=f.vscode.commands.executeCommand;
    f.vscode.commands.executeCommand=async (...args)=>{
        if(args[0]==='chatgpt.addFileToThread') throw Error('attachment failed');
        return execute(...args);
    };
    await assert.rejects(handoff(),/attachment failed/);
    f.vscode.commands.executeCommand=execute;
    assert.match((await handoff()).message,/Codex 输入区/);
    const attachment=f.calls.findLast(call=>call[0]==='chatgpt.addFileToThread')[1].fsPath;
    assert.match(fs.readFileSync(attachment,'utf8'),/方案 B · 候选选区[\s\S]*意见用途：discussion\n作者意见：这个公式怎么理解？/);
    assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,1);
    f.statusSession='new-batch';
    await assert.rejects(handoff(),/批次已变化/);
    assert.equal(f.calls.filter(call=>call[0]==='chatgpt.addFileToThread').length,1);
});
test('PDF build returns the primary receipt before alternatives, and foreground notes can cancel them',async t=>{
    let release,signal,argv;
    const held=new Promise(resolve=>release=resolve);
    const f=hostFixture({sidecar:true,autoPDF:false,afterPDFReceipt:async(args,cancel)=>{
        argv=args;signal=cancel;await held;return '[]';
    }});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    try {
        const {c}=f.ui.records.get('1');
        const result=await f.ui.preview(c);
        assert.equal(result.status,'completed');
        assert.equal(argv[argv.indexOf('--prepare')+1],'1');
        assert.equal(signal.aborted,false);
        const meta={repo:f.root,state:c.owner,session:'batch',document:f.file,versions:{1:'v1'},
            options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
        const note=await f.ui.pdfReview(meta,'1','note','A','test');
        assert.equal(note.text,'test');
        assert(signal.aborted);
    } finally {release();await f.ui.whenPDFIdle();}
});
test('PDF viewport prepares alternatives before opening the sidebar, retaining every other selection',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false}), view=new AbortController();
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const base=f.ui.records.get('1');
    for (const id of ['2','3','4']) f.ui.records.set(id,{...base,c:{...base.c,id}});
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'paper.tex'),
        pdf:path.join(f.root,'.latex-build','review-diff','current','paper-review.pdf'),anchorText:'revised',
        versions:{1:'v1',2:'v1',3:'v1',4:'v1'},options:{1:'A',2:'B',3:'A',4:'A'},
        quotes:{1:f.data.options[0].after,2:f.data.options[1].after,3:f.data.options[0].after,4:f.data.options[0].after}};
    const calls=[];
    f.pdfHook=async(args,input)=>{
        const id=args[args.indexOf('--id')+1];
        calls.push({warm:args.includes('--warm'),id,options:Object.fromEntries(Object.entries(input).map(([k,v])=>[k,v.option]))});
    };
    const groups=[['2','4'],['3'],['1']];
    await f.ui.warmPDFPages(meta,groups,view.signal);
    await f.ui.whenPDFIdle();
    assert.deepEqual(calls.map(c=>c.id+c.options[c.id]),['2A','2C','3B','3C','1B','1C']);
    for (const call of calls) {
        assert(call.warm);
        assert.deepEqual(call.options,{...meta.options,[call.id]:call.options[call.id]});
    }
    await f.ui.pdfReview(meta,'1','review');
    await f.ui.whenPDFIdle();
    assert.equal(calls.length,6);
    const next={...meta,comparison:path.join(f.root,'1B','comparison.json'),
        options:{...meta.options,1:'B'},quotes:{...meta.quotes,1:f.data.options[1].after}};
    await f.ui.warmPDFPages(next,[['1'],['2']],view.signal,meta);
    await f.ui.whenPDFIdle();
    assert.deepEqual(calls.slice(6).map(c=>[c.id,c.options['1']]),[['2','B'],['2','B']]);
    assert(!f.backendCalls.some(x=>x.args.includes('decide-batch') || x.args.includes('feedback')));
});
test('PDF viewport ignores stale, untrusted, dirty or original views and yields when hidden',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false}), view=new AbortController();
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'paper.tex'),
        pdf:path.join(f.root,'.latex-build','review-diff','current','paper-review.pdf'),
        versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    let calls=0,signal,release;
    const held=new Promise(resolve=>release=resolve);
    f.pdfHook=async(args,input,cancel)=>{calls++;signal=cancel;await held;};
    const warm=(m=meta)=>f.ui.warmPDFPages(m,[['1']],view.signal);
    try {
        for (const change of [{session:'old'},{versions:{1:'old'}},{quotes:{1:'stale'}},{anchorText:'original'}])
            await warm({...meta,...change});
        f.document.isDirty=true; await warm(); f.document.isDirty=false;
        f.vscode.workspace.isTrusted=false; await warm(); f.vscode.workspace.isTrusted=true;
        assert.equal(calls,0);
        await warm();
        await f.ui.pdfReview(meta,'1','review');
        assert.equal(calls,1);
        assert.equal(signal.aborted,false);
        view.abort();
        assert(signal.aborted);
    } finally {release();await f.ui.whenPDFIdle();}
    assert.equal(calls,1);
});
test('PDF page change supersedes speculative work and a decision reaches validation without waiting for it',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false}), view=new AbortController();
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'.codex-review/state.json'))).digest('hex');
    f.data.sha256=digest;
    f.cardsTransform=packet=>({...packet,sha256:digest});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const base=f.ui.records.get('1');
    f.ui.records.set('2',{...base,c:{...base.c,id:'2'}});
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:f.file,
        pdf:path.join(f.root,'.latex-build','review-diff','current','paper-review.pdf'),anchorText:'revised',
        versions:{1:'v1',2:'v1'},options:{1:'A',2:'A'},quotes:{1:f.data.options[0].after,2:f.data.options[0].after}};
    let release,entered,first;
    const gate=new Promise(resolve=>release=resolve), started=new Promise(resolve=>entered=resolve);
    f.pdfHook=async(args,input,signal)=>{
        if (args[args.indexOf('--id')+1]==='2') {
            first=signal;
            await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
        } else {entered(signal);await gate;}
    };
    f.batchHook=async()=>{throw new Error('fixture stopped before commit');};
    try {
        await f.ui.warmPDFPages(meta,[['2']],view.signal);
        await f.ui.warmPDFPages(meta,[['1']],view.signal);
        assert(first.aborted);
        const signal=await started;
        await assert.rejects(f.ui.pdfReview(meta,'1','accept','B'),/fixture stopped before commit/);
        assert(signal.aborted);
        assert.equal(f.data.edit.status,'pending');
    } finally {view.abort();release();await f.ui.whenPDFIdle();}
});
test('PDF sidebar warms unpublished alternatives and yields to a foreground note',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'paper.tex'),
        pdf:path.join(f.root,'.latex-build','review-diff','current','paper-review.pdf'),
        versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    let entered,release;
    const started=new Promise(resolve=>entered=resolve), held=new Promise(resolve=>release=resolve);
    const calls=[];
    f.pdfHook=async(args,input,signal)=>{
        calls.push(input);entered({args,signal});await held;
    };
    try {
        await f.ui.pdfReview(meta,'1','review');
        const {args,signal}=await started;
        assert(args.includes('--warm'));
        assert.deepEqual(calls[0]['1'],{version:'v1',option:'B'});
        assert.equal(signal.aborted,false);
        const saved=await f.ui.pdfReview(meta,'1','note','A','保持用语');
        assert.equal(saved.text,'保持用语');
        assert.equal(signal.aborted,true);
    } finally {release();await f.ui.whenPDFIdle();}
    assert.equal(calls.length,1);
});
test('PDF sidebar can finish an in-flight choice and still validates the foreground selection',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'paper.tex'),
        pdf:path.join(f.root,'.latex-build','review-diff','current','paper-review.pdf'),
        versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    let entered,release;
    const started=new Promise(resolve=>entered=resolve), held=new Promise(resolve=>release=resolve);
    const calls=[];
    f.pdfHook=async(args,input,signal)=>{
        if(args.includes('--warm')) {calls.push('warm '+input['1'].option);entered(signal);await held;}
        else {
            const request=JSON.parse(fs.readFileSync(args[args.indexOf('--request-file')+1],'utf8'));
            calls.push('show '+request.choices['1'].option);
        }
    };
    await f.ui.pdfReview(meta,'1','review');
    const signal=await started;
    const result=f.ui.pdfReview(meta,'1','preview','B');
    try {
        await waitUntil(()=>fs.existsSync(path.join(f.root,'.latex-build','review-diff','paper-selection.json')));
        assert.equal(signal.aborted,false);
    } finally {release();}
    assert.equal((await result).status,'updated');
    await new Promise(resolve=>setImmediate(resolve));
    await f.ui.whenPDFIdle();
    assert.deepEqual(calls,['warm B','show B','warm C']);
});
test('PDF sidebar coalesces preview choices without blocking notes or opening another viewer',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'paper.tex'),
        versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.options[0].after},anchorText:'revised'};
    const preview=label=>f.ui.pdfReview(meta,'1','preview',label);
    const builds=[];
    let start,release;
    const entered=new Promise(r=>start=r),gate=new Promise(r=>release=r);
    f.pdfHook=async args=>{
        const packet=JSON.parse(fs.readFileSync(args[args.indexOf('--request-file')+1],'utf8'));
        builds.push(packet.choices['1']);
        if(builds.length===1){start();await gate;}
    };
    const first=preview('B');
    await entered;
    let last;
    try {
        const saved=await f.ui.pdfReview(meta,'1','note','B','独立批注');
        assert.equal(saved.text,'独立批注');
        assert.equal(f.backendCalls.find(row=>row.args.includes('feedback')).input.quote,f.data.options[1].after);
        last=preview('C');
    } finally {release();}
    assert.equal((await first).status,'superseded');
    assert.equal((await last).status,'updated');
    assert.deepEqual(builds,[{version:'v1',option:'B'},{version:'v1',option:'C'}]);
    assert(!f.backendCalls.some(row=>row.args.includes('decide-batch')));
    assert(!f.calls.some(args=>args.includes('vscode.openWith')));
    f.pdfHook=async()=>{throw new Error('preview compile failed');};
    await assert.rejects(preview('A'),/preview compile failed/);
});
test('PDF sidebar respects the original projection and follow switch, and refuses a different root',async t=>{
    const f=hostFixture({sidecar:true});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',document:path.join(f.root,'different.tex'),
        versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.original},anchorText:'original'};
    const config=f.vscode.workspace.getConfiguration, settings={'reviewPDF.anchorText':'original'};
    f.vscode.workspace.getConfiguration=()=>({get:(key,fallback)=>settings[key]??config().get(key,fallback)});
    const preview=()=>f.ui.pdfReview(meta,'1','preview','B');
    assert.equal((await preview()).status,'original');
    settings['reviewPDF.anchorText']='revised';settings['reviewPDF.followPreview']=false;
    assert.equal((await preview()).status,'manual');
    settings['reviewPDF.followPreview']=true;
    await assert.rejects(preview(),/编译入口/);
    assert(!f.backendCalls.some(row=>row.args.some(arg=>String(arg).endsWith('review_pdf.py'))));
});
test('PDF sidebar receipt does not await a running option preview',async t=>{
    const f=hostFixture({autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'.codex-review/state.json'))).digest('hex');
    f.data.sha256=digest;
    f.cardsTransform=packet=>({...packet,sha256:digest});
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',versions:{1:'v1'},options:{1:'A'},
        document:f.file,quotes:{1:f.data.options[0].after},anchorText:'revised'};
    let start,release;
    const entered=new Promise(r=>start=r),gate=new Promise(r=>release=r);
    f.pdfHook=async()=>{start();await gate;};
    f.batchHook=async (_args,input,onReceipt)=>{
        assert.deepEqual(input.items,[{id:'1',version:'v1',option:'B'}]);
        f.data.edit.status='accepted';
        onReceipt({type:'durable',applied:true,session:'batch',base_state:digest,items:input.items});
        return {accepted:['1']};
    };
    const pending=f.ui.pdfReview(meta,'1','preview','B');
    await entered;
    try {
        assert.deepEqual(await f.ui.pdfReview(meta,'1','accept','B'),{accepted:true});
        await waitUntil(()=>!f.ui.records.has('1'));
    } finally {release();}
    assert.equal((await pending).status,'superseded');
});
test('PDF acceptance confirms the selected option at durable receipt before card refresh',async t=>{
    const f=hostFixture({autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const digest=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'.codex-review/state.json'))).digest('hex');
    f.data.sha256=digest;
    f.cardsTransform=packet=>({...packet,sha256:digest});await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',versions:{1:'v1'},options:{1:'A'},quotes:{1:f.data.original},anchorText:'original'};
    const updates=[];
    const followed=[];
    t.mock.method(require('./pdf_viewer'),'get',()=>({
        syncDecisions:()=>updates.push(f.ui.closedPDFItems(meta)),
        captureAdvance:(c,session)=>option=>followed.push([c.id,session,option,f.ui.records.has(c.id)])
    }));
    let release,finish;
    const gate=new Promise(resolve=>{release=resolve;});
    const finished=new Promise(resolve=>{finish=resolve;});
    f.batchHook=async (_args,input,onReceipt)=>{
        assert.deepEqual(input.items,[{id:'1',version:'v1',option:'C'}]);
        assert.deepEqual(f.ui.closedPDFItems(meta),[]);
        f.data.edit.status='accepted';
        onReceipt({type:'durable',applied:true,session:'batch',base_state:digest,items:input.items});
        await gate;finish();return {accepted:['1']};
    };
    try {
        assert.deepEqual(await f.ui.pdfReview(meta,'1','accept','C'),{accepted:true});
        assert.deepEqual(updates,[['1']]);
        assert.deepEqual(followed,[]);
        assert.deepEqual(f.ui.closedPDFItems({...meta,versions:{1:'other'}}),[]);
        await assert.rejects(f.ui.pdfReview(meta,'1','accept','C'));
    } finally {release();}
    await finished;
    await waitUntil(()=>!f.ui.records.has('1'));
    assert.deepEqual(followed,[['1','batch','C',false]]);
});

test('reopened PDF hides only closed items from the matching review, even with hidden dirty cards',async t=>{
    const f=hostFixture({sidecar:true,autoPDF:false});
    t.after(()=>f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const meta={repo:f.root,state:'.codex-review/state.json',session:'batch',versions:{
        1:'v1',2:'v2',3:'v3',4:'v4',5:'v5',6:'v6'
    }};
    f.document.isDirty=true;
    f.cardsTransform=packet=>{
        Object.assign(packet.edits,{
            2:{...f.edit,status:'accepted',versions:['v2']},
            3:{...f.edit,status:'accepted',versions:[],accepted_fact:{version:'v3',option:'B'}},
            4:{...f.edit,status:'rejected',versions:['v4']},
            5:{...f.edit,status:'accepted',versions:['newer']}
        });
        return packet;
    };
    await f.ui.refresh({repo:f.root,owner:meta.state});
    assert.deepEqual(f.ui.closedPDFItems(meta),['2','3','4','6']);
    for(const change of [{repo:path.join(f.root,'other')},{session:'another'},{state:'main.tex'}])
        assert.deepEqual(f.ui.closedPDFItems({...meta,...change}),[]);
});

test('note reuses an unchanged card and binds its source and session', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false}); await f.ui.ready;
    f.data.options[0].changes=[{old_start:2,new_start:3}];
    const owner=path.join(f.root,'.codex-review','state.json');
    f.data.sha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex');
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].reviewTarget; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    const before=f.backendCalls.length;
    await f.receive({type:'note',instance:'page',id:c.id,version:c.version,side:'original',text:'Check this'});
    const calls=f.backendCalls.slice(before), feedback=calls.find(call=>call.args.includes('feedback'));
    assert(feedback); assert(!calls.some(call=>call.args.includes('inspect')));
    assert.equal(feedback.input.expected_session,'batch');
    assert.equal(feedback.input.expected_source_revision,require('node:crypto').createHash('sha256').update(f.original,'utf8').digest('hex'));
    assert.deepEqual(f.ui.records.get(c.id).data.options[0].changes,[{old_start:2,new_start:3}]);
    assert(f.packets.some(packet=>packet.type==='noteSaved'));
    for(const item of f.context.subscriptions)item.dispose();
});

test('a decision on another row rechecks a packet loaded after an annotation', async t => {
    const ownerName = '.codex-review/state.json';
    const f = hostFixture({sidecar:true,autoPDF:false,beforeFeedback:() => fs.writeFileSync(owner,'fixture owner','utf8')});
    t.after(() => f.context.subscriptions.forEach(item=>item.dispose()));
    await f.ui.ready;
    const owner = path.join(f.root,ownerName);
    const revision = () => require('node:crypto').createHash('sha256').update(fs.readFileSync(owner)).digest('hex');
    f.data.sha256 = revision();
    f.allCards['9'] = {...structuredClone(f.data),id:'9'};
    let invalid = false;
    f.cardsTransform = packet => {
        packet.sha256 = revision();
        Object.assign(packet,{acceptance_sources:packet.sources,excerpt_sources:{},stage_sources:{}});
        for(const card of Object.values(packet.cards)) card.sha256=packet.sha256;
        if(invalid) packet.cards['9'].options[0].after += ' Changed candidate';
        return packet;
    };
    await f.ui.refresh({repo:f.root,owner:ownerName});
    const target = id => f.rows()[0].children.find(row=>row.reviewTarget.id===id).reviewTarget;
    await f.ui.open(target('1'));await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'note',instance:'page',id:'1',version:'v1',side:'original',text:'Check this'});
    const start=f.backendCalls.length;
    await f.ui.open(target('9'));
    assert(f.backendCalls.slice(start).some(call=>call.args.includes('cards')));
    invalid=true;
    fs.writeFileSync(owner,'external state','utf8');
    f.select([f.rows()[0].children.find(row=>row.reviewTarget.id==='9')]);
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    await waitUntil(()=>f.notices.some(text=>text.includes('未接收') || text.includes('已变化')));
    assert(!f.backendCalls.slice(start).some(call=>call.args.includes('decide-batch')));
});

test('note commit rejects changed question evidence and consumes its one-use ticket', async () => {
    const {sha} = require('./review_host_transaction');
    const execute = operation => require('./plugin_control').execute(f.vscode, f.context, f.root, operation, () => true);
    const f = hostFixture({sidecar:true, autoPDF:false, beforeFeedback: async input => {
        const operation = {action:'review', method:'commit_note', ticket:input.host_commit, state:f.data.sha256,
            file:'paper.tex', source_revision:input.expected_source_revision,
            checks:[{file:'paper.tex', sha256:sha(f.original)}, {file:'question.md', sha256:sha('first wording')}]};
        await assert.rejects(execute({...operation, ticket:'unknown'}), /凭据已失效/);
        await assert.rejects(execute(operation), /来源或编辑区已变化/);
        await assert.rejects(execute(operation), /凭据已失效/);
        throw Error('question changed before commit');
    }});
    await f.ui.ready;
    fs.writeFileSync(path.join(f.root, 'question.md'), 'changed wording');
    const owner = path.join(f.root, '.codex-review', 'state.json');
    const initial = fs.readFileSync(owner);
    f.data.sha256 = sha(initial);
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const c = f.rows()[0].children[0].reviewTarget;
    await f.ui.open(c);
    await f.receive({type:'ready', instance:'page'});
    await f.receive({type:'note', instance:'page', id:c.id, version:c.version, side:'original', text:'Author note'});
    assert(f.packets.some(packet => packet.error && packet.message.includes('question changed before commit')));
    assert(!f.packets.some(packet => packet.type === 'noteSaved'));
    assert.deepEqual(fs.readFileSync(owner), initial);
    for (const item of f.context.subscriptions) item.dispose();
});

for (const outcome of ['saved', 'stale', 'sync-failed']) test(`note validates during in-flight source sync: ${outcome}`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].reviewTarget;
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let begin,release;const started=new Promise(r=>begin=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{begin();await gate;if(outcome==='sync-failed')throw Error('fixture sync failure');return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');f.data.source.text=f.value;
    await f.saved();t.mock.timers.tick(0);await started;
    if(outcome==='stale')f.edit.versions.push('v2');
    const pending=f.receive({type:'note',instance:'page',id:c.id,version:c.version,side:'original',text:'Keep this note'});
    await pending;
    const writes=f.backendCalls.filter(call=>call.args.includes('feedback'));
    if(outcome!=='stale') {
        assert.equal(writes.length,1);assert.equal(writes[0].input.id,c.id);assert.equal(writes[0].input.version,c.version);
        assert.equal(writes[0].input.quote,f.data.original);assert.equal(f.edit.requests[0].text,'Keep this note');
        assert(f.packets.some(packet=>packet.type==='noteSaved'));
    } else {
        assert.equal(writes.length,0);assert.equal(f.edit.requests.length,0);
        assert(f.packets.some(packet=>packet.type==='result' && packet.error));
    }
    release();
    for(const item of f.context.subscriptions)item.dispose();
});

test('note does not wait for a sync from an earlier batch of the same project', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const scope={repo:f.root,owner:'.codex-review/state.json'};await f.ui.refresh(scope);
    const c=f.rows()[0].children[0].reviewTarget;await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let begin,release;const started=new Promise(r=>begin=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{begin();await gate;return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');f.data.source.text=f.value;
    await f.saved();t.mock.timers.tick(0);await started;
    try {
        f.cardsTransform=packet=>({...packet,session:'next-batch'});
        await f.ui.refresh(scope);
        await f.receive({type:'note',instance:'page',id:c.id,version:c.version,session:'batch',side:'original',text:'Next batch note'});
        assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,0);
        assert(f.packets.some(packet=>packet.type==='result' && packet.error && packet.message.includes('批注未保存')));
    } finally {release();for(const item of f.context.subscriptions)item.dispose();}
});

for(const operation of ['note','accept']) test(`${operation} completes while saved-source planning is held`,async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children[0],c=row.reviewTarget;
    await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let begin,release;const started=new Promise(r=>begin=r),gate=new Promise(r=>release=r);
    f.syncHook=async()=>{begin();await gate;return {changed:false,items:[],conflicts:[]};};
    f.batchHook=async(_,input)=>{f.edit.status='accepted';return {accepted:input.items.map(item=>item.id)};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');f.data.source.text=f.value;
    await f.saved();t.mock.timers.tick(0);await started;
    try {
        if(operation==='note') {
            await f.receive({type:'note',instance:'page',id:c.id,version:c.version,side:'original',text:'Concurrent note'});
            assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,1);
            assert(f.packets.some(packet=>packet.type==='noteSaved'));
        } else {
            f.select([row]);await f.handlers.get('localLatex.reviewCheckedAccept')();
            await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')) || f.notices.some(message=>message.includes('未接收')));
            assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
            assert.equal(f.edit.status,'accepted');
        }
    } finally {release();for(const item of f.context.subscriptions)item.dispose();}
});

test('note does not wait through a different active review write', async () => {
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const rows=f.rows()[0].children.filter(row=>row.reviewTarget);f.select(rows);
    const c=rows[0].reviewTarget;await f.ui.open(c);await f.receive({type:'ready',instance:'page'});
    let begin,release;const started=new Promise(r=>begin=r),gate=new Promise(r=>release=r);
    f.batchHook=async()=>{begin();await gate;return {accepted:[]};};
    const batch=f.handlers.get('localLatex.reviewCheckedAccept')();await started;
    try {
        await f.receive({type:'note',instance:'page',id:c.id,version:c.version,side:'original',text:'Do not write'});
        assert.equal(f.backendCalls.filter(call=>call.args.includes('feedback')).length,0);
        assert(f.packets.some(packet=>packet.type==='result' && packet.error && packet.message.includes('本次操作未执行')));
    } finally {release();await batch;for(const item of f.context.subscriptions)item.dispose();}
});

test('finishing a sync refresh does not release a concurrent batch write lock', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children.filter(row=>row.reviewTarget));
    await f.ui.open(f.rows()[0].children[0].reviewTarget);await f.receive({type:'ready',instance:'page'});
    let refreshStart,releaseRefresh,writeStart,releaseWrite,synced=false;
    const refreshRunning=new Promise(r=>refreshStart=r),refreshGate=new Promise(r=>releaseRefresh=r);
    const writeRunning=new Promise(r=>writeStart=r),writeGate=new Promise(r=>releaseWrite=r);
    f.syncHook=async()=>{synced=true;return {changed:false,items:[],conflicts:[]};};
    f.cardsHook=async()=>{if(synced){synced=false;refreshStart();await refreshGate;}};
    f.batchHook=async()=>{writeStart();await writeGate;return {accepted:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;await f.saved();
    t.mock.timers.tick(0);await refreshRunning;
    const first=f.handlers.get('localLatex.reviewCheckedAccept')();await writeRunning;
    try {
        releaseRefresh();await new Promise(resolve=>setImmediate(resolve));
        await f.handlers.get('localLatex.reviewCheckedAccept')();
        assert.equal(f.backendCalls.filter(call=>call.args.includes('decide-batch')).length,1);
        assert(!f.rows().flatMap(g=>g.children).some(r=>['1','2'].includes(r.reviewTarget?.id)));
    } finally {releaseWrite();await first;for(const item of f.context.subscriptions)item.dispose();}
});

test('a stale selected version cannot enter batch acceptance', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.select(f.rows()[0].children);f.edit.versions.push('v2');f.data.version='v2';
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));
    await waitUntil(()=>f.notices.some(n=>n.includes('已变化')));
    for(const item of f.context.subscriptions)item.dispose();
});

test('batch draft warning locates only the still-current unsaved review without writing', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children[0];f.select([row]);await f.ui.open(row.reviewTarget);await f.receive({type:'ready',instance:'page'});
    await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:false,noteDirty:true});
    let resolveWarning,warning;f.vscode.window.showWarningMessage=(message,action)=>{warning={message,action};return new Promise(r=>resolveWarning=r);};
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    assert.equal(warning.action,'定位');assert.match(warning.message,/未保存草稿/);
    assert(!f.backendCalls.some(call=>call.args.includes('decide-batch')));
    resolveWarning('定位');await waitUntil(()=>f.packets.some(p=>p.type==='locateDraft'));
    const located=f.packets.findLast(p=>p.type==='locateDraft');
    assert.deepEqual([located.c.repo,located.c.owner,located.c.id,located.c.version,located.session],[f.root,'.codex-review/state.json','1','v1','batch']);
    assert.match(f.ui.reviewList.message,/已勾选 1 项/);
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:false,noteDirty:false});
    const count=f.packets.filter(p=>p.type==='locateDraft').length;resolveWarning('定位');await new Promise(r=>setImmediate(r));
    assert.equal(f.packets.filter(p=>p.type==='locateDraft').length,count);
    await f.receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:false,noteDirty:true});
    await f.handlers.get('localLatex.reviewCheckedAccept')();
    f.ui.workbench.setRecords(new Map([['1',{c:{...row.reviewTarget,version:'v2'},data:f.data}]]));
    resolveWarning('定位');await new Promise(r=>setImmediate(r));
    assert.equal(f.packets.filter(p=>p.type==='locateDraft').length,count);
    for(const item of f.context.subscriptions)item.dispose();
});

test('a read-only refresh does not block an independent acceptance or restore stale cards', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    const other=path.join(f.root,'other.tex');fs.writeFileSync(other,f.original,'utf8');
    f.allCards['2']=structuredClone(f.data);f.allCards['2'].edit.file='other.tex';
    const doc={uri:{scheme:'file',fsPath:other},isDirty:false,getText:()=>f.original,positionAt:x=>x,offsetAt:x=>x};
    f.vscode.workspace.textDocuments.push(doc);f.vscode.workspace.openTextDocument=async uri=>uri.fsPath===other?doc:f.document;
    f.cardsTransform=packet=>{packet.sources['other.tex']=f.original;return packet;};
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const selected={...f.ui.records.get('2').c,option:'A'};
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.cardsHook=async()=>{started();await gate;};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');const pending=f.saved();await running;
    let entered;
    const deciding=new Promise(resolve=>{entered=resolve;});
    f.decideHook=async()=>{entered();};
    const decision=f.handlers.get('localLatex.inlineAccept')(selected);await decision;t.mock.timers.tick(0);
    assert(!f.notices.some(n=>n.includes('当前审核操作尚未结束')));
    f.cardsHook=undefined;release();await pending;await deciding;await waitUntil(()=>f.allCards['2'].edit.status==='accepted');
    assert(!f.ui.records.has('2'));for(const item of f.context.subscriptions)item.dispose();
});

test('a failed concurrent write does not discard an interrupted read-only refresh', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let started,release,reads=0;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.cardsHook=async()=>{if(++reads===1){started();await gate;}};
    f.batchHook=async()=>{throw Error('fixture write failed');};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');const pending=f.saved();await running;
    f.ui.reviewList.selection=[f.rows()[0].children.find(x=>x.reviewTarget?.id==='2')];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    const manual=f.handlers.get('localLatex.reviewListReject')();await waitUntil(()=>f.notices.some(n=>n.includes('fixture write failed')));
    release();await Promise.all([pending,manual]);await waitUntil(()=>f.ui.records.get('1')?.data.source.text===f.value);
    for(const item of f.context.subscriptions)item.dispose();
});

for (const blockedRead of [1,2]) test(`a later exact acceptance cancels display read ${blockedRead} without a stale warning`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children[0],c=row.command.arguments[0];f.ui.reviewList.selection=[row];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    let reads=0,started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.inspectHook=async()=>{if(++reads===blockedRead){started();await gate;}return f.data;};
    const opening=f.ui.open(c);await running;
    f.batchHook=async()=>{f.edit.status='accepted';return {accepted:['1']};};
    const decision=f.handlers.get('localLatex.reviewListAccept')();await waitUntil(()=>f.edit.status==='accepted');
    release();await Promise.all([opening,decision]);
    assert.equal(f.edit.status,'accepted');assert.equal(f.panels,0);
    assert(!f.notices.some(n=>n.includes('该项已有新版或审核决定')));
    for(const item of f.context.subscriptions)item.dispose();
});

test('an externally stale display still reports its error', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0];f.inspectHook=()=>({...f.data,edit:{...f.edit,status:'accepted'}});
    await assert.rejects(f.ui.open(c),/该项已有新版或审核决定/);
    for(const item of f.context.subscriptions)item.dispose();
});

test('a later decision does not hide an unrelated display read failure', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row=f.rows()[0].children[0],c=row.command.arguments[0];f.ui.reviewList.selection=[row];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    let started,release;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.inspectHook=async()=>{started();await gate;throw Error('fixture read failed');};
    const opening=f.ui.open(c);await running;
    f.batchHook=async()=>{f.edit.status='accepted';return {accepted:['1']};};
    const decision=f.handlers.get('localLatex.reviewListAccept')();await waitUntil(()=>f.edit.status==='accepted');
    release();await assert.rejects(opening,/fixture read failed/);await decision;
    for(const item of f.context.subscriptions)item.dispose();
});

test('an expired window waits for a manual operation and then synchronizes', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,autoPDF:false});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    let started,release,synced;const running=new Promise(r=>started=r),done=new Promise(r=>synced=r);
    f.batchHook=async()=>{started();await new Promise(r=>release=r);f.allCards['2'].edit.status='rejected';return {};};
    f.syncHook=async()=>{synced();return {changed:false,items:[],conflicts:[]};};
    const row=f.rows()[0].children.find(x=>x.reviewTarget?.id==='2');f.ui.reviewList.selection=[row];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    const manual=f.handlers.get('localLatex.reviewListReject')();await running;
    t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));
    assert(!f.backendCalls.some(call=>call.args.includes('sync-saved')));
    release();await manual;await done;for(const item of f.context.subscriptions)item.dispose();
});

test('a second expired window is not lost while an older synchronization is running', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const inputs=[];let started,release,finished;const running=new Promise(r=>started=r),done=new Promise(r=>finished=r);
    f.syncHook=async(_,input)=>{inputs.push(input);if(inputs.length===1){started();await new Promise(r=>release=r);}else finished();return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' First.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();t.mock.timers.tick(0);await running;
    f.value=f.original+' Second.';fs.writeFileSync(f.file,f.value,'utf8');const later=f.saved();await later;
    t.mock.timers.tick(0);await new Promise(r=>setImmediate(r));release();await later;await done;
    assert.equal(inputs.length,2);assert.equal(inputs[1].sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex'));
    for(const item of f.context.subscriptions)item.dispose();
});

test('saved source retries a competing writer without another event and uses the latest save', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    let waiting;
    const retryScheduled=new Promise(resolve=>waiting=resolve), syncStatus=f.ui.workbench.syncStatus;
    f.ui.workbench.syncStatus=(scope,message)=>{syncStatus(scope,message);if(message.includes('等待写锁'))waiting();};
    let calls=0, resolveDone; const done=new Promise(resolve=>{resolveDone=resolve;});
    f.syncHook=async (_,input)=>{calls++; if(calls===1) throw Error('{"error":"另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。"}'); resolveDone(input); return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' First.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    f.value=f.original+' Latest.';fs.writeFileSync(f.file,f.value,'utf8');
    t.mock.timers.tick(0);await retryScheduled;t.mock.timers.tick(250);
    const input=await done;
    assert.equal(input.sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex'));
    assert.equal(calls,2);assert(!f.notices.some(n=>n.includes('自动同步未完成')));
});

test('stale saved-source plan is retried after a foreground write', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true});await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0,scheduled,finished;const waiting=new Promise(r=>scheduled=r),done=new Promise(r=>finished=r);
    const status=f.ui.workbench.syncStatus;
    f.ui.workbench.syncStatus=(scope,message)=>{status(scope,message);if(message.includes('等待重新同步'))scheduled();};
    f.syncHook=async(_,input)=>{if(++calls===1)throw Error('Concurrent source/state modification; no source writes');finished(input);return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' Saved.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    t.mock.timers.tick(0);await waiting;t.mock.timers.tick(250);const input=await done;
    assert.equal(calls,2);assert.equal(input.sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex'));
    assert(!f.notices.some(message=>message.includes('自动同步未完成')));
    for(const item of f.context.subscriptions)item.dispose();
});

test('competing writer preserves a second save for its own window', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0, resolveDone; const done=new Promise(resolve=>{resolveDone=resolve;});
    f.syncHook=async (_,input)=>{if(++calls===1) throw Error('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。'); resolveDone(input); return {changed:false,items:[],conflicts:[]};};
    f.value=f.original+' First.'; fs.writeFileSync(f.file,f.value,'utf8'); await f.saved();
    t.mock.timers.tick(0);await waitUntil(()=>calls===1);await new Promise(resolve=>setImmediate(resolve));
    f.value=f.original+' Second.'; fs.writeFileSync(f.file,f.value,'utf8'); await f.saved();
    t.mock.timers.tick(250);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
    t.mock.timers.tick(299750);const input=await done;
    assert.equal(input.sources['paper.tex'],require('node:crypto').createHash('sha256').update(f.value,'utf8').digest('hex')); assert.equal(calls,2);
});

test('competing writer retry does not apply to a changed batch', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0, observed; const readNew=new Promise(resolve=>{observed=resolve;});
    f.syncHook=async ()=>{calls++; throw Error('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。');};
    f.value=f.original+' First.'; fs.writeFileSync(f.file,f.value,'utf8'); await f.saved();
    t.mock.timers.tick(0);await waitUntil(()=>calls===1);await new Promise(resolve=>setImmediate(resolve));
    f.cardsTransform=packet=>{packet.session='new-batch'; observed(); return packet;};
    t.mock.timers.tick(250);await readNew;await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls,1); assert(!f.notices.some(n=>n.includes('自动同步未完成')));
});

test('competing writer retry does not apply after switching projects', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0; f.syncHook=async ()=>{calls++; throw Error('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。');};
    f.value=f.original+' First.'; fs.writeFileSync(f.file,f.value,'utf8'); await f.saved();
    t.mock.timers.tick(0);await waitUntil(()=>calls===1);await new Promise(resolve=>setImmediate(resolve));
    const other=path.join(f.root,'other'); fs.mkdirSync(other); fs.mkdirSync(path.join(other,'.codex-review'));
    fs.writeFileSync(path.join(other,'.codex-review','state.json'),'{}','utf8');
    fs.writeFileSync(path.join(other,'paper.tex'),f.original,'utf8');
    await f.ui.refresh({repo:other,owner:'.codex-review/state.json'});
    t.mock.timers.tick(350);await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
});

test('automatic synchronization reports non-lock errors', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let calls=0; f.syncHook=async ()=>{calls++; throw Error('Permission denied');};
    f.value=f.original+' Saved.'; fs.writeFileSync(f.file,f.value,'utf8'); await f.saved();
    t.mock.timers.tick(0);await waitUntil(()=>f.notices.some(n=>n.includes('Permission denied')));
    assert.equal(calls,1); assert(f.notices.some(n=>n.includes('自动同步未完成') && n.includes('Permission denied')));
});

test('automatic synchronization reports source read errors while queuing', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const promises=require('node:fs/promises'), read=promises.readFile;
    t.mock.method(promises,'readFile',async (...args)=>{
        if (args[0]===f.file) throw Object.assign(new Error('source read denied'),{code:'EACCES'});
        return read(...args);
    });
    await f.saved();
    assert(f.notices.some(n=>n.includes('自动同步未完成') && n.includes('source read denied')));
    for(const item of f.context.subscriptions)item.dispose();
});

for (const saveAgain of [false, true]) test(`formal PDF ${saveAgain ? 'is invalidated by a new save' : 'survives retry of the same save'}`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({sidecar:true,questionStore:true,autoPDF:false}); await f.ui.ready;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    let calls=0, firstSeen, retrySeen, synced, allow=false;
    const first=new Promise(resolve=>{firstSeen=resolve;});
    const retry=new Promise(resolve=>{retrySeen=resolve;}), done=new Promise(resolve=>{synced=resolve;});
    f.syncHook=async()=>{
        if(!allow){
            if(++calls===1) firstSeen();
            if(calls===2) retrySeen();
            throw Error('另一个审核写入或缓存清理正在进行；未覆盖数据，请待其结束后重试。');
        }
        synced();return {changed:false,items:[],conflicts:[]};
    };
    f.value=f.original+' First.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();
    t.mock.timers.tick(0);await first;assert.equal(calls,1);await new Promise(resolve=>setImmediate(resolve));
    let started,release;const running=new Promise(resolve=>{started=resolve;}),gate=new Promise(resolve=>{release=resolve;});
    f.pdfHook=async()=>{started();await gate;};
    await f.receive({type:'sourcePDF',id:c.id,version:c.version,option:'A'});await running;
    if(saveAgain){f.value=f.original+' Second.';fs.writeFileSync(f.file,f.value,'utf8');await f.saved();}
    t.mock.timers.tick(250);if(!saveAgain) await retry; else await new Promise(resolve=>setImmediate(resolve));
    release();await f.ui.whenPDFIdle();
    assert.equal(f.packets.some(p=>p.type==='pdfStatus' && p.message==='正式 PDF 最新；不含未接收候选'),!saveAgain);
    allow=true;t.mock.timers.tick(saveAgain?299750:250);await done;
});

test('a second saved source during reconciliation is handled after the first', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    let release, started, secondDone; const ready = new Promise(resolve => {started = resolve;}), completed=new Promise(resolve=>secondDone=resolve); const inputs = [];
    f.syncHook = async (_, input) => {
        inputs.push(input.sources['paper.tex']);
        if (inputs.length === 1) {started(); await new Promise(resolve => {release = resolve;});}
        else secondDone();
        return {changed:false, items:[], conflicts:[]};
    };
    f.value = f.original + ' First.'; fs.writeFileSync(f.file, f.value, 'utf8');
    const first = f.saved();await first;t.mock.timers.tick(0);await ready;
    f.value = f.original + ' Second.'; fs.writeFileSync(f.file, f.value, 'utf8');
    const second = f.saved(); release(); await second;t.mock.timers.tick(0);await completed;
    assert.equal(inputs.length, 2); assert.notEqual(inputs[0], inputs[1]);
});

test('a delayed save event still reconciles a source rendered during earlier work', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    let release, started, secondDone; const ready = new Promise(resolve => {started = resolve;}), completed=new Promise(resolve=>secondDone=resolve); const inputs = [];
    f.syncHook = async (_, input) => {
        inputs.push(input.sources['paper.tex']);
        if (inputs.length === 1) {started(); await new Promise(resolve => {release = resolve;});}
        else secondDone();
        return {changed:false, items:[], conflicts:[]};
    };
    f.value = f.original + ' First.'; fs.writeFileSync(f.file, f.value, 'utf8');
    const first = f.saved();await first;t.mock.timers.tick(0);await ready;
    f.value = f.original + ' Second.'; fs.writeFileSync(f.file, f.value, 'utf8');
    release(); await first; assert.equal(inputs.length, 1);
    await f.saved();t.mock.timers.tick(0);await completed;assert.notEqual(inputs[0], inputs[1]);
});

test('manual rebase previews exact current selection and applies without a second question', async () => {
    const f=hostFixture(); await f.ui.ready;
    f.data.block={id:'block-1',text:'Manual source.\n',source_revision:'r1'}; f.data.edit.block_id='block-1';
    f.data.source_match=false; f.data.conflict='Changed';
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.rows()[0].children[0].command.arguments[0]; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    f.manualHook=async args=>args.includes('--apply') ? {card:{...f.data,version:'v2',source_match:true,edit:{...f.edit,versions:['v1','v2']}},owner_text:'state'} : {id:'1'};
    f.vscode.window.showWarningMessage=async()=>assert.fail('unexpected confirmation');
    const message={type:'manualRebase',instance:'page',id:'1',version:'v1',block_id:'block-1',source_revision:'r1',start:0,end:14,quote:'Manual source.',
        options:f.data.options.map(o=>({label:o.label,after:o.after}))};
    await f.receive(message);
    const applied=f.backendCalls.find(call=>call.args.includes('manual-rebase') && call.args.includes('--apply'));
    assert(applied); assert.equal(applied.input.source_revision,'r1'); assert.equal(applied.input.quote,'Manual source.');
    assert.equal(applied.input.options.length,3);
});

test('manual PDF commands coalesce with accepted refresh without holding the decision busy state', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    const c = f.rows()[0].children[0].command.arguments[0];
    await f.ui.preview(c); // Establish the document association before the next compilation.
    let release, started;
    const running = new Promise(resolve => {started = resolve;});
    const gate = new Promise(resolve => {release = resolve;});
    let builds = 0;
    f.pdfHook = async () => {if (++builds === 1) {started(); await gate;}};
    const preview = f.handlers.get('localLatex.inlinePreview');
    const first = preview(c); await running;
    const second = preview(c), third = preview(c);
    await new Promise(resolve => setImmediate(resolve));
    try {
        await f.ui.accept({...c, option: 'B'});
        assert.equal(f.edit.status, 'accepted', 'acceptance completes while the compiler is still waiting');
        assert.equal(builds, 1, 'pending manual and automatic requests cannot run alongside the active build');
        await f.ui.whenPDFPrepared();
    } finally {release();}
    await Promise.all([first, second, third]); await f.ui.whenPDFIdle();
    assert.equal(builds, 2, 'only the active build and latest pending document update run');
    assert(!f.notices.some(m => /当前审核操作尚未结束/.test(m)));
    assert(f.backendCalls.findLast(call => call.args.some(a => String(a).endsWith('review_pdf.py'))).args.includes('--refresh-accepted'));
});

test('accepted PDF refresh reports success even when no active candidate remains', async () => {
    const f = hostFixture({questionStore:true}); await f.ui.ready;
    const c = f.ui.records.get('1').c;
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    await f.ui.preview(c);
    await f.ui.accept({...c,option:'A'}); await f.ui.whenPDFPrepared(); await f.ui.whenPDFIdle();
    assert.equal(f.ui.records.size,0);
    assert.equal(f.packets.filter(packet=>packet.type==='pdfStatus').at(-1).message,'PDF 最新');
});

test('formal PDF request leaves a waiting automatic review publication valid', async () => {
    const f=hostFixture({questionStore:true}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c, next=f.ui.records.get('2').c;
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'}); await f.ui.preview(c);
    let started,release; const running=new Promise(r=>started=r), gate=new Promise(r=>release=r);
    let request;
    f.pdfHook=async args=>{if(args.includes('--refresh-accepted')) {request=args[args.indexOf('--request-file')+1];started();await gate;}};
    await f.ui.accept({...c,option:'A'}); await f.ui.whenPDFPrepared(); await running;
    const before=fs.readFileSync(request,'utf8');
    try {
        f.allCards['2'].source.text=f.value;fs.writeFileSync(f.file,f.value,'utf8');
        await f.ui.open(next); await f.receive({type:'ready',instance:'page'});
        const configuration=f.vscode.workspace.getConfiguration;
        f.vscode.workspace.getConfiguration=()=>({get:(key,fallback)=>key==='reviewPDF.followPreview' ? false : configuration().get(key,fallback)});
        await f.receive({type:'preview',instance:'page',id:next.id,version:next.version,option:'B'});
        await waitUntil(()=>f.packets.some(p=>p.type==='pdfStatus' && /PDF 待更新：2/.test(p.message)));
        assert.equal(fs.readFileSync(request,'utf8'),before);
        await f.receive({type:'sourcePDF',id:next.id,version:next.version,option:'A'});
        await waitUntil(()=>f.packets.some(p=>p.type==='pdfStatus' && /正式 PDF 待更新/.test(p.message)));
        assert.equal(fs.readFileSync(request,'utf8'),before);
    } finally {release();}
    await f.ui.whenPDFIdle();
});

test('successive accepted PDF generations share one slot without an old completion cancelling the new one', async () => {
    const f=hostFixture({questionStore:true}); await f.ui.ready;
    const second=structuredClone(f.data); second.original='Second sentence.';
    second.source.start=Array.from(f.original.slice(0,f.original.indexOf('Second'))).length;
    second.source.end=second.source.start+Array.from(second.original).length;
    f.allCards['2']=second; await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c1=f.ui.records.get('1').c, c2=f.ui.records.get('2').c;
    f.pdfHook=async()=>({shown_ids:['1','2']}); await f.ui.preview(c1);
    let release,started;const running=new Promise(r=>started=r), gate=new Promise(r=>release=r), requests=[];
    f.pdfHook=async args=>{if(args.includes('--refresh-accepted')) {
        const file=args[args.indexOf('--request-file')+1],token=args[args.indexOf('--request-token')+1];requests.push({file,token});
        if(requests.length===1){started();await gate;}
    }};
    await f.ui.accept({...c1,option:'A'});await f.ui.whenPDFPrepared();await running;
    const first=requests[0];
    try {
        second.source.text=f.value;fs.writeFileSync(f.file,f.value,'utf8');
        await f.ui.accept({...c2,option:'B'});await f.ui.whenPDFPrepared();
        const next=JSON.parse(fs.readFileSync(first.file,'utf8'));
        assert.notEqual(next.token,first.token);
        release();await f.ui.whenPDFIdle();
        assert.equal(requests.length,2);assert.equal(requests[1].file,first.file);
        assert.equal(JSON.parse(fs.readFileSync(first.file,'utf8')).token,requests[1].token);
    } finally {release();}
});

for (const slot of ['missing','replaced']) for (const decision of ['accept','reject']) test(`a ${slot} PDF intent does not interrupt the next ${decision} refresh`, async t => {
    const f=hostFixture({questionStore:true});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const first=f.ui.records.get('1').c, second=f.ui.records.get('2').c;
    f.pdfHook=async()=>({shown_ids:['1','2']});await f.ui.preview(first);
    let release,started;const running=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    let intent;f.pdfHook=async args=>{if(args.includes('--refresh-accepted')){intent=args[args.indexOf('--request-file')+1];started();await gate;}};
    await f.ui.accept({...first,option:'A'});await f.ui.whenPDFPrepared();await running;
    f.allCards['2'].source.text=f.value;fs.writeFileSync(f.file,f.value,'utf8');
    if(slot==='replaced') fs.writeFileSync(intent,JSON.stringify({token:'another-generation'}),'utf8');
    else {
        const promises=require('node:fs/promises'),original=promises.lstat;
        t.mock.method(promises,'lstat',async (...args)=>{if(args[0]===intent) {const error=new Error('missing fixture');error.code='ENOENT';throw error;}return original(...args);});
    }
    try {
        await f.ui[decision]({...second,option:'A'});
        assert.equal(f.allCards['2'].edit.status,decision==='accept' ? 'accepted' : 'rejected');
        assert.equal(f.ui.records.size,0);
        if(slot==='replaced') assert.equal(JSON.parse(fs.readFileSync(intent,'utf8')).token,'another-generation');
    } finally {release();}
    await f.ui.whenPDFIdle();
});

test('batch rejection marks an associated PDF stale and an older build cannot restore latest status', async () => {
    const f=hostFixture({questionStore:true}); await f.ui.ready;
    const c=f.ui.records.get('1').c;
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'}); await f.ui.preview(c);
    let started, release;
    const running=new Promise(resolve=>{started=resolve;}), gate=new Promise(resolve=>{release=resolve;});
    f.pdfHook=async()=>{started(); await gate;};
    const old=f.ui.preview(c); await running;
    f.ui.reviewList.selection=[f.rows()[0].children[0]];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    f.batchHook=async()=>{f.edit.status='rejected'; return {};};
    await f.handlers.get('localLatex.reviewListReject')();
    assert.match(f.packets.filter(packet=>packet.type==='pdfStatus').at(-1).message,/PDF 待更新/);
    release(); await old; await f.ui.whenPDFIdle();
    assert(!f.packets.filter(packet=>packet.type==='pdfStatus').at(-1).message.includes('PDF 最新'));
});

test('single rejection invalidates an in-flight review PDF for other items', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c1=f.ui.records.get('1').c, c2=f.ui.records.get('2').c;
    await f.ui.open(c2); await f.receive({type:'ready',instance:'page'});
    let started,release; const running=new Promise(r=>started=r), gate=new Promise(r=>release=r);
    f.pdfHook=async()=>{started(); await gate; return {shown_ids:['1','2'],inputs:{items:{'1':{version:'v1',option:'A'},'2':{version:'v1',option:'A'}}}};};
    const build=f.ui.preview(c2); await running; await f.ui.reject(c1); release(); await build; await f.ui.whenPDFIdle();
    assert(!f.packets.some(p=>p.type==='pdfStatus' && p.message==='PDF 最新'));
    assert.deepEqual(f.context.workspaceState.get('reviewPDFMeta',{}),{});
});

test('rejecting another candidate does not cancel a formal source PDF', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data); await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    let started,release; const running=new Promise(r=>started=r), gate=new Promise(r=>release=r);
    f.pdfHook=async()=>{started(); await gate;};
    await f.receive({type:'sourcePDF',id:c.id,version:c.version,option:'A'}); await running;
    f.ui.reviewList.selection=[f.rows()[0].children.find(row=>row.reviewTarget?.id==='2')];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    f.batchHook=async()=>{f.allCards['2'].edit.status='rejected';return {};};
    await f.handlers.get('localLatex.reviewListReject')(); release(); await f.ui.whenPDFIdle();
    assert.equal(f.packets.filter(p=>p.type==='pdfStatus').at(-1).message,'正式 PDF 最新；不含未接收候选');
    assert(f.calls.some(call=>call[0]==='vscode.openWith'));
});

test('accepting a candidate invalidates an in-flight formal source PDF', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    const c=f.ui.records.get('1').c; await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    let started,release; const running=new Promise(r=>started=r), gate=new Promise(r=>release=r);
    f.pdfHook=async()=>{started(); await gate;};
    await f.receive({type:'sourcePDF',id:c.id,version:c.version,option:'A'}); await running;
    await f.ui.accept({...c,option:'A'}); release(); await f.ui.whenPDFIdle();
    assert(!f.packets.some(p=>p.type==='pdfStatus' && p.message==='正式 PDF 最新；不含未接收候选'));
    assert(!f.calls.some(call=>call[0]==='vscode.openWith'));
});

for (const action of ['reject', 'delete']) test(`first PDF snapshot is invalidated by batch ${action} and a later build succeeds`, async () => {
    const f=hostFixture({questionStore:true,autoPDF:false}); await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c;
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    let started, release;
    const running=new Promise(resolve=>{started=resolve;}), gate=new Promise(resolve=>{release=resolve;});
    f.pdfHook=async()=>{started(); await gate; return {shown_ids:['1','2'],inputs:{items:{'1':{version:'v1',option:'A'},'2':{version:'v1',option:'A'}}}};};
    const old=f.ui.preview(c); await running;
    f.ui.reviewList.selection=[f.rows()[0].children.find(row=>row.reviewTarget?.id==='2')];f.check(f.ui.reviewList.selection.map(row=>[row,1]));
    f.vscode.window.showQuickPick=async choices=>choices.find(x=>x.label==='删除审核项');
    f.batchHook=async()=>{if(action==='delete') delete f.allCards['2']; else f.allCards['2'].edit.status='rejected'; return {};};
    await f.handlers.get(action==='delete' ? 'localLatex.reviewListDelete' : 'localLatex.reviewListReject')();
    release(); await old; await f.ui.whenPDFIdle();
    assert(!f.packets.some(packet=>packet.type==='pdfStatus' && packet.message==='PDF 最新'));
    assert.deepEqual(f.context.workspaceState.get('reviewPDFMeta', {}), {});
    f.pdfHook=async()=>({shown_ids:['1'],inputs:{items:{'1':{version:'v1',option:'A'}}}});
    await f.ui.preview(c); await f.ui.whenPDFIdle();
    assert.equal(f.packets.filter(packet=>packet.type==='pdfStatus').at(-1).message,'PDF 最新');
    assert.equal(Object.keys(f.context.workspaceState.get('reviewPDFMeta', {})).length,1);
});

test('failed accepted PDF refresh retains the failure status', async () => {
    const f = hostFixture({questionStore:true}); await f.ui.ready;
    const c = f.ui.records.get('1').c;
    await f.ui.open(c); await f.receive({type:'ready',instance:'page'});
    await f.ui.preview(c); f.pdfHook = async () => {throw new Error('fixture PDF failed');};
    await f.ui.accept({...c,option:'A'}); await f.ui.whenPDFPrepared(); await f.ui.whenPDFIdle();
    assert.match(f.packets.filter(packet=>packet.type==='pdfStatus').at(-1).message,/已有 PDF 为旧版.*fixture PDF failed/);
});

test('PDF associations belong to the current review session', async () => {
    const f = hostFixture({questionStore:true}); await f.ui.ready;
    const first = f.ui.records.get('1').c;
    await f.ui.preview(first);
    const calls = () => f.backendCalls.filter(call => call.args.some(a => String(a).endsWith('review_pdf.py')));
    assert.equal(calls().length, 1);
    f.cardsTransform = packet => ({...packet, session:'new-batch'});
    f.data.version = 'v2'; f.edit.versions = ['v2'];
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const current = f.ui.records.get('1').c;
    await f.handlers.get('localLatex.inlineLocatePDF')(current);
    assert(f.notices.some(message => /尚无该文件的审核 PDF/.test(message)));
    await f.ui.accept({...current, option:'A'}); await f.ui.whenPDFIdle();
    assert.equal(calls().length, 1, 'acceptance in a new batch cannot update the previous batch PDF');
    f.cardsTransform = packet => ({...packet, session:'third-batch'});
    f.edit.status = 'pending'; f.edit.versions = ['v3']; f.data.version = 'v3';
    f.value = f.original;
    await f.ui.refresh({repo:f.root, owner:'.codex-review/state.json'});
    const next = f.ui.records.get('1').c;
    await f.ui.preview(next);
    await f.ui.accept({...next, option:'B'}); await f.ui.whenPDFPrepared(); await f.ui.whenPDFIdle();
    assert.equal(calls().length, 3, 'new session establishes its own association and updates it after acceptance');
    assert(calls().at(-1).args.includes('--refresh-accepted'));
});

test('formal PDF action remains available for a conflicted candidate and never changes its decision', async () => {
    const f = hostFixture(); await f.ui.ready;
    const c = f.rows()[0].children[0].command.arguments[0];
    f.data.source_match = false; f.data.conflict = 'Exact anchored span is missing or ambiguous (0 matches)';
    await f.ui.open(c);
    await f.receive({type: 'ready'});
    await f.receive({type: 'sourcePDF', id: c.id, version: c.version, option: 'B'});
    assert(f.packets.some(m => m.type === 'actionResult' && m.action === 'sourcePDF'), 'the nonblocking action releases its own button');
    // Resolving the root and writing the request happen before the queued compiler.
    await new Promise(resolve => {
        f.pdfHook = async () => {resolve();};
    });
    await f.ui.whenPDFIdle();
    const call = f.backendCalls.find(call => call.args.some(a => String(a).endsWith('review_pdf.py')));
    assert(call.args.includes('--source-only'));
    assert.equal(f.edit.status, 'pending');
    assert.equal(f.value, f.original);
    assert(!f.notices.some(message => /当前正文失配/.test(message)));
});

for (const decision of ['accept', 'reject']) for (const autoPDF of [true, false]) test(`fixed review ${decision}, auto PDF ${autoPDF}, exact notes and handoff without native boxes`, async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture({autoPDF}); await f.ui.ready;
    assert.deepEqual(f.notices, []);
    assert.deepEqual(f.trees, ['texscholar.reviewList']);
    assert(f.calls.some(c => c[0] === 'texscholar.reviewList.focus'));
    assert(!f.calls.some(c => c[0] === 'showTextDocument'));
    const row = f.rows()[0].children[0], c = row.command.arguments[0];
    assert.match(row.label, /^1 ·/);
    await f.handlers.get(row.command.command)(c); await f.receive({type: 'ready'});
    await f.handlers.get('localLatex.inlineReviewAt')(c);
    assert.equal(f.panels, 1, 'legacy entry opens the same fixed page, not an inline box');
    assert.equal(f.selectionHandler, undefined, 'tree commands do not bounce through a source-editor selection');
    const at = f.original.indexOf('First');
    const beforeLocate = f.backendCalls.length;
    await f.receive({type: 'source', id: c.id, version: c.version});
    const located = f.calls.findLast(call => call[0] === 'showTextDocument');
    assert.equal(located[1], f.document, 'source action opens the actual manuscript document');
    assert.deepEqual(located[2], {preview: false, viewColumn: 1});
    assert.equal(f.editor.selection.start, at, 'backend code point offsets map to the correct editor position after an emoji');
    assert.equal(f.editor.selection.end, at);
    assert(f.backendCalls.slice(beforeLocate).every(call => call.args.includes('inspect')), 'locating source performs only read-only inspection, no review write or PDF build');
    assert.equal(f.value, f.original); assert.equal(f.edit.status, 'pending');
    f.data.source_match = false;
    await assert.rejects(f.ui.accept({...c, option: 'B'}), /当前正文失配.*1.*paper\.tex/);
    f.data.source_match = true;
    f.editor.selection = {start: at, end: at + 5, isEmpty: false};
    await f.ui.annotate(c);
    const selection = f.packets.findLast(m => m.type === 'sourceSelection').selection;
    assert.equal(selection.value.slice(selection.start, selection.end), 'First');
    await f.receive({type: 'note', id: '1', version: 'v1', ...selection, text: '请更准确。'});
    assert.equal(f.edit.requests[0].quote, 'First');
    assert.equal(f.edit.requests[0].side, 'original');
    f.edit.requests.push({id:'old',version:'v1',side:'original',quote:'First',text:'旧批注',status:'open',held:true});
    f.allCards['2']={...f.data,edit:{...f.edit,file:'second.tex',requests:[{id:'other',version:'v1',side:'original',quote:'First',text:'请更准确。',status:'open'}]}};
    const before = f.backendCalls.length;
    await f.ui.addRequests();
    assert(f.calls.some(c => c[0] === 'chatgpt.addFileToThread'));
    assert(!f.calls.some(c => /send|submit|paste/i.test(c[0])));
    const attachment = f.calls.find(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath;
    assert(fs.readFileSync(attachment, 'utf8').includes('请更准确。'));
    const content = fs.readFileSync(attachment, 'utf8');
    assert(content.includes('read_personal_prompts') && content.includes('read_paper_background'));
    assert(!content.includes('Better sentence.') && !content.includes('Original 2'), 'attachment excludes original and candidate prose');
    assert(!content.includes('other item'));
    await f.ui.addRequests(c);
    const scoped = fs.readFileSync(f.calls.findLast(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
    assert(scoped.includes('请更准确。') && !scoped.includes('同一版本另一个方案的要求'));
    assert(!scoped.includes('other item'), 'combined action must not export another item');
    assert(!scoped.includes('first-receipt') && !scoped.includes('other-receipt'), 'no receipt may claim unseen prose');
    assert(scoped.includes('不传 known_feedback') && scoped.includes('read_feedback'));
    const exact = {id:'1',version:'v1',file:f.edit.file,kind:f.edit.kind,source:'requests',note:f.edit.requests[0]};
    const second={id:'2',version:'v1',file:'second.tex',kind:f.edit.kind,source:'requests',note:f.allCards['2'].edit.requests[0]};
    await f.ui.addRequests(c, [exact,second], 'batch');
    const selected = fs.readFileSync(f.calls.findLast(c => c[0] === 'chatgpt.addFileToThread')[1].fsPath, 'utf8');
    assert.equal((selected.match(/作者意见：请更准确。/g) || []).length,2); assert(selected.includes('旧批注'), 'an open note held on the current candidate keeps its hold status');
    assert(!selected.includes('Note 4') && !selected.includes('other item') && !selected.includes('Candidate 4'));
    const selectedCount = f.calls.filter(c => c[0] === 'chatgpt.addFileToThread').length;
    await assert.rejects(f.ui.addRequests(c, [exact], 'old-batch'), /批次已变化/);
    await assert.rejects(f.ui.addRequests(c, [{...exact,version:'old'}], 'batch'), /已变化/);
    const snapshot=structuredClone(exact); f.edit.requests[0].text='已被修改';
    await assert.rejects(f.ui.addRequests(c, [snapshot], 'batch'), /已变化/);
    f.edit.requests[0].text=snapshot.note.text;
    assert.equal(f.calls.filter(c => c[0] === 'chatgpt.addFileToThread').length, selectedCount);
    const sent = f.calls.filter(c => c[0] === 'chatgpt.addFileToThread').length;
    await assert.rejects(f.ui.addRequests({...c, version: 'outdated'}, [{...exact,version:'old'}], 'batch'), /已变化/);
    assert.equal(f.calls.filter(c => c[0] === 'chatgpt.addFileToThread').length, sent);
    f.allCards['2'].edit.status='accepted';
    await assert.rejects(f.ui.addRequests(c, [second], 'batch'), /已变化/);
    assert(!f.backendCalls.slice(0, before).some(c => c.args.some(a => String(a).endsWith('review_pdf.py'))));
    await f.ui.preview(c); await f.ui.preview(c);
    assert.equal(f.calls.filter(c => c[0] === 'workbench.action.moveEditorToNewWindow').length, 1);
    f.document.isDirty = true; await assert.rejects(f.ui.accept({...c, option: 'B'}), /未保存/); f.document.isDirty = false;
    f.value += 'manual'; await assert.rejects(f.ui.accept({...c, option: 'B'}), /同步/); f.value = f.original;
    await f.ui.refresh(c);
    await f.receive({type: decision, id: '1', version: 'v1', option: 'B'});if(decision==='accept')t.mock.timers.tick(0);await waitUntil(()=>f.edit.status===(decision==='accept'?'accepted':'rejected'));await waitUntil(()=>f.ui.records.size===0);await new Promise(r=>setImmediate(r)); await f.ui.whenPDFPrepared(); await f.ui.whenPDFIdle();
    assert.equal(f.edit.status, decision === 'accept' ? 'accepted' : 'rejected');
    assert.equal(f.value, decision === 'accept' ? f.original.replace('First sentence.', 'Clearer sentence.') : f.original);
    assert.equal(f.rows().length, 0);
    assert.equal(f.backendCalls.filter(c => c.args.includes(decision==='accept'?'decide-batch':'decide')).length, 1);
    assert.equal(f.backendCalls.filter(c => c.args.some(a => String(a).endsWith('review_pdf.py'))).length, 2 + Number(decision === 'accept' && autoPDF));
    assert.equal(fs.existsSync(path.join(f.root, '.git')), false);
    assert(!f.calls.some(c => c[0] === 'workbench.action.focusCommentsPanel'));
});

test('TeX discovery exposes only the new bottom list, code projects and source stay untouched', async () => {
    for (const tex of [false, true]) {
        const f = hostFixture({tex, state: false}); await f.ui.ready;
        assert.deepEqual(f.notices, []);
        assert.equal(f.calls.some(c => c[0] === 'texscholar.reviewList.focus'), tex);
        assert.equal(f.backendCalls.length, 0);
        assert.equal(fs.readFileSync(f.file, 'utf8'), f.original);
        assert.deepEqual(fs.readdirSync(f.root), [path.basename(f.file)]);
    }
});

test('new bottom panel is declared and no native comment toolbar remains', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.equal(manifest.contributes.viewsContainers.panel[0].id, 'texscholarReviews');
    assert.equal(manifest.contributes.views.texscholarReviews[0].id, 'texscholar.reviewList');
    assert(!manifest.contributes.menus['comments/commentThread/title']);
    assert(!manifest.contributes.menus['comments/commentThread/context']);
    assert(!manifest.contributes.commands.some(c => /inline(Post|Cancel)Comment$/.test(c.command)));
    assert(manifest.contributes.keybindings.some(b => b.command === 'localLatex.inlinePreview' && b.key === 'ctrl+alt+d'));
});

test('dependency freshness reaches directory and question entries without blocking acceptance', async () => {
    const f=hostFixture({questionStore:true,autoPDF:false});await f.ui.ready;
    const q={id:'Q1',file:'paper.tex',quote:'First sentence.'};f.edit.questions=[q];f.edit.freshness='needs-recheck';f.edit.deps=['7'];
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    assert.match(f.rows()[0].children[0].description,/依赖已变化，需复核.*7/);
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready'});
    const packet=f.packets.findLast(m=>m.type==='content');assert.equal(packet.data.edit.freshness,'needs-recheck');assert.deepEqual(packet.data.edit.deps,['7']);
    assert.equal(packet.directory[0].freshness,'needs-recheck');assert.equal(packet.questions[0].entries[0].freshness,'needs-recheck');
});

test('single explicit option is sent while legacy single candidate keeps its contract', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    for (const explicit of [true,false]) {
        const f=hostFixture({autoPDF:false});await f.ui.ready;
        f.data.options=[f.data.options[0]];f.data.explicit_options=explicit;
        await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
        const c=f.rows()[0].children[0].command.arguments[0];await f.handlers.get('localLatex.inlineAccept')(c);
        t.mock.timers.tick(0);await waitUntil(()=>f.backendCalls.some(call=>call.args.includes('decide-batch')));
        const call=f.backendCalls.findLast(call=>call.args.includes('decide-batch'));assert.equal(call.input.items[0].option,'A');
        for(const item of f.context.subscriptions)item.dispose();
    }
});

test('hidden workbench decisions require a choice when the cursor points elsewhere', async () => {
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    try {
        f.allCards['2']=structuredClone(f.data);
        await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
        await f.ui.open(f.ui.records.get('2').c);
        f.panelObject.active=false;
        const editor=f.vscode.window.activeTextEditor;
        editor.selection.start=f.ui.records.get('1').range.start;
        const accept=f.handlers.get('localLatex.inlineAccept'),reject=f.handlers.get('localLatex.inlineReject');
        let prompts=0;
        f.vscode.window.showQuickPick=async choices=>{
            prompts++;
            assert.deepEqual(choices.map(c=>c.target?.id),[undefined,'1','2']);
            return choices[0];
        };
        assert.equal((await accept()).status,'cancelled');
        assert.equal((await reject()).status,'cancelled');
        assert.equal(prompts,2);
        assert.equal(f.ui.workbench.active.id,'2');
        editor.selection.start=0;
        await reject();
        assert.match(f.notices.at(-1),/原文位置/);
        await f.handlers.get('localLatex.inlineTranslationSource')();
        assert.match(f.notices.at(-1),/原文位置/);
        assert.doesNotMatch(f.notices.at(-1),/接收/);
        assert(!f.backendCalls.some(c=>c.args.includes('decide')||c.args.includes('decide-batch')));
        editor.selection.start=f.ui.records.get('1').range.start;
        f.vscode.window.showQuickPick=async choices=>choices[1];
        await accept();
        assert.equal(f.ui.workbench.active.id,'1');
    } finally {for(const item of f.context.subscriptions)item.dispose();}
});

test('accept shortcut binds the visible card instead of an unrelated editor cursor', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture({autoPDF:false}); await f.ui.ready;
    f.allCards.ds = structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const row = f.rows()[0].children.find(r=>r.command.arguments[0].id==='ds');
    await f.handlers.get(row.command.command)(row.command.arguments[0]);
    assert.equal(f.ui.workbench.active.id,'ds');
    f.panelObject.active=true;
    // The source editor still points at item 1; it must not choose the decision.
    await f.handlers.get('localLatex.inlineAccept')();
    assert.equal(f.ui.workbench.active.id,'ds','shortcut may reopen the choice, never the cursor target');
    await f.receive({type:'ready',instance:'page'});
    await f.handlers.get('localLatex.inlineAccept')();
    const request=f.packets.findLast(m=>m.type==='acceptSelection');
    assert.equal(request.c.id,'ds');
    assert.equal(request.instance,'page');
    assert.equal(request.session,'batch');
    assert(!f.backendCalls.some(c=>c.args.includes('decide-batch')));
    await f.receive({type:'accept',instance:'page',id:'ds',version:'v1',option:'B',session:'retired'});
    assert.match(f.packets.findLast(m=>m.error).message,/批次/);
    await f.receive({type:'accept',instance:'page',id:'ds',version:'v1',option:'B',session:request.session});
    t.mock.timers.tick(0);await waitUntil(()=>f.backendCalls.some(c=>c.args.includes('decide-batch')));
    const call = f.backendCalls.findLast(c=>c.args.includes('decide-batch'));
    assert.deepEqual(call.input.items.map(({id,version,option})=>({id,version,option})),[{id:'ds',version:'v1',option:'B'}]);
});

test('accept reports a dirty source and accepts the selected version after it is saved', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f=hostFixture({autoPDF:false});await f.ui.ready;
    const c=f.rows()[0].children[0].command.arguments[0];await f.ui.open(c);await f.receive({type:'ready'});
    const before=f.value;f.document.isDirty=true;
    await f.receive({type:'accept',id:c.id,version:c.version,option:'B'});
    assert(f.packets.some(m=>m.error && /未保存编辑/.test(m.message)));
    assert(!f.backendCalls.some(call=>call.args.includes('decide')));assert.equal(f.value,before);
    f.document.isDirty=false;
    await f.receive({type:'accept',id:c.id,version:c.version,option:'B'});
    t.mock.timers.tick(0);await waitUntil(()=>f.backendCalls.some(c=>c.args.includes('decide-batch')));
    const call=f.backendCalls.findLast(row=>row.args.includes('decide-batch'));
    assert.deepEqual(call.input.items.map(({id,version,option})=>({id,version,option})),[{id:c.id,version:c.version,option:'B'}]);
});

test('a reveal in progress resolves against the live tree after a refresh', async () => {
    const f=hostFixture();await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let release, started;const begun=new Promise(resolve=>{started=resolve;});
    f.revealHook=async (item,provider)=>{
        started();await new Promise(resolve=>{release=resolve;});
        const parent=provider.getParent(item), liveParent=provider.getChildren().find(row=>row.id===parent.id);
        if (!liveParent || !provider.getChildren(liveParent).some(row=>row.id===item.id)) throw Error('Cannot resolve tree item for element '+item.id);
    };
    const row=f.rows()[0].children[0], opening=f.ui.workbench.show(row.command.arguments[0]);await begun;
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    release();await opening;
    assert.equal(f.reveals.at(-1).item,f.rows()[0].children[0]);
    assert(!f.notices.some(message=>message.includes('Cannot resolve tree item')));
});

test('removed items and a new session are not selected by an old queued reveal', async () => {
    for (const change of ['remove','session']) {
        const f=hostFixture();await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
        let release, started, calls=0;const begun=new Promise(resolve=>{started=resolve;});
        f.revealHook=async (item,provider)=>{
            if (++calls===1) {started();await new Promise(resolve=>{release=resolve;});}
            const parent=provider.getParent(item), liveParent=provider.getChildren().find(row=>row.id===parent.id);
            if (!liveParent || !provider.getChildren(liveParent).some(row=>row.id===item.id)) throw Error('Cannot resolve tree item');
        };
        const row=f.rows()[0].children[0], opening=f.ui.workbench.show(row.command.arguments[0]);await begun;
        if (change==='remove') f.edit.status='accepted';
        else f.cardsTransform=packet=>({...packet,session:'new-session'});
        await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});release();await opening;
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(calls,1,change+' must not reveal an old-session or removed row');
        if (change==='remove') assert.equal(f.rows().length,0);
        else assert.notEqual(f.rows()[0].children[0],row);
        assert(!f.notices.some(message=>message.includes('Cannot resolve tree item')));
    }
});

test('list navigation only switches cards and PDF location requires an explicit action', async t => {
    const f=hostFixture({questionStore:true});
    f.allCards['2']=structuredClone(f.data);
    f.vscode.extensions={getExtension:id=>id==='james-yu.latex-workshop' ? {} : undefined};
    await f.ui.ready;await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const [first,second]=f.rows()[0].children;
    const execute=f.vscode.commands.executeCommand;
    f.vscode.commands.executeCommand=(name,...args)=>name==='localLatex.reviewListOpenItem'
        ? f.handlers.get(name)(...args) : execute(name,...args);
    const navigation=require('./pdf_navigation');
    const open=t.mock.method(navigation,'openFloating',async()=>{});
    const locate=t.mock.method(navigation,'locate',async()=>{});
    const builds=()=>f.backendCalls.filter(call=>call.args.some(arg=>String(arg).endsWith('review_pdf.py'))).length;
    await f.navigate(first);await f.ui.whenPDFIdle();
    assert.equal(f.ui.workbench.active.id,'1');
    assert.equal(builds(),0,'opening the first list item must not generate or open a PDF');
    f.pdfHook=async()=>({shown_ids:['1','2']});
    await f.ui.preview(first.reviewTarget);
    assert.equal(open.mock.callCount(),1,'explicit PDF generation can open the viewer');
    await f.navigate(second);await f.ui.whenPDFIdle();
    assert.equal(f.ui.workbench.active.id,'2');
    assert.equal(f.panels,1);
    assert.equal(builds(),1,'clicking a different list item must not refresh an existing PDF');
    assert.equal(open.mock.callCount(),1);
    assert.equal(locate.mock.callCount(),0);
    await f.receive({type:'ready',instance:'list-pdf'});
    await f.receive({type:'locate',instance:'list-pdf',id:'2',version:'v1'});
    assert.equal(locate.mock.callCount(),1);
    assert.equal(locate.mock.calls[0].arguments[3].id,'2');
    assert.equal(builds(),1,'explicit location uses the existing PDF');
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('background PDF updates reuse current content without opening or locating a viewer', async t => {
    const f=hostFixture({sidecar:true,questionStore:true});await f.ui.ready;
    f.cardsTransform=packet=>({...packet,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(f.root,'.codex-review/state.json'))).digest('hex')});
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    f.vscode.extensions={getExtension:()=>({})};
    const configuration=f.vscode.workspace.getConfiguration;
    f.vscode.workspace.getConfiguration=()=>({get:(key,fallback)=>key==='latexdiffPath'?'latexdiff':key==='latexmkPath'?'latexmk':configuration().get(key,fallback)});
    let release,started,builds=0;const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r),located=[];
    const navigation=require('./pdf_navigation');
    t.mock.method(navigation,'locate',async(_v,_ctx,_meta,c)=>{located.push(c.id);});
    const open=t.mock.method(navigation,'openFloating',async()=>{});
    const digest=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
    f.pdfHook=async()=>{
        builds++;if(builds===1){started();await gate;}
        const directory=path.join(f.root,'.latex-build','review-diff'),pdf=path.join(directory,'review.pdf'),navigation=path.join(directory,'review.json'),comparison=path.join(directory,'comparison.json');
        fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(pdf.replace(/\.pdf$/,'.synctex.gz'),'sync','utf8');
        const inputs={source_only:false,renderer:digest(fs.readFileSync(require.resolve('./review_pdf.py'))),
            commands:['latexdiff','latexmk'],style:require('./review_style').defaults,files:{'paper.tex':digest(fs.readFileSync(f.file))},
            items:Object.fromEntries(Object.entries(f.allCards).map(([id,card])=>[id,{version:card.version,option:'A',span:[card.source.start,card.source.end],payload:{after:card.options[0].after},deferred:card.edit.deferred,questions:card.edit.questions}]))};
        fs.writeFileSync(comparison,JSON.stringify({navigation,inputs,dependencies:{},included_files:['paper.tex']}),'utf8');
        return {shown_ids:['1','2'],inputs,navigationMetadata:{pdf,comparison,session:'batch',compare_id:null,pdf_digest:digest('viewer fixture'),synctex_digest:digest('sync'),
            versions:{'1':'v1','2':'v1'},targets:{'1':{line:1},'2':{line:2}}}};
    };
    await f.ui.open(f.ui.records.get('1').c);await entered;
    await f.ui.workbench.show(f.ui.records.get('2').c);release();await f.ui.whenPDFIdle();
    assert.equal(builds,1);assert.deepEqual(located,[]);assert.equal(open.mock.callCount(),0);
    const promises=require('node:fs/promises'),read=promises.readFile;let reading=0,overlapped=false;
    t.mock.method(promises,'readFile',async(...args)=>{
        if(![f.file,require.resolve('./review_pdf.py')].includes(args[0]))return read(...args);
        overlapped ||= ++reading>1;
        try {await new Promise(resolve=>setImmediate(resolve));return await read(...args);} finally {reading--;}
    });
    await f.ui.workbench.show(f.ui.records.get('1').c);await f.ui.whenPDFIdle();
    assert.equal(builds,1,'unchanged source and choices must not restart the compiler');assert.deepEqual(located,[]);
    assert(overlapped,'independent PDF freshness reads should overlap');
    fs.appendFileSync(f.file,'\n% saved author change','utf8');f.value=fs.readFileSync(f.file,'utf8');for(const card of Object.values(f.allCards))card.source.text=f.value;
    await f.ui.workbench.show(f.ui.records.get('2').c);await f.ui.whenPDFIdle();
    assert.equal(builds,2,'changed source must invalidate the cached PDF');
    assert.deepEqual(located,[]);assert.equal(open.mock.callCount(),0);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('switching to a pending item shares an already running accepted PDF build',async()=>{
    const f=hostFixture({questionStore:true});await f.ui.ready;
    f.allCards['2']=structuredClone(f.data);await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    const c=f.ui.records.get('1').c;await f.ui.preview(c);
    let release,started,builds=0,request;const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r);
    f.pdfHook=async args=>{builds++;request=args[args.indexOf('--request-file')+1];started();await gate;};
    await f.ui.accept({...c,option:'A'});await f.ui.whenPDFPrepared();await entered;
    const before=fs.readFileSync(request,'utf8');f.vscode.extensions={getExtension:()=>({})};
    await f.ui.workbench.show(f.ui.records.get('2').c);
    release();await f.ui.whenPDFIdle();
    assert.equal(builds,1);assert.equal(fs.readFileSync(request,'utf8'),before);
    f.context.subscriptions.forEach(item=>item.dispose());
});

test('rapid item switches select the latest live row after an in-flight reveal', async () => {
    const f=hostFixture();await f.ui.ready;f.allCards['2']=structuredClone(f.data);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});
    let release, started, calls=0;const begun=new Promise(resolve=>{started=resolve;});
    f.revealHook=async (item,provider)=>{
        if (++calls===1) {started();await new Promise(resolve=>{release=resolve;});}
        const parent=provider.getParent(item), liveParent=provider.getChildren().find(row=>row.id===parent.id);
        if (!liveParent || !provider.getChildren(liveParent).some(row=>row.id===item.id)) throw Error('Cannot resolve tree item');
    };
    const [one,two]=f.rows()[0].children;
    const first=f.ui.workbench.show(one.command.arguments[0]);await begun;
    const latest=f.ui.workbench.show(two.command.arguments[0]);
    await f.ui.refresh({repo:f.root,owner:'.codex-review/state.json'});release();await Promise.all([first,latest]);
    assert.equal(f.ui.workbench.active.id,'2');assert.equal(f.reveals.at(-1).item.command.arguments[0].id,'2');
    assert.equal(f.reveals.at(-1).item,f.rows()[0].children[1]);
});

test('same-line items have separate IDs and event-driven versions switch one page without source navigation', async t => {
    t.mock.timers.enable({apis:['setTimeout']});
    const f = hostFixture(); await f.ui.ready;
    const second = structuredClone(f.data);
    second.original = 'Second sentence.'; second.candidate = 'Updated second sentence.';
    second.source.start = Array.from(f.original.slice(0, f.original.indexOf('Second'))).length;
    second.source.end = second.source.start + second.original.length;
    f.allCards['2'] = second;
    await f.ui.refresh({repo: f.root, owner: '.codex-review/state.json'});
    assert.deepEqual(f.rows()[0].children.map(row => row.command.arguments[0].id), ['1', '2']);
    for (const id of ['2', '1', '2']) {
        const row = f.rows()[0].children.find(r => r.command.arguments[0].id === id);
        await f.handlers.get(row.command.command)(row.command.arguments[0]);
        assert.equal(f.ui.workbench.active.id, id);
        assert.equal(f.reveals.at(-1)?.item.command.arguments[0].id, id);
        assert.deepEqual(f.reveals.at(-1).options, {select: true, focus: false});
    }
    await f.receive({type: 'previous', id: '2', version: 'v1'});
    assert.equal(f.reveals.at(-1).item.command.arguments[0].id, '1');
    await f.receive({type: 'next', id: '1', version: 'v1'});
    assert.equal(f.reveals.at(-1).item.command.arguments[0].id, '2');
    second.edit.requests = [{id: 'note-2', status: 'open', version: 'v1', option: 'B', text: '保留数值，缩小修改范围。'},
        {id: 'note-closed', status: 'closed', version: 'v1', text: '旧批注'}];
    await f.changed();
    const noted = f.rows()[0].children.find(row => row.command.arguments[0].id === '2');
    assert.equal(noted.description, '返修 · 1 条批注');
    assert.equal(noted.children.length, 1);
    assert.match(noted.children[0].label, /保留数值，缩小修改范围/);
    assert.match(noted.children[0].tooltip, /方案 B/);
    const group=f.rows()[0], note=noted.children[0];
    await f.changed();
    assert.equal(f.rows()[0],group);assert.equal(f.rows()[0].children.find(row=>row.command.arguments[0].id==='2'),noted);
    assert.equal(noted.children[0],note);assert.equal(note.parent,noted);
    await f.handlers.get(noted.children[0].command.command)(noted.children[0].command.arguments[0]);
    assert.equal(f.reveals.at(-1).item, noted);
    second.version = 'v2'; second.edit.versions.push('v2');
    await f.changed();
    assert.equal(f.ui.workbench.active.version, 'v2');
    assert.equal(f.panels, 1);
    assert(!f.calls.some(c => c[0] === 'showTextDocument'));
    assert(!f.backendCalls.some(c => c.args.some(a => String(a).endsWith('review_pdf.py'))));
    await f.receive({type:'ready'});
    await f.receive({type: 'dirty', id: '2', version: 'v2', dirty: true, noteDirty: false});
    const switching=f.ui.workbench.show(f.rows()[0].children[0].command.arguments[0]);
    await waitUntil(()=>f.packets.some(m=>m.type==='switchDraft'));
    await f.receive({type:'switchDraft',token:f.packets.findLast(m=>m.type==='switchDraft').token,answer:'stay'});
    await switching;
    assert.equal(f.ui.workbench.active.id, '2', 'cancelled dirty switch retains the actual active item');
    assert.equal(f.reveals.at(-1).item.command.arguments[0].id, '2');
    await f.receive({type: 'dirty', id: '2', version: 'v2', dirty: false, noteDirty: false});
    await f.receive({type: 'previous', id: '2', version: 'v2'});
    await f.receive({type: 'accept', id: '1', version: 'v1', option: 'A'});
    t.mock.timers.tick(0);await waitUntil(()=>f.edit.status==='accepted');
    await f.ui.whenPDFIdle();
    assert.equal(f.ui.workbench.active.id, '2');
    assert.equal(f.reveals.at(-1).item.command.arguments[0].id, '2', 'automatic advance selects the remaining row');
});

test('AI candidate refresh is independent of editor synchronization of machine-only headers', async () => {
    const f = hostFixture(); await f.ui.ready;
    const c = f.rows()[0].children[0].command.arguments[0];
    await f.handlers.get('localLatex.reviewWorkbench')(c); await f.receive({type: 'ready'});
    const header = '% CODEX-REVIEW-STATE-BEGIN\n% new machine state\n% CODEX-REVIEW-STATE-END\n';
    const newer = header + f.value;
    f.sourceValue = newer;
    f.data.version = 'v2'; f.edit.versions.push('v2');
    f.data.source.text = newer; f.data.source.start += header.length; f.data.source.end += header.length;
    await f.changed();
    assert.equal(f.ui.workbench.active.version, 'v2', 'new candidate must not wait for editor metadata synchronization');
    assert.equal(f.ui.records.get('1').range.start, f.original.indexOf('First'), 'gutter uses actual editor coordinates');
    assert.equal(f.value, f.original, 'author buffer is never rewritten');
    assert(!f.notices.length);
    f.document.isDirty = true;
    f.data.version = 'v3'; f.edit.versions.push('v3');
    await f.changed();
    assert.equal(f.ui.workbench.active.version, 'v2', 'dirty source remains protected');
    f.document.isDirty = false;
    await f.receive({type: 'dirty', id: '1', version: 'v2', dirty: false, noteDirty: true});
    await f.changed();
    assert.equal(f.ui.workbench.active.version, 'v2', 'unsaved review input remains protected');
    assert(f.packets.some(m => m.type === 'conflict'));
});

test('a file event received during a superseded card read is drained without a stale error or timer', async () => {
    const f = hostFixture(); await f.ui.ready;
    await f.handlers.get('localLatex.reviewWorkbench')(f.rows()[0].children[0].command.arguments[0]);
    await f.receive({type: 'ready'});
    f.cardsHook = () => {
        f.cardsHook = undefined;
        f.data.version = 'v2'; f.edit.versions.push('v2');
        f.changed();
        throw Error('审核卡片读取期间原文发生变化，请重新打开；未修改正文或决定。');
    };
    await f.changed();
    assert.equal(f.ui.workbench.active.version, 'v2');
    assert.deepEqual(f.notices, []);
    f.cardsHook = () => {throw Error('independent read failure');};
    await f.changed();
    assert(f.notices.some(m => m.includes('independent read failure')), 'real failures remain visible');
});

test('personal-use 100-item host refresh keeps changes to five items event-driven', async t => {
    const f = hostFixture();
    const sentences = Array.from({length: 99}, (_, i) => `Additional sentence number ${i + 2}.`);
    f.value += '\n' + sentences.join(' ');
    f.data.source.text = f.value;
    for (let i = 0; i < sentences.length; i++) {
        const data = structuredClone(f.data), original = sentences[i];
        data.original = original; data.candidate = 'Revised ' + original;
        data.options = data.options.map(o => ({...o, after: o.label + ' ' + original}));
        data.source.start = Array.from(f.value.slice(0, f.value.indexOf(original))).length;
        data.source.end = data.source.start + original.length;
        f.allCards[String(i + 2)] = data;
    }
    await f.ui.ready;
    await f.handlers.get('localLatex.reviewWorkbench')(f.rows()[0].children[0].command.arguments[0]);
    await f.receive({type: 'ready'});
    const started = performance.now();
    for (const id of ['1', '2', '3', '4', '5']) {f.allCards[id].version = 'v2'; f.allCards[id].edit.versions.push('v2');}
    await Promise.all(Array.from({length: 5}, () => f.changed()));
    t.diagnostic(`Isolated UI host, 100 items / 5 updates: ${(performance.now() - started).toFixed(1)} ms; excludes Python, editor disk synchronization and translation`);
    assert.equal(f.ui.records.size, 100);
    for (const id of ['1', '2', '3', '4', '5']) assert.equal(f.ui.records.get(id).c.version, 'v2');
    assert.equal(f.ui.workbench.active.version, 'v2');
    assert(!f.backendCalls.some(c => c.args.some(a => String(a).endsWith('review_pdf.py'))));
});

for (const protectedInput of ['none', 'candidate', 'note', 'both']) test(`continuous AI updates drain the latest event and protect ${protectedInput} drafts`, async () => {
    const f = hostFixture(); await f.ui.ready;
    const second = structuredClone(f.data);
    second.original = 'Second sentence.'; second.source.start = Array.from(f.original.slice(0, f.original.indexOf('Second'))).length;
    second.source.end = second.source.start + second.original.length;
    f.allCards['2'] = second;
    await f.ui.refresh({repo: f.root, owner: '.codex-review/state.json'});
    await f.handlers.get('localLatex.reviewWorkbench')(f.rows()[0].children[0].command.arguments[0]); await f.receive({type: 'ready'});
    const draft = 'My unsaved candidate', note = '我的未保存批注';
    const dirty = ['candidate', 'both'].includes(protectedInput), noteDirty = ['note', 'both'].includes(protectedInput);
    if (dirty || noteDirty) await f.receive({type: 'dirty', id: '1', version: 'v1', dirty, noteDirty,
        state: {drafts: dirty ? {A: draft} : {}, note: noteDirty ? note : '', composer: noteDirty}});
    let started, release;
    const entered = new Promise(resolve => {started = resolve;});
    const waiting = new Promise(resolve => {release = resolve;});
    f.cardsHook = async () => {f.cardsHook = undefined; started(); await waiting;};
    f.data.version = 'v2'; f.edit.versions.push('v2');
    const first = f.changed(); await entered;
    f.data.version = 'v3'; f.edit.versions.push('v3');
    second.version = 'v2'; second.edit.versions.push('v2');
    const next = f.changed(); release(); await Promise.all([first, next]);
    assert.equal(f.ui.records.get('1').c.version, 'v3');
    assert.equal(f.ui.records.get('2').c.version, 'v2');
    assert.equal(f.ui.workbench.active.version, dirty || noteDirty ? 'v1' : 'v3');
    assert.equal(f.panels, 1);
    if (dirty || noteDirty) {
        assert(f.packets.some(m => m.type === 'conflict'));
        assert(!f.packets.some(m => m.type === 'content' && m.c.version !== 'v1'), 'new candidates never replace the draft display');
        assert.throws(() => f.handlers.get('localLatex.checkReviewBeforeReload')(), /未保存/);
        const switching=f.receive({type:'latest',id:'1',version:'v1'});
        await waitUntil(()=>f.packets.some(m=>m.type==='switchDraft'));
        await f.receive({type:'switchDraft',token:f.packets.findLast(m=>m.type==='switchDraft').token,answer:'discard'});
        await switching;
        assert.equal(f.ui.workbench.active.version, 'v3', 'explicit discard loads the latest generation, not an intermediate one');
    }
    assert.equal(f.value, f.original);
    assert(!f.backendCalls.some(c => c.args.includes('decide') || c.args.includes('feedback') || c.args.includes('edit-option')));
    assert.deepEqual(f.notices, []);
});

test('review positions exclude the mechanical ledger and follow unsaved header edits without changing source', () => {
    const {nativeOffset, codePointOffset} = require('./review_positions');
    const unicode = '中文\r\nA😀B\ud800X\udc00';
    for (let i = 0; i <= Array.from(unicode).length + 1; i++)
        assert.equal(nativeOffset(unicode, i), Array.from(unicode).slice(0, i).join('').length);
    for (let i = 0; i <= unicode.length; i++)
        assert.equal(codePointOffset(unicode, i), Array.from(unicode.slice(0, i)).length);
    for (const eol of ['\n', '\r\n']) {
        const state = value => ['% CODEX-REVIEW-STATE-BEGIN', '% 交接状态', '% CODEX-REVIEW-DATA ' + JSON.stringify({quote: 'Actual original sentence.', value}), '% CODEX-REVIEW-STATE-END', ''].join(eol);
        const prefix = '% 中文科研规则 😀' + eol, tail = '\\begin{document}' + eol + 'Actual original sentence.' + eol + '\\end{document}';
        const old = prefix + state(1) + tail;
        const start = old.lastIndexOf('Actual original sentence.'), end = start + 'Actual original sentence.'.length;
        const data = {original: 'Actual original sentence.', candidate: 'New sentence.', source: {text: old, side: 'original', start: Array.from(old.slice(0, start)).length, end: Array.from(old.slice(0, end)).length}};
        const updated = prefix + state('longer state record'.repeat(40)).replace('% 交接状态', '% 交接状态' + eol + '% 更多工作记录') + tail;
        const at = locateDisplay(data, view(updated));
        assert.equal(updated.slice(at.start, at.end), data.original);
        assert(at.start > updated.indexOf('% CODEX-REVIEW-STATE-END'));
        const insertion = {...data, original: '', source: {...data.source, end: data.source.start}};
        assert.equal(locateDisplay(insertion, view(updated)).start, at.start, 'addition-only anchor is not paired with its quote in state JSON');
        assert.equal(locateDisplay(data, view(updated.replace('Actual original sentence.' + eol, 'Manually rewritten sentence.' + eol))), undefined, 'manual content changes cannot be fuzzily relocated');
        assert.equal(locateDisplay(data, view(updated.replace('% CODEX-REVIEW-STATE-END', '% incomplete state marker'))), undefined);
        const bad = {...data, source: {...data.source, start: Array.from(old.slice(0, old.indexOf('Actual original sentence.'))).length, end: Array.from(old.slice(0, old.indexOf('Actual original sentence.') + data.original.length)).length}};
        assert.equal(locateDisplay(bad, view(updated)), undefined, 'mechanical JSON quotes never become review locations');
    }
});

test('prose display preserves escaped percent and inline verbatim; comments remain in source', () => {
    const original = 'At 90\\%, \\verb|a% b| remains. % hidden note\nNext sentence.';
    const rendered = markedWords({original, changes: []}, 'original');
    assert(rendered.includes('90\\%'));
    assert(rendered.includes('a% b'));
    assert(!rendered.includes('hidden note'));
    assert(original.includes('hidden note'));
});

test('review style changes only display markup and validates colors before embedding HTML', () => {
    const styling = require('./review_style');
    const style = styling.read({get: (key, fallback) => ({'reviewStyle.removedColor': '#884400', 'reviewStyle.addedColor': '#008844',
        'reviewStyle.strikeDeleted': false}[key] ?? fallback)});
    const data = {original: 'The old word stays.', candidate: 'The new word stays.',
        changes: [{old_start: 4, old_end: 7, new_start: 4, new_end: 7}]};
    const saved = JSON.stringify(data);
    assert(markedWords(data, 'original', style).includes('color:#884400;">old</span>'));
    assert(!markedWords(data, 'original', style).includes('<del>'));
    assert(markedWords(data, 'candidate', style).includes('color:#008844;">new</span>'));
    assert(!markedWords(data, 'candidate', style).includes('>stays.</span>'));
    assert.equal(JSON.stringify(data), saved);
    assert.throws(() => styling.read({get: (key, fallback) => key === 'reviewStyle.removedColor' ? 'red; bad html' : fallback}), /RRGGBB/);
});

test('screen typography updates the workbench without invalidating PDF; shared colors still invalidate it', async () => {
    const f = hostFixture(); await f.ui.ready;
    const c = f.rows()[0].children[0].command.arguments[0];
    await f.ui.open(c); await f.receive({type: 'ready'});
    f.packets.length = 0;
    f.config('localLatex.reviewStyle.controlFontSize');
    assert(f.packets.some(m => m.type === 'style'));
    assert(!f.packets.some(m => m.type === 'pdfStatus'));
    f.config('localLatex.reviewStyle.addedColor');
    assert(f.packets.some(m => m.type === 'pdfStatus' && m.message.includes('样式已变更')));
    assert(!f.backendCalls.some(c => c.args.some(a => String(a).endsWith('review_pdf.py'))));
});

test('hidden full-line plans leave no blank placeholders; complete deletion results and surviving words remain visible', () => {
    const plan = '  % CODEX-PARAGRAPH-PLAN-BEGIN\r\n% 中文逻辑。\r\n% CODEX-PARAGRAPH-PLAN-END\r\n';
    const candidate = plan + 'The mean is $p=0.5$.\n\nA real paragraph.';
    assert.equal(displayText(candidate), 'The mean is $p=0.5$.\n\nA real paragraph.');
    const original = 'The old mean is $p=0.5$.';
    const data = {original, candidate: 'The mean is $p=0.5$.', changes: [{old_start: 4, old_end: 8, new_start: 4, new_end: 4}]};
    assert.equal(markedWords(data, 'candidate'), 'The mean is $p=0.5$.');
    assert.equal(summary(data, '46'), '46｜修改后：The mean is $p=0.5$.');
    const text = 'Before stays. Remove this sentence. After stays.';
    data.source = {text, start: 14, end: 35};
    assert.equal(deletionPreview(data).replace(/[ \t]+/g, ' '), 'Before stays. After stays.');
    assert.equal(markedWords({original, candidate, changes: []}, 'candidate').trim(), 'The mean is $p=0.5$.<br><br>A real paragraph.');
    const long = 'x'.repeat(150);
    const rendered = markedWords({candidate: long, changes: []}, 'candidate');
    assert(rendered.includes('\u200b'));
    assert.equal(rendered.replaceAll('\u200b', ''), long, 'wrap opportunities preserve the complete display content');
    for (const side of ['original', 'candidate']) {
        const text = '\n\n' + plan + 'A reply with unchanged words.\n';
        const rendered = markedWords({[side]: text, changes: [{old_start: 0, old_end: Array.from(text).length, new_start: 0, new_end: Array.from(text).length}]}, side);
        assert(!rendered.includes('<br>'), 'leading/trailing blank lines and hidden plans do not become HTML line breaks in either document');
        assert(rendered.replace(/<[^>]+>/g, '').includes('A reply with unchanged words.'));
    }
    for (const side of ['original', 'candidate']) {
        const text = 'A fully changed sentence with many ordinary words and ' + 'x'.repeat(90) + '.';
        const data = {[side]: text, changes: [{old_start: 0, old_end: text.length, new_start: 0, new_end: text.length}]};
        const html = markedWords(data, side);
        const spans = [...html.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/g)];
        assert(spans.length > 1);
        assert(spans.every(match => !/\s|\u200b/u.test(match[1])), 'native preformatted spans cannot contain the inter-word spaces or break opportunities');
        assert.equal(html.replace(/<[^>]+>/g, '').replaceAll('\u200b', ''), text, 'display wrapping preserves every original/proposed word');
    }
});

test('problem table uses exact verified identity and reflects version, association and notes', () => {
    const {questionRows}=require('./inline_review');
    const q={id:'R1-Q1',file:'review.txt',quote:'Exact question'}, q2={...q,quote:'Different question'};
    const state={edits:{'1':{kind:'manuscript',scope_policy:'group',file:'m.tex',status:'pending',versions:['v1'],questions:[q],requests:[{id:'n',status:'open',text:'first'}]},
        a:{kind:'response',file:'r.tex',status:'rework',versions:['v2'],questions:[q],requests:[]},
        '2':{kind:'manuscript',file:'m.tex',status:'accepted',versions:[],questions:[q2],requests:[]}},cards:{'1':{source_match:false},a:{source_match:true}}};
    const rows=questionRows(state), first=rows.find(r=>r.question.quote===q.quote);
    assert.equal(rows.length,2); assert.equal(first.entries.length,2); assert.equal(first.entries.find(e=>e.id==='1').conflict,true);
    assert.equal(first.entries.find(e=>e.id==='1').scope_policy,'group');
    assert.deepEqual(new Set(first.entries.map(e=>e.kind)),new Set(['manuscript','response']));
    const before=first.snapshot; state.edits['1'].requests[0].text='changed'; assert.notEqual(questionRows(state).find(r=>r.key===first.key).snapshot,before);
    state.edits['1'].versions.push('v3'); assert.notEqual(questionRows(state).find(r=>r.key===first.key).snapshot,before);
    state.edits.a.questions=[]; assert.equal(questionRows(state).find(r=>r.key===first.key).entries.length,1);
});

test('question table includes registered block dependencies without guessing other questions', () => {
    const {questionRows}=require('./inline_review');
    const q={id:'Q1',file:'review.txt',quote:'Exact'}, other={id:'Q2',file:'review.txt',quote:'Other'};
    const state={edits:{'1':{kind:'manuscript',file:'m.tex',status:'pending',versions:['v1'],questions:[],requests:[]}},cards:{},
        blocks:{b:{questions:[q],response_dependencies:['1']}},question_stages:[{question:q,phase:'正文审核中',readiness:{ready:false,blockers:['1']}},
        {question:other,phase:'正文待处理',readiness:{ready:false,blockers:[]}}]};
    const rows=questionRows(state);
    assert.deepEqual(rows.find(row=>row.question.id==='Q1').entries.map(entry=>entry.id),['1']);
    assert.equal(rows.find(row=>row.question.id==='Q1').phase,'正文审核中');
    assert.deepEqual(rows.find(row=>row.question.id==='Q2').entries,[]);
});

test('problem table excludes completed history while retaining held and unresolved previous notes', () => {
    const {questionRows}=require('./inline_review');
    const q={id:'Q',file:'review.txt',quote:'Question'}, old={id:'old',version:'v1',status:'open',text:'old'};
    const held={id:'held',version:'v1',status:'resolved',held:true,text:'held'};
    const edit={kind:'manuscript',file:'m.tex',status:'accepted',versions:['v2'],questions:[q],requests:[old],previous_feedback:{requests:[held]}};
    const state={edits:{'1':edit},cards:{}};
    assert.deepEqual(questionRows(state)[0].entries[0].requests,[held]);
    edit.status='rework'; edit.previous_feedback.requests.push({...old});
    assert.deepEqual(questionRows(state)[0].entries[0].requests,[old,held]);
});

test('question locations reuse a source snapshot without mixing prior anchors', () => {
    const {questionRows}=require('./inline_review');
    const text='😀\n\\section{One}\nleft\nTARGET\nright\n', start=Array.from(text.slice(0,text.indexOf('TARGET'))).length;
    const q={id:'q',file:'q.txt',quote:'one'}, q2={...q,quote:'two'};
    const state={sources:{'m.tex':text},edits:{'1':{file:'m.tex',kind:'manuscript',status:'pending',versions:['v1'],questions:[q,q2],requests:[]}},
        cards:{'1':{source_match:true,source:{start,end:start+6}}}};
    const cache=new Map(), rows=questionRows(state,{},cache);
    assert.equal(cache.size,1); assert.equal(rows[0].entries[0].location.left,'left');
    assert.deepEqual(questionRows(state,{},cache),rows);
    const checks={[rows[0].key]:JSON.stringify([{id:'1',location:{left:'right'}}])};
    const crossed=questionRows(state,checks,cache);
    assert.equal(crossed[0].entries[0].location.crossed,true);
    assert.equal(crossed[1].entries[0].location.crossed,false);
    assert.equal(cache.size,2);
    const next={...state,sources:{'m.tex':text.replace('left','west')}};
    assert.equal(questionRows(next,{},new Map())[0].entries[0].location.left,'west');
});
