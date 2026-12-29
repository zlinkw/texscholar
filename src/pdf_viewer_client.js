'use strict';
// Use the PDF.js application shipped with Workshop, including its find controller,
// text layer, toolbar, keyboard shortcuts, sidebar and page rendering queue.
const host = acquireVsCodeApi();
const send = message => host.postMessage(message);
const byId = id => document.getElementById(id);
const report = e => send({type:'error', message:e.message || String(e)});
function reviewSidebar(container,view,redraw,state) {
    const side=document.createElement('aside');
    side.id='ts-sidebar'; side.hidden=true;
    side.setAttribute('aria-label','修改对照');
    side.innerHTML='<div class="ts-header"><strong id="ts-id"></strong>修改对照 <small id="ts-page"></small>'+
        '<div id="ts-options"></div><button id="ts-settings" title="界面设置" aria-label="界面设置" aria-expanded="false" aria-controls="ts-appearance">Aa</button>'+
        '<button id="ts-close" aria-label="收起对照">×</button></div>'+
        '<form id="ts-appearance" hidden aria-label="批注界面设置">'+
        '<label>阅读字号<input name="candidateFontSize" type="number" min="10" max="32" required></label>'+
        '<label>译文字号<input name="translationFontSize" type="number" min="10" max="32" required></label>'+
        '<label>控件字号<input name="controlFontSize" type="number" min="10" max="24" required></label>'+
        '<label>行高<input name="candidateLineHeight" type="number" min="1" max="2.5" step="0.1" required></label>'+
        '<label>阅读字体<input name="fontFamily" placeholder="跟随 VS Code"></label>'+
        '<label>内容间距<select name="cardLayout"><option value="compact">紧凑</option><option value="comfortable">宽松</option></select></label>'+
        '<div><span id="ts-style-status" role="status"></span><button type="button" id="ts-cancel-style">取消</button><button type="submit">保存</button></div></form>'+
        '<div id="ts-preview" role="status" hidden></div>'+
        '<div id="ts-body"><section><h3>原文</h3><div class="ts-text" id="ts-before"></div><div class="ts-zh" id="ts-before-zh" hidden></div></section>'+
        '<section class="ts-candidate"><h3 id="ts-label"></h3><div class="ts-text" id="ts-after"></div><div class="ts-zh" id="ts-after-zh" hidden></div></section>'+
        '<section><h3>修改说明</h3><div id="ts-reason"></div></section>'+
        '<section id="ts-history"></section></div>'+
        '<footer><div class="ts-note-head"><label for="ts-note">我的批注</label><label for="ts-purpose">意见用途</label><select id="ts-purpose"></select></div>'+
        '<textarea rows="2" placeholder="写下批注…" id="ts-note"></textarea>'+
        '<div id="ts-status" role="status"></div><div class="ts-actions"><button id="ts-save">保存批注</button>'+
        '<button id="ts-agent" title="将本项当前版本的新增批注加入输入区，由你确认发送">保存并加入 Agent</button>'+
        '<button id="ts-accept">接收</button></div></footer>';
    document.body.append(side);
    const settings=byId('ts-settings'), form=byId('ts-appearance'), styleStatus=byId('ts-style-status');
    const fields=[...form.querySelectorAll('[name]')];
    let appearance;
    function applyStyle(value) {
        side.style.setProperty('--ts-reading',value.candidateFontSize+'px');
        side.style.setProperty('--ts-chinese',value.translationFontSize+'px');
        side.style.setProperty('--ts-control',value.controlFontSize+'px');
        side.style.setProperty('--ts-leading',value.candidateLineHeight);
        side.style.setProperty('--ts-font',value.fontFamily || 'var(--vscode-font-family, system-ui)');
        side.classList.toggle('comfortable',value.cardLayout==='comfortable');
    }
    function toggleSettings(open) {
        form.hidden=!open;
        settings.setAttribute('aria-expanded',String(open));
        if(open) {
            for(const input of fields) input.value=appearance[input.name];
            styleStatus.textContent='与论文审核共用';
            fields[0].focus();
        } else {
            applyStyle(appearance);
            settings.focus();
        }
    }
    const readField=input=>input.type==='number'?input.valueAsNumber:input.value;
    settings.disabled=true;
    settings.onclick=()=>toggleSettings(form.hidden);
    byId('ts-cancel-style').onclick=()=>toggleSettings(false);
    form.oninput=()=>{
        if(form.checkValidity()) applyStyle(Object.fromEntries(fields.map(input=>[input.name,readField(input)])));
    };
    form.onsubmit=e=>{
        e.preventDefault();
        const changes=fields.filter(input=>readField(input)!==appearance[input.name]);
        if(!changes.length) return toggleSettings(false);
        settings.disabled=true;
        for(const input of form.elements) input.disabled=true;
        styleStatus.textContent='保存中…';
        send({type:'appearance',values:Object.fromEntries(changes.map(input=>[input.name,readField(input)]))});
    };
    function configure(msg) {
        if(msg.style) appearance=msg.style;
        if(msg.type==='appearanceResult') {
            for(const input of form.elements) input.disabled=false;
            settings.disabled=false;
            if(msg.error) {styleStatus.textContent=msg.error;return;}
            toggleSettings(false);
        } else if(form.hidden) {
            settings.disabled=false;
            applyStyle(appearance);
        }
    }
    const note=byId('ts-note'),save=byId('ts-save'),accept=byId('ts-accept'),status=byId('ts-status');
    const purpose=byId('ts-purpose'),agent=byId('ts-agent');
    let pdf, card, choice, active, waiting, preview, completed=false;
    const drafts=state.drafts ||= {};
    const draftPurposes=state.draftPurposes ||= {};
    const draftStatus=()=>send({type:'draft',dirty:Object.values(drafts).some(Boolean)});
    draftStatus();
    function key() {return JSON.stringify([pdf.session,active.id,pdf.versions[active.id],choice.label]);}
    function message(text,error=false) {
        status.textContent=text;
        status.classList.toggle('error',error);
    }
    function controls() {
        const blocked=!card || !!waiting || completed;
        const writing=!!note.value.trim();
        note.disabled=purpose.disabled=blocked;
        save.disabled=blocked || !writing;
        agent.disabled=blocked || (!writing && !card.notes.length);
        agent.textContent=!writing && card?.notes.length?'批注 → Agent':'保存并加入 Agent';
        accept.disabled=blocked || writing;
        accept.title=writing?'请先保存或清空当前批注':'';
        for(const b of byId('ts-options').children) b.disabled=blocked;
        byId('ts-close').disabled=!!waiting && waiting.type!=='review';
    }
    const prose=s=>s.replace(/^[ \t]*%[^\r\n]*(?:\r?\n|$)/gm,'').trim()
        .replace(/\x60\x60/g,'“').replace(/''/g,'”').replace(/([^\n])\r?\n(?=[^\r\n])/g,'$1 ');
    function render(node,text) {
        const model=globalThis.TeXScholarMath.render(node,text,[],'readonly','preview',globalThis.katex);
        for(const f of model.formulas) {
            const error=f.node.querySelector('.math-error');
            if(error) error.textContent=f.tex;
            else f.anchor.removeAttribute('title');
        }
    }
    function translation(node,entry) {
        node.replaceChildren();
        node.hidden=!entry;
        if(!entry) return;
        const heading=document.createElement('strong');
        heading.textContent='中文译文';
        node.append(heading);
        if(entry.text && !entry.noTranslation && !entry.error) {
            const body=document.createElement('div');
            render(body,entry.text);
            node.append(body);
        }
        const notice=entry.error || entry.warning || entry.noTranslation;
        if(notice) {
            const hint=document.createElement('div');
            hint.textContent=notice;
            if(entry.error || entry.warning) hint.className='ts-warning';
            node.append(hint);
        }
    }
    function progress(text='',error=false) {
        const bar=byId('ts-preview');
        bar.hidden=!text;bar.textContent=text;bar.classList.toggle('error',error);
    }
    function previewOption(item) {
        select(item);
        // Preview does not take the note/decision slot. A later click supersedes it.
        preview={type:'preview',request:crypto.randomUUID(),reviewRequest:active.request,id:active.id,option:item.label,generation:pdf.generation};
        progress('正在后台更新 PDF · '+item.label);
        send(preview);
    }
    function select(item) {
        choice=item;
        for(const b of byId('ts-options').children) b.setAttribute('aria-pressed',String(b.textContent===item.label));
        byId('ts-label').textContent='修改稿 '+item.label;
        render(byId('ts-after'),prose(item.after) || '删除这段内容');
        translation(byId('ts-after-zh'),card.translations?.[item.label]);
        render(byId('ts-reason'),item.reason || '暂无修改说明');
        byId('ts-history').replaceChildren();
        for(const n of card.notes) {
            const row=document.createElement('p');
            render(row,(n.option?'方案 '+n.option:'整项')+' · '+card.purposes[n.purpose || 'revision']+' · '+n.text);
            byId('ts-history').append(row);
        }
        note.value=drafts[key()] || '';
        purpose.value=draftPurposes[key()] || 'revision';
        accept.textContent='接收 '+item.label;
        message(note.value?'已恢复此方案的批注草稿':'');
        controls();
    }
    function request(type,handoff=false) {
        const request=crypto.randomUUID();
        waiting={type,request,id:active.id,option:choice?.label,generation:pdf.generation};
        if(type==='review') active.request=request;
        controls();
        message({review:'正在核对候选…',accept:'正在接收…',note:'正在保存批注…',handoff:'批注已保存，正在加入 Agent…'}[type]);
        if(type==='note') {
            waiting.purpose=purpose.value;
            send({...waiting,text:note.value});
            waiting.draft=key();
            waiting.handoff=handoff;
        } else send(waiting);
    }
    purpose.onchange=()=>{draftPurposes[key()]=purpose.value;host.setState(state);};
    note.oninput=()=>{
        if(note.value) drafts[key()]=note.value;
        else delete drafts[key()];
        host.setState(state);draftStatus();message('');controls();
    };
    side.addEventListener('keydown',e=>e.stopPropagation());
    save.onclick=()=>request('note');
    agent.onclick=()=>note.value.trim()?request('note',true):request('handoff');
    accept.onclick=()=>{
        if(card.options.some(o=>drafts[JSON.stringify([pdf.session,active.id,pdf.versions[active.id],o.label])]?.trim()))
            return message('另一方案有未保存的批注，请先保存或清空。',true);
        request('accept');
    };
    function layout(show) {
        if(side.hidden===!show) return;
        side.hidden=!show;
        container.style.right=show?'min(412px, 46vw)':'';
        const scale=view.currentScaleValue;
        if(['auto','page-width','page-fit'].includes(scale)) view.currentScaleValue=scale;
        view.update();
    }
    byId('ts-close').onclick=()=>{
        send({type:'closeReview',request:active.request});
        active=card=choice=waiting=preview=undefined;layout(false);redraw();
    };
    function show(id,page,receipt) {
        if(waiting && waiting.type!=='review') return;
        active={id,page,receipt}; completed=false;card=choice=undefined;
        preview=undefined;progress();
        byId('ts-id').textContent=id;
        byId('ts-page').textContent=page?'第 '+page+' 页':'';
        byId('ts-options').replaceChildren();
        purpose.replaceChildren();
        byId('ts-body').hidden=true;
        note.value='';accept.textContent='接收';
        layout(true);redraw();request('review');
    }
    function receive(m) {
        if(m.type==='translations') {
            if(!card || completed || m.request!==active.request || m.id!==active.id) return;
            card.translations=m.entries;
            translation(byId('ts-before-zh'),m.entries.original);
            translation(byId('ts-after-zh'),m.entries[choice.label]);
            return;
        }
        if(m.action==='preview') {
            if(!preview || preview.request!==m.request || preview.generation!==m.generation ||
                preview.id!==m.id || preview.option!==m.option) return;
            if(m.error) {
                preview=undefined;
                progress('PDF 未更新：'+m.error,true);
            } else if(m.result.status==='manual' || m.result.status==='original') {
                preview=undefined;
                progress(m.result.status==='manual'?'自动跟随已关闭，请手动更新 PDF。':'原文模式 · 正文保留原文');
            } else if(m.result.status==='superseded') {
                preview=undefined;
                progress('预览已被其他更新替代，请核对 PDF。');
            } else if(pdf.options[m.id]===m.option) {
                preview=undefined;progress();
            }
            return;
        }
        if(m.action==='review' && m.generation!==pdf.generation) return;
        if(!waiting || waiting.request!==m.request || waiting.id!==m.id || waiting.generation!==m.generation ||
            waiting.type!==m.action || waiting.option!==m.option) return;
        const pending=waiting;
        waiting=undefined;
        if(m.action==='handoff') {
            message(m.error?'批注已保存，加入 Agent 失败。'+m.error:m.result.message,!!m.error);
            controls();return;
        }
        if(!m.error && m.action==='note') {
            delete drafts[pending.draft];delete draftPurposes[pending.draft];
            host.setState(state);draftStatus();note.value='';
        }
        if(m.generation!==pdf.generation && !card) {
            const saved=pending.handoff?'批注已保存，请重新交接':'批注已保存';
            message((m.error || (m.action==='accept'?'已接收 '+m.option:saved))+'。PDF 已更新，请重新点击编号。',!!m.error);
            controls();return;
        }
        if(m.error) {message(m.error,true);controls();return;}
        if(m.action==='review') {
            card=m.result;
            purpose.replaceChildren(...Object.entries(card.purposes).map(([value,label])=>new Option(label,value)));
            byId('ts-body').hidden=false;
            byId('ts-body').scrollTop=0;
            render(byId('ts-before'),prose(card.original) || '在此处新增');
            translation(byId('ts-before-zh'));
            for(const item of card.options) {
                const b=document.createElement('button');
                b.textContent=item.label;b.onclick=()=>previewOption(item);
                byId('ts-options').append(b);
            }
            select(card.options.find(o=>o.label===pdf.options[m.id]));
            if(active.receipt && !note.value) message(active.receipt);
        } else if(m.action==='note') {
            card.notes.push({option:m.option,text:m.result.text,purpose:pending.purpose});
            select(choice);
            if(pending.handoff) return request('handoff');
            message(m.id+' · 方案 '+m.option+' 批注已保存');
        } else if(m.result.accepted) {
            completed=true;preview=undefined;progress();
            message(m.id+' · 已接收 '+m.option);
        }
        controls();
    }
    function finish(closed) {
        if(!active || completed || !closed.has(active.id)) return;
        completed=true;preview=undefined;progress();
        send({type:'closeReview',request:active.request});
        if(waiting?.type==='review') waiting=undefined;
        if(!waiting) message(active.id+' · 此项已结束审核');
        controls();
    }
    function update(msg) {
        const next={session:msg.session,versions:msg.versions,options:msg.options,generation:msg.generation};
        if(active && !completed) {
            const id=active.id, rendered=card?.options.find(o=>o.label===msg.options?.[id]);
            if(waiting?.type==='review' && msg.session===pdf.session && msg.versions?.[id]===pdf.versions[id] && !msg.closed.includes(id)) {
                pdf=next;
                return; // Wait for the new mark before reading a card across a PDF reload.
            }
            const same=rendered && msg.session===pdf.session && msg.versions[id]===pdf.versions[id] &&
                msg.quotes?.[id]===(msg.anchorText==='original'?card.original:rendered.after);
            if(same && (preview || rendered.label===choice.label)) {
                if(preview && rendered.label===preview.option) {preview=undefined;progress();}
            } else {
                preview=undefined;progress();
                send({type:'closeReview',request:active.request});
                byId('ts-body').hidden=true;
                card=undefined;
                if(waiting?.type==='review') waiting=undefined;
                if(!waiting) {
                    message('PDF 已更新，请重新点击编号核对。',true);
                    controls();
                }
            }
        }
        pdf=next;
    }
    function marks(pages,unresolved) {
        if(!active || completed || unresolved?.[active.id]) return;
        const page=Object.keys(pages).find(n=>pages[n].some(m=>m.first && m.id===active.id));
        if(page) byId('ts-page').textContent='第 '+page+' 页';
        if(waiting?.type==='review' && waiting.generation!==pdf.generation) request('review');
    }
    return {show,receive,finish,update,marks,configure,message,active:()=>completed?undefined:active?.id,
        writing:()=>!!waiting && waiting.type!=='review',
        follows:request=>active?.request===request && !note.value.trim()};
}
async function start() {
    const {dist,viewer} = byId('ts-client').dataset;
    await import(dist+'/legacy/build/pdf.mjs');
    const script = await fetch(dist+'/legacy/build/pdf.worker.mjs');
    if (!script.ok) throw Error('无法读取本地 PDF.js 工作线程。');
    const url = URL.createObjectURL(new Blob([await script.text()], {type:'text/javascript'}));
    const worker = new Worker(url,{type:'module'});
    document.addEventListener('webviewerloaded',()=>{
        window.PDFViewerApplicationOptions.setAll({
            workerPort:worker, workerSrc:url, defaultUrl:'',disablePreferences:true,
            disableHistory:true,enableScripting:false,annotationEditorMode:-1,
            cMapUrl:dist+'/cmaps/',standardFontDataUrl:dist+'/standard_fonts/',
            wasmUrl:dist+'/wasm/',iccUrl:dist+'/iccs/'
        });
    },{once:true});
    // Only the extension host can associate a document with its review metadata.
    window.addEventListener('drop',e=>{e.stopImmediatePropagation(); e.preventDefault();},true);
    await import(viewer);
    const app = window.PDFViewerApplication;
    await app.initializedPromise;
    const view = app.pdfViewer, bus = app.eventBus, container = byId('viewerContainer');
    byId('toolbarContainer').parentElement.classList.remove('hide');
    container.style.top='var(--toolbar-height, 32px)';
    const style = document.createElement('style');
    style.textContent = [
        'body{padding:0;overflow:hidden}#viewerContainer:not(.pdfPresentationMode){transition-property:inset-inline-start}',
        '.ts-layer{position:absolute;inset:0;pointer-events:none;z-index:5}',
        '.ts-highlight{position:absolute;background:#4285f526;box-shadow:inset 2px 0 #2866bb88}',
        '.ts-index{position:absolute;display:flex;flex-direction:column;gap:1px;align-items:center;pointer-events:auto}',
        '.ts-index.expanded{z-index:2;max-height:180px;overflow:auto;background:white;box-shadow:0 3px 8px #0003}',
        '.ts-index:not(.expanded)>button+button{display:none}',
        '.ts-highlight.active{background:#4085f544;box-shadow:inset 3px 0 #205aad}',
        '#ts-sidebar{--ts-reading:16px;--ts-control:13px;--ts-leading:1.5;--ts-chinese:15px;--ts-font:var(--vscode-font-family,system-ui);position:fixed;z-index:10;right:0;top:var(--toolbar-height,32px);width:min(412px,46vw);bottom:0;color:#263246;background:#f7f9fc;border-left:1px solid #cdd6e5;box-shadow:-3px 0 14px #19284b10;font:var(--ts-control)/1.5 system-ui,sans-serif;flex-direction:column;overflow:auto;overflow-wrap:anywhere}',
        '#ts-sidebar:not([hidden]){display:flex}#ts-sidebar *{box-sizing:border-box}',
        '#ts-sidebar.comfortable #ts-body section{padding:14px 12px;margin:8px 0}',
        '#ts-sidebar #ts-settings{padding:4px 6px;font-weight:600}#ts-sidebar #ts-settings[aria-expanded=true]{background:#e8f1ff;border-color:#95b8ee;color:#174985}',
        '#ts-appearance:not([hidden]){display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px 14px;flex:none;max-height:42%;overflow:auto;background:white;padding:10px 14px;border-bottom:1px solid #d9e2ef}',
        '#ts-sidebar #ts-appearance label{display:flex;align-items:center;justify-content:space-between;gap:5px;font:500 13px system-ui;white-space:nowrap;margin:0}',
        '#ts-appearance :is(input,select){width:60%;min-width:0;padding:4px 6px;border:1px solid #bfcee5;border-radius:5px;font:13px system-ui;background:white;color:#24354f}',
        '#ts-appearance div{grid-column:1/-1;display:flex;align-items:center;gap:6px;font:13px system-ui}#ts-style-status{flex:1;color:#53667e}',
        '#ts-sidebar #ts-appearance button[type=submit]{background:#205aad;border-color:#205aad;color:white}',
        '#ts-preview{padding:5px 16px;background:#e4edff;color:#204d91;max-height:6em;overflow:auto;flex-shrink:0}',
        '#ts-preview.error,#ts-sidebar .math-error{color:#992c24;background:#fff1ee}',
        '#ts-sidebar .math-preview{white-space:normal;overflow-wrap:normal;word-break:normal}#ts-sidebar .display-formula{display:block;overflow-x:auto;padding:3px 0}',
        '#ts-sidebar .katex-display{margin:.25em 0}#ts-sidebar .katex{font-size:1.06em}',
        '#ts-sidebar button{cursor:pointer;padding:5px 10px;border:1px solid #cbd7e8;background:white;border-radius:6px;font:500 1em system-ui;color:#334968}',
        '#ts-sidebar button:hover:enabled{border-color:#205aad;background:#edf3fc}#ts-sidebar button:disabled{opacity:.55;cursor:default}',
        '#ts-sidebar :is(button,textarea,select):focus-visible,.ts-tool:focus-visible{outline:2px solid #206cce;outline-offset:2px}',
        '#ts-sidebar button[aria-pressed=true],#ts-sidebar #ts-accept,#ts-id{background:#205aad;color:white;border-color:#205aad;font-weight:600}',
        '#ts-sidebar button[aria-pressed=true]:hover:enabled,#ts-sidebar #ts-accept:hover:enabled{background:#174985;color:white}',
        '#ts-options{padding:3px;border-radius:8px;background:#edf2f9}#ts-options button{min-width:30px;border-color:transparent;background:transparent;padding:4px 7px}',
        '#ts-id{padding:1px 7px;border-radius:5px}.ts-header,.ts-actions,#ts-options{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
        '.ts-header{background:white;padding:9px 14px;border-bottom:1px solid #dee5ee;font-weight:600;font-size:1em}#ts-page{font-size:1em;font-weight:400;color:#5d708b}#ts-options{margin-left:auto;gap:2px}',
        '#ts-sidebar #ts-close{font-size:1.2em;border:none;padding:1px 5px}#ts-body{flex:auto;overflow:auto;min-height:75px;padding:4px 10px}',
        '#ts-body section{padding:10px 8px;margin:4px 0}#ts-body h3,#ts-sidebar label{font:600 1em system-ui;color:#53667e;margin:0 0 6px}',
        '#ts-body h3{border-left:3px solid #9cabbc;padding-left:6px}#ts-body #ts-label{color:#205aad;border-color:#205aad}',
        '#ts-body .ts-zh{margin-top:9px;padding-top:7px;border-top:1px solid #bccde2;font:var(--ts-chinese)/var(--ts-leading) var(--ts-font);white-space:pre-wrap;color:#384963;overflow-wrap:anywhere}',
        '#ts-body .ts-zh strong{display:block;font-size:var(--ts-control);color:#53667e;margin-bottom:2px}#ts-body #ts-after-zh{color:#133e78}#ts-body .ts-warning{font-size:var(--ts-control);color:#992c24}',
        '#ts-body .ts-text{font:var(--ts-reading)/var(--ts-leading) var(--ts-font);white-space:pre-wrap;color:#384963}#ts-body .ts-candidate{border-radius:8px;background:#e8f1ff;box-shadow:inset 0 0 0 1px #d1e1fa}#ts-body #ts-after{color:#133e78}',
        '#ts-history:empty{display:none}#ts-history p{font:var(--ts-reading)/var(--ts-leading) var(--ts-font);border-top:1px solid #dae2ee;margin:0;padding:6px 0;white-space:pre-wrap}',
        '#ts-sidebar footer{background:white;padding:12px 16px;border-top:1px solid #d9e2ef}#ts-note{display:block;margin:6px 0;width:100%;font:1em/1.45 system-ui;resize:vertical;background:white;color:#24354f;padding:7px 10px;border:1px solid #bfcee5;border-radius:6px}',
        '.ts-note-head{display:flex;gap:7px;align-items:center;flex-wrap:wrap}#ts-sidebar .ts-note-head label{margin:0}#ts-sidebar .ts-note-head label:first-child{margin-right:auto}',
        '#ts-purpose{max-width:100%;font:1em system-ui;background:white;color:#24354f;border:1px solid #bfcee5;border-radius:5px;padding:4px 6px}',
        '#ts-note:focus{border-color:#206cce}.ts-actions button{min-height:30px}',
        '#ts-status{color:#12624d;font-size:1em;min-height:18px}#ts-status.error{color:#af2e23}.ts-actions{justify-content:flex-end;padding-top:4px}',
        '.ts-index button{pointer-events:auto;cursor:pointer;color:white;background:#205aad;border:0;border-radius:4px;padding:2px 4px;font:600 11px system-ui}',
        '.ts-index button.deleted{background:#a53827}',
        '.ts-index button:hover,.ts-index button:focus-visible{outline:2px solid #ffad36}',
        '.ts-tool{font:12px system-ui;color:var(--main-color);background:transparent;cursor:pointer;border:none;padding:3px 6px;border-radius:4px}',
        '.ts-tool:hover,.ts-tool[aria-pressed=true]{background:#4285f532}',
        '.ts-pin{position:absolute;background:#ffb62d88;width:28px;height:16px;border:2px solid #ac5800;pointer-events:none;border-radius:4px;z-index:6}',
        '.ts-pin[data-target-id]{color:#3d2400;background:#ffbf47;width:auto;height:auto;min-width:14px;padding:1px 4px;text-align:center;font:600 12px/16px system-ui;box-shadow:0 0 0 2px white}',
        '#openFile,#secondaryOpenFile,#openFileButton,#secondaryOpenFileButton{display:none!important}'
    ].join('\n');
    document.head.append(style);
    let hash, generation, pages={}, quotes={}, closed=new Set(), loading=false, reportedPage,reportedScale, pendingMarks;
    const notice=document.createElement('div');
    notice.setAttribute('role','alert');notice.hidden=true;
    notice.style.cssText='position:fixed;top:var(--toolbar-height,32px);right:12px;z-index:20;padding:8px;background:#fff1ee;color:#992c24;cursor:pointer';
    notice.onclick=()=>{notice.hidden=true;};
    document.body.append(notice);
    const state=host.getState() || {};
    const sidebar=reviewSidebar(container,view,redraw,state);
    const tool=(label,click)=>{
        const b=document.createElement('button');
        b.className='ts-tool'; b.textContent=label; b.hidden=true;
        b.addEventListener('click',click);
        byId('toolbarViewerRight').prepend(b);
        return b;
    };
    const pair=tool('',()=>{notice.hidden=true;send({type:'switch'});});
    const outdated=document.createElement('span');
    outdated.setAttribute('role','status');
    outdated.textContent='PDF 待更新';
    outdated.title='审核结果已变化。请在论文审核页更新 PDF，核对最新正文。';
    outdated.style.cssText='align-self:center;font:12px system-ui;color:var(--main-color);white-space:nowrap';
    outdated.hidden=true;
    byId('toolbarViewerRight').prepend(outdated);
    const compare=tool('方案',()=>sidebar.show(compare.dataset.id));
    const toggle=tool('批注',()=>{
        state.hidden=!state.hidden;
        host.setState(state);
        redraw();
    });
    function point(page,x,y) {
        const vp=page.viewport;
        const [left,top]=vp.convertToViewportPoint(x,vp.viewBox[3]-y);
        return [100*left/vp.width,100*top/vp.height];
    }
    // A TeX line can also be credited with a template header, author list or
    // adjacent paragraph. Paint only a unique quote on the indicated page.
    const normalize=s=>s.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
    function textRuns(div) {
        const runs=[];
        let text='';
        for(const span of div.querySelectorAll('.textLayer span:not(:has(span))')) {
            const part=normalize(span.textContent);
            if(!part) continue;
            runs.push({span,start:text.length,end:text.length+part.length});
            text+=part;
        }
        const plain=s=>normalize(s.replace(/\\[A-Za-z@]+\*?/g,''));
        function unique(value) {
            const at=text.indexOf(value);
            if(value && at>=0 && text.indexOf(value,at+1)<0) return {start:at,end:at+value.length};
        }
        return quote=>{
            const source=globalThis.TeXScholarMath.projection(quote).text;
            const full=unique(plain(source));
            let spans;
            if(full) spans=[full];
            else {
                // Math fonts can map to private glyphs. Never infer their width or
                // paint the gap: each prose fragment must match uniquely in order.
                const parts=globalThis.TeXScholarMath.segments(source);
                if(!parts.some(p=>p.math))return [];
                spans=parts.filter(p=>!p.math).map(p=>plain(source.slice(p.start,p.end))).filter(Boolean).map(unique);
                if(spans.some((s,i)=>!s || i>0 && s.start<spans[i-1].end))return [];
            }
            return runs.filter(r=>spans.some(s=>r.start<s.end && r.end>s.start)).map(r=>r.span.getBoundingClientRect());
        };
    }
    function draw(page) {
        const div=page.div;
        div.querySelector('.ts-layer')?.remove();
        const items=pages[page.id];
        if (state.hidden || !items || !div.isConnected) return;
        const layer=document.createElement('div');
        layer.className='ts-layer';
        const rows=[], drawn=new Set(), find=textRuns(div), box=div.getBoundingClientRect();
        for(const m of items) {
            if(closed.has(m.id) || drawn.has(m.id) || pendingMarks?.[m.id])continue;
            drawn.add(m.id);
            const rects=m.deleted||m.inserted?[]:find(quotes[m.id]);
            for(const rect of sidebar.active() && m.id!==sidebar.active()?[]:rects) {
                const bar=document.createElement('div');
                bar.className='ts-highlight'+(m.id===sidebar.active()?' active':'');
                Object.assign(bar.style,{left:100*(rect.left-box.left)/box.width+'%',top:100*(rect.top-box.top)/box.height+'%',
                    width:100*rect.width/box.width+'%',height:100*rect.height/box.height+'%'});
                layer.append(bar);
            }
            if(!m.first) continue;
            const [x,y]=point(page,m.x,m.y);
            const left=x<45?0:100;
            const top=rects.length?100*(rects[0].top-box.top)/box.height:y;
            let row=rows.find(r=>Math.abs(r.top-top)*page.viewport.height<1900 && Math.abs(r.left-left)<8);
            if (!row) {
                const group=document.createElement('div');
                group.className='ts-index';
                Object.assign(group.style,{[left?'right':'left']:'3px',top:top+'%'});
                layer.append(group);
                rows.push(row={top,left,group});
            }
            const b=document.createElement('button');
            b.textContent=(m.deleted?'删 ':m.inserted?'增 ':'')+m.id;
            b.dataset.reviewId=m.id;
            b.title='打开审核项 '+m.id+'，查看或添加批注';
            if(m.deleted)b.className='deleted';
            b.onclick=()=>{row.group.classList.remove('expanded');sidebar.show(m.id,page.id);};
            row.group.append(b);
        }
        for(const {group,top} of rows) if(group.childElementCount>1) {
            const more=document.createElement('button');
            more.textContent=group.childElementCount+' 项';
            more.title='展开同一位置的修改';
            if(top>50) {group.style.top='';group.style.bottom=(100-top)+'%';group.style.flexDirection='column-reverse';}
            more.className='ts-more';
            more.onclick=()=>group.classList.toggle('expanded');
            group.prepend(more);
        }
        div.append(layer);
    }
    function redraw() {
        toggle.setAttribute('aria-pressed',String(!state.hidden));
        for(const page of view.getCachedPageViews()) draw(page);
    }
    function dismiss(ids) {
        const previous=closed.size;
        for(const id of ids) closed.add(id);
        if(closed.size===previous) return;
        outdated.hidden=false;
        sidebar.finish(closed);
        const pin=container.querySelector('.ts-pin');
        if(pin && closed.has(pin.dataset.targetId)) {pin.remove();refining=undefined;}
        if(closed.has(compare.dataset.id)) compare.hidden=true;
        redraw();
    }
    bus.on('pagerendered',e=>draw(e.source));
    let refining;
    bus.on('textlayerrendered',e=>{
        const page=view.getPageView(e.pageNumber-1);
        draw(page);
        if (refining?.page===e.pageNumber) {
            const {pin,record}=refining;
            refining=undefined;
            if (!closed.has(record.id)) positionPin(page,record,pin);
        }
    });
    bus.on('updateviewarea',()=>{
        if (loading || !hash || !view.pagesCount) return;
        const page=view.getPageView(view.currentPageNumber-1);
        if (page.id!==reportedPage || view.currentScaleValue!==reportedScale) {
            reportedPage=page.id;
            reportedScale=view.currentScaleValue;
            send({type:'viewport',generation,page:reportedPage,scale:reportedScale});
        }
        Object.assign(state,{page:page.id,scale:view.currentScaleValue,
            top:(container.scrollTop-page.div.offsetTop)/page.div.offsetHeight,
            left:container.scrollLeft/container.scrollWidth});
        host.setState(state);
    });
    function positionPin(page,record,pin) {
        const box=page.div.getBoundingClientRect(), bounds=container.getBoundingClientRect();
        const first=record.id && !record.boundary && textRuns(page.div)(quotes[record.id])[0];
        const [x,y]=first ? [100*(first.left-box.left)/box.width,100*(first.top-box.top)/box.height] :
            point(page,record.x,record.y);
        pin.style.left=x+'%';pin.style.top=y+'%';
        page.div.append(pin);
        if (record.id) {
            const shift=Math.min(pin.offsetWidth+5,Math.max(0,box.width*x/100));
            pin.style.transform='translateX(-'+shift+'px)';
        }
        container.scrollTop+=box.top-bounds.top+box.height*y/100-container.clientHeight/3;
        container.scrollLeft+=box.left-bounds.left+box.width*x/100-container.clientWidth/2;
    }
    function locate({type,record,after,receipt,generation:targetGeneration}) {
        if(targetGeneration!==generation || (after && !sidebar.follows(after))) return;
        if(type==='advanceEnd') return sidebar.message(receipt+'。当前 PDF 没有下一处可定位的待审项，请核对筛选或更新 PDF。');
        if (record.id && closed.has(record.id)) return;
        const page=view.getPageView(record.page-1);
        if(!page) throw Error('PDF 页码已变化，请重新定位。');
        // Opening the sidebar can change the fit scale. Measure the pin afterwards.
        if(record.id) sidebar.show(record.id,record.page,receipt);
        refining=undefined;
        view.currentPageNumber=record.page;
        container.querySelector('.ts-pin')?.remove();
        const pin=document.createElement('div');
        pin.className='ts-pin';
        if (record.id) {
            pin.dataset.targetId=pin.textContent=record.id;
            // On a cold page the text layer can arrive after the initial SyncTeX jump.
            if (!record.boundary && !page.div.querySelector('.textLayer span'))
                refining={page:record.page,pin,record};
        }
        positionPin(page,record,pin);
        pin.animate([{opacity:1},{opacity:1,offset:0.65},{opacity:0}],{duration:1800}).onfinish=()=>{
            if (refining?.pin===pin) refining=undefined;
            pin.remove();
        };
    }
    container.addEventListener('dblclick',e=>{
        if(loading || e.target.closest('button,a'))return;
        const div=e.target.closest('.page');
        if(!div)return;
        const page=Number(div.dataset.pageNumber),vp=view.getPageView(page-1).viewport;
        const box=div.getBoundingClientRect();
        const [x,y]=vp.convertToPdfPoint(e.clientX-box.left,e.clientY-box.top);
        send({type:'reverse',page,x,y:vp.viewBox[3]-y,hash});
    });
    async function open(msg) {
        loading=true;
        notice.hidden=true;
        if(msg.restore && !state.page) Object.assign(state,{top:0,left:0,...msg.restore});
        refining=undefined;
        hash=msg.hash;generation=msg.generation;pages={};quotes=msg.quotes || {};closed=new Set(msg.closed);
        outdated.hidden=!closed.size;
        sidebar.update(msg);
        sidebar.finish(closed);
        toggle.hidden=!msg.quotes; pair.hidden=!msg.paired;
        toggle.title='定位点显示'+(msg.anchorText==='original'?'原文':'修后内容');
        compare.hidden=!msg.compare || !msg.quotes || closed.has(msg.compare);
        compare.textContent=msg.compare+' · 对照';
        compare.dataset.id=msg.compare;
        pair.textContent=msg.review?'原版':'审核版';
        const initialized=new Promise(resolve=>bus.on('documentinit',resolve,{once:true}));
        await app.open({data:new Uint8Array(msg.bytes),filename:msg.filename});
        await initialized;
        if(state.scale) view.currentScaleValue=state.scale;
        if(state.page) {
            view.currentPageNumber=Math.min(view.pagesCount,state.page);
            const div=view.getPageView(view.currentPageNumber-1).div;
            container.scrollTop=div.offsetTop+state.top*div.offsetHeight;
            container.scrollLeft=state.left*container.scrollWidth;
        }
        loading=false;
        reportedPage=view.currentPageNumber;
        reportedScale=view.currentScaleValue;
        send({type:'loaded',hash,generation,page:reportedPage,scale:reportedScale});
    }
    let pending=Promise.resolve(), waitingJump;
    async function resolveTextMarks(msg) {
        const current=()=>msg.generation===generation;
        let points;
        try {points=await globalThis.TeXScholarTextMarks(app.pdfDocument,quotes,current,msg.textTargets);}
        catch(error) {if(current()) report(error);}
        if (current()) send({type:'textMarks',generation,points:points || []});
    }
    window.addEventListener('message',e=>{
        const msg=e.data;
        if(msg.type==='style' || msg.type==='appearanceResult') {sidebar.configure(msg);return;}
        if (msg.type==='viewerError') {notice.textContent=msg.message+'  ×';notice.hidden=false;return;}
        if(msg.type==='result' || msg.type==='translations') {
            sidebar.receive(msg);
            if(waitingJump && !sidebar.writing()) {
                const jump=waitingJump;waitingJump=undefined;
                if(!msg.error) pending=pending.then(()=>locate(jump)).catch(report);
            }
            return;
        }
        pending=pending.then(async()=>{
            if(msg.type==='pdf') {waitingJump=undefined;await open(msg);}
            else if(msg.generation===generation && msg.type==='closed') dismiss(msg.ids);
            else if(msg.generation===generation && msg.type==='marks') {
                pages=msg.pages;pendingMarks=msg.textTargets;sidebar.marks(pages,pendingMarks);redraw();
                if(pendingMarks && Object.keys(pendingMarks).length) void resolveTextMarks(msg);
            }
            else if(msg.generation===generation && msg.hash===hash && (msg.type==='locate' || msg.type==='advanceEnd')) {
                if(sidebar.writing()) {
                    if(!msg.after || !waitingJump) waitingJump=msg;
                } else locate(msg);
            }
        }).catch(report);
    });
    send({type:'ready'});
}
start().catch(report);
