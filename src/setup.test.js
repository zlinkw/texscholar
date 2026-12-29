'use strict';
const testRoot = require('./test_root');
const test = require('node:test');
const assert = require('node:assert/strict');
const {apply, restore, overlay, activate, configureChktex, RECOMMENDED} = require('./setup');
const path = require('node:path');
const tools = require('./tools');
function fixture(initial = {}) {
    const values = new Map(Object.entries(initial)), state = new Map(), writes = [];
    const vscode = {ConfigurationTarget: {Global: 1}, workspace: {getConfiguration(_, scope) {
        const prefix = scope?.languageId || '';
        return {get(key, fallback) {return values.has(prefix + ':' + key) ? values.get(prefix + ':' + key) : fallback;},
            inspect(key) {return key === 'missing.provider' ? {key} : {defaultValue: null, [prefix ? 'globalLanguageValue' : 'globalValue']: values.get(prefix + ':' + key)};},
            async update(key, value, target, language) {
                assert.equal(target, 1); assert.equal(language, !!prefix);
                values.set(prefix + ':' + key, structuredClone(value)); writes.push(key);
            }};
    }}};
    Object.assign(vscode.workspace, {onDidChangeWorkspaceFolders:()=>({dispose(){}}), onDidChangeConfiguration:()=>({dispose(){}}),
        createFileSystemWatcher:()=>({dispose(){},onDidCreate:()=>({dispose(){}})})});
    const context = {globalState: {get: (k, fallback) => state.has(k) ? structuredClone(state.get(k)) : fallback, update: async (k, v) => state.set(k, structuredClone(v))}};
    return {vscode, context, values, writes};
}
test('upgrade the former Workshop default and preserve unrelated associations',async()=>{
    const key='workbench.editorAssociations';
    const before={'*.pdf':'latex-workshop-pdf-hook','*.PDF':'other','*.typ':'typst-viewer'};
    const f=fixture({[':'+key]:before});
    const row=require('./writing-presets.json').settings.find(r=>r.key===key);
    await apply(f.vscode,f.context,[row]);
    assert.deepEqual(f.values.get(':'+key),{...before,'*.pdf':'texscholar.pdf'});
    await restore(f.vscode,f.context);
    assert.deepEqual(f.values.get(':'+key),before);
});
test('clean import, repeat import, language scope and selective restore preserve unrelated settings', async () => {
    const f = fixture({':tinymist.exportPdf': 'onSave', ':http.proxy': 'private-user-choice', ':editor.fontSize': 18});
    const rows = [{key: 'editor.fontSize', language: 'latex', value: 16}, {key: 'latex-workshop.view.pdf.zoom', value: 'page-width'},
        {key: 'missing.provider', value: true}];
    const result = await apply(f.vscode, f.context, rows);
    assert.equal(result.applied.length, 2); assert.deepEqual(result.unavailable, ['missing.provider']);
    assert.equal(f.values.get('latex:editor.fontSize'), 16);
    assert.equal((await apply(f.vscode, f.context, rows)).applied.length, 0);
    f.values.set('latex:editor.fontSize', 20);
    const restored = await restore(f.vscode, f.context);
    assert.deepEqual(restored.changed, ['editor.fontSize']);
    assert.equal(f.values.get('latex:editor.fontSize'), 20);
    assert.equal(f.values.get(':latex-workshop.view.pdf.zoom'), undefined);
    assert.equal(f.values.get(':tinymist.exportPdf'), 'onSave');
    assert.equal(f.values.get(':http.proxy'), 'private-user-choice');
    assert.equal(f.values.get(':editor.fontSize'), 18);
});
test('scalar conflicts are retained; explicit preset replacement preserves other PDF and Typst associations', async () => {
    const f = fixture({':latex-workshop.view.pdf.zoom': 'auto', ':workbench.editorAssociations': {'*.typ': 'typst-viewer', '*.pdf': 'other'}});
    const rows = [{key: 'latex-workshop.view.pdf.zoom', value: 'page-width'},
        {key: 'workbench.editorAssociations', value: {'*.pdf': 'latex-workshop-pdf-hook'}}];
    assert.equal((await apply(f.vscode, f.context, rows)).conflicts.length, 2);
    await apply(f.vscode, f.context, rows, true);
    assert.equal(f.values.get(':workbench.editorAssociations')['*.typ'], 'typst-viewer');
    assert.equal(f.values.get(':workbench.editorAssociations')['*.pdf'], 'latex-workshop-pdf-hook');
    await restore(f.vscode, f.context);
    assert.equal(f.values.get(':latex-workshop.view.pdf.zoom'), 'auto');
});
test('owned tool recipes update by name rather than duplicating or erasing other recipes', async () => {
    const f = fixture({':latex-workshop.latex.tools': [{name: 'author-xelatex', command: 'xelatex'}]});
    const row = {key: 'latex-workshop.latex.tools', value: [{name: 'local-paper-pdf', command: '/first/latexmk'}]};
    await apply(f.vscode, f.context, [row]);
    row.value[0].command = '/second/latexmk';
    await apply(f.vscode, f.context, [row]);
    const values = f.values.get(':' + row.key);
    assert.equal(values.length, 2); assert.equal(values[1].command, '/second/latexmk');
    assert.equal(overlay({'*.typ': 'keep'}, {'*.pdf': 'workshop'})['*.typ'], 'keep');
});
test('selecting latexmk refreshes owned recipe and environment while preserving author changes', async () => {
    for (const edited of [false,true]) {
        const chosen='C:/Users/ZLK/AppData/Local/Programs/TinyTeX/bin/windows/latexmk.exe';
        const f=fixture({':configurationProfile':'full',':latexmkPath':'old-latexmk'}), handlers=new Map(), steps=['latexmkPath','自定义命令或路径','用户'], environments=[];
        const old={discover:tools.discover,configureEnvironment:tools.configureEnvironment,findExecutable:tools.findExecutable,searchDirectories:tools.searchDirectories};
        tools.discover=get=>({found:{latexmkPath:get('latexmkPath')},missing:[]}); tools.configureEnvironment=value=>environments.push({...value});
        tools.findExecutable=values=>values[0]; tools.searchDirectories=()=>[];
        f.context.subscriptions=[]; f.vscode.window={createOutputChannel:()=>({appendLine(){},dispose(){}}),showQuickPick:async rows=>{const next=steps.shift();return rows.find(x=>x.key===next||x.label===next);},showInputBox:async()=>chosen,showInformationMessage:()=>{},showErrorMessage:m=>{throw Error(m);}};
        f.vscode.commands={registerCommand:(id,fn)=>(handlers.set(id,fn),{dispose(){}})}; f.vscode.extensions={onDidChange:()=>({dispose(){}})};
        Object.assign(f.vscode.workspace,{isTrusted:true,workspaceFolders:[{}],findFiles:async()=>['main.tex']});
        try {
            await activate(f.context,f.vscode);
            if (edited) f.values.set(':latex-workshop.latex.tools',[{name:'local-paper-pdf',command:'author-tool'}]);
            await handlers.get('localLatex.chooseTool')();
            const recipe=f.values.get(':latex-workshop.latex.tools').find(x=>x.name==='local-paper-pdf');
            assert.equal(recipe.command,edited?'author-tool':'python'); assert.equal(environments.at(-1).latexmkPath,chosen);
            if (!edited) {
                assert.equal(recipe.args[recipe.args.indexOf('--latexmk')+1],chosen);
                assert.match(require('node:child_process').execFileSync(chosen,['-v'],{
                    cwd:testRoot,env:tools.environment(),windowsHide:true,encoding:'utf8'
                }),/Latexmk/i);
            }
        } finally {Object.assign(tools,old);}
    }
});
test('unowned tool and recipe names remain unique until explicitly replaced', async () => {
    const toolsKey='latex-workshop.latex.tools', recipesKey='latex-workshop.latex.recipes';
    const f=fixture({[':'+toolsKey]:[{name:'local-paper-pdf',command:'author-latexmk'}],[':'+recipesKey]:[{name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['author']}]});
    const rows=[{key:toolsKey,value:[{name:'local-paper-pdf',command:'plugin-latexmk'}]}, {key:recipesKey,value:[{name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['local-paper-pdf']}]}];
    const result=await apply(f.vscode,f.context,rows); assert.deepEqual(result.conflicts,[toolsKey,recipesKey]);
    assert.equal(f.values.get(':'+toolsKey).length,1); assert.equal(f.values.get(':'+toolsKey)[0].command,'author-latexmk');
    assert.equal((await apply(f.vscode,f.context,rows)).conflicts.length,2);
    await apply(f.vscode,f.context,rows,true);
    assert.equal(f.values.get(':'+toolsKey).length,1); assert.equal(f.values.get(':'+toolsKey)[0].command,'plugin-latexmk');
    assert.deepEqual(f.values.get(':'+recipesKey)[0].tools,['local-paper-pdf']);
});
test('explicit replacement resolves duplicates produced by the previous importer', async () => {
    const toolsKey='latex-workshop.latex.tools', recipesKey='latex-workshop.latex.recipes';
    const f=fixture({[':'+toolsKey]:[{name:'local-paper-pdf',command:'author'}, {name:'other-tool',command:'other'}, {name:'local-paper-pdf',command:'plugin'}],
        [':'+recipesKey]:[{name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['author']}, {name:'other-recipe',tools:['other-tool']}, {name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['local-paper-pdf']}]});
    const rows=[{key:toolsKey,value:[{name:'local-paper-pdf',command:'plugin'}]},
        {key:recipesKey,value:[{name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['local-paper-pdf']}]}];
    assert.equal(f.values.get(':'+toolsKey).filter(x=>x.name==='local-paper-pdf').length,2);
    assert.equal(f.values.get(':'+recipesKey).filter(x=>x.name==='Local LaTeX: pdfLaTeX + BibTeX').length,2);
    await apply(f.vscode,f.context,rows,true); await apply(f.vscode,f.context,rows);
    assert.deepEqual(f.values.get(':'+toolsKey),[{name:'local-paper-pdf',command:'plugin'},{name:'other-tool',command:'other'}]);
    assert.deepEqual(f.values.get(':'+recipesKey),[{name:'Local LaTeX: pdfLaTeX + BibTeX',tools:['local-paper-pdf']},{name:'other-recipe',tools:['other-tool']}]);
    assert.deepEqual(overlay([{name:'unrelated',value:1},{name:'unrelated',value:2}],[{name:'unrelated',value:3}]),
        [{name:'unrelated',value:3},{name:'unrelated',value:2}]);
});
test('restore keeps ChkTeX command and arguments paired when either was changed', async () => {
    const executable='latex-workshop.linting.chktex.exec.path', args='latex-workshop.linting.chktex.exec.args';
    for (const changed of [executable,args]) {
        const f=fixture({[':'+executable]:'chktex',[':'+args]:['-q']});
        await configureChktex(f.vscode,f.context,{pythonPath:'/python',chktexPath:'/chktex'});
        if (changed===args) f.values.set(':'+args,[...f.values.get(':'+args),'-v']);
        else f.values.set(':'+executable,'/another-python');
        const before=[f.values.get(':'+executable),f.values.get(':'+args)];
        const result=await restore(f.vscode,f.context);
        assert.deepEqual([f.values.get(':'+executable),f.values.get(':'+args)],before);
        assert.deepEqual(new Set(result.changed),new Set([executable,args]));
    }
});
test('platform discovery uses Windows executables and macOS TeX/Homebrew paths without case folding Mac files', () => {
    const winDirs = tools.searchDirectories('win32', {PATH: 'D:\\Bin', LOCALAPPDATA: 'C:\\Local'}, 'C:\\User');
    assert(winDirs.includes('C:\\Local\\Programs\\TinyTeX\\bin\\windows'));
    assert.equal(tools.findExecutable(['git'], winDirs, 'win32', x => x === 'D:\\Bin\\git.exe'), 'D:\\Bin\\git.exe');
    const macDirs = tools.searchDirectories('darwin', {PATH: '/usr/bin'}, '/Users/author');
    assert(macDirs.includes('/Library/TeX/texbin')); assert(macDirs.includes('/opt/homebrew/bin'));
    assert.equal(tools.findExecutable(['latexmk'], macDirs, 'darwin', x => x === '/Library/TeX/texbin/latexmk'), '/Library/TeX/texbin/latexmk');
    assert.equal(tools.samePath('/paper/A.tex', '/paper/a.tex', 'darwin'), false);
    assert.equal(tools.samePath('C:\\Paper\\A.tex', 'c:\\paper\\a.tex', 'win32'), true);
});
test('ChkTeX adapter preserves the configured checker/flags, upgrades without nesting and restores original settings', async () => {
    const executable = 'latex-workshop.linting.chktex.exec.path', args = 'latex-workshop.linting.chktex.exec.args';
    const flags = ['-wall', '-n22', '-n30', '-e16', '-q', '-l', '/author settings/chktexrc'];
    const f = fixture({[':' + executable]: '/author tools/chktex', [':' + args]: flags,
        ':latex-workshop.linting.chktex.enabled': true, ':tinymist.exportPdf': 'onSave'});
    const found = {pythonPath: '/python tools/python3', chktexPath: '/discovered/chktex'};
    await configureChktex(f.vscode, f.context, found);
    const wrapped = f.values.get(':' + args);
    assert.deepEqual(wrapped, ['-X', 'utf8', path.join(__dirname, 'chktex_filter.py'), '--chktex', '/author tools/chktex', '--', ...flags]);
    assert.equal(f.values.get(':' + executable), found.pythonPath);
    const writes = f.writes.length;
    await configureChktex(f.vscode, f.context, found);
    assert.equal(f.writes.length, writes, 'repeat activation makes no settings writes');
    f.values.set(':' + args, [...wrapped.slice(0, 2), path.join('/old extension version', 'chktex_filter.py'), ...wrapped.slice(3)]);
    const old = f.context.globalState.get('writingSettings');
    old[':' + args].applied = f.values.get(':' + args);
    await f.context.globalState.update('writingSettings', old);
    await configureChktex(f.vscode, f.context, found);
    assert.deepEqual(f.values.get(':' + args), wrapped, 'upgrade changes only the adapter path, not checker flags');
    await restore(f.vscode, f.context);
    assert.equal(f.values.get(':' + executable), '/author tools/chktex');
    assert.deepEqual(f.values.get(':' + args), flags);
    assert.equal(f.values.get(':latex-workshop.linting.chktex.enabled'), true);
    assert.equal(f.values.get(':tinymist.exportPdf'), 'onSave');
    const missing = fixture({[':' + executable]: '/native/chktex'});
    await configureChktex(missing.vscode, missing.context, {});
    assert.deepEqual(missing.writes, [], 'missing Python must not disable the native checker');
    const unknown = fixture({[':' + executable]:'/author/python', [':' + args]:wrapped});
    await assert.rejects(configureChktex(unknown.vscode, unknown.context, found), /插件记录不一致/);
    assert.deepEqual(unknown.writes, [], 'unowned adapter-like command must never be replaced');
});
test('activating in a code-only or untrusted project applies no user settings', async () => {
    for (const trusted of [true, false]) {
        const f = fixture();
        const todo = {key: 'todo-tree.highlights.enabled', applied: true};
        await f.context.globalState.update('writingSettings', {retired: {key: 'bookmarks.saveBookmarksInProject', applied: false}, todo});
        f.context.subscriptions = [];
        f.vscode.window = {createOutputChannel: () => ({appendLine() {}, dispose() {}})};
        f.vscode.commands = {registerCommand: () => ({dispose() {}})};
        f.vscode.extensions = {onDidChange: () => ({dispose() {}})};
        Object.assign(f.vscode.workspace, {isTrusted: trusted, workspaceFolders: [{}], findFiles: async () => []});
        await activate(f.context, f.vscode);
        assert.deepEqual(f.writes, []);
        assert.deepEqual(f.context.globalState.get('writingSettings'), {todo}, 'retired bookmark settings cannot be restored; Todo Tree ownership survives');
        assert(!RECOMMENDED.some(([id]) => id.toLowerCase() === 'alefragnani.bookmarks'));
        assert(RECOMMENDED.some(([id]) => id.toLowerCase() === 'gruntfuggly.todo-tree'));
    }
});

test('automatic setup responds to TeX, folders and profile while retaining user choices', async () => {
    const f=fixture({':latex-workshop.view.pdf.zoom':'author-choice',':configurationProfile':'full'}), events={};
    const old={discover:tools.discover,configureEnvironment:tools.configureEnvironment};
    tools.discover=()=>({found:{},missing:[]});tools.configureEnvironment=()=>{};
    let tex=false, scans=0;f.context.subscriptions=[];
    f.vscode.window={createOutputChannel:()=>({appendLine(){},dispose(){}}),showErrorMessage:m=>{throw Error(m);}};
    f.vscode.commands={registerCommand:()=>({dispose(){}})};f.vscode.extensions={onDidChange:fn=>(events.extension=fn,{dispose(){}})};
    Object.assign(f.vscode.workspace,{isTrusted:true,workspaceFolders:[{}],findFiles:async()=>{scans++;return tex?['main.tex']:[];},
        onDidChangeWorkspaceFolders:fn=>(events.folders=fn,{dispose(){}}),onDidChangeConfiguration:fn=>(events.config=fn,{dispose(){}}),
        createFileSystemWatcher:()=>({dispose(){},onDidCreate:fn=>(events.create=fn,{dispose(){}})})});
    try {
        await activate(f.context,f.vscode);assert.equal(f.writes.length,0);
        tex=true;await events.create({scheme:'file',fsPath:'D:/paper/.latex-build/generated.tex'});assert.equal(f.writes.length,0);
        await events.create({scheme:'file',fsPath:'D:/paper/main.tex'});assert(f.writes.length>0);assert.equal(f.values.get(':latex-workshop.view.pdf.zoom'),'author-choice');
        const first=scans;await events.folders({added:[{}],removed:[]});assert(scans>first);
        f.values.set(':configurationProfile','off');const before=scans;await events.config({affectsConfiguration:()=>true});assert.equal(scans,before);
        f.values.set(':configurationProfile','latex-only');await events.config({affectsConfiguration:()=>true});assert(scans>before);
        tex=false;const count=f.writes.length;await events.folders({added:[],removed:[{}]});assert.equal(f.writes.length,count);
    } finally {tools.discover=old.discover;tools.configureEnvironment=old.configureEnvironment;}
});

test('tool selection uses user scope without an extra picker and cancellation never writes a setting', async () => {
    const f = fixture({':gitPath':'git'}), handlers = new Map();
    f.context.subscriptions = [];
    const steps = []; let toolMenu, custom;
    f.vscode.window = {createOutputChannel:() => ({appendLine() {},dispose() {}}),
        showQuickPick:async options => {if (options.some(item => item.key === 'gitPath')) toolMenu = options; const next=steps.shift(); return next === undefined ? undefined : options.find(item => item.label === next || item.key === next);},
        showInputBox:async () => custom,
        showInformationMessage:() => {}, showErrorMessage:message => {throw Error(message);}};
    f.vscode.commands = {registerCommand:(id,fn) => {handlers.set(id,fn); return {dispose() {}};}};
    f.vscode.extensions = {onDidChange:() => ({dispose() {}})};
    Object.assign(f.vscode.workspace, {isTrusted:false, workspaceFolders:[], findFiles:async () => []});
    await activate(f.context, f.vscode);
    steps.push('gitPath', '自定义命令或路径');
    await handlers.get('localLatex.chooseTool')();
    assert.deepEqual(f.writes, [], 'cancel input leaves old choice untouched');
    assert.equal(toolMenu.length,8);
    assert(toolMenu.every(item => /[\u4e00-\u9fff]/.test(item.label) && item.detail.includes(item.key)));
    assert(toolMenu.find(item => item.key === 'gitPath').label.includes('Git'));
    custom=process.env.LOCAL_LATEX_GIT;
    steps.push('gitPath', '自定义命令或路径');
    await handlers.get('localLatex.chooseTool')();
    assert.equal(f.values.get(':gitPath'), process.env.LOCAL_LATEX_GIT);
    assert.deepEqual(f.writes, ['gitPath']);
});

test('MCP setup handler is registered and reports direct configuration, restore and environment results', async () => {
    const f=fixture({':configurationProfile':'off'}), handlers=new Map(), confirmations=[], commands=[];
    f.context.subscriptions=[];
    const old={discover:tools.discover,configureEnvironment:tools.configureEnvironment};
    const plugin=require('./plugin_control'),registerSetup=plugin.registerSetup;let setupRegistrations=0;
    plugin.registerSetup=(...args)=>{setupRegistrations++;return registerSetup(...args);};
    tools.discover=()=>({found:{pythonPath:null,latexmkPath:null},missing:['pythonPath']});tools.configureEnvironment=()=>{};
    f.vscode.window={createOutputChannel:()=>({appendLine(){},show(){},dispose(){}}),showWarningMessage:async(...args)=>{confirmations.push(args);return args.at(-1);},showInformationMessage(){},showErrorMessage(){}};
    f.vscode.commands={registerCommand:(id,fn)=>(handlers.set(id,fn),{dispose(){}}),executeCommand:async(...args)=>commands.push(args)};
    f.vscode.extensions={onDidChange:()=>({dispose(){}}),getExtension:()=>undefined};
    Object.assign(f.vscode.workspace,{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:'/paper'}}],findFiles:async()=>[]});
    try {
        const {activate}=require('./setup');await activate(f.context,f.vscode);
        const plugin=require('./plugin_control');
        const run=(method,fields={})=>plugin.execute(f.vscode,f.context,'/paper',{action:'manage_setup',method,...fields},()=>true);
        const applied=await run('apply',{full:false,force:false});
        assert.equal(applied.status,'completed');assert.equal(applied.method,'apply');assert.equal(confirmations.length,0);
        const restored=await run('restore');assert.equal(restored.status,'completed');assert.equal(restored.method,'restore');
        const refreshed=await run('refresh_latexmk');assert.equal(refreshed.status,'completed');
        const environment=await run('environment');assert.equal(environment.status,'completed');assert.equal(environment.tools.missing[0],'pythonPath');
        const installed=await run('install_extensions',{ids:['james-yu.latex-workshop']});
        assert.equal(installed.status,'command_returned');assert.deepEqual(installed.install_commands_returned,['james-yu.latex-workshop']);
        assert.equal(commands[0][0],'workbench.extensions.installExtension');
        assert.equal(confirmations.length,0);
        const install=handlers.get('localLatex.installRecommended');
        f.vscode.extensions.getExtension=id=>id==='james-yu.latex-workshop' ? {} : undefined;
        f.vscode.window.showQuickPick=async()=>undefined;
        await install();
        assert.equal(commands.length,1);
        f.vscode.window.showQuickPick=async rows=>{
            assert(!rows.some(row=>row.label==='james-yu.latex-workshop'));
            return rows.filter(row=>row.label==='usernamehw.errorlens');
        };
        const errors=[];
        f.vscode.window.showErrorMessage=message=>errors.push(message);
        f.vscode.commands.executeCommand=async(...args)=>{commands.push(args);throw Error('publisher trust required');};
        await install();
        assert.deepEqual(commands.slice(1),[['workbench.extensions.installExtension','usernamehw.errorlens']]);
        assert.deepEqual(errors,['publisher trust required']);
        assert.equal(setupRegistrations,1,'one complete MCP handler owns environment, extension and configuration operations');
        assert.equal(handlers.has('localLatex.setupWriting'),true);
    } finally {tools.discover=old.discover;tools.configureEnvironment=old.configureEnvironment;plugin.registerSetup=registerSetup;}
});
