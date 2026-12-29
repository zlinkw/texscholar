'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const client=require('node:fs').readFileSync(require.resolve('./writing_panel_client'),'utf8');

// Run the real client, including its message IDs, scope switches and event handlers.
class Element {
    constructor(tag){this.tag=tag;this.children=[];this.value='';this.text='';}
    set textContent(text){this.text=String(text);this.children=[];}
    get textContent(){return this.text+this.children.map(node=>node.textContent).join('');}
    append(node){
        if(typeof node==='string')this.text+=node;
        else {node.parentElement=this;this.children.push(node);}
    }
    replaceChildren(){this.textContent='';}
    setAttribute(k,v){this[k]=v;}
    scrollIntoView(){}
    all(){return [this,...this.children.flatMap(node=>node.all())];}
}
async function panel(respond) {
    const nodes=Object.fromEntries(['main','nav','status','project'].map(tag=>[tag,new Element(tag)]));
    const calls=[];
    let receive;
    const api={postMessage(raw){
        const m=structuredClone(raw);
        calls.push(m);
        const result=m.action==='init'?{initialPage:'transfer',root:'fixture'}:respond(m);
        receive({data:{id:m.idNumber,result}});
    }};
    require('node:vm').runInNewContext(client,{acquireVsCodeApi:()=>api,
        window:{addEventListener:(_,fn)=>{receive=fn;}},
        document:{querySelector:k=>nodes[k],getElementById:k=>nodes[k],createElement:tag=>new Element(tag)}});
    await new Promise(setImmediate);
    const all=()=>[...nodes.nav.all(),...nodes.main.all()];
    function button(label) {
        const found=all().find(n=>n.tag==='button'&&n.text===label);
        assert(found,label+' · '+nodes.status.textContent);return found;
    }
    function field(label) {
        const found=all().find(n=>(n.tag==='input'||n.tag==='select')&&n.parentElement.text===label);
        assert(found,label+' · '+nodes.status.textContent);return found;
    }
    return {calls,button,field,...nodes,all,
        click(label){const b=button(label);assert(!b.disabled,label+' · '+nodes.status.textContent);return b.onclick();},
        change(label,value){
            const f=field(label);
            if(f.type==='checkbox')f.checked=value;else f.value=value;
            return (f.onchange || f.oninput)();
        }};
}
const slot={kind:'slot',id:'common',section:'方法',role:'说明采样方式'};
const variant={kind:'variant',id:'common',slot:slot.id,text:'Samples were collected.'};
const concept={kind:'concept',id:'sample',preferred:'Sample',aliases:['样本']};
const items=[slot,variant,concept];
const ref=({kind,id})=>({kind,id});
const changes=[{...ref(slot),status:'conflict',before:{...slot,role:'旧说明'},after:slot},
    {...ref(variant),status:'same',before:variant,after:variant}];

test('export filters by linked section, type, keyword and ID and keeps a scope-specific revision',async()=>{
    const p=await panel(m=>m.action==='catalog'?{items,revision:'v-'+m.scope}:
        {file:'资源.json',count:2,dependencies:[ref(slot)]});
    assert.equal(p.button('导入与导出')['aria-pressed'],'true');
    assert.deepEqual(p.calls.map(m=>m.action),['init','catalog']);
    await p.change('作用范围','source');
    await p.click('全部取消');
    assert(p.button('导出已选条目').disabled);
    p.change('句式',true);
    assert(p.field(variant.text).checked && !p.field(slot.role).checked);
    await p.click('全选');
    p.change('章节','方法');
    assert.equal(p.all().filter(n=>n.className==='transfer-item').length,2);
    p.change('类型','variant');
    p.change('关键词','COLLECTED');
    p.change('指定 ID','wrong,common');
    assert.match(p.main.textContent,/匹配 1 条/);
    await p.click('仅选筛选结果');
    await p.click('清除筛选');
    assert(p.field(variant.text).checked && !p.field(slot.role).checked);
    await p.click('导出已选条目');
    const request=p.calls.at(-1);
    assert.deepEqual(request.selection,[ref(variant)]);
    assert.equal(request.revision,'v-source');
    assert.equal(request.scope,'source');
    assert.match(p.main.textContent,/资源.json/);
    assert.match(p.main.textContent,/自动补齐的依赖 · 1 条/);
});

test('partial import keeps conflicts by default and imports only the reviewed replacements',async()=>{
    const p=await panel(m=>{
        if(m.action==='catalog'||m.action==='loadImport')return {items,file:'条目.json'};
        if(m.action==='import')return {status:'applied'};
        return {revision:'r1',changes,dependencies:[ref(slot)],errors:m.strategy==='replace'?['有未满足的依赖']:[]};
    });
    await p.click('导入文件');
    await p.click('选择导入文件');
    await p.change(slot.role,false);
    await p.change(concept.preferred,false);
    await p.click('预览导入');
    assert.deepEqual(p.calls.at(-1).selection,[ref(variant)]);
    assert.equal(p.calls.at(-1).strategy,'keep');
    assert(p.button('确认导入').disabled);
    assert.match(p.main.textContent,/旧说明/);
    await p.change('冲突处理','replace');
    assert.match(p.main.textContent,/有未满足的依赖/);
    assert(p.button('确认导入').disabled);
    await p.change('冲突处理','manual');
    await p.change('用文件内容覆盖这条本地记录',true);
    const preview=p.calls.at(-1);
    assert.deepEqual(preview.replace,[ref(slot)]);
    await p.click('确认导入');
    const apply=p.calls.at(-1);
    assert.deepEqual(apply,{...preview,idNumber:apply.idNumber,action:'import',revision:'r1'});
    assert.match(p.status.textContent,/已导入.*覆盖 1 条/);
    await p.click('预览导入');
    assert.deepEqual(p.calls.at(-1).replace,[],'previous conflict choices cannot carry over to another import');
    assert(p.button('确认导入').disabled);
});

test('project terms are searchable, selection changes invalidate preview and comparison is read only',async()=>{
    const term={kind:'term',id:'key',term:{preferred:'Category',forms:{plural:'categories'}}};
    const p=await panel(m=>{
        if(m.action==='catalog'||m.action==='loadImport')return {items:[term],file:'terms.json'};
        const after={...ref(term),status:'new',before:null,after:term};
        return {file:'one.json',file2:'two.json',revision:'r2',dependencies:[],errors:[],changes:m.action==='compare'?
            [after,{...ref(term),id:'old',status:'only_before',before:term,after:null}]:[after]};
    });
    await p.change('作用范围','project');
    await p.click('导入文件');
    await p.click('选择导入文件');
    p.change('关键词','categories');
    assert(p.field('Category').checked);
    await p.click('预览导入');
    assert(!p.button('确认导入').disabled);
    p.change('Category',false);
    assert(!p.main.textContent.includes('确认导入'));
    assert(p.button('预览导入').disabled);
    await p.click('比较文件');
    await p.click('选择两个文件');
    assert.equal(p.calls.at(-1).scope,'project');
    assert.match(p.main.textContent,/one.json.*two.json/);
    assert.match(p.main.textContent,/仅第一个文件 1/);
    assert.match(p.main.textContent,/仅第二个文件 1/);
    assert(!p.main.textContent.includes('确认导入'));
    assert(!p.calls.some(m=>m.action==='import'));
});

test('cancelling a file dialog never initiates an export or import in another scope',async()=>{
    const p=await panel(m=>m.action==='catalog'?{items,revision:'v1'}:{status:'cancelled'});
    await p.click('导出已选条目');
    assert.match(p.status.textContent,/已取消导出/);
    await p.click('导入文件');
    await p.click('选择导入文件');
    assert(!p.main.textContent.includes('预览导入'));
    await p.click('比较文件');
    await p.click('选择两个文件');
    assert.match(p.status.textContent,/已取消选择/);
    assert.deepEqual(p.calls.map(m=>m.action),['init','catalog','export','loadImport','compare']);
});
