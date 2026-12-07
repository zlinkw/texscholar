'use strict';

const GROUPS = [
    {label:'审核与批注', actions:[
        ['打开审核工作台','localLatex.reviewWorkbench'],
        ['打开论文评论','localLatex.openReviewList'],
        ['管理论文批注','localLatex.manageReviewNotes']
    ]},
    {label:'资料与设置', actions:[
        ['AI 论文助手','localLatex.startPaperTask'],
        ['当前论文背景','localLatex.paperBackground'],
        ['个人论文提示词','localLatex.personalPrompts'],
        ['检查写作环境','localLatex.checkEnvironment'],
        ['检查插件更新','localLatex.checkForUpdates']
    ]},
    {label:'备份与导出', actions:[
        ['导出投稿源码','localLatex.exportCleanSource'],
        ['导出私有审核快照','localLatex.exportReviewSnapshot'],
        ['恢复私有审核快照','localLatex.restoreReviewSnapshot'],
        ['迁移论文资料','localLatex.transferPaperPreferences']
    ]}
];

function html(nonce) {
    const action = ([label, command], hero = false) => `<button data-command="${command}" class="${hero ? 'hero' : ''}"><span>${label}${hero ? '<small>三方案对照 · 审核与接收</small>' : ''}</span><span aria-hidden="true">›</span></button>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">
*{box-sizing:border-box}body{padding:8px 10px;margin:0;font:var(--vscode-font-size)/1.5 var(--vscode-font-family);color:var(--vscode-sideBar-foreground);background:var(--vscode-sideBar-background)}input{width:100%;padding:6px 8px;border:1px solid var(--vscode-input-border,transparent);color:var(--vscode-input-foreground);background:var(--vscode-input-background);font:inherit}button{display:flex;align-items:center;justify-content:center;position:relative;gap:5px;width:100%;min-height:32px;padding:6px 22px;border:1px solid transparent;border-radius:.45em;background:transparent;color:inherit;font:inherit;text-align:center;cursor:pointer}button>span[aria-hidden]{position:absolute;right:8px}button:hover{background:var(--vscode-list-hoverBackground)}button:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder)}.hero{margin:10px 0 15px;min-height:66px;padding:10px 24px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:600}.hero:hover{background:var(--vscode-button-hoverBackground)}small{display:block;font-size:11px;font-weight:400;margin-top:3px;opacity:.85}h3{font-size:11px;font-weight:500;color:var(--vscode-descriptionForeground);margin:12px 8px 3px}section{margin-bottom:12px}#status{font-size:12px;color:var(--vscode-errorForeground);overflow-wrap:anywhere}[hidden]{display:none!important}
</style></head><body><input id="search" aria-label="查找功能" placeholder="搜索全部功能…">${action(GROUPS[0].actions[0], true)}${GROUPS.map((group, i) => `<section><h3>${group.label}</h3>${(i ? group.actions : group.actions.slice(1)).map(item => action(item)).join('')}</section>`).join('')}<p id="noResults" hidden>没有匹配的功能</p><p id="status" role="status"></p><script nonce="${nonce}">
const api=acquireVsCodeApi();document.getElementById('search').addEventListener('input',event=>{const query=event.target.value.trim().toLocaleLowerCase();for(const button of document.querySelectorAll('button'))button.hidden=!button.textContent.toLocaleLowerCase().includes(query);for(const group of document.querySelectorAll('section'))group.hidden=![...group.querySelectorAll('button')].some(button=>!button.hidden);document.getElementById('noResults').hidden=!!document.querySelector('button:not([hidden])');});
document.addEventListener('click',event=>{const button=event.target.closest('button[data-command]');if(button)api.postMessage({command:button.dataset.command});});window.addEventListener('message',({data})=>{if(data.type==='error')document.getElementById('status').textContent=data.message;});
</script></body></html>`;
}
function activate(context, vscode = require('vscode')) {
    const commands = new Set(GROUPS.flatMap(group => group.actions.map(item => item[1])));
    const provider = {resolveWebviewView(view) {
        view.webview.options = {enableScripts:true};
        view.webview.html = html(require('node:crypto').randomBytes(16).toString('hex'));
        const subscription = view.webview.onDidReceiveMessage(async message => {
            if (!commands.has(message?.command)) return;
            try {await vscode.commands.executeCommand('localLatex.reviewWorkbench', {sidebarCommand:message.command});}
            catch (error) {view.webview.postMessage({type:'error', message:error.message});}
        });
        view.onDidDispose(() => subscription.dispose());
    }};
    const view = vscode.window.registerWebviewViewProvider('texscholar.quickActions', provider);
    context.subscriptions.push(view);
    return {view, provider};
}

module.exports = {activate, html, GROUPS};
