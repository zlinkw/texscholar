'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const requirements=require('./final_review_requirements');

test('final review rules preserve unrelated project and personal preferences',()=>{
    const data={entries:[{kind:'method',text:'Existing method',evidence:'author',source:'notes'},
        {kind:'constraints',text:'Custom duplicate check',evidence:'author',source:'final-review/duplicates',scope:'最终审核（停用）'}],
        personal_prompts:{entries:[{category:'writing',text:'Existing style',enabled:true},
            {category:'review',text:'【最终审核】Check units',enabled:true}]}};
    const value=requirements.rules(data);
    assert.equal(value.project.find(r=>r.id==='duplicates').enabled,false);
    assert.equal(value.project.find(r=>r.id==='duplicates').text,'Custom duplicate check');
    assert.equal(value.project.find(r=>r.id==='duplicates').overridden,true);
    assert.equal(value.project.find(r=>r.id==='duplicates').builtin,requirements.defaults.find(r=>r.id==='duplicates').text);
    assert.equal(value.project.find(r=>r.id==='integrity').enabled,true);
    assert.equal(value.project.find(r=>r.id==='skill-review').enabled,true);
    assert.match(value.project.find(r=>r.id==='skill-review').text,/逐条对照/);
    assert.deepEqual(value.personal,[{text:'Check units',enabled:true}]);
    const project=requirements.projectEntries(data,value.project);
    assert.deepEqual(project[0],data.entries[0]);
    assert.equal(project.find(e=>e.source==='final-review/duplicates').scope,'最终审核（停用）');
    const personal=requirements.personalEntries(data,[{text:'Check units carefully',enabled:false}]);
    assert.deepEqual(personal[0],data.personal_prompts.entries[0]);
    assert.deepEqual(personal[1],{category:'review',text:'【最终审核】Check units carefully',enabled:false});
});

test('editor saves scope using the read revision and keeps other entries',async()=>{
    let listener;const calls=[],panel={webview:{onDidReceiveMessage(fn){listener=fn;},postMessage(){}}};
    const vscode={ViewColumn:{One:1},window:{createWebviewPanel:()=>panel,showErrorMessage:message=>{throw Error(message);}}};
    const data={state:'state',revision:2,entries:[{kind:'other',text:'keep',source:'author',evidence:'author'}],personal_prompts:{profile_id:'p',revision:3,entries:[]}};
    const invoke=async(action,input)=>{calls.push({action,input});return data;};
    await requirements.open(vscode,invoke);
    await listener({type:'save',scope:'project',rows:[{id:'duplicates',text:'Inspect repeated paragraphs',enabled:false}]});
    assert.equal(calls[1].input.revision,2);assert.deepEqual(calls[1].input.entries[0],data.entries[0]);
    assert.equal(calls[1].input.entries[1].scope,'最终审核（停用）');
    await listener({type:'save',scope:'personal',rows:[{text:'Review wording',enabled:true}]});
    assert.equal(calls[2].input.profile_id,'p');assert.equal(calls[2].input.revision,3);
    assert.equal(calls[2].input.entries[0].text,'【最终审核】Review wording');
});

for(const changed of ['project','personal']) test('concurrent '+changed+' rules are not overwritten after saving the other scope',async()=>{
    let listener;const errors=[],messages=[];
    const panel={webview:{onDidReceiveMessage(fn){listener=fn;},postMessage(m){messages.push(m);}}};
    const vscode={ViewColumn:{One:1},window:{createWebviewPanel:()=>panel,showErrorMessage:m=>errors.push(m)}};
    const state={state:'state',revision:0,entries:[],personal_prompts:{profile_id:'p',revision:0,entries:[]}};
    const clone=x=>JSON.parse(JSON.stringify(x));
    const invoke=async(action,input)=>{
        if(action==='read') return clone(state);
        if(action==='read-personal') return clone(state.personal_prompts);
        const personal=action==='write-personal', target=personal?state.personal_prompts:state;
        if(input.revision!==target.revision) throw Error('revision conflict');
        target.entries=clone(input.entries);target.revision++;
        return clone(target);
    };
    await requirements.open(vscode,invoke);
    const project=[{id:'custom',text:'Project draft',enabled:true}], personal=[{text:'Personal draft',enabled:true}];
    if(changed==='personal'){state.personal_prompts.revision++;state.personal_prompts.entries.push({category:'review',text:'【最终审核】AI addition',enabled:true});}
    else {state.revision++;state.entries.push({kind:'constraints',source:'final-review/ai',scope:'最终审核',evidence:'author',text:'AI addition'});}
    const other=changed==='project'?'personal':'project';
    await listener({type:'save',scope:other,rows:other==='project'?project:personal});
    await listener({type:'save',scope:changed,rows:changed==='project'?project:personal});
    assert.match(errors[0],/revision conflict/);
    assert.equal((changed==='project'?state.entries:state.personal_prompts.entries).length,1);
    await listener({type:'reload',scope:changed});
    const rows=messages.findLast(m=>m.type==='reloaded').rows;
    assert(rows.some(r=>r.text==='AI addition'));
    await listener({type:'save',scope:changed,rows});
    assert.equal(errors.length,1);
});
