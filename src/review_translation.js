'use strict';
const {createHash} = require('node:crypto');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const path = require('node:path');
const {environment} = require('./tools');

// There is one outstanding line per process. A lost response is never replayed.
function createWorkers(config, vscode, displayText) {
    const workers = new Set();
    function start(command) {
        const child = spawn(command, ['-B','-X','utf8',path.join(__dirname,'review_translate.py'),'--worker'],
            {cwd:__dirname, env:environment(), windowsHide:true});
        let pending, stderr = '';
        const ready = new Promise((resolve,reject)=>{pending={resolve,reject};});
        const worker = {command, child, ready};
        workers.add(worker);
        function fail(error) {
            workers.delete(worker);
            clearTimeout(worker.timer);
            pending?.reject(error);
            pending=undefined;
            child.stdin.end();
        }
        child.stderr.setEncoding('utf8').on('data',data=>{stderr+=data;});
        child.on('error',fail);
        child.stdin.on('error',fail);
        child.on('close',code=>fail(new Error(stderr.trim() || '翻译进程已退出，退出码 '+code)));
        createInterface({input:child.stdout}).on('line', line=>{
            if (!pending) return fail(new Error('翻译进程返回了额外结果。'));
            pending.resolve(line);
            pending=undefined;
        });
        worker.send = payload=>new Promise((resolve,reject)=>{
            if (!workers.has(worker)) return reject(new Error('翻译进程已关闭，请手动重试。'));
            pending={resolve,reject};
            child.stdin.write(JSON.stringify(payload)+'\n');
        });
        return worker;
    }
    function stop(worker) {
        clearTimeout(worker.timer);
        workers.delete(worker);
        worker.child.stdin.end();
    }
    return {
        dispose() { for(const worker of workers) stop(worker); },
        async acquire() {
            const command=config().get('pythonPath','python');
            const worker=[...workers].find(w=>!w.busy && w.command===command) || start(command);
            worker.busy=true;
            clearTimeout(worker.timer);
            if (await worker.ready!=='ready' || !workers.has(worker)) {
                stop(worker);
                throw new Error('翻译进程初始化失败。');
            }
            return {
                release() {
                    worker.busy=false;
                    // Allow time to read a paragraph and its alternatives between clicks.
                    if (workers.has(worker)) worker.timer=setTimeout(()=>stop(worker),120000);
                },
                async translateMany(items,provider) {
                    const http=vscode.workspace.getConfiguration('http');
                    const proxy=['google','googleapi'].includes(provider) ? null :
                        http.get('proxySupport')==='off' ? '' : http.get('proxy') || null;
                    const request=items.map(({kind,option,text},i)=>({key:String(i),kind,option,
                        text:kind==='title'?text:displayText(text)}));
                    const result=JSON.parse(await worker.send({provider,proxy,items:request}));
                    if(result.provider!==provider) throw new Error('翻译来源不一致，已停止显示。');
                    return request.map(({key})=>result.errors[key] ?
                        {error:result.errors[key],httpStatus:result.httpStatus,retryAfter:result.retryAfter} :
                        typeof result.results[key]==='string' ?
                            {text:result.results[key],noTranslation:result.skipped[key],warning:result.warnings[key]} :
                            {error:'翻译服务未返回该段译文，请重试。'});
                }
            };
        }
    };
}

// workspaceState is local to this VS Code workspace. Keep the persisted value
// small because VS Code serializes the extension's memento as a unit.
const cacheName='reviewTranslations.v1', cacheBytes=1024*1024;
function translationCache(storage,log) {
    const saved=new Map(storage?.get(cacheName,[]));
    const size=(key,text)=>Buffer.byteLength(JSON.stringify([key,text]))+1;
    let bytes=1;
    for(const [key,text] of saved) bytes+=size(key,text);
    return {
        get:key=>saved.get(key),
        write(entries) {
            if(!storage || !entries.length) return;
            for(const [key,value] of entries) {
                const cost=size(key,value);
                if(cost>=cacheBytes) continue;
                if(saved.has(key)) bytes-=size(key,saved.get(key));
                saved.set(key,value);bytes+=cost;
                while(bytes>cacheBytes) {
                    const [old,text]=saved.entries().next().value;
                    bytes-=size(old,text);saved.delete(old);
                }
            }
            storage.update(cacheName,[...saved]).then(undefined,error=>log('本地译文缓存写入失败：'+error.message));
        }
    };
}

function retryDelay(header) {
    if (header && /^\d+$/.test(header)) return Number(header)*1000;
    const date=Date.parse(header);
    return Number.isFinite(date) ? Math.max(0,date-Date.now()) : 30000;
}

// Each provider has a common budget for the PDF, workbench, question and title
// consumers. Cancellation removes a subscriber, not another view's request.
function createQueue(services, storage, log=()=>{}) {
    const lanes=new Map(), flights=new Map();
    let disposed=false, cache;
    function live(task) {
        task.users=task.users.filter(user=>user.current());
        return task.users.length>0;
    }
    function finish(task,result) {
        if(flights.get(task.key)===task) flights.delete(task.key);
        task.resolve(result);
    }
    function wake(lane, earliest=0) {
        if(disposed || lane.starting || !lane.queue.length || lane.busy>=(lane.slow?1:2)) return;
        const when=Math.max(earliest,lane.next);
        if (lane.timer && lane.scheduled<=when) return;
        clearTimeout(lane.timer);
        lane.scheduled=when;
        lane.timer=setTimeout(()=>{lane.timer=undefined;void pump(lane);},Math.max(0,when-performance.now()));
    }
    function blocked(lane,manual) {
        if(lane.verify && !manual) return '该来源要求验证，已暂停自动翻译。请核对来源后手动重试。';
        const seconds=Math.ceil((lane.until-Date.now())/1000);
        if(seconds>0) return 'HTTP 429：翻译服务限流，请在 '+seconds+' 秒后手动重试。';
    }
    function prune(lane) {
        lane.queue=lane.queue.filter(task=>{
            if(!live(task)) {finish(task);return false;}
            const reason=blocked(lane,task.users.some(u=>u.manual));
            if(reason) {finish(task,{error:reason});return false;}
            task.priority=Math.min(...task.users.map(u=>u.priority));
            return true;
        });
    }
    async function pump(lane) {
        lane.starting=true;
        let transport, batch, earliest;
        try {
            prune(lane);
            if(!lane.queue.length) return;
            if(lane.busy && lane.queue.every(task=>task.priority===3)) return;
            if(performance.now()<lane.next) return;
            if(services.workers) transport=await services.workers.acquire();
            if(disposed) return;
            prune(lane);
            if(!lane.queue.length) return;
            if((lane.busy && lane.slow) || performance.now()<lane.next) return;
            lane.queue.sort((a,b)=>a.priority-b.priority);
            const {repo,provider,priority,queued}=lane.queue[0];
            // A briefly visible intermediate card shouldn't spend a network slot.
            // Count worker startup and provider pacing towards this dwell time.
            if(priority>0 && performance.now()<queued+160) {
                earliest=queued+160;
                return;
            }
            // Reserve the second slot for foreground work. Query-string
            // providers keep individual excerpts rather than growing the URL.
            const single=['google','googleapi'].includes(provider);
            batch=[];
            let chars=0;
            for(const task of lane.queue) {
                if(task.repo!==repo || (task.priority===3)!==(priority===3)) continue;
                if(batch.length && (single || batch.length===4 || chars+task.item.text.length>5000)) break;
                chars+=task.item.text.length;
                batch.push(task);
            }
            lane.queue=lane.queue.filter(task=>!batch.includes(task));
            lane.busy++;
            lane.starting=false;
            const started=performance.now(), verifying=lane.verify;
            lane.next=started+(lane.slow?1000:500);
            wake(lane);
            const items=batch.map(t=>t.item);
            const rows=await (transport || services).translateMany(items,provider,repo);
            if(rows.length!==batch.length) throw new Error('翻译返回条数不一致，请重试。');
            const elapsed=performance.now()-started;
            const limited=rows.find(r=>r.httpStatus===429);
            const denied=rows.some(r=>r.httpStatus===401 || r.httpStatus===403);
            if(limited) lane.until=Math.max(lane.until,Date.now()+retryDelay(limited.retryAfter));
            if(denied) lane.verify=true;
            else if(verifying && rows.every(r=>!r.error && !r.noTranslation)) lane.verify=false;
            if(limited || denied) {
                // Remaining excerpts from the same click aren't a new manual retry.
                const error=blocked(lane,false) || limited.error;
                for(const task of lane.queue.splice(0)) finish(task,live(task) ? {error} : undefined);
            }
            if(limited || denied || elapsed>2000 || rows.some(r=>r.error)) {
                lane.slow=2;
                lane.next=Math.max(lane.next,started+1000);
            } else if(lane.slow) lane.slow--;
            const saved=[];
            batch.forEach((task,i)=>{
                const result=rows[i];
                if(live(task) && result.text && !result.warning && !result.error && !result.noTranslation)
                    saved.push([task.key,result.text]);
                finish(task,result);
            });
            cache.write(saved);
            log(JSON.stringify({stage:'translation',provider,items:items.length,ms:Math.round(elapsed),
                failures:rows.filter(row=>row.error).length,http:rows.find(row=>row.httpStatus)?.httpStatus}));
        } catch(error) {
            log('翻译请求失败：'+error.message);
            for(const task of batch || lane.queue.splice(0)) finish(task,{error:error.message});
        } finally {
            transport?.release();
            if(batch) lane.busy--;
            else lane.starting=false;
            if(!lane.busy || lane.queue.some(task=>task.priority!==3)) wake(lane,earliest);
        }
    }
    function request(item,provider,repo,current,priority,manual=false) {
        if(disposed || !current()) return Promise.resolve();
        cache ??= translationCache(storage,log);
        const key=createHash('sha256').update(JSON.stringify([repo,provider,item.kind,item.option,item.text])).digest('hex');
        const cached=cache.get(key);
        if(cached!==undefined) return Promise.resolve({text:cached});
        const found=flights.get(key);
        if(found && live(found)) {
            found.users.push({current,priority,manual});
            if(priority<found.priority) {
                found.priority=priority;
                wake(lanes.get(provider));
            }
            return found.promise;
        }
        if(!lanes.has(provider)) lanes.set(provider,{queue:[],busy:0,next:0,until:0,slow:0});
        const lane=lanes.get(provider);
        const reason=blocked(lane,manual);
        if(reason) return Promise.resolve({error:reason});
        let resolve;
        const promise=new Promise(done=>{resolve=done;});
        const task={key,item,provider,repo,promise,resolve,priority,queued:performance.now(),users:[{current,priority,manual}]};
        flights.set(key,task);
        lane.queue.push(task);
        wake(lane);
        return promise;
    }
    return {request,dispose(){
        disposed=true;
        for(const lane of lanes.values()) {
            clearTimeout(lane.timer);
            for(const task of lane.queue.splice(0)) finish(task);
        }
        services.workers?.dispose();
    }};
}
module.exports={createWorkers,createQueue};
