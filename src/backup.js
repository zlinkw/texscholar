'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const {environment} = require('./core');
const EXTENSIONS = new Set(['.tex','.bib','.bst','.sty','.cls','.clo','.bbx','.cbx','.cfg','.def','.fd',
    '.pdf','.png','.jpg','.jpeg','.eps','.svg','.drawio','.otf','.ttf','.tfm','.map','.enc','.csv','.dat']);
const repositoryJobs = new Map(), automaticJobs = new Map(), automaticStates = new Map(), automaticListeners = new Set();
const reviewWriters = new Map();
function reviewWriter(root) {
    root = fs.realpathSync(root);
    let state = reviewWriters.get(root);
    if (!state) {state = {active:0, generation:0, waiters:[]}; reviewWriters.set(root, state);}
    state.active++; state.generation++;
    return () => {
        if (!--state.active) for (const resolve of state.waiters.splice(0)) resolve();
        if (!state.active && !automaticJobs.has(root)) reviewWriters.delete(root);
    };
}
async function reviewIdle(state) {
    while (state.active) await new Promise(resolve => state.waiters.push(resolve));
}
function publishAutomatic(root, value, report) {
    automaticStates.set(root, value);
    report(value);
    for (const listener of automaticListeners) listener(root, value);
}
function serializeGit(root, action) {
    root = fs.realpathSync(root);
    const previous = repositoryJobs.get(root) || Promise.resolve();
    const task = previous.catch(() => {}).then(action);
    repositoryJobs.set(root, task);
    task.finally(() => {if (repositoryJobs.get(root) === task) repositoryJobs.delete(root);}).catch(() => {});
    return task;
}
function automaticStatus(root) {return automaticStates.get(root) || {status: 'idle', message: '后台 Git 备份尚无任务'};}
function savedSourceChanged(error) {
    try {return JSON.parse(error.message).code === 'saved_source_changed';} catch (_) {return false;}
}
async function legacyAutomaticBackup(root, owner, options, report = () => {}, execute = run) {
    const started = performance.now();
    root = fs.realpathSync(root);
    const git = (args, input) => execute(options.git || 'git', args, root, input);
    const helper = async (operation, input) => JSON.parse(await execute(options.python || 'python',
        ['-X','utf8',path.join(__dirname,'auto_backup.py'),'--project',root,'--state',owner,'--git',options.git || 'git',operation],
        root, input === undefined ? undefined : JSON.stringify(input)));
    const notify = value => {value = {...value, elapsed_ms:performance.now()-started}; automaticStates.set(root, value); report(value);};
    let source, local;
    try {
        let state = await helper('status');
        source = state.job?.source;
        if (state.job?.commit) local = {commit:state.job.commit};
        if (state.projection_error && !state.job) throw new Error('自动备份投影需核对：' + state.projection_error);
        if (!state.job && (!state.requested || state.requested === state.done)) return {skipped:true};
        if (!require('./tools').samePath(fs.realpathSync((await git(['rev-parse','--show-toplevel'])).trim()), root)) throw new Error('论文文件夹与 Git 根目录不一致');
        if ((await git(['symbolic-ref','--short','HEAD'])).trim() !== 'master' || (await git(['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}'])).trim() !== 'origin/master') throw new Error('请核对 master 与 origin/master 上游；不会自动切换');
        const fetchUrls = (await git(['remote','get-url','--all','origin'])).trim().split(/\r?\n/);
        const pushUrls = (await git(['remote','get-url','--push','--all','origin'])).trim().split(/\r?\n/);
        if (fetchUrls.length !== 1 || pushUrls.length !== 1 || githubRepository(fetchUrls[0]).toLowerCase() !== githubRepository(pushUrls[0]).toLowerCase()) throw new Error('origin 获取和推送目标不一致');
        for (const name of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','BISECT_LOG','index.lock']) {
            const location = path.resolve(root, (await git(['rev-parse','--git-path',name])).trim());
            if (fs.existsSync(location)) throw new Error('Git 正在进行其他操作：' + name);
        }
        await git(['var','GIT_AUTHOR_IDENT']);
        const head = (await git(['rev-parse','HEAD'])).trim(), remote = (await git(['rev-parse','origin/master'])).trim();
        if (!state.job) {
            if (head !== remote) {
                const commits = await git(['log','--format=%h %s','origin/master..HEAD']);
                throw new Error('存在未归属本次成果的本地提交或远端推进；不会连带上传。请核对并自行同步后点重试。\n' + commits.trim());
            }
            state = await helper('prepare', {parent:head});
        }
        if (!state.job) return {skipped:true};
        source = state.job.source;
        notify({status:'running', source, message:'后台 Git 正在保存已接收成果；可继续审核和生成 PDF'});
        await helper('update', {status:'running',source,message:'后台 Git 正在处理检查点'});
        local = await helper('local');
        await helper('update', {status:'local',source,commit:local.commit,message:'本地提交已保存；等待远端推送确认'});
        notify({status:'local', source, commit:local.commit, message:'本地成果提交 ' + local.commit.slice(0,8) + ' 已保存；后台推送中'});
        const plan = {root,git,execute,options,repository:githubRepository(pushUrls[0])};
        // Neither fetch, privacy validation nor push holds the paper writer lock.
        await verifyPrivate(plan);
        await git(['fetch','origin','master']);
        const actualRemote = (await git(['rev-parse','origin/master'])).trim();
        if (![state.job.parent,local.commit].includes(actualRemote)) throw new Error('远端 master 已推进或分叉；请核对并自行同步，不自动合并或改写历史');
        if ((await git(['rev-parse','HEAD'])).trim() !== local.commit) throw new Error('本地 HEAD 已变化，不上传未归属提交');
        const pushed = await pushPrivate(plan,local.commit);
        if (pushed !== local.commit) throw new Error('推送后检查点不一致，未标记完成');
        await helper('update', {status:'done',source,commit:pushed,message:'已接收成果已推送 ' + pushed.slice(0,8) + '；未决候选和批注保留'});
        notify({status:'done', source, commit:pushed, message:'已接收成果已推送 ' + pushed.slice(0,8) + '；未决候选和批注保留'});
        return {commit:pushed,source};
    } catch (error) {
        const value = {status:'failed', ...(source ? {source} : {}), ...(local ? {commit:local.commit} : {}),
            message:(local ? '本地提交已保存，远端未确认。' : '') + '后台备份失败：' + error.message + '；接收和 PDF 不受影响，可核对后重试'};
        try {await helper('update', value);} catch (recordError) {value.message += '\n备份状态落盘失败：' + recordError.message;}
        notify(value);
        throw new Error(value.message);
    }
}
async function automaticBackup(root, owner, options, report = () => {}, execute = run, trigger = '保存', afterResume = false, metadata = action => action(), sourceRetry = false) {
    root = fs.realpathSync(root);
    const started = performance.now();
    const git = (args, input) => execute(options.git || 'git', args, root, input);
    const helper = async (operation, input, independent = false) => {
        const invoke = () => execute(options.python || 'python',
            ['-X','utf8',path.join(__dirname,'auto_backup.py'),'--project',root,'--git',options.git || 'git',...(options.storage ? ['--storage',options.storage] : []),operation],
            root, input === undefined ? undefined : JSON.stringify(input));
        const recover = operation === 'saved-local' ? async () => {
            const state = JSON.parse(await execute(options.python || 'python',
                ['-X','utf8',path.join(__dirname,'auto_backup.py'),'--project',root,'--git',options.git || 'git','saved-status'],root));
            return state.commit ? JSON.stringify({commit:state.commit,parent:state.job.parent,token:state.job.token}) : undefined;
        } : undefined;
        return JSON.parse(await (operation === 'saved-status' || independent ? invoke() : metadata(invoke, operation === 'saved-local' || operation === 'saved-update', recover, operation === 'saved-local' || operation === 'saved-update')));
    };
    const notify = value => {value = {...value, elapsed_ms:performance.now()-started}; report(value);};
    const compactFinished = async (remoteVerified = false) => {
        if (!owner) return {};
        const args = ['-X','utf8',options.checkpointScript || path.join(__dirname,'review_checkpoint.py'),
            '--project',root,'--state',owner,'--git',options.git || 'git'];
        const invoke = extra => execute(options.python || 'python',[...args,...extra,'compact-automatic'],root);
        try {
            const preview = JSON.parse(await metadata(() => invoke([])));
            if (!preview.compacted_ids.length) return {};
            if (!remoteVerified) {
                const plan = {root,git,execute,options,repository:githubRepository((await git(['remote','get-url','--push','origin'])).trim())};
                await verifyPrivate(plan);
                await git(['fetch','origin','master']);
            }
            const result = JSON.parse(await metadata(() => invoke(['--apply','--expect',preview.sha256])));
            return {compacted_ids:result.compacted_ids};
        } catch (error) {
            return {compact_error:'备份已成功，审核历史暂未精简：' + error.message};
        }
    };
    let local;
    try {
        if (!require('./tools').samePath(fs.realpathSync((await git(['rev-parse','--show-toplevel'])).trim()),root)) throw new Error('论文文件夹与 Git 根目录不一致');
        if ((await git(['symbolic-ref','--short','HEAD'])).trim() !== 'master' || (await git(['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}'])).trim() !== 'origin/master') throw new Error('请核对 master 与 origin/master 上游；不会自动切换');
        const fetchUrls = (await git(['remote','get-url','--all','origin'])).trim().split(/\r?\n/);
        const pushUrls = (await git(['remote','get-url','--push','--all','origin'])).trim().split(/\r?\n/);
        if (fetchUrls.length !== 1 || pushUrls.length !== 1 || githubRepository(fetchUrls[0]).toLowerCase() !== githubRepository(pushUrls[0]).toLowerCase()) throw new Error('origin 获取和推送目标不一致');
        for (const name of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','BISECT_LOG','index.lock']) {
            const location = path.resolve(root, (await git(['rev-parse','--git-path',name])).trim());
            if (fs.existsSync(location)) throw new Error('Git 正在进行其他操作：' + name);
        }
        await git(['var','GIT_AUTHOR_IDENT']);
        let state = await helper('saved-status');
        if (state.legacy_job) {
            if (!owner) throw new Error('旧备份任务仍待恢复，请核对原审核状态。');
            await metadata(() => legacyAutomaticBackup(root,owner,options,report,execute));
            state = await helper('saved-status');
        }
        let head = (await git(['rev-parse','HEAD'])).trim();
        let remote = (await git(['rev-parse','origin/master'])).trim();
        const resuming = !!state.commit;
        if (state.commit) local = {commit:state.commit, parent:state.job.parent, token:state.job.token};
        else {
            const plan = {root,git,execute,options,repository:githubRepository(pushUrls[0])};
            if (head !== remote) {
                await verifyPrivate(plan); await git(['fetch','origin','master']);
                remote = (await git(['rev-parse','origin/master'])).trim();
                await verifyPushHistory(git, remote, head);
            }
            const files = (await git(['ls-tree','-r','--name-only','-z','HEAD'])).split('\0').filter(name => name && projectPath(name));
            let untracked = [...new Set([
                ...(await git(['ls-files','--others','--exclude-standard','-z'])).split('\0'),
                ...(await git(['diff','--cached','--name-only','--diff-filter=A','-z'])).split('\0')
            ])].filter(name => name && projectPath(name));
            if (untracked.length) {
                let ignored = '';
                try {ignored = await git(['check-ignore','--no-index','-z','--stdin'],untracked.join('\0')+'\0');}
                catch (error) {if (error.code !== 1) throw error;}
                const excluded = new Set(ignored.split('\0').filter(Boolean));
                untracked = untracked.filter(name => !excluded.has(name));
            }
            const newFiles = untracked.filter(name => !files.includes(name));
            files.push(...newFiles);
            if (!files.length) {
                if (head !== remote) await pushPrivate(plan,head);
                const value = head !== remote ? {status:'done',commit:head,message:'已有本地提交已备份 ' + head.slice(0,8)} : {status:'idle',message:'没有可备份的项目文件'};
                const recorded = await helper('saved-event',{action:'idle',...value}); notify(recorded.saved_status || value); return head !== remote ? {commit:head} : {skipped:true};
            }
            local = await helper('saved-local', {parent:head, files, new_files:newFiles, trigger, owner});
            if (local.unchanged) {
                if (head !== remote) {
                    if ((await git(['rev-parse','HEAD'])).trim() !== head) throw new Error('本地 HEAD 已变化，停止上传。');
                    await pushPrivate(plan,head);
                }
                if (local.review_proof) {
                    await verifyPrivate(plan);
                    await git(['fetch','origin','master']);
                    if ((await git(['rev-parse','origin/master'])).trim() !== head || (await git(['rev-parse','HEAD'])).trim() !== head)
                        throw new Error('远端 master 已推进或分叉；未记录审核发布凭据');
                    await helper('saved-local', {parent:head, files, new_files:newFiles, trigger, owner, confirm_review:local.review_proof});
                }
                const compact = await compactFinished(!!local.review_proof || head !== remote);
                const value = head !== remote ? {status:'done',commit:head,message:'已有本地提交已备份 ' + head.slice(0,8)} : {status:'idle',message:'已保存项目无变化'};
                if (compact.compact_error) value.message += '；' + compact.compact_error;
                const recorded = await helper('saved-event',{action:'idle',...value}); notify(recorded.saved_status || value); return {...(head !== remote ? {commit:head} : {skipped:true}),...compact};
            }
        }
        notify({status:'local',commit:local.commit,message:'本地备份已提交，远端待上传'});
        const plan = {root,git,execute,options,repository:githubRepository(pushUrls[0])};
        await verifyPrivate(plan);
        await git(['fetch','origin','master']);
        const actualRemote = (await git(['rev-parse','origin/master'])).trim();
        await verifyPushHistory(git, actualRemote, local.commit);
        if ((await git(['rev-parse','HEAD'])).trim() !== local.commit) throw new Error('本地 HEAD 已变化，不上传未归属提交');
        const pushed = actualRemote === local.commit ? local.commit : await pushPrivate(plan,local.commit);
        if (pushed !== local.commit) throw new Error('推送后检查点不一致，未标记完成');
        const completed = await helper('saved-update',{token:local.token,commit:pushed,done:true});
        const compact = await compactFinished(true);
        if (resuming && !afterResume) {
            notify({status:'queued',commit:pushed,message:'已恢复上次备份，正在检查后续保存' + (compact.compact_error ? '；' + compact.compact_error : '')});
            return automaticBackup(root,owner,options,report,execute,trigger,true,metadata).then(next => ({
                ...next, ...(compact.compacted_ids?.length ? {compacted_ids:[...new Set([...compact.compacted_ids,...(next.compacted_ids || [])])]} : {}),
                ...(compact.compact_error ? {compact_error:compact.compact_error} : {})}));
        }
        notify({status:'done',commit:pushed,message:(completed.saved_status?.status === 'done' ? completed.saved_status.message : '已备份 ' + pushed.slice(0,8)) + (compact.compact_error ? '；' + compact.compact_error : '')});
        return {commit:pushed,...compact};
    } catch (error) {
        if (!local && savedSourceChanged(error) && !sourceRetry) {
            notify({status:'queued',message:'源码在备份期间更新，正在重新检查已保存版本'});
            return automaticBackup(root,owner,options,report,execute,trigger,afterResume,metadata,true);
        }
        const value = {status:'failed', ...(local?.commit ? {commit:local.commit} : {}),
            message:(local?.commit ? '本地提交已保存，远端未确认。' : '') + '后台备份失败：' + error.message};
        try {await helper('saved-event',{action:'failed',...value},true);}
        catch (recordError) {value.message += '\n备份状态落盘失败：' + recordError.message;}
        notify(value); throw new Error(value.message);
    }
}
function enqueueAutomatic(root, owner, options, report = () => {}, execute = run, trigger = '保存') {
    root = fs.realpathSync(root);
    const previous = automaticJobs.get(root);
    if (previous) {
        if (!previous.again) previous.queueEvent();
        previous.again = true; previous.trigger = trigger; previous.owner = owner || previous.owner; return previous.promise;
    }
    const entry = {again:false,trigger,owner,records:Promise.resolve()}; automaticJobs.set(root,entry);
    let writer = reviewWriters.get(root);
    if (!writer) {writer = {active:0,generation:0,waiters:[]}; reviewWriters.set(root,writer);}
    const record = input => execute(options.python || 'python', ['-X','utf8',path.join(__dirname,'auto_backup.py'),
        '--project',root,'--git',options.git || 'git','saved-event'],root,JSON.stringify(input));
    const metadata = (action, retryLock = false, recover, reviewIndependent = false) => {
        const result = entry.records.then(async () => {
            while (true) {
                if (!reviewIndependent) await reviewIdle(writer);
                const generation = writer.generation;
                try {return await action();}
                catch (error) {
                    if (reviewIndependent || !retryLock || !/另一个审核写入或缓存清理正在进行/.test(error.message) ||
                        !writer.active && writer.generation === generation) throw error;
                    await reviewIdle(writer);
                    if (recover) {const result = await recover(); if (result !== undefined) return result;}
                }
            }
        });
        entry.records = result.then(() => {}, error => {if (!savedSourceChanged(error)) throw error;});
        entry.records.catch(() => {}); // The owning task observes the same rejection before its next run.
        return result;
    };
    entry.queueEvent = () => {
        const id = crypto.randomUUID(); entry.eventId = id;
        metadata(() => record({action:'queued',id}), true, undefined, true);
    };
    entry.queueEvent();
    const notify = value => publishAutomatic(root, value.status === 'done' && entry.again
        ? {status:'queued',message:'上次备份已完成，新保存正在排队'} : value, report);
    notify({status:'queued',message:'后台 Git 备份排队中；可继续审核'});
    entry.promise = serializeGit(root, async () => {
        do {
            entry.again = false;
            const id = entry.eventId;
            await entry.records;
            await metadata(() => record({action:'start',id}), true, undefined, true);
            await automaticBackup(root,entry.owner,options,notify,execute,entry.trigger || '保存',false,metadata);
        } while (entry.again);
    }).catch(error => {
        if (automaticStatus(root).status !== 'failed') notify({status:'failed',message:'后台备份状态落盘失败：' + error.message});
    }).finally(async () => {
        try {await entry.records;} catch (error) {
            const current = automaticStatus(root);
            if (!current.message.includes(error.message)) notify({status:'failed',message:current.message + '\n备份状态落盘失败：' + error.message});
        }
        automaticJobs.delete(root);
        if (!writer.active) reviewWriters.delete(root);
        // Only a real event arriving during this run schedules another check.
        if (entry.again) enqueueAutomatic(root,entry.owner,options,report,execute,entry.trigger);
    });
    return entry.promise;
}
function run(executable, args, cwd, input) {
    return new Promise((resolve, reject) => {
        const child = cp.spawn(executable, args, {cwd, env: environment(), windowsHide: true, shell: false});
        const stdout = [], stderr = [];
        child.stdout.on('data', b => stdout.push(b)); child.stderr.on('data', b => stderr.push(b));
        child.on('error', reject);
        child.on('close', code => {
            const output = Buffer.concat(stdout).toString('utf8');
            if (code === 0) resolve(output);
            else {const error = new Error(Buffer.concat(stderr).toString('utf8').trim() || output.trim() || `Git 工具退出码 ${code}`); error.code = code; reject(error);}
        });
        child.stdin.end(input);
    });
}
function privatePath(name) {
    return name.split('/').some(part => ['.git','.codex-review','.latex-build','clean_dir','node_modules','.semantic-researcher-overleaf'].includes(part))
        || /(?:^|\/)\.env(?:\.|$)|\.(?:pem|key)$|(?:^|\/)(?:auth|credentials)\.json$|\.codex-write-/i.test(name);
}
function projectPath(name) {return !privatePath(name) && !/[\r\n\0]/.test(name);}
function paperPath(name) {
    if (privatePath(name) || /[\r\n\0]/.test(name)) return false;
    if (['.gitignore','.gitattributes','.latexmkrc','latexmkrc'].includes(name)) return true;
    return EXTENSIONS.has(path.posix.extname(name).toLowerCase());
}
function parseStatus(raw) {
    const rows = raw.split('\0').filter(Boolean), result = [];
    for (let i = 0; i < rows.length; i++) {
        const status = rows[i].slice(0,2), file = rows[i].slice(3);
        const files = /[RC]/.test(status) ? [file, rows[++i]] : [file];
        result.push({status, file, files});
    }
    return result;
}
function githubRepository(url) {
    const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url);
    if (!match) throw new Error('备份只推送到已配置的 github.com 私有仓库；请核对 origin，不会自动改远端。');
    return match[1] + '/' + match[2];
}
async function verifyPushHistory(git, remote, head) {
    try {await git(['merge-base','--is-ancestor',remote,head]);}
    catch (error) {
        if (error.code !== 1) throw error;
        let remoteAhead = false;
        try {await git(['merge-base','--is-ancestor',head,remote]); remoteAhead = true;}
        catch (other) {if (other.code !== 1) throw other;}
        throw new Error(remoteAhead ? '远端 master 已推进；未自动合并或改写历史。' : '本地与远端 master 已分叉；未自动合并或改写历史。');
    }
    const history = (await git(['log','--format=','--name-only','--no-renames','-z',remote+'..'+head])).split('\0').map(x => x.trim()).filter(Boolean);
    if (history.some(privatePath)) throw new Error('尚未推送的提交包含私有审核对象、缓存或凭据路径；请先检查，未上传。');
    for (const name of new Set(history.filter(name=>/\.tex$/i.test(name)))) {
        const commits = (await git(['log','--format=%H',remote+'..'+head,'--',name])).trim().split(/\r?\n/).filter(Boolean);
        for (const commit of commits) {
            const exists = await git(['ls-tree','--name-only',commit,'--',name]);
            if (exists && /^% CODEX-REVIEW-DATA /m.test(await git(['show',commit+':'+name]))) throw new Error('待推送历史包含源码内的审核运行状态：'+name+'；请先核对，不改写历史或上传。');
        }
    }
}
function inspectBackup(root, options, execute = run) {return serializeGit(root, () => inspectBackupUnlocked(root, options, execute));}
async function inspectBackupUnlocked(root, options, execute = run) {
    root = fs.realpathSync(root);
    const git = (args, input) => execute(options.git, args, root, input);
    const actual = fs.realpathSync((await git(['rev-parse','--show-toplevel'])).trim());
    if (!require('./tools').samePath(actual, root)) throw new Error('论文文件夹与 Git 根目录不一致，停止备份，避免提交其他项目。');
    if ((await git(['symbolic-ref','--short','HEAD'])).trim() !== 'master') throw new Error('当前不是 master；请先核对项目分支，本按钮不会自动切换。');
    if ((await git(['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}'])).trim() !== 'origin/master') throw new Error('请先为 master 配置 origin/master 上游。');
    const staged = (await git(['diff','--cached','--name-only','--no-renames','-z'])).split('\0').filter(Boolean);
    if (staged.length && !options.allowOtherStaged) throw new Error('暂存区已有手动选择，请先处理；本按钮不会覆盖暂存选择。');
    const stagedRaw = await git(['diff','--cached','--raw','--no-abbrev','-z']);
    const fetchUrls = (await git(['remote','get-url','--all','origin'])).trim().split(/\r?\n/);
    const pushUrls = (await git(['remote','get-url','--push','--all','origin'])).trim().split(/\r?\n/);
    if (fetchUrls.length !== 1 || pushUrls.length !== 1 || githubRepository(fetchUrls[0]).toLowerCase() !== githubRepository(pushUrls[0]).toLowerCase()) throw new Error('origin 的获取和推送目标不唯一或不一致，停止备份。');
    for (const name of ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','BISECT_LOG','index.lock']) {
        const location = (await git(['rev-parse','--git-path',name])).trim();
        if (fs.existsSync(path.resolve(root,location))) throw new Error('Git 正在进行其他操作：' + name);
    }
    await git(['var','GIT_AUTHOR_IDENT']);
    await git(['fetch','origin','master']);
    await verifyPushHistory(git,'origin/master','HEAD');
    const head = (await git(['rev-parse','HEAD'])).trim();
    const status = await git(['status','--porcelain=v1','-z','--untracked-files=all']);
    const entries = parseStatus(status).filter(row => row.files.every(paperPath));
    const bytes = new Map();
    for (const row of entries) for (const name of row.files) {
        const file = path.join(root,name);
        if (fs.existsSync(file)) {
            if (fs.lstatSync(file).isSymbolicLink() || !fs.statSync(file).isFile()) throw new Error('备份不处理链接或特殊文件：' + name);
            bytes.set(name,fs.readFileSync(file));
        } else bytes.set(name,null);
    }
    const remoteHead = (await git(['rev-parse','origin/master'])).trim();
    return {root,git,execute,options,head,remoteHead,status,entries,bytes,staged,stagedRaw,repository:githubRepository(pushUrls[0])};
}
function commitMessage(note, files, stat) {
    const categories = new Set(files.map(file => /\.bib$/i.test(file) ? '参考文献' : /\.(?:pdf|png|jpe?g|eps|svg|drawio)$/i.test(file) ? '图表' : /\.tex$/i.test(file) ? '手稿或回复信' : '模板与配置'));
    return `backup(paper): ${note.trim()}\n\n备份目的：${note.trim()}\n改动类别：${[...categories].join('、')}\n文件范围：\n${files.map(f => '- '+f).join('\n')}\n\n变更统计：\n${stat.trim()}\n\n审核边界：仅记录当前已保存源码，不代表接收候选、处理完批注或科学问题闭合。\n私有审核对象：.codex-review 不在本次上传范围；未接收候选与批注保留本地，成功成果通过 Git 回溯。`;
}
async function verifyPrivate(plan) {
    const {git,execute,root,options} = plan;
    const fetchUrls = (await git(['remote','get-url','--all','origin'])).trim().split(/\r?\n/);
    const pushUrls = (await git(['remote','get-url','--push','--all','origin'])).trim().split(/\r?\n/);
    if (fetchUrls.length!==1 || pushUrls.length!==1 || [fetchUrls[0],pushUrls[0]].some(url=>githubRepository(url).toLowerCase()!==plan.repository.toLowerCase())) throw new Error('备份期间 origin 目标变化；未推送。');
    const metadata = JSON.parse(await execute(options.gh || 'gh',['api','--hostname','github.com','repos/'+plan.repository,'--jq','{private:.private,full_name:.full_name}'],root));
    if (metadata.private !== true || typeof metadata.full_name !== 'string' || metadata.full_name.toLowerCase() !== plan.repository.toLowerCase()) throw new Error('未确认目标为对应的私有 GitHub 仓库，未推送。');
}
async function pushPrivate(plan, expectedCommit) {
    const {git} = plan;
    await verifyPrivate(plan);
    await git(['push','origin',(expectedCommit || 'HEAD') + ':refs/heads/master']);
    await git(['fetch','origin','master']);
    const head = (await git(['rev-parse','HEAD'])).trim(), remote = (await git(['rev-parse','origin/master'])).trim();
    if (head !== remote || expectedCommit && remote !== expectedCommit) throw new Error('推送后本地与 origin/master 不一致，请检查；不自动改写历史。');
    return head;
}
function backupProject(plan, entries, note) {return serializeGit(plan.root, () => backupProjectUnlocked(plan, entries, note));}
async function backupProjectUnlocked(plan, entries, note) {
    const {git,execute,root,options} = plan;
    if (!note?.trim()) throw new Error('请填写本次改动目的，便于之后检索版本。');
    if ((await git(['rev-parse','HEAD'])).trim() !== plan.head || (await git(['status','--porcelain=v1','-z','--untracked-files=all'])) !== plan.status) throw new Error('备份选择后文件或 Git 状态发生变化，请重新点备份；没有覆盖内容。');
    const files = [...new Set(entries.flatMap(row => row.files))];
    if (files.some(name => plan.staged.includes(name))) throw new Error('所选文件已有手动暂存；请先处理该文件的暂存，未覆盖。');
    if (await git(['diff','--cached','--raw','--no-abbrev','-z']) !== plan.stagedRaw) throw new Error('暂存区在选择后变化，未开始备份。');
    if (files.some(name => !plan.bytes.has(name))) throw new Error('备份文件不属于刚才核对的范围。');
    if (files.some(name => /\.tex$/i.test(name) && plan.bytes.get(name)?.includes(Buffer.from('% CODEX-REVIEW-DATA ')))) throw new Error('审核状态不能随整份源码提交；请使用“Git 备份已接收修改”。');
    for (const name of files) {
        const file = path.join(root,name), before = plan.bytes.get(name);
        if (before === null ? fs.existsSync(file) : !fs.existsSync(file) || !fs.readFileSync(file).equals(before)) throw new Error('备份期间内容发生变化：' + name);
    }
    let commit = null;
    try {
        if (files.length) {
            const attrs = await git(['check-attr','filter','working-tree-encoding','--',...files]);
            if (attrs.split(/\r?\n/).filter(Boolean).some(line => !line.endsWith(': unspecified') && !line.endsWith(': unset'))) throw new Error('备份范围含自定义 Git 内容转换规则，请先核对；未提交。');
            // Compare verified working bytes with staged/committed blobs before uploading.
            const expected = new Map();
            for (const name of files) if (plan.bytes.get(name) !== null) expected.set(name,(await git(['hash-object','--path='+name,'--stdin'],plan.bytes.get(name))).trim());
            await git(['add','-A','--',...files]);
            const staged = (await git(['diff','--cached','--name-only','--no-renames','-z'])).split('\0').filter(Boolean);
            if (staged.some(name => !files.includes(name) && !plan.staged.includes(name))) throw new Error('暂存区出现新的范围外修改，停止提交，请检查暂存区。');
            const stat = await git(['diff','--cached','--stat','--',...files]);
            if (staged.some(name => files.includes(name))) {
                for (const [name,oid] of expected) if ((await git(['rev-parse',':'+name])).trim() !== oid) throw new Error('暂存内容已变化：'+name+'；未提交。');
                await git(['commit','--only','-m',commitMessage(note,files,stat),'--',...files]);
                commit = (await git(['rev-parse','HEAD'])).trim();
                if ((await git(['rev-parse','HEAD^'])).trim() !== plan.head) throw new Error('提交父版本不符合预期，请检查本地历史；未推送。');
                const changed = (await git(['diff-tree','--no-commit-id','--name-only','-r','-z','HEAD'])).split('\0').filter(Boolean);
                if (changed.some(name => !files.includes(name))) throw new Error('提交包含备份范围外的文件，未推送；请检查 Git hook。');
                for (const [name,oid] of expected) if ((await git(['rev-parse','HEAD:'+name])).trim() !== oid) throw new Error('提交内容与核对的源码不同：'+name+'；未推送。');
                if (await git(['diff','--cached','--raw','--no-abbrev','-z']) !== plan.stagedRaw) throw new Error('范围外暂存发生变化，请检查暂存区；未推送。');
            }
        }
        const head = await pushPrivate(plan);
        return {commit,head,repository:plan.repository,files};
    } catch (error) {
        throw new Error((commit ? `本地备份提交 ${commit.slice(0,8)} 已保留；远端备份未确认完成。` : '备份未完成，请检查暂存区；未自动回退。') + '\n' + error.message);
    }
}
function finishReview(root, owner, options, note, execute = run) {return serializeGit(root, () => finishReviewUnlocked(root, owner, options, note, execute));}
async function finishReviewUnlocked(root, owner, options, note, execute = run) {
    if (!note?.trim()) throw new Error('请填写本次正文成果的实际改动目的。');
    const plan = await inspectBackupUnlocked(root, options, execute), {git} = plan;
    const helper = async (operation, input, expect) => {
        const args = ['-X','utf8',options.checkpointScript || path.join(__dirname,'review_checkpoint.py'),
            '--project',plan.root,'--state',owner,'--git',options.git];
        if (expect) args.push('--apply','--expect',expect);
        return JSON.parse(await execute(options.python || 'python',[...args,operation],plan.root,input === undefined ? undefined : JSON.stringify(input)));
    };
    const data = await helper('plan');
    let saved = data.resume, commit = saved?.commit || null;
    if (!saved && !Object.keys(data.accepted).length && !data.manual_files.length) {
        if (data.checkpoint?.commit === plan.head && plan.head === plan.remoteHead) {
            await verifyPrivate(plan);
            const cleaned = await helper('cleanup',undefined,data.sha256);
            return {...cleaned,skipped:true,head:plan.head,reason:`没有新增已接收或手动修改成果，未创建空提交或重复推送；已清理 ${cleaned.deleted_objects.length} 个无引用旧缓存。`};
        }
        return {skipped:true, reason:'没有新增已接收或手动修改成果，也无可核对的成功检查点；未提交或清理。'};
    }
    try {
        if (!saved) {
            if (plan.head !== plan.remoteHead) throw new Error('存在未归属本次成果备份的本地提交，请先核对；不会连带上传。');
            const names = Object.keys(data.sources), expected = {};
            const attrs = await git(['check-attr','filter','working-tree-encoding','--',...names]);
            if (attrs.split(/\r?\n/).filter(Boolean).some(line => !line.endsWith(': unspecified') && !line.endsWith(': unset'))) throw new Error('成果源码含自定义 Git 内容转换规则，请先核对；未提交。');
            function unchanged() {
                for (const name of names) if (crypto.createHash('sha256').update(fs.readFileSync(path.join(plan.root,name))).digest('hex') !== data.sources[name].working_sha256) throw new Error('成果备份期间源码或状态变化：'+name+'；不覆盖或精简。');
            }
            unchanged();
            if ((await git(['rev-parse','HEAD'])).trim() !== plan.head || (await git(['diff','--cached','--name-only','-z'])).length) throw new Error('Git HEAD 或暂存选择发生变化；停止成果提交。');
            for (const name of names) {
                expected[name] = (await git(['hash-object','-w','--stdin'],Buffer.from(data.sources[name].content,'base64'))).trim();
                const tracked = (await git(['ls-files','--stage','-z','--',name])).split('\0').filter(Boolean);
                const mode = tracked.length ? tracked[0].split(' ')[0] : '100644';
                if (!['100644','100755'].includes(mode) || tracked.length > 1) throw new Error('源码不是普通、无冲突的 Git 文件：'+name);
                await git(['update-index','--add','--cacheinfo',mode,expected[name],name]);
            }
            unchanged();
            const staged = (await git(['diff','--cached','--name-only','-z'])).split('\0').filter(Boolean);
            if (staged.some(name => !names.includes(name))) throw new Error('暂存区出现范围外修改；停止提交，不重置作者选择。');
            for (const name of names) if ((await git(['rev-parse',':'+name])).trim() !== expected[name]) throw new Error('暂存成果内容发生变化：'+name);
            if (staged.length) {
                const stat = await git(['diff','--cached','--stat']);
                const message = `accepted(paper): ${note.trim()}\n\n改动目的：${note.trim()}\n已接收编号：${Object.keys(data.accepted).join(', ') || '无'}\n手动修改文件：${data.manual_files.join(', ') || '无'}\n文件范围：\n${names.map(n=>'- '+n).join('\n')}\n\n${stat.trim()}\n\n记录已接收成果及作者直接修改的当前源码；未接收候选、作者批注及运行状态不在提交中。\n本次备份不代表未决项或科学问题已解决。`;
                await git(['commit','-m',message]);
                commit = (await git(['rev-parse','HEAD'])).trim();
                if ((await git(['rev-parse','HEAD^'])).trim() !== plan.head) throw new Error('成果提交父版本变化；未推送。');
                const changed = (await git(['diff-tree','--no-commit-id','--name-only','-r','-z','HEAD'])).split('\0').filter(Boolean);
                if (changed.some(name => !names.includes(name))) throw new Error('提交包含范围外文件，请检查 Git hook；未推送。');
            } else commit = plan.head;
            unchanged();
            for (const name of names) if ((await git(['rev-parse','HEAD:'+name])).trim() !== expected[name]) throw new Error('提交中的成果内容变化：'+name+'；未推送。');
            const marked = await helper('record',{commit,files:expected,purpose:note.trim()},data.sha256);
            saved = {commit,files:expected,accepted:data.accepted,manual_files:data.manual_files};
            if (!marked.applied) throw new Error('成果提交未记录，停止推送和精简。');
        } else {
            if (plan.head !== saved.commit) throw new Error('HEAD 已不是上次保留的成果提交，请先核对；不自动合并。');
            for (const [name,oid] of Object.entries(saved.files)) if ((await git(['rev-parse',saved.commit+':'+name])).trim() !== oid) throw new Error('上次成果提交内容不一致：'+name);
        }
        const head = await pushPrivate(plan);
        if (head !== saved.commit) throw new Error('同步后的提交并非本次成果；不精简历史。');
        const current = await helper('plan');
        if (current.resume?.commit !== head) throw new Error('成果记录已变化，请刷新后核对；不精简历史。');
        const result = await helper('compact',undefined,current.sha256);
        const cleaned = await helper('cleanup',undefined,result.sha256);
        return {...result,...cleaned,head,repository:plan.repository,accepted_ids:Object.keys(saved.accepted),manual_files:saved.manual_files || []};
    } catch (error) {
        throw new Error((commit ? `本地成果提交 ${commit.slice(0,8)} 已保留；本轮备份收尾未全部完成，实际已删除缓存以错误详情为准。` : '成果备份未完成；未接收候选或精简历史。')+'\n'+error.message);
    }
}
function activateAutomatic(vscode, context, enqueue = enqueueAutomatic, timers = {setInterval, clearInterval}) {
    const projects = new Map();
    let active = true;
    const output = vscode.window.createOutputChannel('TeXScholar Git 备份');
    context.subscriptions.push(output);
    const options = () => {
        const cfg = vscode.workspace.getConfiguration('localLatex');
        return {git:cfg.get('gitPath','git'),gh:cfg.get('ghPath','gh'),python:cfg.get('pythonPath','python'),storage:context.globalStorageUri?.fsPath};
    };
    async function ownerFor(root) {
        if (fs.existsSync(path.join(root,'.codex-review','state.json'))) return '.codex-review/state.json';
        const files = await vscode.workspace.findFiles(new vscode.RelativePattern(root,'**/*.tex'),'**/{.git,.codex-review,.latex-build,clean_dir,node_modules}/**');
        const owners = files.filter(file => /^% CODEX-REVIEW-DATA /m.test(fs.readFileSync(file.fsPath,'utf8')));
        return owners.length === 1 ? path.relative(root,owners[0].fsPath).split(path.sep).join('/') : null;
    }
    function request(root, trigger) {
        if (!vscode.workspace.isTrusted || !projects.has(root)) return;
        ownerFor(root).then(owner => {
            if (projects.has(root)) enqueue(root,owner,options(), value => output.appendLine(value.message),run,trigger);
        }).catch(error => {
            const value = {status:'failed',message:'后台备份失败：' + error.message};
            publishAutomatic(root,value,() => output.appendLine(value.message));
        });
    }
    async function add(folder, trigger = '启动') {
        const root = folder.uri.fsPath;
        if (folder.uri.scheme !== 'file' || !fs.existsSync(path.join(root,'.git'))) return;
        if (projects.has(root)) {if (trigger === '保存') request(root,trigger); return;}
        const files = await vscode.workspace.findFiles(new vscode.RelativePattern(root,'**/*.tex'),'**/{.git,.codex-review,.latex-build,clean_dir,node_modules}/**',1);
        if (!active || !files.length || !(vscode.workspace.workspaceFolders || []).some(current => current.uri.fsPath === root)) return;
        if (projects.has(root)) {if (trigger === '保存') request(root,trigger); return;}
        const timer = timers.setInterval(() => request(root,'定时'),300000);
        projects.set(root,timer);
        request(root,trigger);
    }
    function remove(folder) {
        const root = folder.uri.fsPath, timer = projects.get(root);
        if (timer !== undefined) timers.clearInterval(timer);
        projects.delete(root);
    }
    for (const folder of vscode.workspace.workspaceFolders || []) add(folder).catch(error => output.appendLine(error.message));
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(event => {
        for (const folder of event.removed) remove(folder);
        for (const folder of event.added) add(folder).catch(error => output.appendLine(error.message));
    }));
    context.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
        for (const root of projects.keys()) request(root,'启动');
    }));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(document => {
        if (document.uri.scheme !== 'file') return;
        const folder = vscode.workspace.getWorkspaceFolder(document.uri);
        if (!folder) return;
        const root = folder.uri.fsPath, name = path.relative(root,document.uri.fsPath).split(path.sep).join('/');
        if (projectPath(name)) {
            if (projects.has(root)) request(root,'保存');
            else add(folder,'保存').catch(error => output.appendLine(error.message));
        }
    }));
    context.subscriptions.push({dispose() {active = false; for (const timer of projects.values()) timers.clearInterval(timer); projects.clear();}});
}
function finalPDFChoices(roles) {
    const confirmed = new Map();
    if (roles.status === 'confirmed') for (const row of roles.files) {
        if (!row.root) continue;
        const labels = confirmed.get(row.root) || new Set();
        if (row.roles.includes('manuscript')) labels.add('论文正文');
        if (row.roles.includes('response')) labels.add('回复信');
        if (labels.size) confirmed.set(row.root, labels);
    }
    const roots = new Set(roles.roots);
    return roles.structure.map(({file}) => ({
        label:file, picked:confirmed.has(file),
        description:confirmed.has(file) ? [...confirmed.get(file)].join('、') : roots.has(file) ? '检测到编译入口' : '其他文件，请确认可独立编译'
    })).sort((a,b) => Number(b.picked)-Number(a.picked) || Number(roots.has(b.label))-Number(roots.has(a.label)));
}
async function compileFinalPDFs(vscode, folder, documents) {
    const root = folder.uri.fsPath, cfg = vscode.workspace.getConfiguration('localLatex',folder.uri);
    const jobs = documents.map(({label}) => ({document:path.join(root,label),source_only:true}));
    const rows = JSON.parse(await run(cfg.get('pythonPath','python'), ['-B','-X','utf8',path.join(__dirname,'review_pdf.py'),
        '--batch','--repo',root,'--state','.codex-review/state.json','--git',cfg.get('gitPath','git'),
        '--latexdiff',cfg.get('latexdiffPath','latexdiff'),'--latexmk',cfg.get('latexmkPath','latexmk')], root, JSON.stringify({jobs})));
    const failures = rows.filter(row=>row.error).map(row=>path.relative(root,row.document)+'：'+row.error);
    if (failures.length) throw new Error(failures.join('\n'));
    const {samePath} = require('./tools');
    return Promise.all(jobs.map(async ({document},i) => {
        const {result} = rows[i];
        const pdf = path.join(path.dirname(document),'.latex-build','review-diff','current',path.parse(document).name+'-source.pdf');
        if (result.kind !== 'formal-source' || !samePath(result.pdf,pdf)) throw new Error('编译结果不是所选文档的正式 PDF：'+document);
        const [meta, bytes] = await Promise.all([fs.promises.readFile(pdf.replace(/\.pdf$/,'.json'),'utf8'), fs.promises.readFile(pdf)]);
        const nav = JSON.parse(meta);
        if (!samePath(nav.document,document) || !samePath(nav.pdf,pdf) || nav.pdf_digest !== crypto.createHash('sha256').update(bytes).digest('hex'))
            throw new Error('正式 PDF 在导出期间发生变化，请重新导出：'+document);
        return bytes;
    }));
}
function groupedExportChoices(list, roles, selectedRoots, separator) {
    const roots=[...new Set(roles.files.map(item=>item.root).filter(Boolean))];
    const groups=roots.map(root=>({label:'编译文档：'+root,root,files:[]}));
    const unknown={label:'共享资源与未明确归属文件',files:[]};
    for (const file of list) {
        const role=roles.files.find(item=>item.file===file.file);
        const group=groups.find(item=>item.root===role?.root) || unknown;
        group.files.push({label:file.file,picked:group.root ? selectedRoots.includes(group.root) : false,
            description:group.root ? (selectedRoots.includes(group.root)?'所选文档':'其他文档') : '需明确选择'});
    }
    return [...groups,unknown].filter(group=>group.files.length).flatMap(group=>[{label:group.label,kind:separator},...group.files]);
}

function activate(context, vscode = require('vscode')) {
    activateAutomatic(vscode, context);
    let busy = false;
    async function purpose() {
        const categories = ['正文修改','回复信修改','正文与回复共同修改','其他修改','自定义说明'];
        const selected = await vscode.window.showQuickPick(categories, {title:'选择本次备份说明', placeHolder:'说明本次实际修改，不代表接收候选'});
        if (!selected) return;
        let detail = '';
        if (selected === '自定义说明') detail = await vscode.window.showInputBox({title:'填写备份说明', validateInput:value => value.trim() ? undefined : '请填写实际修改说明。'});
        else {
            const extra = await vscode.window.showQuickPick(['无需补充，继续','补充说明'], {title:'是否补充本次备份内容'});
            if (!extra) return;
            if (extra === '补充说明') detail = await vscode.window.showInputBox({title:'补充备份说明'});
        }
        if (detail === undefined) return;
        return selected === '自定义说明' ? detail.trim() : [selected, detail.trim()].filter(Boolean).join('：');
    }
    function dirtyIn(folder) {
        return vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'file' && doc.isDirty && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString());
    }
    async function saveSelected(folder, names, versions) {
        const allowed = new Set(names);
        const documents = dirtyIn(folder).filter(doc => allowed.has(path.relative(folder.uri.fsPath, doc.uri.fsPath).split(path.sep).join('/')));
        for (const doc of documents) {
            const name = path.relative(folder.uri.fsPath, doc.uri.fsPath).split(path.sep).join('/');
            if (versions.get(doc.uri.toString()) !== doc.version) throw new Error('选择后文件内容变化，请重新核对：' + name);
        }
        for (const doc of documents) {
            const name = path.relative(folder.uri.fsPath, doc.uri.fsPath).split(path.sep).join('/');
            if (!await doc.save()) throw new Error('论文文件保存失败，未开始备份；之前已保存的文件保留：' + name);
        }
    }
    async function projectFolder(target) {
        if (!vscode.workspace.isTrusted) throw new Error('请先信任本地论文工作区。');
        const folders = (vscode.workspace.workspaceFolders || []).filter(folder => folder.uri.scheme === 'file');
        if (target?.repo) {
            const folder = folders.find(item => require('./tools').samePath(item.uri.fsPath, target.repo));
            if (!folder) throw new Error('审核项目已关闭，请重新打开。');
            return folder;
        }
        if (folders.length === 1) return folders[0];
        if (!folders.length) throw new Error('请先打开论文文件夹。');
        return vscode.window.showWorkspaceFolderPick({placeHolder:'选择论文项目'});
    }
    async function finishAction(target, selectedFolder, request) {
        const folder = selectedFolder || await projectFolder(target);
        if (!folder) return {status:'cancelled'};
        const files = await vscode.workspace.findFiles(new vscode.RelativePattern(folder.uri.fsPath,'**/*.tex'),'**/{.git,.codex-review,.latex-build,clean_dir,node_modules}/**');
        const owners = files.filter(file => /^% CODEX-REVIEW-DATA /m.test(fs.readFileSync(file.fsPath,'utf8')));
        const sidecar = path.join(folder.uri.fsPath, '.codex-review', 'state.json');
        const external = fs.existsSync(sidecar);
        if (external && owners.length || !external && owners.length !== 1) throw new Error('需先核对唯一的本地审核状态，不能猜测提交范围。');
        const state = external ? '.codex-review/state.json' : path.relative(folder.uri.fsPath,owners[0].fsPath).split(path.sep).join('/');
        if (target?.owner && target.owner !== state) throw new Error('审核状态已变化，请重新打开审核页。');
        const versions = new Map(dirtyIn(folder).map(doc => [doc.uri.toString(),doc.version]));
        const dirty = dirtyIn(folder).map(doc => ({label:path.relative(folder.uri.fsPath,doc.uri.fsPath).split(path.sep).join('/'), picked:true})).filter(item => paperPath(item.label));
        const selected = dirty.length ? await vscode.window.showQuickPick(dirty, {canPickMany:true, title:'选择要保存的未保存文件', placeHolder:'已保存的源码修改和已接收成果仍按项目范围备份'}) : [];
        if (!selected) return {status:'cancelled'};
        const note = request?.purpose?.trim() || await purpose();
        if (note === undefined || !note) return {status:'cancelled'};
        if (await vscode.window.showWarningMessage('将保存所选文件，并备份此项目已接收成果及已保存的手动修改；推送成功后精简已完结记录。', {modal:true}, '继续备份') !== '继续备份') return {status:'cancelled'};
        await saveSelected(folder, selected.map(item => item.label), versions);
        const cfg = vscode.workspace.getConfiguration('localLatex');
        const result = await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'备份已接收成果及手动修改，推送成功后精简已完结记录'},() => finishReview(folder.uri.fsPath,state,
            {git:cfg.get('gitPath','git'),gh:cfg.get('ghPath','gh'),python:cfg.get('pythonPath','python')},note));
        if (result.skipped) {vscode.window.showInformationMessage(result.reason);return {status:'no_changes',...result};}
        vscode.window.showInformationMessage(`已接收成果 ${result.accepted_ids.join(', ') || '无'}；手动修改文件 ${result.manual_files.join(', ') || '无'}。源码已推送至私有 GitHub；已精简 ${result.removed_ids.length} 条已完结记录，删除 ${result.deleted_objects.length} 个无引用旧缓存；未决候选和批注保留。`);
        return {status:'completed',...result};
    }
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.finishReview',async target => {
        if (busy) return vscode.window.showWarningMessage('Git 备份尚未结束。');
        busy = true;
        try {await finishAction(target);} catch(error) {vscode.window.showErrorMessage(error.message);} finally {busy=false;}
    }));
    async function exportFinalPDF(target) {
        const folder = await projectFolder(target);
        if (!folder) return {status:'cancelled'};
        const root = folder.uri.fsPath;
        const checkSaved = () => {
            if (dirtyIn(folder).length) throw new Error('项目中有未保存的修改，请先保存后再导出。');
        };
        checkSaved();
        const roles = await require('./document_roles').call(vscode,root,'scan',undefined,run,context.globalStorageUri?.fsPath);
        const choices = finalPDFChoices(roles);
        if (!choices.length) throw new Error('当前项目中没有 .tex 文件。');
        const documents = await vscode.window.showQuickPick(choices,{canPickMany:true,title:'导出最终 PDF',
            placeHolder:'选择能独立编译的 .tex 主文件（可多选），仅导出已保存的正式正文'});
        if (!documents?.length) return {status:'cancelled'};
        const stems = documents.map(item=>path.parse(item.label).name);
        const single = documents.length === 1;
        const destination = single ? await vscode.window.showSaveDialog({title:'导出最终 PDF',saveLabel:'导出 PDF',filters:{PDF:['pdf']},
            defaultUri:vscode.Uri.file(path.join(path.dirname(root),stems[0]+'.pdf'))}) :
            (await vscode.window.showOpenDialog({title:'选择最终 PDF 输出目录',openLabel:'导出到此文件夹',canSelectFiles:false,
                canSelectFolders:true,canSelectMany:false,defaultUri:vscode.Uri.file(path.dirname(root))}))?.[0];
        if (!destination) return {status:'cancelled'};
        if (destination.scheme !== 'file' || single && !/\.pdf$/i.test(destination.fsPath)) throw new Error('请选择本地 PDF 文件或输出文件夹。');
        const dir = fs.realpathSync(single ? path.dirname(destination.fsPath) : destination.fsPath);
        if (privatePath(dir.split(path.sep).join('/'))) throw new Error('请选择编译缓存和插件内部目录以外的输出位置。');
        const names = stems.map(s=>s.toLowerCase());
        const files = single ? [destination.fsPath] : documents.map(({label},i) => {
            const duplicate = names.indexOf(names[i]) !== names.lastIndexOf(names[i]);
            return path.join(dir,(duplicate ? label.replace(/\.tex$/i,'').replaceAll('/','-') : stems[i])+'.pdf');
        });
        if (new Set(files.map(file=>file.toLowerCase())).size !== files.length) throw new Error('导出文件名有冲突，请分开导出并另存为不同名称。');
        for (const file of files) if (fs.existsSync(file)) throw new Error('目标文件已存在，请换一个名称或目录：'+file);
        checkSaved();
        const versions = new Map(vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'file' &&
            vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString()).map(doc=>[doc,doc.version]));
        await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'编译并导出最终 PDF'},async()=>{
            const pdfs = await compileFinalPDFs(vscode,folder,documents);
            checkSaved();
            for (const [doc,version] of versions) if (doc.version !== version) throw new Error('编译期间项目内容发生变化，请重新导出。');
            for (const [i,file] of files.entries()) {
                try {await fs.promises.writeFile(file,pdfs[i],{flag:'wx'});}
                catch (error) {throw new Error((i ? '已导出 '+files.slice(0,i).join('、')+'。' : '')+error.message);}
            }
        });
        void Promise.resolve(vscode.window.showInformationMessage('已导出 '+files.length+' 份最终 PDF 到 '+dir,'打开文件位置'))
            .then(choice=>choice==='打开文件位置' && vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(files[0])))
            .catch(error=>vscode.window.showErrorMessage('PDF 已导出，无法打开文件位置：'+error.message));
        return {status:'completed',pdfs:files};
    }
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.exportFinalPDF',async target => {
        try {return await exportFinalPDF(target);}
        catch(error) {vscode.window.showErrorMessage('最终 PDF 导出失败：'+error.message);return {status:'failed',error:error.message};}
    }));
    async function exportCleanSource(target, request) {
            const folder = await projectFolder(target);
            if (!folder) return {status:'cancelled'};
            if (vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && doc.isDirty && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString()))
                throw new Error('论文中有未保存的编辑，请先核对并保存后再导出。');
            const versions = new Map(vscode.workspace.textDocuments.filter(doc => doc.uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString()).map(doc => [doc.uri.toString(),doc.version]));
            const root = folder.uri.fsPath;
            const destination = request ? vscode.Uri.file(request.destination) : await vscode.window.showSaveDialog({title:'导出投稿源码及最终 PDF',saveLabel:'导出 ZIP',filters:{'ZIP':['zip']},
                defaultUri:vscode.Uri.file(path.join(path.dirname(root), path.basename(root) + '-submission.zip'))});
            if (!destination) return {status:'cancelled'};
            const python = vscode.workspace.getConfiguration('localLatex',folder.uri).get('pythonPath','python');
            const list = JSON.parse(await run(python, ['-X','utf8',path.join(__dirname,'review_archive.py'),'list-export','--repo',root], root));
            const roles=await require('./document_roles').call(vscode,root,'scan',undefined,run,context.globalStorageUri?.fsPath);
            let choices=list.map(item=>({label:item.file,picked:item.suggested,description:item.suggested ? '常见论文文件' : '其他文件，仅明确选择时导出'}));
            const roots=roles.status==='confirmed' ? [...new Set(roles.files.map(item=>item.root).filter(Boolean))] : [];
            let documents;
            if (request) {
                if (!Array.isArray(request.documents) || !request.documents.length || !Array.isArray(request.files)) throw new Error('需明确指定编译入口和导出文件。');
                const names=new Set(list.map(item=>item.file));
                if (request.documents.some(name=>typeof name!=='string' || !name.endsWith('.tex') || !names.has(name)) || request.files.some(name=>!names.has(name))) throw new Error('所选文件不在当前可导出清单中。');
                documents=request.documents.map(label=>({label}));
            } else if (roots.length) {
                documents=await vscode.window.showQuickPick(roots.map(root=>({label:root,picked:true})),{canPickMany:true,title:'选择要投稿的已确认编译文档',placeHolder:'随后逐项核对文件和共享资源'});
                if (!documents?.length) return {status:'cancelled'};
                choices=groupedExportChoices(list,roles,documents.map(item=>item.label),vscode.QuickPickItemKind.Separator);
            } else {
                documents=await vscode.window.showQuickPick(list.filter(item=>item.file.endsWith('.tex')).map(item=>({label:item.file})),
                    {canPickMany:true,title:'选择本次投稿 PDF 的编译入口',placeHolder:'请选择完整文档的入口文件'});
                if (!documents?.length) return {status:'cancelled'};
            }
            const selected = request ? request.files.map(label=>({label})) : await vscode.window.showQuickPick(choices,
                {canPickMany:true,title:'选择投稿副本包含的文件',placeHolder:'取消不导出；请排除私有文件并选择自定义依赖'});
            if (!selected) return {status:'cancelled'};
            const latexmk=vscode.workspace.getConfiguration('localLatex',folder.uri).get('latexmkPath','latexmk');
            const result = await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'编译投稿 PDF 并导出干净源码'},async()=>
                JSON.parse(await run(python, ['-X','utf8',path.join(__dirname,'review_archive.py'),'export','--repo',root,'--destination',destination.fsPath,
                    '--latexmk',latexmk,...documents.flatMap(item=>['--document',item.label]),'--selection-stdin'], root, JSON.stringify(selected.map(item=>item.label)))));
            if (result.source_changed_during_export.length || vscode.workspace.textDocuments.some(doc => doc.uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString() === folder.uri.toString() && (doc.isDirty || versions.has(doc.uri.toString()) && versions.get(doc.uri.toString()) !== doc.version)))
                return {...result,status:'source_changed'};
            if (!request && await vscode.window.showInformationMessage(`已导出源码、资源及 ${result.pdfs.length} 份最终 PDF；ZIP 不含审核锚点或插件维护文件。`,'打开压缩包位置')==='打开压缩包位置')
                await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(result.exported));
            return {...result,status:'completed'};
    }
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.exportCleanSource',async target => {
        try {
            const result=await exportCleanSource(target);
            if (result.status==='source_changed') await vscode.window.showWarningMessage('导出期间论文发生变化，请核对并重新导出到新文件：'+result.exported);
            return result;
        } catch(error) {vscode.window.showErrorMessage('投稿源码导出失败：'+error.message);return {status:'failed',error:error.message};}
    }));
    require('./plugin_control').registerArchive(context,async (root,operation)=>{
        if (operation.method==='backup_project') return backupProjectFromMcp(root, operation);
        if (operation.method==='finish_review') return finishReviewFromMcp(root,operation);
        if (operation.method==='list') {
            const folder=await projectFolder({repo:root});
            const cfg=vscode.workspace.getConfiguration('localLatex',folder.uri);
            const files=JSON.parse(await run(cfg.get('pythonPath','python'),['-X','utf8',path.join(__dirname,'review_archive.py'),'list-export','--repo',root],root));
            return {files};
        }
        if (!['export_submission','export_snapshot','restore_snapshot'].includes(operation.method)) throw new Error('未知归档操作。');
        if (typeof operation.destination!=='string' || !path.isAbsolute(operation.destination)) throw new Error('导出目标必须是明确的绝对路径。');
        if (operation.method==='export_snapshot') return exportReviewSnapshot({repo:root},operation);
        if (operation.method==='restore_snapshot') {
            if (typeof operation.archive!=='string' || !path.isAbsolute(operation.archive)) throw new Error('快照输入必须是明确的绝对路径。');
            return restoreReviewSnapshot(operation);
        }
        return exportCleanSource({repo:root},operation);
    });
    async function exportReviewSnapshot(target, request) {
            const folder=await projectFolder(target); if (!folder) return {status:'cancelled'};
            if (dirtyIn(folder).length) throw new Error('项目有未保存的编辑，请先核对并保存。');
            const versions=new Map(vscode.workspace.textDocuments.filter(doc=>doc.uri.scheme==='file' && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString()===folder.uri.toString()).map(doc=>[doc.uri.toString(),doc.version]));
            const files=await vscode.workspace.findFiles(new vscode.RelativePattern(folder.uri.fsPath,'**/*.tex'),'**/{.git,.codex-review,.latex-build,clean_dir,node_modules}/**');
            const owners=files.filter(file=>/^% CODEX-REVIEW-DATA /m.test(fs.readFileSync(file.fsPath,'utf8')));
            const external=fs.existsSync(path.join(folder.uri.fsPath,'.codex-review','state.json'));
            if (external && owners.length || !external && owners.length!==1) throw new Error('需先核对唯一的本地审核状态。');
            const state=external ? '.codex-review/state.json' : path.relative(folder.uri.fsPath,owners[0].fsPath).split(path.sep).join('/');
            if (target?.owner && target.owner!==state) throw new Error('审核状态已变化，请重新打开审核页。');
            const output=request ? vscode.Uri.file(request.destination) : await vscode.window.showSaveDialog({title:'选择新的私有审核快照文件',filters:{'ZIP':['zip']},saveLabel:'导出快照'}); if (!output) return {status:'cancelled'};
            if (await vscode.window.showWarningMessage('快照包含论文、候选和批注等私有审核数据，保存到：'+output.fsPath,{modal:true},'导出快照')!=='导出快照') return {status:'cancelled'};
            const cfg=vscode.workspace.getConfiguration('localLatex');
            const result=JSON.parse(await run(cfg.get('pythonPath','python'),['-X','utf8',path.join(__dirname,'review_archive.py'),'--git',cfg.get('gitPath','git'),'snapshot','--repo',folder.uri.fsPath,'--state',state,'--output',output.fsPath],folder.uri.fsPath));
            if (vscode.workspace.textDocuments.some(doc=>doc.uri.scheme==='file' && vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.toString()===folder.uri.toString() && (doc.isDirty || versions.has(doc.uri.toString()) && versions.get(doc.uri.toString())!==doc.version)))
                return {...result,status:'source_changed'};
            if (!request && await vscode.window.showInformationMessage('私有审核快照已保存：'+result.archive+'；未上传。','查看快照文件')==='查看快照文件')
                await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(result.archive));
            return {...result,status:'completed'};
    }
    async function restoreReviewSnapshot(request) {
            const input=request ? [vscode.Uri.file(request.archive)] : await vscode.window.showOpenDialog({title:'选择私有审核快照',canSelectMany:false,filters:{'ZIP':['zip']}}); if (!input?.length) return {status:'cancelled'};
            const destination=request ? vscode.Uri.file(request.destination) : await vscode.window.showSaveDialog({title:'选择尚不存在的恢复目录',saveLabel:'恢复到新目录'}); if (!destination) return {status:'cancelled'};
            if (await vscode.window.showWarningMessage('将私有审核快照 '+input[0].fsPath+' 恢复到新目录：'+destination.fsPath,{modal:true},'恢复到新目录')!=='恢复到新目录') return {status:'cancelled'};
            const cfg=vscode.workspace.getConfiguration('localLatex');
            const result=JSON.parse(await run(cfg.get('pythonPath','python'),['-X','utf8',path.join(__dirname,'review_archive.py'),'--git',cfg.get('gitPath','git'),'restore','--archive',input[0].fsPath,'--destination',destination.fsPath],path.dirname(destination.fsPath)));
            if (!request && await vscode.window.showInformationMessage('审核快照已恢复：'+result.restored+'；请在新目录核对，原项目未覆盖。','在新窗口打开')==='在新窗口打开')
                await vscode.commands.executeCommand('vscode.openFolder',vscode.Uri.file(result.restored),{forceNewWindow:true});
            return {...result,status:'completed'};
    }

    async function backupProjectFromMcp(root, request) {
        if (!vscode.workspace.isTrusted) throw new Error('请先信任本地论文工作区。');
        if (!Array.isArray(request.files) || !request.files.length || request.files.some(file => typeof file !== 'string' || !file) ||
            new Set(request.files).size !== request.files.length || typeof request.purpose !== 'string' || !request.purpose.trim())
            throw new Error('Git 备份需要明确且不重复的文件清单和备份目的。');
        const folder=await projectFolder({repo:root});
        if (!folder) return {status:'cancelled'};
        const canonical=fs.realpathSync(folder.uri.fsPath),cfg=vscode.workspace.getConfiguration('localLatex',folder.uri),git=cfg.get('gitPath','git');
        if (!require('./tools').samePath(canonical,root)) throw new Error('项目路径已变化，请重新读取后备份。');
        const validName=name=>paperPath(name) && !path.isAbsolute(name) && !name.split(/[\\/]/).includes('..');
        if(request.files.some(name=>!validName(name)))throw new Error('备份清单包含项目外或非论文文件。');
        const actual=fs.realpathSync((await run(git,['--no-optional-locks','rev-parse','--show-toplevel'],canonical)).trim());
        if(!require('./tools').samePath(actual,canonical))throw new Error('论文文件夹与 Git 根目录不一致，停止备份。');
        const raw=await run(git,['--no-optional-locks','status','--porcelain=v1','-z','--untracked-files=all'],canonical);
        const currentEntries=parseStatus(raw).filter(row=>row.files.every(paperPath));
        const requested=new Set(request.files),available=new Set(currentEntries.flatMap(entry=>entry.files));
        const stagedOverlap=currentEntries.filter(entry=>entry.files.some(name=>requested.has(name))&&entry.status[0]!==' '&&entry.status[0]!=='?');
        if(stagedOverlap.length)throw new Error('所选文件已有手动暂存；请先处理该暂存，未覆盖。');
        const versions=new Map(dirtyIn(folder).map(doc=>[doc.uri.toString(),doc.version]));
        const dirtyNames=dirtyIn(folder).map(doc=>path.relative(canonical,doc.uri.fsPath).split(path.sep).join('/')).filter(validName);
        const notFound=request.files.filter(name=>!available.has(name)&&!dirtyNames.includes(name));
        if(notFound.length)throw new Error('备份文件在当前项目没有已保存或未保存的修改：'+notFound.join(', '));
        const selectedNames=[...new Set([...request.files])];
        const decision=await vscode.window.showWarningMessage(
            `请确认 Git 备份范围和目的。\n项目：${canonical}\n文件：${selectedNames.join(', ')}\n目的：${request.purpose.trim()}\n将按现有项目流程提交所选修改，并同步已存在的本地提交到已配置的 origin/master。`,
            {modal:true},'确认 Git 备份');
        if(decision!=='确认 Git 备份')return {status:'cancelled',files:selectedNames};
        if(await run(git,['--no-optional-locks','status','--porcelain=v1','-z','--untracked-files=all'],canonical)!==raw)
            throw new Error('确认期间 Git 状态变化，请重新读取；未保存或提交。');
        await saveSelected(folder,selectedNames,versions);
        const plan=await inspectBackup(canonical,{git,gh:cfg.get('ghPath','gh'),allowOtherStaged:true});
        const chosen=plan.entries.filter(entry=>entry.files.every(name=>requested.has(name)));
        if(chosen.length!==plan.entries.filter(entry=>entry.files.some(name=>requested.has(name))).length)
            throw new Error('备份期间 Git 文件范围发生变化，请重新读取；未提交。');
        if(!chosen.length && plan.head===plan.remoteHead)return {status:'no_changes',files:selectedNames,head:plan.head};
        const result=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'提交并备份到已配置的私有 GitHub'},
            ()=>backupProject(plan,chosen,request.purpose.trim()));
        return {status:'completed',files:result.files,head:result.head,repository:result.repository,accepted_ids:[],manual_files:result.files};
    }
    async function finishReviewFromMcp(root, request) {
        if (!vscode.workspace.isTrusted) throw new Error('请先信任本地论文工作区。');
        if (typeof request.owner!=='string' || !request.owner || typeof request.purpose!=='string' || !request.purpose.trim())
            throw new Error('审核检查点需要精确状态归属和实际备份目的。');
        const folder=await projectFolder({repo:root});
        if (!folder) return {status:'cancelled'};
        const sidecar=path.join(root,'.codex-review','state.json');
        if(request.owner==='.codex-review/state.json') {
            if(!fs.existsSync(sidecar))throw new Error('审核状态已变化，请重新读取。');
        } else {
            const relative=request.owner.replace(/[\\/]/g,path.sep),ownerPath=path.resolve(root,relative),ownerRelative=path.relative(root,ownerPath);
            if(path.isAbsolute(request.owner)||!ownerRelative||ownerRelative==='..'||ownerRelative.startsWith('..'+path.sep)||path.isAbsolute(ownerRelative)||! /\.tex$/i.test(ownerPath))
                throw new Error('审核状态归属无效。');
            const info=fs.lstatSync(ownerPath);
            if(!info.isFile()||info.isSymbolicLink()||!fs.readFileSync(ownerPath).includes(Buffer.from('% CODEX-REVIEW-DATA ')))
                throw new Error('指定文件不再是审核状态归属，请重新读取。');
        }
        const dirtyNames=dirtyIn(folder).map(doc=>path.relative(root,doc.uri.fsPath).split(path.sep).join('/')).filter(paperPath);
        const choice=await vscode.window.showWarningMessage(`请确认检查点范围。\n项目：${root}\n审核状态：${request.owner}\n目的：${request.purpose.trim()}\n已保存成果、未备份接收和手动修改将由原检查点流程核对。${dirtyNames.length?' 未保存文件不会自动纳入，请先通过明确流程保存。':''}`,
            {modal:true},'确认备份已接收成果');
        if(choice!=='确认备份已接收成果')return {status:'cancelled'};
        const cfg=vscode.workspace.getConfiguration('localLatex',folder.uri);
        const result=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'备份已接收成果并同步私有 GitHub'},()=>finishReview(root,request.owner,
            {git:cfg.get('gitPath','git'),gh:cfg.get('ghPath','gh'),python:cfg.get('pythonPath','python')},request.purpose.trim()));
        if(result.skipped)return {status:'no_changes',...result};
        return {status:'completed',...result};
    }

    for (const [command,handler] of [['exportReviewSnapshot',exportReviewSnapshot],['restoreReviewSnapshot',()=>restoreReviewSnapshot()]]) {
        context.subscriptions.push(vscode.commands.registerCommand('localLatex.'+command,async target=>{
            try {
                const result=await handler(target);
                if (result.status==='source_changed') await vscode.window.showWarningMessage('快照期间论文发生变化，请核对后重新导出到新文件：'+result.archive);
                return result;
            } catch(error) {vscode.window.showErrorMessage('审核快照操作失败：'+error.message);return {status:'failed',error:error.message};}
        }));
    }
    context.subscriptions.push(vscode.commands.registerCommand('localLatex.backupProject',async () => {
        if (busy) return vscode.window.showWarningMessage('Git 备份尚未结束。');
        busy = true;
        try {
            const folder = await projectFolder();
            if (!folder) return;
            const cfg = vscode.workspace.getConfiguration('localLatex');
            const root = fs.realpathSync(folder.uri.fsPath), git = cfg.get('gitPath','git');
            const actual = fs.realpathSync((await run(git,['--no-optional-locks','rev-parse','--show-toplevel'],root)).trim());
            if (!require('./tools').samePath(actual, root)) throw new Error('论文文件夹与 Git 根目录不一致，停止备份。');
            const raw = await run(git,['--no-optional-locks','status','--porcelain=v1','-z','--untracked-files=all'],root);
            const entries = parseStatus(raw).filter(row => row.files.every(paperPath));
            if (fs.existsSync(path.join(root, '.codex-review', 'state.json')) || entries.some(row => row.files.some(name => {
                const file = path.join(root,name);
                if (!/\.tex$/i.test(name) || !fs.existsSync(file)) return false;
                if (fs.lstatSync(file).isSymbolicLink() || !fs.statSync(file).isFile()) throw new Error('备份不处理链接或特殊文件：' + name);
                return fs.readFileSync(file).includes(Buffer.from('% CODEX-REVIEW-DATA '));
            }))) return await finishAction(undefined, folder);
            for (const doc of dirtyIn(folder)) {
                const file = path.relative(root,doc.uri.fsPath).split(path.sep).join('/');
                if (paperPath(file) && !entries.some(row => row.files.includes(file))) entries.push({status:'未保存', file, files:[file]});
            }
            const versions = new Map(dirtyIn(folder).map(doc => [doc.uri.toString(),doc.version]));
            const picked = entries.length ? await vscode.window.showQuickPick(entries.map(entry => ({label:entry.status+' '+entry.file,picked:true,entry})),{canPickMany:true,placeHolder:'选择备份文件；所选未保存文件将在确认后保存'}) : [];
            if (!picked) return;
            if (picked.some(item => item.entry.status !== '未保存' && ![' ', '?'].includes(item.entry.status[0]))) throw new Error('所选文件已有手动暂存；请先处理该文件的暂存，未保存或覆盖。');
            const note = await purpose();
            if (note === undefined) return;
            if (await vscode.window.showWarningMessage('将保存并备份所选文件，并推送已有本地提交到已配置的私有 GitHub。', {modal:true}, '继续备份') !== '继续备份') return;
            if (await run(git,['--no-optional-locks','status','--porcelain=v1','-z','--untracked-files=all'],root) !== raw) throw new Error('选择后 Git 状态变化，请重新核对；未保存文件。');
            await saveSelected(folder, picked.flatMap(x => x.entry.files), versions);
            const plan = await inspectBackup(root,{git,gh:cfg.get('ghPath','gh'),allowOtherStaged:true});
            const names = new Set(picked.flatMap(x => x.entry.files));
            const chosen = plan.entries.filter(entry => entry.files.every(name => names.has(name)));
            if (!chosen.length && plan.head === plan.remoteHead) return vscode.window.showInformationMessage('所选文件没有已保存的变更，也没有待推送提交。');
            const result = await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'提交并备份到已配置的私有 GitHub'},() => backupProject(plan,chosen,note));
            vscode.window.showInformationMessage(`已备份所选 ${result.files.length} 个论文文件或同步已有提交：${result.head.slice(0,8)} → ${result.repository}（私有）；未选中的修改未上传，未接收任何修订。`);
        } catch (error) {vscode.window.showErrorMessage(error.message);}
        finally {busy = false;}
    }));
}
module.exports = {automaticBackup, enqueueAutomatic, automaticStatus, serializeGit, activateAutomatic, reviewWriter,groupedExportChoices,finalPDFChoices,
    onAutomatic(listener) {automaticListeners.add(listener); return {dispose() {automaticListeners.delete(listener);}};},
    restoreAutomaticStatus(root, value) {if (value && !automaticJobs.has(root) && !automaticStates.has(root)) automaticStates.set(root,value);}, activate,inspectBackup,backupProject,finishReview,commitMessage,run};
if (require.main === module) {
    if (process.argv.length !== 3 || process.argv[2] !== '--finish-review') {
        process.stderr.write('使用 --finish-review，并通过 UTF-8 stdin 提供 {project,state,purpose,git,gh,python}。\n');
        process.exitCode = 2;
    } else {
        const chunks = [];
        process.stdin.on('data',chunk=>chunks.push(chunk));
        process.stdin.on('end',async () => {
            try {
                const spec = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                const result = await finishReview(spec.project,spec.state,{git:spec.git || 'git',gh:spec.gh || 'gh',python:spec.python || 'python'},spec.purpose);
                process.stdout.write(JSON.stringify(result)+'\n');
            } catch(error) {process.stderr.write(error.message+'\n');process.exitCode=2;}
        });
    }
}
