'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {openPreferences,html}=require('./preferences_ui');

test('multiline preference edits save the same profile and return to the list',async()=>{
    let listener,dispose,rendered='',recovered,data={profile_id:'profile',revision:1,entries:[{category:'writing',text:'第一行\n第二行',enabled:true}]};
    const panel={onDidDispose(fn){dispose=fn;},webview:{set html(value){rendered=value;},onDidReceiveMessage(fn){listener=fn;},postMessage(){}}};
    const vscode={ViewColumn:{One:1},workspace:{openTextDocument:async input=>input},window:{createWebviewPanel:()=>panel,showTextDocument:async doc=>{recovered=doc.content;},showWarningMessage:async()=>undefined,showErrorMessage:message=>{throw Error(message);}}};
    const calls=[],invoke=async(action,input)=>{calls.push({action,input});if(action==='write-personal')data={...data,revision:data.revision+1,entries:input.entries};return data;};
    await openPreferences(vscode,{personal:true,invoke});
    assert.match(rendered,/检索内容或来源/);assert.match(rendered,/<textarea/);
    await listener({type:'save',index:0,entry:{category:'response',text:'第一行\n新增一行',enabled:false}});
    assert.equal(calls[1].input.profile_id,'profile');assert.equal(calls[1].input.revision,1);
    assert.deepEqual(data.entries,[{category:'response',text:'第一行\n新增一行',enabled:false}]);assert.match(rendered,/新增一行/);
    await listener({type:'draft',entry:{text:'尚未保存\n草稿'}});await dispose();assert.equal(recovered,'尚未保存\n草稿');
    assert(!html({entries:[{category:'other',text:'</script><script>bad()',enabled:true}]},true).includes('</script><script>bad()'));
});
