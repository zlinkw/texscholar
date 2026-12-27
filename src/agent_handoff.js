'use strict';

// Codex exposes an attachment command; other agents can use the same saved
// context as an explicitly opened file without touching the clipboard.
async function chooseDestination(vscode, allowNewChat = false) {
    const commands = await vscode.commands.getCommands(true);
    const destinations = [
        ...(commands.includes('chatgpt.addFileToThread') ? [{label:'加入 Codex 输入区', id:'codex'}] : []),
        ...(allowNewChat && commands.includes('chatgpt.addFileToThread') && commands.includes('chatgpt.newChat') ? [{label:'加入 Codex 新聊天', id:'codex-new'}] : []),
        {label:'打开附件，手动加入其他 Agent', id:'manual'}
    ];
    return vscode.window.showQuickPick(destinations, {title:'选择 Agent 交接方式', placeHolder:'只准备上下文，不自动发送'});
}

async function handoff(vscode, file, verify, destination) {
    const choice = destination || await chooseDestination(vscode);
    if (!choice) return {cancelled:true};
    if (verify) await verify();
    const uri = vscode.Uri.file(file);
    if (choice.id === 'codex' || choice.id === 'codex-new') {
        if (choice.id === 'codex-new') await vscode.commands.executeCommand('chatgpt.newChat');
        await vscode.commands.executeCommand('chatgpt.addFileToThread', uri);
        return {destination:'Codex 输入区'};
    }
    if (choice.id !== 'manual') throw new Error('交接目标无效。');
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, {preview:false});
    return {destination:'已打开的附件，请手动加入 Agent'};
}

async function feedbackHandoff(vscode, file, verify) {
    const value = vscode.workspace.getConfiguration('localLatex').inspect('feedbackHandoffDestination').globalValue ?? 'auto';
    if (value === 'auto') {
        const available=(await vscode.commands.getCommands(true)).includes('chatgpt.addFileToThread');
        return handoff(vscode,file,verify,{id:available?'codex':'manual'});
    }
    if (value === 'ask') return handoff(vscode, file, verify);
    if (value === 'codex') {
        if (!(await vscode.commands.getCommands(true)).includes('chatgpt.addFileToThread'))
            throw new Error('Codex 输入区接口不可用，批注未交接；请检查插件或设置 localLatex.feedbackHandoffDestination。');
        return handoff(vscode, file, verify, {id:'codex'});
    }
    if (value === 'manual') return handoff(vscode, file, verify, {id:'manual'});
    throw new Error('批注交接默认目的地无效；请检查设置 localLatex.feedbackHandoffDestination。');
}

module.exports = {handoff, chooseDestination, feedbackHandoff};
