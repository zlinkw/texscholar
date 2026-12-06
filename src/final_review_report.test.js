'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {hash,validate,markdown}=require('./final_review_report');

test('import retains five statuses, marks omissions and refuses stale evidence or unknown skill sources',async()=>{
    const root=fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT,'final-skill-'));
    fs.writeFileSync(path.join(root,'SKILL.md'),'# Fictional\n- Verify citations.\n','utf8');
    const version=hash(Buffer.from('# Fictional\n- Verify citations.\n'));
    const ids=['a','b','c','d','e','omitted'];
    const current={rules:ids.map(id=>({id:'project:'+id,text:'Rule '+id,source:'项目要求',version:hash(Buffer.from('Rule '+id))})),
        files:[{file:'paper.tex',sha256:hash(Buffer.from('saved')),lines:3}]};
    const rules=current.rules.slice(0,5).map(r=>({...r,kind:'local',scope:'正文'}));
    rules.push({id:'skill:citation',kind:'skill',text:'Verify citations.',source:'SKILL.md',line:2,scope:'正文',version});
    const states=['符合','需修改','证据不足','未检查','不适用'];
    const results=states.map((status,i)=>({id:'project:'+ids[i],status,reason:'原因 '+i,evidence:i<2?[{file:'paper.tex',line:2,sha256:current.files[0].sha256}]:[]}));
    results.push({id:'skill:citation',status:'符合',reason:'有证据',evidence:[{file:'paper.tex',line:2,sha256:current.files[0].sha256}]});
    const report={schema:1,rules,results};
    const value=await validate(report,current,root);
    assert.deepEqual(value.rows.slice(0,5).map(x=>x.status),states);
    assert.equal(value.rows.find(x=>x.rule.id==='project:omitted').status,'未检查');
    assert.equal(value.rows.find(x=>x.rule.id==='skill:citation').status,'符合');
    const changed=await validate(report,{...current,files:[{...current.files[0],sha256:hash(Buffer.from('changed'))}]},root);
    assert.equal(changed.rows[0].status,'未检查');
    assert.equal((await validate(report,current,undefined)).rows.find(x=>x.rule.id==='skill:citation').status,'未检查');
    const pdfReport={...report,results:results.map((row,i)=>i===0?{...row,evidence:[{file:'paper.pdf',page:3,sha256:hash(Buffer.from('old pdf'))}]}:row)};
    assert.equal((await validate(pdfReport,current,root)).rows[0].status,'未检查');
    const changedSkill={...report,rules:rules.map(r=>r.id==='skill:citation'?{...r,text:'Invented clause'}:r)};
    assert.equal((await validate(changedSkill,current,root)).rows.find(x=>x.rule.id==='skill:citation').status,'未检查');
    assert.match(markdown(value,e=>`${e.file}:${e.line}`),/project:omitted · 未检查/);
    await assert.rejects(validate({...report,results:[...results,results[0]]},current,root),/重复/);
});
