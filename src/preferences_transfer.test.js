'use strict';
const testRoot = require('./test_root');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
test('schema 1 preferences migrate selected entries and explicitly replace one target',async()=>{
    const root=fs.mkdtempSync(path.join(testRoot,'preferences-')),project=path.join(root,'paper'),storage=path.join(root,'storage'),registrations=path.join(storage,'mcp-workspaces');
    fs.mkdirSync(project);fs.mkdirSync(registrations,{recursive:true});
    fs.writeFileSync(path.join(project,'paper.tex'),'\\documentclass{article}\n\\begin{document}\nFictional.\n\\end{document}\n','utf8');
    fs.writeFileSync(path.join(registrations,'fixture.json'),JSON.stringify({roots:[project]}),'utf8');
    const incoming=[{category:'writing',text:'第一条\n第二行',enabled:true},{category:'review',text:'明确替换',enabled:false},{category:'response',text:'保留第三条',enabled:true}];
    const input=path.join(root,'legacy.json'),output=path.join(root,'selected.json');
    const background=[{kind:'method',text:'术语第一行\n术语第二行',evidence:'source',source:'虚构第3节',scope:'paper.tex'},{kind:'data',text:'不导入',evidence:'author',source:''}];
    fs.writeFileSync(input,JSON.stringify({schema:1,type:'texscholar-preferences',background,personal:incoming}),'utf8');
    const watch=()=>({dispose(){},onDidCreate:()=>({dispose(){}}),onDidChange:()=>({dispose(){}}),onDidDelete:()=>({dispose(){}})});
    const handlers=new Map(),folder={name:'fictional',uri:{scheme:'file',fsPath:project}},messages=[],navigated=[];
    let picks=[];
    const vscode={RelativePattern:class {},ViewColumn:{One:1},Uri:{file:fsPath=>({fsPath})},
        workspace:{isTrusted:true,workspaceFolders:[folder],getConfiguration:()=>({get:key=>key==='pythonPath'?process.env.LOCAL_LATEX_PYTHON:undefined}),
            findFiles:async()=>[],createFileSystemWatcher:watch,onDidChangeWorkspaceFolders:()=>({dispose(){}})},
        commands:{registerCommand:(id,fn)=>{handlers.set(id,fn);return {dispose(){}};},getCommands:async()=>[],executeCommand:async(...args)=>navigated.push(args)},
        window:{showQuickPick:async items=>picks.shift()(items),showOpenDialog:async()=>[{fsPath:input}],showSaveDialog:async()=>({fsPath:output}),
            showWarningMessage:async(message,_options,action)=>{messages.push(message);return action;},showInformationMessage:async message=>message.startsWith('资料已导出')?'查看导出文件':undefined,showErrorMessage:message=>{throw Error(message);}}};
    const state={get:()=>undefined,update:async()=>{}},context={subscriptions:[],globalStorageUri:{fsPath:storage},globalState:state,workspaceState:state};
    let lastPaper;
    const paperBackground=async(project,action,payload)=>{
        const script="import json,sys;sys.path.insert(0,sys.argv[1]);from paper_background import read;print(json.dumps(read(sys.argv[2],sys.argv[3],sys.argv[4]),ensure_ascii=False))";
        if(action==='read'){lastPaper=JSON.parse(cp.execFileSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8','-c',script,path.join(__dirname),registrations,project,payload.state,action],{cwd:project,encoding:'utf8'}));return lastPaper;}
        const writeScript="import json,sys;sys.path.insert(0,sys.argv[1]);from paper_background import write;data=json.load(sys.stdin);print(json.dumps(write(sys.argv[2],sys.argv[3],sys.argv[4],data['revision'],data['entries']),ensure_ascii=False))";
        return JSON.parse(cp.execFileSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8','-c',writeScript,path.join(__dirname),registrations,project,payload.state],{cwd:project,encoding:'utf8',input:JSON.stringify(payload)}));
    };
    await require('./mcp_setup').activate(context,vscode,{paperBackground}).ready;
    const run=handlers.get('localLatex.transferPaperPreferences');
    vscode.workspace.workspaceFolders=[];
    let created=0,revealed=0,receive,dispose,notice;
    const panel={reveal(){revealed++;},onDidDispose(fn){dispose=fn;},
        webview:{onDidReceiveMessage(fn){receive=fn;},postMessage(message){notice=message.type;}}};
    vscode.window.createWebviewPanel=()=>{created++;return panel;};
    const open=handlers.get('localLatex.personalPrompts');
    await open();
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='personal'),items=>[items[0],items[2]],items=>items.find(x=>x.id==='merge')];
    await run();
    assert.match(panel.webview.html,/保留第三条/);
    await open();
    assert.equal(created,1);assert.equal(revealed,1);
    const before=panel.webview.html, draft={...incoming[0],text:'未保存的修改'};
    await receive({type:'draft',entry:draft});
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='personal'),items=>[items[1]],items=>items.find(x=>x.id==='individual'),items=>items.find(x=>x.index===0)];
    await run();
    await open();
    assert.equal(created,1);assert.equal(revealed,2);
    assert.equal(panel.webview.html,before);assert.equal(notice,'changed');
    await assert.rejects(receive({type:'save',revision:1,index:0,entry:draft}),/资料已变化/);
    await receive({type:'cancel'});
    assert.match(panel.webview.html,/明确替换/);
    await assert.rejects(receive({type:'delete',revision:1,index:0}),/资料已变化/);
    await dispose();
    assert.deepEqual(messages,[]);
    assert.equal(lastPaper,undefined);
    vscode.workspace.workspaceFolders=[folder];
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='background'),items=>[items[0]],items=>items.find(x=>x.id==='merge')];
    await run();
    const importedPaper=lastPaper;
    vscode.workspace.workspaceFolders=[folder,{name:'other',uri:{scheme:'file',fsPath:path.join(root,'other')}}];
    picks=[items=>items.find(x=>x.id==='export'),items=>[items.find(x=>x.id==='personal')],items=>[items[1]]];
    await run();
    const packet=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(packet.schema,1);assert.deepEqual(packet.background,[]);assert.deepEqual(packet.personal,[incoming[2]]);
    assert.equal(navigated[0][0],'revealFileInOS');assert.equal(navigated[0][1].fsPath,output);
    const cli=path.join(__dirname,'paper_background.py');
    const actual=JSON.parse(cp.execFileSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8',cli,'--registrations',registrations,'read-personal'],{cwd:root,encoding:'utf8'}));
    assert.deepEqual(actual.entries,[incoming[1],incoming[2]]);
    assert.equal(lastPaper,importedPaper);
    const savedPaper=await paperBackground(project,'read',{state:importedPaper.state});
    assert.deepEqual(savedPaper.entries,[background[0]]);
});
