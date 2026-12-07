'use strict';

// One catalog for persistence validation, the ribbon and the editing palette.
const actions = {
    previous:['上一项','审核'], next:['下一项','审核'], handoff:['批注 → Agent','批注'],
    source:['定位源文件','审核'], mathMode:['LaTeX 源码','审核'], reopen:['打开所有 PDF','PDF'],
    locate:['定位 PDF','PDF'], pdf:['更新所有 PDF','PDF'], sourcePDF:['正式 PDF','PDF'],
    translate:['翻译／重试','翻译'], provider:['翻译来源','翻译'], toggleChinese:['显示／收起中文','翻译'],
    paperBackground:['当前论文背景','资料'], personalPrompts:['个人论文提示词','资料'],
    configuration:['检查配置','资料'], start:['AI 论文助手','资料'], checkUpdates:['检查插件更新','资料'],
    finish:['Git 备份','资料'], stashClose:['暂存并关闭','审核'], finalReview:['最终审核','审核'],
    editFinalRequirements:['编辑审核要求','审核'], reject:['拒绝当前项全部候选','审核'],
    adaptOldFeedback:['适配旧批注','批注'], manageNotes:['批注管理','批注']
};
const order = Object.keys(actions);
const defaults = {order, visible:['previous','next','source','reopen','pdf','manageNotes','toggleChinese']};
function valid(value) {
    return !!value && Array.isArray(value.order) && Array.isArray(value.visible)
        && value.order.length === order.length && new Set(value.order).size === order.length
        && value.order.every(id => order.includes(id)) && new Set(value.visible).size === value.visible.length
        && value.visible.every(id => order.includes(id));
}
function read(value) {
    if (value == null) return defaults;
    // Versions through 0.9.122 saved the original 19-action catalog.
    const legacy = order.slice(0, 19);
    if (value && Array.isArray(value.order) && value.order.length === legacy.length
        && new Set(value.order).size === legacy.length && value.order.every(id => legacy.includes(id))) {
        value = {...value, order:[...value.order, ...order.slice(19)]};
    }
    if (!valid(value)) throw new Error('工具栏设置无效，请在 VS Code 设置中修正。');
    return value;
}
module.exports = {actions, defaults, valid, read};
