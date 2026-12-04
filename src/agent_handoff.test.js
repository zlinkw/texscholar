'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {handoff} = require('./agent_handoff');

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
