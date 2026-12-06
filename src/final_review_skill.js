'use strict';
// Only the selected roots, their SKILL.md entries and explicitly linked local
// Markdown sections are read. Each paragraph is a review item, not a claim.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const digest=raw=>crypto.createHash('sha256').update(raw).digest('hex');
const slug=s=>s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu,'').replace(/\s+/g,'-');
async function inventory(selected) {
    const roots=[];for(const root of selected || []) roots.push(await fs.realpath(root));
    roots.sort();
    const rules=[],gaps=[];
    if(!roots.length) gaps.push('未选择实际生效的 SKILL 目录。');
    for(let index=0;index<roots.length;index++) {
        const root=roots[index],cache=new Map(),targets=new Map();
        async function read(name) {
            if(typeof name!=='string' || !name || path.isAbsolute(name) || name.split(/[\\/]/).includes('..') || !name.toLowerCase().endsWith('.md')) return;
            if(cache.has(name))return cache.get(name);
            let file;
            try {file=await fs.realpath(path.join(root,name));} catch(error) {if(error.code==='ENOENT')return;throw error;}
            const rel=path.relative(root,file);
            if(!rel || rel==='..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel))return;
            const raw=await fs.readFile(file),value={lines:new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/),version:digest(raw)};
            cache.set(name,value);return value;
        }
        const entry=await read('SKILL.md');
        if(!entry) {gaps.push(`所选目录 ${root} 缺少可读取的 SKILL.md。`);continue;}
        targets.set('SKILL.md',null);
        for(const line of entry.lines) for(const match of line.matchAll(/\]\(([^)]+)\)/g)) {
            const target=match[1].trim(),parts=target.split('#'),name=parts[0];
            if(!name.toLowerCase().endsWith('.md'))continue;
            if(/first authorized writing|source-only checkout|project setup|backup or delivery|Tracked action/i.test(line)) {
                gaps.push(`条件来源未自动读取：${target}；请判断当前审核是否适用。`);continue;
            }
            if(/^[a-z][a-z0-9+.-]*:/i.test(name) || path.isAbsolute(name) || name.split(/[\\/]/).includes('..')) {gaps.push(`外部来源：${target}`);continue;}
            if(!targets.has(name)) targets.set(name,new Set());
            if(!parts[1])targets.set(name,null);else if(targets.get(name))targets.get(name).add(parts[1]);
        }
        for(const [name,anchors] of targets) {
            const file=await read(name);
            if(!file) {gaps.push(`${root} 中缺少 ${name}。`);continue;}
            const headings=[];file.lines.forEach((line,i)=>{const m=/^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);if(m)headings.push({at:i,level:m[1].length,title:m[2],id:slug(m[2])});});
            let ranges;
            if(anchors===null)ranges=[[0,file.lines.length]];
            else {ranges=[];for(const anchor of anchors){const h=headings.find(x=>x.id===anchor);if(!h){gaps.push(`${name} 中缺少章节 #${anchor}。`);continue;}const next=headings.find(x=>x.at>h.at && x.level<=h.level);ranges.push([h.at+1,next?.at ?? file.lines.length]);}}
            const seen=new Set();
            for(const [start,end] of ranges) {
                let first,body=[],fence=false,front=name==='SKILL.md' && start===0 && file.lines[0]==='---';
                function flush(last) {
                    if(first===undefined)return;
                    const key=first+':'+last;if(!seen.has(key)) {
                        seen.add(key);const heading=[...headings].reverse().find(h=>h.at<first);
                        rules.push({id:`skill:${encodeURIComponent(root)}:${name}#L${first+1}-L${last}`,kind:'skill',root:index,source:name,line:first+1,end_line:last,
                            text:body.join('\n'),scope:heading?.title || '适用性待判断',version:file.version});
                    } first=undefined;body=[];
                }
                for(let i=start;i<end;i++) {
                    const line=file.lines[i];
                    if(front){if(i>0 && line==='---')front=false;continue;}
                    if(/^\s*(```|~~~)/.test(line)){flush(i);fence=!fence;continue;}if(fence)continue;
                    if(name!=='SKILL.md') for(const match of line.matchAll(/\]\(([^)]+\.md(?:#[^)]*)?)\)/g))
                        gaps.push(`未展开的引用：${name}:${i+1} → ${match[1]}；请判断适用性并核对。`);
                    if(/^\s*#{1,6}\s/.test(line) || !line.trim()){flush(i);continue;}
                    if(/^\s*(?:[-*+]\s|\d+\.\s)/.test(line))flush(i);
                    if(first===undefined)first=i;body.push(line);
                }
                flush(end);
            }
        }
    }
    return {roots,rules,gaps:[...new Set(gaps)]};
}
module.exports={inventory};
