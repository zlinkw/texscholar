'use strict';
// The registry runs inside an existing extension host. It never edits paper text.
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {EventEmitter} = require('node:events');
const {finishTransaction} = require('./review_host_transaction');
const {openLifetime, isLive} = require('./review_host_lifetime');

function endpoint() {
    return process.platform === 'win32'
        ? '\\\\.\\pipe\\texscholar-review-' + encodeURIComponent(os.userInfo().username)
        : path.join(os.tmpdir(), 'texscholar-review-' + process.getuid() + '.sock');
}
function canonical(root) {
    const real = fs.realpathSync(root);
    return process.platform === 'win32' ? real.toLowerCase() : real;
}
function defaultJournal() {
    const state = process.platform === 'win32' ? process.env.LOCALAPPDATA : process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
    if (!state || !path.isAbsolute(state)) throw new Error('无法确定本机宿主登记目录。');
    return path.join(state, 'TeXScholar', 'host-lifecycle.json');
}

function lines(socket, callback) {
    const framing = {pending:'', invalid:false, messages:0};
    socket.setEncoding('utf8');
    socket.on('data', chunk => {
        framing.pending += chunk;
        let end;
        while ((end = framing.pending.indexOf('\n')) >= 0) {
            const line = framing.pending.slice(0, end); framing.pending = framing.pending.slice(end + 1);
            try {
                const value = JSON.parse(line);
                if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('协议消息无效。');
                framing.messages++; callback(value);
            } catch (_) {framing.invalid = true; socket.destroy(); return;}
        }
    });
    return framing;
}
const send = (socket, value) => socket.write(JSON.stringify(value) + '\n');

async function openConnection(pipe, journal, identity, python, retryElection = true) {
    const projects = new Map(), sockets = new Set(), transactions = new Map(), resetReservations = new Map();
    let ownedServer, persisted, queue = Promise.resolve();
    function record(root, value) {
        const next = Object.assign(Object.create(null), persisted);
        if (value) next[root] = value;
        else delete next[root];
        const temporary = journal + '.write-' + crypto.randomUUID();
        fs.writeFileSync(temporary, JSON.stringify(next), {encoding:'utf8', flag:'wx'});
        fs.renameSync(temporary, journal);
        persisted = next;
    }
    function saved(entry) {
        return entry.legacy ? true : entry.leases.length || entry.unknown ? {leases:entry.leases, unknown:entry.unknown} : false;
    }
    async function refresh(root, entry) {
        if (entry.legacy) return;
        const generation = entry.generation;
        const connected = new Set(entry.connections.values());
        const leases = [];
        let staleLive = false;
        for (const lease of entry.leases) {
            if (connected.has(lease)) leases.push(lease);
            else if (await isLive(lease)) {leases.push(lease); staleLive = true;}
        }
        if (leases.length !== entry.leases.length) {entry.leases = leases; record(root, saved(entry));}
        const uncertain = (entry.unknown && !resetReservations.has(root)) || staleLive || entry.generation !== generation;
        if (entry.uncertain !== uncertain) {entry.uncertain = uncertain; entry.generation++;}
    }
    const server = net.createServer(socket => {
        sockets.add(socket);
        let joined = false, orderly = false, operationRoot, operationGeneration, completed;
        const inflight = new Map();
        const roots = new Set(), published = new Set();
        let lifetime;
        function state(root) {
            const entry = projects.get(root);
            return {eligible: !!entry && !resetReservations.has(root) && !entry.uncertain && !entry.pending.size && entry.members.size === 1,
                    resetting:resetReservations.has(root), uncertain: entry?.uncertain, generation: entry?.generation};
        }
        function broadcast(root) {
            const entry = projects.get(root);
            if (entry) for (const peer of entry.members) send(peer, {type:'state', root, ...state(root)});
        }
        lines(socket, message => {queue = queue.then(async () => {
            if (socket.destroyed) return;
            try {
                if (message.type === 'publish') {
                    if (operationRoot || !Number.isSafeInteger(message.id) || message.id <= 0 || !Object.keys(message).every(key => ['id','type','roots','pid','port'].includes(key)) || !Array.isArray(message.roots) || !Number.isSafeInteger(message.pid) || message.pid <= 0 || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535) throw new Error('宿主身份登记请求无效。');
                    if (lifetime && (lifetime.pid !== message.pid || lifetime.port !== message.port)) throw new Error('宿主身份已变化。');
                    if (!lifetime) lifetime = {pid:message.pid, port:message.port};
                    const requested = [...new Set(message.roots.map(canonical))];
                    if (requested.some(root => resetReservations.has(root))) throw new Error('项目数据重置正在进行；宿主登记暂不可更新。');
                    for (const root of requested) {
                        let entry = projects.get(root);
                        if (!entry) {
                            const previous = persisted[root];
                            const legacy = previous === true;
                            const stale = legacy || !previous ? [] : previous.leases;
                            const alive = [];
                            for (const lease of stale) if (await isLive(lease)) alive.push(lease);
                            if (socket.destroyed) return;
                            const unknown = !legacy && !!previous?.unknown;
                            entry = {members:new Set(), pending:new Set(), connections:new Map(), leases:alive, generation:0, legacy, unknown, uncertain:legacy || unknown || alive.length > 0, marked:true};
                            projects.set(root, entry);
                        } else await refresh(root, entry);
                        if (socket.destroyed) return;
                        if (!published.has(root)) {
                            // Reconnect the same live host after broker exit. An old
                            // socket must not become a second lease for that host.
                            if (![...entry.connections.values()].some(lease => lease.pid === lifetime.pid && lease.port === lifetime.port))
                                entry.leases = entry.leases.filter(lease => lease.pid !== lifetime.pid || lease.port !== lifetime.port);
                            entry.leases.push(lifetime); entry.connections.set(socket, lifetime); entry.pending.add(socket); entry.generation++; published.add(root);
                            record(root, saved(entry));
                            await refresh(root, entry);
                        }
                    }
                    for (const root of projects.keys()) broadcast(root);
                    send(socket, {id:message.id, ok:true});
                } else if (message.type === 'join') {
                    if (operationRoot || !Array.isArray(message.roots)) throw new Error('宿主登记请求无效。');
                    const requested = [...new Set(message.roots.map(canonical))];
                    if (requested.some(root => resetReservations.has(root))) throw new Error('项目数据重置正在进行；宿主登记暂不可更新。');
                    const requestedSet = new Set(requested);
                    const staged = new Map();
                    for (const root of requested) {
                        const entry = projects.get(root);
                        if (!entry || !published.has(root)) throw new Error('宿主身份尚未登记。');
                        staged.set(root, entry);
                    }
                    for (const root of roots) {
                        if (requestedSet.has(root)) continue;
                        const entry = projects.get(root);
                        entry.members.delete(socket); entry.pending.delete(socket); entry.connections.delete(socket); entry.generation++; roots.delete(root); published.delete(root);
                        entry.leases = entry.leases.filter(lease => lease !== lifetime);
                        try {record(root, saved(entry));} catch (error) {entry.uncertain = true; throw error;}
                    }
                    for (const [root, entry] of staged) {
                        projects.set(root, entry);
                        entry.pending.delete(socket);
                        if (!roots.has(root)) {entry.members.add(socket); entry.generation++; roots.add(root);}
                    }
                    joined = true;
                    for (const root of projects.keys()) broadcast(root);
                    send(socket, {id:message.id, ok:true});
                } else if (message.type === 'plugin-management' || message.type === 'editor-command') {
                    const command=message.type === 'editor-command';
                    if (joined || lifetime || published.size || command && (!message.operation || typeof message.operation !== 'object') || !command && !(message.method==='status'||message.method==='recover'||message.method==='reset'))
                        throw new Error('宿主管理请求无效。');
                    const root=canonical(message.root),entry=projects.get(root);
                    if (entry) await refresh(root,entry);
                    if (!entry || socket.destroyed)
                        throw new Error('宿主管理需要唯一且空闲的编辑器窗口。');
                    if ((command || message.method!=='status') && (entry.pending.size || entry.members.size!==1))
                        throw new Error('宿主管理需要唯一且空闲的编辑器窗口。');
                    const resettingCommand=command && message.operation.action==='reset_project';
                    const uiCommand=command && ['ui_command','show_plugin_view'].includes(message.operation.action);
                    if (command && !resettingCommand && !uiCommand && !state(root).eligible)
                        throw new Error('编辑器命令要求当前宿主登记有效且没有并发事务。');
                    if (!command && message.method==='reset' && [...transactions.values()].some(item=>item.root===root))
                        throw new Error('已有宿主管理操作正在进行。');
                    const host=[...entry.members][0],request=crypto.randomUUID();
                    joined=true;operationRoot=root;operationGeneration=entry.generation;
                    roots.add(root);
                    transactions.set(request,{host,operation:socket,id:message.id,root,generation:entry.generation,management:!command||resettingCommand,command,uiCommand,method:resettingCommand?'reset':command?'editor-command':message.method});
                    send(host,{type:'transaction',request,root,generation:entry.generation,management:!command,command,uiCommand,operation:command?message.operation:undefined,method:command?'editor-command':message.method});
                } else if (message.type === 'reset-role-check') {
                    const root=canonical(message.root), entry=projects.get(root), reservation=resetReservations.get(root);
                    if (joined || !entry || !reservation || reservation.token!==message.token || reservation.generation!==entry.generation ||
                        entry.pending.size || entry.members.size!==1 || !entry.members.has(reservation.socket) || message.role_plan?.kind!=='profile-check')
                        throw new Error('项目重置角色核验资格无效；未保存。');
                    joined=true;operationRoot=root;operationGeneration=entry.generation;
                    const request=crypto.randomUUID();
                    transactions.set(request,{host:reservation.socket,operation:socket,id:message.id,root,generation:entry.generation,role:true,resetRole:true});
                    send(reservation.socket,{type:'transaction',request,root,generation:entry.generation,role:true,resetRole:true,role_plan:message.role_plan});
                } else if (message.type === 'check-project-reset') {
                    const root=canonical(message.root),entry=projects.get(root),reservation=resetReservations.get(root);
                    if (!reservation || reservation.socket!==socket || !entry || reservation.generation!==entry.generation || entry.pending.size || entry.members.size!==1 || !entry.members.has(socket))
                        throw new Error('项目重置资格已变化；未保存角色。');
                    send(socket,{id:message.id,ok:true,generation:entry.generation});
                } else if (message.type === 'reserve-review-transaction') {
                    const validReservation = !joined && !lifetime && !published.size && Number.isSafeInteger(message.id) && message.id > 0 && typeof message.root === 'string' && Object.keys(message).every(key => ['id','type','root'].includes(key));
                    if (!validReservation) throw new Error('审核事务请求无效或宿主资格不明。');
                    const root = canonical(message.root), entry = projects.get(root);
                    if(resetReservations.has(root))throw new Error('项目数据重置正在进行；审核写入未启动。');
                    if (entry) await refresh(root, entry);
                    if (socket.destroyed) throw new Error('宿主资格已变化；未提交正文。');
                    if (!entry || entry.uncertain || entry.pending.size || entry.members.size !== 1) throw new Error('宿主资格已失效或存在多个宿主；未提交正文。');
                    joined = true; operationRoot = root; operationGeneration = entry.generation;
                    for (const project of projects.keys()) broadcast(project);
                    send(socket, {id:message.id, ok:true, generation:operationGeneration});
                } else if (message.type === 'apply-review-transaction' || message.type === 'apply-legacy-review' || message.type === 'apply-review-migration' || message.type === 'apply-role-metadata' || message.type === 'plugin-operation') {
                    const plugin = message.type === 'plugin-operation';
                    const legacy = message.type === 'apply-legacy-review', migration = message.type === 'apply-review-migration', role = message.type === 'apply-role-metadata';
                    if ((plugin && (!message.operation || typeof message.operation !== 'object')) || (!plugin && !legacy && !migration && !role && !/^[a-f0-9]{64}$/.test(message.state_sha || '')) || (!plugin && !role && !/^[a-f0-9]{64}$/.test(message.commit || '')) || (role && (!message.role_plan || typeof message.role_plan !== 'object')) || (message.recover !== undefined && typeof message.recover !== 'boolean'))
                        throw new Error('审核事务请求无效或宿主资格不明。');
                    const root = canonical(message.root), entry = projects.get(root);
                    if (resetReservations.has(root)) throw new Error('项目数据重置正在进行；审核写入未启动。');
                    if (entry && !joined) await refresh(root, entry);
                    if (socket.destroyed) throw new Error('宿主资格已变化；未提交正文。');
                    if (joined && (operationRoot !== root || operationGeneration !== entry?.generation))
                        throw new Error('宿主资格已变化；未提交正文。');
                    if (!entry || entry.uncertain || entry.pending.size || entry.members.size !== 1) throw new Error('宿主资格已失效或存在多个宿主；未提交正文。');
                    if (!joined) {joined = true; operationRoot = root; operationGeneration = entry.generation;}
                    for (const project of projects.keys()) broadcast(project);
                    const host = [...entry.members][0], request = crypto.randomUUID();
                    transactions.set(request, {host, operation:socket, id:message.id, root, generation:entry.generation, stateSha:message.state_sha, commit:message.commit, legacy, migration, role, plugin, header:role && message.role_plan.kind === 'header-metadata'});
                    send(host, {type:'transaction', request, root, generation:entry.generation, state_sha:message.state_sha, commit:message.commit, plugin, operation:message.operation, legacy, migration, role, role_plan:message.role_plan, recover:message.recover === true});
                } else if (message.type === 'check-review-reservation') {
                    const root = canonical(message.root), current = state(root);
                    if (!joined || operationRoot !== root || !current.eligible || operationGeneration !== current.generation)
                        throw new Error('宿主资格已变化；未提交正文。');
                    send(socket, {id:message.id, ok:true, generation:operationGeneration});
                } else if (message.type === 'transaction-result') {
                    const transaction = transactions.get(message.request);
                    if (!transaction || transaction.host !== socket) throw new Error('审核事务回执无效。');
                    transactions.delete(message.request);
                    const current = state(transaction.root);
                    const currentEntry=projects.get(transaction.root);
                    const resetCompleted=transaction.management && transaction.method==='reset'
                        && !current.resetting && current.generation===transaction.generation+1;
                    const resetCancelled=transaction.management && transaction.method==='reset' && message.ok===true
                        && message.result?.status==='cancelled' && !current.resetting && current.generation===transaction.generation;
                    const resetRoleValid=transaction.resetRole && resetReservations.get(transaction.root)?.socket===socket
                        && current.resetting && current.generation===transaction.generation && currentEntry?.members.size===1 && !currentEntry.pending.size;
                    if (transaction.resetRole ? !resetRoleValid : transaction.management || transaction.command
                        ? !currentEntry?.members.has(socket)
                            || (transaction.management && transaction.method!=='status' && currentEntry.members.size!==1)
                            || (transaction.command && transaction.method!=='reset' && !transaction.uiCommand && (!current.eligible || current.generation!==transaction.generation))
                            || (transaction.management && transaction.method==='reset' && !resetCompleted && !resetCancelled)
                        : !current.eligible || current.generation !== transaction.generation)
                        send(transaction.operation, {id:transaction.id, ok:false, error:'宿主资格已变化；事务保留待核对。'});
                    else {
                        if (message.ok === true && transaction.header) transaction.operation.headerChanged = true;
                        if (message.ok === true && !transaction.legacy && !transaction.migration && !transaction.role && !transaction.plugin && !transaction.management) transaction.operation.completedReview = transaction;
                        send(transaction.operation, {id:transaction.id, ok:message.ok === true,
                            ...(message.ok === true ? {result:message.result, generation:transaction.generation} : {error:message.error || '宿主事务失败。'})});
                    }
                } else if (message.type === 'finalize-review-transaction') {
                    completed = socket.completedReview;
                    if (!completed || completed.operation !== socket || completed.stateSha !== message.state_sha || completed.commit !== message.commit)
                        throw new Error('审核事务最终提交请求无效。');
                    const current = state(completed.root);
                    if (!current.eligible || current.generation !== completed.generation)
                        throw new Error('宿主资格已变化；事务保留待核对。');
                    const result = finishTransaction(completed.root, completed.stateSha, completed.commit, message.final, python);
                    delete socket.completedReview;
                    send(socket, {id:message.id, ok:true, result});
                } else if (message.type === 'acquire' || message.type === 'check') {
                    const root = canonical(message.root), entry = projects.get(root);
                    if (entry && message.type === 'acquire') await refresh(root, entry);
                    const current = state(root);
                    if (!joined || !roots.has(root) || !current.eligible || (message.type === 'check' && message.generation !== current.generation))
                        throw new Error('宿主资格已失效或存在多个宿主；未提交正文。');
                    send(socket, {id:message.id, ok:true, generation:entry.generation});
                } else if (message.type === 'prepare-project-reset') {
                    const root = canonical(message.root), entry = projects.get(root);
                    const existing = resetReservations.get(root);
                    if (existing?.socket === socket && entry && existing.generation === entry.generation) {
                        send(socket, {id:message.id, ok:true, generation:entry.generation, token:existing.token, resumed:true});
                        return;
                    }
                    const control=message.controlRequest && transactions.get(message.controlRequest);
                    const controlledReset=control?.management && control.method==='reset' && control.host===socket && control.root===root;
                    const resumeReset=existing?.socket===socket && entry && roots.has(root) && entry.members.size===1 && !entry.pending.size;
                    if (entry && !resumeReset) await refresh(root, entry);
                    const current = state(root);
                    if (!joined || (!roots.has(root) && !controlledReset) || (!resumeReset && !current.eligible) || entry.pending.size || entry.members.size !== 1 || resetReservations.has(root))
                        throw new Error('审核宿主不处于唯一且空闲状态；项目数据未清除。');
                    if (message.controlRequest && (!control?.management || control.method!=='reset' || control.host!==socket || control.root!==root))
                        throw new Error('重置控制请求无效。');
                    if ([...transactions.values()].some(transaction => transaction.root === root && transaction!==control))
                        throw new Error('项目审核事务仍在运行；项目数据未清除。');
                    const reservation={socket,generation:entry.generation,token:crypto.randomUUID(),priorUnknown:resumeReset?existing.priorUnknown:entry.unknown};
                    resetReservations.set(root,reservation);
                    entry.unknown=true;
                    try {record(root,saved(entry));}
                    catch(error){entry.unknown=reservation.priorUnknown;resetReservations.delete(root);throw error;}
                    broadcast(root);
                    send(socket, {id:message.id, ok:true, generation:entry.generation, token:reservation.token});
                } else if (message.type === 'complete-project-reset') {
                    const root=canonical(message.root),entry=projects.get(root),reservation=resetReservations.get(root);
                    if(!reservation||reservation.socket!==socket||!entry||reservation.generation!==entry.generation||entry.pending.size||entry.members.size!==1)
                        throw new Error('项目重置登记已失效；请保留数据并重新核对。');
                    entry.unknown=reservation.priorUnknown;
                    try {record(root,saved(entry));}
                    catch(error){entry.unknown=true;throw error;}
                    resetReservations.delete(root);
                    entry.uncertain=reservation.priorUnknown;entry.generation++;broadcast(root);
                    send(socket,{id:message.id,ok:true,generation:entry.generation});
                } else if (message.type === 'cancel-project-reset') {
                    const root=canonical(message.root),reservation=resetReservations.get(root);
                    if(reservation?.socket===socket){
                        const entry=projects.get(root);
                        if(entry){entry.unknown=reservation.priorUnknown;try{record(root,saved(entry));}catch(error){entry.unknown=true;throw error;}}
                        resetReservations.delete(root);
                        if(entry){entry.generation++;broadcast(root);}
                    }
                    send(socket,{id:message.id,ok:true});
                } else if (message.type === 'resolve-stale') {
                    const root = canonical(message.root), entry = projects.get(root);
                    if (entry && !entry.legacy) await refresh(root, entry);
                    if (entry?.legacy) {
                        const connected = new Set(entry.connections.values());
                        for (const lease of entry.leases) {
                            if (!connected.has(lease) && await isLive(lease)) throw new Error('仍有存活宿主；未恢复写入。');
                        }
                    }
                    if (socket.destroyed) throw new Error('宿主资格已变化；未恢复写入。');
                    if (!joined || !roots.has(root) || !entry?.uncertain || (!entry.legacy && (!entry.unknown || entry.leases.length !== entry.connections.size)) || entry.pending.size || entry.members.size !== 1)
                        throw new Error('宿主状态不满足人工核对条件；未恢复写入。');
                    resetReservations.delete(root);
                    entry.legacy = false; entry.unknown = false; entry.leases = [lifetime]; record(root, saved(entry));
                    entry.uncertain = false; entry.generation++; broadcast(root);
                    send(socket, {id:message.id, ok:true, generation:entry.generation});
                } else if (message.type === 'leave') {
                    let failure;
                    for (const root of published) {
                        const entry = projects.get(root);
                        if(resetReservations.get(root)?.socket===socket){
                            entry.unknown=true;entry.uncertain=true;resetReservations.delete(root);
                            try{record(root,saved(entry));}catch(error){entry.unknown=true;entry.uncertain=true;failure=error;}
                        }
                        entry.members.delete(socket); entry.pending.delete(socket); entry.connections.delete(socket); entry.generation++;
                        entry.leases = entry.leases.filter(lease => lease !== lifetime);
                        try {record(root, saved(entry));} catch (error) {entry.uncertain = true; failure = error;}
                        broadcast(root);
                    }
                    roots.clear(); published.clear(); orderly = true;
                    send(socket, failure ? {id:message.id, ok:false, error:failure.message} : {id:message.id, ok:true});
                    socket.end();
                } else throw new Error('未知宿主登记请求。');
            } catch (error) {
                if (message.type === 'join') {
                    for (const root of roots) {const entry = projects.get(root); entry.unknown = true; entry.uncertain = true; entry.generation++; try {record(root, saved(entry));} catch (failure) {console.error('宿主状态持久化失败：', failure);}}
                    for (const root of projects.keys()) broadcast(root);
                }
                send(socket, {id:message.id, ok:false, error:error.message});
            }
        });});
        socket.on('error', () => {});
        socket.on('close', () => {
            sockets.delete(socket);
            for (const [root,reservation] of resetReservations) if(reservation.socket===socket) {
                const entry=projects.get(root);
                if(entry){entry.unknown=true;entry.uncertain=true;entry.generation++;try{record(root,saved(entry));}catch(error){console.error('项目重置状态持久化失败：',error);}broadcast(root);}
            }
            for (const [request, transaction] of transactions) {
                if (transaction.host === socket) {
                    send(transaction.operation, {id:transaction.id, ok:false, error:'宿主连接已断开；事务保留待核对。'});
                    transactions.delete(request);
                } else if (transaction.operation === socket) {
                    transactions.delete(request);
                }
            }
            if (operationRoot && socket.headerChanged) {
                const entry = projects.get(operationRoot);
                if (entry) for (const peer of entry.members) send(peer, {type:'header-settled',root:operationRoot});
            }
            for (const root of published) {
                const entry = projects.get(root); entry.members.delete(socket); entry.pending.delete(socket); entry.connections.delete(socket); entry.generation++;
                if (entry.unknown && !resetReservations.has(root)) entry.uncertain = true;
                if (!orderly) entry.uncertain = true;
                broadcast(root);
            }
            for (const root of projects.keys()) broadcast(root);
        });
    });
    await new Promise((resolve, reject) => {
        server.once('error', error => error.code === 'EADDRINUSE' ? resolve() : reject(error));
        server.listen(pipe, () => {ownedServer = server; resolve();});
    });
    if (ownedServer) {
        try {
            const directory = path.dirname(journal);
            fs.mkdirSync(directory, {recursive:true});
            const entry = fs.lstatSync(directory);
            if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('宿主登记目录不是普通目录。');
            try {
                const file = fs.lstatSync(journal);
                if (!file.isFile() || file.isSymbolicLink()) throw new Error('宿主登记不是普通文件。');
                const value = JSON.parse(fs.readFileSync(journal, 'utf8'));
                if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(item => item !== true && (!item || typeof item !== 'object' || Array.isArray(item) || (item.unknown !== undefined && typeof item.unknown !== 'boolean') || !Array.isArray(item.leases) || item.leases.some(lease => !lease || !Number.isSafeInteger(lease.pid) || lease.pid <= 0 || !Number.isInteger(lease.port) || lease.port < 1 || lease.port > 65535))))
                    throw new Error('宿主登记损坏，请先核对。');
                persisted = Object.assign(Object.create(null), value);
            } catch (error) {
                if (error.code !== 'ENOENT') throw error;
                persisted = Object.create(null);
                fs.writeFileSync(journal, '{}', {encoding:'utf8', flag:'wx'});
            }
        } catch (error) {await new Promise(resolve => ownedServer.close(resolve)); throw error;}
    }
    const socket = net.createConnection(pipe);
    try {await new Promise((resolve, reject) => {socket.once('connect', resolve); socket.once('error', reject);});}
    catch (error) {
        socket.destroy();
        if (ownedServer) await new Promise(resolve => ownedServer.close(resolve));
        // The broker can exit after EADDRINUSE but before connect. Repeat only
        // this pre-registration election once; never replay a project write.
        if (!ownedServer && retryElection && ['ENOENT','ECONNREFUSED'].includes(error.code))
            return openConnection(pipe,journal,identity,python,false);
        throw error;
    }
    let serial = 0, closed = false;
    const waiting = new Map(), states = new Map(), events = new EventEmitter();
    lines(socket, message => {
        if (message.type === 'state') {states.set(message.root, message); events.emit('state', message); return;}
        if (message.type === 'header-settled') {events.emit('headerSettled', message.root); return;}
        if (message.type === 'transaction') {
            if (!events.emit('transaction', message)) send(socket, {type:'transaction-result', request:message.request, ok:false, error:'宿主事务处理器不可用。'});
            return;
        }
        const request = waiting.get(message.id);
        if (!request) return;
        waiting.delete(message.id);
        message.ok ? request.resolve(message) : request.reject(new Error(message.error));
    });
    socket.on('error', () => {});
    socket.on('close', () => {
        closed = true;
        for (const root of states.keys()) events.emit('state', {type:'state', root, eligible:false, uncertain:true, disconnected:true});
        states.clear();
        for (const item of waiting.values()) item.reject(new Error('宿主连接已断开；未提交正文。'));
        waiting.clear();
        events.emit('disconnect');
    });
    function request(type, data = {}) {
        if (closed) return Promise.reject(new Error('宿主连接已断开；未提交正文。'));
        const id = ++serial;
        return new Promise((resolve, reject) => {waiting.set(id, {resolve,reject}); send(socket, {id,type,...data});});
    }
    return {
        async join(roots) {
            if (roots.some(root => resetReservations.has(canonical(root)))) throw new Error('项目数据重置正在进行；宿主登记暂不可更新。');
            await request('publish', {roots, pid:identity.pid, port:identity.port});
            return request('join', {roots});
        },
        acquire: root => request('acquire', {root}),
        prepareProjectReset: (root,controlRequest) => request('prepare-project-reset', {root,controlRequest}),
        checkProjectReset: root => request('check-project-reset',{root}),
        completeProjectReset: root => request('complete-project-reset',{root}),
        cancelProjectReset: root => request('cancel-project-reset',{root}),
        check: (root, generation) => request('check', {root,generation}),
        resolveStale: root => request('resolve-stale', {root}),
        state: root => states.get(canonical(root)),
        onState: callback => {events.on('state', callback); return () => events.off('state', callback);},
        onHeaderSettled: callback => {events.on('headerSettled', callback); return () => events.off('headerSettled', callback);},
        onDisconnect: callback => {events.on('disconnect', callback); return () => events.off('disconnect', callback);},
        onTransaction: callback => {
            if (events.listenerCount('transaction')) throw new Error('宿主事务处理器已登记。');
            const listener = message => Promise.resolve().then(() => callback(message)).then(
                result => send(socket, {type:'transaction-result', request:message.request, ok:true, result}),
                error => send(socket, {type:'transaction-result', request:message.request, ok:false, error:error.message}));
            events.on('transaction', listener); return () => events.off('transaction', listener);
        },
        async disconnect() {
            if (!closed) await new Promise(resolve => {socket.once('close', resolve); socket.destroy();});
            if (ownedServer) await new Promise(resolve => ownedServer.close(resolve));
        },
        async close() {
            try {if (!closed) await request('leave');}
            finally {
                if (ownedServer) {
                    const stopped = new Promise(resolve => ownedServer.close(resolve));
                    for (const peer of sockets) peer.destroy();
                    await stopped;
                }
            }
        }
    };
}

async function openRegistry(pipe = endpoint(), journal = defaultJournal(), python = 'python') {
    const identity = await openLifetime(), events = new EventEmitter();
    let connection, ready, stopped = false, roots = [], epoch = 0, transaction;
    function bind(value) {
        connection = value;
        const generation = ++epoch;
        value.onState(state => events.emit('state', {...state, generation:generation * 2 ** 32 + state.generation}));
        value.onHeaderSettled(root => events.emit('headerSettled', root));
        value.onTransaction(message => {
            if (!transaction) throw new Error('宿主事务处理器不可用。');
            return transaction({...message, generation:generation * 2 ** 32 + message.generation});
        });
        value.onDisconnect(() => {
            if (stopped) return;
            ready = openConnection(pipe, journal, identity, python).then(async next => {
                if (stopped) {await next.close(); return;}
                bind(next);
                await next.join(roots);
            });
            ready.catch(error => events.emit('state', {eligible:false, uncertain:true, disconnected:true, error:error.message}));
        });
    }
    try {bind(await openConnection(pipe, journal, identity, python)); ready = Promise.resolve();}
    catch (error) {await identity.close(); throw error;}
    return {
        async join(next) {await ready;if(next.some(root=>connection.state(root)?.resetting))throw new Error('项目数据重置正在进行；宿主登记暂不可更新。');roots = [...next]; return connection.join(roots);},
        async acquire(root) {await ready; const result = await connection.acquire(root); return {...result, generation:epoch * 2 ** 32 + result.generation};},
        async prepareProjectReset(root,controlRequest) {await ready; return connection.prepareProjectReset(root,controlRequest);},
        async checkProjectReset(root) {await ready; return connection.checkProjectReset(root);},
        async completeProjectReset(root) {await ready; return connection.completeProjectReset(root);},
        async cancelProjectReset(root) {await ready; return connection.cancelProjectReset(root);},
        async check(root, generation) {
            if (stopped || Math.floor(generation / 2 ** 32) !== epoch) throw new Error('宿主资格已失效或连接已断开；未提交正文。');
            return connection.check(root, generation % 2 ** 32);
        },
        async resolveStale(root) {await ready; return connection.resolveStale(root);},
        state: root => {const state = connection.state(root); return state && {...state, generation:epoch * 2 ** 32 + state.generation};},
        onState: callback => {events.on('state', callback); return () => events.off('state', callback);},
        onHeaderSettled: callback => {events.on('headerSettled', callback); return () => events.off('headerSettled', callback);},
        onTransaction: callback => {
            if (transaction) throw new Error('宿主事务处理器已登记。');
            transaction = callback; return () => {transaction = undefined;};
        },
        async disconnect() {stopped = true; await ready; try {await connection.disconnect();} finally {await identity.close();}},
        async close() {stopped = true; try {await ready; await connection.close();} finally {await identity.close();}}
    };
}

module.exports = {openRegistry};
