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
async function bibliographySources(file, aux, sources, workspace) {
    const root=path.resolve(workspace || path.dirname(file)),found=new Set(sources.filter(source=>/\.bib$/i.test(source)));
    const inside=p=>{const rel=path.relative(root,p);return rel && rel!=='..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel);};
    async function add(name,bases) {
        name=name.trim().replace(/^"|"$/g,'');
        if(!name || /[\\\\{}#$]/.test(name))return;
        if(!path.extname(name))name+='.bib';
        if(!/\.bib$/i.test(name))return;
        for(const base of bases){const candidate=path.resolve(base,name);if(!inside(candidate))continue;
            try {if((await fs.stat(candidate)).isFile())found.add(candidate);}catch(error){if(error.code!=='ENOENT')throw error;}}
    }
    const auxText=await fs.readFile(aux,'utf8');
    for(const match of auxText.matchAll(/\\bibdata\{([^{}]+)\}/g))for(const name of match[1].split(','))await add(name,[path.dirname(file),path.dirname(aux),root]);
    for(const source of sources.filter(item=>/\.tex$/i.test(item))){
        const text=require('./core').activeTex(await fs.readFile(source,'utf8'));
        for(const match of text.matchAll(/\\(?:bibliography|addbibresource)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g))
            for(const name of match[1].split(','))await add(name,[path.dirname(source),path.dirname(file),root]);
    }
    return {bibs:[...found].map(source=>path.relative(root,source).split(path.sep).join('/')),auxText};
}
async function unusedKeys(raw,aux,auxText) {
    // checkcites 2.8 can include inline BibTeX fields in a key and then miss its citation.
    const reported=raw.split(/\r?\n/).filter(line=>line.startsWith('=>')).map(line=>line.slice(2).trim());
    if (!reported.some(key=>key.includes(','))) return reported;
    const cited=new Set(), pending=new Map([[aux,auxText]]);
    for (const text of pending.values()) {
        for (const match of text.matchAll(/^\\citation\{([^{}]+)\}/gm))
            for (const key of match[1].split(',')) cited.add(key.trim());
        for (const match of text.matchAll(/^\\@input\{([^{}]+\.aux)\}/gm)) {
            const child=path.resolve(path.dirname(aux),match[1]);
            const relative=path.relative(path.dirname(aux),child);
            if (path.isAbsolute(relative) || relative.startsWith('..'+path.sep))
                throw new Error('无法核实编译目录外的引用记录：'+match[1]);
            if (!pending.has(child)) pending.set(child,await fs.readFile(child,'utf8'));
        }
    }
    if (cited.has('*')) return [];
    return [...new Set(reported.map(key=>key.split(',')[0].trim()).filter(key=>!cited.has(key)))];
}
async function openCitation(key, files, root) {
    if (!files.length) throw new Error('未找到编译记录或文档中明确指定的本地 BibTeX 来源；文献列表仍可查看。');
    const python=vscode.workspace.getConfiguration('localLatex').get('pythonPath','python');
    const result=JSON.parse(await run(python,['-B','-X','utf8',path.join(__dirname,'reference_context.py'),'--project',root,'--key',key,'--files',JSON.stringify(files)],root));
    if(!result.matches.length)throw new Error('所列本地文献来源中没有该键：'+key);
    const options=result.matches.map(item=>({label:item.file,description:item.text.split(/\r?\n/)[0] || key,item}));
    const chosen=options.length===1 ? options[0] : await vscode.window.showQuickPick(options,{title:'选择包含 '+key+' 的文献条目'});
    if(!chosen)return;
    const uri=vscode.Uri.file(path.join(root,chosen.item.file)),document=await vscode.workspace.openTextDocument(uri);
    if(document.isDirty)throw new Error('文献文件有未保存的编辑，请先保存后重新定位。');
    const text=document.getText(),offset=Array.from(text).slice(0,chosen.item.match_start).join('').length;
    if(text.slice(offset,offset+chosen.item.text.length)!==chosen.item.text)throw new Error('文献文件已变化，请重新检查引用。');
    const position=document.positionAt(offset),editor=await vscode.window.showTextDocument(document);
    editor.selection=new vscode.Selection(position,position);editor.revealRange(new vscode.Range(position,position),vscode.TextEditorRevealType.InCenter);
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
                try {info = await fs.stat(source);} catch (error) {if (error.code === 'ENOENT') throw new Error('编译依赖已不存在，请核对文件并重新编译：' + source); throw error;}
                if (info.mtimeMs > built.mtimeMs) throw new Error('编译依赖比 .aux 更新，请先重新编译：' + source);
            }
            const root=workspace || dir, {bibs,auxText}=await bibliographySources(file,aux,sources,workspace);
            for(const relative of bibs){const source=path.resolve(root,relative);
                if ((vscode.workspace.textDocuments || []).some(doc=>doc.uri.scheme==='file' && doc.isDirty && require('./tools').samePath(doc.uri.fsPath,source)))
                    throw new Error('文献来源有未保存的编辑，请先保存并重新编译：'+relative);
                if ((await fs.stat(source)).mtimeMs>built.mtimeMs)throw new Error('文献来源比 .aux 更新，请先重新编译：'+relative);
            }
            const raw = await run(vscode.workspace.getConfiguration('localLatex').get('checkcitesPath'), ['-u', aux], dir, [1]);
            if (!/^Unused references in your TeX document:\s*\d+/m.test(raw)) throw new Error(raw.trim() || 'checkcites 未返回有效报告，请检查编译产物和参考文献路径。');
            const unused = await unusedKeys(raw,aux,auxText);
            if (unused.length) {
                const key=await vscode.window.showQuickPick(unused, {placeHolder: '选择文献键以定位；取消可仅查看列表，不删除'});
                if(key) {
                    await openCitation(key,bibs,root);
                }
            }
            else vscode.window.showInformationMessage('checkcites 检查结束：未报告未引用文献；以最近编译快照为准，不代表文献真实性已核验。');
            return {status:'completed',unused};
        } catch (error) { vscode.window.showErrorMessage(error.message); return {status:'failed'}; }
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
        if (vscode.window.activeTextEditor?.document.uri.toString() !== uri.toString())
            await vscode.commands.executeCommand('latexVisualEditor.openSource', uri);
        if (vscode.window.activeTextEditor?.document.uri.toString() === uri.toString()) {
            return vscode.commands.executeCommand('localLatex.formatOnly');
        }
        return {status:'cancelled'};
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
