'use strict';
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
test('export final PDFs compiles selected saved documents without a review session or ZIP',async t=>{
    const base=fs.mkdtempSync(path.join(process.env.LOCAL_LATEX_TEST_ROOT,'pdf-')),root=path.join(base,'p');
    const entries=['paper/main.tex','reply/main.tex','extra.tex'];
    for(const [i,name] of entries.entries()){
        fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});
        fs.writeFileSync(path.join(root,name),'\\documentclass{article}\n\\begin{document}\nFinal text '+i+'.\n\\end{document}\n','utf8');
    }
    const uri=file=>({scheme:'file',fsPath:file,toString:()=>file}),folder={uri:uri(root)};
    const subscriptions=[],disposable=()=>({dispose(){}}),commands=new Map(),errors=[];
    const cfg={pythonPath:process.env.LOCAL_LATEX_PYTHON,gitPath:process.env.LOCAL_LATEX_GIT,
        latexmkPath:path.join(process.env.LOCAL_LATEX_TEXBIN,process.platform==='win32'?'latexmk.exe':'latexmk')};
    let selection=[],destination=path.join(base,'自选.pdf');
    const vscode={Uri:{file:uri},commands:{registerCommand:(name,fn)=>{commands.set(name,fn);return disposable();}},
        ProgressLocation:{Notification:15},window:{createOutputChannel:()=>({appendLine(){},dispose(){}}),withProgress:(_,fn)=>fn(),
            showQuickPick:(items,opts)=>{assert(opts.canPickMany);return items.filter(row=>selection.includes(row.label));},
            showOpenDialog:()=>[uri(base)],showSaveDialog:()=>destination && uri(destination),
            showErrorMessage:text=>errors.push(text),showInformationMessage:()=>undefined},
        workspace:{isTrusted:true,workspaceFolders:[folder],getWorkspaceFolder:()=>folder,textDocuments:[],
            getConfiguration:()=>({get:(key,fallback)=>cfg[key]??fallback}),
            onDidSaveTextDocument:disposable,onDidChangeWorkspaceFolders:disposable,onDidGrantWorkspaceTrust:disposable}};
    activate({subscriptions},vscode);
    t.after(()=>subscriptions.forEach(s=>s.dispose()));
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
