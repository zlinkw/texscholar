'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
function notifyProblem(vscode, reason) {
    return vscode.window.showWarningMessage('原始审稿问题关联有问题：' + reason, '一键复制给 AI', '查看规则').then(async choice => {
        const guide = path.join(__dirname, 'question-linking-guide.md');
        if (choice === '一键复制给 AI') await vscode.env.clipboard.writeText(await fs.readFile(guide, 'utf8'));
        else if (choice === '查看规则') await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(guide));
    });
}
function validateTarget(repo, question) {
    if (!question || !['id', 'file', 'quote'].every(k => typeof question[k] === 'string' && question[k].trim()))
        throw new Error('没有完整的原始审稿意见关联；不能按编号猜测。');
    const target = path.resolve(repo, question.file), relative = path.relative(repo, target);
    if (path.isAbsolute(question.file) || relative === '..' || relative.startsWith('..' + path.sep)) throw new Error('问题源文件必须位于当前论文项目内。');
    return target;
}
async function jump(vscode, repo, question) {
    const target = validateTarget(repo, question), real = await fs.realpath(target), root = await fs.realpath(repo);
    const relative = path.relative(root, real);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('原始问题文件链接越出当前论文项目。');
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
    const text = doc.getText();
    // Link metadata repeats excerpts; search original prose, not that metadata,
    // while retaining the real document offsets for the editor selection.
    const excluded = [...text.matchAll(/^% CODEX-REVIEW-STATE-BEGIN\r?\n[\s\S]*?^% CODEX-REVIEW-STATE-END(?:\r?\n|$)|^[ \t]*%[ \t]*CODEX-QUESTION[^\r\n]*/gm)]
        .map(match => [match.index, match.index + match[0].length]);
    const hits = [];
    for (let at = text.indexOf(question.quote); at >= 0; at = text.indexOf(question.quote, at + 1)) {
        if (!excluded.some(([a, b]) => at < b && at + question.quote.length > a)) hits.push(at);
    }
    const editor = await vscode.window.showTextDocument(doc, {preview: false});
    if (hits.length !== 1) {
        notifyProblem(vscode, '问题原文已变化或不唯一，已打开源文件但没有猜测定位。').catch(error => vscode.window.showErrorMessage(error.message));
        return {status:'source_opened_without_selection',file:path.relative(repo,target).split(path.sep).join('/'),matches:hits.length};
    }
    const [start] = hits;
    editor.selection = new vscode.Selection(doc.positionAt(start), doc.positionAt(start + question.quote.length));
    editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    return {status:'located',file:path.relative(repo,target).split(path.sep).join('/'),start,end:start+question.quote.length};
}
async function jumpEvidence(vscode, repo, item) {
    const relative=item.file;
    if (typeof relative!=='string' || !relative || path.posix.isAbsolute(relative) || /[\\:\0\r\n]/.test(relative) || relative.split('/').some(part=>!part || part==='.' || part==='..' || ['.git','.codex-review','.latex-build','node_modules','clean_dir'].includes(part.toLowerCase())) || !/\.(?:tex|bib|sty|cls|md|txt|csv|json|log)$/i.test(relative)) throw new Error('证据文件路径无效。');
    const root=await fs.realpath(repo), target=path.join(root,...relative.split('/'));
    let current=root;
    for (const part of relative.split('/')) {current=path.join(current,part);const info=await fs.lstat(current);if(info.isSymbolicLink()) throw new Error('证据来源不能经过链接。');}
    const real=await fs.realpath(target), sub=path.relative(root,real);
    if (path.isAbsolute(sub) || sub==='..' || sub.startsWith('..'+path.sep)) throw new Error('证据来源不在当前项目内。');
    const raw=await fs.readFile(target), revision=crypto.createHash('sha256').update(raw).digest('hex');
    if (revision!==item.source_revision) throw new Error('证据来源已变化，请重新核对，未猜测位置。');
    const doc=await vscode.workspace.openTextDocument(vscode.Uri.file(target));
    if (doc.isDirty) throw new Error('证据文件有未保存编辑，请先保存并重新核对。');
    const text=doc.getText(), points=Array.from(text), start=points.slice(0,item.start).join('').length, end=points.slice(0,item.end).join('').length;
    if (!Number.isInteger(item.start) || !Number.isInteger(item.end) || item.start<0 || item.end<=item.start || text.slice(start,end)!==item.quote || !(await fs.readFile(target)).equals(raw)) throw new Error('证据选区已变化，请重新核对，未猜测位置。');
    const version=doc.version, editor=await vscode.window.showTextDocument(doc,{preview:false});
    if (doc.isDirty || doc.version!==version || !(await fs.readFile(target)).equals(raw)) throw new Error('证据来源已变化，请重新核对，未猜测位置。');
    editor.selection=new vscode.Selection(doc.positionAt(start),doc.positionAt(end));editor.revealRange(editor.selection,vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}
async function chooseQuestionAndJump(vscode) {
    if (!vscode.workspace.isTrusted) throw new Error('请先信任本地论文工作区。');
    const folders=(vscode.workspace.workspaceFolders||[]).filter(folder=>folder.uri.scheme==='file');
    const folder=folders.length===1?folders[0]:await vscode.window.showWorkspaceFolderPick({placeHolder:'选择要跳转原始审稿意见的论文项目'});
    if(!folder)return;
    const repo=await fs.realpath(folder.uri.fsPath);
    const stateFile=path.join(repo,'.codex-review','state.json');
    const stateDirectory=path.dirname(stateFile),directoryInfo=await fs.lstat(stateDirectory);
    if(!directoryInfo.isDirectory()||directoryInfo.isSymbolicLink())throw new Error('外置审核目录不是项目内普通目录。');
    const info=await fs.lstat(stateFile);
    if(!info.isFile()||info.isSymbolicLink())throw new Error('外置审核状态不是项目内普通文件。');
    const realState=await fs.realpath(stateFile),relative=path.relative(repo,realState);
    if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))throw new Error('外置审核状态路径越出当前项目。');
    const raw=await fs.readFile(realState),state=JSON.parse(raw.toString('utf8'));
    if(!state||typeof state!=='object'||Array.isArray(state))throw new Error('外置审核状态格式无效。');
    const questions=[...(Object.values(state.edits||{}).flatMap(edit=>edit.questions||[])),
        ...(Object.values(state.blocks||{}).flatMap(block=>block.questions||[]))];
    const unique=[...new Map(questions.map(question=>[JSON.stringify([question.id,question.file,question.quote]),question])).values()];
    if(!unique.length)throw new Error('当前项目没有已关联的原始审稿问题。');
    const picked=await vscode.window.showQuickPick(unique.map(question=>({label:question.id,description:question.file,detail:question.quote,question})),
        {placeHolder:'选择要精确跳转的原始审稿问题',matchOnDescription:true,matchOnDetail:true});
    if(!picked)return;
    if(!(await fs.readFile(realState)).equals(raw))throw new Error('问题关联在选择期间已变化，请重新打开选择器。');
    await jump(vscode,repo,picked.question);
}
function links(text) {
    return [...text.matchAll(/^[ \t]*%[ \t]*CODEX-QUESTION (\{[^\r\n]+\})[ \t]*\r?$/gm)].map(match => {
        const question = JSON.parse(match[1]);
        const start = match.index + match[0].length, tail = text.slice(start);
        const blank = tail.search(/\r?\n[ \t]*\r?\n|\r?\n[ \t]*%[ \t]*CODEX-QUESTION\b/);
        const headings = [...tail.matchAll(/^[ \t]*(?:\\textbf\s*\{[ \t]*)?(?:Reviewer|Comment|Question|审稿|问题|\\Q\w*)(?![A-Za-z])[^\r\n]*/gim)];
        const firstText = tail.search(/[^\s]/);
        const heading = headings.find((item,index) => index > 0 || item.index + item[0].search(/\S/) !== firstText);
        const end = Math.min(blank < 0 ? text.length : start + blank, heading ? start + heading.index : text.length);
        return {start: match.index, end, question};
    });
}
function blockLinks(text, relative, state) {
    if (!state || state.schema !== 3 || !state.blocks || typeof state.blocks !== 'object' || Array.isArray(state.blocks))
        throw new Error('审核状态无效；未猜测问题关联。');
    const result = [];
    for (const [id, block] of Object.entries(state.blocks)) {
        if (block.file !== relative || block.kind !== 'question' || block.questions === undefined) continue;
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) || !Array.isArray(block.questions))
            throw new Error('问题容器的身份或关联无效：' + id);
        if (!block.questions.length) continue;
        const starts = [...text.matchAll(new RegExp(`^% TS-BLOCK-BEGIN id=${id} kind=question\\r?$`, 'gm'))];
        const ends = [...text.matchAll(new RegExp(`^% TS-BLOCK-END id=${id}\\r?$`, 'gm'))];
        const mentions = [...text.matchAll(/^% TS-BLOCK-(?:BEGIN|END)\b[^\r\n]*/gm)].filter(match => match[0].includes(id));
        if (starts.length !== 1 || ends.length !== 1 || mentions.length !== 2 || ends[0].index <= starts[0].index)
            throw new Error('问题容器标记缺失或重复：' + id);
        for (const question of block.questions) result.push({start:starts[0].index, end:ends[0].index, question});
    }
    return result;
}
async function recordedLinks(root, document) {
    const target = path.join(root, '.codex-review', 'state.json');
    let raw;
    try {
        if ((await fs.lstat(path.dirname(target))).isSymbolicLink() || (await fs.lstat(target)).isSymbolicLink())
            throw new Error('问题关联状态不能经过链接。');
        raw = await fs.readFile(target, 'utf8');
    }
    catch (error) {if (error.code === 'ENOENT') return []; throw error;}
    const relative = path.relative(root, document.uri.fsPath).split(path.sep).join('/');
    if (!relative || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative))
        throw new Error('问题容器不属于当前论文项目。');
    return blockLinks(document.getText(), relative, JSON.parse(raw));
}
function activate(context, vscode = require('vscode')) {
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.jumpQuestion', async spec => {
        try {
            if (!spec) return await chooseQuestionAndJump(vscode);
            if (!spec.repo || !vscode.workspace.isTrusted || !vscode.workspace.getWorkspaceFolder(vscode.Uri.file(spec.repo)))
                throw new Error('请在对应的受信任论文项目内打开问题。');
            await jump(vscode, spec.repo, spec.question);
        } catch (error) {vscode.window.showErrorMessage('原始审稿问题未能定位：'+error.message);}
    }));
    context.subscriptions.push(vscode.languages.registerHoverProvider({language: 'latex', scheme: 'file'}, {
        async provideHover(document, position) {
            const line = document.lineAt(position.line).text;
            const folder = vscode.workspace.getWorkspaceFolder(document.uri);
            if (!folder) return;
            try {
                const version = document.version, at = document.offsetAt(position);
                const recorded = await recordedLinks(folder.uri.fsPath, document);
                if (document.version !== version) return;
                const candidates = [...(/Comment|Question|Reviewer|审稿|问题|CODEX-QUESTION|\\Q\w*/i.test(line) ? links(document.getText()).filter(item => item.start <= at && at < item.end) : []),
                    ...recorded.filter(item => item.start <= at && at < item.end)].sort((a,b) => a.start - b.start);
                const latest = candidates.at(-1)?.start;
                if (latest === undefined) return;
                const body = new vscode.MarkdownString();
                for (const {question:q} of candidates.filter(item => item.start === latest)) {
                    validateTarget(folder.uri.fsPath, q);
                    body.appendText(`${q.id}\n${q.quote}`);
                    const arg = encodeURIComponent(JSON.stringify([{repo: folder.uri.fsPath, question: q}]));
                    body.appendMarkdown(`\n\n[跳转原始问题文件](command:localLatex.jumpQuestion?${arg})\n\n`);
                }
                body.isTrusted = {enabledCommands: ['localLatex.jumpQuestion']};
                return new vscode.Hover(body);
            } catch (error) {
                return new vscode.Hover('问题关联无效：' + error.message);
            }
        }
    }));
}
module.exports = {activate, jump, jumpEvidence, chooseQuestionAndJump, links, blockLinks, validateTarget, notifyProblem};
