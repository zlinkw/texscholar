'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createReviewListView}=require('./review_list_view');

test('explicit modifiers and checkboxes share one selection without including browsed rows',async()=>{
    let receive;const commands=[],checked=new Set();
    const vscode={window:{registerWebviewViewProvider(_id,p){p.resolveWebviewView({webview:{onDidReceiveMessage:f=>{receive=f;},postMessage(){},options:{}},onDidDispose(){}});return {dispose(){}};}},commands:{async executeCommand(...args){commands.push(args);}}};
    const context={subscriptions:[]},actions={isChecked:t=>checked.has(t.id),check(t,value){value?checked.add(t.id):checked.delete(t.id);}};
    const {list}=createReviewListView(vscode,context,actions);
    const rows=['1','2','3','4'].map(id=>({id,label:id,reviewTarget:{id},command:{command:'open',arguments:[id]},children:[]}));
    list.setRows(rows);
    await receive({type:'activate',id:'1'});await receive({type:'activate',id:'3',ctrl:true});assert.deepEqual([...checked],['1','3']);
    await receive({type:'activate',id:'3',ctrl:true});assert.deepEqual([...checked],['1']);
    await receive({type:'check',id:'2',checked:true});await receive({type:'activate',id:'4'});assert.deepEqual([...checked],['1','2']);
    await receive({type:'check',id:'2',checked:false});await receive({type:'activate',id:'2',shift:true,visible:['1','2','3','4']});assert.deepEqual([...checked].sort(),['1','2','3','4']);
    checked.clear();await receive({type:'activate',id:'1'});await receive({type:'activate',id:'4',shift:true,visible:['1','4']});assert.deepEqual([...checked],['1','4']);
    assert.deepEqual(commands,[['open','1'],['open','4'],['open','1']]);
});
