'use strict';
const crypto=require('node:crypto');
const rowKey = item => JSON.stringify([item.id, item.reviewTarget && [
    item.reviewTarget.repo, item.reviewTarget.owner, item.reviewTarget.session,
    item.reviewTarget.id, item.reviewTarget.version
]]);

// A webview tree is used here because TreeView selection events do not expose
// the modifier keys needed to distinguish browsing from toggling a selection.
function createReviewListView(vscode, context, actions) {
    let view, rows=[], message='', selected, selection=[], anchor, anchorPending=false;
    const flatten = (items, out=[]) => {for (const item of items) {out.push(item);flatten(item.children || [],out);}return out;};
    const byKey = key => flatten(rows).find(item => rowKey(item) === key);
    function packet() {
        const encode = item => ({id:item.id,key:rowKey(item),label:item.label,description:item.description,tooltip:item.tooltip,
            checked:item.reviewTarget ? actions.isChecked(item.reviewTarget) : undefined,
            expandable:!!item.children?.length, children:(item.children||[]).map(encode)});
        return {type:'rows',rows:rows.map(encode),message,selected};
    }
    function render() {view?.webview.postMessage(packet());}
    const list={
        get selection(){return selection;},set selection(value){selection=value;selected=value[0]?.id;},
        get current(){return selected;},
        get message(){return message;},set message(value){message=value;},
        set description(value){if(view)view.description=value;},
        async reveal(item, options={}) {selected=item.id;if(!options.preserveSelection)selection=[item];const parents=[];for(let p=item.parent;p;p=p.parent)parents.push(p.id);view?.webview.postMessage({type:'reveal',id:item.id,parents});},
        clearCurrent(){if(selected!==undefined){selected=undefined;view?.webview.postMessage({type:'selection',id:undefined});}},
        collapseAll(){view?.webview.postMessage({type:'collapseAll'});},
        setRows(value){rows=value;render();},refresh:render,
        dispose(){}
    };
    function check(item, value) {
        anchor = rowKey(item);
        anchorPending = false;
        actions.check(item.reviewTarget, value);
    }
    function selectWithModifiers(item, m) {
        const key = rowKey(item);
        if (m.shift && anchor) {
            const visible = Array.isArray(m.visible) ? m.visible : [];
            const visibleItems = visible.map(byKey);
            if (visibleItems.some(row => !row)) return render();
            const ordered = visibleItems.filter(row => row.reviewTarget);
            const a = ordered.findIndex(row => rowKey(row) === anchor);
            const b = ordered.findIndex(row => rowKey(row) === key);
            if (a >= 0 && b >= 0) {
                for (const row of ordered.slice(Math.min(a,b), Math.max(a,b)+1)) {
                    actions.check(row.reviewTarget, true);
                }
            }
        } else {
            const first = anchorPending && !actions.hasSelection() && anchor !== key && byKey(anchor);
            if (first?.reviewTarget) actions.check(first.reviewTarget, true);
            actions.check(item.reviewTarget, !actions.isChecked(item.reviewTarget));
        }
        anchor = key;
        anchorPending = false;
        selection = [item];
        render();
    }
    const provider={resolveWebviewView(next){
        view=next;view.webview.options={enableScripts:true};
        view.webview.onDidReceiveMessage(async m=>{
            if (m.type==='ready') return render();
            if(m.type==='titles' && Array.isArray(m.keys) && view===next) {
                const keys=new Set(m.keys);
                actions.visibleTitles(flatten(rows).filter(row=>row.reviewTarget && keys.has(rowKey(row))).map(row=>row.reviewTarget));
                return;
            }
            const item = byKey(m.key);
            if (!item) return render();
            if (m.type==='check' && item.reviewTarget) {
                check(item, m.checked);
                return render();
            }
            if (m.type==='activate') {
                if (item.reviewTarget && (m.ctrl || m.shift)) {
                    return selectWithModifiers(item, m);
                }
                selected=item.id;selection=[item];
                if(item.reviewTarget){anchor=rowKey(item);anchorPending=!actions.hasSelection();}
                view.webview.postMessage({type:'selection',id:item.id});
                if (item.command) await vscode.commands.executeCommand(item.command.command,...(item.command.arguments||[]));
            }
        });
        view.onDidDispose(()=>{if(view===next){view=undefined;actions.visibleTitles([]);}});
        view.webview.html=html();
    }};
    context.subscriptions.push(vscode.window.registerWebviewViewProvider('texscholar.reviewList',provider),list);
    return {list,byKey};
}

function html() {
    const nonce=crypto.randomBytes(16).toString('hex');
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'"><style>
    body{padding:0;color:var(--vscode-foreground);font:var(--vscode-font-size) var(--vscode-font-family)}#message{padding:5px 10px;color:var(--vscode-descriptionForeground);border-bottom:1px solid var(--vscode-panel-border)}.row{display:flex;align-items:center;min-height:24px;white-space:nowrap;cursor:pointer}.row:focus{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}.row.selected{background:var(--vscode-list-inactiveSelectionBackground);box-shadow:inset 3px 0 var(--vscode-focusBorder)}.row:hover:not(.selected){background:var(--vscode-list-hoverBackground)}.twisty{width:18px;flex:none;text-align:center}.branch{position:relative;width:18px;align-self:stretch;flex:none;color:var(--vscode-tree-indentGuidesStroke,var(--vscode-descriptionForeground))}.branch:before{content:'';position:absolute;left:8px;top:0;bottom:0;border-left:1px solid currentColor}.branch:after{content:'';position:absolute;left:8px;top:50%;width:9px;border-top:1px solid currentColor}.branch.last:before{bottom:50%}.label{overflow:hidden;text-overflow:ellipsis}.description{color:var(--vscode-descriptionForeground);margin-left:.6em;overflow:hidden;text-overflow:ellipsis}input{accent-color:var(--vscode-focusBorder);margin:0 5px 0 0;flex:none}
    ${require('node:fs').readFileSync(require('node:path').join(__dirname,'review_atom.css'),'utf8')}
    body{margin:0}.row{border-radius:4px;margin:0 4px;padding-right:4px}
    </style></head><body><div id="message"></div><div id="tree" role="tree" aria-label="论文评论" aria-multiselectable="true"></div><script nonce="${nonce}">
    const api=acquireVsCodeApi(),tree=document.getElementById('tree'),expanded=new Set(),visibleRows=new Map();let known=new Set(),current;
    const titles=new Set();
    function publishTitles(){api.postMessage({type:'titles',keys:document.hidden?[]:[...titles]});}
    const titleObserver=new IntersectionObserver(changes=>{
      for(const {target,isIntersecting} of changes){
        if(isIntersecting && target.isConnected)titles.add(target.dataset.key);
        else titles.delete(target.dataset.key);
      }
      publishTitles();
    });
    document.addEventListener('visibilitychange',publishTitles);
    function select(id){
      if(!current)return;
      visibleRows.get(current.selected)?.classList.remove('selected');
      current.selected=id;
      visibleRows.get(id)?.classList.add('selected');
    }
    function draw(m){current=m;document.getElementById('message').textContent=m.message;const old=document.activeElement?.dataset?.id,scroll=document.scrollingElement.scrollTop,previous=new Map(visibleRows);visibleRows.clear();const seen=new Set();
      function add(items,level){for(const [index,item] of items.entries()){seen.add(item.id);if(!known.has(item.id)&&item.expandable)expanded.add(item.id);
      const existing=previous.get(item.id),last=level===3&&index===items.length-1,open=!!item.expandable&&expanded.has(item.id);
      const prior=existing?.rendered;
      if(prior && existing.dataset.key===item.key && prior.level===level && prior.last===last && prior.open===open &&
        ['expandable','checked','label','tooltip','description'].every(field=>prior.item[field]===item[field])){
        visibleRows.set(item.id,existing);existing.classList.toggle('selected',item.id===m.selected);
        if(open)add(item.children,level+1);continue;
      }
      const row=document.createElement('div');visibleRows.set(item.id,row);row.rendered={level,last,open,item};row.className='row'+(item.id===m.selected?' selected':'');row.dataset.id=item.id;row.dataset.key=item.key;row.tabIndex=0;row.setAttribute('role','treeitem');row.setAttribute('aria-level',level);if(item.expandable)row.setAttribute('aria-expanded',expanded.has(item.id));if(item.checked!==undefined){row.setAttribute('aria-checked',String(item.checked));row.setAttribute('data-vscode-context',JSON.stringify({webviewSection:'reviewItem',rowKey:item.key}));}
      if(level===3){const branch=document.createElement('span');branch.className='branch'+(index===items.length-1?' last':'');branch.setAttribute('aria-hidden','true');row.appendChild(branch);}
      row.style.paddingLeft=((level-1)*16)+'px';row.title=item.tooltip||'';const twist=document.createElement('span');twist.className='twisty';twist.textContent=item.expandable?(expanded.has(item.id)?'▾':'▸'):'';twist.onclick=e=>{e.stopPropagation();if(item.expandable){expanded.has(item.id)?expanded.delete(item.id):expanded.add(item.id);draw(current);}};row.appendChild(twist);
      if(item.checked!==undefined){const box=document.createElement('input');box.type='checkbox';box.checked=item.checked;box.tabIndex=-1;box.setAttribute('aria-label','选择 '+item.label);box.onclick=e=>e.stopPropagation();box.onkeydown=e=>e.stopPropagation();box.onchange=()=>api.postMessage({type:'check',key:item.key,checked:box.checked});row.appendChild(box);}
      const label=document.createElement('span');label.className='label';label.textContent=item.label;row.appendChild(label);if(item.description){const d=document.createElement('span');d.className='description';d.textContent=item.description;row.appendChild(d);}
      const activate=e=>{
        const visible=e.shiftKey ? [...visibleRows.values()].map(x=>x.dataset.key) : undefined;
        api.postMessage({type:'activate',key:item.key,ctrl:e.ctrlKey||e.metaKey,shift:e.shiftKey,visible});
      };
      row.onclick=activate;
      row.onkeydown=e=>{const all=[...tree.querySelectorAll('[role=treeitem]')],i=all.indexOf(row);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();all[Math.max(0,Math.min(all.length-1,i+(e.key==='ArrowDown'?1:-1)))]?.focus();}else if(e.key==='ArrowLeft'){e.preventDefault();if(item.expandable&&expanded.has(item.id)){expanded.delete(item.id);draw(current);}else for(let j=i-1;j>=0;j--)if(Number(all[j].getAttribute('aria-level'))<level){all[j].focus();break;}}else if(e.key==='ArrowRight'&&item.expandable){e.preventDefault();if(!expanded.has(item.id)){expanded.add(item.id);draw(current);}else all[i+1]?.focus();}else if(e.key===' '&&item.checked!==undefined){e.preventDefault();api.postMessage({type:'check',key:item.key,checked:!item.checked});}else if(e.key==='Enter'){e.preventDefault();activate(e);}};
      if(open)add(item.children,level+1);}}
      add(m.rows,1);known=seen;
      for(const [id,row] of previous)if(visibleRows.get(id)!==row){titleObserver.unobserve(row);titles.delete(row.dataset.key);row.remove();}
      let cursor=tree.firstChild;
      for(const row of visibleRows.values()){if(row===cursor)cursor=cursor.nextSibling;else tree.insertBefore(row,cursor);
        if(row.hasAttribute('aria-checked'))titleObserver.observe(row);}
      if(previous.size>visibleRows.size)publishTitles();
      document.scrollingElement.scrollTop=scroll;const focused=visibleRows.get(old);if(focused&&focused!==document.activeElement)focused.focus({preventScroll:true});}
    window.addEventListener('message',e=>{
      const m=e.data;
      if(m.type==='rows')draw(m);
      else if(m.type==='selection')select(m.id);
      else if(m.type==='collapseAll'&&current){expanded.clear();draw(current);}
      else if(m.type==='reveal'&&current){
        select(m.id);
        if(m.parents.some(id=>!expanded.has(id))){for(const id of m.parents)expanded.add(id);draw(current);}
        visibleRows.get(m.id)?.scrollIntoView({block:'nearest'});
      }
    });api.postMessage({type:'ready'});
    </script></body></html>`;
}
module.exports={createReviewListView,rowKey};
