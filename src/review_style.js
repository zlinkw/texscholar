'use strict';
// Display preferences only, never author-source color macros or writing rules.
const defaults = Object.freeze({removedColor: '#d32f2f', addedColor: '#1565c0', unchangedColor: '',
    strikeDeleted: true, cardLayout: 'compact', showLegend: true, candidateFontSize: 16, candidateLineHeight: 1.5,
    fontFamily: '', controlFontSize: 13, translationFontSize: 15,
    primaryButtonFontSize:14, primaryButtonHeight:34, primaryButtonPadding:14,
    toolButtonFontSize:12, toolButtonHeight:26, toolButtonPadding:8,
    cardButtonFontSize:11, cardButtonHeight:24, cardButtonPadding:6});
const screenKeys = Object.freeze(['fontFamily', 'candidateFontSize', 'candidateLineHeight', 'controlFontSize', 'translationFontSize', 'cardLayout',
    ...['primary','tool','card'].flatMap(kind => ['FontSize','Height','Padding'].map(part => kind + 'Button' + part))]);
const pdfKeys = Object.freeze(['removedColor', 'addedColor', 'unchangedColor', 'strikeDeleted', 'showLegend']);
function read(config) {
    const style = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, config.get('reviewStyle.' + key, value)]));
    for (const key of ['removedColor', 'addedColor', 'unchangedColor'])
        if (!(key === 'unchangedColor' && style[key] === '') && !/^#[0-9a-f]{6}$/i.test(style[key])) throw new Error('审核颜色须为 #RRGGBB 格式。');
    if (!['compact', 'comfortable'].includes(style.cardLayout) || typeof style.strikeDeleted !== 'boolean' || typeof style.showLegend !== 'boolean'
        || !Number.isFinite(style.candidateFontSize) || style.candidateFontSize < 10 || style.candidateFontSize > 32
        || !Number.isFinite(style.candidateLineHeight) || style.candidateLineHeight < 1 || style.candidateLineHeight > 2.5
        || typeof style.fontFamily !== 'string'
        || !Number.isFinite(style.controlFontSize) || style.controlFontSize < 10 || style.controlFontSize > 24
        || !Number.isFinite(style.translationFontSize) || style.translationFontSize < 10 || style.translationFontSize > 32)
        throw new Error('审核样式配置无效，请检查插件设置。');
    for (const kind of ['primary','tool','card']) for (const [part,min,max] of [['FontSize',10,24],['Height',22,52],['Padding',2,24]]) {
        const value=style[kind+'Button'+part];
        if (!Number.isFinite(value) || value<min || value>max) throw new Error('按钮大小超出允许范围，请检查界面设置。');
    }
    return style;
}
async function saveScreen(vscode, resource, values) {
    if (!values || !Object.keys(values).length || Object.keys(values).some(k => !screenKeys.includes(k)))
        throw new Error('不支持的外观设置。');
    const config = vscode.workspace.getConfiguration('localLatex', resource);
    read({get: (name, fallback) => Object.hasOwn(values, name.slice(12)) ? values[name.slice(12)] : config.get(name, fallback)});
    for (const [key, value] of Object.entries(values)) {
        const name = 'reviewStyle.' + key, existing = config.inspect(name);
        const target = existing?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
            : existing?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update(name, value, target);
    }
}
module.exports = {defaults, read, screenKeys, pdfKeys, saveScreen};
