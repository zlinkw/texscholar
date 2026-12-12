'use strict';
const vscode = require('vscode');
const path = require('node:path');
const {openRegistry} = require('./review_host_registry');
const {applyTransaction} = require('./review_host_transaction');
const {applyLegacy} = require('./review_host_legacy');
const {applyMigration} = require('./review_host_migration');

async function activate(context, open = () => openRegistry(undefined, undefined,
    vscode.workspace.getConfiguration('localLatex').get('pythonPath','python'))) {
    const registry = await open();
    const roots = () => (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file').map(folder => folder.uri.fsPath);
    let pending = Promise.resolve();
    const update = () => {
        pending = pending.catch(() => {}).then(() => registry.join(roots()));
        pending.catch(error => vscode.window.showErrorMessage('审核宿主登记失败，源码受控写入已停止：' + error.message));
        return pending;
    };
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.prepareProjectDataReset', async root => {
        if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('重置项目路径无效。');
        return registry.prepareProjectReset(root);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.completeProjectDataReset', async root => {
        if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('重置项目路径无效。');
        return registry.completeProjectReset(root);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.cancelProjectDataReset', async root => {
        if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('重置项目路径无效。');
        return registry.cancelProjectReset(root);
    }));
    async function recoverHost(root) {
        if (!vscode.workspace.isTrusted) throw new Error('请先信任论文工作区。');
        if (!roots().some(value=>require('./tools').samePath(value,root))) throw new Error('项目不属于当前窗口。');
        if (!registry.state(root)?.uncertain) return {status:'not_needed',host:registry.state(root)};
        const choice=await vscode.window.showWarningMessage('请确认其他审核窗口均已关闭，并核对未完成事务。确认后恢复此项目的受控源码写入：'+root,{modal:true},'已核对，恢复写入');
        if (choice!=='已核对，恢复写入') return {status:'cancelled'};
        await registry.resolveStale(root);
        return {status:'completed',host:registry.state(root)};
    }
    async function manage(message) {
        if (!vscode.workspace.isTrusted) throw new Error('请先信任论文工作区。');
        if (!roots().some(value=>require('./tools').samePath(value,message.root))) throw new Error('项目不属于当前窗口。');
        if (message.method.startsWith('command:')) throw new Error('编辑器命令未通过命令通道。');
        if (message.method==='status') return {host:registry.state(message.root)};
        if (message.method==='recover') return recoverHost(message.root);
        if (message.method==='reset') return require('./plugin_control').resetProject(context,message.root,()=>registry.prepareProjectReset(message.root,message.request));
        throw new Error('未知宿主管理操作。');
    }
    require('./plugin_control').registerCommands(context,async(root,operation)=>{
        if(['read_source','save_build','open_pdf','locate_question','paper_background','task_materials','reset_project','show_plugin_view','confirm_roles'].includes(operation.action))return operation;
        throw new Error('未知编辑器命令。');
    });
    registry.onTransaction(async message => message.management ? manage(message) : message.command ? require('./plugin_control').executeCommand(vscode,context,message.root,message.operation,()=>{const state=registry.state(message.root);return state?.eligible===true && state.generation===message.generation;},()=>registry.prepareProjectReset(message.root,message.request)) : message.plugin ? require('./plugin_control').execute(vscode, context, message.root, message.operation, () => {const state=registry.state(message.root);return state?.eligible && state.generation===message.generation;}) : message.role ? applyLegacy(vscode, message.resetRole ? {
        state:root=>{const state=registry.state(root);return state && {...state,eligible:state.resetting && state.generation===message.generation};},
        check:root=>registry.checkProjectReset(root)
    } : registry, message.root, message.generation, null, message.role_plan, context) : message.migration ? applyMigration(vscode, registry, message.root, message.generation, message.commit, message.recover) : message.legacy ? applyLegacy(vscode, registry, message.root, message.generation, message.commit) :
        applyTransaction(vscode, registry, message.root, message.generation, message.state_sha, message.commit, message.recover));
    try {await update();}
    catch (error) {await registry.close(); throw error;}
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => {update();}));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.resolveReviewHost', async () => {
        const editor = vscode.window.activeTextEditor;
        const folder = editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
        if (!folder || folder.uri.scheme !== 'file') return vscode.window.showWarningMessage('请在论文工作区打开源文件。');
        try {
            const result=await recoverHost(folder.uri.fsPath);
            if (result.status==='completed') vscode.window.showInformationMessage('审核宿主登记已恢复；未完成事务仍需单独核对。');
            else if (result.status==='not_needed') vscode.window.showInformationMessage('当前工作区没有待核对的宿主登记。');
            return result;
        } catch(error) {vscode.window.showErrorMessage(error.message);return {status:'failed',error:error.message};}
    }));
    return {close: () => registry.close(), onHeaderSettled: callback => registry.onHeaderSettled(callback),
        prepareProjectReset: root => registry.prepareProjectReset(root),completeProjectReset:root=>registry.completeProjectReset(root)};
}

module.exports = {activate};
