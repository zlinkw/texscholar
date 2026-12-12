'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const preset = require('./writing-presets.json');
const metadata = require('../package.json');
const {bindings, RECOMMENDED} = require('./setup');
const EXCLUDE = '**/{.git,.codex-review,.latex-build,node_modules,clean_dir}/**';

async function buildPrompt() {
    const guide = await fs.readFile(path.join(__dirname, 'writing-guide.md'), 'utf8');
    const questions = await fs.readFile(path.join(__dirname, 'question-linking-guide.md'), 'utf8');
    const settings = [...preset.settings, ...bindings({}, '<TeXScholar extension>/src')];
    const pluginSettings = Object.fromEntries(Object.entries(metadata.contributes.configuration.properties)
        .filter(([key]) => key === 'localLatex.configurationProfile' || key.startsWith('localLatex.review') || key.startsWith('localLatex.translation'))
        .map(([key, value]) => [key, value.default]));
    return [
        '# 请配置 TeXScholar 本地科研写作，并读取插件任务级协作协议',
        '',
        '这是一项实际配置请求，不是让我反复手动安装技能的教程。请先读取当前电脑、已安装插件、全局 AGENTS 和相关 SKILL，再执行必要且获准的配置。不得仅口头承诺“已经记住”。',
        '适用于论文撰写、修改、回复信与作者审核。不要修改或安装全局 SKILL，不覆盖现有科学规则、安全规则和其他任务的技能；本次协作规则由插件内置资源维护。read_context 已返回当前协议时直接复用，不再重复读取 collaboration-guide.md、CLI --help 或 collaboration-contract。配置步骤仅用于本次安装／迁移；完成后日常改稿不重新执行。不得在论文项目新建 Markdown 管理文件。',
        '配置由插件按实际检测结果显示“已配置”或缺项，不使用人工确认标记。也不能保证任意新聊天自动获得协议；新会话使用插件“AI 论文助手”，将目标、三方案规则及必要配置合为一份说明。',
        '插件以 VSIX 安装，MCP 是内置本地通信入口，不是另一个产品。通过“AI 论文助手”自动核对插件专属 MCP 连接，旧连接首次迁移或工具协议变化时重新连接 texscholar，兼容更新在 VS Code 加载插件时生效。论文任务先调用 read_context，使用 read_file_roles 读取角色；首次或结构变化请作者用“识别／确认论文文件角色”确认，随后 propose_options/rework_options；AI 可直接读取 read_feedback 获取完整原文、备选和准确选区，不必依赖请求快照。元数据关联走 link_questions。默认由作者审核，保留 request_review_decision 交互确认。仅当作者在本任务、本论文、本批次明确指定接收或委托判断并接收，才按 get_instructions 的授权接收流程读取真实候选并用 accept_options 执行，无需逐项弹窗。普通写作、检查、资料和附件均不授权接收。Git 沿原有授权入口操作。由同一入口准备带协议的首条消息，作者自行发送，不必另复制规则。不得修改其他 MCP、模型、代理或凭据。',
        '',
        '## 新电脑迁移与配置范围（1～40）',
        '以下为可迁移行为，不含任何旧电脑绝对路径、完整 PATH、代理、凭据、账号、论文路径或 Git 远端。不得凭插件公开仓库地址创建或连接论文备份仓库。',
        '1. 使用本地 TinyTeX／TeX Live；原基线为 TeX Live 2026。核实新电脑可用版本和论文模板需求，不保证不同发行版或包版本的 PDF 完全一致。macOS 可复用 TinyTeX 或 MacTeX，不重复安装已有发行版。',
        '2. 安装／核对官方 LaTeX Workshop 与 TeXScholar。使用公开插件接口，不修改第三方扩展、VS Code 程序或内部数据库。',
        '3. 检测 latexmk、pdfLaTeX、BibTeX；由 latexmk 安排必要轮次和文献处理。确有 biblatex/Biber 或其他引擎项目时按真实源码配置，不强改成 BibTeX。',
        '4. 识别实际主文档、子文件和多个独立文档，不硬编码 main.tex；必要时设置真实的 TeX root 声明。',
        '5. Ctrl+S（Mac Cmd+S）保存并编译；Workshop 自身自动编译关闭，避免重复触发。普通 AI 改稿、保存批注不是编译授权或作者接收。',
        '6. 通用配方先由插件 review_excerpts.py 刷新单份外置摘录维护副本，再执行 latexmk -pdf -synctex=1 -interaction=nonstopmode -file-line-error，并传入实际主文件与输出目录。下方 <TeXScholar extension> 替换为当前安装目录，不沿用旧电脑位置。',
        '7. 每个主文件独立输出至 %DIR%/.latex-build/%DOCFILE%。',
        '8. 保留增量缓存，关闭自动清理和自动清理后重试；不能为排错擅自删除缓存。',
        '9. PDF 使用 TeXScholar 内置查看器，复用 LaTeX Workshop 的 PDF.js，默认复用浮动编辑器窗口。localLatex.pdf.openLocation 可改为 current。',
        '10. PDF 双击反向定位；源码右键或快捷键正向定位；启用 SyncTeX。',
        '11. 完整审核 PDF 使用官方浮动编辑器窗口双屏查看，共享工作区和 Workshop 实例，后续更新同一文件。固定审核页默认随预览方案和已保存的当前预览候选在后台更新，可关闭 followPreview。接收后自动更新已有 PDF 可独立关闭。点击底部论文评论只切换审核页，点击“定位 PDF”才跳到当前项。',
        '12. TeX 子进程设置 LC_ALL=C、LC_CTYPE=C、LANG=C；中文源码、JSON、日志和工具通信显式 UTF-8，不用 Windows ANSI/GBK 读写论文。',
        '13. LaTeX 编辑区约 110 列视觉换行，不把视觉折行写成源码换行。',
        '14. LaTeX 专用字号 16、行高 26、关闭缩略图、开启顶部固定章节提示；不覆盖其他语言或 Typst 的显示偏好。',
        '15. 手动 tex-fmt 整理缩进，使用 --stdin --nowrap --noconfig --tabsize 2；仅借用缩进，不改正文或句子行结构，不提交 Git。',
        '16. 关闭保存、输入和粘贴时的自动格式化。',
        '17. 新写或实质重写正文一句一行、段内不插空行；这是 AI 撰写规则，不能让格式化器机械拆句或全文件重排旧文本。',
        '18. 章节树跟随光标，显示章节／图表编号及图注，开启面包屑。章节树移动等原生布局由用户通过官方 UI 操作，不伪称能全部写入设置。',
        '19. 公式、引用和文献悬浮预览；引文补全支持标题、作者、年份、期刊与会议字段。',
        '20. 章节导航使用 LaTeX Workshop 结构树；Todo Tree 定位 TeX 写作规则、段落计划、TODO 等，保留科研注释。',
        '21. LaTeX Suite 提供分数、根号、求和、矩阵与括号跳出；关闭自动分数转换和自动括号放大。',
        '22. 使用内置图、子图、三线表、公式、回复信及贡献条目片段；不生成虚假的实验数值。',
        '23. 可选可视化编辑与源码切换，默认源码编辑，不依赖任何在线 Overleaf 服务。',
        '24. 文件树隐藏 .latex-build，搜索、补全与主文件识别排除生成物，辅助文件折叠归组。审核编译缓存由插件按文档轮换，保留当前成功版本和最近失败诊断，禁止把编译快照当历史备份或手动清空活动缓存。',
        '25. 保留 ChkTeX 正常正文检查；只通过插件适配器排除规范的机器状态注释块，不关闭项目检查、不修改第三方插件。',
        '26. 悬浮处理保留接受建议、接受全文此类建议、忽略本行警告、忽略全文此类警告；只接受有可靠修复的建议，不盲改模板宏。',
        '27. 英文语法与科研措辞由作者按需交给 AI 核对；不安装、恢复或启用常驻 Java 语言检查服务。',
        '28. Error Lens 展示 error/warning，600 ms 延迟、160 字符上限。',
        '29. 保存时更新 TeX 字数，保留手动字数统计及未引用文献检查。',
        '30. 可选英文转简体中文悬浮翻译，多行合并、最长 1000 字符；明确外部供应商可能接收文字，不自动上传论文。',
        '31. 使用官方简体中文语言包；语言切换或原生布局需用户重载／操作时明确告知。',
        '32. .tex 项目自动显示底部论文评论编号列表；点击编号直接切换唯一固定审核页，不生成源码内的旧原生批注框；无唯一审核状态时不擅自初始化论文；代码项目和纯 Typst 项目不触发。',
        '33. 一个固定论文审核标签页跨正文／回复信复用。原文一次，A/B/C 按推荐排序并排；正常字号、窄屏上下排列，可展开单方案。选中预览不是接收；接收具体方案后转下一项。精确划词批注与编辑在固定页完成；不声称获取原生评论卡片选区。',
        '34. 审核 PDF 默认排版修改稿，localLatex.reviewPDF.anchorText 可切换为 original。页边编号打开原文与方案对照侧栏，可直接保存批注或接收。',
        '35. AI 科研要求、段落逻辑和交接状态进入规范源码注释块；机器记录不得进入正文候选或 ChkTeX 正文检查。',
        '36. 返修上下文含编号、文件、原文、候选和精确选区；交接包含所选审核项的全部有效批注，选择 Agent 目标后自行发送，保存批注不自动启动 AI。',
        '37. Git 仅作成果备份；整理缩进不操作 Git；作者明确本批审完后只提交新接收成果，保护手动编辑和暂存选择。',
        '38. 论文远端须经项目授权并核实为私有 GitHub，正常推送、不强推、不改远端、不连带上传无关提交；推送成功才按工具引用核验清理完结缓存，失败不清理。未决候选、批注和运行 DATA 不上传。',
        '39. 通过 TeXScholar 配置白名单合并导入，保留明确用户选择。支持完整／仅 LaTeX／关闭自动导入及恢复；重复配方按语义去重，不删用户自定义配方和快捷键，不复制旧配置文件整体覆盖。',
        '40. 使用插件内置 Windows／Mac 快捷键，先核对现有冲突；不要再把同样绑定写入用户 keybindings.json。Mac Cmd／Option 适配不等于已有实机通过证据。',
        '',
        '## 实际迁移顺序与边界',
        '先检测系统、CPU 架构、VS Code、插件版本、已有 TeX、Python 3.12+、tex-fmt、Git、GitHub CLI、latexdiff、SyncTeX、ChkTeX、texcount、checkcites、ripgrep 及所需 Perl 依赖。复用已有安装；缺失部分从官方来源按当前机器安装。GUI 启动的 PATH 也须核对。不要让用户为每项重复手配，但系统安装或账号授权仍遵守当前助手权限。',
        '先运行插件的“检查本地写作环境与跨平台工具”，再按需“安装缺少的配套扩展”和“导入／重新应用论文写作配置”。机器可执行文件路径只保存在新电脑设置，不写入全局共享规则或论文源码。不同 TeX 版本、包和字体会影响版式，不能保证与旧机器逐像素一致。',
        '不为安装插件创建论文仓库、接收候选、迁移旧审核块或清理真实论文。新论文的本地／私有远端初始化另按项目授权：先识别源码、图表、模板、参考文献，再建立忽略规则，排除 .codex-review、.latex-build、运行缓存和临时审核预览。已跟踪的生成文件不能仅靠 .gitignore 修复，也不能擅自撤销暂存。',
        '只有需要验证新机器工具链时使用隔离最小样例核验正文、文献及 SyncTeX；不拿真实论文做安装测试。报告真实通过／失败和需要用户登录、重载或手动布局的部分。缺少权限、网络或 Mac 实机时如实说明，不假称已完成。',
        '审核颜色和布局只是插件的显示偏好，不能变成 AI 向正式 .tex 插入颜色宏、删除线或改写候选的指令。最终投稿标记遵循作者和期刊规则，与审核显示样式分开。',
        '卡片中文翻译默认开启，默认来源 Bing，可在 localLatex.translation.autoTranslate 关闭、在 localLatex.translation.provider 换源。仅对当前编辑区可见的待审卡片，后台逐项翻译原文、候选和关联问题，不预翻译整个项目、不自动重试或换源。关闭自动翻译后保留手动入口；译文可随时收起。数学和引用标记尽量还原。译文不写入正文、候选、审核状态或 Git，也不代表科学核验。关联原始问题默认展开，审核界面不展示重复图例，也不重复显示编号。',
        '',
        '## 配套扩展（按功能选择，缺失才安装）',
        ...RECOMMENDED.map(([id, purpose]) => '- ' + id + '：' + purpose),
        '',
        '## 通用配置白名单（按语言合并，含可选显示项）',
        '下方工具命令为可移植名称；实际执行时由插件检测本机位置。optional 为配套显示／辅助项，缺少扩展时不写未注册设置。已有用户选择优先，不能盲目覆盖。',
        JSON.stringify(settings, null, 2),
        '',
        '## 插件审核与显示默认值（可由用户修改）',
        JSON.stringify(pluginSettings, null, 2),
        '',
        '## 插件贡献的快捷键（勿重复写入用户配置）',
        JSON.stringify(metadata.contributes.keybindings, null, 2),
        '',
        '## 插件维护的任务级协作规则（不要修改全局 SKILL）',
        '以 read_context 返回的当前协议和 MCP 工具参数为准，不复制成本机绝对路径或旧版固定目录。按 writing_guidance 核对并修正实际候选后，单项用 propose_options/rework_options，多项用 submit_options 保存排序的 A/B/C。每个位置一个编号，成功后复用返回的 sha256/version，不重复全量读取或切换 CLI。',
        await fs.readFile(path.join(__dirname, 'collaboration-guide.md'), 'utf8'),
        guide,
        '',
        '## 原始审稿问题关联的精确接口与示例',
        questions
    ].join('\n');
}

const listeners = new Set();
let current = {ready: false, issues: ['正在检查配置']};
function subscribe(listener) {listeners.add(listener); return {dispose: () => listeners.delete(listener)};}
function status() {return current;}
async function inspectConfiguration(context, vscode) {
    const writingIssues = [], compileIssues = [], tools = require('./tools');
    const cfg = vscode.workspace.getConfiguration('localLatex');
    const found = tools.discover(key => cfg.get(key)).found;
    for (const [key, label] of [['pythonPath','Python 3.12+'],['latexmkPath','latexmk'],['latexdiffPath','latexdiff'],['synctexPath','SyncTeX']])
        if (!found[key]) (key === 'pythonPath' ? writingIssues : compileIssues).push('未找到 ' + label);
    const dirs = [...new Set([...Object.values(found).filter(Boolean).map(file => path.dirname(file)), ...tools.searchDirectories()])];
    for (const name of ['pdflatex', 'bibtex']) if (!tools.findExecutable([name], dirs)) compileIssues.push('未找到 ' + name);
    if (!vscode.extensions.getExtension('james-yu.latex-workshop')) compileIssues.push('未安装 LaTeX Workshop');
    if (!(await vscode.commands.getCommands(true)).includes('chatgpt.addFileToThread')) writingIssues.push('Codex 输入区接口不可用');
    if (found.pythonPath) {
        try {
            const version = await tools.version(found.pythonPath);
            const match = /Python (\d+)\.(\d+)/.exec(version);
            if (!match || +match[1] !== 3 || +match[2] < 12) writingIssues.push('Python 版本需要 3.12+');
            else {
                const home = process.env.CODEX_HOME || path.join(require('node:os').homedir(), '.codex');
                const launcher = path.join(context.globalStorageUri.fsPath, 'texscholar-mcp.py');
                const result = JSON.parse(await require('./backup').run(found.pythonPath, ['-X','utf8',path.join(__dirname,'mcp_config.py'),'--home',home,'--launcher',launcher,'--python',found.pythonPath,'--check'], context.globalStorageUri.fsPath));
                if (!result.connected) writingIssues.push(result.reason);
                const id = context.workspaceState.get('mcpWorkspaceId');
                if (!id) writingIssues.push('当前项目尚未登记 MCP');
                else {
                    const registration = JSON.parse(await fs.readFile(path.join(context.globalStorageUri.fsPath,'mcp-workspaces',id+'.json'),'utf8'));
                    const roots = [];
                    for (const folder of vscode.workspace.workspaceFolders || []) if (folder.uri.scheme === 'file' && (await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*.tex'), EXCLUDE, 1)).length) roots.push(folder.uri.fsPath);
                    if (!roots.every(root => registration.roots.some(saved => tools.samePath(saved, root)))) writingIssues.push('MCP 项目登记未更新');
                    await fs.access(launcher);
                }
            }
        } catch (error) {writingIssues.push('MCP／Python 检查失败：' + error.message);}
    }
    let mcpRuntime;
    if (context.globalStorageUri) {
        try {
            mcpRuntime = await require('./mcp_version').inspect(context.globalStorageUri.fsPath);
            if (mcpRuntime.state === 'mismatch') writingIssues.push(mcpRuntime.reconnect ? mcpRuntime.reason :
                `活动 MCP ${mcpRuntime.actual} 与插件 ${mcpRuntime.expected} 不一致，请重启 TeXScholar MCP`);
        } catch (error) {writingIssues.push('MCP 运行版本检查失败：' + error.message);}
    }
    const issues = [...writingIssues, ...compileIssues];
    return {ready: !issues.length, issues, writingReady: !writingIssues.length, writingIssues, compileIssues, mcpRuntime};
}
function activate(context, vscode, registrationReady = Promise.resolve()) {
    let chain = registrationReady, previous;
    const check = explicit => {
        const task = chain.then(async () => {
            if (!vscode.workspace.isTrusted || !(await vscode.workspace.findFiles('**/*.tex', EXCLUDE, 1)).length) return;
            const result = await inspectConfiguration(context, vscode);
            current = result;
            for (const listener of listeners) listener(result);
            const signature = JSON.stringify(result);
            if (explicit || !result.ready && signature !== previous) {
                const message = result.ready ? '已配置：本地编译工具、Workshop、Codex 接口和 MCP 文件配置检查通过。尚未验证当前 AI 会话已加载 MCP、GitHub 登录或实际论文编译。'
                    : (result.writingReady ? '写作连接配置已就绪；编译配置不完整（不阻塞候选撰写）：' : '配置不完整：') + result.issues.join('；');
                // Activation never waits for a notification decision.
                vscode.window.showInformationMessage(message, ...(result.ready ? [] : result.mcpRuntime?.state === 'mismatch' ? ['检查 MCP 运行版本'] : ['补齐配置'])).then(choice => {
                    if (choice === '补齐配置') return vscode.commands.executeCommand('localLatex.aiSetupGuide');
                    if (choice === '检查 MCP 运行版本') return vscode.commands.executeCommand('localLatex.checkMCPVersion');
                }).catch(error => vscode.window.showErrorMessage(error.message));
            }
            previous = signature; return result;
        });
        chain = task.catch(error => vscode.window.showErrorMessage('配置检查失败：' + error.message)); return task;
    };
    async function guide() {
        const selected = await vscode.window.showQuickPick([
            {label:'查看当前配置与连接状态', action:'check'},
            {label:'修改工具或外观设置', action:'settings'},
            {label:'修复缺失的连接', action:'connect'},
            {label:'完整安装或迁移', action:'setup'}
        ], {title:'AI 协作配置引导', placeHolder:'选择需要处理的项目；不会自动发送 AI 消息'});
        if (!selected) return;
        if (selected.action === 'check') return check(true);
        if (selected.action === 'settings') {
            const item = await vscode.window.showQuickPick([{label:'选择工具路径', command:'localLatex.chooseTool'},
                {label:'打开插件设置（含外观及作用域）', command:'workbench.action.openSettings'}], {title:'修改哪项配置'});
            if (item) return vscode.commands.executeCommand(item.command, ...(item.command === 'workbench.action.openSettings' ? ['localLatex'] : []));
            return;
        }
        if (selected.action === 'connect') return vscode.commands.executeCommand('localLatex.connectCodex');
        return vscode.commands.executeCommand('localLatex.startPaperTask', {setup:true,
            goal:'检查本机 TeXScholar 配置并按需准备安装或迁移；按现有权限执行，不对论文进行写作或接收。'});
    }
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.checkAIConfiguration', () => check(true)),
        vscode.commands.registerCommand('localLatex.aiSetupGuide', guide),
        vscode.commands.registerCommand('localLatex.copyAISetupPrompt', async () => vscode.env.clipboard.writeText(await buildPrompt())));
    context.subscriptions.push(require('./mcp_version').subscribe(() => check(false)));
    const watcher = vscode.workspace.createFileSystemWatcher('**/*.tex');
    const refresh = () => check(false);
    context.subscriptions.push(watcher, watcher.onDidCreate(file => {if (file.scheme === 'file' && !/(?:^|[\\/])(?:\.git|\.codex-review|\.latex-build|node_modules|clean_dir)(?:[\\/]|$)/.test(file.fsPath)) return refresh();}), vscode.workspace.onDidChangeWorkspaceFolders(refresh),
        vscode.workspace.onDidChangeConfiguration(refresh), vscode.extensions.onDidChange(refresh),
        vscode.window.onDidChangeWindowState(state => {if (state.focused) refresh();}));
    return {ready: check(false)};
}
module.exports = {activate, buildPrompt, inspectConfiguration, subscribe, status};
