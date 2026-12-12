'use strict';
const crypto = require('node:crypto');
const prefix = 'final-review/';
const personalPrefix = '【最终审核】';
const defaults = [
    {id:'consistency', text:'核对每条审稿问题对应的现稿正文与回复是否一致；不能把待审候选当成已完成修改。', enabled:true},
    {id:'duplicates', text:'检查正文内部及回复内部的意外重复句段；引用、模板和合理复用不作为确定错误。', enabled:true},
    {id:'format', text:'检查实际可判断的格式问题；未核对与现稿对应的 PDF 时明确说明版面未检查。', enabled:true},
    {id:'integrity', text:'检查现稿和已纳入章节的占位、缺漏、未定义引用、缺失材料及不应保留的修订痕迹；区分确定问题、疑似和证据不足。', enabled:true},
    {id:'skill-review', text:'由 AI 读取当前会话已经生效的写作和审核 SKILL 及适用章节，逐条对照最新已保存正文及回复；发现不符合就提供新一轮批注，写明文件、行或实际原句、对应要求与修改方向。无法读取时说明具体缺项，不声称符合；合法引用和适用性由 AI 判断。', enabled:true}
];
function rules(data) {
    const saved = data.entries.filter(e=>e.kind==='constraints' && e.source.startsWith(prefix));
    const mapped = saved.map(e=>({id:e.source.slice(prefix.length), text:e.text, enabled:e.scope!=='最终审核（停用）'}));
    const project = defaults.map(base=>{
        const saved = mapped.find(e=>e.id===base.id);
        return {...(saved || base), builtin:base.text, overridden:!!saved && (saved.text!==base.text || saved.enabled!==base.enabled)};
    });
    project.push(...mapped.filter(e=>!defaults.some(d=>d.id===e.id)));
    const personal = data.personal_prompts.entries.filter(e=>e.category==='review' && e.text.startsWith(personalPrefix))
        .map(e=>({text:e.text.slice(personalPrefix.length),enabled:e.enabled}));
    return {project, personal};
}
function projectEntries(data, rows) {
    return [...data.entries.filter(e=>!(e.kind==='constraints' && e.source.startsWith(prefix))),
        ...rows.map(row=>({kind:'constraints',text:row.text,evidence:'author',source:prefix+row.id,scope:row.enabled?'最终审核':'最终审核（停用）'}))];
}
function personalEntries(data, rows) {
    return [...data.personal_prompts.entries.filter(e=>!(e.category==='review' && e.text.startsWith(personalPrefix))),
        ...rows.map(row=>({category:'review',text:personalPrefix+row.text,enabled:row.enabled}))];
}
function html(data) {
    const nonce=crypto.randomBytes(16).toString('base64');
    const model=JSON.stringify(rules(data)).replace(/</g,'\\u003c');
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'nonce-${nonce}'"><style>body{font:var(--vscode-font-size) var(--vscode-font-family);padding:1em;max-width:950px}textarea{box-sizing:border-box;width:100%;min-height:5em;font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background)}button{font:inherit;margin:.5em .5em .5em 0}section{margin:1em 0}label{display:block;margin:.7em 0}</style></head><body>
<h1>编辑最终审核要求</h1><p>项目要求只用于本论文；个人要求用于当前配置档案的各篇论文。停用的要求不会加入下一次最终审核。</p><div id="areas"></div><p id="status" role="status"></p>
<script nonce="${nonce}">const vscode=acquireVsCodeApi(), model=${model},root=document.getElementById('areas');
const renderers={};for(const [scope,title] of [['project','本项目要求'],['personal','个人通用要求']]) {const section=document.createElement('section'),heading=document.createElement('h2'),list=document.createElement('div'),add=document.createElement('button'),save=document.createElement('button'),reload=document.createElement('button');heading.textContent=title;add.textContent='新增要求';save.textContent='保存'+title;reload.textContent='重新读取本栏（替换本栏草稿）';
function render(){list.replaceChildren();model[scope].forEach(row=>{const box=document.createElement('label'),enabled=document.createElement('input'),text=document.createElement('textarea'),caption=document.createElement('span');enabled.type='checkbox';enabled.checked=row.enabled;caption.textContent='启用';text.value=row.text;enabled.onchange=()=>row.enabled=enabled.checked;text.oninput=()=>row.text=text.value;box.append(enabled,caption,text);if(row.builtin){const origin=document.createElement('p');origin.textContent='插件内置规则（src/final_review_requirements.js；适用于最终审核）'+(row.overridden?'；项目已覆盖，原条目：'+row.builtin:'');box.append(origin);}list.append(box);});}
add.onclick=()=>{model[scope].push(scope==='project'?{id:'custom-'+Date.now()+'-'+Math.random().toString(36).slice(2),text:'',enabled:true}:{text:'',enabled:true});render();};save.onclick=()=>vscode.postMessage({type:'save',scope,rows:model[scope]});reload.onclick=()=>vscode.postMessage({type:'reload',scope});renderers[scope]=render;section.append(heading,list,add,save,reload);root.append(section);render();}
window.addEventListener('message',event=>{if(event.data.type==='saved')document.getElementById('status').textContent=event.data.message;if(event.data.type==='reloaded'){model[event.data.scope]=event.data.rows;renderers[event.data.scope]();document.getElementById('status').textContent=event.data.message;}});</script></body></html>`;
}
async function open(vscode, invoke) {
    const initial=await invoke('read');
    const bases={project:initial,personal:initial};
    const panel=vscode.window.createWebviewPanel('texscholarFinalRequirements','最终审核要求',vscode.ViewColumn.One,{enableScripts:true});
    panel.webview.html=html(initial);
    panel.webview.onDidReceiveMessage(async message=>{
        try {
            if(message.type==='reload' && ['project','personal'].includes(message.scope)) {
                const data=message.scope==='personal'
                    ? {...bases.personal,personal_prompts:await invoke('read-personal')}
                    : await invoke('read');
                bases[message.scope]=data;
                panel.webview.postMessage({type:'reloaded',scope:message.scope,rows:rules(data)[message.scope],message:'已重新读取本栏；另一栏草稿保留。'});
                return;
            }
            if(message.type!=='save' || !['project','personal'].includes(message.scope) || !Array.isArray(message.rows) || message.rows.some(r=>typeof r.text!=='string'||!r.text.trim()||typeof r.enabled!=='boolean')) throw Error('请填写每条要求。');
            const data=bases[message.scope];
            if(message.scope==='project') {
                if(message.rows.some(r=>typeof r.id!=='string'||!r.id||r.id.includes('/')) || new Set(message.rows.map(r=>r.id)).size!==message.rows.length) throw Error('要求身份无效，请重新打开。');
                const entries=projectEntries(data,message.rows);
                await invoke('write',{state:data.state,revision:data.revision,entries});
                bases.project={...data,revision:data.revision+1,entries};
            } else {
                const entries=personalEntries(data,message.rows);
                const result=await invoke('write-personal',{profile_id:data.personal_prompts.profile_id,revision:data.personal_prompts.revision,entries});
                bases.personal={...data,personal_prompts:{...data.personal_prompts,profile_id:result.profile_id,revision:data.personal_prompts.revision+1,entries}};
            }
            panel.webview.postMessage({type:'saved',message:'已保存；下一次最终审核生效。'});
        } catch(error) {
            panel.webview.postMessage({type:'saved',message:'未保存；本栏草稿仍在。'+error.message});
            vscode.window.showErrorMessage('审核要求未保存：'+error.message);
        }
    });
    return panel;
}
module.exports={defaults,rules,projectEntries,personalEntries,open};
