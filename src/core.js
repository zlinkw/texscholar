'use strict';
const cp = require('node:child_process');

function environment() {
    return require('./tools').environment();
}
function run(executable, args, cwd, input) {
    return new Promise((resolve, reject) => {
        const child = cp.spawn(executable, args, {cwd, env: environment(), windowsHide: true, shell: false});
        const stdout = [], stderr = [];
        let length = 0, settled = false;
        const timer = setTimeout(() => { child.kill(); reject(new Error('工具执行超时；未自动回退或重试。')); }, 120000);
        child.stdout.on('data', b => {
            length += b.length;
            if (length > 16 * 1024 * 1024) child.kill();
            stdout.push(b);
        });
        child.stderr.on('data', b => stderr.push(b));
        child.on('error', error => { clearTimeout(timer); settled = true; reject(error); });
        child.on('close', code => {
            clearTimeout(timer);
            if (settled) return;
            if (code !== 0) reject(new Error(Buffer.concat(stderr).toString('utf8').trim() || '工具退出码：' + code));
            else if (length > 16 * 1024 * 1024) reject(new Error('工具输出过大。'));
            else resolve(Buffer.concat(stdout));
        });
        child.stdin.on('error', () => {});
        child.stdin.end(input);
    });
}
function lines(text) { return text.split(/(?<=\n)/); }

function activeTex(text) {
    const verbatim = /\\begin\{(verbatim\*?|[BL]?Verbatim\*?|SaveVerbatim|lstlisting|minted|alltt|comment|filecontents\*?|luacode\*?|pycode|pythoncode)\}/;
    let literal;
    return text.split(/\r?\n/).map(line => {
        let code = '';
        for (let i = 0; i < line.length;) {
            if (literal) {
                const end = '\\end{' + literal + '}', at = line.indexOf(end, i);
                if (at < 0) break;
                i = at + end.length; literal = undefined; continue;
            }
            if (line[i] === '%') break;
            if (line[i] === '\\') {
                const begin = verbatim.exec(line.slice(i));
                if (begin && begin.index === 0) {literal = begin[1]; i += begin[0].length; continue;}
                const verb = /^\\verb\*?([^a-zA-Z\s])/.exec(line.slice(i));
                if (verb) {const end = line.indexOf(verb[1], i + verb[0].length); i = end < 0 ? line.length : end + 1; continue;}
                if (line[i + 1] === '%' || line[i + 1] === '\\') {code += '  '; i += 2; continue;}
            }
            code += line[i++];
        }
        return code;
    }).join('\n');
}

// Align original physical lines with unchanged formatter lines. Unique payloads
// anchor the order; equal prefixes/suffixes between anchors also cover repeated
// environment commands. Split, merged or edited payloads contribute no indent.
function indentationMatches(source, target) {
    const payloads = values => values.map(line => line.replace(/\r?\n$/, '').replace(/^[ \t]*/, ''));
    const a = payloads(source), b = payloads(target);
    const unique = values => {
        const result = new Map();
        values.forEach((value, i) => result.set(value, result.has(value) ? -1 : i));
        return result;
    };
    const original = unique(a), proposed = unique(b), candidates = [];
    a.forEach((value, i) => {
        const j = proposed.get(value);
        if (original.get(value) === i && j !== undefined && j >= 0) candidates.push([i, j]);
    });
    // Longest increasing subsequence keeps anchors monotone even when formatter
    // rewrites happen to reproduce another source payload out of order.
    const tails = [], previous = [];
    candidates.forEach((pair, i) => {
        let low = 0, high = tails.length;
        while (low < high) {
            const middle = (low + high) >>> 1;
            if (candidates[tails[middle]][1] < pair[1]) low = middle + 1;
            else high = middle;
        }
        previous[i] = low ? tails[low - 1] : -1;
        tails[low] = i;
    });
    const anchors = [];
    for (let i = tails.at(-1); i !== undefined && i >= 0; i = previous[i]) anchors.push(candidates[i]);
    anchors.reverse();
    anchors.unshift([-1, -1]);
    anchors.push([a.length, b.length]);
    const matches = new Map();
    for (let k = 1; k < anchors.length; k++) {
        const [endA, endB] = anchors[k];
        let i = anchors[k - 1][0] + 1, j = anchors[k - 1][1] + 1;
        while (i < endA && j < endB && a[i] === b[j]) matches.set(i++, j++);
        let lastA = endA - 1, lastB = endB - 1;
        while (lastA >= i && lastB >= j && a[lastA] === b[lastB]) matches.set(lastA--, lastB--);
        if (endA < a.length) matches.set(endA, endB);
    }
    return matches;
}

// Only borrow indentation from tex-fmt. Preserve all original non-leading
// characters, blank lines, line boundaries, comments and verbatim blocks.
function conservativeIndent(original, proposed) {
    if (/\\(?:catcode|obeyspaces|obeylines|ExplSyntaxOn|scantokens|endlinechar)\b/.test(activeTex(original))) {
        throw new Error('含空格或字符类别敏感命令，已停止自动格式化；请手动检查。');
    }
    const source = lines(original);
    const target = lines(proposed.replace(/\r\n/g, '\n'));
    const matches = indentationMatches(source, target);
    const verbatim = /\\begin\{(verbatim\*?|[BL]?Verbatim\*?|SaveVerbatim|lstlisting|minted|alltt|comment|filecontents\*?|luacode\*?|pycode|pythoncode)\}/;
    let literal = null;
    const output = source.map((line, i) => {
        const body = line.replace(/\r?\n$/, '');
        const end = line.slice(body.length);
        let begin;
        if (!literal) for (let j = 0; j < body.length;) {
            if (body[j] === '%') break;
            if (body[j] === '\\') {
                begin = verbatim.exec(body.slice(j));
                if (begin && begin.index === 0) break;
                begin = undefined;
                const verb = /^\\verb\*?([^a-zA-Z\s])/.exec(body.slice(j));
                if (verb) {const stop = body.indexOf(verb[1], j + verb[0].length); j = stop < 0 ? body.length : stop + 1; continue;}
                if (body[j + 1] === '%' || body[j + 1] === '\\') {j += 2; continue;}
            }
            j++;
        }
        if (literal || begin) {
            literal = literal || begin[1];
            if (body.includes('\\end{' + literal + '}')) literal = null;
            return line;
        }
        if (!body.trim() || /^\s*%/.test(body)) return line;
        const matched = matches.get(i);
        if (matched === undefined) return line;
        const proposedBody = target[matched].replace(/\r?\n$/, '');
        return proposedBody.match(/^[ \t]*/)[0] + body.replace(/^[ \t]*/, '') + end;
    }).join('');
    const after = lines(output);
    if (after.length !== source.length || source.some((s, i) => s.replace(/^[ \t]*/, '') !== after[i].replace(/^[ \t]*/, ''))) {
        throw new Error('仅缩进校验失败，未写入。');
    }
    return output;
}
async function formatText(text, formatter, cwd) {
    // tex-fmt treats openers in comments and inline verbatim as active. Mask
    // them only in its input; conservativeIndent always retains source text.
    const input = lines(text).map(line => {
        const mask = value => value.replace(/\\begin\{(verbatim\*?|[BL]?Verbatim\*?|SaveVerbatim|lstlisting|minted|alltt|comment|filecontents\*?|luacode\*?|pycode|pythoncode)\}/g, '\\example{$1}');
        let result = '', last = 0;
        for (let i = 0; i < line.length;) {
            if (line[i] === '%') return result + line.slice(last, i) + mask(line.slice(i));
            if (line[i] === '\\') {
                const verb = /^\\verb\*?([^a-zA-Z\s])/.exec(line.slice(i));
                if (verb) {const end = line.indexOf(verb[1], i + verb[0].length), stop = end < 0 ? line.length : end + 1;
                    result += line.slice(last, i) + mask(line.slice(i, stop)); last = stop; i = stop; continue;}
                if (line[i + 1] === '%' || line[i + 1] === '\\') {i += 2; continue;}
            }
            i++;
        }
        return result + line.slice(last);
    }).join('');
    const proposed = (await run(formatter, ['--stdin', '--nowrap', '--noconfig', '--tabsize', '2'], cwd, input)).toString('utf8');
    return conservativeIndent(text, proposed);
}
module.exports = {activeTex, conservativeIndent, formatText, environment};
