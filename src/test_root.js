'use strict';
// Share the runner's path checks even when a test is invoked directly with node.
const {execFileSync} = require('node:child_process');
const path = require('node:path');
if (!process.env.LOCAL_LATEX_TEST_ROOT || !process.env.LOCAL_LATEX_PYTHON)
    throw new Error('Run tests through scripts/check.py with an isolated test root.');
execFileSync(process.env.LOCAL_LATEX_PYTHON, ['-B', '-X', 'utf8', path.join(__dirname, 'test_paths.py')],
    {windowsHide: true, stdio: 'inherit'});
module.exports = process.env.LOCAL_LATEX_TEST_ROOT;
