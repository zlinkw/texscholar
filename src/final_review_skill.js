'use strict';
// Read only the selected roots and their explicitly linked local sections.
// Paragraphs form a checklist; applicability is determined by the reviewer.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const digest=raw=>crypto.createHash('sha256').update(raw).digest('hex');
const slug=s=>s.toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu,'').replace(/\s+/g,'-');
async function inventory(selected) {
    const roots=[];for(const root of selected || []) roots.push(await fs.realpath(root));
    roots.sort();
    const rules=[],gaps=[];
    if(!roots.length) gaps.push('未选择实际生效的 SKILL 目录。');
    for(let index=0;index<roots.length;index++) {
        const root=roots[index],cache=new Map(),queue=[{name:'SKILL.md',anchor:''}],visited=new Set(),whole=new Set(),seen=new Set();
        async function read(name) {
            if(!name || path.posix.isAbsolute(name) || name==='..' || name.startsWith('../') || !name.toLowerCase().endsWith('.md'))return;
            if(cache.has(name))return cache.get(name);
            let file;
            try {file=await fs.realpath(path.join(root,...name.split('/')));} catch(error) {if(error.code==='ENOENT')return;throw error;}
            const rel=path.relative(root,file);
            if(!rel || rel==='..' || rel.startsWith('..'+path.sep) || path.isAbsolute(rel))return;
            const raw=await fs.readFile(file),value={lines:new TextDecoder('utf-8',{fatal:true}).decode(raw).split(/\r?\n/),version:digest(raw)};
            cache.set(name,value);return value;
        }
        while(queue.length) {
            const {name,anchor}=queue.shift(), key=name+'#'+anchor;
            if(visited.has(key) || anchor && whole.has(name))continue;
            visited.add(key);if(!anchor)whole.add(name);
            const file=await read(name);
            if(!file){gaps.push(`${root} 中缺少或不可读取 ${name}${anchor?'#'+anchor:''}。`);continue;}
            const headings=[];file.lines.forEach((line,i)=>{const m=/^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);if(m)headings.push({at:i,level:m[1].length,title:m[2],id:slug(m[2])});});
            let start=0,end=file.lines.length;
            if(anchor){const h=headings.find(x=>x.id===anchor);if(!h){gaps.push(`${name} 中缺少章节 #${anchor}。`);continue;}const next=headings.find(x=>x.at>h.at && x.level<=h.level);start=h.at+1;end=next?.at ?? file.lines.length;}
            let first,body=[],fence=false,front=name==='SKILL.md' && start===0 && file.lines[0]==='---';
            function flush(last) {
                if(first===undefined)return;
                const id=name+':'+first+':'+last;
                if(!seen.has(id)) {
                    seen.add(id);const heading=[...headings].reverse().find(h=>h.at<first);
                    rules.push({id:`skill:${encodeURIComponent(root)}:${name}#L${first+1}-L${last}`,kind:'skill',root:index,source:name,line:first+1,end_line:last,
                        text:body.join('\n'),scope:heading?.title || '适用性待判断',version:file.version});
                }
                first=undefined;body=[];
            }
            for(let i=start;i<end;i++) {
                const line=file.lines[i];
                if(front){if(i>0 && line==='---')front=false;continue;}
                if(/^\s*(```|~~~)/.test(line)){flush(i);fence=!fence;continue;}if(fence)continue;
                for(const match of line.matchAll(/\]\(([^)]+)\)/g)) {
                    const target=match[1].trim(),parts=target.split('#'),link=parts[0],section=parts[1] || '';
                    if(/^[a-z][a-z0-9+.-]*:/i.test(link) || path.posix.isAbsolute(link) || link.includes('\\')) {gaps.push(`外部来源：${name}:${i+1} → ${target}`);continue;}
                    if(link && !link.toLowerCase().endsWith('.md'))continue;
                    if(!link && !section)continue;
                    if(/first authorized writing|source-only checkout|project setup|backup or delivery|Tracked action/i.test(line) || /(?:^|\/)(?:project-comments|local-workflow-routes|submission|templates?|local-writing-setup|review-ui|review-backup|clean-source-review|review-precedents|paper-logic|motivation-figure)(?:\/|\.md)/i.test(link)) {
                        gaps.push(`条件来源未自动读取：${name}:${i+1} → ${target}；请判断当前审核是否适用。`);continue;
                    }
                    const next=link?path.posix.normalize(path.posix.join(path.posix.dirname(name),link)):name;
                    if(next==='..' || next.startsWith('../')){gaps.push(`根外来源：${name}:${i+1} → ${target}`);continue;}
                    queue.push({name:next,anchor:section});
                }
                if(/^\s*#{1,6}\s/.test(line) || !line.trim()){flush(i);continue;}
                if(/^\s*(?:[-*+]\s|\d+\.\s)/.test(line))flush(i);
                if(first===undefined)first=i;body.push(line);
            }
            flush(end);
        }
    }
    return {roots,rules,gaps:[...new Set(gaps)]};
}
module.exports={inventory};
