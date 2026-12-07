'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {activate, GROUPS} = require('./quick_actions');

test('activity bar actions route only to registered features while keeping the existing panel', async () => {
    const views = new Map(), context = {subscriptions:[]}, calls=[], messages=[]; let receive;
    const vscode = {commands:{executeCommand:async (command,arg)=>{calls.push([command,arg]);if(arg.sidebarCommand==='localLatex.checkEnvironment')throw Error('环境检查失败');}},window:{registerWebviewViewProvider(id, provider) {
        assert(!views.has(id)); views.set(id,provider); return {dispose() {}};
    }}};
    const result = activate(context, vscode);
    assert.equal(views.get('texscholar.quickActions'),result.provider);
    result.provider.resolveWebviewView({webview:{onDidReceiveMessage:f=>{receive=f;return {dispose(){}};},postMessage:m=>messages.push(m)},onDidDispose(){}});
    const actions = GROUPS.flatMap(group=>group.actions.map(([label,command])=>({label,command:{command}})));
    assert.deepEqual(actions.map(item=>item.command.command), ['localLatex.reviewWorkbench','localLatex.openReviewList',
        'localLatex.manageReviewNotes','localLatex.startPaperTask','localLatex.paperBackground','localLatex.personalPrompts',
        'localLatex.checkEnvironment','localLatex.checkForUpdates','localLatex.exportCleanSource',
        'localLatex.exportReviewSnapshot','localLatex.restoreReviewSnapshot','localLatex.transferPaperPreferences']);
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
    assert(pkg.contributes.viewsContainers.activitybar.some(view=>view.id==='texscholarTools'));
    assert(pkg.contributes.views.texscholarTools.some(view=>view.id==='texscholar.quickActions' && !view.when));
    assert(pkg.contributes.viewsContainers.panel.some(view=>view.id==='texscholarReviews'));
    assert(pkg.contributes.views.texscholarReviews.some(view=>view.id==='texscholar.reviewList'));
    const declared = new Set(pkg.contributes.commands.map(row=>row.command));
    for (const item of actions) if (item.command.command!=='localLatex.openReviewList') assert(declared.has(item.command.command));
    assert.equal(pkg.contributes.views.texscholarTools[0].type,'webview');
    for (const item of actions) await receive({command:item.command.command});
    assert.deepEqual(calls,actions.map(item=>['localLatex.reviewWorkbench',{sidebarCommand:item.command.command}]));
    await receive({command:'workbench.action.closeWindow'});assert.equal(calls.length,12);
    assert.equal(messages[0].message,'环境检查失败');
});
