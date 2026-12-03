'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('./core');
test('real formatter preserves physical source lines and literal text', async () => {
    const original = '% 中文注释\n\\documentclass{article}\n\\begin{document}\n'
        + '\\begin{itemize}\\item Same-line environment.\\end{itemize}\n'
        + '\\begin{enumerate}\n\\item A separate sentence.\n\\end{enumerate}\n'
        + '\\begin{verbatim}\n    literal indentation\n\\end{verbatim}\n\\end{document}\n\n\n';
    const formatted = await core.formatText(original, process.env.LOCAL_LATEX_FORMATTER || 'tex-fmt', process.env.LOCAL_LATEX_TEST_ROOT);
    assert.notEqual(formatted, original);
    assert.equal(formatted.replace(/^[ \t]*/gm, ''), original.replace(/^[ \t]*/gm, ''));
    assert(formatted.includes('\\begin{itemize}\\item Same-line environment.\\end{itemize}\n'));
    assert(formatted.includes('  \\item A separate sentence.\n'));
    assert(formatted.includes('    literal indentation\n'));
    assert(formatted.endsWith('\n\n\n'));
    assert.equal(await core.formatText(formatted, process.env.LOCAL_LATEX_FORMATTER || 'tex-fmt', process.env.LOCAL_LATEX_TEST_ROOT), formatted);
});

test('commented and literal sensitive commands do not block safe indentation', () => {
    const original = '% \\ExplSyntaxOn\n\\begin{verbatim}\n  \\catcode literal\n\\end{verbatim}\n\\begin{itemize}\n\\item Text.\n\\end{itemize}\n';
    assert.equal(core.conservativeIndent(original, original.replace('\\item Text.', '  \\item Text.')), original.replace('\\item Text.', '  \\item Text.'));
    assert.throws(() => core.conservativeIndent('\\catcode x\n', '  \\catcode x\n'), /敏感/);
    assert.throws(() => core.conservativeIndent('\\begin{verbatim}\ntext\n\\end{verbatim} \\catcode x\n', ''), /敏感/);
    assert.throws(() => core.conservativeIndent('\\% text \\catcode x\n', ''), /敏感/);
    assert.equal(core.conservativeIndent('\\\\catcode is literal text\n', ''), '\\\\catcode is literal text\n');
});
test('commented verbatim examples do not hide later indentation', async () => {
    const original = '% \\begin{verbatim}\nText % \\begin{verbatim}\n\\verb|\\begin{verbatim}|\n\\begin{itemize}\n\\item Actual.\n\\end{itemize}\n';
    const proposed = original.replace('\\item Actual.', '  \\item Actual.');
    assert.equal(core.conservativeIndent(original, proposed), proposed);
    const formatted = await core.formatText(original, process.env.LOCAL_LATEX_FORMATTER || 'tex-fmt', process.env.LOCAL_LATEX_TEST_ROOT);
    assert.equal(formatted, proposed);
});
test('formatter-added final newline does not add a newline to the source', () => {
    const original = '\\begin{itemize}\r\n\\item Text.\r\n\\end{itemize}';
    const proposed = '\\begin{itemize}\n  \\item Text.\n\\end{itemize}\n';
    assert.equal(core.conservativeIndent(original, proposed), '\\begin{itemize}\r\n  \\item Text.\r\n\\end{itemize}');
});
test('expanded formatter lines are not applied and do not shift the indentation of later original lines', () => {
    const original = '\\begin{itemize}\\item Compact.\\end{itemize}\n\\begin{enumerate}\n\\item Separate.\n\\end{enumerate}\n';
    const proposed = '\\begin{itemize}\n  \\item Compact.\n\\end{itemize}\n\\begin{enumerate}\n  \\item Separate.\n\\end{enumerate}\n';
    assert.equal(core.conservativeIndent(original, proposed), original.replace('\\item Separate.', '  \\item Separate.'));
});
test('Chinese comments, BOM, CRLF, literal text and blank lines are preserved', () => {
    const a = '\uFEFF% 中文规则\r\n\\begin{document}\r\n\\begin{verbatim}\r\n  literal  spaces\r\n\\end{verbatim}\r\n\r\nText.\r\n\\end{document}\r\n';
    const proposed = a.replace(/\r\n/g, '\n').replace('  literal  spaces', 'literal  spaces').replace('Text.', '  Text.');
    const b = core.conservativeIndent(a, proposed);
    assert(b.startsWith('\uFEFF% 中文规则\r\n'));
    assert(b.includes('  literal  spaces\r\n'));
    assert(b.includes('\r\n\r\n  Text.\r\n'));
    assert.throws(() => core.conservativeIndent('\\catcode x\n', '  \\catcode x\n'), /敏感/);
    assert.equal(core.conservativeIndent('one\ntwo\n', 'one two\n'), 'one\ntwo\n', 'formatter merging must not merge source lines');
    assert.equal(core.conservativeIndent('  a + b\n', 'c + d\n'), '  a + b\n');
});
