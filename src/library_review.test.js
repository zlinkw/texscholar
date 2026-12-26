'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('./library_review');
const terminology = require('./terminology');

test('persistent approval shows a final receipt and cannot apply a stale proposal',async t=>{
    const context={globalStorageUri:{fsPath:'fixture'}};
    const calls=[];
    let state='stale', receive, close, panel;
    const vscode={ViewColumn:{Active:1},workspace:{isTrusted:true,getConfiguration:()=>({get:()=>''})},window:{
        createWebviewPanel(){return panel={visible:true,onDidDispose(fn){close=fn;},webview:{onDidReceiveMessage(fn){receive=fn;}}};}
    }};
    t.mock.method(require('./tools'),'discover',()=>({found:{pythonPath:'fixture'}}));
    t.mock.method(require('./backup'),'run',async (_py,_args,_root,input)=>{
        calls.push(JSON.parse(input).action);
        return JSON.stringify({status:calls.at(-1)==='diff'?state:'applied',revision:'rev',changes:['</pre><script>']});
    });
    assert.equal((await review.confirm(vscode,context,'personal-1')).status,'stale');
    assert.equal(panel,undefined);
    state='pending';
    const first=review.confirm(vscode,context,'personal-1');
    await new Promise(setImmediate);close();
    assert.equal((await first).status,'cancelled');
    const second=review.confirm(vscode,context,'personal-1');
    await new Promise(setImmediate);
    assert.match(panel.webview.html,/&lt;script&gt;/);
    receive('approve');receive('approve');
    assert.equal((await second).status,'applied');
    assert.match(panel.webview.html,/已应用/);
    assert.doesNotMatch(panel.webview.html,/id="approve"/);
    assert.deepEqual(calls,['diff','diff','diff','apply']);
});

test('each additional MCP button maps to a declared TeXScholar action',()=>{
    const ids=new Set(require('../package.json').contributes.commands.map(c=>c.command));
    for(const name of Object.values(require('./editor_actions.json')))assert(ids.has('localLatex.'+name),name);
});

test('library changes need a visible, live preview and explicit editor confirmation', async t => {
    let provider, command, choice, closed, trusted = true;
    const calls = [];
    const vscode = {
        Uri:{parse: value => value},
        commands:{registerCommand:(id,fn) => {command = fn;}},
        workspace:{
            isTrusted:true, getConfiguration:() => ({get:()=>''}),
            registerTextDocumentContentProvider:(_,value) => {provider = value;},
            openTextDocument:async uri => ({uri, isClosed:closed})
        },
        window:{
            showInputBox:async () => undefined,
            showTextDocument:async doc => assert.equal(JSON.parse(provider.provideTextDocumentContent(doc.uri)).revision,'rev'),
            showInformationMessage:async () => choice
        }
    };
    const context = {subscriptions:[],globalStorageUri:{fsPath:'fixture'}};
    review.register(vscode,context);
    t.mock.method(require('./tools'),'discover',()=>({found:{pythonPath:'fixture'}}));
    t.mock.method(require('./backup'),'run',async (py,args,root,input) => {
        calls.push(JSON.parse(input));
        return JSON.stringify({status:calls.at(-1).action === 'diff' ? 'pending' : 'applied',revision:'rev'});
    });
    await command();
    await assert.rejects(review.confirm(vscode,context,'personal-id',()=>false),/宿主/);
    assert.deepEqual(calls,[]);
    for (const [answer,isClosed] of [[undefined,false],['取消',false],['确认应用此批变更',true]]) {
        choice = answer; closed = isClosed;
        assert.equal((await review.confirm(vscode,context,'personal-id')).status,'cancelled');
    }
    closed = false;
    await assert.rejects(review.confirm(vscode,context,'personal-id',()=>{const previous=trusted;trusted=false;return previous;}),/宿主/);
    assert.ok(calls.every(call=>call.action==='diff'));
    assert.equal((await review.confirm(vscode,context,'personal-id')).status,'applied');
    assert.deepEqual(calls.at(-1),{action:'apply',proposal_id:'personal-id',expected_revision:'rev'});
});

test('per-paper stable IDs and forms share the editor validation boundary', () => {
    const term = {id:'a',preferred:'name',concept:'c',parents:['p'],forms:{plural:'names'}};
    terminology.validate({terms:[term,{preferred:'legacy'}]});
    for (const invalid of [term,{...term,id:'b',forms:{plural:2}},{...term,id:'b',parents:'p'}])
        assert.throws(()=>terminology.validate({terms:[term,invalid]}));
});
