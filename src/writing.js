'use strict';
const path = require('node:path');
function assertCharacterBoundaries(text,start,end) {
    const inside=at=>at>0 && at<text.length && /[\uD800-\uDBFF]/.test(text[at-1]) && /[\uDC00-\uDFFF]/.test(text[at]);
    if (inside(start) || inside(end)) throw new Error('选区不能分割一个 Unicode 字符。');
}
function selectedScope(editor, folder, selection = editor.selection) {
    if (editor.document.isDirty) throw new Error('请先保存当前文件，再添加写作上下文；未自动保存或编译。');
    const source = require('./review_positions').view(editor.document.getText());
    if (!source) throw new Error('审核状态注释边界异常，请先核对。');
    let start = editor.document.offsetAt(selection.start), end = editor.document.offsetAt(selection.end);
    assertCharacterBoundaries(editor.document.getText(),start,end);
    if (source.start !== undefined) {
        if (start === end ? start >= source.start && start < source.end : start < source.end && end > source.start)
            throw new Error('请选择正文位置；审核状态记录不作为写作上下文。');
        if (start >= source.end) start -= source.end - source.start;
        if (end >= source.end) end -= source.end - source.start;
    }
    const file = path.relative(folder.uri.fsPath, editor.document.uri.fsPath);
    if (!file || path.isAbsolute(file) || file.split(path.sep).includes('..')) throw new Error('当前文件不在所选论文工作区内。');
    return {project: folder.uri.fsPath, scopes: [{file: file.split(path.sep).join('/'), quote: source.body.slice(start, end),
        left: Array.from(source.body.slice(0, start)).slice(-120).join(''), right: Array.from(source.body.slice(end)).slice(0, 120).join('')}]};
}
const materials = [];
let nextMaterialId = 1;
function selectedMaterial(editor, folder, selection) {
    const file=editor.document.uri.fsPath, ext=path.extname(file).toLowerCase();
    if (selection.isEmpty) throw new Error('请先明确选择需要加入的文字。');
    const relative=path.relative(folder.uri.fsPath,file);
    if (!relative || path.isAbsolute(relative) || relative.split(path.sep).includes('..') || relative.split(path.sep).some(part=>['.git','.codex-review','.latex-build','node_modules','clean_dir'].includes(part.toLowerCase()))) throw new Error('材料不在可读取的项目源文件范围内。');
    if (['.tex','.txt','.md'].includes(ext)) {
        const request=selectedScope(editor,folder,selection);
        return {project:request.project,kind:'scope',value:request.scopes[0]};
    }
    if (!['.csv','.json','.log','.bib','.sty','.cls'].includes(ext)) throw new Error('请选择 LaTeX、TXT、Markdown、CSV、JSON、日志、BibTeX、sty 或 cls 文件。');
    if (editor.document.isDirty) throw new Error('请先保存当前证据文件。');
    const text=editor.document.getText(), start=editor.document.offsetAt(selection.start), end=editor.document.offsetAt(selection.end);
    assertCharacterBoundaries(text,start,end);
    const value={file:relative.split(path.sep).join('/'),start:Array.from(text.slice(0,start)).length,end:Array.from(text.slice(0,end)).length,quote:text.slice(start,end)};
    return {project:folder.uri.fsPath,kind:'evidence',value};
}
function materialRequest(project, entries=projectMaterials(project)) {
    const scopes=[],evidence_scopes=[],material_order=[];
    for (const item of entries) {const list=item.kind==='evidence'?evidence_scopes:scopes;list.push(item.value);material_order.push({kind:item.kind==='evidence'?'evidence_scopes':'scopes',index:list.length});}
    return {project,ids:[],...(scopes.length ? {scopes} : {}),...(evidence_scopes.length ? {evidence_scopes} : {}),material_order};
}
function projectMaterials(project) {
    const {samePath}=require('./tools');
    return materials.filter(item=>samePath(item.project,project));
}
function addMaterial(item) {
    const saved={...item,id:String(nextMaterialId++)};
    materials.push(saved);
    return saved;
}
function consumeMaterials(entries) {for (const entry of entries) {const index=materials.indexOf(entry);if(index>=0) materials.splice(index,1);}}
function manageMcpMaterial(vscode, root, operation) {
    const current=projectMaterials(root);
    if(operation.method==='list')return {project:root,materials:current.map((item,index)=>({id:item.id,position:index+1,kind:item.kind,...item.value}))};
    if(operation.method==='add'){
        if(typeof operation.file!=='string'||!Number.isSafeInteger(operation.expected_editor_version)||typeof operation.expected_editor_sha256!=='string'||!Number.isSafeInteger(operation.start)||!Number.isSafeInteger(operation.end))throw new Error('添加材料需要文件、当前版本、SHA-256 和明确的字符范围。');
        const file=path.resolve(root,operation.file),relative=path.relative(root,file);
        if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||relative.split(path.sep).some(part=>['.git','.codex-review','.latex-build','node_modules','clean_dir'].includes(part.toLowerCase())))throw new Error('材料必须是当前项目内可读的源文件。');
        const fs=require('node:fs');
        if(!fs.lstatSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())throw new Error('材料必须是项目内普通文件。');
        const realRoot=fs.realpathSync(root),realFile=fs.realpathSync(file),realRelative=path.relative(realRoot,realFile);
        if(!realRelative||realRelative==='..'||realRelative.startsWith('..'+path.sep)||path.isAbsolute(realRelative))throw new Error('材料实际路径越出项目。');
        const doc=(vscode.workspace.textDocuments||[]).find(item=>item.uri.scheme==='file'&&require('./tools').samePath(item.uri.fsPath,file));
        if(!doc||doc.isClosed||doc.languageId!=='latex'&&!/\.(?:tex|txt|md|csv|json|log|bib|sty|cls)$/i.test(file))throw new Error('请先在 VS Code 打开受支持的材料文件。');
        const crypto=require('node:crypto'),hash=crypto.createHash('sha256').update(doc.getText(),'utf8').digest('hex');
        if(doc.version!==operation.expected_editor_version||hash!==operation.expected_editor_sha256)throw new Error('材料缓冲区已变化，请重新读取后再选择。');
        const folder=(vscode.workspace.workspaceFolders||[]).find(item=>item.uri.scheme==='file'&&require('./tools').samePath(item.uri.fsPath,root));
        if(!folder)throw new Error('材料项目不属于当前宿主。');
        if(operation.start<0||operation.end<=operation.start)throw new Error('材料范围无效。');
        const points=Array.from(doc.getText());
        if(operation.end>points.length)throw new Error('材料范围超出当前文件。');
        const start=points.slice(0,operation.start).join('').length;
        const end=start+points.slice(operation.start,operation.end).join('').length;
        const range=new vscode.Range(doc.positionAt(start),doc.positionAt(end));
        const item=selectedMaterial({document:doc,selection:range,uri:doc.uri},folder,range);
        const saved=addMaterial(item);
        return {status:'completed',material:{id:saved.id,position:projectMaterials(root).length,kind:saved.kind,...saved.value},source_version:doc.version,source_sha256:hash,persisted:false};
    }
    if(operation.method==='remove'||operation.method==='move'){
        if(typeof operation.id!=='string'||!operation.id)throw new Error('请指定当前材料编号。');
        const item=current.find(value=>value.id===operation.id);
        if(!item)throw new Error('任务材料已变化，请重新读取清单。');
        const index=materials.indexOf(item),position=current.indexOf(item);
        if(operation.method==='remove')materials.splice(index,1);
        else {
            if(!['up','down'].includes(operation.direction))throw new Error('材料移动方向无效。');
            const other=current[position+(operation.direction==='up'?-1:1)];
            if(other){const otherIndex=materials.indexOf(other);[materials[index],materials[otherIndex]]=[materials[otherIndex],materials[index]];}
        }
        return {status:'completed',materials:projectMaterials(root).map((value,i)=>({id:value.id,position:i+1,kind:value.kind,...value.value})),persisted:false};
    }
    throw new Error('任务材料操作无效。');
}
async function manageMaterials(vscode, folder) {
    while (true) {
        const list=projectMaterials(folder.uri.fsPath);
        if (!list.length) {vscode.window.showInformationMessage('本项目任务材料清单为空。');return;}
        const picked=await vscode.window.showQuickPick(list.map((item,index)=>({label:`${index+1}. ${item.value.file} · ${item.kind==='evidence'?'只读证据':'正文／意见'}`,description:item.value.quote,detail:'选中后可移除或调整顺序',item})),
            {title:'本次任务材料',placeHolder:'选择一条材料进行管理；Esc 完成'});
        if (!picked) return;
        const action=await vscode.window.showQuickPick([{label:'上移',id:'up'},{label:'下移',id:'down'},{label:'移除',id:'remove'}],{title:'管理材料：'+picked.item.value.file});
        if (!action) continue;
        const index=materials.indexOf(picked.item), peers=projectMaterials(folder.uri.fsPath), ordinal=peers.indexOf(picked.item);
        if (action.id==='remove') materials.splice(index,1);
        else {const other=peers[ordinal+(action.id==='up'?-1:1)];if(other){const at=materials.indexOf(other);[materials[index],materials[at]]=[materials[at],materials[index]];}}
    }
}
function activate(context, vscode = require('vscode'), registrationReady) {
    const onboarding = require('./ai_setup').activate(context, vscode, registrationReady);
    const guide = vscode.Uri.file(path.join(__dirname, 'writing-guide.md'));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.openWritingGuide', async () =>
        vscode.commands.executeCommand('markdown.showPreview', guide)));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.copyReviewContract', async () => {
        await vscode.env.clipboard.writeText(await require('node:fs/promises').readFile(path.join(__dirname, 'collaboration-guide.md'), 'utf8'));
        vscode.window.showInformationMessage('已复制本次 AI 三方案协作协议，不要求改全局 SKILL；请粘贴到论文会话。');
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.addWritingContext', async () => {
        try {
            const editor = vscode.window.activeTextEditor;
            if (!vscode.workspace.isTrusted || !editor || editor.document.uri.scheme !== 'file' ||
                !(editor.document.languageId === 'latex' || /\.(?:txt|md)$/i.test(editor.document.uri.fsPath)))
                throw new Error('请先打开受信任项目中的本地 LaTeX、TXT 或 Markdown 文件。');
            if (editor.document.languageId !== 'latex' && editor.selection.isEmpty)
                throw new Error('请先选中需要加入上下文的文字。');
            const folder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
            if (!folder) throw new Error('请先将当前文件所在项目作为工作区打开。');
            await vscode.commands.executeCommand('localLatex.startPaperTask', {readRequest: selectedScope(editor, folder),
                keepCurrentChat: true, goal: '读取指定选区或光标位置及其必要上下文，按我随后提供的目标工作；仅添加上下文不授权改写。'});
        } catch (error) {vscode.window.showErrorMessage(error.message);}
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.addTaskMaterial', async () => {
        try {
            const editor=vscode.window.activeTextEditor;
            if (!vscode.workspace.isTrusted || !editor || editor.document.uri.scheme!=='file') throw new Error('请在受信任项目中打开材料文件。');
            const folder=vscode.workspace.getWorkspaceFolder(editor.document.uri);
            if (!folder) throw new Error('材料不在已打开的论文项目中。');
            const selections=editor.selections || [editor.selection];
            const added=selections.map(selection=>selectedMaterial(editor,folder,selection));
            added.forEach(addMaterial);
            vscode.window.showInformationMessage(`已加入 ${added.length} 条任务材料；可继续选择其他文件，再从 AI 论文助手使用清单。`);
        } catch(error) {vscode.window.showErrorMessage(error.message);}
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.manageTaskMaterials', async () => {
        const editor=vscode.window.activeTextEditor, folder=editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
        if (!folder) return vscode.window.showErrorMessage('请先打开本项目的文件。');
        await manageMaterials(vscode,folder);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.interfaceGuide', async () => {
        const picked = await vscode.window.showQuickPick(['查看完整安装与界面说明', '打开章节目录树', '配置 VS Code 显示语言'],
            {placeHolder: '原生布局和显示语言通过官方界面处理，不写内部数据库'});
        if (picked === '配置 VS Code 显示语言') await vscode.commands.executeCommand('workbench.action.configureLocale');
        else if (picked === '打开章节目录树') {
            if (!(await vscode.commands.getCommands(true)).includes('latex-workshop-structure.focus'))
                return vscode.window.showInformationMessage('请先打开 .tex 文件以启用 Workshop 章节树。');
            await vscode.commands.executeCommand('latex-workshop-structure.focus');
            vscode.window.showInformationMessage('需要与文件树放在一起时，可在章节树标题右键“移动视图”至资源管理器；这是原生布局状态，不改论文。');
        } else if (picked) await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(__dirname, '..', 'README.md')));
    }));
    return onboarding;
}
module.exports = {activate, selectedScope, selectedMaterial, materialRequest, projectMaterials, consumeMaterials, manageMaterials, manageMcpMaterial};
