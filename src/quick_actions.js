'use strict';

const GROUPS = [
    {label:'审核与批注', actions:[
        ['打开审核工作台','localLatex.reviewWorkbench'],
        ['打开审核列表','localLatex.openReviewList'],
        ['管理论文批注','localLatex.manageReviewNotes'],
        ['打开／重新定位已有 PDF','localLatex.openFloatingPDF'],
        ['当前审核项：选择翻译来源','localLatex.inlineTranslationSource'],
        ['当前审核项：查看关联改动','localLatex.inlineRelatedChanges'],
        ['当前审核项：定位审核 PDF','localLatex.inlineLocatePDF'],
        ['当前审核项：拒绝候选','localLatex.inlineReject'],
        ['跳转所选原始审稿意见','localLatex.jumpQuestion'],
        ['重新打开已有审核 PDF','localLatex.inlineReopenPreview'],
        ['适配旧批注','localLatex.adaptOldFeedback'],
        ['预览并建立审核块','localLatex.prepareReviewBlock'],
        ['选择批注交给 Agent','localLatex.inlineAddRequests'],
        ['恢复审核宿主登记','localLatex.resolveReviewHost'],
        ['预览迁移审核状态','localLatex.migrateReviewState'],
        ['恢复中断的审核迁移','localLatex.recoverReviewMigration'],
        ['确认论文文件角色','localLatex.confirmFileRoles'],
        ['备份已接收论文修改','localLatex.finishReview']
    ]},
    {label:'资料与设置', actions:[
        ['AI 论文助手 · 起稿、修改、建库','localLatex.startPaperTask'],
        ['资源库与逐句起稿','localLatex.writingLibrary'],
        ['确认资源库变更','localLatex.confirmLibraryChange'],
        ['复制 AI 协作配置提示词','localLatex.copyAISetupPrompt'],
        ['当前论文背景','localLatex.paperBackground'],
        ['当前论文术语库','localLatex.projectTerminology'],
        ['个人论文提示词','localLatex.personalPrompts'],
        ['打开论文写作规则','localLatex.openWritingGuide'],
        ['将规则和源文件加入 Agent','localLatex.addWritingContext'],
        ['添加本次任务材料','localLatex.addTaskMaterial'],
        ['管理本次任务材料','localLatex.manageTaskMaterials'],
        ['设置文件与工具','localLatex.chooseTool'],
        ['配置论文写作环境','localLatex.setupWriting'],
        ['恢复插件修改的配置','localLatex.restoreWriting'],
        ['安装推荐扩展','localLatex.installRecommended'],
        ['保存并编译论文','localLatex.saveBuild'],
        ['检查写作环境','localLatex.checkEnvironment'],
        ['保存并重载 VS Code 以刷新 MCP','localLatex.reloadForMCP'],
        ['连接 Codex MCP','localLatex.connectCodex'],
        ['检查 MCP 运行版本','localLatex.checkMCPVersion'],
        ['复制本次审核协作协议','localLatex.copyReviewContract'],
        ['打开插件配置指南','localLatex.aiSetupGuide'],
        ['打开界面使用指南','localLatex.interfaceGuide'],
        ['检查插件更新','localLatex.checkForUpdates'],
        ['打开 TeXScholar 设置','localLatex.openPluginSettings']
    ]},
    {label:'LaTeX 编辑与检查', actions:[
        ['编译主文档','localLatex.menu.build'],
        ['打开 PDF 预览','localLatex.menu.viewPdf'],
        ['定位 PDF 光标位置','localLatex.menu.forwardSync'],
        ['统计文档字数','localLatex.menu.wordcount'],
        ['检查未引用文献','localLatex.checkUnusedCitations'],
        ['切换源码与可视化编辑器','localLatex.toggleVisual'],
        ['折叠写作规则和段落计划','localLatex.foldReviewComments'],
        ['选择当前章节','localLatex.menu.selectSection'],
        ['折叠当前章节','localLatex.menu.foldSection'],
        ['展开当前章节','localLatex.menu.unfoldSection'],
        ['选择当前 LaTeX 环境','localLatex.menu.selectEnvironment'],
        ['将选区放入 LaTeX 环境','localLatex.menu.wrapEnvironment'],
        ['重命名当前 LaTeX 环境','localLatex.menu.renameEnvironment'],
        ['整理章节标题层级','localLatex.menu.promoteSection'],
        ['降低章节标题层级','localLatex.menu.demoteSection'],
        ['格式化粘贴表格或图片','localLatex.menu.formattedPaste']
    ]},
    {label:'备份与导出', actions:[
        ['导出最终 PDF','localLatex.exportFinalPDF'],
        ['导出投稿源码','localLatex.exportCleanSource'],
        ['导出私有审核快照','localLatex.exportReviewSnapshot'],
        ['恢复私有审核快照','localLatex.restoreReviewSnapshot'],
        ['迁移论文资料','localLatex.transferPaperPreferences'],
        ['备份论文项目','localLatex.backupProject'],
        ['清空当前项目的 TeXScholar 数据','localLatex.resetProjectData']
    ]}
];

function html(nonce) {
    const action = ([label, command], hero = false) => `<button data-command="${command}" class="${hero ? 'hero' : ''}"><span>${label}${hero ? '<small>三方案对照 · 审核与接收</small>' : ''}</span><span aria-hidden="true">›</span></button>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">
*{box-sizing:border-box}body{padding:8px 10px;margin:0;font:var(--vscode-font-size)/1.5 var(--vscode-font-family);color:var(--vscode-sideBar-foreground);background:var(--vscode-sideBar-background)}input{border-radius:5px;width:100%;padding:6px 8px;border:1px solid var(--vscode-input-border,transparent);color:var(--vscode-input-foreground);background:var(--vscode-input-background);font:inherit}button{display:flex;align-items:center;justify-content:flex-start;position:relative;gap:5px;width:100%;min-height:32px;padding:6px 24px 6px 8px;border:0;border-radius:.45em;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}button>span[aria-hidden]{position:absolute;right:8px}button:hover{background:var(--vscode-list-hoverBackground)}button:focus-visible,input:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}.hero{margin:10px 0 15px;min-height:66px;padding:10px 24px 10px 8px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:600}.hero:hover{background:var(--vscode-button-hoverBackground)}small{display:block;font:inherit;font-weight:400;margin-top:3px;opacity:.85}h3{display:flex;align-items:center;gap:8px;font:inherit;font-weight:600;color:var(--vscode-descriptionForeground);margin:12px 8px 3px}h3::after{content:"";flex:1;border-top:1px solid var(--vscode-panel-border)}section{margin-bottom:12px}button:not(.hero)>span[aria-hidden]{opacity:.7}button:is(:hover,:focus-visible)>span[aria-hidden]{opacity:1}#status{color:var(--vscode-errorForeground);overflow-wrap:anywhere}[hidden]{display:none!important}
</style></head><body><input id="search" aria-label="查找功能" placeholder="搜索全部功能…">${action(GROUPS[0].actions[0], true)}${GROUPS.map((group, i) => `<section><h3>${group.label}</h3>${(i ? group.actions : group.actions.slice(1)).map(item => action(item)).join('')}</section>`).join('')}<p id="noResults" hidden>没有匹配的功能</p><p id="status" role="status"></p><script nonce="${nonce}">
const api=acquireVsCodeApi();document.getElementById('search').addEventListener('input',event=>{const query=event.target.value.trim().toLocaleLowerCase();for(const button of document.querySelectorAll('button'))button.hidden=!button.textContent.toLocaleLowerCase().includes(query);for(const group of document.querySelectorAll('section'))group.hidden=![...group.querySelectorAll('button')].some(button=>!button.hidden);document.getElementById('noResults').hidden=!!document.querySelector('button:not([hidden])');});
document.addEventListener('click',event=>{const button=event.target.closest('button[data-command]');if(button)api.postMessage({command:button.dataset.command});});window.addEventListener('message',({data})=>{if(data.type==='error')document.getElementById('status').textContent=data.message;});
</script></body></html>`;
}
function activate(context, vscode = require('vscode')) {
    const commands = new Set(GROUPS.flatMap(group => group.actions.map(item => item[1])));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.openPluginSettings', () =>
        vscode.commands.executeCommand('workbench.action.openSettings', '@ext:local-research.latex-writing-tools')));
    const provider = {resolveWebviewView(view) {
        view.webview.options = {enableScripts:true};
        view.webview.html = html(require('node:crypto').randomBytes(16).toString('hex'));
        const subscription = view.webview.onDidReceiveMessage(async message => {
            if (!commands.has(message?.command)) return;
            try {await vscode.commands.executeCommand(message.command);}
            catch (error) {view.webview.postMessage({type:'error', message:error.message});}
        });
        view.onDidDispose(() => subscription.dispose());
    }};
    const view = vscode.window.registerWebviewViewProvider('texscholar.quickActions', provider);
    context.subscriptions.push(view);
    return {view, provider};
}

module.exports = {activate, html, GROUPS};
