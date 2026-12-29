'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {createWorkbench, html, filterItems, batchEligible, staleBatchSelections} = require('./review_workbench');

test('sidebar destinations reach the workbench and retain original project commands',async()=>{
    let receive;const calls=[],messages=[],scope={repo:'/fixture',owner:'state'};
    const panel={visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>panel},commands:{executeCommand:async(...args)=>{calls.push(args);if(args[0]==='localLatex.checkEnvironment')throw Error('原命令失败');}}};
    const services={style:()=>require('./review_style').defaults,session:()=> 's',questions:()=>[],directory:()=>[]};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:{get:(_,d)=>d}},services);
    await view.showEmpty(scope);view.focusSidebar('localLatex.exportCleanSource');
    assert(!messages.some(m=>m.type==='sidebarFocus'));await receive({type:'ready',instance:'page'});
    assert.equal(messages.findLast(m=>m.type==='sidebarFocus').command,'localLatex.exportCleanSource');
    const message={type:'projectCommand',instance:'page',...scope,session:'s',command:'localLatex.exportCleanSource'};
    await receive({...message,repo:'/other'});await receive({...message,session:'old'});await receive({...message,command:'workbench.action.closeWindow'});assert.equal(calls.length,0);
    for(const [,command] of require('./quick_actions').ACTIONS)await receive({...message,command});
    assert.deepEqual(calls,require('./quick_actions').ACTIONS.map(([,command])=>[command]));
    assert(messages.some(m=>m.type==='projectResult' && m.error && m.message==='原命令失败'));
});

test('final review is available with and without a candidate',async()=>{
    let receive;const calls=[],messages=[];
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data={original:'old',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[],questions:[]},options:[]};
    const panel={visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>panel}};
    const state={get:(_,fallback)=>fallback,update:async()=>{}};
    const services={read:async()=>data,session:()=> 's',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],questions:()=>[],
        finalReview:async scope=>{calls.push(['review',scope.repo]);return 'done';},editFinalRequirements:async scope=>calls.push(['requirements',scope.repo])};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);
    view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'finalReview',instance:'page',repo:c.repo,owner:c.owner});
    await receive({type:'editFinalRequirements',instance:'page',repo:'/other',owner:c.owner});
    await view.showEmpty(c);await receive({type:'emptyReady',instance:'empty'});
    await receive({type:'editFinalRequirements',instance:'empty',repo:c.repo,owner:c.owner,session:'s'});
    await receive({type:'finalReview',instance:'empty',repo:c.repo,owner:c.owner,session:'s'});
    assert.deepEqual(calls,[['review','/fixture'],['requirements','/fixture'],['review','/fixture']]);
    assert.equal(messages.findLast(m=>m.type==='emptyResult').message,'done');
});

test('empty review without a session still initializes final review controls',async()=>{
    let receive, called=false;const messages=[];
    const panel={visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:"vscode:",asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>panel}};
    const services={style:()=>require('./review_style').defaults,session:()=>undefined,questions:()=>[],directory:()=>[],finalReview:async()=>{called=true;}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:{get:(_,fallback)=>fallback}},services);
    await view.showEmpty({repo:'/fixture',owner:'state'});
    await receive({type:'emptyReady',instance:'page'});
    assert.equal(messages.findLast(m=>m.type==='emptyContent').scope.repo,'/fixture');
    await receive({type:'finalReview',instance:'page',repo:'/fixture',owner:'state'});
    assert.equal(called,true);
});

test('empty review opens and updates PDFs for its exact project',async()=>{
    let receive;const calls=[],messages=[];
    const panel={visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:"vscode:",asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>panel}};
    const services={style:()=>require('./review_style').defaults,session:()=> 's',questions:()=>[],directory:()=>[],reopen:async c=>{calls.push(['open',c.repo]);return '已打开';},updateAll:async c=>{calls.push(['update',c.repo]);return '已更新';}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:{get:(_,fallback)=>fallback}},services);
    await view.showEmpty({repo:'/fixture',owner:'state'});await receive({type:'emptyReady',instance:'page'});
    assert.match(panel.webview.html,/打开所有 PDF/);assert.match(panel.webview.html,/更新所有 PDF/);
    await receive({type:'reopen',instance:'page',repo:'/other',owner:'state',session:'s'});
    await receive({type:'reopen',instance:'page',repo:'/fixture',owner:'state',session:'s'});
    await receive({type:'updateAll',instance:'page',repo:'/fixture',owner:'state',session:'s'});
    assert.deepEqual(calls,[['open','/fixture'],['update','/fixture']]);
    assert.equal(messages.findLast(m=>m.type==='emptyResult').message,'已更新');
});

test('batch eligibility excludes deferred, conflicting and unready items', () => {
    assert.equal(batchEligible({}),true);
    for (const item of [{postponed:true},{conflict:true},{source_match:false},{readiness:{ready:false}}]) assert.equal(batchEligible(item),false);
});

test('batch result check is read only and ignores a different project', async () => {
    let receive, checks=0, writes=0;const messages=[];
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'old',source_match:true,edit:{file:'main.tex',kind:'manuscript',scope_policy:'group',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'new',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        checkLastBatch:async scope=>{checks++;assert.equal(scope.repo,c.repo);return [{id:'1',version:'v1',option:'A',result:'仍待审'}];},acceptBatch:async()=>{writes++;}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    assert.equal(messages.findLast(m=>m.type==='content').data.edit.scope_policy,'group');
    await receive({type:'checkLastBatch',instance:'page',repo:'/other',owner:'state'});assert.equal(checks,0);
    await receive({type:'checkLastBatch',instance:'page',repo:'/fixture',owner:'state'});assert.equal(checks,1);assert.equal(writes,0);
    assert.equal(messages.findLast(m=>m.type==='batchCheck').rows[0].result,'仍待审');
});

test('batch preflight returns exact conflicts without accepting a subset', async () => {
    let receive,calls=0;const messages=[];
    const make=id=>({c:{repo:'/fixture',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'old',source_match:true,edit:{file:'main.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'new',changes:[]}]}});
    const records=new Map(['1','2'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=> 's',read:async c=>records.get(c.id).data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        acceptBatch:async()=>{calls++;const error=Error('preflight');error.batchConflicts=[{id:'1',other:'2',error:'ranges overlap'}];throw error;}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'},{id:'2',version:'v1',option:'A'}]});
    assert.equal(calls,1);assert.deepEqual(messages.findLast(m=>m.type==='batchConflicts').conflicts,[{id:'1',other:'2',error:'ranges overlap'}]);
    assert([...records.values()].every(row=>row.data.edit.status==='pending'));
});

test('select all persists and redraws once while preserving choices and eligibility', () => {
    const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    for (const mode of ['filtered','unfiltered','questionSelectAll']) {
        const type=mode==='questionSelectAll' ? mode : 'selectAll';
        const selection=new Map([['1',{id:'1',version:'v1',option:'C'}]]);let saves=0,renders=0;
        const one={checked:true,disabled:false},two={checked:false,disabled:false},blocked={checked:false,disabled:true};
        const choices=[{dataset:{directoryItem:'1'},value:'A'},{dataset:{directoryItem:'2'},value:'B'},{dataset:{directoryItem:'3'},value:'A'}];
        const checks=[one,two,blocked];checks.forEach((check,i)=>{check.nextElementSibling=choices[i];check.closest=()=>({dataset:{questionTarget:String(i+1),questionVersion:'v'+(i+1)}});});
        choices.forEach((node,i)=>{node.previousElementSibling=checks[i];});
        const context={type,batchSelection:selection,directoryItems:[1,2,3].map(i=>({id:String(i),version:'v'+i,postponed:i===3,option:'A'})),
            filterItems,batchEligible,current:{id:'2'},preview:'B',navigationFilter:{query:'',kind:'',notes:false,queue:'all'},
            saveBatchSelection:()=>saves++,selectedCount:()=>renders++,$:id=>id==='directoryResults'?{querySelectorAll:()=>mode==='filtered'?choices:[]}:{querySelectorAll:()=>checks.filter(check=>!check.disabled)}};
        const marker="    if (type === '"+type+"') {",start=source.indexOf(marker),end=source.indexOf('\n    if (type ===',start+marker.length);
        vm.runInNewContext('(function(){'+source.slice(start,end)+'})()',context);
        assert.deepEqual([...selection.values()].map(item=>[item.id,item.version,item.option]),[['1','v1','C'],['2','v2','B']]);
        assert.equal(saves,1);assert.equal(renders,1);
        if (mode==='filtered') assert.equal(two.checked,true);
        assert.equal(blocked.checked,false);
    }
});

test('one click sends only the selected option or the current edited candidate',()=>{
    const vm=require('node:vm'),source=require('node:fs').readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const messages=[],nodes={'edit-B':{value:'new draft'}};
    assert.doesNotMatch(source,/showModal|confirmChoice/);
    const context={choice:undefined,current:{repo:'/paper',owner:'file',id:'2',version:'v1'},currentSession:'batch',instance:'page',directoryItems:[],data:{original:'original',edit:{file:'main.tex'}},
        options:[{label:'A',after:'first'},{label:'B',after:'second'}],colorRevisions:new Map(),$:id=>nodes[id],
        keepReading:f=>f(),renderReadings(){},buttons(){},status(){},send:(type,m)=>messages.push([type,m.option,m.value])};
    const start=source.indexOf('function chooseOption(');
    vm.runInNewContext(source.slice(start,source.indexOf("$('switchDraft').addEventListener",start)),context);
    const button={dataset:{action:'accept'},isConnected:true,title:'check'};
    nodes.acceptChoice=button;
    const command={instance:'page',session:'batch',c:{...context.current}};
    context.acceptSelection(command);
    context.requestAcceptance(button);assert.equal(messages.length,0);
    context.chooseOption('B');assert.equal(messages.length,0);
    for (const change of [{instance:'retired'},{session:'other'},{c:{...command.c,version:'v2'}},{c:{...command.c,id:'3'}}])
        context.acceptSelection({...command,...change});
    button.disabled=true;context.acceptSelection(command);button.disabled=false;
    context.requestAcceptance({...button,disabled:true});context.requestAcceptance({...button,isConnected:false});
    assert.equal(messages.length,0);
    context.requestAcceptance(button);
    assert.deepEqual(messages,[['accept','B',undefined]]);
    button.dataset={action:'saveAccept',option:'B'};
    nodes['edit-B'].value='changed';context.requestAcceptance(button);
    assert.deepEqual(messages[1],['saveAccept','B','changed']);
    button.dataset={action:'accept'};
    context.acceptSelection(command);
    context.chooseOption(undefined);context.acceptSelection(command);
    assert.deepEqual(messages.slice(2),[['accept','B',undefined]]);
});

test('same-point insertion ordering preserves other targets and exact selected text', () => {
    const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const batchSelection=new Map([['1',{id:'1',version:'v1',option:'B'}],['x',{id:'x',version:'v1',option:'A'}],['2',{id:'2',version:'v1',option:'A'}]]);
    const directoryItems=[{id:'1',version:'v1',file:'m.tex',insertion:{position:5,options:[{label:'B',after:'\\item First.\n'}]}},
        {id:'x',version:'v1',file:'m.tex'}, {id:'2',version:'v1',file:'m.tex',insertion:{position:5,options:[{label:'A',after:'\\item Second.\n'}]}}];
    let saves=0,renders=0;const context={batchSelection,directoryItems,staleBatchSelections:()=>[],saveBatchSelection:()=>saves++,selectedCount:()=>renders++};
    const start=source.indexOf('function insertionGroups()'),end=source.indexOf('function selectedCount()',start);vm.runInNewContext(source.slice(start,end),context);
    assert.equal(context.insertionGroups()[0].items.map(row=>row.after).join(''),'\\item First.\n\\item Second.\n');
    context.moveInsertion('2',-1);assert.deepEqual([...batchSelection.keys()],['2','x','1']);assert.equal(saves,1);assert.equal(renders,1);
    assert.equal(context.insertionGroups()[0].items.map(row=>row.after).join(''),'\\item Second.\n\\item First.\n');
});

test('question feedback scope combines identity, status, purpose and hold filters', () => {
    const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const q1={id:'Q1',file:'r.txt',quote:'first'},q2={id:'Q2',file:'r.txt',quote:'second'},k1=JSON.stringify([q1.id,q1.file,q1.quote]);
    const fields={notesPurpose:{value:'revision'},notesState:{value:'open'},notesHeld:{value:'held'},notesScope:{value:'question'}};
    const context={selectedQuestion:k1,questionRows:[{key:k1,entries:[{id:'1'},{id:'shared'}]},{key:'q2',entries:[{id:'2'},{id:'shared'}]}],directoryItems:[],batchSelection:new Map(),current:{id:'1'},$:id=>fields[id]};
    const start=source.indexOf('function questionItemIds()'),end=source.indexOf('\nfunction renderFeedbackManager()',start);
    vm.runInNewContext(source.slice(start,end)+'\nthis.match=noteInScope;this.origin=noteQuestionOrigin;',context);
    const note={id:'shared',note:{status:'open',held:true,purpose:'revision'}};
    assert.equal(context.match(note),true);assert.match(context.origin(note),/仅挂关联项/);
    note.note.display_context={kind:'question',question:q2};assert.match(context.origin(note),/其他问题专属批注/);
    note.note.display_context.question=q1;assert.match(context.origin(note),/本问题专属批注/);
    assert.equal(context.match({...note,id:'2'}),false);fields.notesHeld.value='active';assert.equal(context.match(note),false);
    fields.notesHeld.value='';fields.notesState.value='addressed-pending-review';assert.equal(context.match(note),false);
});

test('question history reads only retained versions of the linked item', async () => {
    let receive; const messages=[],calls=[],c={repo:'/fixture',owner:'state',id:'1',version:'v2'};
    const data={original:'new original',edit:{file:'main.tex',kind:'manuscript',versions:['v1','v2'],requests:[],questions:[]},options:[{label:'A',after:'new'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const state={get:(_,fallback)=>fallback,update:async()=>{}};
    const services={read:async()=>data,session:()=> 'session',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        questions:()=>[{key:'q',question:{id:'Q',file:'review.txt',quote:'question'},snapshot:'[]',entries:[{id:'1',version:'v2',versions:['v1','v2']}]}],
        inspectVersion:async(scope,id,version)=>{calls.push([scope,id,version]);return {original:'old original',options:[{label:'A',after:'old',reason:'not displayed'}]};}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const request={type:'historyVersion',instance:'page',repo:c.repo,owner:c.owner,session:'session',questionKey:'q',target:'1',targetVersion:'v2',historyVersion:'v1'};
    await receive(request);assert.equal(calls.length,1);assert.deepEqual(messages.findLast(m=>m.type==='historyVersion').options,[{label:'A',after:'old'}]);
    await receive({...request,historyVersion:'other'});await receive({...request,target:'2'});await receive({...request,session:'other'});assert.equal(calls.length,1);
});

test('unbound history uses retained versions and rechecks ownership after reading', async () => {
    let receive, rows=[], version='v2', session='s', finish;
    const messages=[], calls=[], c={repo:'/fixture',owner:'state',id:'1',version:'v2'};
    const data={original:'new',edit:{file:'main.tex',kind:'manuscript',versions:['v1','v2'],generation:3,requests:[],questions:[]},options:[{label:'A',after:'new'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const state={get:(_,fallback)=>fallback,update:async()=>{}};
    const services={read:async()=>data,session:()=>session,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[{id:'1',version,questions:[],kind:'manuscript',file:'main.tex'}],questions:()=>rows,
        inspectVersion:async()=>{calls.push(1);return await new Promise(resolve=>{finish=resolve;});}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    assert.deepEqual(messages.findLast(m=>m.type==='content').directory[0].versions,['v1','v2']);
    assert.equal(messages.findLast(m=>m.type==='content').directory[0].generation,3);
    const request={type:'historyVersion',instance:'page',repo:c.repo,owner:c.owner,session:'s',questionKey:'__unbound__',target:'1',targetVersion:'v2',historyVersion:'v1'};
    let pending=receive(request);finish({original:'old',options:[{label:'A',after:'old',reason:'hidden'}]});await pending;
    assert.deepEqual(messages.findLast(m=>m.type==='historyVersion').options,[{label:'A',after:'old'}]);
    pending=receive(request);rows=[{key:'q',question:{id:'Q',file:'r.txt',quote:'q'},snapshot:'[]',entries:[{id:'1',version:'v2',versions:['v1','v2']}]}];finish({original:'stale',options:[]});await pending;
    assert.equal(messages.filter(m=>m.type==='historyVersion').length,1);
    rows=[];pending=receive(request);version='v3';finish({original:'stale',options:[]});await pending;
    assert.equal(messages.filter(m=>m.type==='historyVersion').length,1);
    version='v2';pending=receive(request);session='next';finish({original:'stale',options:[]});await pending;
    assert.equal(messages.filter(m=>m.type==='historyVersion').length,1);assert.equal(calls.length,4);
});

test('finish rejects a queued action from the previously displayed project', async () => {
    let receive; const calls=[];
    const a={repo:'/fixture-a',owner:'state',id:'1',version:'v1'}, b={...a,repo:'/fixture-b',version:'v2'};
    const data=c=>({original:'Old',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:[c.version],requests:[],questions:[]},options:[]});
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const services={read:async c=>data(c),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],questions:()=>[],finish:async c=>calls.push(c)};
    const view=createWorkbench(vscode,{subscriptions:[]},services);
    view.setRecords(new Map([['1',{c:a,data:data(a)}]])); await view.show(a); await receive({type:'ready',instance:'page'});
    view.setRecords(new Map([['1',{c:b,data:data(b)}]])); await view.show(b);
    await receive({type:'finish',instance:'page',...a}); assert.deepEqual(calls,[]);
    await receive({type:'finish',instance:'page',...b}); assert.deepEqual(calls,[b]);
});

test('same version readiness refresh reaches client without replacing drafts', async () => {
    const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    let receive; const messages=[]; const c={repo:'/fixture',owner:'state',id:'a',version:'v1'};
    const data={original:'old',source_match:true,response_readiness:{ready:true},edit:{file:'reply.tex',kind:'response',versions:['v1'],requests:[],questions:[]},options:[]};
    const records=new Map([['a',{c,data:structuredClone(data)}]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const state={get:(_,fallback)=>fallback,update:async()=>{}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],questions:()=>[]};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(records);await view.show(c);await receive({type:'ready',instance:'page'});
    const accept={dataset:{action:'accept'},hasAttribute:()=>true,disabled:false}, reject={dataset:{action:'reject'},hasAttribute:()=>true,disabled:false};
    const elements={note:{value:''},blockSource:{},acceptChoice:accept,choiceStatus:{},previewState:{},operationStatus:{},stashChoice:{value:''},notePurpose:{value:''}};
    const client={data:structuredClone(data),draft:{A:'unsaved'},keepReading:f=>f(),renderNotes(){},renderQuestions(){},renderFeedbackManager(){},
        phaseOnly:false,waiting:false,coordinating:false,unavailable:false,conflict:false,actionNames:{accept:'接收',reject:'拒绝'},passiveActions:new Set(),coordinatedWrites:new Set(),sideBusy:new Set(),
        directoryItems:[{id:c.id,unheld_requests:2}],choice:'A',transactionBlocked:false,options:[{label:'A'}],stashes:[],editingNote:null,selectionStale:false,current:c,selectedCount(){},hasDraft:()=>false,$:id=>elements[id],
        document:{querySelector:()=>({disabled:false}),querySelectorAll:selector=>selector==='button[data-write]'||selector==='button[data-action]'?[accept,reject]:selector==='[data-action="accept"],[data-action="saveAccept"]'?[accept]:[]}};
    const buttonStart=source.indexOf('function buttons()'),buttonEnd=source.indexOf('\nfunction style(',buttonStart);
    vm.runInNewContext(source.slice(buttonStart,buttonEnd),client);
    const start=source.indexOf("    if (message.type === 'notes')"),end=source.indexOf("    if (message.type === 'noteSaved'",start);
    const consume=vm.runInNewContext('(message)=>{'+source.slice(start,end)+'}',client);
    for(const ready of [false,true]) {records.get('a').data.response_readiness={ready,reason:'waiting',blockers:['1']};view.sync(records,c);const message=messages.findLast(m=>m.type==='notes');consume(message);assert.equal(client.data.response_readiness.ready,ready);assert.equal(accept.disabled,false);assert.equal(reject.disabled,false);assert.equal(client.draft.A,'unsaved');}
    records.get('a').data.edit.freshness='needs-recheck';records.get('a').data.edit.deps=['1'];view.sync(records,c);consume(messages.findLast(m=>m.type==='notes'));
    assert.equal(elements.previewState.textContent,'已选 A');assert.match(elements.choiceStatus.textContent,/2 条未暂留批注/);
    assert.match(elements.operationStatus.textContent,/依赖已变化，需复核.*1/);assert.equal(accept.disabled,false);assert.equal(client.draft.A,'unsaved');
    delete records.get('a').data.edit.freshness;view.sync(records,c);consume(messages.findLast(m=>m.type==='notes'));assert.doesNotMatch(elements.operationStatus.textContent,/需复核/);
});

test('question stage permits preparing a response while associations need review', () => {
    const vm=require('node:vm'),fs=require('node:fs'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const prepare={},root={dataset:{},querySelector:()=>prepare},text={};
    const row={key:'q',question:{id:'Q1'},entries:[{id:'1'}],phase:'正文审核中',readiness:{ready:true,reason:'关联问题待核对',blockers:[]}};
    const c={questionRows:[row],reviewMode:'question',selectedQuestion:'q',current:{id:'1'},$:id=>id==='questionStage'?root:text};
    const start=source.indexOf('function renderQuestionStage('),end=source.indexOf('\nfunction questionEntries(',start);
    vm.runInNewContext(source.slice(start,end),c);c.renderQuestionStage();assert.equal(prepare.hidden,false);
    row.phase='回复审核中';row.needsReview=true;c.renderQuestionStage();assert.equal(prepare.textContent,'准备回复返修');
});

test('page actions pass displayed project to handoff and backup retry', async () => {
    let receive;const calls=[],c={repo:'/paper-a',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Old',edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[],questions:[]},options:[{label:'A',after:'New'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const services={read:async()=>data,session:()=> 's',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],handoff:async scope=>calls.push(['handoff',scope]),retryBackup:scope=>calls.push(['retry',scope]),backupStatus:scope=>{calls.push(['status',scope]);return {};}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'handoff',instance:'page',id:'1',version:'v1'});await receive({type:'retryBackup',instance:'page',id:'1',version:'v1'});
    assert.deepEqual(calls.find(x=>x[0]==='handoff')[1],{repo:c.repo,owner:c.owner});assert.deepEqual(calls.find(x=>x[0]==='retry')[1],c);assert.equal(calls.find(x=>x[0]==='status')[1].repo,c.repo);
});

test('adaptation picker starts empty and explains when no request needs adaptation', () => {
    const vm=require('node:vm'), fs=require('node:fs'), source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const elements={notesScope:{value:'all'},notesStatus:{},notesDialog:{open:false,show(){this.open=true;}}};
    const selected=new Map([['other',{}]]), context={showSettings:id=>elements[id].show(),current:{id:'1'},noteSelection:selected,adaptingFeedback:false,saveNoteSelection(){},renderFeedbackManager(){},
        feedbackRows:[],noteInScope:()=>true,adaptationState:n=>n.state,$:id=>elements[id]};
    const start=source.indexOf('function openAdaptation()'),end=source.indexOf('\nfunction send(',start);
    vm.runInNewContext(source.slice(start,end),context); context.openAdaptation();
    assert.equal(context.adaptingFeedback,true);
    assert.equal(selected.size,0); assert.equal(elements.notesScope.value,'current');
    assert.match(elements.notesStatus.textContent,/没有待处理批注/); assert(elements.notesDialog.open);
    context.feedbackRows=[{note:{state:'适配结果待审核'}}]; context.openAdaptation();
    assert.match(elements.notesStatus.textContent,/没有需要重新适配/);
    context.feedbackRows=[{note:{state:'需要重新适配'}}]; context.openAdaptation();
    assert.match(elements.notesStatus.textContent,/请选择/);
});

test('adaptation status tracks exact saved ranges, source changes and held purposes', () => {
    const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const note={id:'n',version:'old',text:'request',side:'original'}, option={label:'A',after:'same text'};
    const mapping={request:'n',request_version:'old',request_text:'request',option:'A',start:0,end:4,quote:'same',status:'partial',explanation:'Partial change'};
    const context={data:{source_match:true,fulfillment:[mapping],feedback_associations:[]},options:[option],hasDraft:()=>false,$:()=>({value:''}),esc:String};
    const start=source.indexOf('function validFulfillments('),end=source.indexOf('\nfunction visibleFeedback(',start);
    vm.runInNewContext(source.slice(start,end),context);
    assert.equal(context.adaptationState(note),'适配结果待审核');
    note.source_stale=true;assert.equal(context.adaptationState(note),'适配结果待审核');assert.match(context.fulfillmentText(note),/Partial change/);delete note.source_stale;
    context.data.block={text:'saved'};context.$=()=>({value:'draft'});assert.equal(context.adaptationState(note),'需要重新适配');assert.doesNotMatch(context.fulfillmentText(note),/Partial change/);delete context.data.block;
    mapping.start=5;assert.equal(context.adaptationState(note),'需要重新适配');mapping.start=0;
    mapping.end=100;mapping.quote='same text';assert.equal(context.adaptationState(note),'需要重新适配');mapping.end=4;mapping.quote='same';
    context.data.source_match=false;assert.equal(context.adaptationState(note),'需要重新适配');context.data.source_match=true;
    context.hasDraft=()=>true;assert.equal(context.adaptationState(note),'需要重新适配');context.hasDraft=()=>false;
    note.held=true;assert.equal(context.adaptationState(note),'已暂留');delete note.held;
    note.purpose='discussion';assert.equal(context.adaptationState(note),'保留原要求');delete note.purpose;
    context.data.fulfillment=[];context.data.feedback_associations=[{id:'n',version:'old'}];assert.equal(context.adaptationState(note),'已关联当前内容');
    note.source_stale=true;assert.equal(context.adaptationState(note),'需要重新适配');
    delete note.source_stale;context.data.feedback_associations=[];
    for (const kind of ['question','translation']) {note.display_context={kind,quote:'same'};assert.equal(context.adaptationState(note),'需要重新适配');}
});

test('operation feedback follows a visible action and falls back when its action leaves view', () => {
    const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    let placed; const statusNode={isConnected:true}, page={appendChild:node=>{placed='page';assert.equal(node,statusNode);}};
    let rect={top:200,bottom:230,left:10,right:300,width:290,height:30};
    const anchor={isConnected:true,getBoundingClientRect:()=>rect,after:node=>{placed='action';assert.equal(node,statusNode);}};
    const c={repo:'fixture',owner:'state',id:'1'}, target={item:JSON.stringify([c.repo,c.owner,c.id]),anchor};
    const context={feedbackNode:statusNode,feedbackTargets:new Map([['accept',target]]),localFeedback:target,current:c,innerWidth:1000,innerHeight:600,$:id=>{assert.equal(id,'pageFeedback');return page;}};
    const start=source.indexOf('function status('),end=source.indexOf('\nfunction feedbackFor(',start);
    const show=vm.runInNewContext('('+source.slice(start,end)+')',context);
    show('Blocked by a dirty source',true,'accept');assert.equal(placed,'action');assert.equal(statusNode.className,'error');
    rect={...rect,top:800,bottom:830};show('Blocked by a dirty source',true,'accept');assert.equal(placed,'page');
    rect={...rect,top:200,bottom:230};context.current={...c,id:'2'};show('Earlier result',true,'accept');assert.equal(placed,'page');
});

test('question option selection ignores controls and selected text while supporting keyboard', () => {
    const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    let selection={isCollapsed:true}, chosen=0, prevented=0;const handlers={};
    const node={addEventListener:(type,fn)=>{handlers[type]=fn;}};
    const bind=vm.runInNewContext('('+source.slice(source.indexOf('function bindQuestionOption('),source.indexOf('\nfunction renderQuestionMode(',source.indexOf('function bindQuestionOption(')))+')',{getSelection:()=>selection});
    bind(node,()=>chosen++);
    handlers.click({target:{closest:()=>null}});assert.equal(chosen,1);
    handlers.click({target:{closest:()=>({})}});assert.equal(chosen,1);
    selection={isCollapsed:false};handlers.click({target:{closest:()=>null}});assert.equal(chosen,1);
    handlers.keydown({target:node,key:'Enter',preventDefault:()=>prevented++});
    handlers.keydown({target:node,key:' ',preventDefault:()=>prevented++});
    handlers.keydown({target:{},key:'Enter',preventDefault:()=>prevented++});
    assert.equal(chosen,3);assert.equal(prevented,2);
});

test('question entries use open note counts from their respective data contracts', () => {
    const fs=require('node:fs'),vm=require('node:vm');
    const source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const notes=[{status:'open',text:'keep'},{status:'resolved',text:'old'}];
    const context={selectedQuestion:'__unbound__',questionRows:[{key:'q',entries:[{id:'linked',requests:notes,card:{}},{id:'closed',requests:[]}]}],directoryItems:[{id:'linked',requests:1},{id:'unbound',requests:2},{id:'empty',requests:0}]};
    const entries=vm.runInNewContext('('+source.slice(source.indexOf('function questionEntries('),source.indexOf('\nfunction questionEntryDraft(',source.indexOf('function questionEntries(')))+')',context);
    assert.deepEqual(Array.from(entries(),item=>[item.id,item.openRequests,item.requests]),[['unbound',2,2],['empty',0,0]]);
    context.selectedQuestion='q';const linked=entries();assert.equal(linked[0].openRequests,1);assert.equal(linked[0].requests,notes);
});

test('question card controls reflect coordination and their own target state', () => {
    const fs=require('node:fs'),vm=require('node:vm');
    const source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const context={current:{id:'1',version:'v1'},data:{source_match:false},waiting:false,coordinating:false,unavailable:true,conflict:true,transactionBlocked:false};
    const disabled=vm.runInNewContext('('+source.slice(source.indexOf('function cardButtonDisabled('),source.indexOf('\nfunction buttons()',source.indexOf('function cardButtonDisabled(')))+')',context);
    const button=(id,intent,mismatch=false)=>({dataset:{target:id,targetVersion:'v1',intent,targetMismatch:String(mismatch)}});
    assert(disabled(button('1','accept')));assert(disabled(button('1','preview')));
    assert(!disabled(button('2','accept')));assert(!disabled(button('2','preview')));
    context.data.source_match=true;assert(disabled(button('1','accept')));assert(!disabled(button('1','preview')));assert(!disabled(button('2','accept')));
    assert(disabled(button('2','accept',true)));assert(disabled(button('2','preview',true)));
    assert(!disabled(button('2','editToggle',true)));assert(!disabled(button('2','optionNote',true)));
    context.coordinating=true;assert(!disabled(button('2','accept')));assert(!disabled(button('2','preview')));assert(!disabled(button('2','editToggle')));assert(!disabled(button('2','optionNote')));
    context.waiting=true;for(const intent of ['accept','preview','editToggle','optionNote']) assert(disabled(button('2',intent)));
    context.waiting=false;context.coordinating=false;assert(!disabled(button('2','accept')));
    context.transactionBlocked=true;assert(disabled(button('2','accept')));assert(!disabled(button('2','preview')));
});

test('question card actions route only to the exact linked item, version and session', async () => {
    let receive, session='batch', gate;
    const messages=[], calls=[];
    const one={repo:'/fixture',owner:'owner',id:'1',version:'v1'}, two={...one,id:'2',version:'v2'};
    const data=id=>({id,version:id==='1'?'v1':'v2',original:'old '+id,source_match:true,edit:{file:id+'.tex',kind:'manuscript',versions:[id==='1'?'v1':'v2'],requests:[],questions:[{id:'Q',file:'r',quote:'same'}]},options:[{label:'A',after:'new '+id,reason:'A',changes:[]}]});
    const records=new Map([['1',{c:one,data:data('1')}],['2',{c:two,data:data('2')}]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showWarningMessage:async()=>undefined,createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const values={},state={get:(k,fallback)=>values[k]??fallback,update:async(k,v)=>{values[k]=v;}};
    const services={session:()=>session,read:async c=>{if(gate && c.id==='2') await gate;return structuredClone(records.get(c.id).data);},style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],questions:()=>[{key:'q',snapshot:'[]',entries:[{id:'1',version:'v1'},{id:'2',version:'v2'}]}],preview:async (...args)=>calls.push(args)};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(records);await view.show(one);await receive({type:'ready',instance:'page'});
    const action={type:'questionCard',instance:'page',repo:one.repo,owner:one.owner,id:'1',version:'v1',session:'batch',questionKey:'q',target:'2',targetVersion:'v2',option:'A',intent:'preview'};
    await receive({...action,targetVersion:'old'});assert.equal(view.active.id,'1');assert(messages.some(m=>m.error));
    await receive({...action,session:'old'});assert.equal(view.active.id,'1');
    await receive({...action,option:'B'});assert.equal(view.active.id,'1');
    const draft={c:one,drafts:{A:'unsaved candidate'},blockDraft:'unsaved source',note:'unsaved note',purpose:'personal'};
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:true,state:draft});
    const switching=receive(action);
    await new Promise(setImmediate);
    const {token}=messages.findLast(m=>m.type==='switchDraft');
    await receive({type:'switchDraft',instance:'other',token,answer:'discard'});
    await receive({type:'switchDraft',instance:'page',token,answer:'stay'});
    await switching;assert.equal(view.active.id,'1');assert.equal(calls.length,0);
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:false,noteDirty:false,state:draft});
    await receive(action);assert.equal(view.active.id,'2');
    const intent=messages.findLast(m=>m.pendingCardAction)?.pendingCardAction;
    assert.equal(intent.c.id,'2');assert.equal(intent.c.version,'v2');assert.equal(intent.option,'A');assert.equal(calls.length,0);
    session='new batch';await receive({type:'cardActionClaim',instance:'page',token:intent.token});assert(!messages.some(m=>m.type==='cardActionGrant'));
    session='batch';await receive({type:'cardActionClaim',instance:'other',token:intent.token});assert(!messages.some(m=>m.type==='cardActionGrant'));
    await receive({type:'cardActionClaim',instance:'page',token:intent.token});
    await receive({type:'cardActionClaim',instance:'page',token:intent.token});
    assert.equal(messages.filter(m=>m.type==='cardActionGrant').length,1);
    await receive({type:'preview',instance:'page',repo:two.repo,owner:two.owner,id:'2',version:'v2',option:'A'});
    assert.equal(calls.length,1);assert.equal(calls[0][0].id,'2');
    await view.show(one);let release;gate=new Promise(resolve=>{release=resolve;});
    const pending=receive(action);await Promise.resolve();await view.show(one);release();await pending;
    assert.equal(view.active.id,'1');assert.equal(calls.length,1);assert(messages.some(m=>m.error && m.message.includes('取消')));
    gate=undefined;
    await receive({...action,intent:'open',option:undefined});
    const opened=messages.findLast(m=>m.pendingCardAction)?.pendingCardAction;
    assert.equal(opened.intent,'open');assert.equal(opened.c.id,'2');assert.equal(opened.c.version,'v2');
    await receive({type:'cardActionClaim',instance:'page',token:opened.token});
    assert.equal(messages.findLast(m=>m.type==='cardActionGrant').action.intent,'open');
    values.reviewPostponed={[JSON.stringify(['/fixture','owner','batch'])]:['1']};
    await receive({...action,id:'2',version:'v2',target:'1',targetVersion:'v1',intent:'accept'});
    assert(messages.findLast(m=>m.type==='result')?.message.includes('已暂缓'));
});

test('translation queue groups original and options, drops obsolete views and shares a live PDF request', async t => {
    const calls=[],saved=new Map();
    const storage={get:(k,f)=>saved.get(k)??f,update:async(k,v)=>saved.set(k,v)};
    const services={translateMany:async (items,provider,repo)=>{
        calls.push([provider,repo,items.map(i=>i.key)]);
        return items.map(i=>({text:'译 '+i.key}));
    }};
    const open=()=>{
        const q=require('./review_translation').createQueue(services,storage,()=>{});
        t.after(()=>q.dispose());return q;
    };
    const q=open(), live=()=>true;
    let visible=true;
    const source={key:'original',text:'Source'};
    const option=label=>({key:label,option:label,kind:'candidate',text:'Identical'});
    const stale=q.request({key:'old',text:'Not visible'},'bing','p',()=>visible,0);
    const hidden=q.request(source,'bing','p',()=>visible,1);
    const shared=q.request(source,'bing','p',live,1);
    assert.equal(hidden,shared);
    visible=false;
    const labels=['A','B','C'];
    const answers=await Promise.all(labels.map(l=>q.request(option(l),'bing','p',live,l==='B'?0:2)));
    assert.equal(await stale,undefined);
    assert.deepEqual(calls,[['bing','p',['B','original','A','C']]]);
    assert.deepEqual(answers.map(a=>a.text),['译 A','译 B','译 C']);
    assert.equal((await shared).text,'译 original');
    const reopened=open();
    assert.equal((await reopened.request(option('B'),'bing','p',live,1)).text,'译 B');
    assert.equal(calls.length,1);
    await Promise.all([reopened.request(source,'bing','elsewhere',live,1),reopened.request(source,'deepl','p',live,1)]);
    assert.equal(calls.length,3);
    assert(!JSON.stringify([...saved]).includes('Identical'));
});

test('a foreground translation can finish before other work and rate limits stop queued automatic requests',async t=>{
    const calls=[];
    let release,started;
    const entered=new Promise(resolve=>{started=resolve;});
    const q=require('./review_translation').createQueue({translateMany:async items=>{
        calls.push(items.map(i=>i.text));
        if(calls.length===1) return new Promise(resolve=>{release=resolve;started();});
        return items.map(()=>({error:'HTTP 429',httpStatus:429,retryAfter:'60'}));
    }},undefined,()=>{});
    t.after(()=>q.dispose());
    const send=(text,priority)=>q.request({text},'bing','p',()=>true,priority);
    const first=send('old',1);await entered;
    const title=send('title',3);
    const next=await send('new',0);
    assert.equal(next.httpStatus,429);
    assert.match((await send('other',0)).error,/429/);
    release([{text:'旧'}]);await first;
    assert.match((await title).error,/429/);
    assert.deepEqual(calls,[['old'],['new']]);
});

test('verification stops the remaining single-text requests from the same manual click',async t=>{
    let calls=0;
    const q=require('./review_translation').createQueue({translateMany:async items=>{
        assert.equal(items.length,1);
        calls++;
        return [{error:'HTTP 401',httpStatus:401}];
    }});
    t.after(()=>q.dispose());
    const results=await Promise.all(['first','second','third','fourth'].map(text=>
        q.request({text},'google','p',()=>true,0,true)));
    assert.equal(calls,1);
    assert.equal(results[0].httpStatus,401);
    assert(results.slice(1).every(result=>result.error.includes('暂停自动翻译')));
});

test('translation verification requires manual action, warnings and errors never become persistent successes',async t=>{
    let calls=0;
    const store=new Map();
    const q=require('./review_translation').createQueue({translateMany:async items=>{
        calls++;
        if(calls===1) return items.map(()=>({error:'denied',httpStatus:403}));
        return [{text:'部分',warning:'incomplete'},{text:'成功'}];
    }},{get:(k,f)=>store.get(k)??f,update:async(k,v)=>store.set(k,v)},()=>{});
    t.after(()=>q.dispose());
    const send=(text,manual=false)=>q.request({text},'bing','p',()=>true,0,manual);
    assert.match((await send('one')).error,/denied/);
    assert.match((await send('two')).error,/暂停自动翻译/);
    assert.equal(store.size,0);
    await Promise.all([send('one',true),send('two',true)]);
    assert.equal(calls,2);
    assert.deepEqual([...store.values()][0].map(pair=>pair[1]),['成功']);
});

test('translation keeps candidate identity separate and reports a pure display formula', async () => {
    let receive; const calls=[],messages=[];
    const c={repo:'/translation',owner:'state',id:'1',version:'v1'};
    const data={version:'v1',original:'Option A: prose',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Option A: prose',reason:'A',changes:[]},{label:'B',after:'$$x=1$$',reason:'B',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=> 'fixture',directory:()=>[],translate:async(text,provider,item)=>{calls.push({text,kind:item.kind,option:item.option});return {text,noTranslation:item.option==='B'?'纯行间公式无需翻译。':undefined};}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const entries=[];
    const pdf=view.watchTranslations({original:data.original,options:data.options},c.repo,()=>true,values=>entries.push(values));
    await pdf.select('A');
    assert.equal(calls.length,0);
    await receive({type:'translate',instance:'page',id:'1',version:'v1'});await view.whenTranslationIdle();
    assert.equal(calls.length,3);assert.equal(calls[0].kind,undefined);assert.equal(calls[1].option,'A');
    assert.equal(entries.at(-1).original.text,data.original);
    assert.equal(entries.at(-1).A.text,data.options[0].after);
    assert.equal(entries.at(-1).B.noTranslation,'纯行间公式无需翻译。');
    await pdf.select('B');pdf.dispose();
    assert(messages.some(message=>message.key==='B' && message.noTranslation==='纯行间公式无需翻译。'));
    await receive({type:'translate',instance:'page',id:'1',version:'v1'});await view.whenTranslationIdle();assert.equal(calls.length,3);
});

test('PDF translation shares pending work, switches provider and ignores late results after close', async () => {
    let release,provider='one';
    const calls=[],entries=[];
    const services={autoTranslate:()=>true,provider:()=>provider,translate:async(text,source,item,repo)=>{
        calls.push([repo,source,item.key]);
        if(source==='one' && item.key==='original') await new Promise(resolve=>{release=resolve;});
        return source+':'+text;
    }};
    const card={original:'original',options:[{label:'A',after:'first'},{label:'B',after:'second'}]};
    const view=createWorkbench({},{subscriptions:[]},services);
    const pdf=view.watchTranslations(card,'/paper',()=>true,values=>entries.push(values));
    const initial=pdf.select('A'),next=pdf.select('B');
    await Promise.resolve();release();await Promise.all([initial,next]);
    assert.deepEqual(calls,[['/paper','one','original'],['/paper','one','B']]);
    assert.equal(entries.at(-1).B.text,'one:second');
    provider='two';await pdf.refresh();
    assert.equal(entries.at(-1).original.text,'two:original');
    assert.equal(entries.at(-1).B.text,'two:second');
    const late=pdf.select('A');pdf.dispose();const count=entries.length;
    await late;assert.equal(entries.length,count);
});

test('translation shows restoration warnings and supplier failure', async () => {
    let receive;const messages=[];
    const c={repo:'/translation',owner:'state',id:'1',version:'v1'},data={version:'v1',original:'Old text',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New text',reason:'A',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=> 'fixture',directory:()=>[],translate:async text=>{if(text==='Old text')return {text:'旧文',warning:'部分公式未完整还原'};throw Error('供应商不可用');}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'translate',instance:'page',id:'1',version:'v1'});await view.whenTranslationIdle();
    assert(messages.some(m=>m.type==='translationStatus'&&m.message.includes('部分公式未完整还原')));
    assert(messages.some(m=>m.type==='translation'&&m.key==='A'&&m.error==='供应商不可用'));
});

test('whole-card translation toggles insertions, original text and linked questions without re-requesting on hide', () => {
    const source=require('node:fs').readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const current={repo:'/fixture',owner:'state',id:'7',version:'v1'};
    const action={c:current,session:'batch',intent:'translate',token:'command'};
    const calls=[], nodes={translationLayout:{},originalZh:{},'zh-A':{},'zh-B':{},'zh-C':{},'zh-question0':{}};
    const client={current,currentSession:'batch',waiting:false,reviewMode:'paragraph',chinese:true,
        data:{original:'',edit:{questions:[{quote:'How many?'}]}},options:['A','B','C'].map(label=>({label,after:'Insert '+label})),
        translatedText:new Map(),paragraphClosed:new Set(),questionNodes:new Map(),send:type=>calls.push(type),
        $:id=>nodes[id],document:{body:{classList:{toggle(){}}},querySelectorAll:()=>Object.values(nodes).slice(1)},
        renderReadings(){},remember(){},observeQuestionTranslations(){}};
    const functions=source.match(/^function (?:translationSource|translationNode|setTranslationLayout|executeCardAction)\([^]*?^\}/gm);
    require('node:vm').runInNewContext(functions.join('\n'),client);
    const toggle=()=>{client.consumedCardAction=action.token;client.executeCardAction(action);};
    toggle();
    assert.deepEqual(calls,['translate']);
    for(const o of client.options) client.translatedText.set(o.label,{source:o.after,text:'译文 '+o.label});
    toggle();
    assert.equal(nodes.translationLayout.value,'hidden');
    assert(['A','B','C'].every(label=>nodes['zh-'+label].hidden));
    assert.deepEqual(calls,['translate']);
    toggle();
    assert(['A','B','C'].every(label=>!nodes['zh-'+label].hidden));
    assert.deepEqual(calls,['translate','translate']);
    for(const [key,text] of [['original','Existing text'],['question0','How many?']]) {
        client.data.original=key==='original'?text:'';
        client.translatedText.clear();
        client.translatedText.set(key,{source:text,text:'译文'});
        toggle();
        assert.equal(nodes.translationLayout.value,'hidden');
        toggle();
        assert.equal(nodes.translationLayout.value,'below');
    }
    assert.equal(calls.length,4);
    const closed=JSON.stringify([current.id,current.version,'A']);
    client.translatedText.clear();
    client.translatedText.set('A',{source:'Insert A',text:'译文 A'});
    client.paragraphClosed.add(closed);
    nodes['zh-A'].hidden=true;
    toggle();
    assert(!client.paragraphClosed.has(closed) && !nodes['zh-A'].hidden);
    client.translatedText.set('A',{source:'Previous A',text:'过期译文'});
    toggle();
    assert.equal(nodes.translationLayout.value,'below');
    assert.equal(calls.length,6);
});

test('automatic paragraph translation only requests visible source areas', async () => {
    let receive;const calls=[];
    const c={repo:'/visible',owner:'state',id:'1',version:'v1'},data={version:'v1',original:'Old text',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[],questions:[]},options:[{label:'A',after:'Visible text',reason:'A',changes:[]},{label:'B',after:'Hidden text',reason:'B',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>true,provider:()=> 'fixture',directory:()=>[],translate:async text=>{calls.push(text);return {text:'中文 '+text};}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});await view.whenTranslationIdle();assert.deepEqual(calls,[]);
    await receive({type:'paragraphTranslationView',instance:'page',...c,visible:['A']});await view.whenTranslationIdle();assert.deepEqual(calls,['Visible text']);
    await receive({type:'paragraphTranslationView',instance:'page',...c,visible:['original']});await view.whenTranslationIdle();assert.deepEqual(calls,['Visible text','Old text']);
    const seen=[];
    services.session=()=> 'batch';
    services.translateTitles=()=>seen.push(view.visibleTitles());
    const visible={type:'visibleTitles',instance:'page',...c,session:'batch',rows:[{id:'1',version:'v1'},{id:'1',version:'old'},{id:'2',version:'v1'}]};
    await receive({...visible,session:'past'});
    await receive({...visible,version:'old'});
    await receive(visible);
    await receive({...visible,rows:[]});
    assert.deepEqual(seen,[[{...c,session:'batch'}],[]]);
});

test('question translation requests use the displayed card identity and do not translate other cards', async () => {
    let receive, handoffs=0; const calls=[], messages=[], notes=[];
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'}, other={...c,id:'2',version:'v2'};
    const question={id:'Q',file:'review.txt',quote:'Explain this method.'}, questionKey=JSON.stringify([question.id,question.file,question.quote]);
    const make=(id,version)=>({version,original:'Original '+id,source_match:true,edit:{file:id+'.tex',kind:'manuscript',versions:[version],requests:[],questions:[question]},options:[{label:'A',after:'Changed '+id,reason:'A',changes:[]},{label:'B',after:'$$x=1$$',reason:'B',changes:[]}]});
    const one=make('1','v1'),two=make('2','v2');
    two.fact_evidence=[{option:'A',change_index:0,kind:'number',file:'evidence.txt',location_checked:true,quote:'42',start:0,end:2}];
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const state={get:(_k,fallback)=>fallback,update:async()=>{}};
    const services={read:async()=>one,session:()=> 'session',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=> 'fixture',directory:()=>[],questions:()=>[{key:questionKey,question,entries:[{id:'1',version:'v1'},{id:'2',version:'v2'}],snapshot:'[]'}],translate:async text=>{calls.push(text);return text==='$$x=1$$' ? {noTranslation:'纯行间公式无需翻译。'} : {text:'中文 '+text};},note:async (...args)=>notes.push(args),handoff:async target=>{assert.equal(target.id,'2');if (++handoffs===1) throw Error('offline');}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(new Map([['1',{c,data:one}],['2',{c:other,data:two}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    assert.deepEqual(messages.findLast(m=>m.type==='content').questions[0].entries.find(item=>item.id==='2').card.fact_evidence,two.fact_evidence);
    const viewKey=JSON.stringify(['session',questionKey,'full','question']), displayKey=JSON.stringify(['session',questionKey,'2','v2','candidate','A','full','Changed 2']);
    await receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:viewKey,visible:[displayKey]});
    await receive({type:'questionTranslate',instance:'page',...c,session:'session',questionKey,target:'2',targetVersion:'v2',side:'candidate',option:'A',viewStyle:'full',source:'Changed 2',view:viewKey,displayKey,retry:true});
    await view.whenTranslationIdle();
    assert.deepEqual(calls,['Changed 2']);
    assert(messages.some(m=>m.type==='questionTranslation' && m.target==='2' && m.targetVersion==='v2' && m.option==='A' && m.text==='中文 Changed 2'));
    await receive({type:'note',instance:'page',...c,side:'translation',provider:'fixture',questionTranslationKey:displayKey,questionTarget:'2',questionTargetVersion:'v2',questionKey,questionSide:'candidate',option:'A',questionSource:'Changed 2',questionViewStyle:'full',session:'session',value:'中文 Changed 2',start:0,end:2,text:'核对译文'});
    assert.equal(notes[0][0].id,'2');assert.equal(notes[0][0].version,'v2');
    assert.equal(notes[0][1].option,'A');assert.equal(notes[0][1].quote,'Changed 2');assert.equal(notes[0][1].display_context.quote,'中文');
    assert.deepEqual(notes[0][1].display_context.review_question,question);
    const sourceKey=JSON.stringify(['session',questionKey,'2','v2','candidate','A','full','Changed 2']);
    await receive({type:'note',instance:'page',...c,side:'candidate',questionSourceKey:sourceKey,questionTarget:'2',questionTargetVersion:'v2',questionKey,option:'A',questionSource:'Changed 2',questionViewStyle:'full',session:'session',value:'Changed 2',start:0,end:7,text:'核对原文'});
    assert.equal(notes[1][0].id,'2');assert.equal(notes[1][0].version,'v2');assert.equal(notes[1][1].quote,'Changed');assert.equal(notes[1][1].option,'A');
    await receive({type:'note',instance:'page',...c,side:'candidate',questionSourceKey:sourceKey,questionTarget:'2',questionTargetVersion:'old',questionKey,option:'A',questionSource:'Changed 2',questionViewStyle:'full',session:'session',value:'Changed 2',start:0,end:7,text:'过期'});
    assert.equal(notes.length,2,'stale card selection is rejected');
    const quoteKey=JSON.stringify(['session',questionKey,'2','v2','question','','full',question.quote]);
    await receive({type:'note',instance:'page',...c,side:'question',questionSourceKey:quoteKey,questionTarget:'2',questionTargetVersion:'v2',questionKey,questionSource:question.quote,questionViewStyle:'full',session:'session',value:question.quote,start:0,end:7,text:'核对问题'});
    assert.equal(notes[2][0].id,'2');assert.equal(notes[2][1].display_context.quote,'Explain');assert.deepEqual(notes[2][1].display_context.question,question);
    await receive({type:'note',instance:'page',...c,side:'translation',provider:'fixture',questionTranslationKey:displayKey,questionTarget:'2',questionTargetVersion:'v2',questionKey,questionSide:'candidate',option:'A',questionSource:'Changed 2',questionViewStyle:'full',session:'session',value:'中文 Changed 2',start:0,end:2,text:'核对译文',handoff:true});
    assert(messages.some(message=>message.error && message.message.includes('加入 Agent 失败')));
    await receive({type:'retryHandoff',instance:'page',...c});assert.equal(handoffs,2);assert.equal(notes.length,4,'retry must not save the note again');
    await receive({type:'questionTranslate',instance:'page',...c,session:'session',questionKey,target:'2',targetVersion:'old',side:'candidate',option:'A',viewStyle:'full',source:'Changed 2',view:viewKey,displayKey,retry:true});
    assert.deepEqual(calls,['Changed 2'],'a stale card must not be translated');
    const firstKey=JSON.stringify(['session',questionKey,'1','v1','candidate','A','full','Changed 1']);
    await receive({type:'questionTranslate',instance:'page',...c,session:'session',questionKey,target:'1',targetVersion:'v1',side:'candidate',option:'A',viewStyle:'full',source:'Changed 1',view:viewKey,displayKey:firstKey,retry:true});
    assert.deepEqual(calls,['Changed 2','Changed 1']);
    const mathKey=JSON.stringify(['session',questionKey,'1','v1','candidate','B','full','$$x=1$$']);
    await receive({type:'questionTranslate',instance:'page',...c,session:'session',questionKey,target:'1',targetVersion:'v1',side:'candidate',option:'B',viewStyle:'full',source:'$$x=1$$',view:viewKey,displayKey:mathKey,retry:true});
    assert(messages.some(message=>message.type==='questionTranslation' && message.option==='B' && message.noTranslation==='纯行间公式无需翻译。'));
    const comparisonKey=JSON.stringify(['session',questionKey,'2','v2','candidate','A','full','Changed 2','B:A']);
    await receive({type:'note',instance:'page',...c,side:'candidate',questionSourceKey:comparisonKey,questionComparison:'B:A',questionTarget:'2',questionTargetVersion:'v2',questionKey,option:'A',questionSource:'Changed 2',questionViewStyle:'full',session:'session',value:'Changed 2',start:0,end:7,text:'比较时批注'});
    assert.equal(notes.at(-1)[1].quote,'Changed');assert.equal(notes.at(-1)[1].option,'A');
    const math=require('./review_math');two.options=[{label:'A',after:'first\nunchanged\nold 😀 value\ntail\nlast'},{label:'B',after:'first\nunchanged\nnew 😀 value\ntail\nlast'}];
    const excerpt=math.questionExcerptRange(two.options[1].after,math.wordChanges(two.options[0].after,two.options[1].after),'new');
    const excerptKey=JSON.stringify(['session',questionKey,'2','v2','candidate','B','snippets',excerpt.text,'A:B']);
    await receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:JSON.stringify(['session',questionKey,'snippets','question']),visible:[]});
    const at=excerpt.text.indexOf('new');
    await receive({type:'note',instance:'page',...c,side:'candidate',questionSourceKey:excerptKey,questionComparison:'A:B',questionTarget:'2',questionTargetVersion:'v2',questionKey,option:'B',questionSource:excerpt.text,questionViewStyle:'snippets',session:'session',value:excerpt.text,start:at,end:at+3,text:'比较片段批注'});
    assert.equal(notes.at(-1)[1].quote,'new');assert.equal(notes.at(-1)[1].start,excerpt.start+Array.from(excerpt.text.slice(0,at)).length);
});

test('question translation discards late results and retries a visible provider failure only on request', async () => {
    let receive, release, attempt=0, provider='fixture'; const messages=[];
    let signal; const started=new Promise(resolve=>{signal=resolve;});
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'}, question={id:'Q',file:'review.txt',quote:'Explain.'};
    const questionKey=JSON.stringify([question.id,question.file,question.quote]);
    const data={version:'v1',original:'Old text',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[],questions:[question]},options:[{label:'A',after:'New text',reason:'A',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const state={get:(_k,fallback)=>fallback,update:async()=>{}};
    const services={read:async()=>data,session:()=> 'session',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>true,provider:()=>provider,directory:()=>[],questions:()=>[{key:questionKey,question,entries:[{id:'1',version:'v1'}],snapshot:'[]'}],translate:async()=>{attempt++;if(attempt===1)return await new Promise(resolve=>{release=resolve;signal();});if(attempt===2)throw Error('HTTP 429');return {text:'新文'};}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const key=JSON.stringify(['session',questionKey,'1','v1','candidate','A','full','New text']), current=JSON.stringify(['session',questionKey,'full','question']);
    const sendView=(viewKey,visible)=>receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:viewKey,visible});
    const request={type:'questionTranslate',instance:'page',...c,session:'session',questionKey,target:'1',targetVersion:'v1',side:'candidate',option:'A',viewStyle:'full',source:'New text',view:current,displayKey:key,auto:true};
    await sendView(current,[key]);const pending=receive(request);await started;
    await sendView(JSON.stringify(['session',questionKey,'snippets','question']),[]);release({text:'旧译文'});await pending;
    assert(!messages.some(message=>message.type==='questionTranslation'));
    await sendView(current,[key]);await receive({...request,auto:false,retry:true});
    assert(messages.some(message=>message.type==='questionTranslation' && message.error==='HTTP 429'));
    await receive(request);assert.equal(attempt,2,'automatic refresh preserves the failure and does not retry');
    await receive({...request,auto:false,retry:true});assert.equal(attempt,3);
    assert(messages.some(message=>message.type==='questionTranslation' && message.text==='新文'));
    provider='other';view.settingsChanged();await sendView(current,[key]);await receive({...request,auto:false,retry:true});
    assert.equal(attempt,4);assert(messages.some(message=>message.type==='questionTranslation' && message.provider==='other'));
});

test('visible question translations batch together and a stale slow batch does not block the new view', async () => {
    let receive, release, started; const calls=[], messages=[];
    const firstStarted=new Promise(resolve=>{started=resolve;});
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'}, question={id:'Q',file:'q.txt',quote:'Why?'};
    const q=JSON.stringify([question.id,question.file,question.quote]);
    const data={version:'v1',original:'Old',source_match:true,edit:{file:'m',kind:'manuscript',versions:['v1'],requests:[],questions:[question]},options:[{label:'A',after:'First text'},{label:'B',after:'Second text'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,session:()=> 'session',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>true,provider:()=> 'fixture',directory:()=>[],questions:()=>[{key:q,question,entries:[{id:'1',version:'v1'}],snapshot:'[]'}],translateMany:async items=>{calls.push(items);if(calls.length===1)return await new Promise(resolve=>{release=resolve;started();});return items.map(item=>({text:'译 '+item.text}));}};
    const state={get:(_k,fallback)=>fallback,update:async()=>{}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:state},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const current=JSON.stringify(['session',q,'full','question']);
    const request=(option,source)=>({session:'session',questionKey:q,target:'1',targetVersion:'v1',side:'candidate',option,viewStyle:'full',source,view:current,displayKey:JSON.stringify(['session',q,'1','v1','candidate',option,'full',source]),auto:true});
    const a=request('A','First text'), b=request('B','Second text');
    await receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:current,visible:[a.displayKey,b.displayKey]});
    const pending=receive({type:'questionTranslateBatch',instance:'page',...c,requests:[a,b]});await firstStarted;
    assert.equal(calls.length,1);assert.deepEqual(calls[0].map(i=>i.option),['A','B']);
    await receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:'other',visible:[]});
    await receive({type:'questionTranslationView',instance:'page',...c,session:'session',view:current,visible:[b.displayKey]});
    await receive({type:'questionTranslate',instance:'page',...c,...b});
    assert.equal(calls.length,2);assert(messages.some(m=>m.type==='questionTranslation' && m.option==='B' && m.text==='译 Second text'));
    release([{text:'旧一'},{text:'旧二'}]);await pending;
    assert(!messages.some(m=>m.text==='旧一' || m.text==='旧二'));
});

test('successful translations are reused across cards and modes with exact note identities', async () => {
    let receive, provider='fixture'; const messages=[], calls=[], notes=[];
    const one={repo:'/fixture',owner:'state',id:'1',version:'v1'}, two={...one,id:'2',version:'v2'};
    const question={id:'Q',file:'review.txt',quote:'Shared text'}, questionKey=JSON.stringify([question.id,question.file,question.quote]);
    const make=version=>({version,original:'Shared text',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:[version],requests:[],questions:[question]},options:[{label:'A',after:'Shared text',reason:'A',changes:[]},{label:'B',after:'Shared text',reason:'B',changes:[]}]});
    const records=new Map([['1',{c:one,data:make('v1')}],['2',{c:two,data:make('v2')}]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async c=>records.get(c.id).data,session:()=> 'session',style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=>provider,directory:()=>[],questions:()=>[{key:questionKey,question,entries:[{id:'1',version:'v1'},{id:'2',version:'v2'}],snapshot:'[]'}],translate:async(text,p,item)=>{calls.push([text,p,item.kind||'',item.option||'']);return {text:'中文 '+text};},note:async(...args)=>{notes.push(args);return {};}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:{get:(_k,fallback)=>fallback,update:async()=>{}}},services);view.setRecords(records);await view.show(one);await receive({type:'ready',instance:'page'});
    await receive({type:'translateCard',instance:'page',...one,option:'A'});
    assert.equal(calls.length,1);
    await receive({type:'reviewMode',instance:'page',...one,mode:'question',questionKey,viewStyle:'full'});
    const current=JSON.stringify(['session',questionKey,'full','question']);
    const req=(target,side='candidate',option='A')=>{const displayKey=JSON.stringify(['session',questionKey,target.id,target.version,side,option,'full','Shared text']);return {type:'questionTranslate',instance:'page',...one,session:'session',questionKey,target:target.id,targetVersion:target.version,side,option,viewStyle:'full',source:'Shared text',view:current,displayKey,retry:true};};
    await receive({type:'questionTranslationView',instance:'page',...one,session:'session',view:current,visible:[]});
    const a=req(one),b=req(two);await receive(a);await receive(b);
    assert.equal(calls.length,1,'paragraph success is reused by both valid cards');
    assert.deepEqual(messages.filter(m=>m.type==='questionTranslation').map(m=>[m.target,m.targetVersion,m.option,m.displayKey]),[['1','v1','A',a.displayKey],['2','v2','A',b.displayKey]]);
    await receive({type:'note',instance:'page',...one,side:'translation',provider:'fixture',questionTranslationKey:b.displayKey,questionTarget:'2',questionTargetVersion:'v2',questionKey,questionSide:'candidate',option:'A',questionSource:'Shared text',questionViewStyle:'full',session:'session',value:'中文 Shared text',start:0,end:2,text:'核对'});
    assert.equal(notes[0][0].id,'2');assert.equal(notes[0][0].version,'v2');assert.equal(notes[0][1].option,'A');assert.deepEqual(notes[0][1].display_context.review_question,question);
    await receive(req(one,'candidate','B'));await receive(req(one,'original',''));
    assert.deepEqual(calls.map(call=>call.slice(2)),[['candidate','A'],['candidate','B'],['','']]);
    const snippets=JSON.stringify(['session',questionKey,'snippets','question']);
    await receive({type:'questionTranslationView',instance:'page',...one,session:'session',view:snippets,visible:[]});
    const snippet={...a,viewStyle:'snippets',view:snippets,displayKey:JSON.stringify(['session',questionKey,'1','v1','candidate','A','snippets','Shared text'])};
    await receive(snippet);assert.equal(calls.length,3,'identical snippet text shares successful content');
    await receive({type:'reviewMode',instance:'page',...one,mode:'paragraph'});
    await receive({type:'translateCard',instance:'page',...one,option:'B'});
    assert.equal(calls.length,3,'question success is reused by paragraph mode');
    await receive({type:'reviewMode',instance:'page',...one,mode:'question',questionKey,viewStyle:'full'});
    await receive({type:'questionTranslationView',instance:'page',...one,session:'session',view:current,visible:[]});
    provider='other';await receive(a);assert.equal(calls.length,4,'different providers cannot share results');
});

test('question excerpts retain complete multiline math and Unicode change coordinates', () => {
    const math=require('./review_math'), excerpt=math.questionExcerpt;
    const old='远处 😀\nunchanged\n\\begin{alignat*}{2}\nx &= 1 \\\\\n+y &= 2\n\\end{alignat*}\nnear end\nfar end\n';
    const now=old.replace('y &= 2','y &= 3');
    const changes=math.wordChanges(old,now);
    for (const [text,side,number] of [[old,'old','2'],[now,'new','3']]) {
        const value=excerpt(text,changes,side);
        assert(value.includes('\\begin{alignat*}{2}'));
        assert(value.includes('y &= '+number));
        assert(value.includes('\\end{alignat*}'));
        assert(!value.includes('远处 😀'));
    }
    const inserted='one\ntwo\nthree\nfour\nfive\n', modified=inserted.replace('three','three plus');
    assert(excerpt(modified,math.wordChanges(inserted,modified),'new').includes('three plus'));
    const range=math.questionExcerptRange(now,changes,'new');
    assert.equal(Array.from(now).slice(range.start,range.end).join(''),range.text);
    const multiline='far\ncontext\nA \\cite{one,\ntwo} changed\nend\nfar end';
    assert.equal(excerpt(multiline,math.wordChanges(multiline,multiline.replace('changed','revised')),'old'),multiline);
});

test('hidden stale batch choices remain selected until explicitly reconsidered', () => {
    const selection=new Map([['3',{id:'3',version:'v1',option:'B'}],['a',{id:'a',version:'v1',option:'C'}]]);
    const directory=[{id:'3',version:'v2',options:['A','B']},{id:'a',version:'v1',options:['A','B','C']}];
    assert.deepEqual(staleBatchSelections(selection,directory).map(item=>item.id),['3']);
    assert.equal(selection.get('3').version,'v1');
    assert.deepEqual(staleBatchSelections(selection,directory.filter(item=>item.id!=='a')).map(item=>item.id),['3','a']);
    assert.deepEqual(staleBatchSelections(new Map([['b',{id:'b',version:'v1',option:'A'}]]),[{id:'b',version:'v1',options:['A'],postponed:true}]).map(item=>item.id),['b']);
    assert.deepEqual(staleBatchSelections(new Map([['b',{id:'b',version:'v1',option:'A'}]]),[{id:'b',version:'v1',options:['A'],source_match:false}]).map(item=>item.id),['b']);
    const blocked = new Map([['b',{id:'b',version:'v1',option:'A'}]]);
    assert.deepEqual(staleBatchSelections(blocked,[{id:'b',version:'v1',options:['A'],readiness:{ready:false,reason:'等待正文'}}]).map(item=>item.id),['b']);
    assert.equal(blocked.size,1, 'blocked selection remains visible until the author removes it');
});

test('coordination follows the active scope and old completion cannot release a newer operation', async () => {
    let receive; const messages=[];
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data={version:'v1',original:'Old',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const first={repo:c.repo,owner:c.owner}, second={...first};
    view.coordinating(first,true); view.coordinating(second,true); view.coordinating(first,false);
    assert.equal(messages.findLast(m=>m.type==='coordinating').busy,true);
    view.coordinating(second,false); assert.equal(messages.findLast(m=>m.type==='coordinating').busy,false);
});

test('selected feedback handoff uses the displayed batch and exact selected identities', async () => {
    let receive, session = 'batch1'; const calls = [], messages = [];
    const c = {repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data = {version:'v1',original:'Old',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const selectedNote={id:'2',version:'v1',file:'main.tex',source:'requests',note:{id:'n2',version:'v1',text:'same'}};
    const oldNote={...selectedNote,id:'1',source:'previous_feedback',note:{id:'old',version:'v0',text:'previous'}};
    const services = {read:async()=>data,session:()=>session,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],feedbackRows:()=>[selectedNote,oldNote],handoff:async(...args)=>calls.push(args)};
    const view = createWorkbench(vscode,{subscriptions:[]},services);
    view.setRecords(new Map([['1',{c,data}],['2',{c:{...c,id:'2'},data}]])); await view.show(c); await receive({type:'ready',instance:'page'});
    const action = {type:'handoffSelected',instance:'page',id:'1',version:'v1',session:'batch1',items:[selectedNote]};
    await receive(action); assert.equal(calls.length,1); assert.deepEqual(calls[0],[c,action.items,'batch1']);
    await receive({...action,type:'adaptFeedback',items:[oldNote]});
    assert.deepEqual(calls[1],[c,[oldNote],'batch1',true]);
    await receive({...action,type:'adaptFeedback'});
    assert.equal(calls.length,2);
    session = 'batch2'; await receive(action); assert.equal(calls.length,2);
    assert(messages.some(m=>m.error && m.message.includes('变化')));
});

test('color mark preview targets the displayed option without saving', async () => {
    let receive; const messages=[], calls=[];
    const c={repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Old.',candidate:'Candidate.',source_match:true,
        edit:{file:'main.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},
        options:[{label:'A',after:'Candidate.',reason:'Choice',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[],previewColorMarks:async (target,option)=>{calls.push({target,option});return {changed:true,after:'Merged.',message:'预览'};},
        save:async (target,option,value,revision)=>{calls.push({target,option,value,revision});return {...data,version:'v2'};},saved:()=>{}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);
    view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'previewColorMarks',instance:'page',id:'1',version:'v1',option:'A'});
    assert.deepEqual(calls,[{target:c,option:'A'}]); assert(messages.some(m=>m.type==='colorMarksPreview' && m.after==='Merged.'));
    await receive({type:'previewColorMarks',instance:'page',id:'1',version:'v0',option:'A'});
    assert.equal(calls.length,1);
    await receive({type:'save',instance:'page',id:'1',version:'v1',option:'A',value:'Merged.',colorSourceRevision:'source-r1'});
    assert.equal(calls[1].revision,'source-r1');assert.equal(calls[1].value,'Merged.');
});

test('unverified color preview retains the macro warning with its draft', () => {
    const vm=require('node:vm'), fs=require('node:fs'), source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const start=source.indexOf("    if (message.type === 'colorMarksPreview')"), end=source.indexOf("    if (message.type === 'content'",start);
    const nodes={'edit-A':{},'colorMarkWarning-A':{}}, drafts=new Map(), colorWarnings=new Map(), colorRevisions=new Map(); let captured;
    const run=vm.runInNewContext('(message)=>{'+source.slice(start,end)+'}',{$:id=>nodes[id],drafts,colorWarnings,colorRevisions,
        dirty:()=>{captured={draft:drafts.get('A'),warning:colorWarnings.get('A'),revision:colorRevisions.get('A')};},status:()=>{}});
    run({type:'colorMarksPreview',option:'A',changed:true,after:'merged',macro:'\\revadd',sourceRevision:'r1',requiresConfirmation:true,message:'请先核实'});
    assert.equal(captured.draft,'merged');assert(captured.warning.includes('\\revadd'));assert.equal(captured.revision,'r1');assert.equal(nodes['colorMarkWarning-A'].hidden,false);
});

test('block source save and explicit sync preserve the selected review identity', async () => {
    let receive;
    const events = [], messages = [];
    const c = {repo:'/fixture', owner:'.codex-review/state.json', id:'1', version:'v1'};
    let data = {id:'1', version:'v1', original:'Original.', candidate:'Candidate.', source_match:true,
        block:{id:'block-1', text:'Original.\n', source_revision:'source-1'},
        edit:{file:'main.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},
        options:[{label:'A',after:'Candidate.',reason:'Choice',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services = {read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[{id:c.id,...data.edit}], saveSource:async (target, block, value)=>{events.push({type:'source',target,block,value}); data.block.text=value;data.source_match=false;},
        syncBlock:async (target, block)=>{events.push({type:'sync',target,block}); data={...data,version:'v2',source_match:true,edit:{...data.edit,versions:['v1','v2']}};return structuredClone(data);},
        repairBlock:async (target, loaded)=>{events.push({type:'repair',target,loaded});return structuredClone(data);}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);
    view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'saveSource',instance:'page',id:'1',version:'v1',value:'Author text.\n'});
    assert.equal(events[0].type,'source'); assert.equal(events[0].target.version,'v1');
    assert.equal(events[0].block.id,'block-1'); assert.equal(data.edit.status,'pending');
    await receive({type:'repairBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(events[1].type,'repair'); assert.equal(events[1].target.id,'1');
    await receive({type:'syncBlock',instance:'page',id:'1',version:'v1'});
    assert.equal(events[2].type,'sync'); assert.equal(events[2].target.id,'1');
    assert.equal(view.active.version,'v2'); assert.equal(data.edit.status,'pending');
    assert(messages.some(m=>m.type==='result' && m.message.includes('未接收')));
});

test('same-version refresh sends current block identity and revisions without replacing drafts', async () => {
    let receive; const messages = [];
    const c = {repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    let data = {version:'v1',original:'Old.',source_match:true,block:{id:'block-1',text:'Old.\n',source_revision:'r1'},
        edit:{file:'main.tex',kind:'manuscript',block_id:'block-1',versions:['v1'],requests:[]},
        options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services = {read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
    const view = createWorkbench(vscode,{subscriptions:[]},services);
    let records = new Map([['1',{c,data}]]); view.setRecords(records); await view.show(c); await receive({type:'ready',instance:'page'});
    assert.equal(messages.find(m=>m.type==='content').data.edit.block_id,'block-1');
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{A:'Unsaved'},blockDraft:'Draft'}});
    let count = messages.length; view.sync(records,c);
    assert(!messages.slice(count).some(m=>m.type==='locationStatus' || m.type==='content'));
    for (const [text, revision] of [['Manual.\n','r2'],['Again.\n','r3']]) {
        data = {...data,source_match:false,conflict:'Changed',feedback_associations:[],fulfillment:[],block:{...data.block,text,source_revision:revision}};
        records = new Map([['1',{c,data}]]); count = messages.length; view.sync(records,c);
        const update = messages.slice(count).find(m=>m.type==='locationStatus');
        assert.equal(update.block.text,text); assert.equal(update.block.source_revision,revision);
        assert.deepEqual(messages.slice(count).find(m=>m.type==='notes').feedback_associations,[]);
        assert(!messages.slice(count).some(m=>m.type==='content'));
    }
});

test('same-version refresh updates evidence freshness without replacing the draft', async () => {
    let receive; const messages=[];
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data={version:'v1',original:'Old',source_match:true,fact_evidence:[{file:'experiments/results.csv',location_checked:true}],
        edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{A:'Unsaved draft'}}});
    const changed={...data,fact_evidence:[{...data.fact_evidence[0],location_checked:false}]};
    view.sync(new Map([['1',{c,data:changed}]]),c);
    assert.equal(messages.findLast(m=>m.type==='factEvidence').evidence[0].location_checked,false);
    assert(!messages.slice(-4).some(m=>m.type==='content'));
});

test('same-version source changes refresh a clean hidden block but preserve a real source draft', async () => {
    for (const hasDraft of [false,true]) {
        let receive;const messages=[];
        const c={repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
        const data={version:'v1',original:'Old',source_match:true,block:{id:'b',text:'Old.\n',source_revision:'r1'},
            edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]};
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
        const services={read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
        const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
        await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:hasDraft,noteDirty:true,
            state:{drafts:{},blockDraft:hasDraft?'Unfinished.\n':'Old.\n',note:'Keep note'}});
        const next={...data,block:{...data.block,text:'Author saved.\n',source_revision:'r2'}};
        view.sync(new Map([['1',{c,data:next}]]),c);
        await receive({type:'ready',instance:'new-page'});
        const resume=messages.findLast(m=>m.type==='content').resume;
        assert.equal(resume.blockDraft,hasDraft?'Unfinished.\n':'Author saved.\n');
        assert.equal(resume.sourceDraftStale,hasDraft);assert.equal(resume.note,'Keep note');
    }
});

test('automatic version keeps candidate, source and note drafts on their old base', async () => {
    let receive; const messages = [];
    const c = {repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    const data = {version:'v1',original:'Old.',source_match:true,block:{id:'b',text:'Old.\n',source_revision:'r1'},
        edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services = {read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
    const view=createWorkbench(vscode,{subscriptions:[]},services); view.setRecords(new Map([['1',{c,data}]]));
    await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:true,state:{drafts:{A:'Candidate draft'},blockDraft:'Source draft',note:'Note draft',selected:{value:'Old.'}}});
    const next = {...data,version:'v2',original:'New.',block:{id:'b',text:'New.\n',source_revision:'r2'},edit:{...data.edit,versions:['v1','v2']}};
    view.sync(new Map([['1',{c:{...c,version:'v2'},data:next}]]),c,new Set(['1']));
    const packet = messages.filter(m=>m.type==='content').at(-1);
    assert.equal(view.active.version,'v2'); assert.equal(packet.resume.oldOriginal,'Old.');
    assert.equal(packet.resume.drafts.A,'Candidate draft'); assert.equal(packet.resume.blockDraft,'Source draft'); assert.equal(packet.resume.note,'Note draft');
    assert(packet.resume.candidateDraftStale && packet.resume.sourceDraftStale && packet.resume.selectionStale);
    await receive({type:'save',instance:'page',id:'1',version:'v2',option:'A',value:'Candidate draft'});
    assert(messages.some(m=>m.error && m.message.includes('旧原文')));
});

test('saving source applies queued automatic version while keeping other drafts', async () => {
    let receive, view; const messages = [];
    const c = {repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    const data = {version:'v1',original:'Old.',source_match:true,block:{id:'b',text:'Old.\n',source_revision:'r1'},
        edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const next = {...data,version:'v2',original:'New.',block:{id:'b',text:'New.\n',source_revision:'r2'},edit:{...data.edit,versions:['v1','v2']}};
    const services = {read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        saveSource:async()=>view.sync(new Map([['1',{c:{...c,version:'v2'},data:next}]]),c,new Set(['1']))};
    view=createWorkbench(vscode,{subscriptions:[]},services); view.setRecords(new Map([['1',{c,data}]]));
    await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:true,state:{drafts:{A:'Draft'},blockDraft:'New.\n',note:'Note'}});
    await receive({type:'saveSource',instance:'page',id:'1',version:'v1',value:'New.\n'});
    const packet=messages.filter(m=>m.type==='content').at(-1);
    assert.equal(view.active.version,'v2'); assert.equal(packet.resume.oldOriginal,'Old.');
    assert.equal(packet.resume.drafts.A,'Draft'); assert.equal(packet.resume.note,'Note');
    assert.equal(packet.resume.blockDraft,undefined); assert.equal(packet.resume.sourceDraftStale,false);
    assert.equal(packet.resume.candidateDraftStale,true);
});

test('typing another source draft during save does not discard it', async () => {
    let receive, view, release, started; const messages=[];
    const c={repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    const data={version:'v1',original:'Old.',source_match:true,block:{id:'b',text:'Old.\n',source_revision:'r1'},
        edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const begun=new Promise(resolve=>{started=resolve;});
    const next={...data,version:'v2',original:'Saved.',block:{id:'b',text:'Saved.\n',source_revision:'r2'},edit:{...data.edit,versions:['v1','v2']}};
    const services={read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        saveSource:async()=>{started();await new Promise(resolve=>{release=resolve;});view.sync(new Map([['1',{c:{...c,version:'v2'},data:next}]]),c,new Set(['1']));}};
    view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));
    await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{},blockDraft:'Saved.\n'}});
    const saving=receive({type:'saveSource',instance:'page',id:'1',version:'v1',value:'Saved.\n'});await begun;
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{},blockDraft:'Still typing'}});
    release();await saving;
    const packet=messages.filter(m=>m.type==='content').at(-1);
    assert.equal(packet.resume.blockDraft,'Still typing');assert.equal(packet.resume.sourceDraftStale,true);
});

test('in-flight source save cannot apply another repository synchronization to the current drafts', async () => {
    let receive, view, release, started; const messages=[];
    const a={repo:'/a',owner:'state.json',id:'1',version:'v1'}, b={...a,repo:'/b'};
    const make=(original,version='v1')=>({version,original,source_match:true,block:{id:'b',text:original+'\n',source_revision:version},
        edit:{file:'main.tex',kind:'manuscript',versions:['v1',version],requests:[]},options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]});
    const a1=make('A old.'), b1=make('B old.'), a2=make('A new.','v2'), b2=make('B new.','v2');
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const begun=new Promise(resolve=>{started=resolve;});
    const services={read:async c=>structuredClone(c.repo==='/a'?a1:b1),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        saveSource:async()=>{view.sync(new Map([['1',{c:{...a,version:'v2'},data:a2}]]),a,new Set(['1']));started();await new Promise(resolve=>{release=resolve;});}};
    view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c:a,data:a1}]]));
    await view.show(a);await receive({type:'ready',instance:'page'});
    const saving=receive({type:'saveSource',instance:'page',id:'1',version:'v1',value:'A saved.\n'});await begun;
    await view.show(b);await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:true,
        state:{drafts:{A:'B candidate draft'},blockDraft:'A saved.\n',note:'B note draft'}});
    view.sync(new Map([['1',{c:{...b,version:'v2'},data:b2}]]),b);
    release();await saving;
    assert.deepEqual(view.active,b);
    const packet=messages.filter(m=>m.type==='content').at(-1);
    assert.equal(packet.data.original,'B old.');
    await receive({type:'ready',instance:'reopened-page'});
    const current=messages.filter(m=>m.type==='content').at(-1);
    assert.equal(current.data.original,'B old.');assert.equal(current.resume.drafts.A,'B candidate draft');
    assert.equal(current.resume.blockDraft,'A saved.\n');assert.equal(current.resume.note,'B note draft');
    assert(messages.some(m=>m.type==='conflict'));
});

test('closing during queued source synchronization cannot mutate a reopened panel', async () => {
    for (const [reopen,syncFirst,fail] of [[false,true,false],[true,true,false],[true,false,false],[true,false,true]]) {
        let receive, dispose, release, started, view; const messages=[];
        const a={repo:'/a',owner:'state.json',id:'1',version:'v1'}, b={...a,repo:'/b'};
        const data={version:'v1',original:'Old.',source_match:true,block:{id:'b',text:'Old.\n',source_revision:'r1'},
            edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showErrorMessage:m=>messages.push({type:'error',message:m}),createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{
            cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
        const begun=new Promise(resolve=>{started=resolve;});
        const services={read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
            saveSource:async()=>{const sync=()=>view.sync(new Map([['1',{c:{...a,version:'v2'},data:{...data,version:'v2'}}]]),a,new Set(['1']));
                if(syncFirst)sync();started();await new Promise(resolve=>{release=resolve;});if(fail)throw Error('save failed');if(!syncFirst)sync();}};
        view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c:a,data}]]));await view.show(a);await receive({type:'ready',instance:'old'});
        const saving=receive({type:'saveSource',instance:'old',id:'1',version:'v1',value:'Saved.\n'});await begun;dispose();
        if (reopen) {view.setRecords(new Map([['1',{c:b,data}]]));await view.show(b);await receive({type:'ready',instance:'new'});
            await receive({type:'dirty',instance:'new',id:'1',version:'v1',dirty:true,state:{drafts:{A:'New draft'}}});}
        release();await saving;
        if(fail)assert(messages.some(m=>m.type==='error' && m.message==='save failed'));
        if (reopen) {assert.deepEqual(view.active,b);await receive({type:'ready',instance:'reopened'});
            assert.equal(messages.filter(m=>m.type==='content').at(-1).resume.drafts.A,'New draft');}
        else assert.equal(view.active,undefined);
    }
});

test('manual rebase preserves block draft and rejects stale displayed revisions', async () => {
    let receive, called = 0; const messages = [];
    const c = {repo:'/fixture',owner:'.codex-review/state.json',id:'1',version:'v1'};
    let data = {version:'v1',original:'Old.',source_match:false,conflict:'Changed',block:{id:'b',text:'New.\n',source_revision:'r2'},
        edit:{file:'main.tex',kind:'manuscript',block_id:'b',versions:['v1'],requests:[]},
        options:[{label:'A',after:'Candidate.',reason:'A',changes:[]}]};
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services = {read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        manualRebase:async (target,block,spec)=>{called++; assert.equal(target.version,'v1'); assert.equal(block.source_revision,'r2'); assert.equal(spec.quote,'New.');
            return {...data,version:'v2',source_match:true,edit:{...data.edit,versions:['v1','v2']},options:[{...data.options[0],after:'Draft candidate.'}]};}};
    const view=createWorkbench(vscode,{subscriptions:[]},services); view.setRecords(new Map([['1',{c,data}]]));
    await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{A:'Draft candidate.'},blockDraft:'Old source draft',sourceDraftStale:true}});
    const message = {type:'manualRebase',instance:'page',id:'1',version:'v1',block_id:'b',source_revision:'old',start:0,end:4,quote:'New.',options:[{label:'A',after:'Draft candidate.'}]};
    await receive(message); assert.equal(called,0);
    await receive({...message,source_revision:'r2'}); assert.equal(called,1); assert.equal(view.active.version,'v2');
    const latest=messages.filter(m=>m.type==='content').at(-1);
    assert.equal(latest.resume.blockDraft,'Old source draft'); assert.equal(latest.resume.sourceDraftStale,true); assert.deepEqual(latest.resume.drafts,{});
});

test('late display snapshots do not affect the new item or mask stale decisions', async () => {
    let receive;
    const messages=[], accepted=[];
    const make=id=>({c:{repo:'/fixture',owner:'reply.tex',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'reply.tex',kind:'response',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map(['1','2'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async c=>structuredClone(records.get(c.id).data),style:()=>require('./review_style').defaults,
        selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],accept:async c=>accepted.push(c)};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);
    await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});await view.show(records.get('2').c);
    await receive({type:'viewState',instance:'page',repo:'/fixture',owner:'reply.tex',id:'2',version:'v1',state:{drafts:{A:'live'},scrollTop:3}});
    const count=messages.length;
    for (const type of ['viewState','viewStatePatch','dirty']) {
        await receive({type,instance:'page',repo:'/fixture',owner:'reply.tex',id:'1',version:'v1',state:{drafts:{A:'old'}},patch:{scrollTop:9},dirty:true,noteDirty:true});
        await receive({type,instance:'page',repo:'/other',owner:'reply.tex',id:'2',version:'v1',state:{drafts:{A:'other'}},patch:{scrollTop:9},dirty:true,noteDirty:true});
        await receive({type,instance:'page',repo:'/fixture',owner:'other.tex',id:'2',version:'v1',state:{drafts:{A:'other owner'}},patch:{scrollTop:9},dirty:true,noteDirty:true});
        await receive({type,instance:'page',repo:'/fixture',owner:'reply.tex',id:'2',version:'v0',state:{drafts:{A:'old version'}},patch:{scrollTop:9},dirty:true,noteDirty:true});
        await receive({type,instance:'retired',repo:'/fixture',owner:'reply.tex',id:'2',version:'v1',state:{drafts:{A:'retired'}},patch:{scrollTop:9},dirty:true,noteDirty:true});
    }
    assert.equal(messages.length,count,'late display updates are silently discarded');
    await view.show(records.get('2').c);
    assert.deepEqual(messages.findLast(m=>m.type==='content').resume.drafts,{A:'live'});
    assert.equal(messages.findLast(m=>m.type==='content').resume.scrollTop,3);
    await receive({type:'accept',instance:'page',repo:'/fixture',owner:'reply.tex',id:'1',version:'v1',option:'A'});
    assert.equal(accepted.length,0);assert(messages.findLast(m=>m.type==='result').error,'a stale decision remains an explicit error');
    await receive({type:'accept',instance:'page',repo:'/fixture',owner:'reply.tex',id:'2',version:'v1',option:'A'});
    assert.equal(accepted.length,1);assert.equal(accepted[0].id,'2','stale dirty state cannot block the current item');
});

test('out-of-order reads and retired page messages cannot change the clicked decision identity', async () => {
    let receive, resolveOld;
    const messages = [], accepted = [];
    const make = id => ({c:{repo:'/identity',owner:'reply.tex',id,version:'version-'+id},data:{id,version:'version-'+id,
        original:'',source_match:true,edit:{file:'reply.tex',kind:'response',versions:['version-'+id],requests:[]},
        options:[{label:'A',after:id,reason:'Explicit identity',changes:[]}]}});
    const records = new Map(['dp','dq','dr','ds'].map(id=>[id,make(id)]));
    const delayed = new Promise(resolve=>{resolveOld=resolve;});
    const vscode = {Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services = {read:c=>c.id==='dp'?delayed:Promise.resolve(structuredClone(records.get(c.id).data)),
        style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records].map(([id,r])=>({id,version:r.c.version,...r.data.edit})),
        accept:async c=>{accepted.push({...c});records.delete(c.id);view.sync(records,c);}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);
    const old=view.show(records.get('dp').c);await view.show(records.get('ds').c);resolveOld(records.get('dp').data);await old;
    assert.equal(view.active.id,'ds');
    await receive({type:'ready',instance:'current-page'});
    for (const extra of [{id:'dp'},{version:'expired'},{instance:'retired-page'}]) {
        await receive({type:'accept',id:'ds',version:'version-ds',instance:'current-page',option:'A',...extra});
        assert.equal(accepted.length,0);
    }
    await receive({type:'accept',id:'ds',version:'version-ds',instance:'current-page',option:'A'});
    assert.deepEqual(accepted.map(c=>[c.id,c.version]),[['ds','version-ds']]);
    assert(records.has('dp')&&records.has('dq')&&records.has('dr'));
});

test('a later explicit navigation wins over an in-flight automatic advance', async () => {
    let receive, view, release, started;
    const make=id=>({c:{repo:'/fixture',owner:'reply.tex',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'reply.tex',kind:'response',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map(['1','2','3'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const begun=new Promise(resolve=>{started=resolve;});
    const services={read:async c=>structuredClone(records.get(c.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records].map(([id,r])=>({id,version:r.c.version,...r.data.edit})),
        accept:async c=>{started();await new Promise(resolve=>{release=resolve;});records.delete(c.id);view.sync(records,c);}};
    view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
    const followList=view.captureListAdvance([records.get('1').c]);
    const accepting=receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});await begun;
    await view.show(records.get('3').c);release();await accepting;
    assert.equal(view.active.id,'3');assert(records.has('2')&&records.has('3'));
    await followList(['1']);
    assert.equal(view.active.id,'3','a late list result must not take over a manual switch');
});

test('a saved single decision reports a later navigation failure without repeating the write', async () => {
    let receive, view, accepted=0; const messages=[];
    const make=id=>({c:{repo:'/fixture',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'main.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map(['1','2'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async c=>structuredClone(records.get(c.id).data),readNext:async()=>{throw Error('fixture navigation failed');},
        style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records].map(([id,r])=>({id,version:r.c.version,...r.data.edit})),
        accept:async c=>{accepted++;records.delete(c.id);view.sync(records,c);}};
    view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
    await receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});
    assert.equal(accepted,1);assert(records.has('2'));assert.match(messages.findLast(m=>m.type==='unavailable').message,/接收已保存.*勿重复操作.*fixture navigation failed/);
});

test('recovery controls reread and update PDFs without repeating a decision or discarding drafts', async () => {
    let receive;const calls=[],messages=[],c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'old',source_match:true,edit:{file:'main.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'new',changes:[]}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        recoverReview:async target=>calls.push(['read',target]),recoverPDF:async target=>calls.push(['pdf',target])};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'recoverPDF',instance:'page',id:'1',version:'v1'});await receive({type:'recoverReview',instance:'page',id:'1',version:'v1'});
    assert.deepEqual(calls.map(row=>row[0]),['pdf','read']);
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true});await receive({type:'recoverReview',instance:'page',id:'1',version:'v1'});
    assert.deepEqual(calls.map(row=>row[0]),['pdf','read']);assert.match(messages.findLast(m=>m.type==='result').message,/未保存草稿/);
});

test('accepting manuscript prioritizes the same question and stops for response preparation', async () => {
    let receive, view; const messages=[], values={}, session='s';
    const workspaceState={get:(k,fallback)=>values[k] ?? fallback,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const questions=[{id:'q1',file:'q',quote:'one'},{id:'q2',file:'q',quote:'two'}];
    const keys=questions.map(q=>JSON.stringify([q.id,q.file,q.quote]));
    const make=id=>({c:{repo:'/fixture',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'m',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map(['1','2','3'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=>session,read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),
        style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,...data.edit})),
        questions:()=>questions.map((question,i)=>({key:keys[i],question,phase:i===0 && !records.has('1') && !records.has('3') ? '可撰写回复' : '正文审核中',
            entries:(i===0?['1','3']:['2']).map(id=>({id,version:'v1',kind:'manuscript',status:records.has(id)?'pending':'accepted'})),snapshot:'[]'})),
        accept:async c=>{records.delete(c.id);view.sync(records,c);}};
    view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
    await receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});
    assert.equal(view.active.id,'3');
    await receive({type:'accept',instance:'page',id:'3',version:'v1',option:'A'});
    assert.equal(view.active.id,'2');assert(records.has('2'));
    assert(!messages.some(m=>m.type==='phaseContent'));
});

test('shared manuscript follows the selected associated question and falls back safely', async () => {
    for (const selected of ['q2', 'unrelated', '']) {
        let receive, view; const messages=[], values={}, session='s';
        const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const questions=['q1','q2','unrelated'].map(id=>({id,file:'q',quote:id}));
        const keys=questions.map(q=>JSON.stringify([q.id,q.file,q.quote]));
        const make=id=>({c:{repo:'/fixture',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
            edit:{file:'m',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
        const records=new Map(['1','2','3'].map(id=>[id,make(id)]));
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
            cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
        const services={session:()=>session,read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),
            style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
            directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,...data.edit})),
            questions:()=>questions.map((question,i)=>({key:keys[i],question,phase:i===1 && !records.has('1') && !records.has('3') ? '可撰写回复' : '正文审核中',
                entries:(i===0?['1','2']:i===1?['1','3']:['2']).map(id=>({id,version:'v1',kind:'manuscript',status:records.has(id)?'pending':'accepted'})),snapshot:'[]'})),
            accept:async c=>{records.delete(c.id);view.sync(records,c);}};
        view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
        await receive({type:'reviewMode',instance:'page',repo:'/fixture',owner:'state',id:'1',version:'v1',mode:'question',viewStyle:'snippets',questionKey:selected ? keys[questions.findIndex(q=>q.id===selected)] : ''});
        await receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});
        assert.equal(view.active.id,selected==='q2'?'3':'2',selected);
        if (selected==='q2') {
            await receive({type:'accept',instance:'page',id:'3',version:'v1',option:'A'});
            assert.equal(view.active.id,'2');
            assert(records.has('2'));
        }
    }
});

test('deciding a response advances to the next question before later responses', async () => {
    let receive,view; const values={}, session='s';
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const keys=['Q1','Q2','Q3'].map(id=>JSON.stringify([id,'q',id]));
    const make=(id,kind)=>({c:{repo:'/fixture',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'m',kind,status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map([['a',make('a','response')],['2',make('2','manuscript')],['b',make('b','response')]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const services={session:()=>session,read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),
        style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,...data.edit})),
        questions:()=>keys.map((key,i)=>({key,question:{id:'Q'+(i+1),file:'q',quote:'Q'+(i+1)},phase:i===0?'本轮审核结束':'正文审核中',
            entries:[{id:['a','2','b'][i],version:'v1',kind:i===1?'manuscript':'response',status:records.has(['a','2','b'][i])?'pending':'accepted'}],snapshot:'[]'})),
        accept:async c=>{records.delete(c.id);view.sync(records,c);}};
    view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(records.get('a').c);await receive({type:'ready',instance:'page'});
    await receive({type:'reviewMode',instance:'page',repo:'/fixture',owner:'state',id:'a',version:'v1',mode:'question',viewStyle:'snippets',questionKey:keys[0]});
    await receive({type:'accept',instance:'page',id:'a',version:'v1',option:'A'});
    assert.equal(view.active.id,'2'); assert.equal(view.questionPosition,keys[1]); assert(records.has('b'));
});

test('question selector retains a registered question without entries', () => {
    const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('./review_workbench_client'),'utf8');
    const start=source.indexOf('function renderQuestionMode()'),end=source.indexOf('\nfunction ',start+1),nodes={};
    const node=()=>({options:[],value:'',contains:()=>false,replaceChildren(){this.options=[];},appendChild(item){this.options.push(item);},append(){}});
    const scope={$:id=>nodes[id]||(nodes[id]=node()),document:{createElement:node},questionObserver:undefined,questionNodes:new Map(),questionSources:new Map(),selectedQuestion:'Q2',
        questionRows:[{key:'Q1',question:{id:'Q1',file:'q'},entries:[{id:'1'}]},{key:'Q2',question:{id:'Q2',file:'q'},entries:[]}],renderQuestionStage(){throw Error('choice complete');}};
    vm.runInNewContext(source.slice(start,end)+';this.run=renderQuestionMode',scope);
    assert.throws(()=>scope.run(),/choice complete/);assert.equal(scope.selectedQuestion,'Q2');assert(nodes.questionModeChoice.options.some(item=>item.value==='Q2'));
});

test('empty review accepts only a current exact question for response handoff', async () => {
    let receive,prepared;const messages=[],session='round',q={id:'Q2',file:'q',quote:'Exact'},key=JSON.stringify([q.id,q.file,q.quote]);
    const row={key,question:q,entries:[],snapshot:'fresh',phase:'可撰写回复'};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:"vscode:",asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={style:()=>require('./review_style').defaults,session:()=>session,questions:()=>[row],directory:()=>[],responseAction:async(c,q,s,action)=>{prepared={c,q,s,action};return 'prepared';}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState:{get:(_,f)=>f,update:async()=>{}}},services);
    await view.showEmpty({repo:'/fixture',owner:'state'},key);await receive({type:'emptyReady',instance:'empty'});
    assert.equal(messages.findLast(m=>m.type==='emptyContent').selected,key);
    const msg={type:'emptyPrepare',instance:'empty',repo:'/fixture',owner:'state',session,questionKey:key};
    await receive({...msg,snapshot:'stale'});assert.equal(prepared,undefined);
    await receive({...msg,snapshot:'fresh'});assert.equal(prepared.q.id,'Q2');assert.equal(prepared.action,'prepare');
});

test('empty review does not expose the retired phase page or confirmation', () => {
    const fs=require('node:fs');const source=fs.readFileSync(require.resolve('./review_workbench'),'utf8');
    assert(!source.includes('论文审核 · 问题阶段'));assert(!source.includes('确认本题无需修改正文'));assert(!source.includes('phaseException'));
});

test('advance respects excluded candidates in subsequent questions', async () => {
    for (const mask of ['postponed','filter','no-candidate-filter','conflict']) for (const mode of ['single','batch']) {
        let receive, view; const messages=[], session='s', repo='/fixture', owner='state';
        const queue=JSON.stringify([repo,owner,session]);
        const values={reviewPostponed:{[queue]:mask==='postponed'?['2']:[]}};
        const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const keys=['Q1','Q2','Q3'].map(id=>JSON.stringify([id,'q',id]));
        const make=(id,kind)=>({c:{repo,owner,id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
            edit:{file:'m',kind,status:'pending',versions:['v1'],requests:[],location:id==='2'?'other':'keep'},options:[{label:'A',after:'New'}]}});
        const records=new Map([['a',make('a','response')],['2',make('2','manuscript')],['b',make('b','response')]]);
        if(mask==='no-candidate-filter') records.delete('2');
        if(mask==='conflict') records.get('2').data.edit.source_match=false;
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
        const services={session:()=>session,read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),
            style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
            directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,...data.edit})),
            questions:()=>keys.map((key,i)=>({key,question:{id:'Q'+(i+1),file:'q',quote:'Q'+(i+1)},phase:i===0?'本轮审核结束':i===1?'正文审核中':'回复审核中',
                readiness:{ready:i!==1,blockers:i===1?['2']:[]},entries:[{id:['a','2','b'][i]}],snapshot:'[]'})),
            accept:async c=>{records.delete(c.id);view.sync(records,c);},acceptBatch:async items=>{for(const item of items)records.delete(item.id);view.sync(records,items[0]);return {accepted:items.map(item=>item.id)};}};
        view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(records.get('a').c);await receive({type:'ready',instance:'page'});
        await receive({type:'reviewMode',instance:'page',repo,owner,id:'a',version:'v1',mode:'question',viewStyle:'snippets',questionKey:keys[0]});
        if(mask==='filter'||mask==='no-candidate-filter')await receive({type:'filter',instance:'page',id:'a',version:'v1',filter:{query:'keep',kind:'',notes:false,queue:'active'}});
        if(mode==='single')await receive({type:'accept',instance:'page',id:'a',version:'v1',option:'A'});
        else await receive({type:'acceptBatch',instance:'page',id:'a',version:'v1',session,items:[{id:'a',version:'v1',option:'A'}],questionKey:keys[0]});
        assert.equal(view.active.id,'b',`${mask} ${mode}`);assert.equal(view.questionPosition,keys[2]);
        assert.equal(records.has('2'),mask!=='no-candidate-filter');
    }
});

test('PDF continuation uses live directory order, scope and eligible marks without an editor panel', () => {
    const repo='/fixture', owner='state';
    let session='s';
    const records=new Map(['1','2','3','4','5','6','7','8'].map(id=>[id,{
        c:{repo,owner,id,version:'v1'},
        data:{source_match:true,edit:{kind:'manuscript',versions:['v1']}}
    }]));
    const workspaceState={get:(k,d)=>k==='reviewPostponed'?{[JSON.stringify([repo,owner,'s'])]:['3']}:d};
    const services={records,session:()=>session,acceptPending:(_,id)=>id==='4',
        directory:()=>[...records.values()].map(({c,data})=>({...c,...data.edit}))};
    const view=createWorkbench({},{subscriptions:[],workspaceState},services);
    const choose=view.capturePDFAdvance(records.get('2').c);
    records.delete('2');
    records.get('5').data.source_match=false;
    records.get('6').displayConflict=true;
    records.get('7').c.version='v2';
    const visible=item=>item.version==='v1';
    assert.equal(choose(visible).id,'8');
    assert.equal(choose(()=>true).id,'7');
    assert.equal(choose(item=>item.id==='1'),undefined);
    assert.equal(view.active,undefined);
    session='new';
    assert.equal(choose(visible),undefined);
});

test('automatic advance does not require a response preparation decision', async () => {
    for (const mode of ['single','batch']) {
        const result=await sharedAdvanceFixture(mode);
        assert.equal(result.opened,'a');assert(result.blockedBodyStillPending);
    }
});

test('automatic advance becomes usable while the list reveal is still running', async () => {
    let receive, view, release; const messages=[];
    const make=id=>({c:{repo:'/fixture',owner:'reply.tex',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,
        edit:{file:'reply.tex',kind:'response',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A',changes:[]}]}});
    const records=new Map(['1','2'].map(id=>[id,make(id)]));
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{
        cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const gate=new Promise(resolve=>{release=resolve;});
    const services={read:async c=>structuredClone(records.get(c.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
        directory:()=>[...records].map(([id,r])=>({id,version:r.c.version,...r.data.edit})),
        activeChanged:c=>c.id==='2'?gate:Promise.resolve(),accept:async c=>{records.delete(c.id);view.sync(records,c);}};
    view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
    const accepting=receive({type:'accept',instance:'page',id:'1',version:'v1',option:'A'});
    try {
        await new Promise(resolve=>setImmediate(resolve));
        assert.equal(view.active.id,'2');assert(messages.some(m=>m.type==='busy'&&m.action===false));
    } finally {release();await accepting;}
});
test('fixed workbench reuses one tab, retains precise B notes, unsaved drafts and next acceptance', async () => {
    let receive, creations = 0, htmlWrites = 0, switchAnswer='stay', disposed, panel, changed;
    const messages = [], events = [], original = 'The model is strong.';
    const make = id => ({c: {repo: '/fixture', owner: 'reply.tex', id, version: 'v1'}, data: {version: 'v1', original,
        candidate: 'The model is reliable.', fewer_options_reason: 'fixture explanation', source: {text: 'private full source with machine state'}, edit: {file: 'main.tex', kind: 'manuscript', versions: ['v1'], requests: []},
        options: [...'ABC'].map((label, i) => ({label, after: ['The model is reliable.', 'The model is compact.', 'The model is efficient.'][i], reason: label, changes: []}))}});
    const records = new Map(['1', '2', 'a'].map(id => [id, make(id)]));
    const vscode = {commands: {executeCommand: async command => {assert.equal(command, 'localLatex.checkForUpdates'); events.push({type: 'checkUpdates'});}}, Uri: {file: fsPath => ({fsPath})}, ViewColumn: {One: 1}, window: {showWarningMessage: async () => assert.fail('unexpected confirmation'),
        createWebviewPanel: (_, __, ___, settings) => {creations++; assert.equal(settings.retainContextWhenHidden, false); return panel = {visible: true,
            reveal() {panel.visible = true;}, onDidChangeViewState(fn) {changed = fn;}, dispose() {}, onDidDispose(fn) {disposed = fn;}, webview: {
            cspSource: 'vscode-webview:', asWebviewUri: uri => ({toString: () => 'vscode-resource:' + uri.fsPath}),
            set html(value) {htmlWrites++; assert(value.includes('Content-Security-Policy'));},
            onDidReceiveMessage: fn => {let pageInstance; receive = message => {if (message.type === 'ready') pageInstance = message.instance; return fn({...message, instance: message.instance ?? pageInstance});};}, postMessage: async value => {
                messages.push(value);
                if (value.type==='switchDraft') await receive({type:'switchDraft',token:value.token,answer:switchAnswer});
            }}};}}};
    const services = {read: async c => {const record = records.get(c.id); assert.equal(c.version, record.c.version); return structuredClone(record.data);},
        style: () => require('./review_style').defaults, selection: () => 'A', pdfStatus: () => '待更新', autoTranslate: () => false,
        directory: () => [...records.values()].map(r => ({id: r.c.id, ...r.data.edit})),
        note: async (c, selection, text) => {events.push({type: 'note', c, selection, text}); const record = records.get(c.id);
            record.data.edit.requests.push({id: 'note-1', version: c.version, status: 'open', ...selection, text}); view.sync(records, c);},
        editNote: async (c, note, text, previous) => {assert.equal(note.text, previous); const record = records.get(c.id);
            record.data.edit.requests[0].text = text; view.sync(records, c);},
        save: async (c, label, after) => {const r = records.get(c.id); r.data.options.find(o => o.label === label).after = after;
            r.c.version = r.data.version = 'v2'; r.data.edit.versions.push('v2'); view.sync(records, c); return structuredClone(r.data);},
        saved() {}, accept: async c => {events.push({type: 'accept', c}); records.delete(c.id); view.sync(records, c);},
        source: async c => events.push({type: 'source', c}),
        reopen: async () => events.push({type: 'reopen'}), start: async () => events.push({type: 'start'}), copy: async () => events.push({type: 'copy'}), handoff: async () => events.push({type: 'handoff'}), finish() {}};
    const view = createWorkbench(vscode, {subscriptions: []}, services);
    view.setRecords(records); await view.show(records.get('1').c); await receive({type: 'ready'});
    const content = messages.find(m => m.type === 'content');
    assert(!('source' in content.data)); assert(!('options' in content.data));
    assert.equal(content.options.length, 3);
    assert.equal(content.data.fewer_options_reason, 'fixture explanation', 'the existing reader receives the explanation in data');
    const count = messages.length;
    view.status({...view.active, version: 'old'}, 'PDF 最新');
    view.status({...view.active, id: 'a'}, 'PDF 最新');
    assert.equal(messages.length, count, 'another document or stale version cannot label the current PDF latest');
    const send = (type, extra = {}) => receive({type, id: view.active.id, version: view.active.version, ...extra});
    await send('reopen');
    assert.equal(events.pop().type, 'reopen', 'top button opens an existing PDF without invoking compile/preview');
    await send('start'); assert.equal(events.pop().type, 'start');
    await send('handoff'); assert.equal(events.pop().type, 'handoff');
    assert(html('test').includes('data-action="reopen"'));
    await send('note', {option: 'B', side: 'candidate', value: 'The model is compact.', start: 13, end: 20, text: '限定这个词'});
    assert.deepEqual(events[0].selection, {side: 'candidate', option: 'B', start: 13, end: 20, quote: 'compact', purpose:'revision'});
    assert(messages.some(m => m.type === 'notes'));
    await send('editNote', {request: 'note-1', text: '修正后的要求', previousText: '限定这个词'});
    assert.equal(records.get('1').data.edit.requests.length, 1);
    assert.equal(records.get('1').data.edit.requests[0].text, '修正后的要求');
    assert(messages.some(m => m.type === 'noteEdited'));
    await send('note', {option:'C',side:'candidate',whole:true,text:'核对整个方案'});
    assert.deepEqual(events.pop().selection, {side:'candidate',option:'C',start:0,end:23,quote:'The model is efficient.',purpose:'revision'});
    await send('dirty', {dirty: true, noteDirty: true});
    await send('source');
    assert.deepEqual(events.pop(), {type: 'source', c: view.active}, 'source navigation remains read-only with unsaved candidate and note inputs');
    assert.equal(view.active.id, '1'); assert.equal(view.active.version, 'v1');
    await send('checkUpdates'); assert.equal(events.pop().type, 'checkUpdates', 'manual update check remains usable with unsaved review inputs');
    await send('switch', {target: 'a'}); assert.equal(view.active.id, '1', 'unconfirmed draft cannot disappear');
    await send('dirty', {dirty: false, noteDirty: false});
    await send('save', {option: 'B', value: 'The model is compact and fast.'});
    assert.equal(view.active.version, 'v2');
    const previous = {version: 'v1', requests: [{id: 'old-note', version: 'v1', text: '保留旧版返修要求'}]};
    records.get('1').data.edit.previous_feedback = previous;
    view.sync(records, view.active);
    assert.deepEqual(messages.findLast(m => m.type === 'notes').previous_feedback, previous, 'same-version updates retain the read-only comparison round');
    assert.equal(records.get('1').data.options[0].after, 'The model is reliable.');
    await send('accept', {option: 'B'});
    assert.equal(events.at(-1).c.option, 'B'); assert.equal(view.active.id, '2');
    await send('switch', {target: 'a'}); assert.equal(view.active.id, 'a');
    assert.equal(creations, 1); assert.equal(htmlWrites, 1, 'switch/save/note never replace webview HTML');
    const notesBefore = events.length;
    await receive({type: 'note', id: '1', version: 'v1', text: 'Stale request'});
    assert.equal(events.length, notesBefore); assert(messages.findLast(m => m.type === 'result').error);
    assert.equal(records.get('a').data.original, original);
    assert(!html('test').includes('http://'), 'network runs in existing backend, not untrusted webview');
    const page = html('nonce-test', {source: 'vscode-webview:', css: 'vscode-resource:/katex.min.css', script: 'vscode-resource:/katex.min.js'});
    assert(page.includes("connect-src 'none'"));
    assert(page.includes('nonce="nonce-test" src="vscode-resource:/katex.min.js"'));
    assert(page.includes('href="vscode-resource:/katex.min.css"'));
    assert(page.includes('id="mathMode"'));
    assert(!page.includes('id="originalSource"'), 'full source is available through the mode button, not a second source block');
    assert(page.includes('data-action="start">AI 论文助手'));
    assert(page.includes('id="configuration"'));
    assert(page.includes('data-action="checkUpdates"'));
    const header = page.slice(page.indexOf('<header>'), page.indexOf('</header>'));
    assert(header.includes('id="projectSearch"'));
    assert(!header.includes('data-command="localLatex.reviewWorkbench"'));
    for (const [,id] of require('./quick_actions').ACTIONS) {
        if (id!=='localLatex.reviewWorkbench') assert(header.includes('data-command="'+id+'"'),id);
    }
    assert(header.includes('id="sourceLocation" data-action="source"'));
    assert(require('./review_toolbar').defaults.visible.includes('source'), 'source navigation is visible in the default ribbon');
    assert.equal((header.match(/data-action="source"/g) || []).length, 1, 'one source button moves into the overflow menu on narrow windows');
    assert.equal((header.match(/data-action="handoff"/g) || []).length,1);
    assert(!page.includes('data-action="connect"')); assert(!page.includes('data-action="copy"'));
    let translations = 0;
    services.autoTranslate = () => true; services.provider = () => 'fixture';
    services.translate = async text => {translations++; return '中文 ' + text;};
    await send('translate'); await view.whenTranslationIdle(); const once = translations;
    await send('translate'); await view.whenTranslationIdle(); assert.equal(translations, once, 'reachable translations are reused');
    disposed(); assert.equal(view.active, undefined);
    view.setRecords(records); await view.show(records.get('a').c); await receive({type: 'ready'});
    await send('paragraphTranslationView',{repo:view.active.repo,owner:view.active.owner,visible:['original','A','B','C']}); await view.whenTranslationIdle();
    assert.equal(translations, once * 2, 'closing releases translations; reopening reads current content');
    services.autoTranslate = () => false;
    const state = {c: {...view.active}, drafts: {A: 'Draft A', B: 'Draft B'}, note: '保留未保存要求', composer: true,
        selected: {side: 'candidate', option: 'B', value: 'The model is compact.', start: 13, end: 20}};
    await send('dirty', {dirty: true, noteDirty: true, state});
    const originalSave = services.save;
    let finishSave;
    services.save = async (...args) => {await new Promise(resolve => {finishSave = resolve;}); return originalSave(...args);};
    const cachedRequests = translations;
    const saving = send('save', {option: 'B', value: 'Saved B'});
    assert.throws(() => view.assertReloadSafe(), /正在进行/, 'running writes block window reload');
    await send('reopen'); assert.equal(events.at(-1).type, 'reopen', 'PDF window remains usable during a candidate save');
    await send('accept', {option: 'A'});
    assert(messages.at(-1).error, 'a second review mutation cannot bypass the writer guard');
    panel.visible = false; changed({webviewPanel: panel}); const hiddenCount = messages.length;
    finishSave(); await saving;
    assert.equal(messages.length, hiddenCount, 'background writes update state without posting to a destroyed page');
    await view.show(view.active); await receive({type: 'ready', instance: 'restored-1', state});
    let restored = messages.filter(m => m.type === 'content').at(-1);
    assert.equal(restored.c.version, 'v2');
    assert.deepEqual(restored.resume.drafts, {A: 'Draft A'});
    assert.equal(restored.resume.note, state.note);
    assert(messages.slice(hiddenCount).some(m => m.type === 'translation'), 'existing translations restore even when automatic translation is off');
    assert.equal(translations, cachedRequests, 'restoring cached translations makes no new service request');
    assert(!messages.slice(hiddenCount).some(m => m.type === 'conflict'), 'the acknowledged own save is not an AI version conflict');
    const readyCount = messages.length;
    await receive({type: 'ready', instance: 'restored-1', state}); assert.equal(messages.length, readyCount, 'one document handshakes only once');
    await send('dirty', {dirty: false, noteDirty: true, state: {...restored.resume, drafts: {}}});
    const originalNote = services.note;
    let finishNote;
    services.note = async (...args) => {await new Promise(resolve => {finishNote = resolve;}); return originalNote(...args);};
    const noting = send('note', {text: '保存一次要求'});
    panel.visible = false; changed({webviewPanel: panel}); finishNote(); await noting;
    await view.show(view.active); await receive({type: 'ready', instance: 'restored-2', state});
    restored = messages.filter(m => m.type === 'content').at(-1);
    assert.equal(restored.resume.note, ''); assert.equal(restored.resume.composer, false);
    assert.equal(records.get('a').data.edit.requests.length, 1, 'background note completion is not restored as a new unsaved submission');
    await send('dirty', {dirty: true, noteDirty: false, state: {...restored.resume, drafts: {A: '旧版未保存候选'}}});
    panel.visible = false; changed({webviewPanel: panel});
    const updated = records.get('a'); updated.c.version = updated.data.version = 'v3'; updated.data.edit.versions.push('v3');
    view.sync(records, updated.c);
    await view.show(view.active); await receive({type: 'ready', instance: 'restored-3'});
    restored = messages.filter(m => m.type === 'content').at(-1);
    assert.equal(restored.c.version, 'v2'); assert.equal(restored.resume.drafts.A, '旧版未保存候选');
    assert(messages.some(m => m.type === 'conflict'));

    const stored = new Map(), updatedSettings = [];
    vscode.ConfigurationTarget = {Global: 1, Workspace: 2, WorkspaceFolder: 3};
    vscode.workspace = {getConfiguration: () => ({get: (k, fallback) => stored.get(k) ?? fallback,
        inspect: key => key === 'reviewStyle.controlFontSize' ? {workspaceValue: 13} : {},
        update: async (key, value, target) => {stored.set(key, value); updatedSettings.push({key, value, target});}})};
    services.style = () => require('./review_style').read(vscode.workspace.getConfiguration());
    await send('appearance', {values: {candidateFontSize: 20, controlFontSize: 15, fontFamily: 'Arial, sans-serif', primaryButtonHeight:40,toolButtonFontSize:14,cardButtonPadding:10}});
    assert.equal(stored.get('reviewStyle.candidateFontSize'), 20);
    assert.equal(updatedSettings.find(s => s.key === 'reviewStyle.controlFontSize').target, 2, 'preserve effective workspace override');
    assert.equal(stored.get('reviewStyle.primaryButtonHeight'),40);
    assert.equal(stored.get('reviewStyle.toolButtonFontSize'),14);
    assert.equal(stored.get('reviewStyle.cardButtonPadding'),10);
    const previousWrites = updatedSettings.length;
    await send('appearance', {values:{translationFontSize:17}});
    assert.deepEqual(updatedSettings.slice(previousWrites), [{key:'reviewStyle.translationFontSize',value:17,target:1}]);
    assert.equal(services.style().candidateFontSize,20);
    assert.equal(services.style().controlFontSize,15);
    const countSettings = updatedSettings.length;
    await send('appearance', {values:{primaryButtonHeight:53}});
    assert.equal(updatedSettings.length,countSettings);
    assert(messages.at(-1).error);
    await send('appearance', {values: {candidateFontSize: 24, controlFontSize: 99}});
    assert.equal(updatedSettings.length, countSettings, 'validate the complete appearance change before writing');
    assert(messages.at(-1).error);
    await send('appearance', {values: {addedColor: '#ffffff'}});
    assert.equal(updatedSettings.length, countSettings, 'screen appearance cannot change shared PDF colors');
    await send('appearance', {reset: true});
    assert.equal(stored.get('reviewStyle.candidateFontSize'), 16);
    assert.equal(stored.get('reviewStyle.primaryButtonHeight'),34);
    assert.equal(records.get('a').data.original, original);

    // Combined actions preserve ordering, version checks, drafts and failure recovery.
    services.note = originalNote; services.save = originalSave;
    await send('dirty', {dirty: false, noteDirty: false, state: {c: view.active, drafts: {}}});
    await send('latest');
    const realHandoff = services.handoff;
    services.handoff = async c => {events.push({type: 'scoped-handoff', c});};
    await send('note', {text: '仅交接本项', handoff: true});
    assert.equal(events.at(-1).type, 'scoped-handoff'); assert.equal(events.at(-1).c.id, 'a');
    assert.equal(events.at(-2).type, 'note');
    const realNote = services.note;
    services.note = async () => {throw new Error('fixture save failed');};
    const eventCount = events.length;
    await send('note', {text: 'cannot save', handoff: true});
    assert.equal(events.length, eventCount, 'failed save cannot hand off');
    services.note = realNote;
    services.handoff = async () => {throw new Error('fixture Codex unavailable');};
    await send('note', {text: '保存成功但无法交接', handoff: true});
    assert(messages.findLast(m => m.type === 'result').message.includes('批注已保存，但加入 Agent 失败'));
    assert.equal(records.get('a').data.edit.requests.at(-1).text, '保存成功但无法交接');
    assert(messages.findLast(m => m.type === 'handoffRetry').available);
    const countNotes = records.get('a').data.edit.requests.length;
    services.handoff = async (c, rows) => {events.push({type: 'retry-handoff', c, rows});};
    await send('retryHandoff');
    assert.equal(events.at(-1).c.id, 'a');
    assert.equal(events.at(-1).type, 'retry-handoff');
    assert.equal(events.at(-1).rows, null, 'retry reloads the item instead of replaying one saved note');
    assert.equal(records.get('a').data.edit.requests.length, countNotes, 'retry never saves the note again');
    assert.equal(messages.findLast(m => m.type === 'handoffRetry').available, false);
    const eventsAfterRetry = events.length;
    await send('retryHandoff');
    assert.equal(events.length, eventsAfterRetry, 'successful retry clears the target');
    services.handoff = realHandoff;
    await send('dirty', {dirty: true, noteDirty: false, state: {c: view.active, drafts: {A: 'keep other draft', B: 'edit B'}}});
    await send('saveAccept', {option: 'B', value: 'edit B'});
    assert.match(messages.findLast(m => m.type === 'result').message, /其他方案草稿/);
    await send('dirty', {dirty: true, noteDirty: false, state: {c: view.active, drafts: {B: 'edit B'}}});
    services.save = async () => {throw new Error('fixture save failed');};
    const acceptCount = events.filter(e => e.type === 'accept').length;
    await send('saveAccept', {option: 'B', value: 'edit B'});
    assert.equal(events.filter(e => e.type === 'accept').length, acceptCount);
    services.save = originalSave;
    const realAccept = services.accept;
    services.accept = async () => {throw new Error('fixture concurrent update');};
    await send('saveAccept', {option: 'B', value: 'edit B'});
    assert.match(messages.findLast(m => m.type === 'result').message, /接收或跳转返回错误/);
    assert.equal(records.get('a').data.options[1].after, 'edit B');
    assert.equal(view.active.version, 'v2');
    services.accept = realAccept;
    await send('dirty', {dirty: false, noteDirty: false, state: {c: view.active, drafts: {}}});
    services.save = async () => {throw new Error('unchanged text must not create a version');};
    await send('saveAccept', {option: 'B', value: 'edit B'});
    assert.equal(events.at(-1).type, 'accept'); assert.equal(events.at(-1).c.option, 'B');
    assert.equal(view.active.id, 'a');
    assert(messages.some(m => m.type === 'unavailable' && /没有下一活跃项/.test(m.message)));
    assert(page.includes('data-action="noteHandoff"'));
    assert(page.includes('data-action="saveAccept"'));
    assert(page.includes('data-action="retryHandoff"'));
    assert(page.includes('id="comparisonChoice"'));

    // Lightweight view patches retain the draft payload; save-and-switch never accepts it.
    await view.show(records.get('2').c);
    services.save = originalSave;
    await send('dirty', {dirty: true, noteDirty: true, state: {c: {...view.active}, drafts: {A: 'Saved before switch'},
        note: '先保留这个要求', scope: 'group', scrollTop: 10, composer: true}});
    await send('viewStatePatch', {patch: {scrollTop: 222, focus: 'note', textareas: {note: {start: 1, end: 1}}}});
    panel.visible = false; changed({webviewPanel: panel});
    await view.show(view.active); await receive({type: 'ready', instance: 'patch-restored'});
    restored = messages.findLast(m => m.type === 'content');
    assert.equal(restored.resume.scrollTop, 222);
    assert.equal(restored.resume.drafts.A, 'Saved before switch');
    switchAnswer='save';
    const nextItem = make('3'); records.set('3', nextItem); view.setRecords(records);
    const acceptedBeforeSwitch = events.filter(e => e.type === 'accept').length;
    await send('switch', {target: '3'});
    assert.equal(view.active.id, '3');
    assert.equal(records.get('2').data.options[0].after, 'Saved before switch');
    assert.equal(records.get('2').data.edit.requests.at(-1).text, '先保留这个要求');
    assert.equal(events.filter(e => e.type === 'accept').length, acceptedBeforeSwitch);
    await send('dirty', {dirty: true, noteDirty: false, state: {c: {...view.active}, drafts: {B: 'Must survive failed save'}, note: ''}});
    services.save = async () => {throw new Error('fixture failed switch save');};
    await send('switch', {target: '2'});
    assert.equal(view.active.id, '3');
    assert.match(messages.findLast(m => m.type === 'result').message, /未切换/);
    await send('dirty', {dirty: false, noteDirty: false, state: {c: {...view.active}, drafts: {}, note: ''}});
    let finishHandoff;
    services.handoff = async () => new Promise(resolve => {finishHandoff = resolve;});
    const handoffRun = send('handoff');
    await send('note', {text: '交接期间仍可保存新要求'});
    assert.equal(records.get('3').data.edit.requests.at(-1).text, '交接期间仍可保存新要求');
    finishHandoff(); await handoffRun;
});

test('filtered navigation and own saves preserve exact note bindings without accepting or guessing', async () => {
    let receive, version = 1;
    const messages = [], writes = [];
    const records = new Map(['1', '2', 'a', 'b'].map(id => [id, {c: {repo: '/fixture', owner: 'reply.tex', id, version: 'v1'},
        data: {version: 'v1', original: 'Same original.', edit: {kind: /^\d/.test(id) ? 'manuscript' : 'response', file: 'paper.tex', versions: ['v1'], requests: [],
            questions: [{id: id === '2' ? 'R1-Q30' : 'R1-Q3', file: 'reply.tex', quote: 'Question'}]},
        options: [...'ABC'].map(label => ({label, after: label + ' text.', changes: [], reason: label}))}}]));
    const services = {read: async c => structuredClone(records.get(c.id).data), style: () => require('./review_style').defaults,
        selection: () => 'A', pdfStatus: () => '', autoTranslate: () => false,
        directory: () => [...records.values()].map(r => ({id: r.c.id, kind: r.data.edit.kind, questions: r.data.edit.questions.map(q => q.id), requests: 0})),
        save: async (c, label, after) => {writes.push('save'); const r = records.get(c.id); r.data.options.find(o => o.label === label).after = after;
            r.c.version = r.data.version = 'v' + ++version; r.data.edit.versions.push(r.c.version); view.sync(records, c); return structuredClone(r.data);}, saved() {},
        accept: async c => {writes.push('accept'); records.delete(c.id); view.sync(records, c);}};
    const vscode = {Uri: {file: fsPath => ({fsPath})}, ViewColumn: {One: 1}, window: {createWebviewPanel: () => ({visible: true, reveal() {}, dispose() {},
        onDidDispose() {}, onDidChangeViewState() {}, webview: {asWebviewUri: uri => uri.fsPath, onDidReceiveMessage: fn => {let pageInstance; receive = message => {if (message.type === 'ready') pageInstance = message.instance; return fn({...message, instance: message.instance ?? pageInstance});};}, postMessage: m => messages.push(m)}})}};
    const view = createWorkbench(vscode, {subscriptions: []}, services);
    view.setRecords(records); await view.show(records.get('1').c); await receive({type: 'ready'});
    const send = (type, extra = {}) => receive({type, id: view.active.id, version: view.active.version, ...extra});
    await send('dirty', {dirty: true, noteDirty: true, state: {drafts: {B: 'B changed.'}, note: 'Keep C exact', scope: 'C',
        selected: {side: 'candidate', option: 'C', value: 'C text.', start: 2, end: 6}}});
    await send('save', {option: 'B', value: 'B changed.'});
    let resume = messages.findLast(m => m.type === 'saved').resume;
    assert.equal(resume.selected.option, 'C'); assert.equal(resume.selectionStale, false); assert.equal(resume.scope, 'C');
    await send('save', {option: 'C', value: 'Different C.'});
    resume = messages.findLast(m => m.type === 'saved').resume;
    assert.equal(resume.selectionStale, true); assert.equal(resume.selected.value, 'C text.'); assert.equal(resume.note, 'Keep C exact');
    const saves = writes.length;
    await send('save', {option: 'C', value: 'Different C.'}); assert.equal(writes.length, saves, 'unchanged saves do not create versions');
    await send('save', {option: 'C', value: ''}); assert.equal(records.get('1').data.options[2].after, '', 'deleting all candidate text is valid');
    await send('dirty', {dirty: false, noteDirty: false});
    await send('filter', {filter: {query: 'R1-Q3', kind: 'response', notes: false}});
    await send('next'); assert.equal(view.active.id, 'a');
    await send('next'); assert.equal(view.active.id, 'b');
    await send('previous'); assert.equal(view.active.id, 'a');
    await send('viewState', {state: {c: view.active, drafts: {}, note: '', scrollTop: 321, anchor: {id: 'text-C', top: -20}, focused: 'C', comparison: 'A:C'}});
    services.related = async () => view.show(records.get('1').c);
    await send('related', {index: 0}); assert.equal(view.active.id, '1');
    assert.equal(messages.findLast(m => m.type === 'relatedReturn').id, 'a');
    // The origin can receive an AI update while we inspect another item.
    records.get('a').c.version = records.get('a').data.version = 'returned-v2';
    await send('backRelated'); assert.equal(view.active.id, 'a'); assert.equal(view.active.version, 'returned-v2');
    const returned = messages.findLast(m => m.type === 'content');
    assert.equal(returned.resume.scrollTop, 321); assert.equal(returned.resume.comparison, 'A:C');
    assert.deepEqual(returned.resume.drafts, {}); assert.equal(returned.navigationFilter.kind, 'response');
    await send('viewState', {state: {c: view.active, drafts: {}, note: '', scrollTop: 400, focused: 'C', comparison: 'A:C',
        selected: {value: 'Disposable selection'}, composer: true}});
    records.get('a').c.version = records.get('a').data.version = 'ai-v3'; view.sync(records, view.active);
    const updated = messages.findLast(m => m.type === 'content');
    assert.equal(updated.c.version, 'ai-v3'); assert.equal(updated.resume.scrollTop, 400);
    assert.equal(updated.resume.focused, 'C'); assert.equal(updated.resume.selected, undefined); assert.equal(updated.resume.composer, false);
    await send('accept', {option: 'A'}); assert.equal(view.active.id, 'b');
    await send('related', {index: 0}); assert.equal(view.active.id, '1');
    records.delete('b'); view.setRecords(records);
    await send('backRelated'); assert.equal(view.active.id, '1');
    assert.match(messages.findLast(m => m.type === 'result').message, /不再可用/);
    records.set('b', {c: {repo: '/fixture', owner: 'reply.tex', id: 'b', version: 'v1'}, data: structuredClone(records.get('1').data)});
    records.get('b').data.edit.kind = 'response'; records.get('b').data.version = 'v1';
    await send('switch', {target: 'b'});
    await send('accept', {option: 'A'}); assert.equal(view.active.id, 'b', 'do not escape filter after its last item');
    await send('filter', {filter: {query: '', kind: '', notes: false}});
    await send('next'); assert.equal(view.active.id, '1');
    assert.deepEqual(filterItems(services.directory(), {query: 'R1-Q3', kind: '', notes: false}).map(i => i.id), ['1']);
    assert.deepEqual(filterItems(services.directory(), {query: '', kind: '', notes: true}), []);
    assert.equal(records.get('1').data.original, 'Same original.');
});

test('postponed queue persists per project and session without changing review state', async () => {
    let receive, session='round-one'; const values={}, messages=[];
    const workspaceState={get:(k, fallback)=>values[k] ?? fallback, update:async(k,v)=>{values[k]=structuredClone(v);}};
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'}, c2={...c,id:'2'};
    const data=id=>({id,version:'v1',original:'Old',source_match:true,edit:{file:'x.tex',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A'}]});
    const d1=data('1'), d2=data('2'), records=new Map([['1',{c,data:d1}],['2',{c:c2,data:d2}]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=>session,read:async x=>structuredClone(records.get(x.id).data),readNext:async x=>structuredClone(records.get(x.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[d1,d2].map(d=>({id:d.id,...d.edit,version:'v1'}))};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services); view.setRecords(records); await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'postpone',instance:'page',id:'1',version:'v1'});
    assert.equal(view.active.id,'2'); assert.equal(d1.edit.status,'pending');
    assert.deepEqual(values.reviewPostponed[JSON.stringify(['/fixture','state','round-one'])],['1']);
    await receive({type:'acceptBatch',instance:'page',id:'2',version:'v1',session:'round-one',items:[{id:'1',version:'v1',option:'A'}]});
    assert(messages.some(m=>m.type==='batchConflicts' && m.conflicts.some(row=>row.id==='1' && row.error.includes('已暂缓'))));
    await receive({type:'filter',filter:{query:'',kind:'',notes:false,queue:'deferred'}});
    await receive({type:'switch',instance:'page',id:'2',version:'v1',target:'1'});
    assert.equal(view.active.id,'1');
    await receive({type:'restorePostponed',instance:'page',id:'1',version:'v1'});
    assert.deepEqual(values.reviewPostponed[JSON.stringify(['/fixture','state','round-one'])],[]);
    await receive({type:'postpone',instance:'page',id:'1',version:'v1'});
    const reopened=createWorkbench(vscode,{subscriptions:[],workspaceState},services); reopened.setRecords(records);
    await reopened.show(c2); await receive({type:'ready',instance:'reopened'});
    assert.equal(messages.filter(m=>m.type==='content').at(-1).directory.find(i=>i.id==='1').postponed,true);
    session='round-two'; view.sync(records,c);
    assert.equal(messages.filter(m=>m.type==='directory').at(-1).directory.find(i=>i.id==='1').postponed,false);
    assert.equal(filterItems([{id:'1',postponed:true},{id:'2'}],{query:'',kind:'',notes:false}).length,1);
});

test('restored note compares displayed newlines without changing the original concurrency value', async () => {
    for (const [text, blocked] of [['first\nsecond\nthird', false], ['changed', true]]) {
        let receive;
        const values={}, messages=[];
        const workspaceState={get:(k,f)=>values[k] ?? f,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const c={repo:'/fixture',owner:'state',id:'1',version:'v1'};
        const data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[]};
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},dispose(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
        const services={session:()=> 'batch',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[]};
        const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(new Map([['1',{c,data}]]));
        await view.show(c);await receive({type:'ready',instance:'one'});
        await receive({type:'stashClose',instance:'one',id:'1',version:'v1',state:{c,drafts:{},note:text,purpose:'revision',editingNote:{id:'n1',previousText:'first\r\nsecond\rthird',previousPurpose:'revision'},scope:'group',editors:[],textareas:{},expandedNotes:[]}});
        await view.show(c);await receive({type:'ready',instance:'two'});
        const stash=messages.findLast(m=>m.type==='content').stashes[0];
        await receive({type:'restoreStash',instance:'two',id:'1',version:'v1',stash:stash.id});
        assert.equal(messages.findLast(m=>m.type==='content').resume.editingNote.previousText,'first\r\nsecond\rthird');
        if (blocked) assert.throws(()=>view.assertBatchSafe(),/未保存草稿/); else view.assertBatchSafe();
    }
});

test('stash closes and restores only the exact session and source baseline', async () => {
    let receive, onDispose, session='s1', data;
    const values={}, messages=[], writes=[];
    const workspaceState={get:(k,f)=>values[k] ?? f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const c={repo:'/stash-project',owner:'state',id:'1',version:'v1'};
    const make=original=>({id:'1',version:'v1',original,source_match:true,block:{id:'b',text:original,source_revision:original},edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate',reason:'A'}]});
    data=make('Original');
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showWarningMessage:async()=>undefined,createWebviewPanel:()=>({visible:true,reveal(){},dispose(){onDispose();},onDidDispose:f=>{onDispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=>session,read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],save:()=>writes.push('save'),note:()=>writes.push('note'),saveSource:()=>writes.push('source')};
    const context={subscriptions:[],workspaceState};
    const state={c,drafts:{A:'Draft'},blockDraft:'Source draft',note:'Note draft',selected:{side:'original',value:'Original',start:0,end:3},scope:'original',editors:['A'],textareas:{},expandedNotes:[]};
    let view=createWorkbench(vscode,context,services); view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'one'});
    await receive({type:'stashClose',instance:'one',id:'1',version:'v1',state});
    assert.equal(view.active,undefined); assert.deepEqual(writes,[]);
    view=createWorkbench(vscode,context,services); view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'two'});
    const stash=messages.filter(m=>m.type==='content').at(-1).stashes[0]; assert.equal(stash.exact,true);
    await receive({type:'restoreStash',instance:'two',id:'1',version:'v1',stash:stash.id});
    const restored=messages.filter(m=>m.type==='content').at(-1).resume;
    assert.equal(restored.drafts.A,'Draft'); assert.equal(restored.blockDraft,'Source draft'); assert.equal(restored.note,'Note draft'); assert.deepEqual(writes,[]);
    data=make('Changed'); session='s2';
    view=createWorkbench(vscode,context,services); view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'three'});
    const stale=messages.filter(m=>m.type==='content').at(-1).stashes[0]; assert.equal(stale.exact,false); assert.equal(stale.original,'Original');
    await receive({type:'restoreStash',instance:'three',id:'1',version:'v1',stash:stale.id});
    assert(messages.some(m=>m.error && m.message.includes('基准已变化'))); assert.deepEqual(writes,[]);
    const other={...c,repo:'/other-project'};
    view=createWorkbench(vscode,context,services); view.setRecords(new Map([['1',{c:other,data}]])); await view.show(other); await receive({type:'ready',instance:'four'});
    assert.deepEqual(messages.filter(m=>m.type==='content').at(-1).stashes,[]);
});

test('stash preserves an exact selection on a different question card', async () => {
    let receive,dispose; const values={},messages=[],notes=[];
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const c={repo:'/fixture',owner:'state',id:'1',version:'v1'}, other={...c,id:'2',version:'v2'};
    const question={id:'Q',file:'q.txt',quote:'Explain.'}, questionKey=JSON.stringify([question.id,question.file,question.quote]);
    const make=(id,version)=>({id,version,original:'Original '+id,source_match:true,edit:{file:id+'.tex',kind:'manuscript',versions:[version],requests:[],questions:[question]},options:[{label:'A',after:'Candidate '+id,reason:'A'}]});
    const one=make('1','v1'),two=make('2','v2'),records=new Map([['1',{c,data:one}],['2',{c:other,data:two}]]);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>{messages.push(m);if(m.type==='switchDraft')return receive({type:'switchDraft',instance:'q',token:m.token,answer:'save'});}}})}};
    const services={session:()=> 'session',read:async target=>structuredClone(records.get(target.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],questions:()=>[{key:questionKey,question,entries:[{id:'1',version:'v1'},{id:'2',version:'v2'}],snapshot:'[]'}],note:async(...args)=>notes.push(args),saved:()=>{}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services),open=async instance=>{view.setRecords(records);await view.show(c);await receive({type:'ready',instance});};
    const selected={side:'candidate',option:'A',questionTarget:'2',questionTargetVersion:'v2',questionKey,questionSource:'Candidate 2',questionViewStyle:'full',session:'session',value:'Candidate 2',start:0,end:9};
    selected.questionSourceKey=JSON.stringify(['session',questionKey,'2','v2','candidate','A','full','Candidate 2']);
    await open('p');await receive({type:'stashClose',instance:'p',...c,state:{c,drafts:{},note:'Draft note',selected,scope:'group',editors:[],textareas:{},expandedNotes:[]}});
    await open('q');const stash=messages.findLast(m=>m.type==='content').stashes[0];assert.equal(stash.exact,true);
    await receive({type:'restoreStash',instance:'q',...c,stash:stash.id});assert.deepEqual(messages.findLast(m=>m.type==='content').resume.selected,selected);
    const mode=JSON.stringify(['session',questionKey,'full','question']);await receive({type:'questionTranslationView',instance:'q',...c,session:'session',view:mode,visible:[]});
    await view.show(other);assert.equal(notes[0][0].id,'2');assert.equal(notes[0][1].quote,'Candidate');
    await view.show(c);
    await receive({type:'stashClose',instance:'q',...c,state:{c,drafts:{},note:'Preserve me',selected,scope:'group',editors:[],textareas:{},expandedNotes:[]}});
    records.set('2',{c:{...other,version:'v3'},data:make('2','v3')});
    await open('r');assert.equal(messages.findLast(m=>m.type==='content').stashes[0].exact,false,'changed target version cannot restore old binding');
});

test('a draft already stale before stashing cannot be restored as an exact draft', async () => {
    let receive,dispose;const values={},messages=[], c={repo:'/stale',owner:'state',id:'1',version:'v2'};
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const data={id:'1',version:'v2',original:'Current',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1','v2'],requests:[]},options:[{label:'A',after:'Current candidate'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}]};
    const open=async()=>{const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});return view;};
    await open();await receive({type:'stashClose',instance:'p',id:'1',version:'v2',state:{c,drafts:{A:'Old draft'},oldOriginal:'Old',candidateDraftStale:true,sourceDraftStale:true}});
    await open();const stash=messages.filter(m=>m.type==='content').at(-1).stashes[0];assert.equal(stash.exact,false);assert.equal(stash.state.oldOriginal,'Old');
    await receive({type:'restoreStash',instance:'p',id:'1',version:'v2',stash:stash.id});assert(messages.some(m=>m.error&&m.message.includes('基准已变化')));
});

test('retired history messages cannot read or adopt old candidates', async () => {
    let receive; const messages=[], writes=[];
    const c={repo:'/history',owner:'state',id:'1',version:'v2'};
    const data={id:'1',version:'v2',original:'Current',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1','v2'],requests:[]},options:[{label:'A',after:'Now',reason:'A'}]};
    const old={version:'v1',original:'Old',options:[{label:'A',after:'Old choice'}],edit:{...data.edit,previous_feedback:{version:'v1',requests:[{text:'Old note'}]}}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),history:async()=>{writes.push('history');return structuredClone(old);},style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],accept:()=>writes.push('accept'),save:()=>writes.push('save')};
    const view=createWorkbench(vscode,{subscriptions:[]},services); view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'page'});
    await receive({type:'readHistory',instance:'page',id:'1',version:'v2',historyVersion:'v1'});
    assert(!messages.some(m=>m.type==='history')); assert(messages.some(m=>m.error));
    await receive({type:'adoptHistory',instance:'page',id:'1',version:'v2',option:'A',target:'A'});
    assert(!messages.some(m=>m.type==='historyAdopted')); assert.deepEqual(writes,[]);
    await receive({type:'readHistory',instance:'page',id:'1',version:'v2',historyVersion:'other'});
    assert(!messages.some(m=>m.type==='history'));
    await receive({type:'adoptHistory',instance:'page',id:'1',version:'v1',option:'A',target:'A'});
    assert(messages.some(m=>m.error && m.message.includes('当前项已更新'))); assert.deepEqual(writes,[]);
});

test('toolbar preferences save only supported action order and remain profile scoped', async () => {
    let receive; const messages=[], values={}, writes=[];
    const globalState={get:(key,fallback)=>values[key] ?? fallback,update:async(key,value)=>{writes.push(key);values[key]=structuredClone(value);}};
    const c={repo:'/one',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Old',source_match:true,edit:{file:'main.tex',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[],
        toolbar:()=>values.reviewToolbar,saveToolbar:async value=>{writes.push('reviewToolbar');values.reviewToolbar=structuredClone(value);}};
    const view=createWorkbench(vscode,{subscriptions:[],globalState},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    const initial=messages.findLast(m=>m.type==='content').toolbar;assert.deepEqual(initial.visible,require('./review_toolbar').defaults.visible);
    await receive({type:'toolbarSave',instance:'page',toolbar:{order:['unknown'],visible:['unknown']}});assert.deepEqual(writes,[]);assert(messages.findLast(m=>m.type==='toolbarResult').error);
    const value={order:['localLatex.saveBuild',...initial.order].reverse(),visible:['handoff','source','localLatex.saveBuild']};await receive({type:'toolbarSave',instance:'page',toolbar:value});
    assert.deepEqual(writes,['reviewToolbar']);assert.deepEqual(values.reviewToolbar,value);
    await view.show(c);assert.deepEqual(messages.findLast(m=>m.type==='content').toolbar,value);
    const reset={order:[...initial.order],visible:['previous','next']};
    await receive({type:'toolbarSave',instance:'page',toolbar:reset});
    await receive({type:'reviewMode',instance:'page',...c,mode:'question',viewStyle:'full',questionKey:''});
    await view.show(c);
    assert.deepEqual(messages.findLast(m=>m.type==='content').toolbar,reset);
    assert.deepEqual(values.reviewToolbar,reset);
    values.reviewToolbar={order:['unknown'],visible:['unknown']};
    await assert.rejects(view.show(c),/工具栏设置无效/);
});

test('review page no longer exposes the retired question confirmation', () => {
    const page=require('./review_workbench').html('nonce');
    assert(!page.includes('问题核对'));assert(!page.includes('确认本题无需修改正文'));assert(page.includes('准备撰写回复'));
});

test('postpone does not override a later explicit navigation even when the author returns', async () => {
    for (const mode of ['same','other','back']) {
        let receive,release,start;const begun=new Promise(r=>start=r),gate=new Promise(r=>release=r),values={};
        const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);start();await gate;}};
        const c={repo:'/nav',owner:'state',id:'1',version:'v1'}, c2={...c,id:'2'},c3={...c,id:'3'};
        const data=id=>({id,version:'v1',original:'Old',source_match:true,edit:{file:'x',kind:'manuscript',status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]});
        const records=new Map([c,c2,c3].map(x=>[x.id,{c:x,data:data(x.id)}]));
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
        const services={session:()=> 's',read:async x=>structuredClone(records.get(x.id).data),readNext:async x=>structuredClone(records.get(x.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[...records].map(([id,r])=>({id,...r.data.edit}))};
        const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(c);await receive({type:'ready',instance:'p'});
        const running=receive({type:'postpone',instance:'p',id:'1',version:'v1'});await begun;
        if(mode==='same') await view.show(c); else {await view.show(c3); if(mode==='back') await view.show(c);}
        release();await running;assert.equal(view.active.id,mode==='other'?'3':'1',mode);assert.deepEqual(values.reviewPostponed[JSON.stringify(['/nav','state','s'])],['1']);
    }
});

test('question snapshots distinguish exact question identities', () => {
    const {questionRows}=require('./inline_review');
    const q1={id:'Q1',file:'review.txt',quote:'First question'},q2={id:'Q1',file:'review.txt',quote:'Second question'};
    const state={edits:{},cards:{},sources:{},question_stages:[q1,q2].map(question=>({question,phase:'正文审核中',readiness:{ready:true}}))};
    const rows=questionRows(state);assert.equal(rows.length,2);assert.notEqual(rows[0].key,rows[1].key);
});

test('single workspace draft record retains only current and previous batch per project', async () => {
    let receive, dispose, session='s1';const values={}, messages=[];
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const c={repo:'/limited',owner:'state',id:'1',version:'v1'}, other={...c,repo:'/other'};
    const data=t=>({id:'1',version:t.version,original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:[t.version],requests:[]},options:[{label:'A',after:'Candidate'}]});
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showWarningMessage:async()=> '替换暂存',createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={session:()=>session,read:async t=>data(t),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data(c).edit}]};
    async function stash(target,text){const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(new Map([['1',{c:target,data:data(target)}]]));await view.show(target);await receive({type:'ready',instance:'p'});await receive({type:'stashClose',instance:'p',id:'1',version:target.version,state:{c:target,drafts:{A:text},note:'note',scope:'group',editors:[],textareas:{},expandedNotes:[]}});}
    await stash(other,'other');await stash(c,'first');
    const count=()=>Object.entries(values.reviewDrafts).filter(([k,d])=>k!=='_batches'&&d.c.repo==='/limited');
    const size=JSON.stringify(values.reviewDrafts).length;
    for(let i=0;i<5;i++){c.version='v'+(i+2);await stash(c,'other');}
    assert.equal(count().length,1);assert.equal(count()[0][1].state.drafts.A,'other');assert.equal(JSON.stringify(values.reviewDrafts).length,size);
    session='s2';await stash(c,'batch2');session='s3';await stash(c,'batch3');
    assert.deepEqual(count().map(([,d])=>d.session).sort(),['s2','s3']);
    assert(Object.values(values.reviewDrafts).some(d=>d?.c?.repo==='/other'&&d.state.drafts.A==='other'));
    assert.deepEqual(values.reviewDrafts._batches[JSON.stringify(['/limited','state'])],['s3','s2']);
    for (const next of ['s4','s5']) {
        session=next;const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);
        view.setRecords(new Map([['1',{c,data:data(c)}]]));await view.show(c);
    }
    assert.equal(count().length,0,'batches without stashes still advance the retention window');
    assert(Object.values(values.reviewDrafts).some(d=>d?.c?.repo==='/other'));
});

test('observed empty sessions roll closed and other-project drafts in order', async () => {
    let receive, dispose, release, waiting=false, session='A'; const values={}, errors=[];
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{if(waiting){waiting=false;await new Promise(r=>release=r);}values[k]=structuredClone(v);}};
    const c={repo:'/closed',owner:'state',id:'1',version:'v1'}, other={...c,repo:'/other'};
    const data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showErrorMessage:m=>errors.push(m),createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage(){}}})}};
    const services={session:t=>t.repo===c.repo?session:'other-session',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}]};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});
    await receive({type:'stashClose',instance:'p',id:'1',version:'v1',state:{c,drafts:{A:'private A'},note:'private note',selected:{value:'nested secret'}}});
    session='B';waiting=true;view.observeSession(c,'B');await new Promise(r=>setImmediate(r));
    session='C';view.observeSession(c,'C');release();
    await view.show(other);view.sync(new Map(),c);
    await view.show(c);assert.deepEqual(values.reviewDrafts._batches[JSON.stringify(['/closed','state'])],['C','B']);
    assert(!JSON.stringify(values.reviewDrafts).includes('private'));assert.deepEqual(errors,[]);
});

test('restored components are consumed only after successful saves and preserve the old base', async () => {
    for (const component of ['note','edit','candidate','source','failure']) {
        let receive,dispose;const values={},messages=[],writes=[];
        const c={repo:'/consume',owner:'state',id:'1',version:'v1'};
        let data={id:'1',version:'v1',original:'Original',source_match:true,block:{id:'b',text:'Original\n'},edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[{id:'r1',version:'v1',status:'open',text:'old'}]},options:[{label:'A',after:'Candidate'}]};
        const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showWarningMessage:async(_m,_o,a)=>a,showErrorMessage:m=>messages.push({error:true,message:m}),createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
        const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],saved(){},note:async(_c,_selection,text)=>{if(component==='failure')throw Error('note failed');writes.push(text);},editNote:async(_c,note,text,previous)=>{assert.equal(note.id,'r1');assert.equal(previous,'old');writes.push(text);},save:async(_c,_label,value)=>{writes.push(value);data={...data,version:'v2',edit:{...data.edit,versions:['v1','v2']},options:[{label:'A',after:value}]};return structuredClone(data);},saveSource:async(_c,_block,value)=>{writes.push(value);}};
        const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services), records=new Map([['1',{c,data}]]);view.setRecords(records);await view.show(c);await receive({type:'ready',instance:'p'});
        const state={c,drafts:{A:'New candidate'},blockDraft:'New source',note:'New note',...(component==='edit'?{editingNote:{id:'r1',previousText:'old'}}:{}),scope:'group',editors:[],textareas:{},expandedNotes:[]};
        await receive({type:'stashClose',instance:'p',id:'1',version:'v1',state});view.setRecords(records);await view.show(c);await receive({type:'ready',instance:'q'});
        const draft=messages.findLast(m=>m.type==='content').stashes[0];await receive({type:'restoreStash',instance:'q',id:'1',version:'v1',stash:draft.id});
        if(component==='candidate') {
            await receive({type:'dirty',instance:'q',id:'1',version:'v1',dirty:true,noteDirty:false,state:{...state,note:''}});
            await receive({type:'save',instance:'q',id:'1',version:'v1',option:'A',value:'New candidate'});
            await receive({type:'accept',instance:'q',id:'1',version:'v2',option:'A'});
            assert(messages.some(m=>m.error&&m.message.includes('先保存候选和返修要求')),'unsaved source still blocks acceptance');
        }
        else if(component==='source') await receive({type:'saveSource',instance:'q',id:'1',version:'v1',value:'New source'});
        else {await receive({type:'dirty',instance:'q',id:'1',version:'v1',dirty:false,noteDirty:true,state});await receive(component==='edit'?{type:'editNote',instance:'q',id:'1',version:'v1',request:'r1',previousText:'old',text:'New note'}:{type:'note',instance:'q',id:'1',version:'v1',side:'original',text:'New note'});}
        const record=values.reviewDrafts[draft.id];assert(record,component);
        assert.equal(record.state.note,['note','edit'].includes(component)?'':'New note',component);
        assert.equal(record.state.drafts.A,component==='candidate'?undefined:'New candidate',component);
        assert.equal(record.state.blockDraft,component==='source'?undefined:'New source',component);
        assert.equal(record.c.version,'v1');assert.equal(record.original,'Original');
        if(component==='failure') assert(messages.some(m=>m.error&&m.message.includes('note failed')));
        if(component==='candidate') assert.equal(messages.findLast(m=>m.type==='saved').stashes[0].exact,false);
    }
});

test('an old note save does not consume a newer identical stash or clear its page', async () => {
    let receive,dispose,release,started;const begun=new Promise(r=>started=r),gate=new Promise(r=>release=r),values={},messages=[];
    const c={repo:'/race',owner:'state',id:'1',version:'v1'}, data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showWarningMessage:async(_m,_o,a)=>a,showErrorMessage:m=>messages.push({error:true,message:m}),createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],note:async()=>{started();await gate;}};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services),records=new Map([['1',{c,data}]]),state={c,drafts:{},note:'same',purpose:'skill',scope:'group',editors:[],textareas:{}};
    const open=async instance=>{view.setRecords(records);await view.show(c);await receive({type:'ready',instance});};
    await open('p');await receive({type:'stashClose',instance:'p',id:'1',version:'v1',state});await open('q');
    const draft=messages.findLast(m=>m.type==='content').stashes[0];await receive({type:'restoreStash',instance:'q',id:'1',version:'v1',stash:draft.id});
    const saving=receive({type:'note',instance:'q',id:'1',version:'v1',side:'original',text:'same'});await begun;
    dispose();await open('r');await receive({type:'stashClose',instance:'r',id:'1',version:'v1',state});
    const replacement=structuredClone(values.reviewDrafts[draft.id]);assert.notEqual(JSON.stringify(replacement),undefined);
    await open('s');await receive({type:'restoreStash',instance:'s',id:'1',version:'v1',stash:draft.id});
    release();await saving;assert.deepEqual(values.reviewDrafts[draft.id],replacement);
    assert.equal(messages.findLast(m=>m.type==='content').resume.note,'same');
    assert.equal(messages.findLast(m=>m.type==='content').resume.purpose,'skill');
});

test('a changed purpose during note save remains in the draft', async () => {
    let receive,release,start;const begun=new Promise(r=>start=r),gate=new Promise(r=>release=r),messages=[],saved=[];
    const c={repo:'/purpose-race',owner:'state',id:'1',version:'v1'},data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],note:async(_c,selected)=>{saved.push(selected.purpose);start();await gate;}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});
    await receive({type:'dirty',instance:'p',id:'1',version:'v1',dirty:false,noteDirty:true,state:{c,drafts:{},note:'same',purpose:'personal'}});
    const saving=receive({type:'note',instance:'p',id:'1',version:'v1',side:'original',text:'same',purpose:'personal'});await begun;
    await receive({type:'dirty',instance:'p',id:'1',version:'v1',dirty:false,noteDirty:true,state:{c,drafts:{},note:'same',purpose:'discussion'}});
    release();await saving;assert.deepEqual(saved,['personal']);assert.equal(messages.findLast(m=>m.type==='noteSaved').preserveInput,true);
});

test('saving the only restored note removes a record containing just an unchanged block', async () => {
    let receive,dispose;const values={},messages=[],notes=[];
    const c={repo:'/only-note',owner:'state',id:'1',version:'v1'},data={id:'1',version:'v1',original:'Original',source_match:true,block:{id:'b',text:'Original\n'},edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],note:async(_c,_selected,text)=>notes.push(text)};
    const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services),records=new Map([['1',{c,data}]]);
    const open=async instance=>{view.setRecords(records);await view.show(c);await receive({type:'ready',instance});};
    await open('p');await receive({type:'stashClose',instance:'p',id:'1',version:'v1',state:{c,drafts:{},blockDraft:'Original\n',note:'new note'}});
    await open('q');const stash=messages.findLast(m=>m.type==='content').stashes[0];await receive({type:'restoreStash',instance:'q',id:'1',version:'v1',stash:stash.id});
    await receive({type:'note',instance:'q',id:'1',version:'v1',side:'original',text:'new note'});
    assert.deepEqual(notes,['new note']);assert.equal(values.reviewDrafts[stash.id],undefined);assert.deepEqual(messages.findLast(m=>m.type==='stashes').stashes,[]);
    for (const text of ['another note','new note']) {
        await receive({type:'dirty',instance:'q',id:'1',version:'v1',dirty:false,noteDirty:true,state:{c,drafts:{},note:text}});
        const before=messages.length;await receive({type:'note',instance:'q',id:'1',version:'v1',side:'original',text});
        assert(messages.slice(before).some(m=>m.type==='noteSaved'));assert(!messages.slice(before).some(m=>m.error));
    }
    assert.deepEqual(notes,['new note','another note','new note']);
});

test('saving a last candidate or source draft allows a later independent note', async () => {
    for (const component of ['candidate','source']) {
        let receive,dispose;const values={},messages=[],notes=[];
        const c={repo:'/last-'+component,owner:'state',id:'1',version:'v1'};
        let data={id:'1',version:'v1',original:'Original',source_match:true,block:{id:'b',text:'Original\n'},edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
        const workspaceState={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},dispose(){dispose();},onDidDispose:f=>{dispose=f;},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
        const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],saved(){},note:async(_c,_selected,text)=>notes.push(text),saveSource:async()=>{},save:async()=>{data={...data,version:'v2',edit:{...data.edit,versions:['v1','v2']},options:[{label:'A',after:'new candidate'}]};return structuredClone(data);}};
        const view=createWorkbench(vscode,{subscriptions:[],workspaceState},services),records=new Map([['1',{c,data}]]),open=async instance=>{view.setRecords(records);await view.show(c);await receive({type:'ready',instance});};
        await open('p');const state={c,drafts:component==='candidate'?{A:'new candidate'}:{},blockDraft:component==='source'?'new source':'Original\n',note:''};
        await receive({type:'stashClose',instance:'p',id:'1',version:'v1',state});await open('q');const stash=messages.findLast(m=>m.type==='content').stashes[0];
        await receive({type:'restoreStash',instance:'q',id:'1',version:'v1',stash:stash.id});
        if(component==='candidate') await receive({type:'save',instance:'q',id:'1',version:'v1',option:'A',value:'new candidate'});
        else await receive({type:'saveSource',instance:'q',id:'1',version:'v1',value:'new source'});
        assert.equal(values.reviewDrafts[stash.id],undefined,component);
        const version=view.active.version;await receive({type:'dirty',instance:'q',id:'1',version,dirty:false,noteDirty:true,state:{c:{...c,version},drafts:{},note:'later'}});
        const before=messages.length;await receive({type:'note',instance:'q',id:'1',version,side:'original',text:'later'});
        assert.deepEqual(notes,['later'],component);assert(messages.slice(before).some(m=>m.type==='noteSaved'),component);assert(!messages.slice(before).some(m=>m.error),component);
    }
});

test('typing a newer candidate while save-and-accept runs keeps it and stops acceptance', async () => {
    let receive,release,start;const begun=new Promise(r=>start=r),gate=new Promise(r=>release=r),messages=[],accepted=[];
    const c={repo:'/typing',owner:'state',id:'1',version:'v1'},data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],save:async()=>{start();await gate;return {...data,version:'v2',options:[{label:'A',after:'first'}]};},accept:async()=>accepted.push(true)};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});
    await receive({type:'dirty',instance:'p',id:'1',version:'v1',dirty:true,state:{c,drafts:{A:'first'}}});
    const saving=receive({type:'saveAccept',instance:'p',id:'1',version:'v1',option:'A',value:'first'});await begun;
    await receive({type:'dirty',instance:'p',id:'1',version:'v1',dirty:true,state:{c,drafts:{A:'newer'}}});release();await saving;
    assert.deepEqual(accepted,[]);assert.equal(messages.findLast(m=>m.type==='saved').resume.drafts.A,'newer');
    assert(messages.some(m=>m.error&&m.message.includes('保存期间产生的新草稿')));
});

test('batch selections survive page reconstruction and remove only accepted identities', async () => {
    let receive, session='s'; const messages=[];
    const c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Original',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'Candidate'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=>session,read:async()=>structuredClone(data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',...data.edit}],acceptBatch:async()=>({accepted:['1']})};
    const view=createWorkbench(vscode,{subscriptions:[]},services); view.setRecords(new Map([['1',{c,data}]])); await view.show(c); await receive({type:'ready',instance:'one'});
    const items=[{id:'1',version:'v1',option:'A'},{id:'2',version:'old',option:'B'}];
    await receive({type:'batchSelection',instance:'one',repo:c.repo,owner:c.owner,session,items});
    await receive({type:'ready',instance:'two'}); assert.deepEqual(messages.findLast(m=>m.type==='content').batchItems,items);
    await receive({type:'acceptBatch',instance:'two',repo:c.repo,owner:c.owner,id:'1',version:'v1',session,items:[]});
    assert.match(messages.findLast(m=>m.error).message,/请先选择/);
    view.decisionsCompleted([{...c,option:'B'}],session);
    await receive({type:'ready',instance:'external'});assert.deepEqual(messages.findLast(m=>m.type==='content').batchItems,[items[1]]);
    await receive({type:'batchSelection',instance:'external',repo:c.repo,owner:c.owner,session,items});
    await receive({type:'ready',instance:'two'});
    await receive({type:'acceptBatch',instance:'two',repo:c.repo,owner:c.owner,id:'1',version:'v1',session,items:[items[0]]});
    await receive({type:'ready',instance:'three'}); assert.deepEqual(messages.findLast(m=>m.type==='content').batchItems,[items[1]]);
    session='next'; await receive({type:'ready',instance:'four'}); assert.deepEqual(messages.findLast(m=>m.type==='content').batchItems,[]);
    await receive({type:'batchSelection',instance:'one',repo:c.repo,owner:c.owner,session:'s',items});
    await receive({type:'ready',instance:'five'}); assert.deepEqual(messages.findLast(m=>m.type==='content').batchItems,[]);
});

test('durable batch receipt precedes deferred refresh and failures release the refresh', async () => {
    for (const succeed of [true,false]) {
        let receive,resolve,reject;const messages=[], c={repo:'/batch',owner:'state',id:'1',version:'v1'};
        const data={id:'1',version:'v1',original:'Old',source_match:true,edit:{file:'m',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]};
        const records=new Map([['1',{c,data}]]), gate=new Promise((yes,no)=>{resolve=yes;reject=no;});
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showErrorMessage(){},createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
        const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...data.edit}],acceptPending:()=>false,acceptBatch:()=>gate};
        const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(records);await view.show(c);await receive({type:'ready',instance:'page'});
        await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'}]});
        const start=messages.length;view.sync(records,c);view.sync(records,c);
        assert(!messages.slice(start).some(m=>m.type==='questionRows'));
        if (succeed) {view.decisionsCompleted([{...c,option:'A'}],'s');resolve({accepted:['1']});}
        else reject(Error('fixture failure'));
        await new Promise(done=>setImmediate(done));
        const emitted=messages.slice(start), refresh=emitted.findIndex(m=>m.type==='questionRows');assert(refresh>=0);
        if (succeed) assert(emitted.findIndex(m=>m.type==='batchAccepted')<refresh);
        else assert(!emitted.some(m=>m.type==='batchAccepted'));
    }
});

test('an old batch cannot replay deferred records into a new session with reused identities', async () => {
    let receive,resolve,session='old';const messages=[],c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const make=original=>({id:'1',version:'v1',original,source_match:true,edit:{file:'m',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]});
    const old=make('old session'),current=make('new session');const gate=new Promise(yes=>resolve=yes);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=>session,read:async()=>old,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...old.edit}],acceptPending:()=>false,acceptBatch:()=>gate};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data:old}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session,items:[{id:'1',version:'v1',option:'A'}]});
    view.sync(new Map([['1',{c,data:old}]]),c);session='new';view.sync(new Map([['1',{c,data:current}]]),c);
    const before=messages.length;view.decisionsCompleted([{...c,option:'A'}],'old');resolve({accepted:['1']});await new Promise(done=>setImmediate(done));
    assert(!messages.slice(before).some(m=>m.type==='batchAccepted'));
    await receive({type:'ready',instance:'next'});assert.equal(messages.findLast(m=>m.type==='content').data.original,'new session');
});

test('deferred automatic synchronization does not authorize a later AI version', async () => {
    let receive,reject;const messages=[],c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const make=version=>({id:'1',version,original:'Original '+version,source_match:true,edit:{file:'m',kind:'manuscript',versions:[version],requests:[]},options:[{label:'A',after:'New'}]});
    const data=make('v1'),gate=new Promise((_yes,no)=>reject=no);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showErrorMessage(){},createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...data.edit}],acceptPending:()=>false,acceptBatch:()=>gate};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'}]});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,noteDirty:true,state:{drafts:{A:'Keep candidate'},note:'Keep note'}});
    const packet=version=>new Map([['1',{c:{...c,version},data:make(version)}]]);
    view.sync(packet('v2'),c,new Set(['1']));view.sync(packet('v3'),c);reject(Error('fixture failure'));await new Promise(done=>setImmediate(done));
    assert.equal(view.active.version,'v1');assert(messages.some(m=>m.type==='conflict'&&m.message.includes('未保存编辑仍保留')));
    await receive({type:'ready',instance:'next'});const resume=messages.findLast(m=>m.type==='content').resume;
    assert.equal(resume.drafts.A,'Keep candidate');assert.equal(resume.note,'Keep note');
});

test('deferred synchronization retains its marker for the same exact version', async () => {
    let receive,reject;const messages=[],c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const make=version=>({id:'1',version,original:'Original '+version,source_match:true,edit:{file:'m',kind:'manuscript',versions:[version],requests:[]},options:[{label:'A',after:'New'}]});
    const data=make('v1'),gate=new Promise((_yes,no)=>reject=no);
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{showErrorMessage(){},createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...data.edit}],acceptPending:()=>false,acceptBatch:()=>gate};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'}]});
    await receive({type:'dirty',instance:'page',id:'1',version:'v1',dirty:true,state:{drafts:{A:'Keep draft'}}});
    const packet=()=>new Map([['1',{c:{...c,version:'v2'},data:make('v2') }]]);
    view.sync(packet(),c,new Set(['1']));view.sync(packet(),c);reject(Error('fixture failure'));await new Promise(done=>setImmediate(done));
    assert.equal(view.active.version,'v2');const resume=messages.findLast(m=>m.type==='content').resume;
    assert.equal(resume.drafts.A,'Keep draft');assert(resume.candidateDraftStale);
});

test('batch acceptance advances to the next question only when the current question is exhausted', async () => {
    for (const retain of [true,false]) {
        let receive, view; const values={}, messages=[], session='s';
        const workspaceState={get:(k,fallback)=>values[k] ?? fallback,update:async(k,v)=>{values[k]=structuredClone(v);}};
        const questions=[{id:'q1',file:'q',quote:'one'},{id:'q2',file:'q',quote:'two'}], keys=questions.map(q=>JSON.stringify([q.id,q.file,q.quote]));
        const make=id=>({id,version:'v1',original:'Old',source_match:true,edit:{file:'m',kind:'manuscript',status:'pending',versions:['v1'],requests:[],questions:[]},options:[{label:'A',after:'New'}]});
        const records=new Map(['1','2','3'].map(id=>[id,{c:{repo:'/batch',owner:'state',id,version:'v1'},data:make(id)}]));
        const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
        const services={session:()=>session,read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
            directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,...data.edit})),
            questions:()=>questions.map((question,i)=>({key:keys[i],question,entries:(i===0?['1','2']:['3']).filter(id=>records.has(id)).map(id=>({id,version:'v1'})),snapshot:'[]'})),
            acceptBatch:async()=>{records.delete('1');if(!retain)records.delete('2');view.sync(records,{repo:'/batch',owner:'state'});return {accepted:['1']};}};
        view=createWorkbench(vscode,{subscriptions:[],workspaceState},services);view.setRecords(records);await view.show(records.get('1').c);await receive({type:'ready',instance:'page'});
        await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session,questionKey:keys[0],questionOnly:true,items:[{id:'1',version:'v1',option:'A'}]});
        assert.equal(view.active.id,retain?'2':'3');
        if(!retain)assert.equal(values.reviewQuestionPosition[JSON.stringify(['/batch','state'])].key,keys[1]);
        assert(messages.some(m=>m.type==='batchAccepted'));
    }
});

test('saved batch with a failed refresh clears the selection and warns against repeating', async () => {
    let receive; const messages=[], c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Old',source_match:true,edit:{file:'m',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...data.edit}],acceptBatch:async()=>({accepted:['1'],refresh_error:'fixture error'})};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'}]});
    assert(messages.some(m=>m.type==='batchAccepted'));
    assert.match(messages.findLast(m=>m.type==='unavailable').message,/接收已保存.*勿重复接收/);
});

test('interrupted host transaction blocks further batch actions until status is reloaded', async () => {
    let receive; const messages=[], c={repo:'/batch',owner:'state',id:'1',version:'v1'};
    const data={id:'1',version:'v1',original:'Old',source_match:true,edit:{file:'m',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
    const services={session:()=> 's',read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,directory:()=>[{id:'1',version:'v1',...data.edit}],acceptBatch:async()=>{throw Error('审核宿主事务失败；请核对待恢复意图');}};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'page'});
    await receive({type:'acceptBatch',instance:'page',id:'1',version:'v1',session:'s',items:[{id:'1',version:'v1',option:'A'}]});
    assert.match(messages.findLast(m=>m.type==='unavailable').message,/审核宿主事务失败/);
    assert(!messages.some(m=>m.type==='batchAccepted'));
});

test('translation selection resolves the exact candidate cache key and rejects stale provider', async () => {
    let receive, provider='controlled'; const messages=[], notes=[];
    const c={repo:'/translated',owner:'state',id:'1',version:'v1'}, data={id:'1',version:'v1',original:'Same',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[],questions:[{id:'q',file:'x',quote:'Question'}]},options:[{label:'A',after:'Same'},{label:'B',after:'Same'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=>provider,directory:()=>[],translate:async(_text,_provider,item)=>({text:item.option || item.key}),note:async(...args)=>notes.push(args)};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});await receive({type:'translate',instance:'p',id:'1',version:'v1'});await view.whenTranslationIdle();
    const send=extra=>receive({type:'note',instance:'p',id:'1',version:'v1',side:'translation',provider:'controlled',start:0,end:1,text:'note',...extra});
    await send({option:'A',value:'A'}); await send({option:'B',value:'B'}); await send({value:'original'}); await send({question:data.edit.questions[0],value:'question0'});
    assert.equal(notes.length,4);assert.equal(notes[0][1].option,'A');assert.equal(notes[1][1].option,'B');assert.equal(notes[3][1].display_context.source_side,'question');
    await send({option:'A',value:'B'}); await send({option:'missing',value:'A'});
    await receive({type:'note',instance:'p',id:'1',version:'old',side:'translation',provider:'controlled',option:'A',value:'A',start:0,end:1,text:'stale'});
    assert.equal(notes.length,4);
    provider='other'; await send({option:'A',value:'A'}); assert.equal(notes.length,4); assert(messages.some(m=>m.error&&m.message.includes('译文已变化')));
});

test('partial translation is visible but cannot anchor a note and can be retried', async () => {
    let receive, calls=0; const messages=[], notes=[];
    const c={repo:'/partial',owner:'state',id:'1',version:'v1'}, data={id:'1',version:'v1',original:'Old $x$.',source_match:true,edit:{file:'x',kind:'manuscript',versions:['v1'],requests:[]},options:[{label:'A',after:'New'}]};
    const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode-webview:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(m)}})}};
    const services={read:async()=>data,style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,provider:()=> 'fixture',directory:()=>[],translate:async text=>text===data.original && ++calls===1 ? {text:'已有中文 [公式缺失]',warning:'翻译不完整：公式缺失'} : {text:'完整中文'},note:async(...args)=>notes.push(args)};
    const view=createWorkbench(vscode,{subscriptions:[]},services);view.setRecords(new Map([['1',{c,data}]]));await view.show(c);await receive({type:'ready',instance:'p'});
    await receive({type:'translate',instance:'p',id:'1',version:'v1'});await view.whenTranslationIdle();
    assert(messages.some(m=>m.type==='translation' && m.key==='original' && m.text.includes('已有中文') && m.warning));
    await receive({type:'note',instance:'p',id:'1',version:'v1',side:'translation',provider:'fixture',value:'已有中文 [公式缺失]',start:0,end:2,text:'note'});
    assert.equal(notes.length,0);assert(messages.some(m=>m.error && m.message.includes('不完整')));
    await receive({type:'translate',instance:'p',id:'1',version:'v1'});await view.whenTranslationIdle();
    assert.equal(calls,2);assert(messages.some(m=>m.type==='translation' && m.key==='original' && m.text==='完整中文'));
});

async function sharedAdvanceFixture(mode){
 let receive,view;const messages=[],values={},keys=['Q1','Q2'].map(x=>JSON.stringify([x,'review.txt',x]));
 const make=(id,kind)=>({c:{repo:'/isolated-as',owner:'state',id,version:'v1'},data:{id,version:'v1',original:'Old',source_match:true,edit:{file:'main.tex',kind,status:'pending',versions:['v1'],requests:[]},options:[{label:'A',after:'New',reason:'A'}]}});
 const records=new Map([['2',make('2','manuscript')],['3',make('3','manuscript')],['a',make('a','response')]]);
 const ws={get:(k,f)=>values[k]??f,update:async(k,v)=>{values[k]=structuredClone(v);}};
 const vscode={Uri:{file:fsPath=>({fsPath})},ViewColumn:{One:1},window:{createWebviewPanel:()=>({visible:true,reveal(){},onDidDispose(){},onDidChangeViewState(){},webview:{cspSource:'vscode:',asWebviewUri:u=>({toString:()=>u.fsPath}),onDidReceiveMessage:f=>{receive=f;},postMessage:m=>messages.push(structuredClone(m))}})}};
 const readiness={ready:false,blockers:['3'],reason:'等待正文接收或核对关联'};
 const services={session:()=> 'as-session',read:async c=>structuredClone(records.get(c.id).data),readNext:async c=>structuredClone(records.get(c.id).data),style:()=>require('./review_style').defaults,selection:()=> 'A',pdfStatus:()=>'',autoTranslate:()=>false,
  directory:()=>[...records.values()].map(({c,data})=>({id:c.id,version:c.version,source_match:true,...data.edit,...(c.id==='a'?{readiness}:{})})),
  questions:()=>keys.map((key,i)=>({key,question:{id:'Q'+(i+1),file:'review.txt',quote:'Q'+(i+1)},phase:i===0?(records.has('2')?'正文审核中':'回复审核中'):'正文审核中',readiness:{ready:i===0&&!records.has('2')},blockedResponses:[{id:'a',questions:[{id:'Q1'},{id:'Q2'}],readiness}],entries:[{id:i===0?'2':'3',kind:'manuscript',version:'v1',status:records.has(i===0?'2':'3')?'pending':'accepted'},{id:'a',kind:'response',version:'v1',status:'pending',readiness}],snapshot:'[]'})),
  accept:async c=>{records.delete(c.id);view.sync(records,c);},acceptBatch:async items=>{items.forEach(c=>records.delete(c.id));view.sync(records,items[0]);return {accepted:items.map(item=>item.id)};}};
 view=createWorkbench(vscode,{subscriptions:[],workspaceState:ws},services);view.setRecords(records);await view.show(records.get('2').c);await receive({type:'ready',instance:'page'});
 await receive({type:'reviewMode',instance:'page',repo:'/isolated-as',owner:'state',id:'2',version:'v1',mode:'question',viewStyle:'snippets',questionKey:keys[0]});
 await receive(mode==='single'?{type:'accept',instance:'page',id:'2',version:'v1',option:'A'}:{type:'acceptBatch',instance:'page',id:'2',version:'v1',items:[{id:'2',version:'v1',option:'A'}],session:'as-session',questionKey:keys[0]});
 return {mode,opened:view.active?.id,phase:messages.findLast(m=>m.type==='responsePhase'),errors:messages.filter(m=>m.error),blockedBodyStillPending:records.has('3')};
}

test('single and batch advance stop at a shared blocked response', async () => {
    for (const mode of ['single','batch']) {
        const result=await sharedAdvanceFixture(mode);
        assert.equal(result.opened,'a');assert(result.blockedBodyStillPending);
    }
});

test('toolbar requires a complete catalog and preserves current saved choices',()=>{
    const catalog=require('./review_toolbar'),order=[...catalog.defaults.order].reverse();
    const saved={order,visible:['source','next']};
    assert.deepEqual(catalog.read(saved),saved);
    assert.equal(catalog.read(null),catalog.defaults);
    assert.throws(()=>catalog.read({...saved,order:order.slice(1)}),/无效/);
    assert.throws(()=>catalog.read({order,visible:['unknown']}),/无效/);
    assert.throws(()=>catalog.read({order:[...order,'workbench.action.closeWindow'],visible:['workbench.action.closeWindow']}),/无效/);
    assert.throws(()=>catalog.read({order,visible:['localLatex.saveBuild']}),/无效/);
});

const {selection} = require('./review_workbench');
test('candidate selection keeps exact CRLF, repeated words and Unicode code-point offsets', () => {
    const raw = '% 注释\r\n😀 reliable and reliable.\r\n';
    const value = raw.replace(/\r\n/g, '\n');
    const start = value.lastIndexOf('reliable');
    const selected = selection(raw, value, start, start + 8);
    assert.equal(Array.from(raw).slice(selected.start, selected.end).join(''), 'reliable');
    assert.equal(selected.start, Array.from(raw.slice(0, raw.lastIndexOf('reliable'))).length);
    const a = value.indexOf('\n');
    assert.equal(selection(raw, value, a, a + 3).quote, '\r\n😀');
    assert.throws(() => selection(raw, value, a + 2, a + 3), /Unicode/);
    assert.throws(() => selection(raw, value + 'unsaved', start, start + 8), /先保存/);
    assert.throws(() => selection(raw, value, start, start), /选中/);
});
