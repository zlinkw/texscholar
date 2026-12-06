'use strict';
// Imported reports are data. Only paths the user selected or the confirmed
// source inventory may be read; report text is never treated as commands.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const statuses=new Set(['符合','需修改','证据不足','未检查','不适用']);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const fileKey=value=>path.isAbsolute(value) ? (process.platform==='win32'?path.normalize(value).toLowerCase():path.normalize(value)) : value;
const safeText=value=>String(value).replace(/[\\`*_{}\[\]<>]/g,'\\$&').replace(/[\r\n]+/g,' ');
function localRules(requirements,prefs) {
    const rows=[...requirements.project.filter(r=>r.enabled).map(r=>({id:'project:'+r.id,text:r.text,source:r.builtin?'插件内置 / 项目要求':'项目要求'})),
        ...requirements.personal.filter(r=>r.enabled).map((r,i)=>({id:'personal:'+i,text:r.text,source:'个人要求'})),
        ...prefs.entries.filter(e=>e.kind==='constraints' && e.evidence==='author' && !e.source.startsWith('final-review/')).map((r,i)=>({id:'author:'+i,text:r.text,source:'作者约定'})),
        ...prefs.personal_prompts.entries.filter(e=>e.enabled && !e.text.startsWith('【最终审核】')).map((r,i)=>({id:'prompt:'+i,text:r.text,source:'个人要求'}))];
    return rows.map(r=>({...r,version:hash(Buffer.from(r.text,'utf8'))}));
}
async function selectedEvidence(paths) {
    const files=[];
    for(const name of paths || []) {
        const ext=path.extname(name).toLowerCase();
        if(!['.tex','.bib','.txt','.md','.csv','.tsv','.json','.log','.pdf'].includes(ext))continue;
        if(ext==='.pdf') {files.push({file:name,sha256:null,lines:0});continue;}
        const raw=await fs.readFile(name);
        const lines=new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/).length;
        files.push({file:name,sha256:hash(raw),lines});
    }
    return files;
}
async function validate(report, current) {
    if (!report || report.schema!==1 || !Array.isArray(report.rules) || !Array.isArray(report.results)) throw Error('报告格式无效：需要 schema、rules 和 results。');
    const rules=new Map(), results=new Map();
    for (const rule of report.rules) {
        if (!rule || typeof rule.id!=='string' || !rule.id || rules.has(rule.id) || !['local','skill'].includes(rule.kind) || typeof rule.text!=='string' || !rule.text.trim() || typeof rule.scope!=='string' || !rule.scope.trim() || typeof rule.version!=='string' || !/^[a-f0-9]{64}$/.test(rule.version)) throw Error('规则清单有缺失、重复或无效字段。');
        if (rule.kind==='skill' && (typeof rule.source!=='string' || !Number.isSafeInteger(rule.line) || rule.line<1)) throw Error('SKILL 规则必须提供来源文件和行号。');
        rules.set(rule.id,rule);
    }
    const currentRules=new Map(current.rules.map(r=>[r.id,r])), files=new Map(current.files.map(f=>[fileKey(f.file),f]));
    for(const rule of rules.values()) if(rule.kind==='skill' && (!rule.id.startsWith('skill:') || currentRules.has(rule.id) && currentRules.get(rule.id).kind!=='skill')) throw Error('SKILL 条款须使用独立的 skill: ID。');
    for (const rule of current.rules) if (!rules.has(rule.id)) rules.set(rule.id,{...rule,kind:rule.kind || 'local',scope:rule.scope || '当前启用要求'});
    for (const row of report.results) {
        if (!row || !rules.has(row.id) || results.has(row.id) || !statuses.has(row.status) || typeof row.reason!=='string' || !row.reason.trim() || !Array.isArray(row.evidence)) throw Error('结果包含未知或重复 ID、无效结论或缺少依据。');
        for (const e of row.evidence) if (!e || typeof e.file!=='string' || !e.file || typeof e.sha256!=='string' || !/^[a-f0-9]{64}$/.test(e.sha256) || !(Number.isSafeInteger(e.line) && e.line>0 || Number.isSafeInteger(e.page) && e.page>0)) throw Error('证据需要文件、版本及行号或页码。');
        if (['符合','需修改'].includes(row.status) && !row.evidence.length) throw Error('符合或需修改必须提供证据位置。');
        results.set(row.id,row);
    }
    const rows=[];
    for (let rule of rules.values()) {
        const result=results.get(rule.id);let reason=result?.reason || '报告未覆盖此规则。', status=result?.status || '未检查';
        const suppliedVersion=rule.version,actual=currentRules.get(rule.id),version=actual?.version;
        if(actual && (actual.kind || 'local')!==rule.kind) throw Error('报告规则类别与当前清单不符。');
        if(actual) rule={...actual,kind:actual.kind || 'local',scope:actual.scope || rule.scope};
        if(version!==suppliedVersion) {status='未检查';reason='规则来源未选择、不可核验或已变化；需重新核对。';}
        else if(result && result.evidence.some(e=>!files.has(fileKey(e.file)) || files.get(fileKey(e.file)).sha256!==e.sha256 || !e.line || e.line>files.get(fileKey(e.file)).lines)) {
            if(status==='证据不足')reason=result.reason+'；部分证据未核验或已变化。';
            else {status='未检查';reason='证据不在可核验的来源中、版本已变化或位置不可核验；需重新核对。';}
        }
        rows.push({rule,status,reason,evidence:result?.evidence || [],original:result});
    }
    return {rows,gaps:current.gaps || [],roots:current.roots || []};
}
function markdown(validated,uriFor) {
    const rows=['# 最终审核：导入报告','','SKILL 清单来自所选来源，适用性和结论由 Agent 判断。缺失或过期的依据列为未检查。',
        ...validated.roots.map((root,i)=>`- SKILL ${i}：${safeText(root)}`),
        ...validated.gaps.map(g=>'- 未检查：'+safeText(g))];
    for(const {rule,status,reason,evidence,original} of validated.rows) {
        rows.push('',`## ${safeText(rule.id)} · ${status}`,safeText(rule.text),`来源：${rule.kind==='skill'?(Number.isInteger(rule.root)?'所选 SKILL '+rule.root+' / ':'未核验 SKILL / '):''}${safeText(rule.source || '当前要求')}${rule.line?':'+rule.line+(rule.end_line?'–'+rule.end_line:''):''}；范围：${safeText(rule.scope)}；版本：${rule.version}`,
            `依据：${safeText(reason)}`);
        if(original && (original.status!==status || original.reason!==reason))rows.push(`Agent 原判断：${original.status}；原依据：${safeText(original.reason)}`);
        for(const e of evidence) rows.push(`- ${uriFor(e)}（版本 ${e.sha256}）`);
    }
    rows.push('','仅能沿用规则和全部已用证据版本均可确证未变的结论；其他规则须重审。');
    return rows.join('\n');
}
module.exports={hash,fileKey,localRules,selectedEvidence,validate,markdown,safeText};
