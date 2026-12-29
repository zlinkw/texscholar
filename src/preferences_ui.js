'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const BACKGROUND = {background:'背景与目标',method:'方法与术语',data:'数据与实验口径',constraints:'作者约定与边界',other:'其他'};
const PERSONAL = {writing:'论文写作',response:'回复审稿',review:'审核习惯',other:'其他'};
const pages = new Map(); // One personal page per extension host, one background page per project.

function refreshPreferences(project, data) {
    pages.get(project)?.update(data);
}

async function personalPreferences(vscode, storage, action, input) {
    if ((vscode.workspace.workspaceFolders || []).length && !vscode.workspace.isTrusted)
        throw new Error('请先信任本地工作区。');
    const config = vscode.workspace.getConfiguration('localLatex');
    const python = require('./tools').discover(key => config.get(key)).found.pythonPath;
    if (!python) throw new Error('请先配置 Python。');
    await fs.mkdir(storage, {recursive:true});
    const args = ['-B', '-X', 'utf8', path.join(__dirname, 'paper_background.py'),
        '--registrations', path.join(storage, 'mcp-workspaces'), action];
    const result = await require('./backup').run(python, args, storage, input && JSON.stringify(input));
    return JSON.parse(result);
}

function html(data, personal) {
    const nonce=crypto.randomBytes(16).toString('base64');
    const payload=JSON.stringify({data,personal,labels:personal?PERSONAL:BACKGROUND}).replace(/</g,'\\u003c');
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>body{font-family:var(--vscode-font-family);padding:20px;max-width:1000px} input,select,textarea,button{font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:6px} input,select,textarea{box-sizing:border-box;width:100%} textarea{min-height:12em;resize:vertical} button{cursor:pointer;margin:6px 6px 6px 0} label{display:block;margin:12px 0} .bar{display:flex;gap:12px}.bar>*{flex:1} .item{display:block;text-align:left;width:100%;white-space:pre-wrap} .muted{opacity:.8} .hidden{display:none}</style></head><body>
<h1 id="title"></h1><p id="scope" class="muted"></p>
<section id="list"><div class="bar"><label>检索内容或来源<input id="search" type="search"></label><label>类别<select id="filter"></select></label></div>
<button id="add">新增</button><button id="link" class="hidden">关联已有论文背景</button><div id="items"></div></section>
<section id="edit" class="hidden"><h2 id="editTitle"></h2><label>类别<select id="category"></select></label>
<label>内容<textarea id="text"></textarea></label><div id="backgroundFields"><label>信息来源<select id="evidence"><option value="author">作者明确说明</option><option value="source">可核对的来源</option><option value="unconfirmed">待确认或证据不足</option></select></label>
<label>来源位置<input id="source"></label><label>适用范围<input id="entryScope" placeholder="留空表示本论文"></label></div>
<label id="enabledLabel"><input id="enabled" type="checkbox" style="width:auto">启用</label>
<div id="notice" role="status"></div>
<button id="save">保存</button><button id="cancel">返回列表</button><button id="remove">删除此条</button></section>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi(), model=${payload};
const byId=id=>document.getElementById(id), labels=model.labels, key=model.personal?'category':'kind';
byId('title').textContent=model.personal?'个人论文要求':'论文背景';
byId('scope').textContent=model.personal?'保存在本机，当前 VS Code 配置档案的所有论文共享。历史来源仅供追溯。':'仅适用于当前论文；资料不代表操作授权。';
for(const [value,label] of Object.entries(labels)){for(const id of ['filter','category']){const option=document.createElement('option');option.value=value;option.textContent=label;byId(id).append(option);}}
const all=document.createElement('option');all.value='';all.textContent='全部类别';byId('filter').prepend(all);byId('filter').value='';
byId('backgroundFields').classList.toggle('hidden',model.personal);byId('enabledLabel').classList.toggle('hidden',!model.personal);
byId('link').classList.toggle('hidden',model.personal || !(model.data.unlinked || model.data.revision===0));
byId('add').disabled=!!model.data.unlinked;
let selected=-1,baseline='';
function entryValue(){return model.personal?{category:byId('category').value,text:byId('text').value,enabled:byId('enabled').checked}:{kind:byId('category').value,text:byId('text').value,evidence:byId('evidence').value,source:byId('source').value,...(byId('entryScope').value.trim()?{scope:byId('entryScope').value.trim()}:{})};}
function list(){
 const search=byId('search').value.toLocaleLowerCase(), filter=byId('filter').value, target=byId('items');target.replaceChildren();
 model.data.entries.forEach((entry,index)=>{if(filter && entry[key]!==filter)return;
  if(![entry.text,entry.source||''].some(value=>value.toLocaleLowerCase().includes(search)))return;
  const button=document.createElement('button');button.className='item';button.textContent=labels[entry[key]]+(model.personal&&!entry.enabled?' · 已停用':'')+'\\n'+entry.text+(entry.source?'\\n来源：'+entry.source:'');button.onclick=()=>edit(index);target.append(button);});
}
function edit(index){selected=index;const entry=model.data.entries[index] || {};byId('list').classList.add('hidden');byId('edit').classList.remove('hidden');
 byId('editTitle').textContent=index<0?'新增':'编辑资料';byId('category').value=entry[key]||Object.keys(labels)[0];byId('text').value=entry.text||'';
 byId('evidence').value=entry.evidence||'author';byId('source').value=entry.source||'';byId('entryScope').value=entry.scope||'';byId('enabled').checked=entry.enabled!==false;byId('remove').classList.toggle('hidden',index<0);baseline=JSON.stringify(entryValue());}
byId('search').oninput=list;byId('filter').onchange=list;byId('add').onclick=()=>edit(-1);byId('link').onclick=()=>vscode.postMessage({type:'link'});
byId('cancel').onclick=()=>vscode.postMessage({type:'cancel'});
window.addEventListener('message',event=>{
 if(event.data.type==='cancelled'){byId('edit').classList.add('hidden');byId('list').classList.remove('hidden');}
 if(event.data.type==='changed'){
  byId('notice').textContent='资料已更新。请先复制未保存的修改，再返回列表查看新内容。';
  byId('save').disabled=byId('remove').disabled=true;
 }
});
byId('remove').onclick=()=>vscode.postMessage({type:'delete',revision:model.data.revision,index:selected});
byId('edit').addEventListener('input',()=>{const entry=entryValue();vscode.postMessage({type:'draft',entry:JSON.stringify(entry)===baseline?null:entry});});
byId('save').onclick=()=>vscode.postMessage({type:'save',revision:model.data.revision,index:selected,entry:entryValue()});
list();
</script></body></html>`;
}

async function openPreferences(vscode, options) {
    const {personal,invoke,folder}=options;
    const project=personal?undefined:folder.uri.fsPath;
    let data=await invoke(personal?'read-personal':'read'),draft,pending;
    const existing=pages.get(project);
    if (existing) {
        existing.update(data);
        existing.panel.reveal();
        return existing.panel;
    }
    const panel=vscode.window.createWebviewPanel('texscholarPreferences',personal?'个人论文要求':'论文背景 · '+folder.name,vscode.ViewColumn.One,{enableScripts:true,retainContextWhenHidden:true});
    const refresh=()=>{panel.webview.html=html(data,personal);};refresh();
    pages.set(project,{panel,update(next){
        const latest=pending||data;
        if (next.profile_id===latest.profile_id && next.state===latest.state && next.revision<=latest.revision) return;
        if (draft || pending) {
            pending=next;
            panel.webview.postMessage({type:'changed'});
            return;
        }
        data=next;
        refresh();
    }});
    panel.onDidDispose(async()=>{
        pages.delete(project);
        if (!draft?.text?.trim()) return;
        const fields=personal
            ? ['类别：'+PERSONAL[draft.category], '启用：'+(draft.enabled?'是':'否')]
            : ['类别：'+BACKGROUND[draft.kind], '信息来源：'+({author:'作者明确说明',source:'可核对的来源',unconfirmed:'待确认或证据不足'})[draft.evidence],
                '来源位置：'+(draft.source || '（未填写）'), '适用范围：'+(draft.scope || '本论文')];
        const text=['未保存的资料草稿',...fields,'内容：\n'+draft.text].join('\n\n');
        await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({content:text,language:'plaintext'}));
    });
    panel.webview.onDidReceiveMessage(async message=>{
        try {
            if(message.type==='draft'){draft=message.entry;return;}
            if(message.type==='link' && !personal){
                const available=await invoke('list');
                const source=await vscode.window.showQuickPick(available.choices.filter(item=>item.project!==data.project || item.state!==data.state).map(item=>({label:item.project,description:item.state,detail:'版本 '+item.revision,item})),{title:'明确选择同一篇论文的原背景'});
                if(!source)return;
                await invoke('link',{state:data.state,source:{project:source.item.project,state:source.item.state},revision:source.item.revision});
                data=await invoke('read');refresh();return;
            }
            if(message.type==='cancel'){
                draft=undefined;
                if (pending) {data=pending;pending=undefined;refresh();}
                else panel.webview.postMessage({type:'cancelled'});
                return;
            }
            if(!['save','delete'].includes(message.type))return;
            if(pending || message.revision!==data.revision)throw Error('资料已变化，请返回列表重新选择。');
            const before=data, index=message.index, entries=[...before.entries];
            if(!Number.isInteger(index) || index < -1 || index>=entries.length || message.type==='delete' && index<0)throw Error('条目已变化，请重新选择。');
            if(message.type==='delete'){
                if(await vscode.window.showWarningMessage('删除这条资料？',{modal:true,detail:entries[index].text},'删除此条')!=='删除此条')return;
                if(pending || data!==before)throw Error('资料已变化，请重新选择。');
                entries.splice(index,1);
            } else {
                const entry=message.entry;
                if(!entry.text.trim())throw Error('请填写资料内容。');
                if(!personal && entry.evidence==='source' && !entry.source.trim())throw Error('请填写可核对的来源位置。');
                if(index<0)entries.push(entry);else entries[index]=entry;
            }
            const saved=await invoke(personal?'write-personal':'write',personal?{profile_id:before.profile_id,revision:before.revision,entries}:{state:before.state,revision:before.revision,entries});
            // A successful write can be followed by an import before its response arrives.
            data=pending || (data===before?saved:data);
            pending=undefined;
            draft=undefined;
            refresh();
        } catch(error){vscode.window.showErrorMessage('资料未保存：'+error.message);}
    });
    return panel;
}
module.exports={openPreferences,refreshPreferences,personalPreferences,html};
