'use strict';
// UI-only positions. The embedded machine ledger is never manuscript content.
function view(text) {
    const starts = [...text.matchAll(/^% CODEX-REVIEW-STATE-BEGIN\r?$/gm)];
    const ends = [...text.matchAll(/^% CODEX-REVIEW-STATE-END\r?$(?:\n)?/gm)];
    if (!starts.length && !ends.length) return {text, body: text};
    if (starts.length !== 1 || ends.length !== 1 || ends[0].index < starts[0].index) return;
    const start = starts[0].index, end = ends[0].index + ends[0][0].length;
    return {text, start, end, body: text.slice(0, start) + text.slice(end)};
}
// Backend offsets count Unicode code points. Scan without allocating a copy of
// the entire manuscript for every card and decoration.
function nativeOffset(text, codepoints) {
    let at = 0;
    for (let count = 0; count < codepoints && at < text.length; count++) at += text.codePointAt(at) > 0xffff ? 2 : 1;
    return at;
}
function codePointOffset(text, offset) {
    let count = 0;
    for (let at = 0; at < offset; count++) at += text.codePointAt(at) > 0xffff ? 2 : 1;
    return count;
}
function mapRange(start, end, changes) {
    let before = 0, inside = 0, whole;
    for (const change of changes) {
        const a = change.rangeOffset, b = a + change.rangeLength, delta = change.text.length - change.rangeLength;
        if (b <= start && !(a === b && a === start)) {before += delta; continue;}
        if (a >= end && !(start === end && a === start)) continue;
        if (start === end && a === b && a === start) {inside += change.text.length; continue;}
        if (a === start && b === end && start !== end) {whole = change; continue;}
        if (a < start || b > end) return;
        inside += delta;
    }
    const mappedStart = start + before;
    return {start: mappedStart, end: mappedStart + (whole ? whole.text.length : end - start + inside)};
}
// Keep only the current editor text and transformed ranges, never an edit log.
function trackChanges(tracker, text, changes) {
    let replay = tracker.text;
    for (const change of [...changes].sort((a,b)=>b.rangeOffset-a.rangeOffset))
        replay = replay.slice(0,change.rangeOffset) + change.text + replay.slice(change.rangeOffset+change.rangeLength);
    if (replay !== text) return;
    return {...tracker, text, blocks:Object.fromEntries(Object.entries(tracker.blocks).map(([id,span])=>
        [id, span ? mapRange(span.start,span.end,changes) || null : null]))};
}
function locateDisplay(data, current, previous = view(data.source.text)) {
    if (!current || !previous) return;
    const a = nativeOffset(previous.text, data.source.start), b = nativeOffset(previous.text, data.source.end);
    if (previous.start !== undefined && (a === b ? a >= previous.start && a < previous.end : a < previous.end && b > previous.start)) return;
    const logical = offset => previous.start !== undefined && offset >= previous.end ? offset - (previous.end - previous.start) : offset;
    let start = logical(a), end = logical(b);
    const excerpt = data[data.source.side];
    if (previous.body.slice(start, end) !== excerpt) return;
    if (previous.body !== current.body) {
        const left = previous.body.slice(Math.max(0, start - 120), start), right = previous.body.slice(end, end + 120);
        const matches = [];
        for (let at = 0; at <= current.body.length;) {
            const hit = excerpt ? current.body.indexOf(excerpt, at) : at;
            if (hit < 0) break;
            if (current.body.slice(Math.max(0, hit - left.length), hit) === left && current.body.slice(hit + excerpt.length, hit + excerpt.length + right.length) === right) matches.push(hit);
            at = hit + 1;
        }
        if (matches.length !== 1) return;
        start = matches[0]; end = start + excerpt.length;
    }
    const raw = (offset, endOfRange) => current.start !== undefined && (offset > current.start || offset === current.start && !endOfRange) ? offset + current.end - current.start : offset;
    const result = {start: raw(start, false), end: raw(end, start !== end)};
    if (current.start !== undefined && (result.start === result.end ? result.start >= current.start && result.start < current.end : result.start < current.end && result.end > current.start)) return;
    return result;
}
function blockRange(text, start, end, kind) {
    if (start === end && kind !== 'slot') throw new Error('请先选择要审核的完整行。');
    // A selection ending at the last visible character covers that line's EOL.
    if (start !== end && text[end - 1] !== '\n') {
        if (text.startsWith('\r\n', end)) end += 2;
        else if (text[end] === '\n') end++;
    }
    const boundary = offset => offset === 0 || offset === text.length || text[offset - 1] === '\n';
    if (!boundary(start) || !boundary(end))
        throw new Error(start === end ? '请把插入点放在行首或文件末尾。' : '请从行首选到行尾，或选到下一行行首。');
    return {start: codePointOffset(text, start), end: codePointOffset(text, end)};
}
module.exports = {view, locateDisplay, nativeOffset, codePointOffset, mapRange, trackChanges, blockRange};
