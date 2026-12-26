'use strict';
const vscode = require('vscode');
const core = require('./core');
let busy = false;
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.saveBuild', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!vscode.workspace.isTrusted || !editor || editor.document.languageId !== 'latex' || editor.document.uri.scheme !== 'file') return;
        if (!await editor.document.save()) return vscode.window.showErrorMessage('保存失败，未开始编译。');
        await vscode.commands.executeCommand('latex-workshop.build');
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.formatOnly', async () => {
        if (busy) {
            vscode.window.showWarningMessage('本次格式化尚未结束。');
            return {status:'busy'};
        }
        const editor = vscode.window.activeTextEditor;
        if (!vscode.workspace.isTrusted || !editor || editor.document.uri.scheme !== 'file' || editor.document.languageId !== 'latex') {
            vscode.window.showWarningMessage('请打开受信任的本地 .tex 文件。');
            return {status:'unavailable'};
        }
        const document = editor.document, version = document.version, original = document.getText();
        busy = true;
        try {
            const formatted = await core.formatText(original, vscode.workspace.getConfiguration('localLatex').get('texFmtPath'), require('node:path').dirname(document.uri.fsPath));
            if (document.isClosed || document.version !== version) throw new Error('格式化期间正文有新编辑，已停止，未覆盖。');
            if (formatted === original) {
                if (document.isDirty && !await document.save()) throw new Error('保存失败；未执行 Git 操作。');
                vscode.window.showInformationMessage('没有可安全应用的缩进调整；已保留正文，未操作 Git。');
                return {status:'unchanged'};
            }
            const range = new vscode.Range(document.positionAt(0), document.positionAt(original.length));
            if (!await editor.edit(build => build.replace(range, formatted), {undoStopBefore: true, undoStopAfter: true})) throw new Error('编辑器没有应用缩进调整。');
            if (!await document.save()) throw new Error('缩进已调整，但保存失败；未执行 Git 操作。');
            vscode.window.showInformationMessage('已整理缩进并保存，原正文和换行保持不变；未操作 Git。');
            return {status:'completed'};
        } catch (error) { vscode.window.showErrorMessage(error.message); return {status:'failed'}; }
        finally { busy = false; }
    }));
}
exports.activate = activate;
