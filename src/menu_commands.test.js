'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function menu(platform = 'darwin', modules = {}) {
    const handlers = new Map(), disposables = [], calls = [];
    let installed = true, update;
    const result = {unchanged: true};
    const api = {window: {}, extensions: {
        getExtension(id) {assert.equal(id, 'tecosaur.latex-utilities'); return installed ? {} : undefined;},
        onDidChange(fn) {update = fn; return {dispose() {}};}
    }, commands: {
        registerCommand(id, fn) {handlers.set(id, fn); return {dispose() {}};},
        async executeCommand(...args) {calls.push(args); if (api.failure) throw api.failure; return result;}
    }};
    const mocks = {vscode: api, 'node:path': path.win32, ...modules};
    const sandbox = {module: {exports: {}}, process: {platform}, Buffer, require: id => mocks[id] || require(id)};
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'menu_commands.js'), 'utf8'), sandbox);
    const {activate, TARGETS} = sandbox.module.exports;
    activate({subscriptions: disposables});
    return {handlers, disposables, calls, api, result, TARGETS, uninstall() {installed = false; return update();}};
}

test('Chinese menu aliases retain original targets, URI arguments, results and failures', async () => {
    const {handlers, disposables, calls, api, result, TARGETS, uninstall} = menu();
    assert.deepEqual(calls.pop(), ['setContext', 'localLatex.hasLatexUtilities', true]);
    await uninstall();
    assert.deepEqual(calls.pop(), ['setContext', 'localLatex.hasLatexUtilities', false]);
    // Workshop's multicursor command places two empty cursors before the old names.
    assert.equal(TARGETS.renameEnvironment, 'latex-workshop.select-envname');
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const definitions = new Map(pkg.contributes.commands.map(x => [x.command, x]));
    assert(![...definitions.keys()].some(id => /bookmark/i.test(id)));
    assert(!pkg.contributes.keybindings.some(item => /bookmark/i.test(item.command)));
    assert.equal(pkg.contributes.menus['bookmarks.editor.context'], undefined);
    const uri = {scheme: 'file', fsPath: 'C:/fixture/含空格的稿件.tex'};
    const extra = {position: 12};
    for (const [name, target] of Object.entries(TARGETS)) {
        const id = 'localLatex.menu.' + name;
        assert(definitions.has(id), 'missing visible command: ' + id);
        assert(/\p{Script=Han}/u.test(definitions.get(id).title));
        assert.equal(await handlers.get(id)(uri, extra), result);
        assert.deepEqual(calls.at(-1), [target, uri, extra]);
    }
    assert.equal(disposables.length, Object.keys(TARGETS).length + 1);
    api.failure = new Error('original command failure');
    await assert.rejects(handlers.get('localLatex.menu.forwardSync')(uri), error => error === api.failure);
    const context = pkg.contributes.menus['editor/context'];
    assert.equal(context.filter(x => x.command === 'localLatex.menu.forwardSync').length, 1);
    assert(!context.some(x => x.command === 'latex-workshop.synctex'));
    assert(!context.some(x => /^.*copilot/i.test(x.command || '')));
    const tools=pkg.contributes.menus['localLatex.editorTools'];
    assert.deepEqual(context.filter(item=>item.submenu).map(item=>item.submenu),['localLatex.editorTools']);
    for (const item of tools) assert(definitions.has(item.command));
    assert.equal(new Set(tools.map(item=>item.command)).size,tools.length);
    assert(definitions.get('localLatex.startPaperTask').title.includes('选择写作任务'));
    assert(!definitions.get('localLatex.startPaperTask').title.includes('配置与任务合一'));
    const hidden = new Set(pkg.contributes.menus.commandPalette.filter(item => item.when === 'false').map(item => item.command));
    for (const id of ['localLatex.prepareReviewBlock']) {
        assert(hidden.has(id) && definitions.has(id));
        assert(tools.some(item => item.command === id && item.when.includes('isWorkspaceTrusted')));
    }
    assert(definitions.has('localLatex.resolveReviewHost') && !hidden.has('localLatex.resolveReviewHost'));
    assert(tools.some(item=>item.command==='localLatex.resolveReviewHost'));
    for (const id of ['localLatex.inlineEditCandidate','localLatex.inlineTranslate','localLatex.inlineQuestions']) assert(hidden.has(id) && definitions.has(id));
    assert(definitions.has('localLatex.reviewWorkbench'));
});

test('Windows bitmap paste reads PNG once and only writes after a confirmed filename', async () => {
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const writes = [], edits = [], notices = [], directories = [];
    let data = png, exists = false, name = '', answer, confirm;
    const {handlers, api, calls} = menu('win32', {
        './tools': {searchDirectories: () => ['D:\\pwsh'], findExecutable: names => 'D:\\pwsh\\' + names[0]},
        'node:child_process': {execFile(exe, args, options, callback) {
            assert.equal(exe, 'D:\\pwsh\\pwsh.exe');
            assert(args.includes('-STA') && args.includes('-NoProfile'));
            assert(options.windowsHide && !options.shell);
            assert(!args.join(' ').includes('测试'));
            callback(null, data);
        }},
        'node:fs/promises': {
            readdir: async () => ['IMAGE1.PNG'],
            mkdir: async dir => directories.push(dir),
            async writeFile(file, bytes, {flag}) {
                if (flag === 'wx' && exists) throw Object.assign(new Error('exists'), {code: 'EEXIST'});
                writes.push([file, bytes, flag]);
            }
        }
    });
    const paste = handlers.get('localLatex.menu.formattedPaste');
    api.Uri = {file: fsPath => ({scheme: 'file', fsPath})};
    api.FileType = {File: 1};
    api.SnippetString = class {
        constructor(value = '') {this.value = value;}
        appendText(value) {this.value += value; return this;}
    };
    api.env = {clipboard: {readText: async () => ''}};
    api.workspace = {fs: {stat: async () => ({type: 1})},
        getConfiguration: () => ({get: (k,d) => k === 'imagePathOverride' ? 'fig' : d})};
    const selection = {get isEmpty() {return !name;}, isEqual: other => other === selection};
    api.window.activeTextEditor = {
        document: {uri: api.Uri.file('D:\\测试\\edit.tex'), getText: range => range ? name : ''}, selection,
        insertSnippet(snippet, range) {assert.equal(range, selection); edits.push(snippet.value); return true;}
    };
    api.window.showInputBox = async options => {
        assert.equal(options.value, (name || 'image2') + '.png');
        assert(options.prompt.includes('D:\\测试\\fig'));
        assert(options.validateInput('..\\outside'));
        assert(options.validateInput('nul.png'));
        return answer;
    };
    api.window.showWarningMessage = async (_text, options, replace) => {
        assert(options.modal && options.detail === 'D:\\测试\\fig\\插图.png');
        return confirm && replace;
    };
    api.window.showInformationMessage = text => notices.push(text);
    calls.length = 0;
    await paste();
    assert.deepEqual(directories, []);
    assert.deepEqual(writes, []);
    assert.deepEqual(edits, []);
    answer = 'image2';
    assert.equal(await paste(), true);
    assert.deepEqual(writes, [['D:\\测试\\fig\\image2.png', png, 'wx']]);
    assert.deepEqual(edits, ['\\includegraphics{image2.png}']);
    name = '插图'; answer = '插图.png'; exists = true;
    await paste();
    assert.equal(writes.length, 1);
    assert.equal(edits.length, 1);
    confirm = true;
    await paste();
    assert.deepEqual(writes.at(-1), ['D:\\测试\\fig\\插图.png', png, 'w']);
    assert.equal(edits.at(-1), '\\includegraphics{插图.png}');
    data = Buffer.alloc(0);
    await paste();
    assert.match(notices[0], /没有位图/);
    data = Buffer.from('unexpected command output');
    await assert.rejects(paste(), /未返回 PNG/);
    assert.equal(writes.length, 2);
    assert.equal(edits.length, 2);
    assert.deepEqual(calls, []);
});

test('image paths insert a single configured snippet without entering Utilities text wrapping', async () => {
    const {handlers, api, calls, result} = menu();
    const command = 'localLatex.menu.formattedPaste', paste = handlers.get(command);
    const keys = require('../package.json').contributes.keybindings.filter(item => item.command === command);
    const normal = keys.find(item => item.key === 'ctrl+shift+v' && item.mac === 'cmd+shift+v');
    const asDefault = keys.find(item => item.key === 'ctrl+v' && item.mac === 'cmd+v');
    assert(normal.when.includes('!config.latex-utilities.formattedPaste.useAsDefault'));
    assert(asDefault.when.includes('localLatex.hasLatexUtilities') &&
        asDefault.when.split(' && ').includes('config.latex-utilities.formattedPaste.useAsDefault'));
    const folder = 'D:\\workspace\\' + 'nested-project\\'.repeat(5);
    const file = fsPath => ({scheme: 'file', fsPath});
    let clip = folder + 'paste-image.png';
    const edits = [], copies = [], settings = {};
    const editor = {
        document: {uri: file(folder + 'edit.tex'), version: 1,
            getText: range => range ? 'new' : '% \\graphicspath{{ignore/}}\n\\graphicspath{{figures/}}'},
        selection: {isEmpty: true, isEqual(other) {return this === other;}},
        async insertSnippet(snippet, range) {assert.equal(range, this.selection); edits.push(snippet.value); return true;}
    };
    api.Uri = {file};
    api.FileType = {File: 1};
    api.SnippetString = class {
        constructor(value = '') {this.value = value;}
        appendText(value) {this.value += value.replace(/[$}\\]/g, '\\$&'); return this;}
    };
    api.window.activeTextEditor = editor;
    api.env = {clipboard: {readText: async () => clip}};
    api.workspace = {
        fs: {stat: async uri => {assert.equal(uri.fsPath, path.win32.resolve(folder, clip.replace(/"/g, ''))); return {type: 1};},
            copy: async (from, to, options) => copies.push([from.fsPath, to.fsPath, options.overwrite])},
        getConfiguration: (key, scope) => {
            assert.equal(key, 'latex-utilities.formattedPaste');
            assert.equal(scope, undefined, 'Utilities paste settings have window scope');
            return {get: (k, d) => settings[k] ?? d};
        }
    };
    calls.length = 0;
    assert.equal(await paste(), true);
    assert.deepEqual(edits, ['\\includegraphics{paste-image.png}']);
    clip = folder + '图,表.png';
    await paste();
    assert.equal(edits.pop(), '\\includegraphics{图,表.png}');
    clip = './figures/' + 'longfilename'.repeat(8) + '.png';
    await paste();
    assert.equal(edits.at(-1), '\\includegraphics{' + clip.slice(2) + '}');
    assert.deepEqual(calls, []);
    clip = '"' + folder + '图 表\\$1.JPG"';
    settings['image.template'] = ['\\includegraphics{${imageFilePathWithoutExt}}', '\\label{fig:${imageFileNameWithoutExt}}$0'];
    await paste();
    assert.equal(edits.at(-1), '\\includegraphics{图 表/\\$1}\n\\label{fig:\\$1}$0');
    editor.selection.isEmpty = false;
    api.window.showSaveDialog = async () => undefined;
    await paste();
    assert.equal(edits.length, 3);
    assert.deepEqual(copies, []);
    api.window.showSaveDialog = async options => options.defaultUri;
    await paste();
    assert.deepEqual(copies, [[folder + '图 表\\$1.JPG', folder + 'figures\\new.JPG', false]]);
    assert.equal(edits.at(-1), '\\includegraphics{new}\n\\label{fig:new}$0');
    api.workspace.fs.stat = async () => ({type: 1});
    api.workspace.fs.copy = async (_from, _to, {overwrite}) => {
        if (!overwrite) throw Object.assign(new Error('exists'), {code: 'FileExists'});
        assert.fail('overwrote an existing file without confirmation');
    };
    api.window.showWarningMessage = async (_message, options) => {assert.equal(options.modal, true);};
    await paste();
    assert.equal(edits.length, 4);
    api.window.showWarningMessage = async message => assert.match(message, /编辑位置已改变/);
    api.workspace.fs.stat = async () => {editor.document.version++; return {type: 1};};
    await paste();
    assert.equal(edits.length, 4);
    const failure = new Error('image file not found');
    api.workspace.fs.stat = async () => {throw failure;};
    await assert.rejects(paste(), error => error === failure);
    assert.equal(edits.length, 4);
    assert.deepEqual(calls, []);
    settings.customTableDelimiter = ';';
    for (clip of ['', 'A\tB\n1\t2', folder + 'table.csv', 'plain text', '1\timg.png', '1,icon.png', '1;x.png', '1|a.png', 'a.png\nb.png']) {
        assert.equal(await paste(editor.document.uri), result);
        assert.deepEqual(calls.pop(), ['latex-utilities.formattedPaste', editor.document.uri]);
    }
});
