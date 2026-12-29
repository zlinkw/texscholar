'use strict';
const api=acquireVsCodeApi();
const main=document.querySelector('main'), nav=document.querySelector('nav'), status=document.getElementById('status');
let counter=0, pending, working=false, project, scope='personal';
function apiCall(action, data={}) {
    if (pending) throw Error('当前操作尚未返回。');
    return new Promise((resolve,reject)=>{
        pending={id:++counter,resolve,reject};
        api.postMessage({...data,action,scope,idNumber:counter});
    });
}
window.addEventListener('message',({data})=>{
    if (!pending || data.id!==pending.id) return;
    const request=pending;pending=undefined;
    if (data.error) request.reject(Error(data.error));else request.resolve(data.result);
});
function el(parent,tag,text,cls) {
    const node=document.createElement(tag);
    if (text!==undefined) node.textContent=text;
    if (cls) node.className=cls;
    parent.append(node);return node;
}
function row(p) {return el(p,'div','','row');}
function message(text,error=false) {status.textContent=text;status.className=error?'error':'';}
async function run(fn) {
    if (working) return;
    working=true;main.inert=nav.inert=true;message('正在核对…');
    try {await fn();if (status.textContent==='正在核对…') message('');}
    catch(e){message(e.message,true);}
    finally {working=false;main.inert=nav.inert=false;}
}
function button(p,label,fn,primary=false) {
    const b=el(p,'button',label,primary?'main':'');
    b.onclick=()=>run(fn);
    return b;
}
function input(p,label,value='',hint='') {
    const i=el(el(p,'label',label),'input');i.value=value??'';i.placeholder=hint;return i;
}
function select(p,label,entries,value) {
    const s=el(el(p,'label',label),'select');
    for(const [k,v] of Object.entries(entries)) el(s,'option',v).value=k;
    if(value!==undefined) s.value=value;
    return s;
}
function check(p,label) {
    const holder=el(p,'label',undefined,'group-check'), c=el(holder,'input');c.type='checkbox';
    holder.append(label);c.checked=true;return c;
}
function detail(p,data,label='查看详情') {
    const d=el(p,'details');el(d,'summary',label);el(d,'pre',JSON.stringify(data,null,2),'preview');
}
function words(text) {return text.split(/[,，\n]/).map(v=>v.trim()).filter(Boolean);}
const scopes={personal:'个人资源库',project:'当前论文术语库',source:'预制资源发布源'};
const kinds={slot:'句位',variant:'句式',link:'衔接',concept:'概念',expression:'表达',profile:'结构类型'};
const modes={browse:'资源查询',edit:'建库与术语',review:'提案管理',transfer:'导入与导出',draft:'逐句起稿'};
const pages={}, tabs={};
const batches=new Map();
function page(name) {
    for(const [key,b] of Object.entries(tabs)) b.setAttribute('aria-pressed',String(key===name));
    main.replaceChildren();message('');
    if(name!=='draft'){
        const s=select(row(main),'作用范围',name==='review'?{personal:scopes.personal,source:scopes.source}:scopes,
            name==='review'&&scope==='project'?'personal':scope);
        scope=s.value;s.onchange=()=>run(()=>{scope=s.value;return page(name);});
    }
    return pages[name]();
}
for (const [name,label] of Object.entries(modes)) tabs[name]=button(nav,label,()=>page(name));
const query=(q={})=>apiCall('query',{query:q});
async function all(q) {
    let cursor,items=[];
    do {
        const r=await query({...q,cursor});items.push(...r.items);cursor=r.cursor;
    }while(cursor);
    return items;
}
let editing;
pages.browse=async()=>{
    const p=row(main), projectOnly=scope==='project';
    const kind=projectOnly?null:select(p,'资源类型',kinds);
    const term=input(p,'搜索','','关键词或别名'), keys=input(p,'指定 ID','','多个用逗号分隔');
    const results=el(main,'div');
    async function load(cursor) {
        const q={limit:20};
        if(kind) q.kind=kind.value;
        if(term.value.trim()) q.q=term.value.trim();
        if(keys.value.trim()) q.ids=words(keys.value);
        const data=await query({...q,cursor});
        if(!cursor) results.replaceChildren();
        for(const item of data.items) {
            const section=el(results,'section');
            el(section,'strong',(item.id||'旧词条 '+item.entry)+' · '+(item.text||item.preferred||item.name||item.role||item.rule||''));
            detail(section,item);
            button(section,'编辑条目',()=>{editing={item,revision:data.revision};return page('edit');});
        }
        if(data.cursor) {
            const more=button(results,'继续读取 · 余 '+data.remaining+' 条',async()=>{await load(data.cursor);more.remove();});
        }
        message(!cursor&&!data.items.length?'当前范围没有匹配条目。':'已读取 · '+data.revision);
    }
    button(p,'查询',()=>load(),true);
    kind && (kind.onchange=()=>run(()=>load()));
    const info=await query();
    if(info.conflicts?.length)detail(main,info.conflicts,'发行定义与个人覆盖冲突 · '+info.conflicts.length);
    await load();
};
const labels={id:'稳定 ID',profile:'结构类型',name:'名称',section:'章节',group:'组',role:'句位作用',order:'顺序',slot:'所属句位',
    parent:'继承句式',text:'固定英文与 {空位}',preferred:'规范名',meaning:'含义',concept:'概念 ID',form:'词形',aliases:'别名',parents:'父概念',
    from_slot:'前句位',to_slot:'后句位',from_id:'前句式或组',to_id:'后句式或组',requires:'需要定义',defines:'新增定义',variants:'其他写法'};
const fields={profile:['name'],slot:['profile','section','group','role','order'],variant:['profile','slot','parent','group','text','requires','defines'],
    link:['profile','from_slot','to_slot','from_id','to_id'],concept:['preferred','aliases','parents','meaning'],
    expression:['concept','form','text'],term:['preferred','meaning','variants','concept','parents']};
function pairs(parent,label,values,addField) {
    const box=el(parent,'div'), entries=[];
    function add(k='',v) {
        const r=row(box),key=input(r,label,k),value=addField(r,v);
        const item={key,value};entries.push(item);
        button(r,'移除此行',()=>{entries.splice(entries.indexOf(item),1);r.remove();});
    }
    for(const [k,v] of Object.entries(values||{}))add(k,v);
    button(parent,'添加'+label,()=>add());
    return ()=>{
        const entriesMap=new Map();
        for(const {key,value} of entries){
            const name=key.value.trim();
            if(!name || entriesMap.has(name))throw Error(label+'不能为空或重复。');
            entriesMap.set(name,value());
        }
        return Object.fromEntries(entriesMap);
    };
}
function fieldType(r,v={}) {
    const type=select(r,'空位类型',{term:'术语',phrase:'预设短语',number:'数字',symbol:'符号',citation:'引用键',reference:'交叉引用'},v.type);
    const concept=input(r,'概念',v.concept),form=input(r,'词形',v.form),choices=input(r,'可选值',v.choices?.join(', '),'逗号分隔');
    return ()=>({type:type.value,...(concept.value?{concept:concept.value}:{}),...(form.value?{form:form.value}:{}),
        ...(choices.value?{choices:words(choices.value)}:{})});
}
function condition(r,v) {
    const i=input(r,'条件值',v),t=select(r,'值类型',{string:'文字',boolean:'布尔',number:'数字'},typeof v==='undefined'?'string':typeof v);
    return ()=>{
        if(t.value==='boolean'&&!['true','false'].includes(i.value))throw Error('布尔值请填 true 或 false');
        if(t.value==='number'&&(!i.value.trim()||!Number.isFinite(Number(i.value))))throw Error('请输入有效数字。');
        return t.value==='string'?i.value:t.value==='boolean'?i.value==='true':Number(i.value);
    };
}
pages.edit=async()=>{
    const pro=scope==='project', selected=editing;editing=undefined;
    const {revision}=await query();
    if(selected && selected.revision!==revision)throw Error('资源已变化，请返回查询重新选择。');
    const batch=batches.get(scope)||{changes:[],revision};batches.set(scope,batch);
    const before=selected?.item||{},top=row(main);
    const kind=select(top,'资源类型',pro?{term:'论文术语'}:kinds,before.kind);
    kind.disabled=!!selected;
    const op=select(top,'操作',selected?{upsert:'更新',...(scope==='personal'?{reset:'恢复发行定义'}:{}),...(before.id?{delete:'移除词条'}:{})}:{upsert:'新增或更新'});
    const id=input(top,'稳定 ID',before.id);id.disabled=!!before.id;
    const group=pro?null:input(top,'提案分组','','默认按资源类型分组');
    const form=el(main,'section');
    let read;
    function render() {
        form.replaceChildren();
        const key=kind.value, inputs={}, line=row(form);
        form.hidden=op.value!=='upsert';
        for(const k of fields[key]) {
            const multi=['parents','aliases','requires','defines','variants'].includes(k);
            const value=before[k]??(k==='profile'?'method_experiment':'');
            const field=input(line,labels[k],Array.isArray(value)?value.join(', '):value,multi?'逗号分隔':'');
            inputs[k]=()=>multi?words(field.value):k==='order'&&field.value?Number(field.value):field.value.trim();
        }
        if(key==='link') {
            const rule=select(line,'连接规则',{allow:'允许',prefer:'优先',deny:'禁止'},before.rule);
            inputs.rule=()=>rule.value;
        }
        if(key==='variant')inputs.fields=pairs(form,'空位',before.fields,fieldType);
        if(key==='term')inputs.forms=pairs(form,'词形',before.forms,(r,v)=>{const i=input(r,'表达',v);return ()=>i.value;});
        if(['link','variant','expression'].includes(key))inputs.when=pairs(form,'条件',before.when,condition);
        read=()=>{
            const change={id:id.value.trim(),op:op.value};
            if(!change.id)throw Error('请填写稳定 ID。');
            if(!pro)change.kind=key;
            if(group?.value)change.batch_group=group.value.trim();
            if(op.value==='upsert'){
                const record={...before};
                for(const [k,fn] of Object.entries(inputs)) {
                    const value=fn();
                    if(value===''||typeof value==='object'&&!Object.keys(value).length){
                        if(pro && k in before)record[k]=value;else delete record[k];
                    }else record[k]=value;
                }
                return {...record,...change};
            }
            return change;
        };
    }
    kind.onchange=op.onchange=render;render();
    const bar=row(main), pendingBox=el(main,'div');
    function list(){
        pendingBox.replaceChildren();
        for(const [index,item] of batch.changes.entries()){
            const r=row(pendingBox);detail(r,item,(item.kind||'术语')+' · '+item.id+' · '+item.op);
            button(r,'从本批移除',()=>{batch.changes.splice(index,1);batch.operation=crypto.randomUUID();list();});
        }
        if(batch.changes.length){
            const submit=button(pendingBox,pro?'核对本篇术语变更':'提交提案',async()=>{
                const result=await apiCall('propose',{changes:batch.changes,revision:batch.revision,operation_id:batch.operation});
                if(result.status==='cancelled')return message('已取消，未写入。');
                batches.delete(scope);
                if(pro){await page('browse');message(result.status==='unchanged'?'没有变化。':'本篇术语已更新。');}
                else{await page('review');message('提案已保存，等待应用 · '+result.proposal_id);}
            },true);
            submit.disabled=batch.revision!==revision;
            if(submit.disabled)message('本批基准已变，请移除旧条目后重新查询。',true);
        }
    }
    button(bar,'加入本批',async()=>{
        if(!batch.changes.length)batch.revision=revision;
        if(batch.revision!==revision)throw Error('本批版本已变，请先核对本批条目。');
        const change=read();
        if(batch.changes.some(x=>x.kind===change.kind&&x.id===change.id))throw Error('本批已有该条目。');
        batch.changes.push(change);batch.operation=crypto.randomUUID();
        await page('edit');message('已加入本批，尚未应用。');
    });
    if(!pro){
        const file=input(bar,'从 inbox 导入','','文件名.json');
        button(bar,'提交文件提案',async()=>{
            if(!file.value.trim())throw Error('请填写 inbox 内的文件名。');
            const result=await apiCall('propose',{changes_file:file.value.trim(),revision,operation_id:crypto.randomUUID()});
            await page('review');message('文件提案已保存 · '+result.proposal_id);
        });
    }
    list();
};

pages.review=async()=>{
    const lookup=row(main), by=select(lookup,'查询历史',{operation_id:'操作 ID',proposal_id:'提案 ID'}),operation=input(lookup,'编号');
    const receipt=el(main,'div');
    button(lookup,'查询结果',async()=>{
        const id=operation.value.trim();
        if(!id)throw Error('请填写操作 ID 或提案 ID。');
        receipt.replaceChildren();
        const result=await query({[by.value]:id});
        el(receipt,'p',({pending:'待应用',stale:'已过期',applied:'已应用'})[result.status]+' · '+result.revision);
        detail(receipt,result,'查看记录');
    });
    const items=await all({kind:'proposal'});
    if(!items.length)message('没有待应用的提案。');
    for(const item of items){
        const part=el(main,'section'),title=el(part,'strong',item.operation_id);
        el(part,'p',item.proposal_id);
        const box=row(part);
        if(item.status==='stale'){
            title.append(' · 已过期');
            el(part,'p','请重新查询并提交差量。'+(item.conflicts.length?'冲突条目：'+item.conflicts.join('、'):''));
            continue;
        }
        const groups=Object.entries(item.groups).map(([k,n])=>[k,check(box,k+' × '+n)]);
        const exclude=input(box,'排除条目 ID','','多个用逗号分隔');
        const bar=row(part),preview=el(part,'div');
        button(bar,'查看差异',async()=>{
            const q={proposal_id:item.proposal_id},changes=[];
            let cursor;
            do{
                const r=await query({...q,cursor});
                if(r.status!=='pending')return page('review');
                changes.push(...r.changes);cursor=r.cursor;
            }while(cursor);
            preview.replaceChildren();
            for(const c of changes)detail(preview,c,c.batch_group+' · '+c.kind+' · '+c.id);
        });
        button(bar,'仅为勾选组创建提案',async()=>{
            const included=groups.filter(([,c])=>c.checked).map(([k])=>k);
            const excluded=words(exclude.value);
            if(!included.length||(!excluded.length&&included.length===groups.length))throw Error('请勾选部分组或排除指定条目。');
            const sub=await apiCall('propose',{proposal_id:item.proposal_id,revision:item.revision,operation_id:crypto.randomUUID(),groups:included,exclude_ids:excluded});
            await page('review');message('已创建独立提案 · '+sub.proposal_id);
        });
        button(bar,'应用整批',async()=>{
            if(exclude.value.trim()||groups.some(([,c])=>!c.checked))throw Error('当前仅选中部分条目，请先创建独立提案。');
            const result=await apiCall('approve',{id:item.proposal_id});
            await page('review');
            message(result.status==='applied'?'变更已应用。':result.status==='stale'?'提案已过期，请重新查询。':'已取消，未应用。');
        },true);
    }
};
const transferKinds={...kinds,term:'论文术语'};
const transferRef=({kind,id})=>({kind,id});
const transferKey=item=>JSON.stringify([item.kind,item.id]);
const transferKind=kind=>Object.hasOwn(transferKinds,kind)?transferKinds[kind]:kind;
const transferLabel=item=>transferKind(item.kind)+' · '+item.id;
function transferName(item) {
    const data=item.term || item;
    return data.text || data.preferred || data.name || data.role ||
        (item.kind==='link' ? item.from_slot+' → '+item.to_slot : data.parent);
}
function transferPicker(parent,items,changed) {
    const chosen=new Set(items), groups=new Map(), slots=new Map(), sections=new Set();
    for (const item of items) {
        if (!groups.has(item.kind)) groups.set(item.kind,[]);
        groups.get(item.kind).push(item);
        if (item.kind==='slot') slots.set(item.id,item.section);
    }
    const rows=items.map(item=>{
        const chapters=[...new Set([item.section,slots.get(item.slot),slots.get(item.from_slot),slots.get(item.to_slot)].filter(Boolean))];
        for (const chapter of chapters) sections.add(chapter);
        return {item,chapters,title:transferName(item),search:JSON.stringify(item.term||item).toLowerCase()};
    });
    const filters=el(parent,'div','','row transfer-filters');
    const chapter=sections.size ? select(filters,'章节',{'':'全部章节',...Object.fromEntries([...sections].map(s=>[s,s]))},'') : null;
    const kind=groups.size>1 ? select(filters,'类型',{'':'全部类型',...Object.fromEntries([...groups.keys()].map(k=>[k,transferKind(k)]))}) : null;
    const keyword=input(filters,'关键词','','名称、内容或别名'), ids=input(filters,'指定 ID','','多个 ID 用逗号分隔');
    button(filters,'清除筛选',()=>{for(const field of [chapter,kind,keyword,ids])if(field)field.value='';filter();});
    const categories=el(parent,'div','','row transfer-groups'), controls=[];
    for (const [key,group] of groups) {
        const box=check(categories,transferKind(key)), count=el(box.parentElement,'small');
        box.onchange=()=>update(group,box.checked);
        controls.push({box,count,group});
    }
    const bar=row(parent);
    button(bar,'全选',()=>update(items,true));
    button(bar,'全部取消',()=>update(items,false));
    const only=button(bar,'仅选筛选结果',()=>{chosen.clear();update(matches.map(r=>r.item),true);});
    const total=el(bar,'strong'), list=el(parent,'div','','transfer-list');
    total.setAttribute('aria-live','polite');
    let matches;
    function update(group,on) {
        for(const item of group) on?chosen.add(item):chosen.delete(item);
        sync();changed(chosen.size);
    }
    function sync() {
        for(const {box,count,group} of controls) {
            const n=group.filter(item=>chosen.has(item)).length;
            box.checked=n===group.length;box.indeterminate=n>0 && !box.checked;
            count.textContent=n+' / '+group.length;
        }
        let hidden=chosen.size;
        for(const r of matches) {
            r.box.checked=chosen.has(r.item);
            if(r.box.checked)hidden--;
        }
        total.textContent='已选 '+chosen.size+' / '+items.length+' 条 · 匹配 '+matches.length+' 条'+(hidden?' · 另有 '+hidden+' 条已选但未显示':'');
        only.disabled=!matches.length;
    }
    function filter() {
        const query=keyword.value.trim().toLowerCase(), exact=new Set(words(ids.value));
        matches=rows.filter(({item,chapters,search})=>(!kind?.value || kind.value===item.kind)
            && (!chapter?.value || chapters.includes(chapter.value)) && (!query || search.includes(query))
            && (!exact.size || exact.has(item.id)));
        list.replaceChildren();
        if (!matches.length) el(list,'p','没有匹配的条目，请调整筛选条件。');
        for (const r of matches) {
            const line=el(list,'div','','transfer-item');
            r.box=check(line,r.title || r.item.id);
            el(r.box.parentElement,'small',[transferLabel(r.item),...r.chapters].join(' · '));
            r.box.onchange=()=>update([r.item],r.box.checked);
            detail(line,r.item);
        }
        sync();
    }
    if(chapter)chapter.onchange=filter;
    if(kind)kind.onchange=filter;
    keyword.oninput=ids.oninput=filter;
    filter();
    return ()=>items.filter(item=>chosen.has(item)).map(transferRef);
}

function transferDependencies(parent,dependencies) {
    if(!dependencies?.length)return;
    const box=el(parent,'details');
    el(box,'summary','自动补齐的依赖 · '+dependencies.length+' 条');
    for(const entry of dependencies)el(box,'div',transferLabel(entry));
}
function differenceText(value,other) {
    if(!value)return '无此条目';
    const data=value.term||value, previous=other?.term||other;
    const names={...labels,when:'条件',rule:'连接规则',forms:'词形',fields:'空位'};
    const keys=Object.keys({...data,...previous}).filter(k=>k!=='kind' && k!=='id').sort();
    const changed=previous?keys.filter(k=>JSON.stringify(data[k])!==JSON.stringify(previous[k])):[];
    return (changed.length?changed:keys).map(k=>{
        const shown=typeof data[k]==='string' && data[k] ? data[k] : JSON.stringify(data[k],null,2);
        return (names[k]||k)+'　'+(shown??'未设置');
    }).join('\n');
}
function transferDiff(parent,result,plan) {
    const {changes,dependencies,errors}=result;
    const labels=plan ? {conflict:'冲突',new:'新增',same:'相同'} :
        {conflict:'内容不同',only_before:'仅第一个文件',new:'仅第二个文件',same:'相同'};
    const counts=Object.entries(labels).map(([key,label])=>label+' '+changes.filter(c=>c.status===key).length);
    el(parent,'h2',counts.join(' · '));
    transferDependencies(parent,dependencies);
    for(const error of errors)el(parent,'p',error,'error');
    const bar=row(parent), list=el(parent,'div','','transfer-list');
    const show=select(bar,'显示条目',{'':'全部',different:'仅看差异',...labels},plan?.filter||'');
    if(plan && (changes.some(c=>c.status==='conflict') || plan.strategy!=='keep')) {
        const strategy=select(bar,'冲突处理',{keep:'全部保留本地',replace:'全部用文件覆盖',manual:'逐条选择'},plan.strategy);
        strategy.onchange=()=>run(()=>{
            plan.strategy=strategy.value;
            plan.replace.clear();plan.filter=plan.strategy==='manual'?'conflict':'';
            return plan.changed();
        });
    }
    function render() {
        list.replaceChildren();
        const visible=changes.filter(c=>!show.value || (show.value==='different'?c.status!=='same':c.status===show.value));
        if(!visible.length)el(list,'p','没有符合条件的条目。');
        for(const change of visible) {
            const conflict=change.status==='conflict';
            const item=el(list,'details',undefined,'transfer-change'+(conflict?' conflict':''));
            const title=transferName(change.after||change.before);
            el(item,'summary',[labels[change.status],title,transferLabel(change)].filter(Boolean).join(' · '));
            if(conflict && plan?.strategy==='manual') {
                item.open=true;
                const key=transferKey(change), choice=check(item,'用文件内容覆盖这条本地记录');
                choice.checked=plan.replace.has(key);
                choice.onchange=()=>run(()=>{
                    if(choice.checked)plan.replace.set(key,transferRef(change));else plan.replace.delete(key);
                    return plan.changed(list.scrollTop);
                });
            }
            const diff=el(item,'div','','transfer-diff');
            for(const [label,value,other] of [[plan?'当前库':'第一个文件',change.before,change.after],[plan?'导入文件':'第二个文件',change.after,change.before]]) {
                const col=el(diff,'div');
                el(col,'small',label);
                el(col,'pre',differenceText(value,other),'preview');
            }
        }
    }
    show.onchange=()=>{if(plan)plan.filter=show.value;render();};
    render();
    return list;
}

function transferSelection(parent,source,importing) {
    const {items,revision}=source;
    if(!items.length)return el(parent,'p',importing?'文件中没有可导入的条目。':'当前范围没有可导出的条目。');
    el(parent,'p','默认选中全部。筛选只改变列表显示，分类勾选对该类全部条目生效。需要的依赖会自动补齐。');
    const plan={strategy:'keep',replace:new Map(),changed:preview};
    function reset() {
        plan.strategy='keep';plan.replace.clear();plan.filter='';plan.apply=undefined;
        output.replaceChildren();
    }
    const selection=transferPicker(parent,items,count=>{
        action.disabled=!count;
        reset();
    });
    const bar=el(parent,'div','','row transfer-actions');
    const action=button(bar,importing?'预览导入':'导出已选条目',importing?preview:save,true);
    const output=el(parent,'section');
    async function save() {
        const result=await apiCall('export',{selection:selection(),revision});
        if(result.status==='cancelled')return message('已取消导出。');
        output.replaceChildren();
        el(output,'strong','已导出 '+result.count+' 条 · '+result.file);
        transferDependencies(output,result.dependencies);
        message('导出完成。');
    }
    async function preview(scrollTop) {
        if(plan.apply)plan.apply.disabled=true;
        const request={selection:selection(),strategy:plan.strategy==='replace'?'replace':'keep',replace:[...plan.replace.values()]};
        const result=await apiCall('preview',request);
        output.replaceChildren();
        const list=transferDiff(output,result,plan);
        const buttons=el(output,'div','','row transfer-actions');
        button(buttons,'重新预览',preview);
        const apply=button(buttons,'确认导入',async()=>{
            apply.disabled=true;
            const done=await apiCall('import',{...request,revision:result.revision});
            if(done.status==='cancelled')return message(done.proposal_id?'未应用，请在提案管理中核对 '+done.proposal_id:'已取消导入，重新预览后可再试。');
            reset();
            if(done.status==='unchanged')message('没有需要导入的变化。');
            else if(done.status==='applied'||done.status==='completed')message('已导入至'+scopes[scope]+'。新增 '+added+' 条，覆盖 '+replaced+' 条。');
            else throw Error('导入状态未知，请先核对当前资源。');
        },true);
        const hint=el(buttons,'small');
        const added=result.changes.filter(c=>c.status==='new').length;
        const replaced=request.strategy==='replace'?result.changes.filter(c=>c.status==='conflict').length:request.replace.length;
        apply.disabled=!!result.errors.length || !(added+replaced);
        hint.textContent=result.errors.length?'请先解决上述问题。':added+replaced?'将新增 '+added+' 条，覆盖 '+replaced+' 条。':'当前方案没有改动。';
        plan.apply=apply;
        if(scrollTop!==undefined)list.scrollTop=scrollTop;
        else output.scrollIntoView({block:'nearest'});
    }
}

let transferMode='export';
pages.transfer=async()=>{
    const panel=el(main,'div','','transfer'), modes=el(panel,'div','','row transfer-modes'), body=el(panel,'div');
    const controls={};
    for(const [name,label] of Object.entries({export:'导出资源',import:'导入文件',compare:'比较文件'})) {
        controls[name]=button(modes,label,()=>show(name));
    }
    async function show(name) {
        transferMode=name;
        for(const [key,b] of Object.entries(controls))b.setAttribute('aria-pressed',String(key===name));
        body.replaceChildren();
        if(name==='export') {
            el(body,'h2','从'+scopes[scope]+'导出');
            transferSelection(body,await apiCall('catalog'),false);
            return;
        }
        const importing=name==='import';
        el(body,'h2',importing?'导入到'+scopes[scope]:'比较两个资源文件');
        el(body,'p',importing?'先核对条目和差异，确认后才会写入。冲突默认保留本地内容。':'依次选择两个文件，按类型和 ID 比较。不会改动任何资源。');
        const bar=row(body), result=el(body,'div');
        button(bar,importing?'选择导入文件':'选择两个文件',async()=>{
            const data=await apiCall(importing?'loadImport':'compare');
            if(data.status==='cancelled')return message('已取消选择。');
            result.replaceChildren();
            if(importing) {
                el(result,'strong',data.file);
                transferSelection(result,data,true);
            } else {
                el(result,'strong','第一个文件 · '+data.file+'　第二个文件 · '+data.file2);
                transferDiff(result,data);
            }
        },true);
    }
    await show(transferMode);
};

pages.draft=async()=>{
    if(!project.root)throw Error('逐句起稿需要本地论文项目。');
    scope='personal';
    el(main,'p',project.location?'插入位置 · '+project.location:'只读预览。要保存待审候选，请先将光标放在已保存正文的段落边界，再打开此面板。');
    const top=row(main),profile=input(top,'结构类型','method_experiment'),picker=el(main,'div'),sequence=el(main,'div');
    const extra=el(main,'details');el(extra,'summary','条件、相邻句和已用句式');
    const range=row(extra), defined=input(range,'已定义变量','','逗号分隔'),used=input(range,'已用句式','','逗号分隔');
    const before=input(range,'前句位'),left=input(range,'前句式'),after=input(range,'后句位'),right=input(range,'后句式');
    const facts=pairs(extra,'条件',{},condition);
    const slots=[],form=el(main,'section'),results=el(main,'div');
    const selections=new Map();
    function reset(){form.replaceChildren();results.replaceChildren();}
    extra.oninput=reset;
    extra.onclick=e=>{if(e.target.tagName==='BUTTON')reset();};
    function showOrder(){
        sequence.replaceChildren();reset();
        const r=row(sequence);
        for(const [index,s] of slots.entries()) button(r,(index+1)+' · '+s+' ×',()=>{slots.splice(index,1);selections.delete(s);showOrder();});
        if(slots.length)button(r,'读取句位',()=>load({profile:profile.value,slots,facts:facts(),defined:words(defined.value),used:words(used.value),
            ...(before.value||left.value?{previous:{slot:before.value,variant:left.value}}:{}),
            ...(after.value||right.value?{next:{slot:after.value,variant:right.value}}:{})}),true);
    }
    async function catalog(){
        const entries=await all({kind:'slot',profile:profile.value});
        picker.replaceChildren();slots.length=0;selections.clear();showOrder();
        if(!entries.length)return message('该类型尚无句位，请先在建库与术语中提交并应用资源。');
        const r=row(picker);
        const slot=select(r,'按顺序添加句位',Object.fromEntries(entries.map(x=>[x.id,x.section+' · '+x.group+' · '+x.role+' ('+x.id+')'])));
        button(r,'添加句位',()=>{if(slots.includes(slot.value))throw Error('不能重复添加句位。');slots.push(slot.value);showOrder();});
    }
    button(top,'查询句位',catalog);
    profile.oninput=()=>{picker.replaceChildren();slots.length=0;showOrder();};
    async function load(draft){
        const {view,revision}=await apiCall('options',{draft});
        reset();
        el(form,'small','资源版本 · '+revision);
        detail(form,view.links,'可行的衔接与条件');
        const choices=[],adjusted=new Set();
        function changed(){results.replaceChildren();}
        for(const slot of view.slots){
            const part=el(form,'section'),r=row(part),fields=el(part,'div','','row');
            const variant=select(r,slot.role+' · '+slot.id,Object.fromEntries(slot.options.map(v=>[v.id,v.text+' ('+v.id+')'])));
            const previous=selections.get(slot.id);
            if(previous){
                if(slot.options.some(v=>v.id===previous.variant))variant.value=previous.variant;
                else adjusted.add(slot.id);
            }
            const locked={...draft.locked};
            if(Object.hasOwn(locked,slot.id)){
                delete locked[slot.id];
                button(r,'解锁句式',()=>load({...draft,locked}));
            }else button(r,'锁定当前句式',()=>load({...draft,locked:{...locked,[slot.id]:variant.value}}));
            for(const c of slot.collapsed||[])button(r,'展开 '+c.group+' · '+c.count,()=>load({...draft,expand:[...(draft.expand||[]),...c.expand]}));
            let reads;
            function render(){
                changed();fields.replaceChildren();reads={};
                const leaf=slot.options.find(v=>v.id===variant.value);
                const prior=selections.get(slot.id)?.fields;
                const values=new Map();
                selections.set(slot.id,{variant:variant.value,fields:values});
                detail(fields,leaf,'句式条件与定义');
                for(const [key,spec] of Object.entries(leaf.fields)){
                    const label=key+' · '+spec.type;
                    let field;
                    if(spec.type==='term'){
                        const opts={};
                        for(const t of view.terms){
                            const term={term:t.id};
                            if(spec.choices&&!spec.choices.includes(t.id))continue;
                            if(!spec.form||spec.form==='preferred'||t.forms?.[spec.form])
                                opts[JSON.stringify(term)]=(t.forms?.[spec.form]||t.preferred)+' · '+t.id;
                            if(!spec.form)for(const [form,text] of Object.entries(t.forms||{}))
                                opts[JSON.stringify({...term,form})]=text+' · '+t.id+' · '+form;
                            for(const e of t.expressions||[])if(!spec.form||spec.form===e.form)
                                opts[JSON.stringify({...term,expression:e.id})]=e.text+' · '+e.id;
                        }
                        field=select(fields,label,opts);
                        reads[key]=()=>{if(!field.value)throw Error('缺少匹配的术语或词形，请先维护资源。');return JSON.parse(field.value);};
                    }else{
                        field=spec.choices?select(fields,label,Object.fromEntries(spec.choices.map(c=>[c,c]))):input(fields,label);
                        reads[key]=()=>field.value;
                    }
                    const old=prior?.get(key);
                    if(old){
                        if(old.type===spec.type && (!field.options || Array.from(field.options).some(o=>o.value===old.value)))
                            field.value=old.value;
                        else adjusted.add(slot.id);
                    }
                    const remember=()=>values.set(key,{type:spec.type,value:field.value});
                    field.oninput=remember;
                    remember();
                }
            }
            variant.onchange=()=>{render();reportChanges();};render();
            choices.push(()=>({slot:slot.id,variant:variant.value,fills:Object.fromEntries(Object.entries(reads).map(([k,read])=>[k,read()]))}));
        }
        function reportChanges(){
            if(adjusted.size)message('先前的选择不再适用，请重新核对句位 '+[...adjusted].join('、')+'。');
            adjusted.clear();
        }
        reportChanges();
        form.oninput=changed;
        if(view.term_page)button(form,'更多术语 · '+view.term_page.remaining,()=>load({...draft,...view.term_page.next}));
        button(form,'预览段落',async()=>{
            changed();
            const result=await apiCall('render',{draft,revision,sentences:choices.map(fn=>fn())});
            el(results,'pre',result.text,'preview');
            for(const warning of result.warnings)el(results,'p',warning);
            if(project.location)button(results,'保存为待审候选',async()=>{
                const saved=await apiCall('submit');
                results.replaceChildren();message('已保存第 '+saved.id+' 项待审候选，未接收。请在论文评论中查看。');
            },true);
            results.scrollIntoView({block:'nearest'});
        },true);
    }
    await catalog();
};
run(async()=>{
    project=await apiCall('init');
    document.getElementById('project').textContent=project.root||'未打开本地论文 · 可维护个人资源库和预制资源发布源';
    await page(project.initialPage==='transfer'?'transfer':'browse');
});
