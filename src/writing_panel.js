'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID,createHash} = require('node:crypto');
const review = require('./library_review');

function tool(vscode,context,name,params) {
    return review.invoke(vscode,context,{action:'tool',name,params});
}

async function pickProposal(vscode, context) {
    const manual = {label:'输入已有提案 ID'};
    const items = [];
    const scopes=['personal'];
    if (fs.existsSync(path.join(context.globalStorageUri.fsPath,'writing-library','maintainer.json'))) scopes.push('source');
    for (const scope of scopes) {
        let cursor;
        do {
            const page=await tool(vscode,context,'library_query',{scope,kind:'proposal',cursor});
            for (const p of page.items) items.push({
                label:(scope==='source'?'发布源':'个人库')+' · '+p.operation_id,
                description:p.status==='stale'?'已过期':'待应用',
                detail:Object.entries(p.groups).map(([k,n])=>k+' × '+n).join('，')+' · '+p.proposal_id,
                id:p.proposal_id
            });
            cursor=page.cursor;
        } while (cursor);
    }
    const choice=await vscode.window.showQuickPick([...items,manual],{title:'应用资源库变更',matchOnDetail:true,
        placeHolder:items.length?'选择提案后直接应用':'没有待应用的提案'});
    if (choice===manual) return vscode.window.showInputBox({title:'输入已有提案 ID'});
    return choice?.id;
}

function insertion(vscode,root) {
    const editor=vscode.window.activeTextEditor, doc=editor?.document;
    if (!root || !doc || doc.uri.scheme!=='file' || doc.languageId!=='latex' || !editor.selection.isEmpty ||
        vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath!==root) return;
    const at=editor.selection.start;
    const text=doc.getText().replace(/^\uFEFF/,'');
    const start=Array.from(doc.getText().slice(0,doc.offsetAt(at)).replace(/^\uFEFF/,'')).length;
    return {doc,version:doc.version,line:at.line+1,column:at.character+1,
        spec:{mode:'draft',kind:'slot',file:path.relative(root,doc.uri.fsPath).split(path.sep).join('/'),
            start,end:start,source_revision:createHash('sha256').update(text).digest('hex')}};
}

async function open(vscode,context,initialPage='browse') {
    if (!vscode.workspace.isTrusted) throw new Error('请先信任本地工作区。');
    const folders=(vscode.workspace.workspaceFolders||[]).filter(f=>f.uri.scheme==='file');
    const folder=folders.length>1 ? await vscode.window.showWorkspaceFolderPick({placeHolder:'选择论文项目'}) : folders[0];
    if (folders.length>1 && !folder) return {status:'cancelled'};
    const root=folder?.uri.fsPath, anchor=insertion(vscode,root);
    const title=initialPage==='transfer'?'资源库导入与导出':'资源库与逐句起稿';
    const panel=vscode.window.createWebviewPanel('texscholar.library',title,vscode.ViewColumn.Active,
        {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
    context.subscriptions.push(panel);
    const web=panel.webview;
    const call=(name,params)=>tool(vscode,context,name,params);
    const project=()=>{
        if (!root || !vscode.workspace.workspaceFolders?.some(f=>f.uri.fsPath===root && f.uri.scheme==='file'))
            throw new Error('请打开并选择本地论文项目。');
        return root;
    };
    let preview, slot, candidate, busy=false, closed=false;
    panel.onDidDispose(()=>{closed=true;});
    const transfer=require('./writing_transfer').create(vscode,context,call,project,()=>!closed);
    async function handle(m) {
        if (!vscode.workspace.isTrusted || closed) throw new Error('当前工作区已变化。');
        const scope=m.scope;
        switch (m.action) {
        case 'init': return {root,initialPage,location:anchor && (anchor.spec.file+' · 第 '+anchor.line+' 行，第 '+anchor.column+' 列')};
        case 'catalog': case 'export': case 'loadImport': case 'compare': case 'preview': case 'import':
            return transfer(m);
        case 'query': return call('library_query',{...m.query,scope,project:scope==='project'?project():undefined});
        case 'propose': {
            if (scope==='project') return call('library_change',{project:project(),scope,action:'patch',
                expected_revision:m.revision,changes:m.changes});
            return call('library_change',{action:'propose',scope,expected_revision:m.revision,operation_id:m.operation_id,
                changes:m.changes,proposal_id:m.proposal_id,include_groups:m.groups,exclude_ids:m.exclude_ids,changes_file:m.changes_file});
        }
        case 'approve': return review.confirm(vscode,context,m.id,()=>!closed);
        case 'options': {
            preview=undefined;
            const p=await call('read_context',{project:project(),mode:'draft',draft:m.draft});
            return {view:p.draft,revision:p.context_revision};
        }
        case 'render': {
            preview=undefined;
            const params={project:project(),draft:m.draft,context_revision:m.revision,sentences:m.sentences};
            const result=await call('render_draft',params);
            preview=params;
            return result;
        }
        case 'submit': {
            if (!preview) throw new Error('请先预览段落。');
            if (candidate) throw new Error('该位置已提交第 '+candidate+' 项，请到审核页查看或返修。');
            const {draft,context_revision,sentences}=preview;
            const p=await call('read_context',{project:project(),mode:'draft',draft});
            if (p.context_revision!==context_revision) throw new Error('术语或模板已变，请重新读取句位并预览。');
            if (!anchor || anchor.doc.isClosed || anchor.doc.version!==anchor.version || anchor.doc.isDirty)
                throw new Error('请先保存正文，将光标置于空行或段落边界，再从该文件打开逐句起稿。');
            if (!p.owner || p.initialized===false) throw new Error('请先在论文项目中开始审核批次。');
            const base={project:root,state:p.owner};
            if (!slot) {
                const args={...base,expected_sha256:p.sha256,spec:anchor.spec};
                const check=await call('prepare_block',{...args,apply:false});
                if (closed || anchor.doc.isDirty || anchor.doc.version!==anchor.version) throw new Error('正文已变化，请重新定位。');
                slot=await call('prepare_block',{...args,spec:{...anchor.spec,block_id:check.block_id}});
            }
            if (closed || anchor.doc.isDirty || anchor.doc.version!==anchor.version) throw new Error('正文已变化，请重新定位。');
            const result=await call('propose_options',{...base,expected_sha256:slot.sha256,
                spec:{file:anchor.spec.file,kind:'manuscript',mode:'draft',block_id:slot.block_id,source_revision:anchor.spec.source_revision,
                    draft,context_revision,options:[{label:'A',sentences,reason:'逐句选择并预览的段落'}],fewer_options_reason:'作者在编辑器中选定一个组合。'}});
            candidate=result.id;
            preview=undefined;
            return result;
        }
        default: throw new Error('未识别的写作操作。');
        }
    }
    web.onDidReceiveMessage(async m=>{
        if (!m || !Number.isSafeInteger(m.idNumber)) return;
        if (busy) return web.postMessage({id:m.idNumber,error:'请等待当前操作完成。'});
        busy=true;
        const reply={id:m.idNumber};
        try {
            reply.result=await handle(m);
        } catch(error) {
            reply.error=error.message;
        } finally {busy=false;}
        if (!closed) await web.postMessage(reply);
    });
    const nonce=randomUUID();
    const client=fs.readFileSync(path.join(__dirname,'writing_panel_client.js'),'utf8');
    web.html=layout(nonce,client);
    return {status:'opened'};
}

module.exports={open,pickProposal,layout};

function layout(nonce,client) {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<style nonce="${nonce}">
body{max-width:1050px;margin:auto;padding:0 22px 30px;font:var(--vscode-font-size)/1.6 var(--vscode-font-family)}
h1{font-size:1.45em;margin:0}h2{font-size:1.1em}p,pre{margin:7px 0}
header{padding:16px 0 9px;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border)}
button,select,input,textarea{font:inherit;border-radius:4px;border:1px solid var(--vscode-input-border,transparent);padding:5px 9px;max-width:100%;box-sizing:border-box}
button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
button:hover{background:var(--vscode-button-secondaryHoverBackground)}
button.main,button[aria-pressed=true]{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
button:disabled{opacity:.5;cursor:default}input,select,textarea{background:var(--vscode-input-background);color:var(--vscode-input-foreground)}
input[type=checkbox]{accent-color:var(--vscode-focusBorder)}
.group-check{flex-direction:row;align-items:center;gap:4px;overflow-wrap:anywhere;cursor:pointer}
label{display:inline-flex;flex-direction:column;gap:2px;min-width:120px;max-width:100%}
.row,nav{display:flex;flex-wrap:wrap;align-items:end;gap:8px;margin:10px 0}
section{padding:12px 0;border-bottom:1px solid var(--vscode-panel-border)}
small,#project{color:var(--vscode-descriptionForeground)}pre{white-space:pre-wrap;overflow-wrap:anywhere}
#status{position:sticky;top:0;background:var(--vscode-editor-background);padding:8px 0;z-index:1;overflow-wrap:anywhere}
.error{color:var(--vscode-errorForeground)}.preview{padding:10px;background:var(--vscode-textCodeBlock-background)}
.transfer{overflow-wrap:anywhere}.transfer summary{cursor:pointer;padding:4px 0}
.transfer-filters label{flex:1 1 145px}.transfer-groups .group-check{min-width:0}
.transfer-list{max-height:34vh;overflow:auto;border:1px solid var(--vscode-panel-border);border-radius:5px}
.transfer-item,.transfer-change{padding:7px 10px;border-bottom:1px solid var(--vscode-panel-border)}
.transfer-item:last-child{border:0}.transfer-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:start}
.transfer-item details[open]{grid-column:1/-1}.transfer-item .group-check{min-width:0}
.transfer-change.conflict{border-left:3px solid var(--vscode-editorWarning-foreground)}
.transfer-diff{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr));gap:10px}
.transfer-diff>div{min-width:0}.transfer-actions{align-items:center}
</style></head><body><header><h1>资源库与逐句起稿</h1><div id="project"></div><nav id="nav"></nav></header>
<div id="status" role="status"></div><main></main><script nonce="${nonce}">${client}</script></body></html>`;
}
