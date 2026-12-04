'use strict';

// Keep dynamic choices inside the current webview while retaining the select as
// the single value and change-event source for the existing page logic.
function boundedSelect(select) {
    const wrapper=document.createElement('span'), trigger=document.createElement('button');
    const list=document.createElement('div');
    wrapper.className='bounded-select';
    trigger.type='button';trigger.className='bounded-select-trigger';
    trigger.setAttribute('aria-label',select.getAttribute('aria-label') || '选择');
    trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');
    list.className='bounded-select-list';list.setAttribute('role','listbox');list.hidden=true;
    select.before(wrapper);wrapper.append(select,trigger,list);select.hidden=true;
    function close(focus=false) {
        list.hidden=true;trigger.setAttribute('aria-expanded','false');
        if(focus)trigger.focus();
    }
    function sync() {
        trigger.textContent=select.selectedOptions[0]?.textContent || '请选择';
        trigger.disabled=select.disabled;
        if(!list.hidden)render();
    }
    function choose(option) {
        select.value=option.value;close(true);
        select.dispatchEvent(new Event('change',{bubbles:true}));sync();
    }
    function render() {
        list.replaceChildren();
        for(const option of select.options) {
            const row=document.createElement('button');row.type='button';row.setAttribute('role','option');
            row.setAttribute('aria-selected',String(option.selected));row.disabled=option.disabled;
            row.textContent=option.textContent;row.onclick=()=>choose(option);
            row.onkeydown=event=>{
                const items=[...list.querySelectorAll('[role=option]:not(:disabled)')], index=items.indexOf(row);
                if(event.key==='Escape'){event.preventDefault();close(true);}
                else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
                    event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?items.length-1:index+(event.key==='ArrowDown'?1:-1);
                    items[Math.max(0,Math.min(items.length-1,next))]?.focus();
                }
            };
            list.appendChild(row);
        }
    }
    function open() {
        render();list.hidden=false;trigger.setAttribute('aria-expanded','true');
        const box=trigger.getBoundingClientRect(), below=innerHeight-box.bottom, above=box.top;
        list.style.left=Math.max(4,box.left)+'px';list.style.width=Math.max(0,Math.min(box.width,innerWidth-Math.max(4,box.left)-4))+'px';
        list.style.maxHeight=Math.max(0,Math.min(innerHeight*.5,Math.max(below,above)-4))+'px';
        if(below>=above){list.style.top=box.bottom+'px';list.style.bottom='auto';}
        else {list.style.bottom=(innerHeight-box.top)+'px';list.style.top='auto';}
        (list.querySelector('[aria-selected=true]') || list.querySelector('[role=option]'))?.focus();
    }
    trigger.onclick=()=>list.hidden?open():close();
    trigger.onkeydown=event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();open();}else if(event.key==='Escape')close();};
    document.addEventListener('pointerdown',event=>{if(!wrapper.contains(event.target))close();});
    window.addEventListener('resize',()=>close());
    window.addEventListener('scroll',event=>{if(!list.contains(event.target))close();},true);
    select.addEventListener('change',sync);
    new MutationObserver(sync).observe(select,{childList:true,subtree:true,characterData:true,attributes:true});
    sync();
}

const boundedSelectCss = `.bounded-select{display:inline-block;max-width:100%;width:min(100%,38em);vertical-align:middle}.bounded-select-trigger{display:block;width:100%;max-width:100%;max-height:5em;overflow:auto;text-align:left;white-space:normal;overflow-wrap:anywhere;background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}.bounded-select-list{position:fixed;z-index:1000;overflow-y:auto;overflow-x:hidden;background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border);box-shadow:0 3px 12px #0005}.bounded-select-list button{display:block;width:100%;max-width:100%;text-align:left;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:0;background:transparent;color:var(--vscode-editor-foreground)}.bounded-select-list button:hover{background:var(--vscode-list-hoverBackground)}.bounded-select-list button[aria-selected=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.bounded-select-list button:focus{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}`;
module.exports={boundedSelect,boundedSelectCss};
