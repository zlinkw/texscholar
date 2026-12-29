'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {Worker} = require('node:worker_threads');
const {createHash, randomUUID} = require('node:crypto');
const {promisify} = require('node:util');
const execute = promisify(require('node:child_process').execFile);
const {samePath, environment} = require('./tools');
const reviewStyle = require('./review_style');
const TYPE = 'texscholar.pdf';
const sessions = new WeakMap();
const get = vscode => sessions.get(vscode);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const generated = file => /[\\/]\.latex-build[\\/]review-diff[\\/]current[\\/].+-(review|source)\.pdf$/i.test(file);
function inside(root, file) {
    const rel = path.relative(root, file);
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

// Use the worker's physical SyncTeX pages. A webview only reports the page number.
function nearbyMarks(pages,page) {
    const seen=new Set();
    const order=[page,page+1,page-1];
    // A title page may have no marks at all. Start the nearest marked page
    // while the reader is still there, without walking the document text.
    if (!order.some(n=>pages[n]?.length)) {
        let nearest;
        for (const n of Object.keys(pages).map(Number)) {
            if (nearest===undefined || Math.abs(n-page)<Math.abs(nearest-page) ||
                Math.abs(n-page)===Math.abs(nearest-page) && n>page) nearest=n;
        }
        return nearest===undefined ? [] : [[...new Set(pages[nearest].map(mark=>mark.id))]];
    }
    return order.map(number=>{
        const ids=[];
        for (const {id} of pages[number] || []) {
            if (seen.has(id)) continue;
            seen.add(id);
            ids.push(id);
        }
        return ids;
    });
}

async function metadata(file, hash) {
    if (!generated(file)) return;
    const name = file.replace(/\.pdf$/i,'.json');
    const info = await fs.lstat(name);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('导航文件不是普通文件。');
    const meta = JSON.parse(await fs.readFile(name,'utf8'));
    if (!samePath(meta.pdf,file) || meta.pdf_digest !== hash) throw new Error('PDF 和审核信息版本不一致，请重新更新。');
    return meta;
}

// The declared Workshop dependency ships a matching viewer, PDF.js, worker,
// translations, CMaps and fonts. Use these local assets together, without
// modifying Workshop or exposing the paper directory to webview scripts.
async function viewerHTML(vscode, panel, workshop) {
    const dir = path.join(workshop.extensionPath,'viewer');
    const dist = path.join(workshop.extensionPath,'node_modules','pdfjs-dist');
    const web = panel.webview, asUri = file => web.asWebviewUri(vscode.Uri.file(file)).toString();
    const uri = (...parts) => asUri(path.join(...parts));
    web.options = {enableScripts:true, localResourceRoots:[dir,dist,__dirname].map(p=>vscode.Uri.file(p))};
    const html = await fs.readFile(path.join(dir,'viewer.html'),'utf8');
    if (!html.includes('id="viewerContainer"') || !html.includes('id="toolbarViewerRight"'))
        throw new Error('当前 LaTeX Workshop 查看器结构不兼容，请使用“重新打开方式”选择 Workshop。');
    const nonce = randomUUID(), src = web.cspSource;
    const head = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; "+
        'script-src '+src+" 'nonce-"+nonce+"' 'wasm-unsafe-eval'; worker-src blob:; style-src "+src+" 'unsafe-inline'; "+
        'font-src '+src+' data: blob:; img-src '+src+' blob: data:; connect-src '+src+" blob:; base-uri 'none'; form-action 'none'"+'">'+
        '<link rel="resource" type="application/l10n" href="'+uri(dir,'locale','locale.json')+'">'+
        '<link rel="stylesheet" href="'+uri(dir,'viewer.css')+'">'+
        '<link rel="stylesheet" href="'+uri(dir,'latexworkshop.css')+'">'+
        '<link rel="stylesheet" href="'+uri(__dirname,'vendor','katex','katex.min.css')+'">'+
        '<script nonce="'+nonce+'" src="'+uri(__dirname,'vendor','katex','katex.min.js')+'"></script>'+
        '<script nonce="'+nonce+'" src="'+uri(__dirname,'review_math.js')+'"></script>'+
        '<script nonce="'+nonce+'" src="'+uri(__dirname,'pdf_text_marks.js')+'"></script>'+
        '<script id="ts-client" type="module" nonce="'+nonce+'" data-dist="'+asUri(dist)+'" data-viewer="'+uri(dir,'viewer.mjs')+'" src="'+uri(__dirname,'pdf_viewer_client.js')+'"></script>';
    return html.replace(/<head>[\s\S]*?<\/head>/i,()=>'<head>'+head+'</head>');
}

function groupFor(groups, known, layout) {
    // VS Code can still list the old window while closing its last tab.
    if (known && groups.includes(known) && known.tabs.length) return known;
    if (!layout?.groups) return;
    // Columns span all windows, main first, but the layout is for the active
    // window only. A column beyond that layout proves the active group floats.
    function leaves(node) {return node.groups?.reduce((n,g)=>n+leaves(g),0) || 1;}
    const count=leaves(layout), active=groups.find(g=>g.isActive);
    if (active?.viewColumn>count) return active===known ? undefined : active;
    return groups.find(g=>g!==known && g.viewColumn>count);
}

function reviewPoint(pages, id) {
    for (const [page,marks] of Object.entries(pages)) {
        const mark=marks.find(m=>m.id===id && m.first);
        if (mark) return {page:Number(page),id,x:mark.x,y:mark.y,boundary:mark.deleted || mark.inserted};
    }
    throw new Error('审核 PDF 中没有该编号可核对的定位点，请更新审核 PDF。');
}

// A page break can credit a footer and the next page's paragraph to the
// same source line. Only compare those pages; an empty list means no SyncTeX.
function textLookups(pages, missing=[]) {
    const locations=new Map();
    for (const [page,marks] of Object.entries(pages)) for (const {id,deleted,inserted} of marks) {
        if (deleted || inserted) continue;
        if (!locations.has(id)) locations.set(id,new Set());
        locations.get(id).add(Number(page));
    }
    const targets=new Map(missing.map(id=>[id,[]]));
    for (const [id,choices] of locations) if (choices.size>1) targets.set(id,[...choices]);
    return targets;
}

function activate(context, vscode) {
    const workshop = vscode.extensions.getExtension('james-yu.latex-workshop');
    const nav = require('./pdf_navigation');
    const groups = vscode.window.tabGroups;
    const entries = new Set(), opening = new Set();
    // A host-only restart can leave a live-looking custom tab in the renderer
    // without calling resolveCustomEditor on the new extension host.
    const inherited=new Set(groups.all.flatMap(g=>g.tabs).filter(t=>t.input?.viewType===TYPE));
    const previous=context.workspaceState?.get('pdfViewerResume');
    const resume=new Map();
    let floatingGroup, reviewAction, warmPages, watchTranslations, closedItems, serial = Promise.resolve();
    const queue = fn => {
        const task = serial.then(fn,fn);
        serial = task.catch(()=>{});
        return task;
    };
    const report = err => vscode.window.showErrorMessage('PDF 查看器：'+err.message);
    const command = (id,...args)=>vscode.commands.executeCommand(id,...args);
    const floating = ()=>vscode.workspace.getConfiguration('localLatex').get('pdf.openLocation','floating')==='floating';
    const tabFor = file => groups.all.flatMap(g=>g.tabs).find(t=>t.input?.viewType===TYPE && samePath(file,t.input.uri.fsPath));
    const entryFor = file => {
        const matches=[...entries].filter(e=>samePath(e.file,file));
        return matches.find(e=>e.panel.visible) || matches.at(-1);
    };
    const target = async () => {
        const layout=await command('vscode.getEditorLayout');
        return groupFor(groups.all,floatingGroup,layout);
    };
    function rememberViews() {
        if (!context.workspaceState) return;
        const views=[...entries].filter(e=>e.ready && !e.draft && !e.writing && e.view)
            .map(e=>({file:e.file,view:e.view}));
        context.workspaceState.update('pdfViewerResume',{session:vscode.env.sessionId,views}).then(undefined,report);
    }
    async function reconnect(tab) {
        if (!inherited.has(tab) || !tab.isActive || !vscode.workspace.isTrusted) return;
        const {uri}=tab.input, file=uri.fsPath;
        inherited.delete(tab);
        if (entryFor(file)) return;
        // Let VS Code resolve a normally restored or lazy editor first.
        await command('vscode.openWith',uri,TYPE,{viewColumn:tab.group.viewColumn,preview:false,preserveFocus:true});
        if (entryFor(file) || tabFor(file)!==tab || !tab.isActive) return;
        const saved=previous && previous.session===vscode.env.sessionId && previous.views.find(v=>samePath(v.file,file));
        if (!saved) {
            const action='重新连接 PDF';
            const answer=await vscode.window.showWarningMessage(path.basename(file)+' 的查看器与扩展已断开。请先复制未保存的批注并核对在途操作，再重新连接。',action);
            if (answer!==action) {if(tabFor(file)===tab)inherited.add(tab);return;}
        }
        if (entryFor(file) || tabFor(file)!==tab || !tab.isActive) return;
        const previousGroup=tab.group;
        await fs.access(file);
        if (entryFor(file) || tabFor(file)!==tab || !await groups.close(tab,true)) return;
        if (saved) resume.set(file,saved.view);
        await open([file],{activate:true,previousGroup});
    }
    async function place(file, group) {
        const tab = tabFor(file);
        if (!tab) return;
        if (tab.group===group) {
            floatingGroup=group;
            return;
        }
        if (groups.activeTabGroup.activeTab !== tab) throw new Error('活动标签已变化，未移动其他编辑器。');
        if (group) await command('moveActiveEditor',{to:'position',by:'group',value:group.viewColumn});
        else await command('workbench.action.moveEditorToNewWindow');
        const moved = tabFor(file);
        if (!moved || moved.group===tab.group || (group && moved.group!==group))
            throw new Error('未能将 PDF 移入目标窗口，请检查编辑器布局。');
        floatingGroup=moved.group;
    }
    async function open(files,{check=()=>{},activate=false,existingOnly=false,floating:force=false,previousGroup}={}) {
        return queue(async()=>{
            if (!vscode.workspace.isTrusted) throw new Error('请先信任论文工作区。');
            const detach = force || floating();
            let anchor = detach ? await target() : groups.activeTabGroup;
            // VS Code can still list a floating window after closing its last
            // tab. A PDF reopened in that empty group disappears with it.
            if (detach && previousGroup && anchor===previousGroup && !anchor.tabs.length) anchor=undefined;
            for (const file of files) {
                if (!/\.pdf$/i.test(file)) throw new Error('请选择本地 PDF。');
                await fs.access(file);
                check();
                const existing=tabFor(file);
                if (!existing && existingOnly) throw new Error('目标 PDF 标签已关闭。');
                if (existing && !activate && !force) continue;
                const uri = vscode.Uri.file(file);
                opening.add(uri.fsPath);
                try {
                    const fallback = detach && (previousGroup || groups.activeTabGroup===floatingGroup) ? groups.all[0] : groups.activeTabGroup;
                    await command('vscode.openWith',uri,TYPE,{viewColumn:existing?.group.viewColumn ?? anchor?.viewColumn ?? fallback.viewColumn,preview:false});
                    check();
                    if (detach && (!existing || force)) {
                        // Moving a webview while PDF.js is booting can strand a blank iframe.
                        const moving=entryFor(file);
                        if (moving?.panel.visible && !moving.connected) await moving.initialized;
                        check();
                        await place(uri.fsPath,anchor);
                        anchor=tabFor(file)?.group;
                    }
                } finally {opening.delete(uri.fsPath);}
            }
        });
    }
    // An editor tab may exist before VS Code resolves its panel, especially when
    // moving to a floating window. Keep the last explicit jump until it can render.
    let pendingJump;
    async function locate(file, record, hash, isCurrent=()=>true) {
        if (!isCurrent()) return;
        const entry = entryFor(file);
        if (!entry && !tabFor(file)) throw new Error('未找到对应的 TeXScholar PDF 标签，请重新打开。');
        pendingJump={file,record,hash,isCurrent};
        if (entry) await entry.deliver();
    }
    async function sync(args) {
        const exe=vscode.workspace.getConfiguration('latex-workshop').get('synctex.path','synctex');
        const {stdout}=await execute(exe,args,{env:environment(),windowsHide:true});
        return stdout;
    }
    async function compiled(uri, jump) {
        const editor=vscode.window.activeTextEditor;
        if (!jump && uri?.scheme==='file' && /\.pdf$/i.test(uri.fsPath)) return open([uri.fsPath],{activate:true});
        await workshop.activate();
        const {lw}=nav.workshopModule(workshop,'lw.js');
        await lw.root.find();
        const root=(lw.root.subfiles.path && vscode.workspace.getConfiguration('latex-workshop').get('latex.rootFile.useSubFile')) ?
            lw.root.subfiles.path : lw.root.file.path;
        if (!root) throw new Error('没有找到 LaTeX 主文档。');
        const file=lw.file.getPdfPath(root);
        await open([file],{activate:true});
        if (jump) {
            if (!editor || editor.document.isDirty) throw new Error('请先保存需定位的源码。');
            const pos=editor.selection.active, hash=digest(await fs.readFile(file));
            const result=await sync(['view','-i',(pos.line+1)+':'+pos.character+':'+editor.document.fileName,'-o',file]);
            await locate(file,nav.parseSync(result),hash);
        }
    }

    async function returnToSource(entry,msg) {
        const {file,hash,meta}=entry;
        if (!vscode.workspace.isTrusted || hash!==msg.hash || hash!==digest(await fs.readFile(file)))
            throw new Error('PDF 已更新，请重新定位。');
        const root=vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file))?.uri.fsPath;
        if (!root) throw new Error('请在对应论文工作区定位。');
        if (!Number.isInteger(msg.page)||msg.page<1||![msg.x,msg.y].every(Number.isFinite)) throw new Error('无效的反向定位坐标。');
        const compiled=meta?.compiled_pdf || file;
        if (!inside(root,compiled) || !inside(await fs.realpath(root),await fs.realpath(compiled))) throw new Error('定位文件越出工作区。');
        const result=await sync(['edit','-o',msg.page+':'+msg.x+':'+msg.y+':'+compiled]);
        const match=/^Input:(.+)\r?\nLine:(\d+)/m.exec(result);
        if (!match) throw new Error('此处没有 SyncTeX 源码位置。');
        let name=path.resolve(path.dirname(compiled),match[1].trim()),line=Number(match[2]),mapped;
        if (meta) {
            mapped=Object.entries(meta.reverse).find(([p])=>samePath(p,name))?.[1];
            if (!mapped || !mapped.lines[line-1]) throw new Error('此处没有可靠的反向映射。');
            name=mapped.file;line=mapped.lines[line-1];
        }
        if (!/\.tex$/i.test(name)||!inside(root,name)||!inside(await fs.realpath(root),await fs.realpath(name)))
            throw new Error('此处没有项目内 TeX 源码。');
        const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(name));
        const pos=mapped ? doc.positionAt(nav.sourcePosition(doc.getText(),line,mapped.source_digest)) : new vscode.Position(line-1,0);
        if (hash!==entry.hash || doc.isDirty) throw new Error('PDF 或源码已变化。');
        const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false});
        editor.selection=new vscode.Selection(pos,pos);
        editor.revealRange(new vscode.Range(pos,pos),vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }

    async function resolveCustomEditor(doc,panel) {
        const file=doc.uri.fsPath;
        const entry={file,panel,ready:false,revision:0};
        let initialized;
        entry.initialized=new Promise(resolve=>{initialized=resolve;});
        const restored=resume.get(file);
        resume.delete(file);
        const annotated=meta=>meta?.marks?.length || meta?.text_targets?.length;
        const marked=(meta,id)=>meta.marks.some(m=>m.id===id) || entry.textPoints?.has(id);
        function reviewVisible(meta) {
            return vscode.workspace.isTrusted && panel.visible && annotated(meta) &&
                inside(meta.repo,file) && inside(meta.repo,meta.document) &&
                samePath(file,path.join(path.dirname(meta.document),'.latex-build','review-diff','current',path.parse(meta.document).name+'-review.pdf'));
        }
        function stopPages() {
            entry.window?.abort();
            entry.window=undefined;
        }
        function preparePages() {
            const {meta,pages,page}=entry;
            if (!warmPages || !entry.ready || !pages || !page || !reviewVisible(meta) ||
                meta.anchorText!=='revised' || !entries.has(entry)) return;
            entry.window ??= new AbortController();
            warmPages(meta,nearbyMarks(pages,page),entry.window.signal,entry.previous).catch(report);
        }
        entries.add(entry);
        const send=msg=>panel.webview.postMessage(msg);
        const style=()=>reviewStyle.read(vscode.workspace.getConfiguration('localLatex',doc.uri));
        const sendStyle=async()=>{
            if (reviewVisible(entry.meta)) await send({type:'style',style:style()});
        };
        const appearanceListener=generated(file) && vscode.workspace.onDidChangeConfiguration(event=>{
            if (event.affectsConfiguration('localLatex.reviewStyle',doc.uri)) sendStyle().catch(report);
        });
        // The displayed PDF can outlive a decision, even across a failed build.
        // Keep the overlay update independent from PDF bytes and the SyncTeX worker.
        entry.syncDecisions=async (reveal=false)=>{
            if (!annotated(entry.meta) || !closedItems) return;
            const count=entry.closed.size;
            for (const id of closedItems(entry.meta)) entry.closed.add(id);
            if (panel.visible && entry.closed.size && (reveal || count!==entry.closed.size))
                await send({type:'closed',generation:entry.generation,ids:[...entry.closed]});
        };
        const jump=()=>pendingJump && samePath(file,pendingJump.file) ? pendingJump : undefined;
        const matches=(p,hash,meta)=>p.hash===hash && (p.record.kind!=='mark' || p.record.comparison===meta?.comparison);
        let continuation;
        entry.captureAdvance=(c,session,capture)=>{
            const {meta,review}=entry;
            if (!review || review.id!==c.id || !reviewVisible(meta) || !samePath(c.repo,meta.repo) ||
                meta.state!==c.owner || meta.session!==session || meta.versions[c.id]!==c.version) return;
            const select=capture(c);
            return option=>{
                if (!entries.has(entry) || !panel.visible || jump() || entry.review && entry.review!==review) return;
                continuation={select,request:review.request,session,receipt:c.id+' · 已接收 '+option};
                entry.deliver().catch(report);
            };
        };
        entry.deliver=async()=>{
            const p=jump();
            if (!entry.ready || !panel.visible || !entries.has(entry)) return;
            if (!p) {
                if (!continuation) return;
                const {meta,pages,lookups,closed}=entry;
                if (entry.markError || !reviewVisible(meta) || meta.session!==continuation.session) {
                    continuation=undefined;return;
                }
                if (!pages) return;
                const {select,request,receipt}=continuation;
                const located=new Set(Object.values(pages).flatMap(marks=>marks.filter(m=>m.first).map(m=>m.id)));
                const next=select(item=>meta.versions[item.id]===item.version && !closed.has(item.id) &&
                    (located.has(item.id) || lookups?.has(item.id)));
                if (next && lookups?.has(next.id)) return;
                continuation=undefined;
                if (next) {
                    const record=reviewPoint(pages,next.id);
                    next.sync();
                    await send({type:'locate',hash:entry.hash,generation:entry.generation,after:request,receipt,record});
                } else {
                    await send({type:'advanceEnd',hash:entry.hash,generation:entry.generation,after:request,receipt});
                }
                return;
            }
            continuation=undefined;
            if (!p.isCurrent()) {pendingJump=undefined;return;}
            const {record}=p, {meta}=entry;
            if (!matches(p,entry.hash,meta)) {
                await reload();return;
            }
            if (record.kind==='mark') {
                if (!annotated(meta) || meta.session!==record.session || meta.versions[record.id]!==record.version ||
                    entry.closed.has(record.id)) {
                    pendingJump=undefined;
                    throw new Error('审核项已变化，请重新核对定位点。');
                }
                if (!entry.markError && (!entry.pages || entry.lookups?.has(record.id))) return;
            }
            pendingJump=undefined;
            if (record.kind==='mark' && entry.markError) throw entry.markError;
            const point=record.kind==='mark' ? reviewPoint(entry.pages,record.id) : record;
            await send({type:'locate',hash:p.hash,generation:entry.generation,record:point});
        };
        async function reload() {
            const revision=++entry.revision;
            if (!panel.visible || !entry.connected) {entry.changed=true;return;}
            const bytes=await fs.readFile(file),hash=digest(bytes);
            if (entry.revision!==revision) return;
            const meta=await metadata(file,hash);
            if (entry.revision!==revision) return;
            entry.changed=false;
            const p=jump();
            if (p && !matches(p,hash,meta)) {
                pendingJump=undefined;
                report(new Error('PDF 定位请求已过期，请重新点击定位。'));
            }
            if (entry.hash===hash && entry.meta?.comparison===meta?.comparison) {
                return entry.deliver();
            }
            entry.worker?.terminate();
            const generation=randomUUID();
            stopPages();
            const closed=new Set(annotated(meta) && closedItems ? closedItems(meta) : []);
            Object.assign(entry,{previous:entry.meta,hash,meta,ready:false,generation,pages:undefined,lookups:undefined,textPoints:undefined,markError:undefined,page:undefined,closed});
            const delivered=await send({type:'pdf',hash,generation,bytes:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),
                restore:entry.view ? undefined : restored,
                filename:path.basename(file),review:/-review\.pdf$/i.test(file)&&generated(file),paired:generated(file),
                quotes:meta?.quotes,compare:meta?.compare_id,anchorText:meta?.anchorText,closed:[...closed],
                session:meta?.session,versions:meta?.versions,options:meta?.options});
            if (entry.generation!==generation || !entries.has(entry)) return;
            if (delivered===false) {entry.hash=undefined;entry.changed=true;return;}
            if (!annotated(meta)) return;
            sendStyle().catch(report);
            function publish(pages) {
                entry.pages=pages;
                entry.lookups=textLookups(pages,meta.text_targets);
                send({type:'marks',hash,generation,pages,textTargets:Object.fromEntries(entry.lookups)});
                entry.deliver().catch(report);
                preparePages();
            }
            if (!meta.marks.length) return publish({});
            const worker=entry.worker=new Worker(path.join(__dirname,'pdf_marks.js'),{workerData:{
                texscholarMarks:true, ranges:meta.marks,base:path.dirname(meta.document),
                parser:path.join(workshop.extensionPath,'out/src/locate/synctex/synctexjs.js'),
                sync:file.replace(/\.pdf$/i,'.synctex.gz'),digest:meta.synctex_digest}});
            worker.once('message',pages=>{
                if (entry.worker!==worker || entry.generation!==generation) return;
                publish(pages);
            });
            worker.once('error',error=>{
                if (entry.worker!==worker || entry.generation!==generation) return;
                entry.markError=error;
                if (jump()?.record.kind==='mark') pendingJump=undefined;
                report(error);
            });
        }
        entry.refresh=()=>reload().catch(report);
        const watch=vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(path.dirname(file),path.basename(file)));
        function changed(uri) {if(samePath(uri.fsPath,file))reload().catch(report);}
        watch.onDidCreate(changed);watch.onDidChange(changed);
        let translations;
        function closeReview() {
            translations?.dispose();
            entry.review=translations=undefined;
        }
        panel.onDidDispose(()=>{initialized();entries.delete(entry);closeReview();stopPages();entry.revision++;watch.dispose();if(appearanceListener) appearanceListener.dispose();entry.worker?.terminate();rememberViews();});
        panel.onDidChangeViewState(()=>{
            if (!panel.visible) {initialized();return stopPages();}
            sendStyle().catch(report);
            entry.syncDecisions(true).catch(report);
            translations?.refresh().catch(report);
            if (entry.changed) reload().then(preparePages).catch(report);
            else {
                entry.deliver().catch(report);
                if (!entry.window) preparePages();
            }
        });
        const previews=new Map();
        async function sidebar(msg) {
            const {meta,generation}=entry, {id,option,type,request}=msg;
            const reply=body=>send({type:'result',generation:msg.generation,request,id,option,action:type,...body});
            try {
                if(!reviewAction) throw new Error('审核服务尚未就绪，请稍后重试。');
                if(generation!==msg.generation || !reviewVisible(meta) || entry.closed.has(id) || !marked(meta,id))
                    throw new Error('审核 PDF 或项目已变化，请重新打开定位点。');
                if(type==='review') {closeReview();continuation=undefined;entry.review={id,request};}
                if(type==='preview') previews.set(id,request);
                const [raw,current]=await Promise.all([fs.readFile(file),metadata(file,entry.hash)]);
                if(type==='preview' && previews.get(id)!==request) return;
                if(entry.generation!==generation || digest(raw)!==entry.hash || current.comparison!==meta.comparison ||
                    current.session!==meta.session || current.versions[id]!==meta.versions[id])
                    throw new Error('PDF 已更新，请重新打开定位点。');
                if(type==='preview' && msg.reviewRequest===entry.review?.request) translations?.select(option).catch(report);
                const writing=type==='note'||type==='accept';
                if (writing) {entry.writing=true;rememberViews();}
                let result;
                try {result=await reviewAction(meta,id,type,option,msg.text,msg.purpose);}
                finally {if (writing) {entry.writing=false;rememberViews();}}
                const posted=reply({result});
                if(type==='review' && request===entry.review?.request && entry.generation===generation) {
                    const visible=()=>reviewVisible(entry.meta) && entry.meta.session===meta.session &&
                        entry.meta.versions[id]===meta.versions[id] && marked(entry.meta,id);
                    translations=watchTranslations(meta,id,result,visible,entries=>
                        send({type:'translations',request,id,entries}).catch(report));
                    translations.select(meta.options[id]).catch(report);
                } else if(type==='accept' && result.accepted) closeReview();
                return posted;
            } catch(e) {
                return reply({error:e.decisionUnknown?'接收结果待核对，请勿重复提交。'+e.message:e.message});
            }
        }
        panel.webview.onDidReceiveMessage(async msg=>{
            try {
                if(msg.type==='appearance') {
                    try {
                        if (!reviewVisible(entry.meta)) throw new Error('请在受信任项目的审核 PDF 中调整界面设置。');
                        await reviewStyle.saveScreen(vscode,doc.uri,msg.values);
                        await send({type:'appearanceResult',style:style()});
                    } catch(error) {
                        await send({type:'appearanceResult',error:error.message});
                    }
                } else if(msg.type==='closeReview') {
                    if (msg.request===entry.review?.request) closeReview();
                } else if(msg.type==='ready') {
                    closeReview();
                    entry.connected=true;entry.hash=undefined;initialized();
                    await reload();
                } else if(msg.type==='draft') {
                    if (entry.draft!==msg.dirty) {entry.draft=msg.dirty;rememberViews();}
                } else if((msg.type==='loaded' || msg.type==='viewport') && msg.generation===entry.generation) {
                    if(msg.type==='loaded') entry.ready=true;
                    if(Number.isSafeInteger(msg.page) && msg.page>0) entry.page=msg.page;
                    entry.view={page:entry.page,scale:msg.scale};
                    rememberViews();
                    preparePages();
                    if(msg.type==='loaded') await entry.deliver();
                } else if(msg.type==='textMarks' && msg.generation===entry.generation && entry.lookups?.size) {
                    const missing=new Set(entry.meta.text_targets);
                    entry.textPoints=new Set();
                    for(const {id,page,x,y} of msg.points) {
                        const choices=entry.lookups.get(id);
                        if (!choices || !Number.isSafeInteger(page) || page<1 || !Number.isFinite(x) || !Number.isFinite(y)) continue;
                        if (choices.length) {
                            if (!choices.includes(page)) continue;
                            for (const n of choices) entry.pages[n]=entry.pages[n].filter(mark=>mark.id!==id);
                        }
                        entry.lookups.delete(id);
                        missing.delete(id);entry.textPoints.add(id);
                        (entry.pages[page] ||= []).push({id,x,y,first:true});
                    }
                    entry.lookups=undefined;
                    await send({type:'marks',hash:entry.hash,generation:entry.generation,pages:entry.pages});
                    if (msg.generation!==entry.generation) return;
                    if (missing.size) await send({type:'viewerError',message:'以下编号没有可核对的 SyncTeX 位置或唯一 PDF 文字，未猜测位置：'+[...missing].join('、')});
                    await entry.deliver();
                } else if(msg.type==='error') {initialized();throw new Error(msg.message);}
                else if(['review','accept','note','handoff','preview'].includes(msg.type)) await sidebar(msg);
                else if(msg.type==='reverse') await returnToSource(entry,msg);
                else if(msg.type==='switch' && generated(file)) {
                    const sibling=file.replace(/-(review|source)\.pdf$/i,(_,mode)=>mode==='review'?'-source.pdf':'-review.pdf');
                    try {await fs.access(sibling);} catch(e){if(e.code!=='ENOENT')throw e;throw new Error('请先在审核页点击“更新所有 PDF”生成另一版。');}
                    await open([sibling],{activate:true});
                }
            } catch(e) {
                if(msg.type==='switch') await send({type:'viewerError',message:e.message});
                report(e);
            }
        });
        panel.webview.html=await viewerHTML(vscode,panel,workshop);
        if (!opening.has(file) && floating()) {
            queue(async()=>{
                if (panel.active) await entry.initialized;
                if (!panel.active || !entries.has(entry)) return;
                await place(file,await target());
            }).catch(report);
        }
    }
    function syncDecisions() {
        for (const entry of entries) entry.syncDecisions().catch(report);
    }
    sessions.set(vscode,{open,locate,refresh:file=>{
        const entry=entryFor(file);
        if (entry) return entry.refresh();
        return reconnect(tabFor(file)).catch(report);
    },syncDecisions,captureAdvance(c,session,capture) {
        for (const entry of entries) {
            const follow=entry.captureAdvance(c,session,capture);
            if (follow) return follow;
        }
    },bindReview(handler,warm,watch,closed) {
        reviewAction=handler;warmPages=warm;watchTranslations=watch;closedItems=closed;
        syncDecisions();
        for (const tab of inherited) reconnect(tab).catch(report);
    }});
    context.subscriptions.push(
        groups.onDidChangeTabs(({closed,changed=[]})=>{
            for(const tab of closed) inherited.delete(tab);
            for(const tab of changed) if(inherited.has(tab) && tab.isActive) reconnect(tab).catch(report);
            if (pendingJump && closed.some(t=>t.input?.viewType===TYPE && samePath(t.input.uri.fsPath,pendingJump.file)) &&
                !tabFor(pendingJump.file)) pendingJump=undefined;
        }),
        vscode.window.registerCustomEditorProvider(TYPE,{openCustomDocument:uri=>({uri,dispose(){}}),resolveCustomEditor},
            {webviewOptions:{retainContextWhenHidden:true},supportsMultipleEditorsPerDocument:false}),
        vscode.commands.registerCommand('localLatex.viewCompiledPDF',uri=>compiled(uri,false)),
        vscode.commands.registerCommand('localLatex.syncCompiledPDF',uri=>compiled(uri,true)));
}
module.exports={activate,get,groupFor,nearbyMarks,reviewPoint,textLookups};
