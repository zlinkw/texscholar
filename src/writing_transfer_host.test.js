'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=require('./test_root');
const review=require('./library_review');
const {create}=require('./writing_transfer');

const selection=[{kind:'slot',id:'实验'}];
const doc={format:'texscholar-library',version:1,scope:'personal',items:selection};
const plan={selection,strategy:'keep',replace:[]};
function host() {
    const dir=fs.mkdtempSync(path.join(root,'transfer-'));
    const file=name=>({scheme:'file',fsPath:path.join(dir,name)});
    const queue=[], calls=[];
    const vscode={workspace:{isTrusted:true},window:{
        showOpenDialog:async()=>queue.shift(),showSaveDialog:async()=>queue.shift()
    }};
    const transfer=create(vscode,{},async (tool,args)=>{
        assert.equal(tool,'library_transfer');
        calls.push(args);
        if (args.action==='import')return {status:'pending',proposal_id:'personal-55'};
        return {document:doc,dependencies:[],errors:[],revision:'rev'};
    },()=>dir,()=>true);
    return {file,queue,calls,vscode,send:(action,args)=>transfer({action,scope:'personal',...args})};
}

test('export creates a new local UTF-8 JSON only and respects cancellation',async()=>{
    const {file,queue,calls,send}=host();
    const target=file('论文.json');
    queue.push(target,target,file('wrong.tex'),{scheme:'untitled'});
    const result=await send('export',{selection,revision:'rev'});
    assert.equal(calls[0].expected_revision,'rev');
    assert.deepEqual(result,{file:'论文.json',count:1,dependencies:[]});
    await assert.rejects(send('export'),/文件已存在/);
    assert.deepEqual(JSON.parse(fs.readFileSync(target.fsPath,'utf8')),doc);
    for (let n=0;n<2;n++) await assert.rejects(send('export'),/本地 JSON/);
    assert.equal((await send('export')).status,'cancelled');
});

test('only the exact preview of the selected import may be applied once',async t=>{
    const {file,queue,calls,send}=host();
    const target=file('bundle.json');
    fs.writeFileSync(target.fsPath,'\uFEFF'+JSON.stringify(doc),'utf8');
    queue.push([target]);
    assert.deepEqual((await send('loadImport')).items,selection);
    await assert.rejects(send('preview',{scope:'project'}),/选择导入文件/);
    await assert.rejects(send('import',plan),/重新预览/);
    await send('preview',plan);
    await assert.rejects(send('import',{...plan,revision:'rev',strategy:'replace'}),/重新预览/);
    await assert.rejects(send('import',{...plan,revision:'other'}),/重新预览/);
    t.mock.method(review,'confirm',async (_v,_c,id)=>{
        assert.equal(id,'personal-55');
        return {status:'applied'};
    });
    const args={...plan,revision:'rev',document:{}};
    assert.equal((await send('import',args)).status,'applied');
    assert.deepEqual(calls.at(-1).document,doc);
    assert.ok(calls.at(-1).operation_id);
    await assert.rejects(send('import',args),/重新预览/);
    await send('preview',plan);
    review.confirm.mock.mockImplementation(async()=>({status:'stale'}));
    await assert.rejects(send('import',args),/personal-55.*过期/);
});

test('compare respects order, malformed files and lost trust never reach the backend',async()=>{
    const {file,queue,calls,send,vscode}=host();
    const a=file('a.json'), b=file('b.json');
    const second={...doc,scope:'source'};
    fs.writeFileSync(a.fsPath,JSON.stringify(doc),'utf8');
    fs.writeFileSync(b.fsPath,JSON.stringify(second),'utf8');
    queue.push([a],[b],[a]);
    assert.equal((await send('compare')).file2,'b.json');
    assert.deepEqual(calls[0].other,doc);
    assert.deepEqual(calls[0].document,second);
    assert.equal((await send('compare')).status,'cancelled');
    for (const bad of [Buffer.from([255]),'{}',JSON.stringify({...doc,items:selection.concat(selection)})]) {
        fs.writeFileSync(a.fsPath,bad,'utf8');
        queue.push([a]);
        await assert.rejects(send('loadImport'),/UTF-8|版本|重复/);
    }
    vscode.window.showOpenDialog=async()=>{vscode.workspace.isTrusted=false;return [b];};
    await assert.rejects(send('loadImport'),/工作区/);
    assert.equal(calls.length,1);
});

test('project JSON comparison works offline with no workspace',async()=>{
    const {file,queue,vscode}=host();
    const a=file('terms.json');
    fs.writeFileSync(a.fsPath,JSON.stringify({...doc,scope:'project',items:[]}),'utf8');
    queue.push([a],[a]);
    const send=create(vscode,{},async(_,args)=>{
        assert.equal(args.project,undefined);
        return {changes:[]};
    },()=>assert.fail('offline'),()=>true);
    assert.deepEqual((await send({action:'compare',scope:'project'})).changes,[]);
});

test('command opens the transfer tab and only uses the active project',async()=>{
    const commands=new Map();
    let receive,reply;
    const vscode={commands:{registerCommand:(id,fn)=>commands.set(id,fn)},ViewColumn:{Active:1},
        workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}]},
        window:{createWebviewPanel:()=>({onDidDispose(){},webview:{
            onDidReceiveMessage(fn){receive=fn;},postMessage(m){reply=m;}
        }})}};
    review.register(vscode,{subscriptions:[]});
    await commands.get('localLatex.writingLibraryTransfer')();
    await receive({idNumber:1,action:'init'});
    assert.equal(reply.result.initialPage,'transfer');
    vscode.workspace.workspaceFolders=[];
    await receive({idNumber:2,action:'catalog',scope:'project',project:'untrusted'});
    assert.match(reply.error,/本地论文项目/);
});
