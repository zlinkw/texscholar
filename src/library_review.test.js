'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('./library_review');
const terminology = require('./terminology');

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
