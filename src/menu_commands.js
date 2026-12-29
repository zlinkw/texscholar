'use strict';
const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs/promises');
const {execFile} = require('node:child_process');

// Public command aliases change our menu labels without patching another extension.
// Forward the context URI and any other arguments unchanged.
const TARGETS = Object.freeze({
    build: 'latex-workshop.build',
    viewPdf: 'localLatex.viewCompiledPDF',
    forwardSync: 'localLatex.syncCompiledPDF',
    wordcount: 'latex-workshop.wordcount',
    formattedPaste: 'latex-utilities.formattedPaste',
    selectEnvironment: 'latex-workshop.select-env',
    wrapEnvironment: 'latex-workshop.wrap-env',
    renameEnvironment: 'latex-workshop.select-envname',
    openVisual: 'latexVisualEditor.openVisual',
    selectSection: 'latex-workshop.select-section',
    foldSection: 'editor.foldRecursively',
    unfoldSection: 'editor.unfoldRecursively',
    promoteSection: 'latex-workshop.promote-sectioning',
    demoteSection: 'latex-workshop.demote-sectioning'
});

function imageSnippet(template, file, base, currentFileDir, graphicsPath) {
    const imageFilePath = base ? path.relative(base, file) : file;
    const {base: imageFileName, name: imageFileNameWithoutExt, ext} = path.parse(file);
    const values = {currentFileDir, graphicsPath, imageFilePath, imageFileName, imageFileNameWithoutExt,
        imageFilePathWithoutExt: imageFilePath.slice(0, -ext.length)};
    // Keep template tab stops, but never interpret a filename as snippet syntax.
    return new vscode.SnippetString(template.replace(/\$\{(\w+)\}/g, (token, key) =>
        Object.hasOwn(values, key)
            ? new vscode.SnippetString().appendText(values[key].split(path.sep).join('/')).value
            : token));
}

async function clipboardPng() {
    const {findExecutable, searchDirectories} = require('./tools');
    const pwsh = findExecutable(['pwsh.exe'], searchDirectories().filter(path.isAbsolute));
    if (!pwsh) throw new Error('从剪贴板粘贴位图需要 PowerShell 7，请将 pwsh.exe 加入 PATH。');
    // Read the bitmap once. No user text or destination path enters PowerShell.
    const script = `
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Windows.Forms
        $image = [System.Windows.Forms.Clipboard]::GetImage()
        if ($image) {
            $stream = [System.IO.MemoryStream]::new()
            try {
                $image.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
                $stream.WriteTo([Console]::OpenStandardOutput())
            } finally { $stream.Dispose(); $image.Dispose() }
        }`;
    const args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', script];
    return new Promise((resolve, reject) => {
        execFile(pwsh, args, {windowsHide: true, shell: false, encoding: 'buffer', maxBuffer: Infinity},
            (error, data) => error ? reject(error) : resolve(data));
    });
}

async function bitmapDestination(graphics, name) {
    if (!name) {
        let files;
        try { files = await fs.readdir(graphics); }
        catch (error) { if (error.code !== 'ENOENT') throw error; files = []; }
        const existing = new Set(files.map(file => file.toLowerCase()));
        let i = 1;
        while (existing.has('image' + i + '.png')) i++;
        name = 'image' + i;
    }
    const input = await vscode.window.showInputBox({
        title: '保存剪贴板图片并插入', prompt: 'PNG 保存目录 ' + graphics,
        value: name + '.png', valueSelection: [0, name.length],
        validateInput: value => !value.trim() || /[<>:"/\\|?*\x00-\x1f]/.test(value) ||
            /^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *(?:\.|$)/i.test(value)
            ? '请输入有效的图片文件名。' : undefined
    });
    if (!input) return;
    return vscode.Uri.file(path.join(graphics, /\.png$/i.test(input) ? input : input + '.png'));
}

async function formattedPaste(...args) {
    const editor = vscode.window.activeTextEditor;
    const delegate = () => vscode.commands.executeCommand(TARGETS.formattedPaste, ...args);
    if (!editor) return delegate();
    const {document, selection} = editor, version = document.version;
    const clip = await vscode.env.clipboard.readText();
    const dir = document.uri.scheme === 'file' ? path.dirname(document.uri.fsPath) : '';
    const bitmap = clip === '' && dir && process.platform === 'win32' && !vscode.env.remoteName;
    const text = clip.trim(), input = text.replace(/^(['"])(.*)\1$/, '$2');
    // Utilities 0.4.14 falls through to text wrapping after inserting a file.
    // An unbroken path can leave its wrap loop at the same position forever.
    if (!bitmap && (!/\.(png|jpe?g|eps|pdf)$/i.test(input) || clip.includes('\t') || /[\r\n"]/.test(input))) return delegate();
    const config = vscode.workspace.getConfiguration('latex-utilities.formattedPaste');
    if (!bitmap && !path.isAbsolute(input)) {
        if (!dir || /^[a-z][\w+.-]*:\/\//i.test(input)) return delegate();
        const delimiters = [',', '|', config.get('customTableDelimiter')];
        if (text === input && !/^\.\.?[\\/]/.test(input) && delimiters.some(d => d && input.includes(d))) return delegate();
    }
    const file = bitmap ? undefined : path.resolve(dir, input);
    function changed() {
        if (vscode.window.activeTextEditor === editor && document.version === version &&
            editor.selection.isEqual(selection)) return false;
        vscode.window.showWarningMessage('编辑位置已改变，未插入图片。');
        return true;
    }
    const source = file && vscode.Uri.file(file);
    let png;
    if (bitmap) {
        png = await clipboardPng();
        if (!png.length) {
            vscode.window.showInformationMessage('剪贴板中没有位图。');
            return;
        }
        if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
            throw new Error('PowerShell 未返回 PNG 图片，未保存文件。');
    } else if (!((await vscode.workspace.fs.stat(source)).type & vscode.FileType.File)) {
        return vscode.window.showErrorMessage('请选择图片文件。');
    }
    if (changed()) return;
    const configured = config.get('image.template', '\\includegraphics{${imageFilePath}}');
    const template = Array.isArray(configured) ? configured.join('\n') : configured;
    let image = file, base = dir, graphics = dir;
    if (bitmap || !selection.isEmpty || template.includes('${graphicsPath}')) {
        const override = config.get('imagePathOverride', '').replace(/\$\{currentFileDir\}/g, () => dir);
        const first = /\\graphicspath\s*\{\s*\{([^{}]*)\}/.exec(require('./core').activeTex(document.getText()));
        graphics = path.resolve(dir || path.dirname(file), override || first?.[1] || '.');
    }
    if (bitmap || !selection.isEmpty) {
        const name = document.getText(selection);
        if (/[\\/\r\n]/.test(name)) return vscode.window.showErrorMessage('请选中用作图片文件名的文字。');
        const ext = bitmap ? '.png' : path.extname(file);
        const destination = bitmap ? await bitmapDestination(graphics, name) : await vscode.window.showSaveDialog({title: '另存图片并插入',
            defaultUri: vscode.Uri.file(path.join(graphics, name + ext)), filters: {'图片': [ext.slice(1)]}});
        if (!destination || changed()) return;
        image = destination.fsPath;
        if (path.extname(image).toLowerCase() !== ext.toLowerCase())
            return vscode.window.showErrorMessage('另存图片时请保留原扩展名。');
        if (bitmap || path.relative(file, image)) {
            if (bitmap) await fs.mkdir(graphics, {recursive: true});
            const save = overwrite => bitmap
                ? fs.writeFile(image, png, {flag: overwrite ? 'w' : 'wx'})
                : vscode.workspace.fs.copy(source, destination, {overwrite});
            try {
                await save(false);
            } catch (error) {
                if (!['FileExists', 'EEXIST'].includes(error.code) || (await vscode.workspace.fs.stat(destination)).type !== vscode.FileType.File)
                    throw error;
                const choice = await vscode.window.showWarningMessage('图片已存在，是否覆盖？', {modal: true, detail: image}, '覆盖');
                if (choice !== '覆盖' || changed()) return;
                await save(true);
            }
        }
        if (!path.relative(graphics, path.dirname(image))) base = graphics;
        if (changed()) return;
    }
    return editor.insertSnippet(imageSnippet(template, image, base, dir, graphics), selection);
}

function activate(context) {
    const updatePasteContext = () => vscode.commands.executeCommand('setContext', 'localLatex.hasLatexUtilities',
        !!vscode.extensions.getExtension('tecosaur.latex-utilities'));
    updatePasteContext();
    context.subscriptions.push(vscode.extensions.onDidChange(updatePasteContext));
    for (const [name, target] of Object.entries(TARGETS)) {
        context.subscriptions.push(vscode.commands.registerCommand('localLatex.menu.' + name,
            name === 'formattedPaste' ? formattedPaste : (...args) => vscode.commands.executeCommand(target, ...args)));
    }
}
module.exports = {activate, TARGETS};
