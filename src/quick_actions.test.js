'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {activate, ACTIONS} = require('./quick_actions');

test('full activation registers sidebar targets while background discovery is pending', async () => {
    const calls=[], errors=[], modules=new Map(); let reject;
    const pending=new Promise((_,r)=>{reject=r;});
    const inline={headerSettled(){},pdfReview(){},warmPDFPages(){},watchPDFTranslations(){},closedPDFItems(){}};
    let bound;
    const host={onHeaderSettled:()=>()=>{},close:async()=>{}};
    const module={exports:{}};
    require('node:vm').runInNewContext(fs.readFileSync(require.resolve('./main'),'utf8'),{
        exports:module.exports, require:name=>{
            if(name==='vscode')return {window:{showErrorMessage:message=>errors.push(message)}};
            if(name==='./library_review')return {register:(api,context)=>{assert(api.window && context.subscriptions);calls.push(name);}};
            if(name==='./pdf_viewer')return {activate(){calls.push(name);},get:()=>({bindReview(...args){bound=args;}})};
            if(!modules.has(name)) modules.set(name,{activate:(...args)=>{
                calls.push(name);
                if(name==='./writing')assert.equal(args[2],pending);
                if(name==='./review_host_bridge')return host;
                if(name==='./inline_review')return inline;
                return {ready:pending};
            }});
            return modules.get(name);
        }
    });
    const result=await module.exports.activate({subscriptions:[]});
    assert.equal(result,inline);
    assert.deepEqual(bound,[inline.pdfReview,inline.warmPDFPages,inline.watchPDFTranslations,inline.closedPDFItems]);
    for(const name of ['menu_commands','backup','questions','document_roles','library_review','mcp_setup','updates','writing','pdf_navigation','inline_review'])
        assert(calls.includes('./'+name));
    reject(Error('discovery failed'));
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(errors,['TeXScholar 初始化未完成：discovery failed']);
    await module.exports.deactivate();
});

test('activity bar actions route only to registered features while keeping the existing panel', async () => {
    const views = new Map(), context = {subscriptions:[]}, calls=[], settingsCalls=[], messages=[], handlers=new Map(); let receive;
    const vscode = {commands:{registerCommand:(id,handler)=>{handlers.set(id,handler);return {dispose(){}};},executeCommand:async (...args)=>{calls.push(args[0]);settingsCalls.push(args);if(args[0]==='localLatex.checkEnvironment')throw Error('环境检查失败');}},window:{registerWebviewViewProvider(id, provider) {
        assert(!views.has(id)); views.set(id,provider); return {dispose() {}};
    }}};
    const result = activate(context, vscode);
    assert.equal(views.get('texscholar.quickActions'),result.provider);
    result.provider.resolveWebviewView({webview:{onDidReceiveMessage:f=>{receive=f;return {dispose(){}};},postMessage:m=>messages.push(m)},onDidDispose(){}});
    const actions = ACTIONS.map(([label,command])=>({label,command:{command}}));
    const actionIds=actions.map(item=>item.command.command);
    assert.equal(new Set(actionIds).size,actionIds.length,'each sidebar action appears once');
    for (const command of [
        'localLatex.prepareReviewBlock','localLatex.jumpQuestion','localLatex.openPluginSettings',
        'localLatex.resolveReviewHost','localLatex.migrateReviewState','localLatex.recoverReviewMigration','localLatex.confirmFileRoles',
        'localLatex.connectCodex','localLatex.checkMCPVersion','localLatex.exportFinalPDF',
        'localLatex.startPaperTask','localLatex.confirmLibraryChange'
    ]) assert(actionIds.includes(command),`missing standalone sidebar action: ${command}`);
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8'));
    assert(pkg.contributes.viewsContainers.activitybar.some(view=>view.id==='texscholarTools'));
    assert(pkg.contributes.views.texscholarTools.some(view=>view.id==='texscholar.quickActions' && !view.when));
    assert(pkg.contributes.viewsContainers.panel.some(view=>view.id==='texscholarReviews'));
    assert(pkg.contributes.views.texscholarReviews.some(view=>view.id==='texscholar.reviewList'));
    const declared = new Set(pkg.contributes.commands.map(row=>row.command));
    for (const item of actions) assert(declared.has(item.command.command),`missing command declaration: ${item.command.command}`);
    for(const suffix of Object.values(require('./editor_actions.json'))) assert(actionIds.includes('localLatex.'+suffix),suffix);
    const menuCommands=new Set(Object.values(pkg.contributes.menus||{}).flat().map(item=>item.command));
    const keybindingCommands=new Set((pkg.contributes.keybindings||[]).map(item=>item.command));
    const contextualCommands=new Set([
        'localLatex.prepareProjectDataReset','localLatex.completeProjectDataReset','localLatex.cancelProjectDataReset',
        'localLatex.resetProjectReviewMemory','localLatex.forgetProjectPDFIndex','localLatex.forgetProjectWorkspaceState','localLatex.checkReviewBeforeReload',
        'localLatex.confirmFileRoles','localLatex.inlinePostComment','localLatex.inlineCancelComment',
        'localLatex.inlineReject','localLatex.inlineLocatePDF'
    ]);
    for(const command of declared) assert(actionIds.includes(command)||menuCommands.has(command)||keybindingCommands.has(command)||contextualCommands.has(command),
        `public command lacks a sidebar, menu, keybinding or internal-only route: ${command}`);
    assert.equal(pkg.contributes.views.texscholarTools[0].type,'webview');
    for (const item of actions) await receive({command:item.command.command});
    assert.deepEqual(calls,actions.map(item=>item.command.command));
    await receive({command:'workbench.action.closeWindow'});assert.equal(calls.length,actionIds.length);
    assert.equal(messages[0].message,'环境检查失败');
    await handlers.get('localLatex.openPluginSettings')();
    assert.deepEqual(settingsCalls.at(-1),['workbench.action.openSettings','@ext:local-research.latex-writing-tools']);
});
