'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const review = require('./library_review');

const filters={'TeXScholar 资源库':['json']};
const cancelled={status:'cancelled'};
function localFile(uri) {
    if (uri.scheme!=='file' || path.extname(uri.fsPath).toLowerCase()!=='.json')
        throw Error('请选择本地 JSON 文件。');
    return uri.fsPath;
}

async function read(uri,scope) {
    const file=localFile(uri);
    let doc;
    const bytes=await fs.readFile(file);
    try {
        doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    } catch (error) {
        throw Error('无法读取 UTF-8 JSON 文件 '+path.basename(file)+'。'+error.message);
    }
    if (doc?.format!=='texscholar-library'||doc.version!==1||!Array.isArray(doc.items))
        throw Error('请选择版本 1 的 TeXScholar 资源库文件。');
    if (scope==='project'?doc.scope!=='project':!['personal','source'].includes(doc.scope))
        throw Error('本篇术语与全局资源库文件不能混用。');
    const seen=new Set();
    for (const item of doc.items) {
        if (!item || typeof item.kind!=='string'||typeof item.id!=='string'||!item.id.trim())
            throw Error('文件中的条目缺少类型或 ID。');
        const key=JSON.stringify([item.kind,item.id]);
        if (seen.has(key)) throw Error('文件包含重复条目 '+item.kind+' · '+item.id);
        seen.add(key);
    }
    return {file:path.basename(file),doc};
}

function create(vscode,context,call,project,active) {
    let input, preview;
    return async function transfer(m) {
        const {scope,action,selection,strategy,replace,revision}=m;
        const base={scope};
        if (scope==='project' && action!=='compare') base.project=project();
        function check() {
            if (!active() || !vscode.workspace.isTrusted || (base.project && project()!==base.project))
                throw Error('当前工作区已变化。');
        }
        function run(args) {
            check();
            return call('library_transfer',{...base,action,...args});
        }
        async function pick(title) {
            const files=await vscode.window.showOpenDialog({title,filters,canSelectMany:false,canSelectFolders:false});
            check();
            return files?.length ? read(files[0],scope) : undefined;
        }
        switch (action) {
        case 'catalog': return run({});
        case 'export': {
            const data=await run({selection,expected_revision:revision});
            check();
            const uri=await vscode.window.showSaveDialog({title:'导出资源库到新文件',filters});
            if (!uri) return cancelled;
            check();
            const file=localFile(uri);
            try {
                await fs.writeFile(file,JSON.stringify(data.document,null,2)+'\n',{encoding:'utf8',flag:'wx'});
            } catch (error) {
                if (error.code==='EEXIST') throw Error('文件已存在，请换用新文件名导出。');
                throw error;
            }
            return {file:path.basename(file),count:data.document.items.length,dependencies:data.dependencies};
        }
        case 'loadImport': {
            const next=await pick('选择导入文件');
            if (!next) return cancelled;
            input={scope,document:next.doc};
            preview=undefined;
            return {file:next.file,items:next.doc.items};
        }
        case 'compare': {
            const first=await pick('选择第一个文件');
            if (!first) return cancelled;
            check();
            const second=await pick('选择第二个文件');
            if (!second) return cancelled;
            return {...await run({other:first.doc,document:second.doc}),file:first.file,file2:second.file};
        }
        }
        if (!input || input.scope!==scope) throw Error('请重新选择导入文件。');
        const plan={selection,strategy,replace};
        if (action==='preview') {
            preview=undefined;
            const data=await run({...plan,document:input.document});
            if (!data.errors.length) preview={plan,revision:data.revision};
            return data;
        }
        if (!preview || revision!==preview.revision || !isDeepStrictEqual(plan,preview.plan))
            throw Error('请先按当前选择重新预览。');
        preview=undefined;
        const data=await run({...plan,document:input.document,expected_revision:revision,
            ...(scope==='project'?{}:{operation_id:randomUUID()})});
        if (data.status!=='pending') return data;
        try {
            const result=await review.confirm(vscode,context,data.proposal_id,active);
            if (result.status==='stale') throw Error(review.staleMessage(result));
            return {...data,status:result.status};
        } catch (error) {
            throw Error('请核对提案 '+data.proposal_id+'。'+error.message);
        }
    };
}

module.exports={create};
