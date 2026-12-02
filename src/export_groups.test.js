'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {groupedExportChoices}=require('./backup');
test('confirmed document groups export the selected source and explicitly chosen shared resource',()=>{
    const base=fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT,'export-groups-')),root=path.join(base,'paper'),dest=path.join(base,'submission');
    fs.mkdirSync(root);fs.mkdirSync(path.join(root,'fig'));
    const files={'main.tex':'\\documentclass{article}\nMain.\n','chapter.tex':'\\section{Methods}\nText.\n','reply.tex':'\\documentclass{article}\nReply.\n','fig/shared.png':'fictional resource'};
    for(const [name,contents] of Object.entries(files))fs.writeFileSync(path.join(root,name),contents,'utf8');
    const roles={files:[{file:'main.tex',root:'main.tex'},{file:'chapter.tex',root:'main.tex'},{file:'reply.tex',root:'reply.tex'}]};
    const list=Object.keys(files).map(file=>({file,suggested:true}));
    const choices=groupedExportChoices(list,roles,['main.tex'],-1);
    assert.equal(choices.find(x=>x.label==='reply.tex').picked,false);
    assert.equal(choices.find(x=>x.label==='fig/shared.png').picked,false);
    const selected=choices.filter(x=>x.picked).map(x=>x.label);selected.push('fig/shared.png');
    const result=cp.spawnSync(process.env.LOCAL_LATEX_PYTHON,['-B','-X','utf8',path.join(__dirname,'review_archive.py'),'export','--repo',root,'--destination',dest,'--selection-stdin'],{cwd:root,input:JSON.stringify(selected),encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);const output=JSON.parse(result.stdout);assert.deepEqual([...output.files].sort(),[...selected].sort());
    assert.equal(fs.readFileSync(path.join(dest,'fig/shared.png'),'utf8'),'fictional resource');assert(!fs.existsSync(path.join(dest,'reply.tex')));
    for(const [name,contents] of Object.entries(files))assert.equal(fs.readFileSync(path.join(root,name),'utf8'),contents);
});
