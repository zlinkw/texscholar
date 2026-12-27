'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');
const reviewHandlers = new WeakMap();
const archiveHandlers = new WeakMap();
const resetHandlers = new WeakMap();
const commandHandlers = new WeakMap();
const updateHandlers = new WeakMap();
const setupHandlers = new WeakMap();
const roleHandlers = new WeakMap();
function registerCommands(context,handler){commandHandlers.set(context,handler);context.subscriptions.push({dispose:()=>commandHandlers.delete(context)});}
function registerUpdate(context,handler){updateHandlers.set(context,handler);context.subscriptions.push({dispose:()=>updateHandlers.delete(context)});}
function registerSetup(context,handler){setupHandlers.set(context,handler);context.subscriptions.push({dispose:()=>setupHandlers.delete(context)});}
function registerRoles(context,handler){roleHandlers.set(context,handler);context.subscriptions.push({dispose:()=>roleHandlers.delete(context)});}
async function executeCommand(vscode,context,root,operation,hasAuthority,prepareProjectReset){
    if(!vscode.workspace.isTrusted)throw new Error('请先信任论文工作区。');
    const handler=commandHandlers.get(context);if(!handler)throw new Error('编辑器命令宿主尚未就绪。');
    if(!hasAuthority()&&operation.action!=='show_plugin_view')throw new Error('审核宿主资格已失效；未执行编辑器命令。');
    const transformed=await handler(root,operation);
    if(transformed.action==='reset_project')return resetProject(context,root,prepareProjectReset);
    return execute(vscode,context,root,transformed,hasAuthority);
}
function registerReset(context, handler) {
    resetHandlers.set(context,handler);
    context.subscriptions.push({dispose:()=>resetHandlers.delete(context)});
}
async function resetProject(context,root,prepare) {
    const handler=resetHandlers.get(context);
    if (!handler) throw new Error('项目重置宿主尚未就绪。');
    return handler(root,prepare);
}
function registerArchive(context, handler) {
    archiveHandlers.set(context, handler);
    context.subscriptions.push({dispose:()=>archiveHandlers.delete(context)});
}
function registerReview(context, handler) {
    reviewHandlers.set(context, handler);
    context.subscriptions.push({dispose:()=>reviewHandlers.delete(context)});
}

function validate(value, rule) {
    const type=value===null?'null':Array.isArray(value)?'array':typeof value;
    if (!(Array.isArray(rule.type)?rule.type:[rule.type]).includes(type)) throw new Error('设置值类型不符。');
    if (rule.enum && !rule.enum.some(item=>isDeepStrictEqual(item,value))) throw new Error('设置值不在允许选项内。');
    if (type==='number' && (!Number.isFinite(value) || value<rule.minimum || value>rule.maximum)) throw new Error('设置值超出范围。');
    if (rule.pattern && !new RegExp(rule.pattern).test(value)) throw new Error('设置值格式不符。');
}
async function execute(vscode, context, root, operation, hasAuthority) {
    if (!vscode.workspace.isTrusted) throw new Error('请先信任论文工作区。');
    const folder=(vscode.workspace.workspaceFolders||[]).find(item=>item.uri.scheme==='file' && require('./tools').samePath(item.uri.fsPath,root));
    if (!folder) throw new Error('指定项目不属于当前宿主。');
    if (operation.action==='prepare_writing_task' || operation.action==='request_editor_action') {
        if (!hasAuthority()) throw new Error('编辑器宿主资格已失效。');
        if (operation.action==='prepare_writing_task')
            return require('./mcp_setup').prepareTask(vscode, context, root, operation.task, hasAuthority);
        const actions=require('./editor_actions.json');
        if (!Object.hasOwn(actions,operation.button)) throw new Error('不支持的编辑器操作。');
        const command='localLatex.'+actions[operation.button];
        const title=require('../package.json').contributes.commands.find(item=>item.command===command).title;
        const editor=vscode.window.activeTextEditor, version=editor?.document.version;
        const selection=editor?.selection;
        const tab=vscode.window.tabGroups?.activeTabGroup.activeTab;
        const checked=async()=>{
            const handler=reviewHandlers.get(context);
            if (!handler) throw new Error('请先打开论文审核列表。');
            return handler(root,{method:'checked'},hasAuthority);
        };
        const check=()=>{
            if (!vscode.workspace.isTrusted || !hasAuthority() || editor!==vscode.window.activeTextEditor ||
                tab!==vscode.window.tabGroups?.activeTabGroup.activeTab ||
                editor?.document.version!==version || (selection && !selection.isEqual(editor.selection)) ||
                (editor?.document.uri.scheme==='file' && vscode.workspace.getWorkspaceFolder(editor.document.uri)!==folder) ||
                (vscode.workspace.workspaceFolders.length>1 && !editor))
                throw new Error('请先在目标项目中选定要操作的文件和范围。');
        };
        check();
        const items=operation.button.endsWith('_checked') ? await checked() : undefined;
        const choice=await vscode.window.showQuickPick([{label:'取消'},{label:'执行 · '+title,run:true}],
            {title:'MCP 请求使用当前窗口的按钮',placeHolder:items ? '已勾选 '+items.map(item=>item.id).join('、')+' · '+root : editor?.document.uri.fsPath||root});
        if (!choice?.run) return {status:'cancelled'};
        if (items && !isDeepStrictEqual(items,await checked())) throw new Error('勾选的审核项已变化，请重新确认。');
        check();
        const result=await vscode.commands.executeCommand(command);
        const status=operation.button==='check_mcp' ? result?.state : result?.status;
        return {status:status||'command_returned',button:operation.button};
    }
    if (operation.action === 'confirm_library_change')
        return require('./library_review').confirm(vscode,context,operation.proposal_id,hasAuthority);
    if (operation.action === 'confirm_term_patch') {
        if (!hasAuthority()) throw new Error('审核宿主资格已失效。');
        const accepted = await require('./library_review').approve(vscode, '请核对本篇术语变更 ' + root, operation.changes);
        return {status:accepted && hasAuthority() ? 'confirmed' : 'cancelled'};
    }
    if(operation.action==='task_materials'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；任务材料未读取或更改。');
        return require('./writing').manageMcpMaterial(vscode,root,operation);
    }
    if(operation.action==='request_plugin_update'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未请求安装更新。');
        const handler=updateHandlers.get(context);if(!handler)throw new Error('插件更新宿主尚未就绪。');
        return handler(root,operation.version);
    }
    if(operation.action==='manage_setup'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未执行写作配置操作。');
        const handler=setupHandlers.get(context);if(!handler)throw new Error('写作配置宿主尚未就绪。');
        const result=await handler(root,operation,hasAuthority);
        if(!hasAuthority())throw new Error('操作已返回，但审核宿主资格变化；请重新读取确认实际状态。');
        return result;
    }
    if(operation.action==='show_plugin_view'){
        if(!['tools','reviews'].includes(operation.view))throw new Error('插件视图无效。');
        const viewId=operation.view==='tools'?'texscholarTools':'texscholarReviews';
        await vscode.commands.executeCommand('workbench.view.extension.'+viewId);
        return {status:'command_returned',view:operation.view,view_container_id:viewId};
    }
    if(operation.action==='confirm_roles'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；文件角色未更改。');
        const handler=roleHandlers.get(context);if(!handler)throw new Error('论文文件角色宿主尚未就绪。');
        const result=await handler(root,operation.spec);
        if(!hasAuthority())throw new Error('角色确认已返回，但宿主资格变化；请重新读取当前角色。');
        return result;
    }
    if (operation.action==='read_source') {
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未读取编辑器。');
        const file=path.resolve(root,operation.file),relative=path.relative(root,file);
        if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||path.extname(file).toLowerCase()!=='.tex')throw new Error('源码必须是当前项目内的 LaTeX 文件。');
        const info=await fs.lstat(file),realRoot=await fs.realpath(root),realFile=await fs.realpath(file),realRelative=path.relative(realRoot,realFile);
        if(!info.isFile()||info.isSymbolicLink()||!realRelative||realRelative==='..'||realRelative.startsWith('..'+path.sep)||path.isAbsolute(realRelative))throw new Error('源码路径不是项目内普通文件。');
        const doc=(vscode.workspace.textDocuments||[]).find(item=>item.uri.scheme==='file'&&require('./tools').samePath(item.uri.fsPath,file));
        const bytes=doc?Buffer.from(doc.getText(),'utf8'):await fs.readFile(file);
        if(!hasAuthority())throw new Error('读取期间审核宿主资格已变化；请重新读取。');
        return {file:relative.split(path.sep).join('/'),text:bytes.toString('utf8').replace(/^\uFEFF/,''),version:doc?.version??null,dirty:doc?.isDirty??false,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};
    }
    if (operation.action==='save_build') {
        const file=path.resolve(root,operation.file),relative=path.relative(root,file);
        if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||path.extname(file).toLowerCase()!=='.tex')throw new Error('编译目标必须是当前项目内明确的 LaTeX 文件。');
        const info=await fs.lstat(file),realRoot=await fs.realpath(root),realFile=await fs.realpath(file),realRelative=path.relative(realRoot,realFile);
        if(!info.isFile()||info.isSymbolicLink()||!realRelative||realRelative==='..'||realRelative.startsWith('..'+path.sep)||path.isAbsolute(realRelative))throw new Error('编译目标必须是项目内普通 LaTeX 文件。');
        const doc=(vscode.workspace.textDocuments||[]).find(item=>item.uri.scheme==='file' && require('./tools').samePath(item.uri.fsPath,file));
        if (!doc || vscode.workspace.getWorkspaceFolder(doc.uri)!==folder || doc.languageId!=='latex') throw new Error('目标必须是当前项目打开的 LaTeX 文件。');
        const matchesSource = () => doc.version===operation.expected_version &&
            crypto.createHash('sha256').update(doc.getText()).digest('hex')===operation.expected_sha256;
        if (!matchesSource()) throw new Error('源码版本已变化，请重新读取；未保存或编译。');
        if (!hasAuthority()) throw new Error('审核宿主资格已失效；未保存或编译。');
        // LaTeX Workshop resolves the root from the active text editor.
        const active = () => vscode.window.activeTextEditor?.document===doc;
        if (!active()) {
            await vscode.window.showTextDocument(doc, {preview:false});
            if (!hasAuthority() || !active() || !matchesSource())
                throw new Error('未能激活指定源码或切换期间文档已变化，请重新读取；未保存或编译。');
        }
        if (!await doc.save()) return {status:'save_failed'};
        if (doc.isDirty || !matchesSource())
            throw new Error('保存期间源码发生变化；已停止编译，请重新读取。');
        if (!hasAuthority()) throw new Error('审核宿主资格已失效；已保存但没有编译。');
        if (!active()) throw new Error('保存期间活动编辑器已切换，已停止编译。');
        await vscode.commands.executeCommand('latex-workshop.build');
        return {status:'build_command_returned',build_status:'not_exposed_by_latex_workshop',file:relative.split(path.sep).join('/'),version:doc.version,
            message:'LaTeX Workshop build 命令未返回可读取的最终成功/失败结果；请在其输出面板核对编译结果。'};
    }
    if (operation.action==='open_pdf') {
        const file=path.resolve(root,operation.file),relative=path.relative(root,file);
        if (!relative || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative) || path.extname(file).toLowerCase()!=='.pdf') throw new Error('PDF 必须是项目内明确文件。');
        const info=await fs.lstat(file);if(!info.isFile()||info.isSymbolicLink())throw new Error('PDF 不是普通文件。');
        const realRoot=await fs.realpath(root),realFile=await fs.realpath(file),realRelative=path.relative(realRoot,realFile);
        if(!realRelative||realRelative==='..'||realRelative.startsWith('..'+path.sep)||path.isAbsolute(realRelative))throw new Error('PDF 实际路径越出项目。');
        await vscode.commands.executeCommand('localLatex.viewCompiledPDF',vscode.Uri.file(file));
        return {status:'completed',file};
    }
    if(operation.action==='locate_question'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未定位原始问题。');
        const question=operation.question;
        if(!question||!['id','file','quote'].every(key=>typeof question[key]==='string'&&question[key].trim()))throw new Error('请提供完整且明确的原始问题身份。');
        const file=path.resolve(root,question.file),relative=path.relative(root,file);
        if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('问题原文必须位于当前论文项目内。');
        const info=await fs.lstat(file);if(!info.isFile()||info.isSymbolicLink())throw new Error('问题来源必须是项目内普通文件。');
        const realRoot=await fs.realpath(root),realFile=await fs.realpath(file),realRelative=path.relative(realRoot,realFile);
        if(!realRelative||realRelative==='..'||realRelative.startsWith('..'+path.sep)||path.isAbsolute(realRelative))throw new Error('问题来源实际路径越出项目。');
        if(!hasAuthority())throw new Error('审核宿主资格已变化；未定位原始问题。');
        const result=await require('./questions').jump(vscode,root,question);
        if(!hasAuthority())throw new Error('原始问题已打开，但审核宿主资格在定位期间变化；请核对编辑器位置。');
        return result;
    }
    if(operation.action==='paper_background'){
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未读取论文背景。');
        if(!['read','write'].includes(operation.method))throw new Error('论文背景操作无效。');
        if(operation.method==='write'&&!hasAuthority())throw new Error('审核宿主资格已失效；论文背景未更新。');
        const py=require('./tools').discover(key=>vscode.workspace.getConfiguration('localLatex',folder.uri).get(key)).found.pythonPath;
        if(!py)throw new Error('需要 Python 3.12+。');
        if(operation.method==='read'){
            const script="import sys,json;sys.path.insert(0,sys.argv[1]);from paper_background import read;print(json.dumps(read(sys.argv[2],sys.argv[3],sys.argv[4]),ensure_ascii=False))";
            const args=['-X','utf8','-c',script,path.join(__dirname,'..','src'),context.globalStorageUri.fsPath,root,operation.state];
            const result=JSON.parse((await require('./backup').run(py,args,root)).toString('utf8'));
            if(!hasAuthority())throw new Error('读取期间审核宿主资格已变化；请重新读取。');
            return result;
        }
        const writeScript=`import sys, json, sqlite3
sys.path.insert(0, sys.argv[1])
from paper_background import write
data = json.load(sys.stdin)
try:
    result = write(sys.argv[2], sys.argv[3], sys.argv[4], data['revision'], data['entries'])
except (ValueError, OSError, sqlite3.Error) as error:
    sys.exit(str(error))
print(json.dumps(result, ensure_ascii=False))`;
        const args=['-X','utf8','-c',writeScript,path.join(__dirname,'..','src'),context.globalStorageUri.fsPath,root,operation.state];
        const result=JSON.parse((await require('./backup').run(py,args,root,JSON.stringify({revision:operation.revision,entries:operation.entries}))).toString('utf8'));
        if(!hasAuthority())throw new Error('论文背景已保存，但宿主资格在回执前变化；请重新读取核对。');
        return result;
    }
    if (operation.action==='inspect_environment') {
        if(!hasAuthority())throw new Error('审核宿主资格已失效；未检查环境。');
        const cfg=vscode.workspace.getConfiguration('localLatex',folder.uri);
        const tools=require('./tools').discover(key=>cfg.get(key));
        const extensions=require('./setup').RECOMMENDED.map(([id])=>{
            const extension=vscode.extensions.getExtension(id);
            return {id,installed:!!extension,active:extension?.isActive===true,version:extension?.packageJSON?.version??null};
        });
        if(!hasAuthority())throw new Error('环境检查期间审核宿主资格变化；请重新检查。');
        return {status:'completed',project:root,platform:process.platform,tools,extensions};
    }
    if (operation.action==='read_setup_prompt') {const text=await require('./ai_setup').buildPrompt();if(!hasAuthority())throw new Error('读取期间审核宿主资格变化；请重新读取。');return {status:'completed',text};}
    if (operation.action==='write_terminology') {
        if (!hasAuthority()) throw new Error('审核宿主资格已失效；术语库未更新。');
        const directory=path.join(root,'.codex-review'),file=path.join(directory,'terminology.json');
        try {const info=await fs.lstat(directory);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('术语库目录不是普通目录。');}
        catch(error){if(error.code!=='ENOENT')throw error;}
        const dirty=(vscode.workspace.textDocuments||[]).find(doc=>doc.uri.scheme==='file' && require('./tools').samePath(doc.uri.fsPath,file) && doc.isDirty);
        if(dirty)throw new Error('术语库有未保存的人工修改，请先保存并重新读取。');
        let raw;try{const info=await fs.lstat(file);if(!info.isFile()||info.isSymbolicLink())throw new Error('术语库不是普通文件。');raw=await fs.readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;}
        const sha=raw?crypto.createHash('sha256').update(raw).digest('hex'):null;
        if(sha!==operation.expected_sha256)throw new Error('术语库已变化，请重新读取；未覆盖人工修改。');
        const data=JSON.parse(operation.text),terminology=require('./terminology');terminology.validate(data);
        const before=raw?JSON.parse(raw.toString('utf8').replace(/^\uFEFF/,'')):{terms:[]};terminology.validate(before);
        terminology.checkAuthorRulesUnchanged(before,data);
        if(!raw){
            if(!hasAuthority())throw new Error('审核宿主资格已失效；术语库未更新。');
            try{await fs.mkdir(directory);}catch(error){if(error.code!=='EEXIST')throw error;}
            const info=await fs.lstat(directory);if(!info.isDirectory()||info.isSymbolicLink())throw new Error('术语库目录不是普通目录。');
            if(!hasAuthority())throw new Error('审核宿主资格已失效；术语库未更新。');
            const handle=await fs.open(file,'wx');try{await handle.writeFile(operation.text,'utf8');}finally{await handle.close();}
        }
        else{const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(file));const expected={text:raw.toString('utf8').replace(/^\uFEFF/,''),version:doc.version};if(doc.getText()!==expected.text||doc.isDirty)throw new Error('术语库缓冲已变化，未覆盖人工修改。');if(doc.getText()!==operation.text)await require('./review_host_edit').applyHostEdit(vscode,doc,expected,operation.text,hasAuthority);}
        const saved=await fs.readFile(file);if(saved.toString('utf8').replace(/^\uFEFF/,'')!==operation.text)throw new Error('术语库保存后发生变化，请重新读取。');
        return {status:'completed',file:'.codex-review/terminology.json',sha256:crypto.createHash('sha256').update(saved).digest('hex')};
    }
    const manifest=require(path.join(__dirname,'..','package.json'));
    const properties=manifest.contributes.configuration.properties;
    const config=vscode.workspace.getConfiguration(undefined,folder.uri);
    const read=key=>{
        if (!Object.hasOwn(properties,key)) throw new Error('未知插件设置。');
        const latest=vscode.workspace.getConfiguration(undefined,folder.uri),state=latest.inspect(key);
        return {key,value:latest.get(key)??null,schema:properties[key],global:state?.globalValue??null,workspace:state?.workspaceValue??null,folder:state?.workspaceFolderValue??null};
    };
    if (operation.action==='archive') {
        const handler=archiveHandlers.get(context);
        if (!handler) throw new Error('导出宿主尚未就绪。');
        return handler(root,operation);
    }
    if (operation.action==='review') {
        const handler=reviewHandlers.get(context);
        if (!handler) throw new Error('审核宿主尚未就绪。');
        return handler(root,operation,hasAuthority);
    }
    if (operation.action==='read_settings') return {project:root,settings:Object.keys(properties).map(read)};
    if (operation.action==='update_setting') {
        const {key,scope,value,expected,remove=false}=operation;
        const before=read(key), rule=properties[key];
        if (typeof remove!=='boolean') throw new Error('remove 必须是布尔值。');
        if (!['global','workspace','folder'].includes(scope)) throw new Error('设置作用域无效。');
        if (['application','machine'].includes(rule.scope) && scope!=='global') throw new Error('该设置只允许用户全局作用域。');
        if (scope==='folder' && !['resource','language-overridable','machine-overridable'].includes(rule.scope)) throw new Error('该设置不支持文件夹作用域，请使用工作区或全局。');
        if (!Object.hasOwn(operation,'expected') || !isDeepStrictEqual(before,expected)) throw new Error('设置已变化，请重新读取后再更新。');
        if ((vscode.workspace.textDocuments||[]).some(doc=>doc.isDirty && (path.basename(doc.uri.fsPath)==='settings.json' || doc.uri.fsPath.endsWith('.code-workspace'))))
            throw new Error('存在未保存的设置编辑，请先保存后重新读取。');
        if (!remove) validate(value,rule);
        await config.update(key,remove?undefined:value,{global:vscode.ConfigurationTarget.Global,workspace:vscode.ConfigurationTarget.Workspace,folder:vscode.ConfigurationTarget.WorkspaceFolder}[scope]);
        return {status:'completed',setting:read(key)};
    }
    throw new Error('未知插件操作。');
}
module.exports={execute,executeCommand,registerCommands,registerReview,registerArchive,registerReset,registerUpdate,registerSetup,registerRoles,resetProject};
