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
    assert.equal(calls[3].input.profile_id,'p');assert.equal(calls[3].input.revision,3);
    assert.equal(calls[3].input.entries[0].text,'【最终审核】Review wording');
});
