'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createReviewListView,rowKey}=require('./review_list_view');

function fixture() {
    let receive;const checked=new Set(), commands=[];
    const vscode={window:{registerWebviewViewProvider(_id,p){p.resolveWebviewView({webview:{onDidReceiveMessage:f=>{receive=f;},postMessage(){},options:{}},onDidDispose(){}});return {dispose(){}};}},commands:{async executeCommand(...args){commands.push(args);}}};
    let visible=[];
    const actions={visibleTitles:targets=>{visible=targets;},isChecked:t=>checked.has(t.id),hasSelection:()=>checked.size>0,check(t,value){value?checked.add(t.id):checked.delete(t.id);}};
    const {list,byKey}=createReviewListView(vscode,{subscriptions:[]},actions);
    const row=(id,version='v1',alias=id)=>({id:alias,label:id,reviewTarget:{repo:'p',owner:'o',session:'s',id,version},command:{command:'open',arguments:[id]},children:[]});
    const rows=['1','2','3','4'].map(id=>row(id));list.setRows(rows);
    const send=(type,item,extra={})=>receive({type,key:rowKey(item),...extra});
    return {list,byKey,checked,commands,row,rows,send,visible:()=>visible};
}

test('visible titles resolve only to current review rows and never activate or select them',async()=>{
    const f=fixture(),[first,second]=f.rows;
    const newer=f.row(first.id,'v2');
    f.list.setRows([newer,second]);
    await f.send('titles',first,{keys:[rowKey(first),rowKey(second),'unknown']});
    assert.deepEqual(f.visible(),[second.reviewTarget]);
    await f.send('titles',second,{keys:[]});
    assert.deepEqual(f.visible(),[]);
    assert.deepEqual(f.commands,[]);
    assert.equal(f.checked.size,0);
});

test('browsing does not enter an existing checkbox selection or a later Ctrl selection',async()=>{
    const f=fixture(),[a,b,c]=f.rows;
    await f.send('check',a,{checked:true});await f.send('activate',c);await f.send('activate',b,{ctrl:true});
    assert.deepEqual([...f.checked].sort(),['1','2']);
    await f.send('activate',b,{ctrl:true});assert.deepEqual([...f.checked],['1']);
    f.checked.clear();await f.send('activate',c);await f.send('check',a,{checked:true});await f.send('activate',b,{ctrl:true});
    assert.deepEqual([...f.checked].sort(),['1','2']);
});

test('first browse plus Ctrl, aliases, and visible Shift selection retain explicit targets',async()=>{
    const f=fixture(),[a,b,c,d]=f.rows,alias=f.row('1','v1','alias-1');f.list.setRows([...f.rows,alias]);
    await f.send('activate',a);await f.send('activate',c,{ctrl:true});assert.deepEqual([...f.checked].sort(),['1','3']);
    await f.send('activate',c,{ctrl:true});assert.deepEqual([...f.checked],['1']);
    await f.send('activate',alias,{ctrl:true});assert.equal(f.checked.size,0);
    await f.send('activate',a);await f.send('activate',d,{shift:true,visible:[a,d].map(rowKey)});assert.deepEqual([...f.checked],['1','4']);
});

test('old rendered identities cannot act on a newer candidate, including visible Shift rows',async()=>{
    const f=fixture(),[a,b,c]=f.rows,old=rowKey(b), newer=f.row('2','v2');
    f.list.setRows([a,newer,c]);
    await f.send('check',b,{checked:true});await f.send('activate',b,{ctrl:true});await f.send('activate',b);
    assert.equal(f.checked.size,0);assert.equal(f.commands.length,0);assert.equal(f.byKey(old),undefined);assert.equal(f.byKey(rowKey(newer)),newer);
    await f.send('activate',a);await f.send('activate',c,{shift:true,visible:[a,b,c].map(rowKey)});assert.equal(f.checked.size,0);
    await f.send('activate',c,{shift:true,visible:[a,newer,c].map(rowKey)});assert.deepEqual([...f.checked],['1','2','3']);
    f.list.setRows([a,{...newer},c]);assert(f.byKey(rowKey(newer)));
    await f.send('check',newer,{checked:false});await f.send('check',newer,{checked:true});assert(f.checked.has('2'));
});
