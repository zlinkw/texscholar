'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {handoff, feedbackHandoff} = require('./agent_handoff');

test('agent destination is explicit and manual handoff never attaches to Codex', async () => {
    const calls=[];let choice='manual';
    const vscode={Uri:{file:fsPath=>({fsPath})},commands:{getCommands:async()=>['chatgpt.addFileToThread'],executeCommand:async(...args)=>calls.push(args)},
        window:{showQuickPick:async items=>items.find(item=>item.id===choice),showTextDocument:async(...args)=>calls.push(['show',...args])},
        workspace:{openTextDocument:async uri=>({uri})}};
    assert.match((await handoff(vscode,'/fixture/note.txt')).destination,/手动加入 Agent/);
    assert.equal(calls[0][0],'show');assert(!calls.some(call=>call[0]==='chatgpt.addFileToThread'));
    choice='codex';let verified=false;
    await handoff(vscode,'/fixture/note.txt',async()=>{verified=true;});
    assert(verified);assert.equal(calls.at(-1)[0],'chatgpt.addFileToThread');
    choice='cancel';const count=calls.length;
    assert.equal((await handoff(vscode,'/fixture/note.txt')).cancelled,true);assert.equal(calls.length,count);
});

test('feedback destination uses user setting without asking and never falls back', async () => {
    let globalValue, available=true, questions=0, verified=0;
    const calls=[];
    const vscode={Uri:{file:fsPath=>({fsPath})},commands:{getCommands:async()=>available?['chatgpt.addFileToThread']:[],executeCommand:async(...args)=>calls.push(args)},
        window:{showQuickPick:async items=>{questions++;return items.find(item=>item.id==='manual');},showTextDocument:async(...args)=>calls.push(['show',...args])},
        workspace:{getConfiguration:()=>({inspect:()=>({globalValue,workspaceValue:'codex'})}),openTextDocument:async uri=>({uri})}};
    const verify=async()=>{verified++;};
    await feedbackHandoff(vscode,'/note',verify);assert.equal(questions,0);assert.equal(verified,1);assert.equal(calls.at(-1)[0],'chatgpt.addFileToThread');
    available=false;await feedbackHandoff(vscode,'/note',verify);assert.equal(questions,0);assert.equal(calls.at(-1)[0],'show');
    available=true;globalValue='ask';await feedbackHandoff(vscode,'/note',verify);assert.equal(questions,1);assert.equal(calls.at(-1)[0],'show');
    globalValue='codex';await feedbackHandoff(vscode,'/note',verify);assert.equal(questions,1);assert.equal(verified,4);assert.equal(calls.at(-1)[0],'chatgpt.addFileToThread');
    globalValue='manual';await feedbackHandoff(vscode,'/note',verify);assert.equal(questions,1);assert.equal(verified,5);assert.equal(calls.at(-1)[0],'show');
    const before=calls.length;await assert.rejects(feedbackHandoff(vscode,'/note',async()=>{throw Error('stale');}),/stale/);assert.equal(calls.length,before);
    globalValue='codex';available=false;await assert.rejects(feedbackHandoff(vscode,'/note',verify),/未交接.*feedbackHandoffDestination/);
    assert.equal(calls.length,before);assert.equal(questions,1);
});
