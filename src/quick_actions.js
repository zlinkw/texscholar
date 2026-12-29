'use strict';

const titles = new Map(require('../package.json').contributes.commands.map(c => [c.command, c.title]));
function declared(command) {
    return [titles.get(command), command];
}

const workbench = ['打开审核工作台','localLatex.reviewWorkbench'];
const groups = {
    '常用功能': [
        ['AI 论文助手 · 起稿、修改、建库','localLatex.startPaperTask'],
        ['资源库与逐句起稿','localLatex.writingLibrary'],
        ['打开审核列表','localLatex.openReviewList'],
        ['管理论文批注','localLatex.manageReviewNotes'],
        ['保存并编译论文','localLatex.saveBuild'],
        ['打开／重新定位已有 PDF','localLatex.openFloatingPDF'],
    ],
    '审核与批注': [
        declared('localLatex.inlineNext'),
        declared('localLatex.inlineSelectCard'),
        declared('localLatex.inlineEditCandidate'),
        ['当前审核项：查看关联改动','localLatex.inlineRelatedChanges'],
        declared('localLatex.inlineQuestions'),
        ['跳转所选原始审稿意见','localLatex.jumpQuestion'],
        declared('localLatex.inlineTranslate'),
        ['当前审核项：选择翻译来源','localLatex.inlineTranslationSource'],
        ['当前审核项：定位审核 PDF','localLatex.inlineLocatePDF'],
        ['重新打开已有审核 PDF','localLatex.inlineReopenPreview'],
        ['当前审核项：拒绝候选','localLatex.inlineReject'],
        ['预览并建立审核块','localLatex.prepareReviewBlock'],
        ['适配旧批注','localLatex.adaptOldFeedback'],
        ['选择批注交给 Agent','localLatex.inlineAddRequests'],
    ],
    '批量审核': [
        declared('localLatex.reviewListSelectionHelp'),
        declared('localLatex.reviewListCollapseAll'),
        declared('localLatex.reviewCheckedPrepare'),
        declared('localLatex.reviewCheckedReject'),
        declared('localLatex.reviewCheckedDelete'),
    ],
    '写作与资料': [
        ['当前论文背景','localLatex.paperBackground'],
        ['当前论文术语库','localLatex.projectTerminology'],
        ['个人论文提示词','localLatex.personalPrompts'],
        ['确认论文文件角色','localLatex.confirmFileRoles'],
        declared('localLatex.writingLibraryTransfer'),
        ['应用资源库变更','localLatex.confirmLibraryChange'],
        ['将规则和源文件加入 Agent','localLatex.addWritingContext'],
        ['添加本次任务材料','localLatex.addTaskMaterial'],
        ['管理本次任务材料','localLatex.manageTaskMaterials'],
        ['复制本次审核协作协议','localLatex.copyReviewContract'],
        ['打开论文写作规则','localLatex.openWritingGuide'],
    ],
    '编译与 PDF': [
        ['编译主文档','localLatex.menu.build'],
        ['打开 PDF 预览','localLatex.menu.viewPdf'],
        ['定位 PDF 光标位置','localLatex.menu.forwardSync'],
        ['统计文档字数','localLatex.menu.wordcount'],
        ['检查未引用文献','localLatex.checkUnusedCitations'],
        ['导出最终 PDF','localLatex.exportFinalPDF'],
    ],
    'LaTeX 编辑': [
        ['切换源码与可视化编辑器','localLatex.toggleVisual'],
        declared('localLatex.menu.openVisual'),
        declared('localLatex.formatOnly'),
        declared('localLatex.formatFromVisual'),
        ['折叠写作规则和段落计划','localLatex.foldReviewComments'],
        ['选择当前章节','localLatex.menu.selectSection'],
        ['折叠当前章节','localLatex.menu.foldSection'],
        ['展开当前章节','localLatex.menu.unfoldSection'],
        ['整理章节标题层级','localLatex.menu.promoteSection'],
        ['降低章节标题层级','localLatex.menu.demoteSection'],
        ['选择当前 LaTeX 环境','localLatex.menu.selectEnvironment'],
        ['将选区放入 LaTeX 环境','localLatex.menu.wrapEnvironment'],
        ['重命名当前 LaTeX 环境','localLatex.menu.renameEnvironment'],
        ['格式化粘贴表格或图片','localLatex.menu.formattedPaste'],
    ],
    '导出与备份': [
        ['导出投稿源码','localLatex.exportCleanSource'],
        ['备份已接收论文修改','localLatex.finishReview'],
        ['备份论文项目','localLatex.backupProject'],
        ['导出私有审核快照','localLatex.exportReviewSnapshot'],
        ['恢复私有审核快照','localLatex.restoreReviewSnapshot'],
        ['迁移论文资料','localLatex.transferPaperPreferences'],
        ['清空当前项目的 TeXScholar 数据','localLatex.resetProjectData'],
    ],
    '环境与 MCP': [
        ['检查写作环境','localLatex.checkEnvironment'],
        ['配置论文写作环境','localLatex.setupWriting'],
        ['设置文件与工具','localLatex.chooseTool'],
        ['安装推荐扩展','localLatex.installRecommended'],
        ['连接 Codex MCP','localLatex.connectCodex'],
        ['检查 MCP 运行版本','localLatex.checkMCPVersion'],
        ['保存并重载 VS Code 以刷新 MCP','localLatex.reloadForMCP'],
        ['复制 AI 协作配置提示词','localLatex.copyAISetupPrompt'],
        ['恢复审核宿主登记','localLatex.resolveReviewHost'],
        ['恢复插件修改的配置','localLatex.restoreWriting'],
    ],
    '设置与帮助': [
        ['打开 TeXScholar 设置','localLatex.openPluginSettings'],
        ['打开界面使用指南','localLatex.interfaceGuide'],
        ['打开插件配置指南','localLatex.aiSetupGuide'],
        ['检查插件更新','localLatex.checkForUpdates'],
    ],
};
const ACTIONS = [workbench, ...Object.values(groups).flat()];

function actionGroups(button) {
    return Object.entries(groups).map(([name, items], index) =>
        `<details class="actionGroup"${index === 0 ? ' open' : ''}><summary>${name}<span class="actionCount">${items.length}</span></summary>${items.map(item => button(item)).join('')}</details>`
    ).join('');
}

const actionStyles = `
.actionGroup{border-top:1px solid var(--vscode-panel-border,transparent);flex:none}
.actionGroup summary{display:flex;align-items:center;gap:.5em;cursor:pointer;font-weight:600;padding:.55em .35em;overflow-wrap:anywhere}
.actionGroup summary::before{content:"";width:.38em;height:.38em;flex:none;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 .25em}
.actionGroup[open] summary::before{transform:rotate(45deg)}
.actionCount{margin-left:auto;color:var(--vscode-descriptionForeground);font-weight:400;font-variant-numeric:tabular-nums}
.actionGroup summary:hover,.actionGroup button:hover{background:var(--vscode-list-hoverBackground);color:var(--vscode-list-hoverForeground,inherit)}
.actionGroup[hidden],.actionGroup button[hidden]{display:none!important}
.actionSearch{position:sticky;top:0;z-index:1;padding:.4em 0;flex:none}
.actionSearch input{width:100%;padding:.4em .6em;border-radius:4px;border:1px solid var(--vscode-input-border,transparent);color:var(--vscode-input-foreground);background:var(--vscode-input-background);font:inherit}
.actionSearch input:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.actionSearch [role=status]:not(:empty){margin-top:.35em;overflow-wrap:anywhere}
.matchCount{color:var(--vscode-descriptionForeground)}
`;

// Both webviews use the same filter. Restore the user's expanded groups after searching.
function bindActionSearch(root, scrollContainer = root) {
    const input = root.querySelector('input[type=search]');
    const results = root.querySelector('.matchCount');
    const groups = [...root.querySelectorAll('.actionGroup')];
    const buttons = [...root.querySelectorAll('button[data-command]')];
    let expanded;
    function filter() {
        const query = input.value.trim().toLocaleLowerCase();
        if (query && !expanded) expanded = new Set(groups.filter(group => group.open));
        let total = 0;
        for (const button of buttons) {
            button.hidden = !button.textContent.toLocaleLowerCase().includes(query);
            if (!button.hidden) total++;
        }
        for (const group of groups) {
            const count = group.querySelectorAll('button:not([hidden])').length;
            group.querySelector('.actionCount').textContent = count;
            group.hidden = count === 0;
            if (query) group.open = !group.hidden;
            else if (expanded) group.open = expanded.has(group);
        }
        if (!query) expanded = undefined;
        results.textContent = !query ? '' : total ? '找到 ' + total + ' 项' : '没有匹配的功能';
        scrollContainer.scrollTop = 0;
    }
    input.addEventListener('input', filter);
    input.addEventListener('keydown', event => {
        if (event.key === 'Escape' && input.value && !event.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            input.value = '';
            filter();
        }
    });
    return () => { input.value = ''; filter(); };
}

function html(nonce) {
    const action = ([label, command], hero = false) => `<button data-command="${command}" class="${hero ? 'hero' : ''}"><span>${label}${hero ? '<small>三方案对照 · 审核与接收</small>' : ''}</span><span aria-hidden="true">›</span></button>`;
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'"><style nonce="${nonce}">
${actionStyles}
*{box-sizing:border-box}
body{padding:0 10px 8px;margin:0;font:var(--vscode-font-size)/1.5 var(--vscode-font-family);color:var(--vscode-sideBar-foreground);background:var(--vscode-sideBar-background)}
html{scroll-padding-top:5em}
.actionSearch{background:var(--vscode-sideBar-background)}
button{display:flex;align-items:center;position:relative;width:100%;min-height:32px;padding:5px 22px 5px 1.65em;border:0;border-radius:.35em;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere}
button>span[aria-hidden]{position:absolute;right:8px;color:var(--vscode-descriptionForeground)}
button:focus-visible,summary:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
.hero{margin:4px 0 10px;padding:10px 24px 10px 10px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:600}
.hero:hover{background:var(--vscode-button-hoverBackground)}
.hero>span[aria-hidden]{color:inherit}
small{display:block;font:inherit;font-weight:400;margin-top:2px}
#status{color:var(--vscode-errorForeground)}
[hidden]{display:none!important}
</style></head><body>
<div class="actionSearch"><input id="search" type="search" aria-label="查找功能" placeholder="搜索全部功能…"><div class="matchCount" role="status"></div><div id="status" role="status"></div></div>
${action(workbench,true)}${actionGroups(action)}
<script nonce="${nonce}">
const api=acquireVsCodeApi();
(${bindActionSearch.toString()})(document.body, document.scrollingElement);
const statusNode=document.getElementById('status');
document.addEventListener('click',event=>{
    const button=event.target.closest('button[data-command]');
    if(button){statusNode.textContent='';api.postMessage({command:button.dataset.command});}
});
window.addEventListener('message',({data})=>{if(data.type==='error')statusNode.textContent=data.message;});
</script></body></html>`;
}
function activate(context, vscode = require('vscode')) {
    const commands = new Set(ACTIONS.map(([,id]) => id));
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

module.exports = {activate, html, ACTIONS, actionGroups, actionStyles, bindActionSearch};
