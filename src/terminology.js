'use strict';

// The host pipe is also an input boundary, independent of MCP validation.
function validate(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.terms))
        throw new Error('术语库需要 terms 数组。');
    const seen = new Set();
    const valid = value => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value);
    for (const term of data.terms) {
        if (!term || typeof term !== 'object' || Array.isArray(term) ||
            typeof term.preferred !== 'string' || !term.preferred.trim() ||
            ['meaning','scope','source'].some(key => typeof (Object.hasOwn(term,key) ? term[key] : '') !== 'string') ||
            !Array.isArray(Object.hasOwn(term,'variants') ? term.variants : []) || (term.variants || []).some(value => typeof value !== 'string'))
            throw new Error('词条需要非空 preferred；meaning、scope、source 为文字，variants 为文字数组。');
        if (['id','concept'].some(key => Object.hasOwn(term,key) && !valid(term[key])) ||
            (Object.hasOwn(term,'parents') && (!Array.isArray(term.parents) || !term.parents.every(valid))) ||
            (Object.hasOwn(term,'forms') && (!term.forms || typeof term.forms !== 'object' || Array.isArray(term.forms) ||
                Object.entries(term.forms).some(([k,v]) => !valid(k) || !valid(v)))))
            throw new Error('id、concept、parents 中的 ID 和 forms 的键值需要非空单行文字。');
        if (term.id && seen.has(term.id)) throw new Error('重复的本篇术语 ID：' + term.id);
        if (term.id) seen.add(term.id);
        const rule=term.author_rule;
        if (rule != null && (typeof rule !== 'object' || Array.isArray(rule) || typeof rule.enforced !== 'boolean' ||
            !Array.isArray(rule.forbidden) || !rule.forbidden.length || rule.forbidden.some(value=>typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) ||
            !Array.isArray(rule.roles) || !rule.roles.length || rule.roles.some(value=>!['manuscript','response'].includes(value)) ||
            !Array.isArray(rule.exceptions === undefined ? [] : rule.exceptions) || (rule.exceptions || []).some(value=>typeof value !== 'string' || !value.trim())))
            throw new Error('author_rule 需要 enforced、正文或回复 roles、禁用词 forbidden 和可选 exceptions。');
    }
}

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
    return value;
}
function protectedRules(data) {
    return data.terms.filter(term=>term.author_rule?.enforced === true)
        .map(term=>JSON.stringify(canonical([term.preferred,term.author_rule]))).sort();
}
function checkAuthorRulesUnchanged(before, after) {
    if (JSON.stringify(protectedRules(before)) !== JSON.stringify(protectedRules(after)))
        throw new Error('作者确认的术语强制规则只能由作者在术语库中直接修改。');
}
module.exports = {validate,checkAuthorRulesUnchanged};
