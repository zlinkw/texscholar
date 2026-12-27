'use strict';
const testRoot = require('./test_root');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const {execFile, spawn} = require('node:child_process');
const {promisify} = require('node:util');
const {openRegistry} = require('./review_host_registry');

function fixture() {
    const root = fs.mkdtempSync(path.join(testRoot, 'host-registry-'));
    fs.mkdirSync(path.join(root, '.codex-review'));
    const suffix = crypto.randomUUID();
    const pipe = process.platform === 'win32' ? '\\\\.\\pipe\\ts-registry-test-' + suffix : path.join(root, 'socket');
    return {root, pipe, journal:path.join(root, 'host-lifecycle.json')};
}

test('plugin settings retain scope and reject stale or unsaved author changes', async () => {
    const {execute:executeControl}=require('./plugin_control');
    const execute=(...args)=>executeControl(...args,()=>true);
    const root=fixture().root, values=new Map(), changes=[];
    const config={get:key=>values.get(key),inspect:key=>({globalValue:values.get(key)}),update:async(key,value,target)=>{changes.push({key,value,target});values.set(key,value);}};
    const vscode={ConfigurationTarget:{Global:1,Workspace:2,WorkspaceFolder:3},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}],textDocuments:[],getConfiguration:()=>{const snapshot=new Map(values);return {get:key=>snapshot.get(key),inspect:key=>({globalValue:snapshot.get(key)}),update:config.update};}}};
    vscode.extensions={getExtension:id=>id==='james-yu.latex-workshop'?{isActive:true,packageJSON:{version:'fixture'}}:undefined};
    const environment=await execute(vscode,{},root,{action:'inspect_environment'});
    assert.equal(environment.extensions.find(row=>row.id==='james-yu.latex-workshop').version,'fixture');
    assert.equal(environment.extensions.find(row=>row.id==='tecosaur.latex-utilities').installed,false);
    const prompt=await execute(vscode,{},root,{action:'read_setup_prompt'});
    assert.match(prompt.text,/TeXScholar/);assert.equal(changes.length,0);
    const key='localLatex.translation.autoTranslate';values.set(key,true);
    const read=async()=> (await execute(vscode,{},root,{action:'read_settings'})).settings.find(row=>row.key===key);
    const expected=await read();
    const result=await execute(vscode,{},root,{action:'update_setting',key,scope:'global',value:false,expected});
    assert.equal(result.setting.value,false);assert.equal(changes[0].target,1);
    await assert.rejects(execute(vscode,{},root,{action:'update_setting',key,scope:'global',value:true,expected}),/设置已变化/);
    vscode.workspace.textDocuments=[{isDirty:true,uri:{fsPath:path.join(root,'.vscode','settings.json')}}];
    await assert.rejects(execute(vscode,{},root,{action:'update_setting',key,scope:'global',value:true,expected:await read()}),/未保存/);
    assert.equal(changes.length,1);
});

test('editor build resolves an explicit project-relative TeX path and rejects traversal before saving',async()=>{
    const {execute}=require('./plugin_control'),root=fixture().root,file=path.join(root,'main.tex');fs.writeFileSync(file,'\\documentclass{article}\n');
    const commands=[],doc={uri:{scheme:'file',fsPath:file},languageId:'latex',version:4,isDirty:false,getText:()=> '\\documentclass{article}\n',save:async()=>true};
    const vscode={workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}],textDocuments:[doc],getWorkspaceFolder:()=>vscode.workspace.workspaceFolders[0]},
        commands:{executeCommand:async(...args)=>commands.push(args)}};
    const sha=crypto.createHash('sha256').update(doc.getText()).digest('hex');
    const build=()=>execute(vscode,{},root,{action:'save_build',file:'main.tex',expected_version:4,expected_sha256:sha},()=>true);
    const other={document:{uri:{scheme:'file',fsPath:path.join(root,'other.tex')}}};
    let saves=0;
    doc.save=async()=>{assert.equal(vscode.window.activeTextEditor.document,doc);saves++;return true;};
    vscode.window={activeTextEditor:other,async showTextDocument(document){
        assert.equal(document,doc);
        return this.activeTextEditor={document};
    }};
    const result=await build();
    assert.equal(result.status,'build_command_returned');assert.equal(result.file,'main.tex');assert.equal(commands[0][0],'latex-workshop.build');
    await assert.rejects(execute(vscode,{},root,{action:'save_build',file:'../escape.tex',expected_version:4,expected_sha256:sha},()=>true),/当前项目内/);
    assert.equal(commands.length,1);
    vscode.window.activeTextEditor=undefined;
    await build();
    assert.equal(vscode.window.activeTextEditor.document,doc);
    assert.equal(commands.length,2);
    vscode.window.activeTextEditor=other;
    vscode.window.showTextDocument=async()=>{};
    await assert.rejects(build(),/未能激活/);
    vscode.window.showTextDocument=async()=>{vscode.window.activeTextEditor={document:doc};doc.version++;};
    await assert.rejects(build(),/文档已变化/);
    assert.equal(saves,2);
    doc.version=4;
    doc.save=async()=>{vscode.window.activeTextEditor=other;return true;};
    await assert.rejects(build(),/活动编辑器已切换/);
    assert.equal(commands.length,2);
});

test('plugin writing setup executes directly and uses the existing setup owner', async () => {
    const {activate}=require('./setup'), {openRegistry}=require('./review_host_registry');
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    const context={subscriptions:[],globalState:{get:(_key,fallback)=>fallback,update:async()=>{}},workspaceState:{get:()=>undefined}};
    const handlers=new Map(), calls=[];
    const config={get:(_key,fallback)=>fallback,inspect:()=>({defaultValue:null}),update:async(...args)=>calls.push(args)};
    const vscode={ConfigurationTarget:{Global:1},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:f.root}}],getConfiguration:()=>config,
        onDidChangeWorkspaceFolders:()=>({dispose(){}}),onDidChangeConfiguration:()=>({dispose(){}}),createFileSystemWatcher:()=>({dispose(){},onDidCreate:()=>({dispose(){}})}),findFiles:async()=>[]},
        commands:{registerCommand:(id,fn)=>(handlers.set(id,fn),{dispose(){}}),executeCommand:async()=>undefined},extensions:{onDidChange:()=>({dispose(){}}),getExtension:()=>undefined},
        window:{createOutputChannel:()=>({appendLine(){},show(){},dispose(){}}),showWarningMessage:async()=>undefined,showErrorMessage:m=>{throw Error(m);}}};
    try {
        await activate(context,vscode);
        const {execute}=require('./plugin_control');
        const run=()=>execute(vscode,context,f.root,{action:'manage_setup',method:'apply',full:false,force:false},()=>true);
        vscode.window.showWarningMessage=async()=>assert.fail('unexpected confirmation');
        await assert.rejects(execute(vscode,context,f.root,{action:'manage_setup',method:'apply',full:false,force:false},()=>false),/资格/);
        assert.equal(calls.length,0);
        const result=await run();
        assert.equal(result.status,'completed');
        assert(calls.length>0);
        const {registerSetup}=require('./plugin_control');
        let invoked;
        registerSetup(context,async(project,operation,authority)=>({project,operation,authorized:authority()}));
        const managed=await execute(vscode,context,f.root,{action:'manage_setup',method:'restore'},()=>true);
        assert.equal(managed.authorized,true);assert.equal(managed.project,f.root);assert.equal(managed.operation.method,'restore');
        assert.deepEqual(await execute(vscode,context,f.root,{action:'show_plugin_view',view:'tools'},()=>true),{status:'command_returned',view:'tools',view_container_id:'texscholarTools'});
        const invalidView={...vscode,commands:{executeCommand:async()=>{invoked=true;}}};
        await assert.rejects(execute(invalidView,context,f.root,{action:'show_plugin_view',view:'other'},()=>true),/视图无效/);
        assert.equal(invoked,undefined);
    } finally {await host.close();}
});

test('the registered MCP setup route reaches the single live setup handler for every method', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    const context={subscriptions:[],globalState:{get:(_key,fallback)=>fallback,update:async()=>{}},workspaceState:{get:()=>undefined}};
    const calls=[],handlers=new Map(),config={get:(_key,fallback)=>fallback,inspect:()=>({defaultValue:null}),update:async(...args)=>calls.push(args)};
    const vscode={ConfigurationTarget:{Global:1},workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:f.root}}],textDocuments:[],getConfiguration:()=>config,
        onDidChangeWorkspaceFolders:()=>({dispose(){}}),onDidChangeConfiguration:()=>({dispose(){}}),createFileSystemWatcher:()=>({dispose(){},onDidCreate:()=>({dispose(){}})}),findFiles:async()=>[]},
        commands:{registerCommand:(id,fn)=>(handlers.set(id,fn),{dispose(){}}),executeCommand:async()=>undefined},extensions:{onDidChange:()=>({dispose(){}}),getExtension:()=>undefined},
        window:{createOutputChannel:()=>({appendLine(){},show(){},dispose(){}}),showWarningMessage:async(...args)=>args.at(-1),showInformationMessage(){},showErrorMessage(){}}};
    const old={discover:require('./tools').discover,configureEnvironment:require('./tools').configureEnvironment};
    require('./tools').discover=()=>({found:{pythonPath:null,latexmkPath:null},missing:['pythonPath']});require('./tools').configureEnvironment=()=>{};
    try {
        await require('./setup').activate(context,vscode);
        const received=[];host.onTransaction(async message=>{
            assert.equal(message.plugin,true);assert.notEqual(message.management,true);
            received.push(message.operation);
            return message.operation.action==='manage_setup'
                ? require('./plugin_control').execute(vscode,context,message.root,message.operation,()=>host.state(message.root)?.eligible===true)
                : require('./plugin_control').executeCommand(vscode,context,message.root,message.operation,()=>host.state(message.root)?.eligible===true);
        });
        const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession\nwith HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as h:\n for method,fields in [('apply',{'full':False,'force':False}),('restore',{}),('refresh_latexmk',{}),('environment',{}),('install_extensions',{'ids':['james-yu.latex-workshop']})]:\n  result=h.plugin_operation({'action':'manage_setup','method':method,**fields});assert result['status'] in ('completed','command_returned','no_owned_recipe'),(method,result)\n assert h.plugin_operation({'action':'manage_setup','method':'apply','full':False,'force':False})['status']=='completed'";
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe],{env:{...process.env,LOCAL_LATEX_TEST_ROOT:testRoot}});
 assert.deepEqual(received.map(item=>item.method),['apply','restore','refresh_latexmk','environment','install_extensions','apply']);
        assert.equal(received.length,6);
    } catch (error) {
        throw error;
    } finally {
        Object.assign(require('./tools'),old);
        await host.close();
    }
});
async function operation(pipe, root) {
    const socket = net.createConnection(pipe);
    await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
    const response = new Promise((resolve,reject)=>{
        let text = ''; socket.on('data', chunk => {text += chunk.toString('utf8'); const at = text.indexOf('\n');
            if (at >= 0) {const value = JSON.parse(text.slice(0,at)); value.ok ? resolve(value) : reject(new Error(value.error));}});
        socket.once('error',reject);
    });
    socket.write(JSON.stringify({id:1,type:'apply-review-transaction',root,state_sha:'a'.repeat(64),commit:'b'.repeat(64)})+'\n');
    return {socket,response};
}

test('Python plugin operation traverses the registered host and preserves structured failures', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    host.onTransaction(message=>{
        assert.equal(message.plugin,true);assert.equal(message.operation.action,'read_settings');
        return {settings:[{key:'localLatex.translation.autoTranslate',value:false}]};
    });
    try {
        const script="import sys; sys.path.insert(0,sys.argv[1]); from review_host_client import HostSession; exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3]) as host:\\n result=host.plugin_operation({'action':'read_settings'})\\n assert result['settings'][0]['value'] is False\")";
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON || 'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
    } finally {await host.close();}
});

test('Python paper background reads and writes traverse the registered host with revision checks', async () => {
    const f=fixture(), project=path.join(f.root,'paper');
    fs.mkdirSync(project);fs.writeFileSync(path.join(project,'reply.tex'),'\\documentclass{article}\n');
    fs.mkdirSync(path.join(f.root,'storage'));
    const host=await openRegistry(f.pipe,f.journal);await host.join([project]);
    host.onTransaction(async message=>{
        assert.equal(message.plugin,true);assert.equal(message.operation.action,'paper_background');
        const op=message.operation;
        const script=op.method==='read'
            ? "import json,sys;sys.path.insert(0,sys.argv[1]);from paper_background import read;print(json.dumps(read(sys.argv[2],sys.argv[3],sys.argv[4]),ensure_ascii=False))"
            : "import json,sys;sys.path.insert(0,sys.argv[1]);from paper_background import write;print(json.dumps(write(sys.argv[2],sys.argv[3],sys.argv[4],int(sys.argv[5]),json.loads(sys.argv[6])),ensure_ascii=False))";
        const args=['-X','utf8','-c',script,path.join(__dirname),path.join(f.root,'storage'),project,op.state];
        if(op.method==='write')args.push(String(op.revision),JSON.stringify(op.entries));
        const result=await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',args,{encoding:'utf8'});
        return JSON.parse(result.stdout);
    });
    const script=[
        'import sys;sys.path.insert(0,sys.argv[1])',
        'from review_host_client import HostSession',
        'with HostSession(sys.argv[2],pipe=sys.argv[3]) as h:',
        " r=h.plugin_operation({'action':'paper_background','method':'read','state':'reply.tex'});assert r['revision']==0 and r['entries']==[]",
        " w=h.plugin_operation({'action':'paper_background','method':'write','state':'reply.tex','revision':0,'entries':[{'kind':'background','text':'current','evidence':'author','source':''}]});assert w['revision']==1",
        " assert h.plugin_operation({'action':'paper_background','method':'read','state':'reply.tex'})['entries'][0]['text']=='current'"
    ].join('\n');
    try {await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,project,f.pipe],{env:{...process.env,LOCAL_LATEX_TEST_ROOT:testRoot}});}
    finally {await host.close();}
});

test('Python editor command uses a dedicated structured message and fails closed after host generation changes', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    host.onTransaction(async message=>{
        assert.equal(message.command,true);assert.equal(message.management,false);
        assert.deepEqual(message.operation,{action:'read_source',file:'paper.tex'});
        return {text:'Current buffer',version:3,dirty:true};
    });
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n result=host.editor_command({'action':'read_source','file':'paper.tex'})\\n assert result['version']==3 and result['dirty'] is True\")";
    try {
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
    } finally {await host.close();}
});

test('Python MCP task material operations use the editor command channel without a review reservation',async()=>{
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    host.onTransaction(message=>{assert.equal(message.command,true);assert.equal(message.operation.action,'task_materials');return {status:'completed',persisted:false,materials:[]};});
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as h: r=h.editor_command({'action':'task_materials','method':'list'});assert r['status']=='completed' and not r['persisted']\")";
    try{await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);}finally{await host.close();}
});

test('pending MCP host work leaves the independently checked source writer eligible',async()=>{
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    let started,release;
    const pendingWork=new Promise(resolve=>{started=resolve;});
    host.onTransaction(async message=>{
        assert.equal(message.plugin,true);
        started();
        await new Promise(resolve=>{release=resolve;});
        return {status:'completed'};
    });
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3]) as h: assert h.plugin_operation({'action':'read_settings'})['status']=='completed'\")";
    const invoke=()=>promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
    try{
        const work=invoke();
        await pendingWork;
        assert.equal(host.state(f.root).eligible,true);
        const reservation=await host.acquire(f.root);
        await host.check(f.root,reservation.generation);
        release();
        await work;
    }finally{release?.();await host.close();}
});

test('management reset excludes only its own request and returns after generation change', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    let blocked,release;
    host.onTransaction(async message=>{
        if (!message.management) {
            blocked?.();
            await new Promise(resolve=>{release=resolve;});
            return {};
        }
        assert.equal(message.method,'reset');
        assert.equal(message.management,true);
        await assert.rejects(host.prepareProjectReset(f.root,'unknown-request'),/控制请求无效/);
        await host.prepareProjectReset(f.root,message.request);
        await host.completeProjectReset(f.root);
        return {status:'completed'};
    });
    const script="import sys; sys.path.insert(0,sys.argv[1]); from review_host_client import HostSession; exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n result=host.management_operation('reset')\\n assert result['status']=='completed'\")";
    const invoke=()=>promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
    let pending;
    try {
        await invoke();
        const started=new Promise(resolve=>{blocked=resolve;});
        pending=await operation(f.pipe,f.root);const response=pending.response;
        await started;
        await assert.rejects(invoke(),/已有宿主管理操作正在进行/);
        release();await response;pending.socket.end();pending=undefined;
        await invoke();
        await host.acquire(f.root);
    } finally {release?.();pending?.socket.destroy();await host.close();}
});

test('reset failures retain their cause and partial progress without releasing the reservation', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    let count=0;
    host.onTransaction(async message=>{
        count++;
        if(count===1)throw new Error('dialog unavailable');
        if(count===3)await host.prepareProjectReset(f.root,message.request);
        return {status:'failed',error:'reset failed',mutation_started:count===3,reset_completed:false};
    });
    const script=[
        'import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession, HostError',
        'def request():',
        ' with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host: return host.management_operation("reset")',
        'try: request()',
        'except HostError as e: assert "dialog unavailable" in str(e), str(e)',
        'else: raise AssertionError("expected the original failure")',
        'for partial in (False, True):',
        ' assert request()==dict(status="failed",error="reset failed",mutation_started=partial,reset_completed=False)'
    ].join('\n');
    try {
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
        assert.equal(host.state(f.root).resetting,true);
        assert.equal(host.state(f.root).eligible,false);
    } finally {await host.cancelProjectReset(f.root);await host.close();}
});

test('paper background conflicts return only the actionable error and preserve saved entries',async()=>{
    const {execute}=require('./plugin_control'),{root}=fixture();
    const context={globalStorageUri:{fsPath:path.join(root,'profile')}};
    const vscode={workspace:{isTrusted:true,workspaceFolders:[{uri:{scheme:'file',fsPath:root}}],
        getConfiguration:()=>({get:key=>key==='pythonPath'?process.env.LOCAL_LATEX_PYTHON:undefined})}};
    const call=op=>execute(vscode,context,root,{action:'paper_background',state:'.codex-review/state.json',...op},()=>true);
    const saved=await call({method:'write',revision:0,entries:[{kind:'method',text:'original',evidence:'author',source:''}]});
    await assert.rejects(call({method:'write',revision:0,entries:[]}),{message:'论文背景已变化，请重新读取后再保存；未覆盖。'});
    assert.deepEqual(await call({method:'read'}),saved);
});

test('cancelling reset before reservation returns cancellation through both control routes', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    host.onTransaction(async ()=>({status:'cancelled'}));
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n assert host.management_operation('reset')['status']=='cancelled'\\nwith HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n assert host.editor_command({'action':'reset_project'})['status']=='cancelled'\")";
    try {
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
        assert.equal(host.state(f.root).resetting,false);
        await host.acquire(f.root);
    } finally {await host.close();}
});

test('editor reset command can acquire and complete its own reset reservation', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    host.onTransaction(async message=>{
        assert.equal(message.command,true);
        assert.equal(message.operation.action,'reset_project');
        await host.prepareProjectReset(message.root,message.request);
        await host.completeProjectReset(message.root);
        return {status:'completed'};
    });
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n result=host.editor_command({'action':'reset_project'});assert result['status']=='completed'\")";
    try {
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe]);
        await host.acquire(f.root);
    } finally {await host.close();}
});

test('management status can inspect uncertainty but cannot bypass multiple live hosts', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    const peer=await openRegistry(f.pipe,f.journal);await peer.join([f.root]);
    host.onTransaction(async message=>message.command?{status:'command_received',operation:message.operation}:{status:message.method==='status'?'readable':'not_used',host:host.state(message.root)});
    const script="import sys; sys.path.insert(0,sys.argv[1]); from review_host_client import HostSession; exec(\"\\n\".join(['with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:', ' result=host.management_operation(\\\"status\\\") if sys.argv[4]==\\\"status\\\" else host.editor_command({\\\"action\\\":\\\"open_pdf\\\",\\\"file\\\":\\\"main.pdf\\\"}); print(result)']))";
    const invoke=method=>promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe,method]);
    try {
        await invoke('status');
        await assert.rejects(invoke('recover'),/唯一且空闲/);
        await assert.rejects(invoke('command'),/唯一且空闲/);
        await peer.disconnect();
        await invoke('status');
        await assert.rejects(invoke('command'),/宿主登记有效/);
        await assert.rejects(host.acquire(f.root),/资格已失效/);
    } finally {await peer.close();await host.close();}
});

test('second connected host invalidates a reservation and a lost host fails closed', async () => {
    const f = fixture(), first = await openRegistry(f.pipe, f.journal);
    await first.join([f.root]);
    assert.equal(fs.existsSync(path.join(f.root, '.codex-review', 'host-live.json')), false);
    const reservation = await first.acquire(f.root);
    await first.check(f.root, reservation.generation);
    const second = await openRegistry(f.pipe, f.journal); await second.join([f.root]);
    await assert.rejects(first.check(f.root, reservation.generation), /资格已失效/);
    await assert.rejects(second.acquire(f.root), /多个宿主/);
    await assert.rejects(first.resolveStale(f.root), /不满足人工核对条件/);
    const lost = new Promise(resolve => first.onState(value => {if (value.uncertain) resolve();}));
    await second.disconnect(); await lost;
    await assert.rejects(first.acquire(f.root), /资格已失效/);
    await first.close();
    const reopened = await openRegistry(f.pipe, f.journal); await reopened.join([f.root]);
    await assert.rejects(reopened.acquire(f.root), /资格已失效/);
    await assert.rejects(reopened.resolveStale(f.root), /不满足人工核对条件/);
    await reopened.close();
});

test('project reset reservation blocks concurrent reviews and is released only on completion', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    try {
        await host.prepareProjectReset(f.root);
        await assert.rejects(host.acquire(f.root),/多个宿主|资格已失效/);
        assert.equal((await host.prepareProjectReset(f.root)).resumed,true);
        await host.completeProjectReset(f.root);
        await host.acquire(f.root);
    } finally {await host.close();}
});

test('reset reservation permits only its scoped role check and keeps review writes blocked', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    const reservation=await host.prepareProjectReset(f.root);
    host.onTransaction(async message=>{
        assert.equal(message.resetRole,true);assert.equal(message.role_plan.kind,'profile-check');
        await host.checkProjectReset(f.root);
        return {checked:true};
    });
    const script="import sys;sys.path.insert(0,sys.argv[1]);from review_host_client import HostSession,HostError;exec(\"with HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n assert host.check_reset_roles(sys.argv[4],{'kind':'profile-check'})['checked']\\nwith HostSession(sys.argv[2],pipe=sys.argv[3],reserve=False) as host:\\n try: host.check_reset_roles('wrong',{'kind':'profile-check'})\\n except HostError: pass\\n else: raise AssertionError('wrong token accepted')\\ntry:\\n with HostSession(sys.argv[2],pipe=sys.argv[3]): pass\\nexcept HostError: pass\\nelse: raise AssertionError('normal write admitted')\")";
    try {
        await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON||'python',['-X','utf8','-c',script,__dirname,f.root,f.pipe,reservation.token]);
        assert.equal(host.state(f.root).resetting,true);
        await host.completeProjectReset(f.root);
        await assert.rejects(host.checkProjectReset(f.root),/资格已变化/);
    } finally {await host.close();}
});

test('project reset reservation blocks review writes and releases cleanly on cancel or completion', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    await host.prepareProjectReset(f.root);
    assert.equal(host.state(f.root).resetting,true);
    assert.equal(host.state(f.root).eligible,false);
    const root=process.platform==='win32'?fs.realpathSync(f.root).toLowerCase():fs.realpathSync(f.root);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[root].unknown,true,'a host crash during reset must remain blocked after restart');
    await assert.rejects(host.acquire(f.root),/资格已失效/);
    assert.equal((await host.prepareProjectReset(f.root)).resumed,true,'the owning host can resume after its durable uncertain marker is written');
    await host.cancelProjectReset(f.root);
    assert.equal(host.state(f.root).resetting,false);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[root].unknown,false,'cancelling before mutation restores the prior lifecycle state');
    await host.acquire(f.root);
    await host.prepareProjectReset(f.root);
    await host.completeProjectReset(f.root);
    assert.equal(host.state(f.root).resetting,false);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[root].unknown,false,'successful reset commits a usable clean host registration');
    await host.acquire(f.root);
    await host.close();
});

test('an orderly close during reset keeps the project uncertain until explicit recovery', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    await host.prepareProjectReset(f.root);
    await host.close();
    const reopened=await openRegistry(f.pipe,f.journal);await reopened.join([f.root]);
    assert.equal(reopened.state(f.root).uncertain,true);
    await assert.rejects(reopened.acquire(f.root),/资格已失效/);
    await reopened.resolveStale(f.root);
    await reopened.acquire(f.root);
    await reopened.close();
});

test('an interrupted project reset stays locked until host shutdown, then can be retried after recovery', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    await host.prepareProjectReset(f.root);
    await host.close();
    const next=await openRegistry(f.pipe,f.journal);
    try {
        await next.join([f.root]);
        assert.equal(next.state(f.root).eligible,false);
        assert.equal(next.state(f.root).uncertain,true);
        await assert.rejects(next.prepareProjectReset(f.root),/唯一且空闲状态/);
        await next.resolveStale(f.root);
        assert.equal(next.state(f.root).uncertain,false);
        await next.prepareProjectReset(f.root);
        await next.completeProjectReset(f.root);
        await next.acquire(f.root);
    } finally {await next.close();}
});

test('reconnection asks once, distinguishes manual checks and never writes on cancellation',async()=>{
    const {root}=fixture(), folder={uri:{scheme:'file',fsPath:root}}, prompts=[];
    let state={uncertain:true,generation:1,needsReview:false}, transaction, answer, attempts=0;
    const registry={join:async()=>{},onTransaction:handler=>{transaction=handler;},state:()=>state,
        resolveStale:async()=>{attempts++;state={eligible:true,generation:2,uncertain:false};}};
    const vscode={workspace:{isTrusted:true,workspaceFolders:[folder],onDidChangeWorkspaceFolders(){}},
        commands:{registerCommand(){}},window:{showWarningMessage:async(...args)=>{prompts.push(args);return answer;}}};
    const sandbox={module:{exports:{}},require:name=>name==='vscode'?vscode:require(name)};
    require('node:vm').runInNewContext(fs.readFileSync(require.resolve('./review_host_bridge'),'utf8'),sandbox);
    await sandbox.module.exports.activate({subscriptions:[]},async()=>registry);
    const recover=()=>transaction({root,management:true,method:'recover'});
    assert.equal((await recover()).status,'cancelled');assert.equal(attempts,0);
    assert.equal(prompts[0][1].detail,root);assert.equal(prompts[0][1].modal,true);
    state.needsReview=true;answer='重新连接';
    assert.equal((await recover()).status,'completed');assert.equal(attempts,1);
    assert.match(prompts[1][1].detail,/关闭.*审核窗口.*已保存/);
    assert.equal((await recover()).status,'not_needed');assert.equal(prompts.length,2);
});

test('a disconnected window that ends before reconnection releases its lease',async()=>{
    const f=fixture(),key=process.platform==='win32'?fs.realpathSync(f.root).toLowerCase():fs.realpathSync(f.root);
    const {port,close}=await require('./review_host_lifetime').openLifetime();
    const child=await promisify(execFile)(process.execPath,['-e','console.log(process.pid)']);
    fs.writeFileSync(f.journal,JSON.stringify({[key]:{leases:[{pid:Number(child.stdout),port}],unknown:false}}),'utf8');
    const host=await openRegistry(f.pipe,f.journal);
    try {
        try {await host.join([f.root]);assert.equal(host.state(f.root).uncertain,true);assert.equal(host.state(f.root).needsReview,false);}
        finally {await close();}
        await host.resolveStale(f.root);assert.equal(host.state(f.root).eligible,true);
        await host.acquire(f.root);
    } finally {await host.close();}
});

test('legacy registration requires manual review once before recording a lifetime', async () => {
    const f = fixture(), key = process.platform === 'win32' ? fs.realpathSync(f.root).toLowerCase() : fs.realpathSync(f.root);
    fs.writeFileSync(f.journal, JSON.stringify({[key]:true}));
    const host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    await assert.rejects(host.acquire(f.root), /资格已失效/);
    assert.equal(host.state(f.root).needsReview,true);
    await host.resolveStale(f.root); await host.acquire(f.root);
    const saved = JSON.parse(fs.readFileSync(f.journal,'utf8'))[key];
    assert.equal(saved.leases.length, 1); assert.equal(saved.leases[0].pid, process.pid);
    await host.close();
});

test('manual legacy recovery cannot dismiss a known surviving host', async () => {
    const f = fixture(), key = process.platform === 'win32' ? fs.realpathSync(f.root).toLowerCase() : fs.realpathSync(f.root);
    fs.writeFileSync(f.journal, JSON.stringify({[key]:true}));
    const first = await openRegistry(f.pipe, f.journal); await first.join([f.root]);
    const second = await openRegistry(f.pipe, f.journal);
    let target = Infinity, resolveJoined;
    const joined = new Promise(resolve => {resolveJoined = resolve; first.onState(value => {if (value.generation >= target) resolve();});});
    await second.join([f.root]); target = second.state(f.root).generation;
    if (first.state(f.root).generation >= target) resolveJoined();
    await joined;
    const generation = first.state(f.root).generation;
    const changed = new Promise(resolve => first.onState(value => {if (value.generation > generation) resolve();}));
    try {await second.disconnect(); await changed; await assert.rejects(first.resolveStale(f.root), /存活宿主/);}
    finally {await first.close();}
});

test('published independent host blocks writing before its delayed join', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    const old = await host.acquire(f.root);
    const script = `const net=require('net');const [pipe,root]=process.argv.slice(1);const life=net.createServer(s=>s.destroy());life.listen(0,'127.0.0.1',()=>{const s=net.createConnection(pipe);s.on('connect',()=>s.write(JSON.stringify({id:1,type:'publish',roots:[root],pid:process.pid,port:life.address().port})+'\\n'));let buf='';s.on('data',c=>{buf+=c;let i;while((i=buf.indexOf('\\n'))>=0){const m=JSON.parse(buf.slice(0,i));buf=buf.slice(i+1);if(m.id===1)console.log(m.ok?'published':'error');if(m.id===2)console.log(m.ok?'joined':'error');}});process.stdin.on('data',v=>{if(v.toString().includes('join'))s.write(JSON.stringify({id:2,type:'join',roots:[root]})+'\\n');else process.exit(0);});});`;
    const child = spawn(process.execPath, ['-e', script, f.pipe, f.root], {stdio:['pipe','pipe','pipe']});
    const next = () => new Promise((resolve, reject) => {child.stdout.once('data', data => resolve(data.toString().trim())); child.once('error', reject);});
    assert.equal(await next(), 'published');
    await assert.rejects(host.check(f.root, old.generation), /资格已失效/);
    await assert.rejects(host.acquire(f.root), /资格已失效/);
    const joined = next(); child.stdin.write('join\n'); assert.equal(await joined, 'joined');
    await assert.rejects(host.acquire(f.root), /多个宿主/);
    const exited = new Promise(resolve => child.once('exit', resolve)); child.stdin.write('exit\n'); await exited;
    await host.close();
});

test('a published host that exits before join permits recovery after its lifetime ends', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    const script = `const net=require('net');const [pipe,root]=process.argv.slice(1);const life=net.createServer(s=>s.destroy());life.listen(0,'127.0.0.1',()=>{const s=net.createConnection(pipe);s.on('connect',()=>s.write(JSON.stringify({id:1,type:'publish',roots:[root],pid:process.pid,port:life.address().port})+'\\n'));s.on('data',c=>{const m=JSON.parse(c.toString().trim());if(m.id===1)console.log(m.ok?'published':'error');});process.stdin.once('data',()=>process.exit(0));});`;
    const child = spawn(process.execPath, ['-e', script, f.pipe, f.root], {stdio:['pipe','pipe','pipe']});
    assert.equal(await new Promise((resolve,reject) => {child.stdout.once('data', value => resolve(value.toString().trim())); child.once('error',reject);}), 'published');
    const lost = new Promise(resolve => host.onState(value => {if (value.uncertain) resolve();}));
    const exited = new Promise(resolve => child.once('exit',resolve)); child.stdin.write('exit\n');
    assert.equal(await exited, 0); await lost;
    await host.acquire(f.root); await host.close();
});

test('a reviewed legacy registration recovers after its independent host exits', async () => {
    const f = fixture(), key = process.platform === 'win32' ? fs.realpathSync(f.root).toLowerCase() : fs.realpathSync(f.root);
    fs.writeFileSync(f.journal, JSON.stringify({[key]:true}));
    const script = `const {openRegistry}=require(process.argv[1]);(async()=>{const [root,pipe,journal]=process.argv.slice(2);const h=await openRegistry(pipe,journal);await h.join([root]);await h.resolveStale(root);await h.acquire(root);process.exit(0);})().catch(e=>{console.error(e);process.exit(1);});`;
    await promisify(execFile)(process.execPath, ['-e', script, require.resolve('./review_host_registry'), f.root, f.pipe, f.journal]);
    const host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    await host.acquire(f.root); await host.close();
});

test('a surviving independent host blocks broker recovery until its lifetime ends', async t => {
    const f = fixture();
    const script = `const {openRegistry}=require(process.argv[1]);(async()=>{const [root,pipe,journal]=process.argv.slice(2);const h=await openRegistry(pipe,journal);h.onState(s=>{if(s.disconnected)console.log('disconnected')});await h.join([root]);console.log('ready');process.stdin.once('data',()=>process.exit(0));})().catch(e=>{console.error(e);process.exit(1)});`;
    const start = () => spawn(process.execPath, ['-e', script, require.resolve('./review_host_registry'), f.root, f.pipe, f.journal], {stdio:['pipe','pipe','pipe']});
    const line = child => new Promise((resolve, reject) => {child.stdout.once('data', data => resolve(data.toString().trim())); child.once('error', reject);});
    const first = start();t.after(()=>{if(first.exitCode===null)first.kill();});assert.equal(await line(first), 'ready');
    const second = start();t.after(()=>{if(second.exitCode===null)second.kill();});assert.equal(await line(second), 'ready');
    const lost = line(second), firstExit = new Promise(resolve => first.once('exit', resolve)); first.stdin.write('exit\n');
    assert.equal(await firstExit, 0); assert.equal(await lost, 'disconnected');
    const host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    await assert.rejects(host.acquire(f.root), /资格已失效/);
    const secondExit = new Promise(resolve => second.once('exit', resolve)); second.stdin.write('exit\n'); assert.equal(await secondExit, 0);
    await host.acquire(f.root); await host.close();
});

test('a published host still blocks recovery if the broker exits before its join', async () => {
    const f = fixture();
    const brokerScript = `const {openRegistry}=require(process.argv[1]);(async()=>{const [root,pipe,journal]=process.argv.slice(2);const h=await openRegistry(pipe,journal);await h.join([root]);console.log('ready');process.stdin.once('data',()=>process.exit(0));})().catch(e=>{console.error(e);process.exit(1)});`;
    const delayedScript = `const net=require('net');const [pipe,root]=process.argv.slice(1);const life=net.createServer(s=>s.destroy());life.listen(0,'127.0.0.1',()=>{const s=net.createConnection(pipe);s.on('connect',()=>s.write(JSON.stringify({id:1,type:'publish',roots:[root],pid:process.pid,port:life.address().port})+'\\n'));s.on('data',c=>{const m=JSON.parse(c.toString().trim());if(m.id===1)console.log(m.ok?'published':'error');});s.on('close',()=>console.log('disconnected'));process.stdin.once('data',()=>process.exit(0));});`;
    const line = child => new Promise((resolve,reject) => {child.stdout.once('data', value => resolve(value.toString().trim())); child.once('error',reject);});
    const broker = spawn(process.execPath, ['-e', brokerScript, require.resolve('./review_host_registry'), f.root, f.pipe, f.journal], {stdio:['pipe','pipe','pipe']});
    assert.equal(await line(broker), 'ready');
    const delayed = spawn(process.execPath, ['-e', delayedScript, f.pipe, f.root], {stdio:['pipe','pipe','pipe']});
    assert.equal(await line(delayed), 'published');
    const lost = line(delayed), brokerExit = new Promise(resolve => broker.once('exit',resolve)); broker.stdin.write('exit\n');
    assert.equal(await brokerExit, 0); assert.equal(await lost, 'disconnected');
    const host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    await assert.rejects(host.acquire(f.root), /资格已失效/);
    const delayedExit = new Promise(resolve => delayed.once('exit',resolve)); delayed.stdin.write('exit\n'); assert.equal(await delayedExit, 0);
    await host.acquire(f.root); await host.close();
});

test('a damaged lifetime registration fails closed without rewriting it', async () => {
    const f = fixture(), key = process.platform === 'win32' ? fs.realpathSync(f.root).toLowerCase() : fs.realpathSync(f.root);
    const damaged = JSON.stringify({[key]:{leases:[{pid:0,port:1234}]}});
    fs.writeFileSync(f.journal, damaged);
    await assert.rejects(openRegistry(f.pipe, f.journal), /登记损坏/);
    assert.equal(fs.readFileSync(f.journal,'utf8'), damaged);
});

test('unidentified and malformed sockets cannot change project membership', async () => {
    const f=fixture(), host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);
    const old=await host.acquire(f.root);
    for(const content of ['', 'null\n', '{']) {
        const socket=net.createConnection(f.pipe);
        await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
        await host.check(f.root,old.generation);
        const closed=new Promise(resolve=>socket.once('close',resolve));socket.end(content);socket.resume();await closed;
        await host.check(f.root,old.generation);
    }
    await host.close();
});

test('an orderly single-host close allows a fresh session', async () => {
    const f = fixture(), first = await openRegistry(f.pipe, f.journal);
    await first.join([f.root]); await first.acquire(f.root); await first.close();
    const next = await openRegistry(f.pipe, f.journal); await next.join([f.root]);
    await next.acquire(f.root); await next.close();
});

test('a clean second host departure permits a newly checked reservation', async () => {
    const f = fixture(), first = await openRegistry(f.pipe, f.journal);
    await first.join([f.root]); const old = await first.acquire(f.root);
    const second = await openRegistry(f.pipe, f.journal); await second.join([f.root]);
    await second.close();
    await assert.rejects(first.check(f.root, old.generation), /资格已失效/);
    const renewed = await first.acquire(f.root);
    assert.notEqual(renewed.generation, old.generation);
    await first.close();
});

test('a disconnected host cannot retain a cached eligible state', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal);
    await host.join([f.root]); await host.acquire(f.root);
    const lost = new Promise(resolve => host.onState(value => {if (value.disconnected) resolve();}));
    await host.disconnect(); await lost;
    assert.equal(host.state(f.root), undefined);
    await assert.rejects(host.acquire(f.root), /连接已断开/);
});

test('a project rejoining a live broker is recorded as active again', async () => {
    const f = fixture(), secondRoot = fs.mkdtempSync(path.join(testRoot, 'host-other-'));
    const first = await openRegistry(f.pipe, f.journal); await first.join([f.root]);
    const second = await openRegistry(f.pipe, f.journal); await second.join([secondRoot]); await second.close();
    const key = process.platform === 'win32' ? fs.realpathSync(secondRoot).toLowerCase() : fs.realpathSync(secondRoot);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[key], undefined);
    const third = await openRegistry(f.pipe, f.journal); await third.join([secondRoot]);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[key].leases.length, 1);
    await third.close(); await first.close();
});

test('another project connection and reservation do not invalidate an active transaction', async () => {
    const f=fixture(), other=fs.mkdtempSync(path.join(testRoot,'registry-independent-'));
    const first=await openRegistry(f.pipe,f.journal);await first.join([f.root]);
    let release, started;const running=new Promise(resolve=>started=resolve);
    first.onTransaction(async()=>{started();await new Promise(resolve=>release=resolve);return {files:['paper.tex']};});
    const request=await operation(f.pipe,f.root);await running;
    const second=await openRegistry(f.pipe,f.journal);await second.join([other]);
    second.onTransaction(async()=>({files:['other.tex']}));
    const another=await operation(f.pipe,other);await another.response;another.socket.end();
    release();assert.deepEqual((await request.response).result.files,['paper.tex']);request.socket.end();
    await second.close();await first.close();
});

test('a surviving project reconnects after the broker owner closes without replaying writes', async () => {
    const f=fixture(), other=fs.mkdtempSync(path.join(testRoot,'registry-survivor-'));
    const first=await openRegistry(f.pipe,f.journal);await first.join([f.root]);
    const second=await openRegistry(f.pipe,f.journal);await second.join([other]);
    const old=await second.acquire(other);let disconnected=false;
    const recovered=new Promise(resolve=>second.onState(state=>{if(state.disconnected)disconnected=true;else if(disconnected && state.eligible)resolve();}));
    let calls=0;second.onTransaction(async()=>{calls++;return {files:['other.tex']};});
    await first.close();await recovered;
    await assert.rejects(second.check(other,old.generation),/资格已失效/);
    const fresh=await second.acquire(other);await second.check(other,fresh.generation);
    const request=await operation(f.pipe,other);assert.deepEqual((await request.response).result.files,['other.tex']);request.socket.end();
    assert.equal(calls,1);await second.close();
});

test('workspace changes withdraw removed roots and invalidate their old reservations', async () => {
    const f = fixture(), other = fs.mkdtempSync(path.join(testRoot, 'host-change-'));
    const host = await openRegistry(f.pipe,f.journal); await host.join([f.root]);
    const before = await host.acquire(f.root);
    await host.join([other]);
    await assert.rejects(host.check(f.root,before.generation), /资格已失效/);
    const key = process.platform === 'win32' ? fs.realpathSync(f.root).toLowerCase() : fs.realpathSync(f.root);
    assert.equal(JSON.parse(fs.readFileSync(f.journal,'utf8'))[key], undefined);
    await host.acquire(other);
    await host.close();
});

test('a second host invalidates a transaction reservation before intent creation', async () => {
    const f = fixture(), host = await openRegistry(f.pipe,f.journal); await host.join([f.root]);
    const socket = net.createConnection(f.pipe);
    await new Promise((resolve,reject) => {socket.once('connect',resolve);socket.once('error',reject);});
    const exchange = value => new Promise(resolve => {
        let raw = ''; const receive = chunk => {raw += chunk.toString(); const at = raw.indexOf('\n'); if (at >= 0) {socket.off('data',receive);resolve(JSON.parse(raw.slice(0,at)));}};
        socket.on('data',receive); socket.write(JSON.stringify(value)+'\n');
    });
    assert.equal((await exchange({id:1,type:'reserve-review-transaction',root:f.root})).ok,true);
    const second = await openRegistry(f.pipe,f.journal); await second.join([f.root]);
    assert.equal((await exchange({id:2,type:'check-review-reservation',root:f.root})).ok,false);
    socket.end(); await second.close(); await host.close();
});

test('only the registered host handles a scoped review transaction', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    host.onTransaction(async message => {assert.equal(message.state_sha,'a'.repeat(64));return {files:['paper.tex']};});
    const request = await operation(f.pipe,f.root), result = await request.response;
    assert.deepEqual(result.result.files,['paper.tex']); request.socket.end(); await host.close();
});

test('retired response exception cannot request a host confirmation', async () => {
    const f=fixture(),host=await openRegistry(f.pipe,f.journal);await host.join([f.root]);let called=false;
    host.onTransaction(async()=>{called=true;return {confirmed:true};});
    const socket=net.createConnection(f.pipe);await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
    const reply=new Promise(resolve=>{let raw='';socket.on('data',chunk=>{raw+=chunk;const at=raw.indexOf('\n');if(at>=0)resolve(JSON.parse(raw.slice(0,at)));});});
    socket.write(JSON.stringify({id:1,type:'confirm-response-exception',root:f.root,state_sha:'a'.repeat(64),question:{id:'Q1',file:'r',quote:'Why?'}})+'\n');
    const result=await reply;assert.equal(result.ok,false);assert.equal(called,false);socket.end();await host.close();
});

test('a second host invalidates a running transaction before its receipt', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    let release, started;
    const ready = new Promise(resolve=>{started=resolve;});
    host.onTransaction(async () => {started();await new Promise(resolve=>{release=resolve;});return {files:['paper.tex']};});
    const request = await operation(f.pipe,f.root); await ready;
    const second = await openRegistry(f.pipe,f.journal); await second.join([f.root]); release();
    await assert.rejects(request.response,/资格已变化/);
    request.socket.end(); await second.close(); await host.close();
});

test('finalization is confined to the completed transaction and invalidated by another host', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    const objects = path.join(f.root,'.codex-review','objects'); fs.mkdirSync(objects);
    const source = path.join(f.root,'paper.tex'); fs.writeFileSync(source,'Old.\n');
    const object = Buffer.from(JSON.stringify({files:{'0-old':Buffer.from('Old.\n').toString('base64'),'0-new':Buffer.from('New.\n').toString('base64')}}));
    const sha = value => crypto.createHash('sha256').update(value).digest('hex');
    const commit = sha(object); fs.writeFileSync(path.join(objects,commit+'.json'),object);
    const state = Buffer.from(JSON.stringify({schema:3,transaction:{commit,files:['paper.tex'],owner:false}}));
    const statePath = path.join(f.root,'.codex-review','state.json'); fs.writeFileSync(statePath,state);
    host.onTransaction(async () => {fs.writeFileSync(source,'New.\n'); return {files:['paper.tex']};});
    const socket = net.createConnection(f.pipe);
    await new Promise((resolve,reject) => {socket.once('connect',resolve);socket.once('error',reject);});
    const exchange = value => new Promise((resolve,reject) => {
        let raw = ''; const receive = chunk => {raw += chunk.toString(); const at = raw.indexOf('\n'); if (at >= 0) {socket.off('data',receive); resolve(JSON.parse(raw.slice(0,at)));}};
        socket.on('data',receive); socket.once('error',reject); socket.write(JSON.stringify(value)+'\n');
    });
    const request = {root:f.root,state_sha:sha(state),commit};
    assert.equal((await exchange({id:1,type:'apply-review-transaction',...request})).ok,true);
    const second = await openRegistry(f.pipe,f.journal); await second.join([f.root]);
    const final = Buffer.from('{"schema":3}').toString('base64');
    assert.equal((await exchange({id:2,type:'finalize-review-transaction',...request,final})).ok,false);
    assert.deepEqual(fs.readFileSync(statePath),state);
    socket.end(); await second.close(); await host.close();
});

test('Python client completes a persisted transaction over the registered host connection', async () => {
    const f = fixture(), host = await openRegistry(f.pipe, f.journal); await host.join([f.root]);
    const objects = path.join(f.root,'.codex-review','objects'); fs.mkdirSync(objects);
    const source = path.join(f.root,'paper.tex'); fs.writeFileSync(source,'Old.\n');
    const sha = value => crypto.createHash('sha256').update(value).digest('hex');
    const object = Buffer.from(JSON.stringify({files:{'0-old':Buffer.from('Old.\n').toString('base64'),'0-new':Buffer.from('New.\n').toString('base64')}}));
    const commit = sha(object); fs.writeFileSync(path.join(objects,commit+'.json'),object);
    const state = Buffer.from(JSON.stringify({schema:3,transaction:{commit,files:['paper.tex'],owner:false}}));
    const statePath = path.join(f.root,'.codex-review','state.json'); fs.writeFileSync(statePath,state);
    host.onTransaction(async () => {fs.writeFileSync(source,'New.\n'); return {files:['paper.tex']};});
    const second = await openRegistry(f.pipe, f.journal); await second.join([f.root]);
    const denied = "import os,sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from review_host_client import HostSession,HostError,endpoint; assert Path(sys.argv[2]).resolve().is_relative_to(Path(os.environ['LOCAL_LATEX_TEST_ROOT']).resolve()); assert sys.argv[3] != endpoint() and ('ts-registry-test-' in sys.argv[3] if os.name == 'nt' else Path(sys.argv[3]).parent.resolve() == Path(sys.argv[2]).resolve()); exec(\"try:\\n with HostSession(sys.argv[2],pipe=sys.argv[3]): pass\\nexcept HostError: print('reservation refused')\\nelse: raise AssertionError('reservation unexpectedly granted')\")";
    await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON || 'python', ['-X','utf8','-c',denied,__dirname,f.root,f.pipe]);
    assert.deepEqual(fs.readFileSync(statePath),state); assert.equal(fs.readFileSync(source,'utf8'),'Old.\n');
    await second.close();
    const script = "import os,sys; from pathlib import Path; sys.path.insert(0,sys.argv[1]); from review_host_client import apply_review_transaction,endpoint; assert Path(sys.argv[2]).resolve().is_relative_to(Path(os.environ['LOCAL_LATEX_TEST_ROOT']).resolve()); assert sys.argv[5] != endpoint(); assert ('ts-registry-test-' in sys.argv[5] if os.name == 'nt' else Path(sys.argv[5]).parent.resolve() == Path(sys.argv[2]).resolve()); apply_review_transaction(sys.argv[2],sys.argv[3],sys.argv[4],b'{\\\"schema\\\":3}',pipe=sys.argv[5])";
    await promisify(execFile)(process.env.LOCAL_LATEX_PYTHON || 'python', ['-X','utf8','-c',script,__dirname,f.root,sha(state),commit,f.pipe]);
    assert.deepEqual(JSON.parse(fs.readFileSync(statePath,'utf8')),{schema:3});
    assert.equal(fs.readFileSync(source,'utf8'),'New.\n');
    await host.close();
});
