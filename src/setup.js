'use strict';
const tools = require('./tools');
const path = require('node:path');
const preset = require('./writing-presets.json');
const RECOMMENDED = [
    ['james-yu.latex-workshop', 'LaTeX 编译、PDF 与双向跳转'],
    ['tecosaur.latex-utilities', '表格／图片转换粘贴'],
    ['usernamehw.errorlens', '行内诊断'],
    ['Gruntfuggly.todo-tree', '注释导航'],
    ['qmvis.latex-suite-vscode', '数学输入与矩阵快捷操作'], ['yfzhao.ultra-math-preview', '连续公式预览'],
    ['intellsmi.comment-translate', '可选悬浮翻译（服务可能发送所选文字到外部供应商）'],
    ['cyndigan.latex-visual-editor', '可选可视化编辑'], ['MS-CEINTL.vscode-language-pack-zh-hans', '可选界面汉化']
];
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function merge(current, incoming) {
    if (Array.isArray(current) && Array.isArray(incoming)) return [...current, ...incoming.filter(x => !current.some(y => equal(x, y)))];
    if (current && incoming && typeof current === 'object' && typeof incoming === 'object' && !Array.isArray(current) && !Array.isArray(incoming)) {
        const result = {...current};
        for (const [key, value] of Object.entries(incoming)) result[key] = key in result ? merge(result[key], value) : value;
        return result;
    }
    return current === undefined ? incoming : current;
}
function overlay(current, incoming, uniqueNames = false) {
    if (Array.isArray(current) && Array.isArray(incoming)) {
        let result = [...current];
        for (const item of incoming) {
            const index = item?.name ? result.findIndex(x => x?.name === item.name) : -1;
            if (index >= 0) {
                result[index] = item;
                if (uniqueNames) result = result.filter((x, i) => i <= index || x?.name !== item.name);
            }
            else if (!result.some(x => equal(x, item))) result.push(item);
        }
        return result;
    }
    if (current && incoming && typeof current === 'object' && typeof incoming === 'object' && !Array.isArray(current) && !Array.isArray(incoming)) {
        const result = {...current};
        for (const [key, value] of Object.entries(incoming)) result[key] = overlay(result[key], value);
        return result;
    }
    return incoming;
}
function bindings(found, extensionSource = __dirname) {
    const pdf = found.latexmkPath || 'latexmk';
    const rows = Object.entries(found).filter(([key]) => !['synctexPath', 'chktexPath', 'texcountPath'].includes(key))
        .map(([key, value]) => ({key: 'localLatex.' + key, value}));
    for (const [tool, key] of [['ripgrepPath', 'todo-tree.ripgrep.ripgrep'], ['synctexPath', 'latex-workshop.synctex.path'],
        ['texcountPath', 'latex-workshop.texcount.path'], ['texcountPath', 'latex-utilities.countWord.path']])
        if (found[tool]) rows.push({key, value: found[tool]});
    rows.push({key: 'latex-workshop.latex.tools', value: [{name: 'local-paper-pdf', command: found.pythonPath || 'python',
        args: ['-X', 'utf8', path.join(extensionSource, 'review_excerpts.py'), '--latexmk', pdf, '--document', '%DOC%', '--',
            '-pdf', '-synctex=1', '-interaction=nonstopmode', '-file-line-error', '-outdir=%OUTDIR%', '%DOC%'],
        env: {LC_ALL: 'C', LC_CTYPE: 'C', LANG: 'C', ...(found.latexmkPath ? {PATH: tools.environment().PATH || tools.environment().Path} : {})}}]},
    {key: 'latex-workshop.latex.recipes', value: [{name: 'Local LaTeX: pdfLaTeX + BibTeX', tools: ['local-paper-pdf']}]});
    return rows;
}
async function configureChktex(vscode, context, found) {
    if (!found.pythonPath) return;
    const cfg = vscode.workspace.getConfiguration();
    const pathKey = 'latex-workshop.linting.chktex.exec.path', argsKey = 'latex-workshop.linting.chktex.exec.args';
    const saved = {...context.globalState.get('writingSettings', {})};
    let command = cfg.get(pathKey, found.chktexPath || 'chktex'), args = cfg.get(argsKey, []);
    if (args[0] === '-X' && args[1] === 'utf8' && path.basename(args[2] || '') === 'chktex_filter.py'
        && args[3] === '--chktex' && args[5] === '--') {
        if (!saved[':' + argsKey] || !equal(args, saved[':' + argsKey].applied))
            throw new Error('ChkTeX 适配器参数与插件记录不一致；保留现有配置，请核对后再调整。');
        command = args[4]; args = args.slice(6);
    }
    if (command === 'chktex' && found.chktexPath) command = found.chktexPath;
    const incoming = [
        {key: argsKey, value: ['-X', 'utf8', path.join(__dirname, 'chktex_filter.py'), '--chktex', command, '--', ...args]},
        {key: pathKey, value: found.pythonPath}
    ];
    for (const row of incoming) {
        const own = cfg.inspect(row.key).globalValue;
        const id = ':' + row.key;
        if (equal(own, row.value)) {
            if (!saved[id]) {
                saved[id] = {key: row.key, hadValue: own !== undefined, before: own, applied: row.value};
                await context.globalState.update('writingSettings', saved);
            }
            continue;
        }
        const prior = saved[id] || {key: row.key, hadValue: own !== undefined, before: own};
        // Command and argument lists must be replaced exactly, not array-merged.
        await cfg.update(row.key, row.value, vscode.ConfigurationTarget.Global, false);
        saved[id] = {...prior, applied: row.value};
        await context.globalState.update('writingSettings', saved);
    }
}
async function apply(vscode, context, rows, force = false) {
    const saved = {...context.globalState.get('writingSettings', {})}, result = {applied: [], conflicts: [], unavailable: []};
    for (const row of rows) {
        const scope = row.language ? {languageId: row.language} : undefined;
        const cfg = vscode.workspace.getConfiguration(undefined, scope), info = cfg.inspect(row.key);
        if (!info || info.defaultValue === undefined && info.defaultLanguageValue === undefined) {result.unavailable.push(row.key); continue;}
        const id = (row.language || '') + ':' + row.key;
        const own = row.language ? info.globalLanguageValue : info.globalValue;
        const named = ['latex-workshop.latex.tools', 'latex-workshop.latex.recipes'].includes(row.key) && Array.isArray(own) && Array.isArray(row.value);
        const namedConflict = named && row.value.some(item => item.name && own.some(existing => existing.name === item.name && !equal(existing, item)));
        const merged = named ? [...own, ...row.value.filter(item => !own.some(existing => item.name && existing.name === item.name || equal(existing, item)))] : merge(own, row.value);
        // Augment maps/lists without overwriting author-owned scalar choices.
        const formerPDF = row.key === 'workbench.editorAssociations' && row.value['*.pdf'] === 'texscholar.pdf';
        if (formerPDF) {
            for (const pattern of Object.keys(row.value)) {
                if (own?.[pattern] === 'latex-workshop-pdf-hook') merged[pattern] = row.value[pattern];
            }
        }
        const owned = saved[id] && equal(own, saved[id].applied) ||
            row.key === 'latex-workshop.synctex.afterBuild.enabled' && own === true && row.value === false && !saved[id];
        const value = force || owned ? overlay(own, row.value, named) : merged;
        if (!force && !owned && namedConflict) result.conflicts.push(row.key);
        if (!force && !owned && own !== undefined && !equal(merged, row.value) && equal(own, merged) && !equal(own, row.value)) {
            if (!result.conflicts.includes(row.key)) result.conflicts.push(row.key);
            continue;
        }
        if (equal(own, value)) continue;
        const prior = saved[id] || {key: row.key, language: row.language, hadValue: own !== undefined, before: own};
        await cfg.update(row.key, value, vscode.ConfigurationTarget.Global, !!row.language);
        saved[id] = {...prior, applied: value};
        // Persist each completed change, so a partial setup remains recoverable.
        await context.globalState.update('writingSettings', saved);
        result.applied.push(row.key);
    }
    return result;
}
async function restore(vscode, context) {
    const saved = {...context.globalState.get('writingSettings', {})}, result = {restored: [], changed: []};
    const chktexKeys = ['latex-workshop.linting.chktex.exec.path', 'latex-workshop.linting.chktex.exec.args'];
    const coupled = chktexKeys.map(key => saved[':' + key]);
    const cfg = vscode.workspace.getConfiguration();
    const keepChktex = coupled.every(Boolean) && coupled.some(row => !equal(cfg.inspect(row.key)?.globalValue, row.applied));
    for (const [id, row] of Object.entries(saved)) {
        if (keepChktex && chktexKeys.includes(row.key)) {result.changed.push(row.key); continue;}
        const cfg = vscode.workspace.getConfiguration(undefined, row.language ? {languageId: row.language} : undefined);
        const info = cfg.inspect(row.key);
        if (!info) {result.changed.push(row.key); continue;}
        const current = row.language ? info.globalLanguageValue : info.globalValue;
        if (!equal(current, row.applied)) {result.changed.push(row.key); continue;}
        await cfg.update(row.key, row.hadValue ? row.before : undefined, vscode.ConfigurationTarget.Global, !!row.language);
        delete saved[id];
        await context.globalState.update('writingSettings', saved);
        result.restored.push(row.key);
    }
    return result;
}
async function activate(context, vscode = require('vscode')) {
    const output = vscode.window.createOutputChannel('本地论文写作：配置与环境');
    context.subscriptions.push(output);
    let discovered, running = Promise.resolve();
    const savedSettings = {...context.globalState.get('writingSettings', {})};
    const savedCount = Object.keys(savedSettings).length;
    for (const [id, row] of Object.entries(savedSettings)) if (row.key.startsWith('ltex.') || row.key.startsWith('bookmarks.') || row.key === 'errorLens.excludeBySource' && Array.isArray(row.applied) && row.applied.every(x => ['LTeX','ltex','LTeX+'].includes(x))) delete savedSettings[id];
    if (Object.keys(savedSettings).length !== savedCount) await context.globalState.update('writingSettings', savedSettings);
    async function setup(full = false, force = false) {
        if (!vscode.workspace.isTrusted) return;
        output.appendLine('检测本机工具位置。');
        const cfg = vscode.workspace.getConfiguration('localLatex');
        discovered = tools.discover(key => cfg.get(key));
        tools.configureEnvironment(discovered.found);
        output.appendLine('合并写作配置白名单。');
        const rows = [...preset.settings.filter(row => full || !row.optional), ...bindings(discovered.found)];
        const result = await apply(vscode, context, rows, force);
        await configureChktex(vscode, context, discovered.found);
        output.appendLine(`配置完成：应用 ${result.applied.length} 项；保留已有选择 ${result.conflicts.length} 项；依赖尚未注册 ${result.unavailable.length} 项。`);
        if (result.conflicts.length) output.appendLine('保留的配置项：' + result.conflicts.join('、'));
        if (discovered.missing.length) output.appendLine('未发现工具：' + discovered.missing.join('、'));
        return result;
    }
    let setupReady=Promise.resolve();
    const serializeSetup=action=>{
        const next=setupReady.catch(()=>{}).then(action);
        setupReady=next;
        return next;
    };
    require('./plugin_control').registerSetup(context, async (_root, operation, hasAuthority) => {
        await running;
        if(!vscode.workspace.isTrusted)throw new Error('请先信任本地 LaTeX 工作区。');
        const {method}=operation;
        if (method==='environment') {
            discovered=tools.discover(key=>vscode.workspace.getConfiguration('localLatex').get(key));
            tools.configureEnvironment(discovered.found);
            const python_version=discovered.found.pythonPath ? await tools.version(discovered.found.pythonPath) : null;
            if(!hasAuthority())throw new Error('环境检查已完成，但宿主资格变化；请重新读取。');
            return {status:'completed',method,platform:process.platform,tools:discovered,python_version};
        }
        if (method==='install_extensions') {
            if(!Array.isArray(operation.ids)||!operation.ids.length||new Set(operation.ids).size!==operation.ids.length||operation.ids.some(id=>!RECOMMENDED.some(([known])=>known===id)))
                throw new Error('请提供不重复且来自插件推荐列表的扩展 ID。');
            const already_installed=operation.ids.filter(id=>!!vscode.extensions.getExtension(id));
            const requested=operation.ids.filter(id=>!already_installed.includes(id));
            if(!requested.length)return {status:'completed',method,installed:already_installed,requested:[]};
            const answer=await vscode.window.showWarningMessage(`请确认安装这些推荐扩展：\n${requested.join('\n')}`,{modal:true},'确认安装');
            if(answer!=='确认安装')return {status:'cancelled',method,installed:already_installed,requested};
            const install_commands_returned=[];
            for(const id of requested){
                if(!hasAuthority())throw new Error('审核宿主资格已变化；尚未请求安装剩余扩展。');
                await vscode.commands.executeCommand('workbench.extensions.installExtension',id);
                install_commands_returned.push(id);
            }
            const installed=operation.ids.filter(id=>!!vscode.extensions.getExtension(id));
            return {status:installed.length===operation.ids.length?'completed':'command_returned',method,installed,install_commands_returned,
                pending:operation.ids.filter(id=>!installed.includes(id)),message:installed.length===operation.ids.length?'所选扩展现已安装。':'安装命令已返回但部分扩展尚不可见；请稍后调用 inspect_editor_environment 核对。'};
        }
        if(!['apply','restore','refresh_latexmk'].includes(method))throw new Error('未知写作配置操作。');
        if(method==='apply'&&typeof operation.full!=='boolean')throw new Error('apply 必须明确 full 选项。');
        if(method==='apply'&&typeof operation.force!=='boolean')throw new Error('apply 必须明确 force 选项。');
        if((vscode.workspace.textDocuments||[]).some(doc=>doc.isDirty&&(/(?:^|[\\/])\.vscode[\\/]settings\.json$/i.test(doc.uri.fsPath)||doc.uri.fsPath.toLowerCase().endsWith('.code-workspace'))))
            throw new Error('存在未保存的 VS Code 设置编辑；先保存并重新读取后再管理写作配置。');
        const description=method==='restore'?'恢复插件此前应用且用户未修改的配置':method==='refresh_latexmk'?'刷新插件拥有的 LaTeX Workshop 编译工具与配方':'应用插件内置写作配置';
        const answer=await vscode.window.showWarningMessage(`${description}。用户自行选择或后来修改的配置会按现有规则保留。${method==='apply'&&operation.force?' 本次明确替换插件白名单内的冲突项。':''}`,{modal:true},'确认执行');
        if(answer!=='确认执行')return {status:'cancelled',method};
        if(!hasAuthority())throw new Error('审核宿主资格已失效；写作配置未更改。');
        const result=await serializeSetup(async()=>{
            if(!hasAuthority())throw new Error('配置操作排队期间宿主资格已变化；未更改设置。');
            if(method==='restore')return restore(vscode,context);
            if(method==='refresh_latexmk'){
                discovered=tools.discover(key=>vscode.workspace.getConfiguration('localLatex').get(key));
                tools.configureEnvironment(discovered.found);
                const saved=context.globalState.get('writingSettings',{});
                if(!saved[':latex-workshop.latex.tools']&&!saved[':latex-workshop.latex.recipes'])return {status:'no_owned_recipe',method,message:'没有插件登记的 LaTeX Workshop 编译工具；未改写用户配置。'};
                return apply(vscode,context,bindings(discovered.found).filter(row=>['latex-workshop.latex.tools','latex-workshop.latex.recipes'].includes(row.key)));
            }
            return setup(operation.full,operation.force);
        });
        if(!hasAuthority())throw new Error('配置操作已返回，但宿主资格变化；请重新读取实际配置。');
        return {status:'completed',method,result};
    });
    const command = (name, action) => context.subscriptions.push(vscode.commands.registerCommand(name, async () => {
        try {await running; return await action();} catch (error) {vscode.window.showErrorMessage(error.message);}
    }));
    command('localLatex.setupWriting', async () => {
        const choice = await vscode.window.showQuickPick([
            {label: '完整导入（合并并保留已有选择）', full: true},
            {label: '仅补齐 LaTeX 专用设置', full: false},
            {label: '使用论文预设替换冲突项', full: true, force: true}
        ], {placeHolder: '只处理插件内置白名单，不复制其他个人配置；完整导入含 PDF 关联、诊断与注释导航'});
        if (!choice) return;
        if (choice.force && await vscode.window.showWarningMessage('将替换白名单内的现有配置，原值可由本插件恢复；不会改论文、Typst 或登录信息。', {modal: true}, '应用预设') !== '应用预设') return;
        const result = await setup(choice.full, choice.force);
        output.show(true);
        vscode.window.showInformationMessage(`已应用 ${result.applied.length} 项，保留 ${result.conflicts.length} 项已有选择。`);
    });
    command('localLatex.restoreWriting', async () => {
        const result = await restore(vscode, context);
        vscode.window.showInformationMessage(`已恢复 ${result.restored.length} 项；${result.changed.length} 项后来有变化或依赖不可用，未覆盖。快捷键与代码片段随插件停用而停止提供。`);
    });
    command('localLatex.checkEnvironment', async () => {
        discovered = tools.discover(key => vscode.workspace.getConfiguration('localLatex').get(key));
        tools.configureEnvironment(discovered.found);
        output.appendLine(`平台：${process.platform} / ${process.arch}；macOS 尚未经实机验证。`);
        for (const [key, file] of Object.entries(discovered.found)) {
            if (!file) {output.appendLine(`${key}：未找到`); continue;}
            if (key === 'pythonPath') {
                const value = await tools.version(file);
                const match = /Python (\d+)\.(\d+)/.exec(value);
                output.appendLine(`${key}：${file}；${value}`);
                if (!match || +match[1] !== 3 || +match[2] < 12) throw new Error('审核后端需要 Python 3.12 或更新的 Python 3，请在设置中选择解释器。');
            } else output.appendLine(`${key}：${file}`);
        }
        output.appendLine('TeX 发行版和 GitHub 登录由各自工具管理；本命令不安装软件、不登录、不编译、不操作 Git。');
        output.show(true);
    });
    command('localLatex.chooseTool', async () => {
        const keys = {texFmtPath:'整理 LaTeX 缩进 · tex-fmt', gitPath:'版本备份 · Git', pythonPath:'本地协作与审核 · Python',
            checkcitesPath:'检查未引用文献 · checkcites', latexdiffPath:'生成差异文档 · latexdiff',
            latexmkPath:'编译 LaTeX · latexmk', ghPath:'核对私有仓库 · GitHub CLI', ripgrepPath:'搜索写作标记 · ripgrep'};
        const cfg = vscode.workspace.getConfiguration('localLatex');
        const found = tools.discover(key => cfg.get(key)).found;
        const picked = await vscode.window.showQuickPick(Object.entries(keys).map(([key,label]) => {
            const info = cfg.inspect(key);
            const scope = info.workspaceFolderValue !== undefined ? '文件夹' : info.workspaceValue !== undefined ? '工作区' : info.globalValue !== undefined ? '用户' : '默认';
            return {label, description:String(cfg.get(key)), detail:`${key}；来源：${scope}；${found[key] ? '已找到 ' + found[key] : '未找到当前配置'}`, key};
        }), {title:'选择要修改的工具'});
        if (!picked) return;
        const detected = tools.findExecutable(tools.TOOLS[picked.key], tools.searchDirectories());
        const choices = [
            ...(detected ? [{label:'使用检测到的工具', description:detected, value:detected}] : []),
            {label:'选择可执行文件', action:'file'}, {label:'自定义命令或路径', action:'custom'},
            {label:'重置某一层设置', action:'reset'}
        ];
        const choice = await vscode.window.showQuickPick(choices, {title:picked.label, placeHolder:'只显示已检测到的候选；取消不更改设置'});
        if (!choice) return;
        let value = choice.value;
        if (choice.action === 'file') value = (await vscode.window.showOpenDialog({canSelectFiles:true, canSelectFolders:false, canSelectMany:false, openLabel:'选择工具'}))?.[0]?.fsPath;
        if (choice.action === 'custom') value = await vscode.window.showInputBox({title:'自定义命令或路径', value:String(cfg.get(picked.key)), validateInput:v => v.trim() ? undefined : '请输入命令或路径。'});
        if (choice.action !== 'reset' && !value) return;
        if (value) value = value.trim();
        const executable = value && tools.findExecutable([value], tools.searchDirectories());
        if (choice.action !== 'reset' && !executable) throw new Error('未找到所选工具；原配置未更改。');
        if (picked.key === 'pythonPath' && executable) {
            const match = /Python (\d+)\.(\d+)/.exec(await tools.version(executable));
            if (!match || +match[1] !== 3 || +match[2] < 12) throw new Error('连接需要 Python 3.12 或更新版本；原配置未更改。');
        }
        const scopes = [{label:'用户', description:'机器级工具设置，不从论文项目加载可执行路径', target:vscode.ConfigurationTarget.Global}];
        const scope = await vscode.window.showQuickPick(scopes, {title:'确认保存范围', placeHolder:'工具路径仅能保存为受信任的机器级设置'});
        if (!scope) return;
        if (choice.action === 'reset' && await vscode.window.showWarningMessage(`重置${scope.label}设置中的 ${picked.key}？其他作用域不变。`, {modal:true}, '重置') !== '重置') return;
        await cfg.update(picked.key, value, scope.target, false);
        const refreshed = tools.discover(key => cfg.get(key)).found;
        tools.configureEnvironment(refreshed);
        if (picked.key === 'latexmkPath' && context.globalState.get('writingSettings', {})[':latex-workshop.latex.tools']) {
            await apply(vscode, context, bindings(refreshed).filter(row => row.key === 'latex-workshop.latex.tools'));
        }
        vscode.window.showInformationMessage(`${picked.label} 已保存到${scope.label}设置。`);
    });
    command('localLatex.installRecommended', async () => {
        const options = RECOMMENDED.filter(([id]) => !vscode.extensions.getExtension(id)).map(([id, description]) => ({label: id, description, picked: id === 'james-yu.latex-workshop'}));
        const selected = await vscode.window.showQuickPick(options, {canPickMany: true, placeHolder: '安装所选官方市场扩展；不修改第三方扩展文件、不安装系统工具'});
        for (const item of selected || []) await vscode.commands.executeCommand('workbench.extensions.installExtension', item.label);
    });
    async function autoSetup() {
        if (!vscode.workspace.isTrusted || !vscode.workspace.workspaceFolders?.length) return;
        let profile = vscode.workspace.getConfiguration('localLatex').get('configurationProfile', 'full');
        if (profile === 'off') return;
        output.appendLine('检测工作区内的真实 .tex 文件。');
        if (!(await vscode.workspace.findFiles('**/*.tex', '**/{.git,.codex-review,.latex-build,node_modules,clean_dir}/**', 1)).length) return;
        profile = vscode.workspace.getConfiguration('localLatex').get('configurationProfile', 'full');
        if (profile === 'off') return;
        await setup(profile === 'full');
    }
    running = autoSetup().catch(error => {vscode.window.showErrorMessage('写作配置未全部应用：' + error.message);});
    const schedule = () => {
        running = running.then(autoSetup).catch(error => {vscode.window.showErrorMessage(error.message);});
        return running;
    };
    context.subscriptions.push(vscode.extensions.onDidChange(schedule), vscode.workspace.onDidChangeWorkspaceFolders(schedule),
        vscode.workspace.onDidChangeConfiguration(event => {if (event.affectsConfiguration('localLatex.configurationProfile')) return schedule();}));
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.tex');
    context.subscriptions.push(watcher, watcher.onDidCreate(file => {
        if (file.scheme === 'file' && !/(?:^|[\\/])(?:\.git|\.codex-review|\.latex-build|node_modules|clean_dir)(?:[\\/]|$)/.test(file.fsPath)) return schedule();
    }));
    await running;
    return {setup, output};
}
module.exports = {activate, apply, restore, merge, overlay, bindings, configureChktex, RECOMMENDED};
