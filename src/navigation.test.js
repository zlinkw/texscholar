'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
test('unused citation opens the explicitly selected matching bib entry',async()=>{
    const root=fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT,'citation-locate-')),main=path.join(root,'main.tex'),aux=path.join(root,'main.aux');
    const first=path.join(root,'one.bib'),second=path.join(root,'two.bib');
    fs.writeFileSync(main,'\\documentclass{article}\n\\bibliography{one,two}\n','utf8');
    fs.writeFileSync(first,'@article{unused, title={First}}\n','utf8');
    const text='% 😀\n@book{unused, title={Second}}\n';fs.writeFileSync(second,text,'utf8');
    fs.writeFileSync(aux,'\\relax\n\\bibdata{one,two}\n','utf8');
    for(const file of [main,first,second])fs.utimesSync(file,new Date(1000000),new Date(1000000));
    fs.utimesSync(aux,new Date(2000000),new Date(2000000));
    const handlers={},errors=[],calls=[],mainDoc={languageId:'latex',uri:{scheme:'file',fsPath:main},isDirty:false,getText:()=>fs.readFileSync(main,'utf8')};
    const editor={revealRange:range=>calls.push(range)},doc={uri:{scheme:'file',fsPath:second},isDirty:false,getText:()=>text,positionAt:offset=>({offset})};
    let pick=0;
    const vscode={Uri:{file:fsPath=>({scheme:'file',fsPath})},Selection:class {constructor(start,end){this.start=start;this.end=end;}},Range:class {constructor(start,end){this.start=start;this.end=end;}},TextEditorRevealType:{InCenter:1},
        window:{activeTextEditor:{document:mainDoc},showErrorMessage:e=>errors.push(e),showInformationMessage:()=>{},showQuickPick:async items=>++pick===1?items[0]:items.find(item=>item.label==='two.bib'),showTextDocument:async()=>editor},
        workspace:{isTrusted:true,textDocuments:[],getWorkspaceFolder:()=>({uri:{fsPath:root}}),getConfiguration:name=>({get:key=>name==='latex-workshop'?'%DIR%':key==='pythonPath'?process.env.LOCAL_LATEX_PYTHON:'checkcites'}),openTextDocument:async uri=>{assert.equal(uri.fsPath,second);return doc;}},
        commands:{registerCommand:(id,fn)=>(handlers[id]=fn,{dispose(){}})},languages:{registerFoldingRangeProvider:()=>({dispose(){}})}};
    const real=require('node:child_process'),subprocess={execFile:(program,args,options,callback)=>program==='checkcites'?callback(null,'Unused references in your TeX document: 1\n=> unused\n',''):real.execFile(program,args,options,callback)};
    const sandbox={module:{exports:{}},process,__dirname,require:id=>id==='vscode'?vscode:id==='node:child_process'?subprocess:require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'navigation.js'),'utf8'),sandbox);sandbox.module.exports.activate({subscriptions:[]});
    await handlers['localLatex.checkUnusedCitations']();
    assert.deepEqual(errors,[]);assert.equal(editor.selection.start.offset,text.indexOf('@book'));assert.equal(calls.length,1);
});
test('native unused-citation check resolves output placeholders, preserves files and refuses stale/child documents', async () => {
    const root = fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT, 'latex-citations-'));
    const file = path.join(root, 'draft.tex'), out = path.join(root, '.latex-build', 'draft');
    fs.mkdirSync(out, {recursive: true});
    fs.writeFileSync(file, '\\documentclass{article}\n\\begin{document}Text.\\end{document}\n', 'utf8');
    fs.writeFileSync(path.join(root, 'refs.bib'), '@article{used,\n title={Used},\n author={A, B},\n year={2024}\n}\n@article{unused,\n title={Unused},\n author={C, D},\n year={2025}\n}\n', 'utf8');
    const aux = path.join(out, 'draft.aux');
    fs.writeFileSync(aux, '\\relax\n\\citation{used}\n\\bibdata{refs}\n', 'utf8');
    fs.utimesSync(file, new Date(1000000), new Date(1000000));
    const original = fs.readFileSync(file), commands = {}, errors = [], picks = [];
    const document = {languageId: 'latex', uri: {scheme: 'file', fsPath: file}, isDirty: false, getText: () => fs.readFileSync(file, 'utf8')};
    const api = {
        window: {activeTextEditor: {document}, showErrorMessage: x => errors.push(x), showInformationMessage() {}, showQuickPick: async x => {picks.push(Array.from(x));}},
        workspace: {isTrusted: true, getWorkspaceFolder: () => ({uri: {fsPath: root}}), getConfiguration: name => ({get: key => name === 'latex-workshop' ? '%DIR%/.latex-build/%DOCFILE%' : process.env.LOCAL_LATEX_CHECKCITES || 'checkcites'})},
        languages: {registerFoldingRangeProvider() {return {dispose() {}};}},
        commands: {registerCommand(id, fn) {commands[id] = fn; return {dispose() {}};}}
    };
    const sandbox = {module: {exports: {}}, process, require: id => id === 'vscode' ? api : require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'navigation.js'), 'utf8'), sandbox);
    sandbox.module.exports.activate({subscriptions: []});
    await commands['localLatex.checkUnusedCitations']();
    assert.deepEqual(errors, []);
    assert.deepEqual(picks, [['unused']]);
    assert.deepEqual(fs.readFileSync(file), original);
    fs.writeFileSync(path.join(root,'refs.bib'),'@misc{used,author={A, B},title={Demo},year={2020}}\n@misc{unused,author={C, D},title={Sample},year={2021}}\n','utf8');
    fs.writeFileSync(aux,'\\relax\n\\citation{used}\n\\bibdata{refs}\n','utf8');
    await commands['localLatex.checkUnusedCitations']();
    assert.deepEqual(picks,[['unused'],['unused']]);
    fs.writeFileSync(aux, '\\relax\n\\citation{used}\n\\bibdata{missing-file}\n', 'utf8');
    await commands['localLatex.checkUnusedCitations']();
    assert.equal(errors.length, 1, 'exit 1 without a valid report must remain an error');
    assert.equal(picks.length, 2);
    fs.utimesSync(file, new Date(), new Date(Date.now() + 10000));
    await commands['localLatex.checkUnusedCitations']();
    assert.match(errors.at(-1), /重新编译/);
    document.getText = () => 'A child section.';
    await commands['localLatex.checkUnusedCitations']();
    assert.match(errors.at(-1), /主文档/);
});
test('existing CODEX blocks fold without inserting source comments or changing the document', async () => {
    const source = ['% CODEX-RULES-BEGIN', '% 中文规则', '% CODEX-RULES-END', '\\section{Method}',
        '% CODEX-PARAGRAPH-PLAN-BEGIN', '% paragraph plan', '% CODEX-PARAGRAPH-PLAN-END', 'Text.',
        '% CODEX-FILE-ROLES-BEGIN', '% {"schema":1}', '% CODEX-FILE-ROLES-END'];
    const original = source.join('\n');
    let provider; const commands = {}, calls = [];
    const document = {languageId: 'latex', lineCount: source.length, lineAt: i => ({text: source[i]})};
    const api = {
        window: {activeTextEditor: {document}},
        languages: {registerFoldingRangeProvider(selector, value) {provider = value; return {dispose() {}};}},
        FoldingRange: class {constructor(start, end, kind) {Object.assign(this, {start, end, kind});}},
        FoldingRangeKind: {Comment: 'comment'},
        commands: {
            registerCommand(id, fn) {commands[id] = fn; return {dispose() {}};},
            async executeCommand(...args) {calls.push(args);}
        }
    };
    const sandbox = {module: {exports: {}}, require: id => id === 'vscode' ? api : require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'navigation.js'), 'utf8'), sandbox);
    sandbox.module.exports.activate({subscriptions: []});
    const ranges = provider.provideFoldingRanges(document);
    assert.deepEqual(Array.from(ranges, r => [r.start, r.end]), [[0, 2], [4, 6], [8, 10]]);
    await commands['localLatex.foldReviewComments']();
    assert.equal(calls[0][0], 'editor.fold');
    assert.deepEqual(Array.from(calls[0][1].selectionLines), [0, 4, 8]);
    assert.equal(source.join('\n'), original);
    assert.equal(commands['localLatex.compareHistory'], undefined);
});
test('visual shortcuts pass the active custom-tab URI and never format another document', async () => {
    const uri = {scheme: 'file', path: '/paper/draft.tex', toString: () => 'file:///paper/draft.tex'};
    const commands = {}, calls = [];
    let switchCorrectly = false;
    const api = {
        window: {tabGroups: {activeTabGroup: {activeTab: {input: {uri}}}}},
        workspace: {isTrusted: true},
        languages: {registerFoldingRangeProvider() {return {dispose() {}};}},
        commands: {
            registerCommand(id, fn) {commands[id] = fn; return {dispose() {}};},
            async executeCommand(id, target) {
                calls.push([id, target]);
                if (id === 'latexVisualEditor.openSource' && switchCorrectly) api.window.activeTextEditor = {document: {uri}};
            }
        }
    };
    const sandbox = {module: {exports: {}}, require: id => id === 'vscode' ? api : require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'navigation.js'), 'utf8'), sandbox);
    sandbox.module.exports.activate({subscriptions: []});
    await commands['localLatex.toggleVisual']();
    assert.equal(calls[0][1], uri);
    await commands['localLatex.formatFromVisual']();
    assert(!calls.some(x => x[0] === 'localLatex.formatOnly'));
    switchCorrectly = true;
    await commands['localLatex.formatFromVisual']();
    assert.equal(calls.at(-1)[0], 'localLatex.formatOnly');
    calls.length=0;
    await commands['localLatex.formatFromVisual']();
    assert.deepEqual(calls.map(row=>row[0]),['localLatex.formatOnly']);
});

test('citation checks reject changed or unsaved recorded dependencies and allow a current snapshot', async () => {
    const root = fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT, 'citation-'));
    const main = path.join(root,'main.tex'), child = path.join(root,'section.tex'), aux = path.join(root,'main.aux');
    fs.writeFileSync(main, '\\documentclass{article}\n\\input{section}\n'); fs.writeFileSync(child,'\\cite{x}\n');
    fs.writeFileSync(aux,'\\citation{x}\n'); fs.writeFileSync(path.join(root,'main.fls'), `PWD ${root}\nINPUT main.tex\nINPUT section.tex\n`);
    for (const [file, time] of [[main,1000],[child,3000],[aux,2000]]) fs.utimesSync(file,new Date(time*1000),new Date(time*1000));
    const calls=[], errors=[], handlers={}, doc={languageId:'latex',uri:{scheme:'file',fsPath:main},isDirty:false,getText:()=>fs.readFileSync(main,'utf8')};
    const vscode={window:{activeTextEditor:{document:doc},showErrorMessage:e=>errors.push(e),showQuickPick:async()=>{},showInformationMessage:()=>{}},
        workspace:{isTrusted:true,textDocuments:[],getWorkspaceFolder:()=>({uri:{fsPath:root}}),getConfiguration:name=>({get:()=>name==='latex-workshop'?'%DIR%':'checkcites'})},
        commands:{registerCommand:(id,fn)=>(handlers[id]=fn,{dispose(){}})},languages:{registerFoldingRangeProvider:()=>({dispose(){}})}};
    const cp={execFile:(program,args,options,cb)=>{calls.push(args);cb(null,'Unused references in your TeX document: 0\n','');}};
    const sandbox={module:{exports:{}},process,require:id=>id==='vscode'?vscode:id==='node:child_process'?cp:id==='./tools'?{environment:()=>({})}:require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'navigation.js'),'utf8'),sandbox); sandbox.module.exports.activate({subscriptions:[]});
    await handlers['localLatex.checkUnusedCitations'](); assert.equal(calls.length,0); assert.match(errors.pop(),/编译依赖比/);
    fs.utimesSync(child,new Date(1000*1000),new Date(1000*1000));
    vscode.workspace.textDocuments=[{uri:{scheme:'file',fsPath:child},isDirty:true}];
    await handlers['localLatex.checkUnusedCitations'](); assert.equal(calls.length,0); assert.match(errors.pop(),/未保存/);
    vscode.workspace.textDocuments[0].isDirty=false;
    await handlers['localLatex.checkUnusedCitations'](); assert.equal(calls.length,1); assert.equal(errors.length,0);
    const bib=path.join(root,'refs.bib');
    fs.writeFileSync(bib,'@article{x,title={Example}}\n');
    fs.writeFileSync(aux,'\\citation{x}\n\\bibdata{refs}\n');
    fs.utimesSync(aux,new Date(2000*1000),new Date(2000*1000));
    fs.utimesSync(bib,new Date(3000*1000),new Date(3000*1000));
    await handlers['localLatex.checkUnusedCitations'](); assert.equal(calls.length,1); assert.match(errors.pop(),/文献来源比/);
    fs.utimesSync(bib,new Date(1000*1000),new Date(1000*1000));
    fs.writeFileSync(path.join(root,'main.fls'), `PWD ${root}\nINPUT main.tex\nINPUT missing-section.tex\n`);
    await handlers['localLatex.checkUnusedCitations'](); assert.equal(calls.length,1); assert.match(errors.pop(),/编译依赖已不存在/);
});
