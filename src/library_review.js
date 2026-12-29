'use strict';

const path = require('path');

async function confirmDeletions(vscode, scope, changes) {
    const removed=changes.filter(item=>item.after===null && item.before);
    if (!removed.length) return true;
    const detail=scope+'\n'+removed.map(item=>item.id).join('、')+
        (changes.length>removed.length ? '\n同批其他变更也会一起应用。' : '');
    return await vscode.window.showWarningMessage('删除 '+removed.length+' 条记录？',{modal:true,detail},'删除并应用')==='删除并应用';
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
    if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('需在受信任的宿主中应用资源库变更。');
    const diff = await invoke(vscode,context,{proposal_id:id,action:'diff'});
    if (diff.status !== 'pending') return diff;
    if (!await confirmDeletions(vscode,diff.scope==='source'?'发布源':'个人资源库',diff.changes)) return {status:'cancelled'};
    if (!vscode.workspace.isTrusted || !hasAuthority()) throw new Error('宿主已变化，未应用资源库变更。');
    return invoke(vscode,context,{proposal_id:id,action:'apply',expected_revision:diff.revision});
}

function register(vscode, context) {
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.writingLibrary', () =>
        require('./writing_panel').open(vscode,context)));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.writingLibraryTransfer', () =>
        require('./writing_panel').open(vscode,context,'transfer')));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.confirmLibraryChange', async () => {
        try {
            const id = vscode.window.showQuickPick ? await require('./writing_panel').pickProposal(vscode,context)
                : await vscode.window.showInputBox({title:'应用资源库变更',prompt:'填写建库提案 ID'});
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

module.exports = {register, confirm, confirmDeletions, invoke, staleMessage};
