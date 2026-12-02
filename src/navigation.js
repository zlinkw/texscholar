'use strict';
const vscode = require('vscode');
const cp = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
function run(command, args, cwd, acceptedCodes = []) {
    return new Promise((resolve, reject) => {
        const env = require('./tools').environment();
        cp.execFile(command, args, {cwd, env, windowsHide: true, timeout: 240000, maxBuffer: 8 * 1024 * 1024},
            (error, stdout, stderr) => error && !acceptedCodes.includes(error.code) ? reject(new Error(stderr.trim() || stdout.trim() || error.message)) : resolve(stdout));
    });
}
async function citationSources(file, fls, workspace) {
    const root = workspace || path.dirname(file), found = new Set([path.resolve(file)]);
    const inside = p => {const rel = path.relative(root, p); return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);};
    let recorder;
    try {recorder = await fs.readFile(fls, 'utf8');} catch (error) {if (error.code !== 'ENOENT') throw error;}
    if (recorder !== undefined) {
        let cwd = path.dirname(file);
        for (const line of recorder.split(/\r?\n/)) {
            if (line.startsWith('PWD ')) cwd = line.slice(4);
            else if (line.startsWith('INPUT ')) {
                const p = path.resolve(cwd, line.slice(6));
                if (inside(p) && /\.(?:tex|bib)$/i.test(p)) found.add(p);
            }
        }
    } else {
        const queue = [path.resolve(file)];
        while (queue.length) {
            const current = queue.shift(), text = require('./core').activeTex(await fs.readFile(current, 'utf8'));
            for (const match of text.matchAll(/\\(?:input|include|subfile)\s*(?:\{([^{}]+)\}|([^\s{}%]+))/g)) {
                let name = (match[1] || match[2]).trim().replace(/^"|"$/g, '');
                if (/[\\{}#$]/.test(name)) continue;
                if (!path.extname(name)) name += '.tex';
                for (const base of [path.dirname(file), path.dirname(current)]) {
                    const p = path.resolve(base, name);
                    if (!inside(p) || found.has(p)) continue;
                    try {if (!(await fs.stat(p)).isFile()) continue;} catch (error) {if (error.code === 'ENOENT') continue; throw error;}
                    found.add(p); queue.push(p); break;
                }
            }
        }
    }
    return [...found];
}
function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.checkUnusedCitations', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!vscode.workspace.isTrusted || !editor || editor.document.uri.scheme !== 'file' || editor.document.languageId !== 'latex') return;
        try {
            if (!/^\s*\\documentclass(?:\[[^\]]*\])?\s*\{/m.test(editor.document.getText())) {
                throw new Error('请先打开实际的主文档，再检查未引用文献。');
            }
            const file = editor.document.uri.fsPath, dir = path.dirname(file), stem = path.basename(file, '.tex');
            const cfg = vscode.workspace.getConfiguration('latex-workshop', editor.document.uri);
            const workspace = vscode.workspace.getWorkspaceFolder(editor.document.uri)?.uri.fsPath;
            const replacements = {'%DIR%': dir, '%DOCFILE%': stem, '%DOC%': file.slice(0, -4), '%WORKSPACE_FOLDER%': workspace};
            const output = cfg.get('latex.outDir', '%DIR%').replace(/%[A-Z_]+%/g, key => replacements[key] ?? key);
            if (/%[A-Z_]+%/.test(output)) throw new Error('输出目录包含暂不支持的占位符，请先核对实际编译目录。');
            const aux = path.join(path.resolve(dir, output), stem + '.aux');
            await fs.access(aux).catch(() => {throw new Error('未找到编译生成的 .aux，请先保存并编译主文档。');});
            if (editor.document.isDirty) throw new Error('主文档尚未保存，请先保存并编译后再检查。');
            const stat = await fs.stat(file), built = await fs.stat(aux);
            if (stat.mtimeMs > built.mtimeMs) throw new Error('主文档比 .aux 更新，请先重新编译，避免检查旧引用。');
            const sources = await citationSources(file, path.join(path.dirname(aux), stem + '.fls'), workspace);
            for (const source of sources) {
                if ((vscode.workspace.textDocuments || []).some(doc => doc.uri.scheme === 'file' && doc.isDirty &&
                    (process.platform === 'win32' ? path.resolve(doc.uri.fsPath).toLowerCase() === source.toLowerCase() : path.resolve(doc.uri.fsPath) === source)))
                    throw new Error('编译依赖有未保存的编辑，请先保存并重新编译：' + source);
                let info;
                try {info = await fs.stat(source);} catch (error) {if (error.code === 'ENOENT') continue; throw error;}
                if (info.mtimeMs > built.mtimeMs) throw new Error('编译依赖比 .aux 更新，请先重新编译：' + source);
            }
            const raw = await run(vscode.workspace.getConfiguration('localLatex').get('checkcitesPath'), ['-u', aux], dir, [1]);
            if (!/^Unused references in your TeX document:\s*\d+/m.test(raw)) throw new Error(raw.trim() || 'checkcites 未返回有效报告，请检查编译产物和参考文献路径。');
            const unused = raw.split(/\r?\n/).filter(line => line.startsWith('=>')).map(line => line.slice(2).trim());
            if (unused.length) await vscode.window.showQuickPick(unused, {placeHolder: '编译快照中未引用的文献键（仅查看，不删除）'});
            else vscode.window.showInformationMessage('checkcites 检查结束：未报告未引用文献；以最近编译快照为准，不代表文献真实性已核验。');
        } catch (error) { vscode.window.showErrorMessage(error.message); }
    }));
    const currentTex = () => {
        const tab = vscode.window.tabGroups?.activeTabGroup.activeTab;
        const uri = tab?.input?.uri ?? vscode.window.activeTextEditor?.document.uri;
        return uri?.scheme === 'file' && uri.path.toLowerCase().endsWith('.tex') ? uri : undefined;
    };
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.toggleVisual', async () => {
        const uri = currentTex();
        if (uri) await vscode.commands.executeCommand('latexVisualEditor.toggle', uri);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.formatFromVisual', async () => {
        const uri = currentTex();
        if (!uri || !vscode.workspace.isTrusted) return;
        await vscode.commands.executeCommand('latexVisualEditor.openSource', uri);
        if (vscode.window.activeTextEditor?.document.uri.toString() === uri.toString()) {
            await vscode.commands.executeCommand('localLatex.formatOnly');
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.foldReviewComments', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.languageId !== 'latex') return;
        const starts = [];
        for (let i = 0; i < editor.document.lineCount; i++) {
            if (/^\s*%\s*(?:region\b|CODEX-(?:RULES|FILE-ROLES|REVIEW-STATE|WRITING-PROFILE|PARAGRAPH-PLAN|REVIEW-PREAMBLE)-BEGIN\b)/.test(editor.document.lineAt(i).text)) starts.push(i);
        }
        if (starts.length) await vscode.commands.executeCommand('editor.fold', {selectionLines: starts});
    }));
    context.subscriptions.push(vscode.languages.registerFoldingRangeProvider({language: 'latex', scheme: 'file'}, {
        provideFoldingRanges(document) {
            const ranges = [], stack = [];
            for (let i = 0; i < document.lineCount; i++) {
                const text = document.lineAt(i).text;
                const start = text.match(/^\s*%\s*(CODEX-(?:RULES|FILE-ROLES|REVIEW-STATE|WRITING-PROFILE|PARAGRAPH-PLAN|REVIEW-PREAMBLE))-BEGIN\b/);
                if (start) stack.push({tag: start[1], line: i});
                const end = text.match(/^\s*%\s*(CODEX-(?:RULES|FILE-ROLES|REVIEW-STATE|WRITING-PROFILE|PARAGRAPH-PLAN|REVIEW-PREAMBLE))-END\b/);
                if (end && stack.length && stack[stack.length - 1].tag === end[1]) {
                    const begin = stack.pop();
                    if (i > begin.line) ranges.push(new vscode.FoldingRange(begin.line, i, vscode.FoldingRangeKind.Comment));
                }
            }
            return ranges;
        }
    }));
}
module.exports = {activate};
