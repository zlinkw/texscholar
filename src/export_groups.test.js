'use strict';
const testRoot = require('./test_root');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const {activate,groupedExportChoices,finalPDFChoices}=require('./backup');
test('final PDF selection only preselects confirmed paper and response roots once',()=>{
    const roles={status:'confirmed',structure:['section.tex','other.tex','paper.tex','reply.tex'].map(file=>({file})),
        roots:['other.tex','paper.tex','reply.tex'],files:[
            {root:'paper.tex',roles:['manuscript']},{root:'paper.tex',roles:['chapter']},{root:'reply.tex',roles:['response','review']}]};
    const options=finalPDFChoices(roles);
    assert.deepEqual(options.map(row=>row.label),['paper.tex','reply.tex','other.tex','section.tex']);
    assert.deepEqual(options.filter(row=>row.picked).map(row=>row.description),['论文正文','回复信']);
    assert(!finalPDFChoices({...roles,status:'changed'}).some(row=>row.picked));
});
function exportHost(t,root){
    const uri=file=>({scheme:'file',fsPath:file,toString:()=>file}),folder={uri:uri(root)};
    const subscriptions=[],disposable=()=>({dispose(){}}),commands=new Map(),errors=[];
    const cfg={pythonPath:process.env.LOCAL_LATEX_PYTHON,gitPath:process.env.LOCAL_LATEX_GIT,
        latexmkPath:path.join(process.env.LOCAL_LATEX_TEXBIN,process.platform==='win32'?'latexmk.exe':'latexmk')};
    const vscode={Uri:{file:uri},QuickPickItemKind:{Separator:-1},commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return disposable();}},
        ProgressLocation:{Notification:15},window:{createOutputChannel:()=>({appendLine(){},dispose(){}}),withProgress:(_,fn)=>fn(),
            showErrorMessage:text=>errors.push(text),showInformationMessage:()=>undefined},
        workspace:{isTrusted:true,workspaceFolders:[folder],getWorkspaceFolder:()=>folder,textDocuments:[],
            getConfiguration:()=>({get:(key,fallback)=>cfg[key]??fallback}),
            onDidSaveTextDocument:disposable,onDidChangeWorkspaceFolders:disposable,onDidGrantWorkspaceTrust:disposable}};
    activate({subscriptions},vscode);
    t.after(()=>subscriptions.forEach(s=>s.dispose()));
    return {vscode,commands,uri,errors};
}
test('export final PDFs compiles selected saved documents without a review session or ZIP',async t=>{
    const base=fs.mkdtempSync(path.join(testRoot,'pdf-')),root=path.join(base,'p');
    const entries=['paper/main.tex','reply/main.tex','extra.tex'];
    for(const [i,name] of entries.entries()){
        fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
        fs.writeFileSync(path.join(root,name),'\\documentclass{article}\n\\begin{document}\nFinal text '+i+'.\n\\end{document}\n','utf8');
    }
    const {vscode,commands,uri,errors}=exportHost(t,root);
    let selection=[],destination=path.join(base,'自选.pdf');
    vscode.window.showQuickPick=(items,opts)=>{assert(opts.canPickMany);return items.filter(row=>selection.includes(row.label));};
    vscode.window.showOpenDialog=()=>[uri(base)];
    vscode.window.showSaveDialog=()=>destination && uri(destination);
    const invoke=commands.get('localLatex.exportFinalPDF');
    assert.equal((await invoke()).status,'cancelled');
    selection=entries.slice(0,2);
    const pair=await invoke();
    assert.equal(pair.status,'completed',errors.join('\n'));
    assert.deepEqual(pair.pdfs.map(name=>path.basename(name)),['paper-main.pdf','reply-main.pdf']);
    selection=['extra.tex'];
    const single=await invoke();
    assert.equal(single.status,'completed',errors.join('\n'));
    assert.deepEqual(single.pdfs,[destination]);
    for(const [i,file] of [...pair.pdfs,...single.pdfs].entries()){
        const bytes=fs.readFileSync(file),entry=path.parse(path.join(root,entries[i]));
        assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
        assert.deepEqual(bytes,fs.readFileSync(path.join(entry.dir,'.latex-build','review-diff','current',entry.name+'-source.pdf')));
    }
    assert(!fs.existsSync(path.join(root,'.codex-review','state.json')));
    assert(!fs.readdirSync(base).some(name=>name.endsWith('.zip')));
    fs.writeFileSync(destination,'keep','utf8');
    assert.match((await invoke()).error,/已存在/);
    assert.equal(fs.readFileSync(destination,'utf8'),'keep');
    destination=undefined;
    assert.equal((await invoke()).status,'cancelled');
    vscode.workspace.textDocuments.push({uri:uri(path.join(root,'extra.tex')),isDirty:true});
    assert.match((await invoke()).error,/未保存/);
    vscode.workspace.textDocuments=[];
    fs.writeFileSync(path.join(root,'broken.tex'),'\\documentclass{article}\n\\begin{document}\\badunknowncommand\\end{document}\n','utf8');
    selection=['extra.tex','broken.tex'];
    const failed=await invoke();
    assert.equal(failed.status,'failed');
    assert.match(failed.error,/broken\.tex/);
    for(const name of ['extra.pdf','broken.pdf'])assert(!fs.existsSync(path.join(base,name)));
});
test('confirmed document groups export the selected source and explicitly chosen shared resource',()=>{
    const base=fs.mkdtempSync(path.join(testRoot,'export-groups-')),root=path.join(base,'paper'),dest=path.join(base,'submission');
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
test('submission selects only referenced local bibliography files and blocks unresolved citations',async t=>{
    const base=fs.mkdtempSync(path.join(testRoot,'export-bib-')),root=path.join(base,'paper');
    fs.mkdirSync(path.join(root,'fig'),{recursive:true});
    const source='\\documentclass{article}\n\\begin{document}\nSee \\cite{sample}.\n'+
        '% \\bibliography{private}\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\\end{document}\n';
    const files={'main.tex':source,'refs.bib':'@misc{sample,author={A. Example},title={Sample},year={2025}}\n',
        'reply.tex':'\\bibliography{private}', 'private.bib':'',
        'fig/chapter.tex':'\\addbibresource[location=local]{other.bib}\n\\bibliography{refs,shared}\n',
        'other.bib':'','shared.bib':'','fig/other.bib':''};
    for(const [name,contents] of Object.entries(files))fs.writeFileSync(path.join(root,name),contents,'utf8');
    const {vscode,commands,uri,errors}=exportHost(t,root);
    t.mock.method(require('./document_roles'),'call',async()=>({status:'confirmed',files:[
        {file:'main.tex',root:'main.tex'},{file:'fig/chapter.tex',root:'main.tex'},{file:'reply.tex',root:'reply.tex'}]}));
    const submit=commands.get('localLatex.exportCleanSource');
    for(const scenario of ['complete','omitted','missing-key']){
        if(scenario==='missing-key')fs.writeFileSync(path.join(root,'main.tex'),source.replace('{sample}','{absent}'),'utf8');
        const destination=path.join(base,scenario+'.zip');
        vscode.window.showSaveDialog=()=>uri(destination);
        vscode.window.showQuickPick=items=>items.some(x=>x.kind===-1)
            ?items.filter(x=>x.picked && !(scenario==='omitted' && x.label==='refs.bib'))
            :items.filter(x=>x.label==='main.tex');
        const result=await submit();
        if(scenario==='complete'){
            assert.equal(result.status,'completed',errors.join('\n'));
            assert.deepEqual(result.files,['fig/chapter.tex','main.pdf','main.tex','other.bib','refs.bib','shared.bib']);
        }else{
            assert.equal(result.status,'failed');
            assert.match(errors.at(-1),/^投稿源码导出失败：main\.tex.*引用.*未生成 ZIP/);
            assert(!fs.existsSync(destination));
        }
    }
});
