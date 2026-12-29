'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {openPreferences,refreshPreferences,html}=require('./preferences_ui');

test('multiline preference edits save the same profile and return to the list',async()=>{
    let listener,dispose,rendered='',recovered,data={profile_id:'profile',revision:1,entries:[{category:'writing',text:'第一行\n第二行',enabled:true}]};
    const panel={onDidDispose(fn){dispose=fn;},webview:{set html(value){rendered=value;},onDidReceiveMessage(fn){listener=fn;},postMessage(){}}};
    const vscode={ViewColumn:{One:1},workspace:{openTextDocument:async input=>input},window:{createWebviewPanel:()=>panel,showTextDocument:async doc=>{recovered=doc.content;},showWarningMessage:async()=>undefined,showErrorMessage:message=>{throw Error(message);}}};
    const calls=[],invoke=async(action,input)=>{calls.push({action,input});if(action==='write-personal')data={...data,revision:data.revision+1,entries:input.entries};return data;};
    await openPreferences(vscode,{personal:true,invoke});
    assert.match(rendered,/检索内容或来源/);assert.match(rendered,/<textarea/);
    await listener({type:'save',revision:1,index:0,entry:{category:'response',text:'第一行\n新增一行',enabled:false}});
    assert.equal(calls[1].input.profile_id,'profile');assert.equal(calls[1].input.revision,1);
    assert.deepEqual(data.entries,[{category:'response',text:'第一行\n新增一行',enabled:false}]);assert.match(rendered,/新增一行/);
    await listener({type:'draft',entry:{category:'review',text:'尚未保存\n草稿',enabled:false}});await dispose();
    assert.match(recovered,/类别：审核习惯/);assert.match(recovered,/启用：否/);assert.match(recovered,/尚未保存\n草稿/);
    assert(!html({entries:[{category:'other',text:'</script><script>bad()',enabled:true}]},true).includes('</script><script>bad()'));
});

test('closing a background draft preserves its edited structure without saving',async()=>{
    let listener,dispose,recovered,rendered,writes=0;
    const panel={onDidDispose(fn){dispose=fn;},webview:{set html(value){rendered=value;},onDidReceiveMessage(fn){listener=fn;}}};
    const vscode={ViewColumn:{One:1},workspace:{openTextDocument:async input=>input},window:{createWebviewPanel:()=>panel,showTextDocument:async doc=>{recovered=doc.content;}}};
    await openPreferences(vscode,{folder:{name:'fixture',uri:{fsPath:'fixture'}},personal:false,invoke:async action=>{if(action==='write')writes++;return {revision:0,entries:[]};}});
    const imported={revision:1,entries:[{kind:'method',text:'新背景',evidence:'author',source:''}]};
    refreshPreferences('other',imported);
    assert.doesNotMatch(rendered,/新背景/);
    refreshPreferences('fixture',imported);
    assert.match(rendered,/新背景/);
    await listener({type:'draft',entry:{kind:'method',text:'内容原文',evidence:'source',source:'figure 2',scope:'方法部分'}});await dispose();
    assert.match(recovered,/类别：方法与术语/);assert.match(recovered,/信息来源：可核对的来源/);assert.match(recovered,/来源位置：figure 2/);assert.match(recovered,/适用范围：方法部分/);assert.match(recovered,/内容原文/);assert.equal(writes,0);
});
