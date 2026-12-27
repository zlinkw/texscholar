'use strict';
const path = require('node:path'), fs = require('node:fs/promises'), crypto = require('node:crypto');
const {run} = require('./backup');
const {isDeepStrictEqual} = require('node:util');
const EXCLUDE = '**/{.git,.codex-review,.latex-build,node_modules,clean_dir}/**';
const LABELS = {manuscript: '论文主文档', chapter: '章节／正文子文件', response: '回复信', review: '原始审稿意见', template: '参考模板', other: '其他 TeX 文件'};
const PRIMARY = {manuscript: '正文', response: '回复信', review: '原始审稿意见'};
const migrationNotice = '本项目的文件角色仍登记在源码中。迁移后，本机此项目改用论文资料中的登记，保留源码旧注释但不再读取它。';
function rolePage(data) {
    const files = data.structure.map(item => item.file);
    const selections = Object.fromEntries(Object.keys(PRIMARY).map(role => {
        const matches = (data.files.length ? data.files : data.suggested).filter(item => files.includes(item.file) && item.roles.includes(role));
        return [role, (!data.files.length && matches.length > 1 ? [] : matches)
            .map(item => ({file:item.file, root:data.files.length && (item.root === null || item.root === item.file || data.roots.includes(item.root)) ? item.root : item.file}))];
    }));
    const model = JSON.stringify({files, roots:data.roots, selections}).replace(/</g, '\\u003c');
    const nonce = crypto.randomBytes(16).toString('hex');
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:20px;max-width:850px}h1{font-size:1.4em}section{margin:22px 0}h2{font-size:1.1em;margin-bottom:8px}.row{display:flex;gap:12px;align-items:end;margin-bottom:8px}label{flex:1;min-width:0}select{display:block;box-sizing:border-box;width:100%;margin-top:5px;padding:7px;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border)}button{font:inherit;cursor:pointer;padding:6px 12px;color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:0;border-radius:3px}.secondary{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground)}.add{background:none;color:var(--vscode-textLink-foreground);padding-left:0}p{line-height:1.6}.hint{color:var(--vscode-descriptionForeground)}@media(max-width:520px){.row{flex-wrap:wrap}label{flex-basis:100%}}</style></head><body>
<h1>论文文件角色</h1><p class="hint">选择三个角色对应的文件；暂时没有的可留空。编译文件默认使用同一文件，也可修改。</p>
${Object.entries(PRIMARY).map(([role,label])=>`<section data-role="${role}"><h2>${label}</h2><div class="rows"></div><button class="add" data-add="${role}">＋ 添加同类文件</button></section>`).join('')}
<p class="hint">审稿意见和回复信可以选择同一文件。章节和其他辅助文件由插件维护。</p>
${data.authority==='legacy' ? '<p>'+migrationNotice+'</p>' : ''}
<button id="save">${data.authority==='legacy' ? '迁移并保存' : '保存'}</button> <button id="cancel" class="secondary">取消</button>
<script id="role-model" type="application/json">${model}</script>
<script nonce="${nonce}">
const vscode=acquireVsCodeApi(), model=JSON.parse(document.getElementById('role-model').textContent), selections=model.selections;
function select(options,value,label){const el=document.createElement('select');el.setAttribute('aria-label',label);for(const [key,text]of options){const option=document.createElement('option');option.value=key;option.textContent=text;el.append(option);}el.value=value;return el;}
function render(){for(const [role,items]of Object.entries(selections)){
 const section=document.querySelector('[data-role="'+role+'"]'), rows=section.querySelector('.rows');rows.replaceChildren();
 if(!items.length)items.push({file:'',root:null});
 items.forEach((item,index)=>{
  const row=document.createElement('div');row.className='row';
  const label=section.querySelector('h2').textContent, fileLabel=document.createElement('label'), rootLabel=document.createElement('label');fileLabel.textContent='对应文件';rootLabel.textContent='编译文件';
  const file=select([['','未设置'],...model.files.map(name=>[name,name])],item.file,label+'对应文件');
  const roots=[...new Set([item.file,...model.roots].filter(Boolean))];
  const root=select([['','不编译'],...roots.map(name=>[name,name+(name===item.file?'（同文件）':'')])],item.root||'',label+'编译文件');root.disabled=!item.file;
  file.onchange=()=>{item.file=file.value;const existing=Object.values(selections).flat().find(other=>other!==item&&other.file===item.file);item.root=existing?existing.root:item.file||null;render();};
  root.onchange=()=>{for(const other of Object.values(selections).flat())if(other.file===item.file)other.root=root.value||null;render();};
  fileLabel.append(file);rootLabel.append(root);row.append(fileLabel,rootLabel);
  if(items.length>1){const remove=document.createElement('button');remove.className='secondary';remove.textContent='移除';remove.setAttribute('aria-label','移除'+label+'文件');remove.onclick=()=>{items.splice(index,1);render();};row.append(remove);}
  rows.append(row);
 });
}}
document.querySelectorAll('[data-add]').forEach(button=>button.onclick=()=>{selections[button.dataset.add].push({file:'',root:null});render();});
document.getElementById('save').onclick=()=>vscode.postMessage({type:'save',selections:Object.fromEntries(Object.entries(selections).map(([role,items])=>[role,items.filter(item=>item.file)]))});
document.getElementById('cancel').onclick=()=>vscode.postMessage({type:'cancel'});render();
</script></body></html>`;
}
function selectedEntries(data, selections) {
    if (!selections || Object.keys(selections).length !== 3 || Object.keys(PRIMARY).some(role => !Array.isArray(selections[role])))
        throw new Error('文件角色选择无效，请重新打开设置。');
    const selected = new Map(), files = new Set(data.structure.map(item => item.file));
    for (const role of Object.keys(PRIMARY)) {
        const seen = new Set();
        for (const item of selections[role]) {
            if (!item || !files.has(item.file) || seen.has(item.file) ||
                item.root !== null && item.root !== item.file && !data.roots.includes(item.root))
                throw new Error('请选择项目内的文件和有效编译入口；同一角色不能重复选择同一文件。');
            seen.add(item.file);
            const entry = selected.get(item.file);
            if (entry && entry.root !== item.root) throw new Error('同一文件的编译入口必须一致。');
            if (entry) entry.roles.push(role);
            else selected.set(item.file, {file:item.file, roles:[role], root:item.root});
        }
    }
    return data.suggested.map(suggested => {
        if (selected.has(suggested.file)) return selected.get(suggested.file);
        const prior = data.files.find(item => item.file === suggested.file);
        const roles = (prior?.roles || suggested.roles).filter(role => !(role in PRIMARY));
        const root = prior?.root === null ? null : prior?.root && (prior.root === suggested.file || data.roots.includes(prior.root)) ? prior.root : suggested.root;
        return {file:suggested.file, roles:roles.length ? roles : ['other'], root};
    });
}
function validateEntries(data, entries){
    if(!Array.isArray(entries)||entries.length!==data.structure.length)throw new Error('文件角色方案必须覆盖当前全部 TeX 文件。');
    const facts=Object.fromEntries(data.structure.map(item=>[item.file,item])),seen=new Set();
    for(const item of entries){
        if(!item||!Object.hasOwn(facts,item.file)||seen.has(item.file)||!Array.isArray(item.roles)||!item.roles.length||new Set(item.roles).size!==item.roles.length||item.roles.some(role=>!['manuscript','chapter','response','review','template','other'].includes(role))||item.root!==null&&item.root!==item.file&&!data.roots.includes(item.root))throw new Error('文件角色方案包含无效或越界文件。');
        if(item.root&&item.root!==item.file&&!facts[item.root]?.documentclass)throw new Error('所选编译入口不能独立编译。');
        seen.add(item.file);
    }
}
async function call(vscode, repo, operation, input, execute = run, storage, resetToken) {
    const cfg = vscode.workspace.getConfiguration('localLatex');
    const python = cfg.get('pythonPath') || require('./tools').discover(k => cfg.get(k)).found.pythonPath;
    if (!python) throw new Error('文件角色识别需要 Python 3.12+，请先配置本地工具。');
    return JSON.parse(await execute(python, ['-X', 'utf8', path.join(__dirname, 'document_roles.py'), '--project', repo, ...(storage ? ['--storage', storage] : []), ...(resetToken ? ['--reset-token',resetToken] : []), operation], repo,
        input === undefined ? undefined : JSON.stringify(input)));
}
function structuralText(text) {
    text = text.replace(/^% CODEX-(REVIEW-STATE|FILE-ROLES)-BEGIN\r?\n[\s\S]*?^% CODEX-\1-END\r?$/gm,
        match => match.startsWith('% CODEX-FILE-ROLES-') ? match : '');
    return (text.match(/^% CODEX-FILE-ROLES-BEGIN\r?\n[\s\S]*?^% CODEX-FILE-ROLES-END\r?$/gm) || []).join('\n') + '\n' +
        (text.match(/\\(?:documentclass\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}|(?:input|include|subfile)\s*(?:\{[^{}]*\}|[^\s{}%]+)|(?:subimport|import)\s*\{[^{}]*\}\s*\{[^{}]*\})|^\s*%\s*!\s*TeX\s+root\s*=.*$/gmi) || []).join('\n');
}
async function confirmedRoot(vscode, repo, file, execute = run, storage) {
    const data = await call(vscode, repo, 'scan', undefined, execute, storage);
    if (data.status === 'changed') throw new Error('文件或编译关系已变化，请先执行“识别／确认论文文件角色”，未猜测 PDF 入口。');
    if (data.status !== 'confirmed') return;
    const entry = data.files.find(item => item.file === path.relative(repo, file).split(path.sep).join('/'));
    if (!entry?.root) throw new Error('该文件尚未指定编译入口；请在文件角色确认中选择，不会自动改编另一份文档。');
    return path.join(repo, entry.root);
}
function activate(context, vscode = require('vscode'), execute = run) {
    const observed = new Map(), notifications = new Map(), pending = new Set();
    let chain = Promise.resolve(), prompting = false;
    const trusted = () => vscode.workspace.isTrusted;
    async function scan(repo) {
        return call(vscode, repo, 'scan', undefined, execute, context.globalStorageUri?.fsPath);
    }
    function clean(repo) {
        for (const doc of vscode.workspace.textDocuments) if (doc.isDirty && doc.uri.scheme === 'file'
            && require('./tools').samePath(vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath || '', repo)
            && path.extname(doc.uri.fsPath).toLowerCase() === '.tex')
            throw new Error('请先保存项目内的 TeX 编辑，再确认文件角色；未覆盖任何内容。');
    }
    async function confirm(repo, requestedPlan, persistConfirmed) {
        if (!trusted()) throw new Error('请先信任该本地论文文件夹。');
        if (prompting) return;
        prompting = true;
        try {
            clean(repo);
            const data = await scan(repo);
            if (!data.structure.length) return;
            const migrate = data.authority === 'legacy';
            let selections;
            if(requestedPlan){
                if(!Array.isArray(requestedPlan.files)||requestedPlan.previous_owner!==data.owner||requestedPlan.revision!==data.revision||!isDeepStrictEqual(requestedPlan.structure,data.structure)||!isDeepStrictEqual(requestedPlan.previous_files,data.files))
                    throw new Error('文件角色预览已过期或不完整；请重新读取后确认。');
                validateEntries(data,requestedPlan.files);
                const action = migrate ? '迁移并保存' : '确认保存';
                const plan = requestedPlan.files.map(item=>`${item.file}：${item.roles.join('、')}；编译入口 ${item.root||'不编译'}`).join('\n');
                const answer=await vscode.window.showWarningMessage(`${migrate ? migrationNotice+'\n' : ''}请确认将论文文件角色保存为以下内容：\n项目：${repo}\n${plan}`,{modal:true},action);
                if(answer!==action)return {status:'cancelled',saved:false};
                selections=Object.fromEntries(Object.keys(PRIMARY).map(role=>[role,requestedPlan.files.filter(item=>item.roles.includes(role)).map(({file,root})=>({file,root}))]));
            } else {
                const panel = vscode.window.createWebviewPanel('texscholarFileRoles', '论文文件角色', vscode.ViewColumn.One, {enableScripts:true});
                const selection = new Promise(resolve => {
                    panel.onDidDispose(() => resolve());
                    panel.webview.onDidReceiveMessage(message => {
                        if (message?.type === 'save') {resolve(message.selections);panel.dispose();}
                        if (message?.type === 'cancel') panel.dispose();
                    });
                });
                panel.webview.html = rolePage(data);
                selections = await selection;
            }
            if (!selections) return;
            const entries = selectedEntries(data, selections);
            const ownerChoice = {file:data.owner || entries.find(e => e.roles.includes('manuscript'))?.file || entries[0].file};
            if(requestedPlan&&requestedPlan.owner!==ownerChoice.file)throw new Error('角色确认中的拥有文件与已选正文不一致；未保存。');
            clean(repo);
            const owner = path.join(repo, ownerChoice.file), raw = await fs.readFile(owner);
            const owner_sha256=crypto.createHash('sha256').update(raw).digest('hex');
            if(requestedPlan&&owner_sha256!==requestedPlan.owner_sha256)throw new Error('确认期间拥有文件已变化；请重新读取，未保存角色。');
            const spec={owner:ownerChoice.file,previous_owner:data.owner,previous_files:data.files,owner_sha256,structure:data.structure,files:entries,revision:data.revision};
            if (requestedPlan && !isDeepStrictEqual(spec,requestedPlan)) throw new Error('确认后的角色方案与预览不一致；未保存。');
            if (migrate) spec.migrate_legacy = true;
            const result = persistConfirmed ? await persistConfirmed(spec) : await call(vscode, repo, 'save', spec, execute, context.globalStorageUri?.fsPath);
            notifications.delete(repo);
            vscode.window.showInformationMessage('论文文件角色已保存。');
            return result;
        } finally {prompting = false;}
    }
    async function inspect(repo) {
        const data = await scan(repo);
        if (!data.structure.length) return;
        if (data.status === 'confirmed') {notifications.delete(repo); return;}
        const key = JSON.stringify([data.owner, data.status, data.structure]);
        if (notifications.get(repo) === key) return;
        notifications.set(repo, key);
        const message = data.status === 'changed' ? 'TeXScholar：文件角色登记有变化，需要重新确认：' + data.changes.join('、')
            : 'TeXScholar：已自动识别 TeX 文件用途与编译关系，请首次确认。不会仅凭文件名猜定正文或回复信。';
        // Nonblocking activation; dismissing never writes or counts as confirmation.
        vscode.window.showInformationMessage(message, '确认文件角色', '稍后').then(choice => {
            if (choice === '确认文件角色') return confirm(repo);
        }).catch(error => vscode.window.showErrorMessage(error.message));
    }
    const request = repo => {
        pending.add(repo);
        const work = chain.then(async () => {
            while (pending.size && trusted()) {const next = pending.values().next().value; pending.delete(next); await inspect(next);}
        });
        chain = work.catch(error => {vscode.window.showErrorMessage('文件角色识别未完成：' + error.message);});
        return chain;
    };
    async function initialize() {
        if (!trusted()) return;
        for (const folder of vscode.workspace.workspaceFolders || []) {
            if (folder.uri.scheme !== 'file') continue;
            const files = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*.tex'), EXCLUDE);
            if (!files.length) continue;
            for (const file of files) observed.set(file.fsPath, structuralText(await fs.readFile(file.fsPath, 'utf8')));
            await request(folder.uri.fsPath);
        }
    }
    const changed = async (file, force = false) => {
        if (!trusted() || file.scheme !== 'file') return;
        const folder = vscode.workspace.getWorkspaceFolder(file);
        if (!folder || /(?:^|[\\/])(?:\.codex-review|\.latex-build|node_modules|clean_dir|\.git)(?:[\\/]|$)/.test(path.relative(folder.uri.fsPath, file.fsPath))) return;
        let value;
        try {value = structuralText(await fs.readFile(file.fsPath, 'utf8'));}
        catch (error) {if (error.code !== 'ENOENT') throw error;}
        const before = observed.get(file.fsPath); observed.set(file.fsPath, value);
        if (force || before !== value) await request(folder.uri.fsPath);
    };
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.tex');
    const handle = (file, force) => changed(file, force).catch(error => vscode.window.showErrorMessage(error.message));
    context.subscriptions.push(watcher, watcher.onDidChange(file => handle(file, false)), watcher.onDidCreate(file => handle(file, true)), watcher.onDidDelete(file => handle(file, true)),
        vscode.workspace.onDidChangeWorkspaceFolders(() => initialize().catch(error => vscode.window.showErrorMessage(error.message))),
        vscode.commands.registerCommand('localLatex.confirmFileRoles', async (requested, resetToken) => {
            const folders = (vscode.workspace.workspaceFolders || []).filter(f => f.uri.scheme === 'file');
            const folder = requested ? folders.find(f => require('./tools').samePath(f.uri.fsPath, requested)) : folders.length === 1 ? folders[0] : await vscode.window.showWorkspaceFolderPick({placeHolder: '选择要识别文件角色的论文项目'});
            if (folder) try {return await confirm(folder.uri.fsPath,undefined,resetToken ? spec=>call(vscode,folder.uri.fsPath,'save',spec,execute,context.globalStorageUri?.fsPath,resetToken) : undefined);} catch (error) {vscode.window.showErrorMessage(error.message);}
        }));
    require('./plugin_control').registerRoles(context,(root,spec)=>confirm(root,spec));
    return {ready: initialize().catch(error => vscode.window.showErrorMessage('文件角色识别未完成：' + error.message)), confirm,
        whenIdle: () => chain};
}
module.exports = {activate, confirmedRoot, structuralText, call, LABELS, rolePage, selectedEntries};
