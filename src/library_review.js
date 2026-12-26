'use strict';

const path = require('path');
const {randomUUID} = require('crypto');
const previews = new Map();

function decision(vscode, title, detail, action, format = 'text') {
    const panel = vscode.window.createWebviewPanel('texscholar.confirm', title.split(' · ')[0],
        vscode.ViewColumn.Active, {enableScripts:true, retainContextWhenHidden:true, localResourceRoots:[]});
    const nonce = randomUUID();
    const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const html = state => `<!doctype html><html lang="zh-CN"><head>
        <meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
        <style nonce="${nonce}">body{margin:auto;max-width:900px;padding:0 22px 22px;overflow-wrap:anywhere}
        header{position:sticky;top:0;background:var(--vscode-editor-background);padding:16px 0;border-bottom:1px solid var(--vscode-panel-border)}
        h2{font-size:1.15em;margin:0 0 12px}button{font:inherit;padding:6px 15px;border:0;border-radius:4px;cursor:pointer;background:var(--vscode-button-background);color:var(--vscode-button-foreground);margin-right:8px}
        #cancel{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
        pre{white-space:pre-wrap;line-height:1.6;font-family:${format==='json'?'var(--vscode-editor-font-family)':'inherit'}}</style></head>
        <body><header><h2>${escape(title)}</h2>${state ? '<strong role="status">'+escape(state)+'</strong>' :
        '<button id="approve">'+escape(action)+'</button><button id="cancel">取消</button>'}</header>
        <pre>${escape(detail)}</pre><script nonce="${nonce}">const api=acquireVsCodeApi();
        for(const btn of document.querySelectorAll('button')) btn.onclick=()=>{for(const other of document.querySelectorAll('button'))other.disabled=true;api.postMessage(btn.id)};</script></body></html>`;
    let closed = false;
    const choice = new Promise(resolve => {
        panel.onDidDispose(() => {closed=true;resolve(false);});
        panel.webview.onDidReceiveMessage(value => {
            if (panel.visible && (value==='approve'||value==='cancel')) resolve(value==='approve');
        });
    });
    const status = text => {if (!closed) panel.webview.html=html(text);};
    status(action ? '' : '只读');
    return {choice, status, close:()=>panel.dispose(), get closed(){return closed;}};
}

async function approve(vscode, title, changes, action='确认应用此批变更') {
    if (vscode.window.createWebviewPanel) {
        const view=decision(vscode,title,typeof changes==='string'?changes:JSON.stringify(changes,null,2),action,'json');
        try {return await view.choice && !view.closed;} finally {if(!view.closed)view.close();}
    }
    const uri = vscode.Uri.parse('texscholar-changes:/' + randomUUID() + '.json');
    previews.set(uri.toString(), JSON.stringify(changes, null, 2));
    try {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, {preview:false});
        const choice = await vscode.window.showInformationMessage(title, action, '取消');
        return choice === action && !doc.isClosed;
    } finally {
        previews.delete(uri.toString());
    }
}

async function invoke(vscode,context,payload) {
    if (!vscode.workspace.isTrusted) throw new Error('请先信任本地工作区。');
    const python = require('./tools').discover(key => vscode.workspace.getConfiguration('localLatex').get(key)).found.pythonPath;
    if (!python) throw new Error('请先配置可用的 Python 3.12+。');
    return JSON.parse(await require('./backup').run(python,
        ['-B','-X','utf8',path.join(__dirname,'writing_tasks.py'),context.globalStorageUri.fsPath],
        __dirname, JSON.stringify(payload)));
}

function staleMessage(diff) {
    return '提案已过期，请重新查询并提交差量。' + (diff.conflicts?.length ? '冲突条目：'+diff.conflicts.join('、') : '');
}

async function confirm(vscode, context, id, hasAuthority = () => true) {
    if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('需在受信任的宿主中确认资源库变更。');
    const diff = await invoke(vscode,context,{proposal_id:id,action:'diff'});
    if (diff.status !== 'pending') return diff;
    const title='资源库审批 · '+(diff.scope==='source'?'发布源':'个人库')+' · '+id;
    const view=vscode.window.createWebviewPanel && decision(vscode,title,
        JSON.stringify({operation_id:diff.operation_id,revision:diff.revision,groups:diff.groups,changes:diff.changes},null,2),'确认应用此批变更','json');
    try {
        if (!(view ? await view.choice && !view.closed : await approve(vscode,title,diff))) {
            view?.status('已取消，提案未应用。');
            return {status:'cancelled'};
        }
        if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('宿主已变化，未应用资源库变更。');
        view?.status('正在核对版本并应用…');
        const result=await invoke(vscode,context,{proposal_id:id,action:'apply',expected_revision:diff.revision});
        view?.status('已应用 · '+result.revision);
        return result;
    } catch (error) {view?.status(error.message);throw error;}
}

function register(vscode, context) {
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('texscholar-changes', {
        provideTextDocumentContent: uri => previews.get(uri.toString())
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.writingLibrary', () =>
        require('./writing_panel').open(vscode,context)));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.confirmLibraryChange', async () => {
        try {
            const id = vscode.window.showQuickPick ? await require('./writing_panel').pickProposal(vscode,context)
                : await vscode.window.showInputBox({title:'确认资源库变更',prompt:'填写建库提案 ID'});
            if (!id?.trim()) return;
            const result = await confirm(vscode,context,id.trim());
            if (result.status === 'stale') await vscode.window.showWarningMessage(staleMessage(result));
            if (result.status === 'applied') await vscode.window.showInformationMessage('资源库变更已应用 ' + id);
            return result;
        } catch (error) {
            await vscode.window.showErrorMessage(error.message);
        }
    }));
}

module.exports = {register, confirm, approve, invoke, decision, staleMessage};
