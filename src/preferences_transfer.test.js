'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
test('schema 1 preferences migrate selected entries and explicitly replace one target',async()=>{
    const root=fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT,'preferences-')),project=path.join(root,'paper'),storage=path.join(root,'storage'),registrations=path.join(storage,'mcp-workspaces');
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
    await require('./mcp_setup').activate(context,vscode).ready;
    const run=handlers.get('localLatex.transferPaperPreferences');
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='personal'),items=>[items[0],items[2]],items=>items.find(x=>x.id==='merge')];
    await run();
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='personal'),items=>[items[1]],items=>items.find(x=>x.id==='individual'),items=>items.find(x=>x.index===0)];
    await run();
    assert.match(messages.at(-1),/保留／新增／替换/);
    assert.match(messages.at(-1),/审核习惯 · 明确替换 · 已停用/);
    picks=[items=>items.find(x=>x.id==='import'),items=>items.find(x=>x.id==='background'),items=>[items[0]],items=>items.find(x=>x.id==='merge')];
    await run();
    picks=[items=>items.find(x=>x.id==='export'),items=>[items.find(x=>x.id==='personal')],items=>[items[1]]];
    await run();
    const packet=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(packet.schema,1);assert.deepEqual(packet.background,[]);assert.deepEqual(packet.personal,[incoming[2]]);
    assert.equal(navigated[0][0],'revealFileInOS');assert.equal(navigated[0][1].fsPath,output);
    const cli=path.join(__dirname,'paper_background.py');
    const actual=JSON.parse(cp.execFileSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8',cli,'--registrations',registrations,'read-personal'],{cwd:root,encoding:'utf8'}));
    assert.deepEqual(actual.entries,[incoming[1],incoming[2]]);
    const paper=JSON.parse(cp.execFileSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8',cli,'--registrations',registrations,'--project',project,'read'],{cwd:root,encoding:'utf8'}));
    assert.deepEqual(paper.entries,[background[0]]);
});
