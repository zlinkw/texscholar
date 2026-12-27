'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('./library_review');
const terminology = require('./terminology');

test('stale proposals stop and only deletion asks once before applying a batch',async t=>{
    const context={globalStorageUri:{fsPath:'fixture'}};
    const calls=[];
    let state='stale', answer, prompts=0;
    const vscode={workspace:{isTrusted:true,getConfiguration:()=>({get:()=>''})},window:{
        showWarningMessage:async (title,options,action)=>{
            prompts++;assert.match(title,/删除 1 条/);assert.match(options.detail,/term-1/);assert.match(options.detail,/同批/);
            return answer && action;
        }
    }};
    t.mock.method(require('./tools'),'discover',()=>({found:{pythonPath:'fixture'}}));
    t.mock.method(require('./backup'),'run',async (_py,_args,_root,input)=>{
        calls.push(JSON.parse(input).action);
        return JSON.stringify({status:calls.at(-1)==='diff'?state:'applied',revision:'rev',
            changes:[{id:'term-1',before:{},after:null},{id:'term-2',after:{}}]});
    });
    assert.equal((await review.confirm(vscode,context,'personal-1')).status,'stale');
    assert.equal(prompts,0);
    state='pending';
    assert.equal((await review.confirm(vscode,context,'personal-1')).status,'cancelled');
    answer=true;
    assert.equal((await review.confirm(vscode,context,'personal-1')).status,'applied');
    assert.equal(prompts,2);
    assert.deepEqual(calls,['diff','diff','diff','apply']);
});

test('MCP project terms only ask for deletions and recheck the host before applying',async()=>{
    const root=require('./test_root'),calls=[];
    let active=true;
    const vscode={workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}]},
        window:{showWarningMessage:async(title,options)=>{calls.push(options.detail);return undefined;}}};
    const run=changes=>require('./plugin_control').execute(vscode,{},root,{action:'confirm_term_patch',changes},()=>active);
    const before={id:'term-A',preferred:'Alpha'};
    assert.equal((await run([{id:before.id,before,after:{...before,preferred:'A'}}])).status,'confirmed');
    assert.equal(calls.length,0);
    assert.equal((await run([{id:before.id,before,after:null}])).status,'cancelled');
    assert.equal((await run({before:[before],after:[]})).status,'cancelled');
    assert.equal(calls.length,2);assert(calls.every(text=>text.includes(before.id)));
    vscode.window.showWarningMessage=async(_title,_options,action)=>{active=false;return action;};
    await assert.rejects(run([{id:before.id,before,after:null}]),/资格/);
});

test('each additional MCP button maps to a declared TeXScholar action',()=>{
    const ids=new Set(require('../package.json').contributes.commands.map(c=>c.command));
    for(const name of Object.values(require('./editor_actions.json')))assert(ids.has('localLatex.'+name),name);
});

test('non-deleting library changes apply directly in a trusted live host at the expected revision', async t => {
    let command, trusted = true;
    const calls = [];
    const vscode = {
        Uri:{parse: value => value},
        commands:{registerCommand:(id,fn) => {command = fn;}},
        workspace:{
            isTrusted:true, getConfiguration:() => ({get:()=>''})
        },
        window:{
            showInputBox:async () => undefined,
            showWarningMessage:async()=>assert.fail('unexpected approval')
        }
    };
    const context = {subscriptions:[],globalStorageUri:{fsPath:'fixture'}};
    review.register(vscode,context);
    t.mock.method(require('./tools'),'discover',()=>({found:{pythonPath:'fixture'}}));
    t.mock.method(require('./backup'),'run',async (py,args,root,input) => {
        calls.push(JSON.parse(input));
        return JSON.stringify({status:calls.at(-1).action === 'diff' ? 'pending' : 'applied',revision:'rev',changes:[{id:'t',after:{}}]});
    });
    await command();
    await assert.rejects(review.confirm(vscode,context,'personal-id',()=>false),/宿主/);
    assert.deepEqual(calls,[]);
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
