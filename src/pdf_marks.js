'use strict';
// Keep parsing (including large SyncTeX graphs) off the extension host.
const path = require('node:path');
const {parentPort, workerData} = require('node:worker_threads');

function fileKey(file, base) {
    const absolute = path.resolve(base, file.trim());
    return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
}

function rectangles(sync, ranges, base) {
    const byFile = new Map(), pages = {};
    for (const range of ranges) {
        const key = fileKey(range.file, base);
        if (!byFile.has(key)) byFile.set(key, {ranges:[],lines:new Map()});
        byFile.get(key).ranges.push(range);
    }
    // Workshop's synctex-js exposes the actual line elements inside every hbox.
    // A block's own line can be the end of a paragraph, not the text it contains.
    const tags = new Map();
    for (const [tag, input] of Object.entries(sync.files)) {
        const candidates = byFile.get(fileKey(input.path, base));
        if (candidates) tags.set(Number(tag), candidates);
    }
    const seen = new Set();
    for (const box of sync.hBlocks) {
        if (!(box.width > 0)) continue;
        const hits = new Set();
        for (const item of box.elements.length ? box.elements : [box]) {
            const file = tags.get(item.fileNumber);
            if (!file) continue;
            if (!file.lines.has(item.line))
                file.lines.set(item.line,file.ranges.filter(r=>r.start<=item.line && item.line<r.end));
            for (const range of file.lines.get(item.line)) {
                if (range.deleted || range.inserted || box.height > 0) hits.add(range);
            }
        }
        for (const range of hits) {
            if ((range.deleted || range.inserted) && seen.has(range.id)) continue;
            const first = !seen.has(range.id);
            seen.add(range.id);
            (pages[box.page] ||= []).push({id:range.id, first, deleted:!!range.deleted, inserted:!!range.inserted,
                x:box.left, y:box.bottom-box.height, w:box.width, h:box.height});
        }
    }
    return pages;
}

if (workerData?.texscholarMarks) {
    const raw = require('node:fs').readFileSync(workerData.sync);
    if (require('node:crypto').createHash('sha256').update(raw).digest('hex') !== workerData.digest)
        throw new Error('PDF 和 SyncTeX 版本不一致，已停止标注。');
    const {parseSyncTex} = require(workerData.parser);
    const decoded = require('node:zlib').gunzipSync(raw).toString('utf8').replace(/\r\n/g, '\n');
    parentPort.postMessage(rectangles(parseSyncTex(decoded), workerData.ranges, workerData.base));
}
module.exports = {rectangles};
