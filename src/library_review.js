'use strict';

const path = require('path');
const {randomUUID} = require('crypto');
const previews = new Map();

async function approve(vscode, title, changes) {
    const uri = vscode.Uri.parse('texscholar-changes:/' + randomUUID() + '.json');
    previews.set(uri.toString(), JSON.stringify(changes, null, 2));
    try {
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, {preview:false});
        const choice = await vscode.window.showInformationMessage(title, '确认应用此批变更', '取消');
        return choice === '确认应用此批变更' && !doc.isClosed;
    } finally {
        previews.delete(uri.toString());
    }
}

async function confirm(vscode, context, id, hasAuthority = () => true) {
    if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('需在受信任的宿主中确认资源库变更。');
    const python = require('./tools').discover(key => vscode.workspace.getConfiguration('localLatex').get(key)).found.pythonPath;
    const invoke = async payload => JSON.parse(await require('./backup').run(python,
        ['-B','-X','utf8',path.join(__dirname,'writing_tasks.py'),context.globalStorageUri.fsPath],
        __dirname, JSON.stringify({proposal_id:id, ...payload})));
    const diff = await invoke({action:'diff'});
    if (diff.status !== 'pending') return diff;
    if (!await approve(vscode, '请核对' + (diff.scope === 'source' ? '发布源' : '个人库') + '变更 ' + id, diff))
        return {status:'cancelled'};
    if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('宿主已变化，未应用资源库变更。');
    return invoke({action:'apply', expected_revision:diff.revision});
}

function register(vscode, context) {
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('texscholar-changes', {
        provideTextDocumentContent: uri => previews.get(uri.toString())
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.confirmLibraryChange', async () => {
        const id = await vscode.window.showInputBox({title:'确认资源库变更', prompt:'填写建库提案 ID，核对差异后再确认'});
        if (!id?.trim()) return;
        try {
            const result = await confirm(vscode,context,id.trim());
            if (result.status === 'applied') await vscode.window.showInformationMessage('资源库变更已应用 ' + id);
        } catch (error) {
            await vscode.window.showErrorMessage(error.message);
        }
    }));
}

module.exports = {register, confirm, approve};
