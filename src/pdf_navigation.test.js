'use strict';
const testRoot = require('./test_root');
const test = require('node:test');
const assert = require('node:assert/strict');
const {parseSync, reviewPath} = require('./pdf_navigation');
test('missing SyncTeX uses a unique whole quote on one page and rejects obsolete searches',async()=>{
    const {textMarks}=require('./pdf_text_marks');
    const run=(str,x,y)=>({str,height:10,transform:[1,0,0,1,x,y]});
    const pages=[[run('Repeated content. Same same same',40,60)],
        [run('Unique',30,75),run('sentence.',40,51),run('Repeated content.',30,25)]];
    const doc={numPages:2,async getPage(p) {
        return {view:[0,0,200,100],getTextContent:async()=>({items:pages[p-1]})};
    }};
    const quotes={1:'Unique\nsentence.',2:'Repeated content.',3:'same',4:'nique',5:'Not printed',6:'',7:'same Unique'};
    const all=Object.fromEntries(Object.keys(quotes).map(id=>[id,[]]));
    assert.deepEqual(await textMarks(doc,quotes,()=>true,all),[{id:'1',page:2,x:30,y:15}]);
    let active=true;
    const stale={...doc,async getPage(p){active=false;return doc.getPage(p);}};
    assert.equal(await textMarks(stale,quotes,()=>active,all),undefined);
});
test('SyncTeX footer and paragraph share a source line; check just the competing pages', async()=>{
    const {textMarks}=require('./pdf_text_marks');
    const {textLookups}=require('./pdf_viewer');
    const marks=[{id:'20'},{id:'20'},{id:'21',deleted:true}];
    const targets=textLookups({2:marks,3:[...marks,{id:'22'}]});
    assert.deepEqual([...targets],[['20',[2,3]]]);
    const read=[];
    const doc={numPages:4,async getPage(n) {
        read.push(n);
        return {view:[0,0,100,120],getTextContent:async()=>({items:[
            {str:n===2?'Page 2':'Next paragraph.',transform:[1,0,0,1,30,80],height:8}]})};
    }};
    assert.deepEqual(await textMarks(doc,{20:'Next paragraph.'},()=>true,Object.fromEntries(targets)),
        [{id:'20',page:3,x:30,y:32}]);
    assert.deepEqual(read,[2,3]);
});
test('PDF warm order uses physical pages and counts each spanning marker once',()=>{
    const {nearbyMarks}=require('./pdf_viewer');
    const pages={1:[{id:'before'}],2:[{id:'here'},{id:'here'},{id:'more'}],
        3:[{id:'here'},{id:'after'}],4:[{id:'distant'}]};
    assert.deepEqual(nearbyMarks(pages,2),[['here','more'],['after'],['before']]);
    assert.deepEqual(nearbyMarks(pages,1),[['before'],['here','more'],[]]);
    assert.deepEqual(nearbyMarks(pages,7),[['distant']]);
    assert.deepEqual(nearbyMarks({8:pages[2]},1),[['here','more']]);
    assert.deepEqual(nearbyMarks({},1),[]);
});
test('reuse floating groups without mistaking nested main-window splits for windows',()=>{
    const {groupFor}=require('./pdf_viewer');
    const groups=[1,2,3,4].map(viewColumn=>({viewColumn,tabs:[{}]}));
    const layout={groups:[{}, {groups:[{},{}]}]};
    assert.equal(groupFor(groups,undefined,layout),groups[3]);
    assert.equal(groupFor(groups.slice(0,3),groups[3],layout),undefined);
    assert.equal(groupFor(groups,groups[3],{groups:[{}]}),groups[3]);
    groups[3].isActive=true;
    assert.equal(groupFor(groups,undefined,{groups:[{}]}),groups[3],
        'after a restart the layout describes the active floating window, not the three main columns');
    groups[3].tabs=[];
    assert.equal(groupFor(groups,groups[3],{groups:[{}]}),undefined,
        'do not reopen a PDF in a floating group still listed after its last tab closed');
    groups[3].isActive=false;
    groups[1].isActive=true;
    assert.equal(groupFor(groups,groups[3],layout),undefined);
});
test('SyncTeX overlays distinguish input files, zero-height deletion rows and multiple boxes',()=>{
    const {rectangles}=require('./pdf_marks');
    const line={page:2,width:50,bottom:30,height:10,elements:[{fileNumber:1,line:8}]};
    const pages=rectangles({files:{1:{path:'./main.tex'},2:{path:'other.tex'}},
        hBlocks:[line,{...line,bottom:42},{...line,height:0,elements:[{fileNumber:1,line:9}]}]},
        [{file:'main.tex',id:'1',start:8,end:9},{file:'main.tex',id:'2',start:9,end:10,deleted:true},
            {file:'other.tex',id:'3',start:8,end:9}],process.cwd());
    assert.deepEqual(pages[2].map(p=>[p.id,p.first,p.deleted,p.h]),[['1',true,false,10],['1',false,false,10],['2',true,true,0]]);
});
test('review navigation targets the physical badge, including a deletion with no text',()=>{
    const {reviewPoint}=require('./pdf_viewer');
    const pages={1:[{id:'4',first:false},{id:'44',first:true}],3:[
        {id:'4',first:true,x:305,y:580,inserted:false,deleted:false},
        {id:'5',first:true,x:42,y:635,deleted:true}]};
    assert.deepEqual(reviewPoint(pages,'4'),{id:'4',page:3,x:305,y:580,boundary:false});
    assert.equal(reviewPoint(pages,'5').boundary,true);
    assert.throws(()=>reviewPoint(pages,'40'),/定位点/);
});
test('a live PDF tab can receive a jump before resolveCustomEditor and only the latest request is delivered',async()=>{
    const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
    const root=await fs.mkdtemp(path.join(testRoot,'resolve-'));
    await fs.mkdir(path.join(root,'viewer'));
    await fs.writeFile(path.join(root,'viewer','viewer.html'),'<head></head><div id="viewerContainer"></div><div id="toolbarViewerRight"></div>');
    const file=path.join(root,'paper.pdf'), uri={fsPath:file}, bytes='private test PDF';
    await fs.writeFile(file,bytes);
    const hash=crypto.createHash('sha256').update(bytes).digest('hex');
    let provider,receive,changed;
    const messages=[],tab={input:{viewType:'texscholar.pdf',uri}},group={tabs:[tab]};
    const vscode={window:{tabGroups:{all:[group],onDidChangeTabs:fn=>{changed=fn;}},
        registerCustomEditorProvider:(_,api)=>{provider=api;}},
        extensions:{getExtension:()=>({extensionPath:root})},Uri:{file:f=>f},RelativePattern:class {},
        commands:{registerCommand(){}},workspace:{getConfiguration:()=>({get:()=> 'current'}),
            createFileSystemWatcher:()=>({onDidChange(){},onDidCreate(){},dispose(){}})}};
    const viewer=require('./pdf_viewer');
    viewer.activate({subscriptions:[]},vscode);
    const service=viewer.get(vscode), target={page:2,x:80,y:100};
    await service.locate(file,target,hash);
    group.tabs=[];changed({closed:[tab]});
    await assert.rejects(service.locate(file,target,hash),/标签/);
    group.tabs=[tab];
    await service.locate(file,{...target,page:1},hash);
    await service.locate(file,target,hash);
    await provider.resolveCustomEditor({uri},{visible:true,onDidDispose(){},onDidChangeViewState(){},
        webview:{asWebviewUri:u=>u,postMessage:async msg=>messages.push(msg),onDidReceiveMessage:fn=>{receive=fn;}}});
    await receive({type:'ready'});
    assert.deepEqual(messages.map(m=>m.type),['pdf']);
    const generation=messages[0].generation;
    await receive({type:'loaded',generation:'old'});
    await receive({type:'loaded',generation});
    await receive({type:'loaded',generation});
    assert.deepEqual(messages.slice(1),[{type:'locate',hash,generation,record:target}]);
});
test('floating PDF opening shares the source workbench and refuses to move an unrelated editor', async () => {
    const fs = require('node:fs/promises'), path = require('node:path');
    const {openFloating} = require('./pdf_navigation');
    const root = await fs.mkdtemp(path.join(testRoot, 'floating-pdf-'));
    const file = path.join(root, 'review.pdf'); await fs.writeFile(file, 'isolated PDF fixture', 'utf8');
    const uri = {scheme: 'file', fsPath: file}, group = {tabs: [], viewColumn: 2}, calls = [];
    let supported = true, activate = true;
    const vscode = {workspace: {isTrusted: true}, ViewColumn: {Beside: -2}, window: {tabGroups: {all: [group], activeTabGroup: group}},
        commands: {getCommands: async () => supported ? ['workbench.action.moveEditorToNewWindow'] : [],
            executeCommand: async (...args) => {calls.push(args); if (args[0] === 'vscode.openWith' && activate) {
                const tab = {input: {uri}, group}; group.tabs.push(tab); group.activeTab = tab;
            }}}};
    supported = false; await assert.rejects(openFloating(vscode, uri), /不支持浮动/); assert.equal(calls.length, 0);
    supported = true; activate = false;
    group.activeTab = {input: {uri: {scheme: 'file', fsPath: path.join(root, 'main.tex')}}};
    await assert.rejects(openFloating(vscode, uri), /未移动其他/);
    assert(!calls.some(x => x[0] === 'workbench.action.moveEditorToNewWindow'));
    activate = true; await openFloating(vscode, uri);
    assert.equal(calls.filter(x => x[0] === 'workbench.action.moveEditorToNewWindow').length, 1);
    await openFloating(vscode, uri);
    assert.equal(calls.filter(x => x[0] === 'workbench.action.moveEditorToNewWindow').length, 1, 'reopening focuses an existing PDF, not another window');
    assert.equal(calls.at(-1)[3].viewColumn, 2);
    await openFloating(vscode, uri, true);
    assert.equal(calls.filter(x => x[0] === 'workbench.action.moveEditorToNewWindow').length, 2, 'explicit detach also moves a PDF already open in the source workbench');
});
test('explicit floating reuses a restored viewer and avoids its closing window on reopen',async()=>{
    const fs=require('node:fs/promises'),path=require('node:path');
    const {openFloating}=require('./pdf_navigation');
    const file=path.join(await fs.mkdtemp(path.join(testRoot,'reopen-')),'paper.pdf');
    await fs.writeFile(file,'fixture');
    const uri={scheme:'file',fsPath:file},input={viewType:'texscholar.pdf',uri};
    const [main,split,old]=[1,2,3].map(viewColumn=>({viewColumn,tabs:[]}));
    const groups={all:[main,split,old],activeTabGroup:old,onDidChangeTabs(){}},opened=[];
    function show(group) {
        groups.activeTabGroup.isActive=false;
        groups.activeTabGroup=group;
        group.isActive=true;
        group.activeTab={input,group};
        group.tabs=[group.activeTab];
    }
    show(old);
    const vscode={window:{tabGroups:groups,registerCustomEditorProvider(){}},extensions:{getExtension(){}},
        workspace:{isTrusted:true},Uri:{file:()=>uri},commands:{registerCommand(){},async executeCommand(id,_,type,options){
            if(id==='vscode.getEditorLayout') return {groups:[{}]};
            if(id==='vscode.openWith'){
                const group=groups.all.find(g=>g.viewColumn===options.viewColumn);
                opened.push(group);
                return show(group);
            }
            assert.equal(id,'workbench.action.moveEditorToNewWindow');
            const next={viewColumn:3};
            main.tabs=[];
            groups.all=[main,split,next];
            show(next);
        }}};
    require('./pdf_viewer').activate({subscriptions:[]},vscode);
    await openFloating(vscode,uri,true);
    assert.deepEqual(opened,[old]);
    old.tabs=[];old.activeTab=undefined;
    await openFloating(vscode,uri,true);
    assert.deepEqual(opened,[old,main]);
    assert.equal(groups.activeTabGroup.viewColumn,3);
    assert.notEqual(groups.activeTabGroup,old);
    assert.equal(groups.activeTabGroup.activeTab.input, input);
});
test('two PDF tabs route review snapshots and normal replies to the original source window', async () => {
    const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
    const {activate, handleSourceUri, sourcePosition} = require('./pdf_navigation');
    const root = await fs.mkdtemp(path.join(testRoot, 'two-pdf-'));
    const manuscript = path.join(root, 'main.tex'), reply = path.join(root, 'reply.tex');
    const text = '% CODEX-REVIEW-STATE-BEGIN\n% disposable state\n% CODEX-REVIEW-STATE-END\nFirst sentence.\nTarget sentence.\n';
    await fs.writeFile(manuscript, text, 'utf8'); await fs.writeFile(reply, 'Reply opening.\nReply target.\n', 'utf8');
    const sourceContext = {extension: {id: 'local-research.latex-writing-tools'}, subscriptions: []};
    const viewerContext = {extension: sourceContext.extension, subscriptions: []};
    class URI {
        constructor(value) {const u = new URL(value); this.value = value; this.scheme = u.protocol.slice(0, -1); this.authority = u.host; this.path = u.pathname; this.query = u.search.slice(1);}
        with({query}) {const u = new URL(this.value); u.search = query; return new URI(u.toString());}
        toString() {return this.value;}
    }
    const uri = file => ({scheme: 'file', fsPath: file});
    const disposable = () => ({dispose() {}});
    const targets = [], closed = [], errors = [], external = [], commands = [];
    function host(name, workspaceFolders) {
        const handlers = {}, tabs = [], group = {tabs, viewColumn: 1};
        const vscode = {Uri: {parse: value => new URI(value), file: uri}, RelativePattern: class {},
            commands: {executeCommand: async (...args) => commands.push(args)},
            Position: class {constructor(line, character) {Object.assign(this, {line, character});}},
            Selection: class {constructor(active) {this.active = active;}}, Range: class {}, ViewColumn: {One: 1}, TextEditorRevealType: {InCenterIfOutsideViewport: 1},
            TextEditorSelectionChangeKind: {Mouse: 2, Keyboard: 1, Command: 3},
            env: {uriScheme: 'vscode', asExternalUri: async value => value.with({query: value.query + '&windowId=' + name}),
                openExternal: async value => {external.push(value); await handleSourceUri(sourceVS, sourceContext, value); return true;}},
            workspace: {isTrusted: true, workspaceFolders, findFiles: async () => [uri(manuscript)], openTextDocument: async value => {
                const valueText = await fs.readFile(value.fsPath, 'utf8');
                return {uri: value, isDirty: false, lineCount: valueText.split('\n').length, getText: () => valueText,
                    positionAt: offset => ({line: valueText.slice(0, offset).split('\n').length - 1, character: 0})};}},
            window: {tabGroups: {all: [group], activeTabGroup: group, onDidChangeTabs: fn => {handlers.tabs = fn; return disposable();},
                onDidChangeTabGroups: fn => {handlers.groups = fn; return disposable();}, close: async tab => {closed.push(tab); tabs.splice(tabs.indexOf(tab), 1); return true;}},
                onDidChangeTextEditorSelection: fn => {handlers.selection = fn; return disposable();}, showErrorMessage: value => errors.push(value),
                showTextDocument: async (document, options) => {const editor = {document, revealRange() {}}; targets.push({document, options, editor}); return editor;}}};
        return {vscode, handlers, group};
    }
    const source = host('source', [{uri: uri(root)}]), sourceVS = source.vscode;
    await activate(sourceContext, sourceVS).ready;
    const folder = path.join(root, '.latex-build', 'review-diff', 'current'); await fs.mkdir(folder, {recursive: true});
    const pdf = path.join(folder, 'main-review.pdf'), normalPDF = path.join(root, 'reply.pdf'), snapshot = path.join(root, '.latex-build', 'snapshot.tex');
    await fs.writeFile(pdf, 'synthetic PDF bytes', 'utf8');
    const sourceDigest = crypto.createHash('sha256').update('First sentence.\nTarget sentence.\n').digest('hex');
    const output = path.join(folder, '..', 'generation', 'pdf'), replay = path.join(output, 'custom.chunk');
    const owner = '.codex-review/state.json';
    await fs.writeFile(pdf.replace('.pdf', '.json'), JSON.stringify({pdf, state: owner, compiled_pdf: path.join(output, 'review.pdf'),
        pdf_digest: crypto.createHash('sha256').update(await fs.readFile(pdf)).digest('hex'),
        reverse: {[snapshot]: {file: manuscript, source_digest: sourceDigest, lines: [1, 2]},
            [replay]: {generated: true, file: manuscript, source_digest: sourceDigest, lines: [null, 2],
                review_lines: {'2': {id: '9', version: 'v9', option: 'C'}}}}}), 'utf8');
    const viewer = host('viewer', []), {vscode, handlers, group} = viewer;
    const reviewTab = {input: {uri: uri(pdf)}, group}, replyTab = {input: {uri: uri(normalPDF)}, group};
    group.tabs.push(reviewTab, replyTab); group.activeTab = reviewTab;
    await activate(viewerContext, vscode).ready;
    async function reverse(file, line, dirty = false) {
        const document = {uri: uri(file), isDirty: dirty};
        const editor = {document, selection: {active: {line, character: 0}}};
        const tab = {input: {uri: uri(file)}, group}; group.tabs.push(tab);
        handlers.tabs({opened: [tab], closed: [], changed: []});
        vscode.window.activeTextEditor = editor;
        await handlers.selection({textEditor: editor, kind: 3});
        return tab;
    }
    const first = await reverse(snapshot, 1);
    assert.equal(targets.at(-1).document.uri.fsPath, manuscript);
    assert.equal(targets.at(-1).editor.selection.active.line, 4, 'machine state lines are restored to the live source coordinate');
    assert(closed.includes(first));
    const replayTab = await reverse(replay, 1);
    assert.deepEqual(commands, [['localLatex.reviewWorkbench', {repo: root, owner, id: '9', version: 'v9', option: 'C'}]]);
    assert(closed.includes(replayTab));
    const other = await reverse(path.join(output, 'unrelated.chunk'), 1);
    assert(!closed.includes(other));
    assert.equal(commands.length, 1);
    group.activeTab = replyTab; handlers.tabs({opened: [], closed: [], changed: [replyTab]});
    const second = await reverse(reply, 1);
    assert.equal(targets.at(-1).document.uri.fsPath, reply); assert.equal(targets.at(-1).editor.selection.active.line, 1);
    assert(closed.includes(second));
    const dirty = await reverse(reply, 0, true); assert(!closed.includes(dirty), 'never close an edited source tab');
    assert(external.every(value => new URLSearchParams(value.query).get('windowId') === 'source'));
    assert.deepEqual(errors, []);
    const localPDF = {input: {uri: uri(pdf)}, group: source.group};
    source.group.tabs.push(localPDF); source.group.activeTab = localPDF;
    source.handlers.tabs({opened: [localPDF], closed: [], changed: []});
    const localEditor = {document: {uri: uri(snapshot), isDirty: false}, selection: {active: {line: 1, character: 0}}};
    sourceVS.window.activeTextEditor = localEditor;
    const calls = external.length;
    await source.handlers.selection({textEditor: localEditor, kind: 3});
    assert.equal(targets.at(-1).document.uri.fsPath, manuscript);
    assert.equal(external.length, calls, 'review PDF in its source window maps locally without opening another window');
    const stale = text.replace('Target sentence.', 'Manual edit.');
    assert.throws(() => sourcePosition(stale, 2, sourceDigest), /源码已/);
    const shifted = text.replace('% disposable state', '% longer state\n% another record');
    assert.equal(shifted.slice(sourcePosition(shifted, 2, sourceDigest)), 'Target sentence.\n');
    const bad = external[0].with({query: external[0].query.replace(/token=[^&]+/, 'token=wrong')});
    await assert.rejects(handleSourceUri(sourceVS, sourceContext, bad), /不属于本窗口/);
    assert.equal(await fs.readFile(manuscript, 'utf8'), text);
});
test('review navigation uses actual SyncTeX coordinates and recognizes only stable review PDFs', () => {
    assert.deepEqual(parseSync('SyncTeX result begin\nPage:3\nx:123.5\ny:245.25\nSyncTeX result end'),
        {page: 3, x: 123.5, y: 245.25, indicator: true});
    assert.throws(() => parseSync('No result'), /SyncTeX/);
    assert.throws(() => parseSync('SyncTeX result begin\nPage:NaN\nx:0\ny:0\nSyncTeX result end'), /坐标/);
    assert(reviewPath('/paper/.latex-build/review-diff/current/main-review.pdf'));
    assert(reviewPath('D:\\paper\\.latex-build\\review-diff\\current\\reply-review.pdf'));
    assert(!reviewPath('/paper/main.pdf'));
    assert(!reviewPath('/paper/.latex-build/review-diff/old.pdf'));
});
test('opening a PDF group stops before activating another tab when its scope changes', async () => {
    const {openPDFGroup} = require('./pdf_navigation');
    const group = {viewColumn:1,tabs:[]}, calls=[];
    group.tabs.push({input:{uri:{scheme:'file',fsPath:'/fixture/anchor.pdf'}},group});
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[group]}},commands:{executeCommand:async(...args)=>{calls.push(args);group.tabs.push({input:{uri:args[1]},group});}}};
    let checks=0;
    await assert.rejects(openPDFGroup(vscode,['/fixture/a.pdf','/fixture/b.pdf'],()=>{if(++checks===2) throw Error('project changed');},['/fixture/anchor.pdf']),/project changed/);
    assert.deepEqual(calls.map(call=>call[1].fsPath),['/fixture/a.pdf']);
});
test('locating a closed PDF reuses a live sibling group without opening siblings', async () => {
    const {openPDFGroup} = require('./pdf_navigation');
    const group = {viewColumn:6,tabs:[]}, calls=[];
    const sibling='/fixture/reply-review.pdf', target='/fixture/main-review.pdf';
    group.tabs.push({input:{uri:{scheme:'file',fsPath:sibling}},group});
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[group]}},commands:{executeCommand:async(...args)=>{calls.push(args);if(args[0]==='vscode.openWith') group.tabs.push({input:{uri:args[1]},group});}}};
    await openPDFGroup(vscode,[target],()=>{},[target,sibling]);
    assert.equal(calls.length,1);
    assert.equal(calls[0][1].fsPath,target);
    assert.equal(calls[0][3].viewColumn,6);
});
test('opening all PDFs reuses live tabs and opens only missing targets', async () => {
    const {openPDFGroup}=require('./pdf_navigation');
    const files=['/fixture/a.pdf','/fixture/b.pdf','/fixture/c.pdf','/fixture/d.pdf'];
    for(const count of [1,2,3,4]) {
        const group={viewColumn:6,tabs:[]},other={viewColumn:7,tabs:[]},calls=[];
        for(const [i,file] of files.slice(0,count).entries()) {const target=i===2?other:group;target.tabs.push({input:{uri:{scheme:'file',fsPath:file}},group:target});}
        const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[group,other]}},commands:{executeCommand:async(...args)=>{
            calls.push(args);if(args[0]==='vscode.openWith')group.tabs.push({input:{uri:args[1]},group});
        }}};
        await openPDFGroup(vscode,files);assert.deepEqual(calls.map(c=>c[1].fsPath),files.slice(count));
        assert(calls.every(c=>c[3].viewColumn===6));calls.length=0;await openPDFGroup(vscode,files);assert.deepEqual(calls,[]);
    }
});
test('PDF location can activate an existing target in its own group', async () => {
    const {openPDFGroup}=require('./pdf_navigation');const main={viewColumn:1,tabs:[]},group={viewColumn:7,tabs:[]},calls=[];
    const file='/fixture/existing-review.pdf';group.tabs.push({input:{uri:{scheme:'file',fsPath:file}},group});group.activeTab=group.tabs[0];
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[main,group],activeTabGroup:main}},commands:{executeCommand:async(...args)=>calls.push(args)}};
    await openPDFGroup(vscode,[file],()=>{},[file],true);
    assert.equal(calls.length,1);assert.equal(calls[0][1].fsPath,file);assert.equal(calls[0][3].viewColumn,7);
});
test('focusing an already active PDF does nothing and a closed target is not reopened', async () => {
    const {openPDFGroup}=require('./pdf_navigation'),calls=[];
    const group={viewColumn:7,tabs:[]},file='/fixture/existing-review.pdf',tab={input:{uri:{scheme:'file',fsPath:file}},group};
    group.tabs.push(tab);group.activeTab=tab;
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[group],activeTabGroup:group}},commands:{executeCommand:async(...args)=>calls.push(args)}};
    await openPDFGroup(vscode,[file],()=>{},[file],true,true);assert.deepEqual(calls,[]);
    group.tabs=[];await assert.rejects(openPDFGroup(vscode,[file],()=>{},[file],true,true),/标签已关闭/);assert.deepEqual(calls,[]);
});
test('simultaneous group and target openings serialize their live tab lookup', async () => {
    const {openPDFGroup} = require('./pdf_navigation');
    const group={viewColumn:6,tabs:[]}, calls=[];
    const target='/fixture/main-review.pdf', sibling='/fixture/reply-review.pdf';
    group.tabs.push({input:{uri:{scheme:'file',fsPath:sibling}},group});
    let release; const gate=new Promise(resolve=>{release=resolve;});
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:{all:[group]}},commands:{executeCommand:async(...args)=>{calls.push(args);if(calls.length===1) await gate;if(!group.tabs.some(t=>t.input.uri.fsPath===args[1].fsPath))group.tabs.push({input:{uri:args[1]},group});}}};
    const first=openPDFGroup(vscode,[target],()=>{},[sibling]);
    const second=openPDFGroup(vscode,[target],()=>{},[sibling]);
    await new Promise(resolve=>setImmediate(resolve)); assert.equal(calls.length,1);
    release();await Promise.all([first,second]);
    assert.equal(group.tabs.filter(t=>t.input.uri.fsPath===target).length,1);
    assert(calls.every(call=>call[3].viewColumn===6));
});
test('simultaneous first group and locate create only one floating group', async () => {
    const fs=require('node:fs/promises'),path=require('node:path');
    const {openPDFGroup}=require('./pdf_navigation');
    const root=await fs.mkdtemp(path.join(testRoot,'pdf-open-race-'));
    const target=path.join(root,'main-review.pdf'),sibling=path.join(root,'reply-review.pdf');
    await Promise.all([fs.writeFile(target,'fixture'),fs.writeFile(sibling,'fixture')]);
    const group={viewColumn:6,tabs:[]}, floating={viewColumn:7,tabs:[]}, tabs={all:[group],activeTabGroup:group,onDidChangeTabs:()=>({dispose(){}}),onDidChangeTabGroups:()=>({dispose(){}})},calls=[];
    let release,started; const gate=new Promise(resolve=>{release=resolve;}), entered=new Promise(resolve=>{started=resolve;});
    const vscode={workspace:{isTrusted:true},ViewColumn:{Beside:2},Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:tabs},commands:{getCommands:async()=>['workbench.action.moveEditorToNewWindow'],executeCommand:async(...args)=>{
        calls.push(args);
        if(args[0]==='vscode.openWith') {if(calls.length===1){started();await gate;}const destination=args[3].viewColumn===7?floating:group;let tab=destination.tabs.find(t=>t.input.uri.fsPath===args[1].fsPath);if(!tab){tab={input:{uri:args[1]},group:destination};destination.tabs.push(tab);}destination.activeTab=tab;tabs.activeTabGroup=destination;}
        if(args[0]==='workbench.action.moveEditorToNewWindow'){const tab=group.tabs.shift();tab.group=floating;floating.tabs.push(tab);floating.activeTab=tab;tabs.all.push(floating);tabs.activeTabGroup=floating;}
    }}};
    const all=openPDFGroup(vscode,[target,sibling]), one=openPDFGroup(vscode,[target],()=>{},[target,sibling]);
    await entered;assert.equal(calls.length,1);release();await Promise.all([all,one]);
    assert.equal(calls.filter(c=>c[0]==='workbench.action.moveEditorToNewWindow').length,1);
    assert.equal(floating.tabs.filter(t=>t.input.uri.fsPath===target).length,1);
    assert.equal(floating.tabs.length,2);
});
test('cold group waits for the moved tab before opening its siblings', async () => {
    const fs=require('node:fs/promises'),path=require('node:path');
    const {openPDFGroup}=require('./pdf_navigation');
    const root=await fs.mkdtemp(path.join(testRoot,'pdf-cold-move-'));
    const files=['a.pdf','b.pdf','c.pdf','d.pdf'].map(name=>path.join(root,name));
    await Promise.all(files.map(file=>fs.writeFile(file,'fixture')));
    const main={viewColumn:1,tabs:[]},floating={viewColumn:undefined,tabs:[]},calls=[],listeners=[];
    let started;const moving=new Promise(resolve=>{started=resolve;});
    const tabs={all:[main],activeTabGroup:main,onDidChangeTabs:fn=>{listeners.push(fn);return {dispose(){listeners.splice(listeners.indexOf(fn),1);}};},onDidChangeTabGroups:fn=>{listeners.push(fn);return {dispose(){listeners.splice(listeners.indexOf(fn),1);}};}};
    const vscode={workspace:{isTrusted:true},ViewColumn:{Beside:1},ProgressLocation:{Notification:15},Uri:{file:fsPath=>({scheme:'file',fsPath})},window:{tabGroups:tabs,withProgress:async(_,action)=>action({}, {isCancellationRequested:false,onCancellationRequested:()=>({dispose(){}})})},commands:{getCommands:async()=>['workbench.action.moveEditorToNewWindow'],executeCommand:async(...args)=>{
        calls.push(args);
        if(args[0]==='vscode.openWith') {const group=args[3].viewColumn===7?floating:main;const tab={input:{uri:args[1]},group};group.tabs.push(tab);group.activeTab=tab;tabs.activeTabGroup=group;}
        if(args[0]==='workbench.action.moveEditorToNewWindow') started();
    }}};
    const opening=openPDFGroup(vscode,files);
    await moving;await new Promise(resolve=>setImmediate(resolve));
    const early=calls.filter(c=>c[0]==='vscode.openWith').length;
    const moved=main.tabs.shift();moved.group=floating;floating.tabs.push(moved);floating.activeTab=moved;tabs.all.push(floating);tabs.activeTabGroup=floating;
    for(const listener of [...listeners]) listener({opened:[moved],closed:[],changed:[]});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(calls.filter(c=>c[0]==='vscode.openWith').length,1,'the new group must have an addressable view column');
    floating.viewColumn=7;for(const listener of [...listeners]) listener({opened:[],closed:[],changed:[floating]});
    await opening;
    assert.equal(early,1,'siblings must wait until the moved tab is observed in its new group');
    assert.deepEqual(floating.tabs.map(tab=>tab.input.uri.fsPath),files);
    assert(calls.filter(c=>c[0]==='vscode.openWith').slice(1).every(c=>c[3].viewColumn===7));
});
test('a cancelled pending window move opens no sibling PDFs', async () => {
    const fs=require('node:fs/promises'),path=require('node:path');
    const {openPDFGroup}=require('./pdf_navigation');
    const root=await fs.mkdtemp(path.join(testRoot,'pdf-cold-cancel-'));
    const files=['a.pdf','b.pdf'].map(name=>path.join(root,name));await Promise.all(files.map(file=>fs.writeFile(file,'fixture')));
    const group={viewColumn:1,tabs:[]},calls=[],listeners=[];
    const event=fn=>{listeners.push(fn);return {dispose(){listeners.splice(listeners.indexOf(fn),1);}};};
    const tabs={all:[group],activeTabGroup:group,onDidChangeTabs:event,onDidChangeTabGroups:event};
    const vscode={workspace:{isTrusted:true},ViewColumn:{Beside:1},ProgressLocation:{Notification:15},Uri:{file:fsPath=>({scheme:'file',fsPath})},
        window:{tabGroups:tabs,withProgress:async(_,action)=>action({}, {isCancellationRequested:true,onCancellationRequested:()=>({dispose(){}})})},
        commands:{getCommands:async()=>['workbench.action.moveEditorToNewWindow'],executeCommand:async(...args)=>{calls.push(args);if(args[0]==='vscode.openWith'){const tab={input:{uri:args[1]},group};group.tabs.push(tab);group.activeTab=tab;}}}};
    await assert.rejects(openPDFGroup(vscode,files),/已取消等待/);
    assert.equal(calls.filter(call=>call[0]==='vscode.openWith').length,1);assert.equal(listeners.length,0);
});
test('navigation refuses stale PDF bytes and ignores old viewer registrations', async () => {
    const fs = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
    const {locate} = require('./pdf_navigation');
    const root = await fs.mkdtemp(path.join(testRoot, 'navigation-'));
    const folder = path.join(root, '.latex-build', 'review-diff', 'current');
    await fs.mkdir(folder, {recursive: true});
    const pdf = path.join(folder, 'main-review.pdf'), metaFile = path.join(folder, 'main-review.json');
    await fs.writeFile(pdf, 'isolated version fixture', 'utf8');
    const metadata = {pdf, compiled_pdf: pdf, targets: {'1': {file: path.join(root, 'derived.tex'), line: 1}}, versions: {'1': 'v1'}, pdf_digest: 'stale'};
    await fs.writeFile(metaFile, JSON.stringify(metadata), 'utf8');
    const vscode = {env: {uriScheme: 'vscode'}, Uri: {parse: value => {const u = new URL(value); return {scheme: u.protocol.slice(0, -1), authority: u.host, path: u.pathname};}}};
    const context = {extension: {id: 'local-research.latex-writing-tools'}}, c = {repo: root, id: '1', version: 'v1'};
    await fs.writeFile(metaFile, JSON.stringify({...metadata, targets: {}}), 'utf8');
    await assert.rejects(locate(vscode, context, metaFile, c), /SyncTeX 位置/);
    await fs.writeFile(metaFile, JSON.stringify({...metadata, compare_id: '1'}), 'utf8');
    await assert.rejects(locate(vscode, context, metaFile, {...c, option: 'A'}), /SyncTeX 位置/);
    metadata.option_targets = {'1': {B: {file: path.join(root, '..', 'outside.tex'), line: 1}}};
    await fs.writeFile(metaFile, JSON.stringify(metadata), 'utf8');
    await assert.rejects(locate(vscode, context, metaFile, {...c, option: 'B'}), /越出/);
    delete metadata.option_targets;
    await fs.writeFile(metaFile, JSON.stringify(metadata), 'utf8');
    await assert.rejects(locate(vscode, context, metaFile, c), /版本不一致/);
    metadata.pdf_digest = crypto.createHash('sha256').update(await fs.readFile(pdf)).digest('hex');
    await fs.writeFile(metaFile, JSON.stringify(metadata), 'utf8');
    await fs.writeFile(metaFile.replace('.json', '.viewer.json'), JSON.stringify({pdf, viewer_uri: 'https://example.invalid/command'}), 'utf8');
    vscode.window = {tabGroups: {all: []}};
    vscode.Uri.file = () => {throw new Error('live tab lookup reached');};
    await assert.rejects(locate(vscode, context, metaFile, c), /live tab lookup reached/);
});
