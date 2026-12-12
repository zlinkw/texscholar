'use strict';

// PDF.js text items belong to the open document. Keep only the matches while
// scanning missing SyncTeX targets so the viewer need not cache the paper twice.
async function textMarks(document, quotes, current, targets) {
    const normalize=s=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
    const wanted=Object.entries(targets).map(([id,pages])=>[id,normalize(quotes[id]),pages]).filter(([,q])=>q);
    const unique=new Map();
    for (let page=1;page<=document.numPages && wanted.length;page++) {
        if (!current()) return;
        const requested=wanted.filter(([id,,pages])=>unique.get(id)!==null && (!pages.length || pages.includes(page)));
        if (!requested.length) continue;
        const pdfPage=await document.getPage(page);
        const {items}=await pdfPage.getTextContent();
        if (!current()) return;
        const runs=[];
        let text='';
        for (const item of items) {
            if (!item.str) continue;
            const part=normalize(item.str);
            if (part) {
                if (text) text+=' ';
                runs.push({start:text.length,item});
                text+=part;
            }
        }
        for (const [id,quote] of requested) {
            const at=text.indexOf(quote);
            if (at<0) continue;
            if (unique.has(id) || text.indexOf(quote,at+1)>=0 ||
                /[\p{L}\p{N}]/u.test(text[at-1]||'') || /[\p{L}\p{N}]/u.test(text[at+quote.length]||'')) {
                unique.set(id,null);
                continue;
            }
            const {item}=runs.findLast(r=>r.start<=at);
            unique.set(id,{id,page,x:item.transform[4],y:pdfPage.view[3]-item.transform[5]-item.height});
        }
    }
    return [...unique.values()].filter(Boolean);
}

if (typeof module!=='undefined') module.exports={textMarks};
else globalThis.TeXScholarTextMarks=textMarks;
