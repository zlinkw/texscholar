'use strict';

// One catalog for persistence validation, the ribbon and the editing palette.
const actions = {
    previous:'上一项', next:'下一项', handoff:'批注 → Agent',
    source:'定位源文件', mathMode:'LaTeX 源码', reopen:'打开所有 PDF',
    locate:'定位 PDF', pdf:'更新所有 PDF', sourcePDF:'正式 PDF',
    translate:'翻译／重试', provider:'翻译来源', toggleChinese:'显示／收起中文',
    paperBackground:'当前论文背景', personalPrompts:'个人论文提示词',
    configuration:'检查配置', start:'AI 论文助手', checkUpdates:'检查插件更新',
    finish:'Git 备份', stashClose:'暂存并关闭', finalReview:'最终审核',
    editFinalRequirements:'编辑审核要求', reject:'拒绝当前项全部候选',
    adaptOldFeedback:'适配旧批注', manageNotes:'批注管理'
};
const order = Object.keys(actions);
const defaults = {order, visible:['previous','next','source','pdf','manageNotes','toggleChinese']};
const projects = Object.fromEntries(require('./quick_actions').ACTIONS
    .filter(([,id]) => id !== 'localLatex.reviewWorkbench').map(([title,id]) => [id,title]));
function valid(value) {
    return !!value && Array.isArray(value.order) && Array.isArray(value.visible)
        && order.every(id => value.order.includes(id)) && new Set(value.order).size === value.order.length
        && value.order.every(id => order.includes(id) || typeof id === 'string' && Object.hasOwn(projects,id))
        && new Set(value.visible).size === value.visible.length && value.visible.every(id => value.order.includes(id));
}
function read(value) {
    if (value == null) return defaults;
    if (!valid(value)) throw new Error('工具栏设置无效，请在 VS Code 设置中修正。');
    return value;
}
module.exports = {actions, projects, defaults, valid, read};
