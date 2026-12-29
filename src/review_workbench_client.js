/* Runs only inside the fixed review webview. No network or filesystem access. */
'use strict';
const api = acquireVsCodeApi(), $ = id => document.getElementById(id);
const feedbackNode = $('status');
let current, data, options = [], preview = 'A', selected, waiting = false, coordinating = false, unavailable = false, conflict = false, transactionBlocked = false, focused, chinese = true;
let currentSession, pendingCardAction, consumedCardAction, phaseOnly=false;
let choice;
let translationLayout=api.getState()?.translationLayout || 'below';
let reviewMode = 'paragraph', selectedQuestion = '';
let editingNote, appearance, appearanceRequest, directoryItems = [], pendingSelection, selectionStale = false;
let navigationFilter = {query: '', kind: '', notes: false};
let changeCursor;
let directoryCursor, localFeedback;
let stashes = [], questionRows = [];
const batchSelection = new Map();
let batchProblems = [];
const noteSelection = new Map();
let feedbackRows = [];
let adaptingFeedback = false;
const coordinatedWrites = new Set(['save', 'saveAccept', 'accept', 'acceptBatch', 'reject', 'note', 'noteHandoff', 'editNote', 'batchNote', 'manageFeedback', 'saveSource', 'manualRebase', 'syncBlock', 'repairBlock', 'prepareResponse']);
const feedbackTargets = new Map();
const drafts = new Map(), colorWarnings = new Map(), colorRevisions = new Map(), models = new WeakMap(), translatedText = new Map(), rendered = new WeakMap(), differences = new WeakMap();
const displayedChanges = new WeakMap();
const questionTranslations = new Map(), questionClosed = new Set(), questionNodes = new Map();
const questionSources = new Map();
const questionComparisons = new Map();
const historyVersions = new Map();
const paragraphClosed = new Set();
let questionObserver, questionVisible = new Set(), paragraphObserver;
let sourceMode = false;
let comparison = 'original', draftFrame;
const math = globalThis.TeXScholarMath;
const instance = crypto.randomUUID();
let rendering = false, stateFrame, restoration;
const {actions:reviewActions, projects:projectActions, defaults:toolbarDefault} = toolbarDefinition;
const toolbarLabels = {...reviewActions,...projectActions};
const toolbarOrder = Object.keys(toolbarLabels);
const toolbarNodes = Object.fromEntries(toolbarOrder.map(id => {
    if (Object.hasOwn(reviewActions,id)) return [id, document.querySelector('header [data-action="' + id + '"]')];
    const node = document.createElement('button');
    node.className='secondary'; node.dataset.action='projectCommand'; node.dataset.command=id;
    node.textContent=projectActions[id]; node.title=projectActions[id];
    return [id,node];
}));
for (const [id,node] of Object.entries(toolbarNodes)) node.dataset.toolbarId=id;
let toolbar = toolbarDefault, toolbarDraft, draggingToolbar;
let sourceDraftStale = false, candidateDraftStale = false, oldOriginal;
let selectedBlockRevision;
$('currentBlock').addEventListener('pointerup', () => {selectedBlockRevision = data?.block?.source_revision;});
$('currentBlock').addEventListener('keyup', () => {selectedBlockRevision = data?.block?.source_revision;});
const passiveActions = new Set(['finalReview', 'editFinalRequirements', 'reopen', 'locate', 'source', 'question', 'evidence', 'translate', 'handoff', 'configuration', 'paperBackground', 'personalPrompts', 'start', 'checkUpdates', 'sourcePDF']);
const sideBusy = new Set();
const actionNames = {prepareResponse: '准备撰写回复', save: '保存候选', saveSource: '保存当前原文', syncBlock: '同步候选', repairBlock: '修复审核块', manualRebase: '人工更新候选', saveSwitch: '保存并切换', saveAccept: '保存并接收候选', retryHandoff: '重试本项交接', noteHandoff: '保存并准备 Agent 批注', note: '保存批注', editNote: '保存批注修改', accept: '接收候选', reject: '拒绝候选',
    next: '切换审核项', previous: '切换审核项', switch: '切换审核项', postpone: '暂缓本项', restorePostponed: '恢复本项', stashClose: '暂存并关闭', restoreStash: '恢复草稿', discardStash: '放弃暂存', questionEntry:'查看关联项', questionCard:'打开问题卡操作', backRelated: '返回原审核项', latest: '读取新版', handoff: '准备 Agent 批注', finish: '备份已接收成果',
    configuration: '检查配置', checkUpdates: '检查插件更新', start: '准备 AI 任务', provider: '切换翻译来源', preview: '准备 PDF 预览', pdf: '准备 PDF 更新', sourcePDF: '编译正式 PDF', related: '定位关联改动'};
function fitToolbar() {
    const header = document.querySelector('header');
    document.documentElement.style.setProperty('--toolbar-height', header.offsetHeight + 'px');
    positionProjectMenu();
}
function applyToolbar(value, draft=false) {
    if (!draft) toolbar = value;
    for (const button of $('primaryNavigation').querySelectorAll('[data-toolbar-id]')) button.remove();
    $('toolbarCustom').replaceChildren();
    for (const id of value.order) {
        const primary=['previous','next'].includes(id) && value.visible.includes(id);
        const shown=!['previous','next'].includes(id) && value.visible.includes(id);
        if (!shown && Object.hasOwn(projectActions,id)) continue;
        if (primary && !$('primaryNavigation').querySelector('[data-toolbar-id]')) $('progress').before(toolbarNodes[id]);
        else if (primary) $('primaryNavigation').appendChild(toolbarNodes[id]);
        else (shown ? $('toolbarCustom') : $('overflowActions')).appendChild(toolbarNodes[id]);
        toolbarNodes[id].draggable=!!toolbarDraft;
        toolbarNodes[id].setAttribute('aria-label',toolbarLabels[id]+(toolbarDraft ? '，拖动或 Alt 加左右键排序' : ''));
    }
    for (const id of ['previous','next']) toolbarNodes[id].querySelector('span').hidden=value.visible.includes(id);
    $('toolbarCount').textContent=value.visible.length;
    fitToolbar();
}
function showSettings(id) {
    for (const pane of document.querySelectorAll('.settingsPane[open]')) if (pane.id!==id) pane.close();
    document.body.classList.add('settings-open');
    if (!$(id).open) $(id).show();
    fitToolbar();
}
function finishToolbarEdit(saved) {
    toolbarDraft=undefined;document.body.classList.remove('toolbar-editing');$('toolbarEditor').hidden=true;
    applyToolbar(saved || toolbar);$('toolbarDialog').close();
}
for (const pane of document.querySelectorAll('.settingsPane')) {
    pane.addEventListener('close',()=>{
        if (pane.id==='toolbarDialog' && toolbarDraft) finishToolbarEdit();
        document.body.classList.toggle('settings-open',!!document.querySelector('.settingsPane[open]'));fitToolbar();
    });
    pane.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();pane.close();}});
}
function adjacentTool(id,delta) {
    const navigation=key=>key==='previous'||key==='next';
    const group=toolbarDraft.order.filter(key=>toolbarDraft.visible.includes(key) && navigation(key)===navigation(id));
    return group.includes(id) ? group[group.indexOf(id)+delta] : undefined;
}
function moveToolbar(id,target) {
    if (!toolbarDraft || id===target) return;
    const order=toolbarDraft.order, from=order.indexOf(id), to=order.indexOf(target);
    order.splice(from,1);order.splice(to,0,id);applyToolbar(toolbarDraft,true);renderToolbarChoices();
}
function editToolbar(value) {
    toolbarDraft={order:[...value.order,...toolbarOrder.filter(id=>!value.order.includes(id))],visible:[...value.visible]};
    $('toolbarSearch').value='';
    applyToolbar(toolbarDraft,true); renderToolbarChoices();
}
function filterToolbar() {
    const query=$('toolbarSearch').value.trim().toLocaleLowerCase();
    for (const row of $('toolbarChoices').children) row.hidden=!row.querySelector('label').textContent.toLocaleLowerCase().includes(query);
}
$('toolbarSearch').addEventListener('input',filterToolbar);
function renderToolbarChoices() {
    const root = $('toolbarChoices'); root.replaceChildren();
    const ordered=[...toolbarDraft.order.filter(id=>toolbarDraft.visible.includes(id)),...toolbarDraft.order.filter(id=>!toolbarDraft.visible.includes(id))];
    for (const id of ordered) {
        const row=document.createElement('div'), label=document.createElement('label'), input=document.createElement('input');
        row.dataset.toolbarId=id;row.draggable=true;
        input.type='checkbox'; input.checked=toolbarDraft.visible.includes(id);
        input.addEventListener('change', () => {
            toolbarDraft.visible = input.checked ? [...toolbarDraft.visible,id] : toolbarDraft.visible.filter(value => value!==id);
            applyToolbar(toolbarDraft,true);
            renderToolbarChoices();
            root.querySelector('[data-toolbar-id="'+id+'"] input').focus();
        });
        label.append(input, document.createTextNode((Object.hasOwn(projectActions,id) ? ' 项目 · ' : ' ') + toolbarLabels[id])); row.appendChild(label);
        for (const [delta,text] of [[-1,'↑'],[1,'↓']]) {
            const button=document.createElement('button'); button.className='secondary'; button.textContent=text;button.setAttribute('aria-label',toolbarLabels[id]+(delta<0?' 上移':' 下移'));
            const target=adjacentTool(id,delta);
            button.disabled=!target;
            button.addEventListener('click', () => {moveToolbar(id,target);root.querySelector('[data-toolbar-id="'+id+'"] button:not(:disabled)')?.focus();});
            row.appendChild(button);
        }
        root.appendChild(row);
    }
    filterToolbar();
}
document.addEventListener('dragstart',event=>{const node=event.target.closest('[data-toolbar-id]');if(!toolbarDraft||!node)return;draggingToolbar=node.dataset.toolbarId;event.dataTransfer.setData('text/plain',draggingToolbar);event.dataTransfer.effectAllowed='move';});
document.addEventListener('dragover',event=>{const node=event.target.closest('[data-toolbar-id]');if(!toolbarDraft||!draggingToolbar||!node)return;event.preventDefault();event.dataTransfer.dropEffect='move';document.querySelectorAll('.dragTarget').forEach(n=>n.classList.remove('dragTarget'));node.classList.add('dragTarget');});
document.addEventListener('drop',event=>{const node=event.target.closest('[data-toolbar-id]');if(!toolbarDraft||!draggingToolbar||!node)return;event.preventDefault();moveToolbar(draggingToolbar,node.dataset.toolbarId);draggingToolbar=undefined;document.querySelectorAll('.dragTarget').forEach(n=>n.classList.remove('dragTarget'));});
document.addEventListener('dragend',()=>{draggingToolbar=undefined;document.querySelectorAll('.dragTarget').forEach(n=>n.classList.remove('dragTarget'));});
document.addEventListener('keydown',event=>{
    const node=event.target.closest('header [data-toolbar-id]');
    if (!toolbarDraft || !node || !event.altKey || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();event.stopImmediatePropagation();
    const id=node.dataset.toolbarId,target=adjacentTool(id,event.key==='ArrowLeft'?-1:1);
    if(target){moveToolbar(id,target);toolbarNodes[id].focus();}
},true);
document.addEventListener('click',event=>{if(toolbarDraft && event.target.closest('header [data-toolbar-id]')){event.preventDefault();event.stopImmediatePropagation();}},true);
window.addEventListener('resize',fitToolbar);
new ResizeObserver(()=>requestAnimationFrame(fitToolbar)).observe(document.querySelector('header'));
document.fonts.ready.then(fitToolbar);
function pdfStatus(message) {
    const node = $('pdfStatus'); node.title = message || '';
    const label = /^正式 PDF/.test(message) ? '正式 PDF' : '审核 PDF';
    node.textContent = label + (/失败|错误/.test(message) ? ' 更新失败' : /正在|生成中/.test(message) ? ' 生成中'
        : /待更新|变更/.test(message) ? ' 待更新' : /最新/.test(message) ? ' 最新' : ' 未核对');
    node.style.color = /失败|错误/.test(message) ? 'var(--vscode-errorForeground)' : '';
    $('pdfError').hidden = !/失败|错误/.test(message);
    $('pdfError').textContent = $('pdfError').hidden ? '' : message;
    fitToolbar();
}
function showRelatedReturn(id) {
    $('backRelated').hidden = !id;
    $('backRelated').textContent = id ? '返回 ' + id : '返回原审核项';
    fitToolbar();
}
function keepReading(update) {
    // Only compensate for synchronous layout changes above the visible text.
    // No timer, deferred scroll or focus changes can fight subsequent user input.
    const y = document.querySelector('header').getBoundingClientRect().bottom + 10;
    const range = document.caretRangeFromPoint?.(Math.min(120, innerWidth / 3), y);
    const anchor = range && range.startContainer.parentElement?.closest('main .review-text, main .zh') ? range : undefined;
    const anchorNode = anchor?.startContainer;
    const before = anchor?.getBoundingClientRect().top;
    update();
    if (anchorNode?.isConnected && anchor.startContainer === anchorNode && before !== undefined) {
        const delta = anchor.getBoundingClientRect().top - before;
        if (delta) window.scrollBy(0, delta);
    }
}
function readingAnchor() {
    const y = document.querySelector('header').getBoundingClientRect().bottom + 24;
    const node = [...document.querySelectorAll('main .review-text[id], main .zh[id]')].find(n => {
        const r = n.getBoundingClientRect(); return r.height && r.top <= y && r.bottom > y;
    });
    return node ? {id: node.id, top: node.getBoundingClientRect().top} : undefined;
}
function snapshot() {
    return {c: {...current}, drafts: Object.fromEntries(drafts), colorWarnings:Object.fromEntries(colorWarnings), colorRevisions:Object.fromEntries(colorRevisions), blockDraft: data?.block || sourceDraftStale ? $('blockSource').value : undefined, sourceDraftStale, candidateDraftStale, oldOriginal, note: $('note').value, purpose:$('notePurpose').value, batchNote:$('batchNote').value, batchPurpose:$('batchPurpose').value, batchScope:$('batchNoteScope').value, batchItems:$('batchNote').value.trim() ? [...batchSelection.values()].map(item=>({...item})) : undefined, selected, editingNote,
        composer: !$('noteComposer').hidden, scope: $('scopeChoice').value, selectionStale, sourceMode, chinese, translationLayout, focused, comparison,
        compare: $('compare').checked, scrollTop: restoration?.scrollTop ?? window.scrollY, anchor: restoration?.anchor ?? readingAnchor(), focus: document.activeElement?.id,
        editors: options.filter(o => !$('editor-' + o.label).hidden).map(o => o.label),
        textareas: Object.fromEntries([...document.querySelectorAll('textarea')].map(node => [node.id,
            {start: node.selectionStart, end: node.selectionEnd, top: node.scrollTop, left: node.scrollLeft}])),
        expandedNotes: [...document.querySelectorAll('#notes .note details[open]')].map(node => node.closest('.note').dataset.noteId)};
}
function remember(notify = true) {
    if (!current || rendering || phaseOnly) return;
    const state = snapshot(); api.setState(state);
    if (notify) send('viewState', {state}, false);
    return state;
}
function saveBatchSelection() {
    send('batchSelection', {session:currentSession, items:[...batchSelection.values()]}, false);
}
function queueRemember() {
    if (stateFrame === undefined) stateFrame = requestAnimationFrame(() => {
        stateFrame = undefined;
        if (!current || rendering || phaseOnly) return;
        send('viewStatePatch', {patch: {scrollTop: window.scrollY, anchor: readingAnchor(), focus: document.activeElement?.id,
            textareas: Object.fromEntries([...document.querySelectorAll('textarea')].map(node => [node.id,
                {start: node.selectionStart, end: node.selectionEnd, top: node.scrollTop, left: node.scrollLeft}]))}}, false);
    });
}
function restoreInputs(state) {
    selected = state.selected; editingNote = state.editingNote; selectionStale = !!state.selectionStale;
    $('note').value = state.note; $('notePurpose').value=state.purpose || 'revision'; $('batchNote').value=state.batchNote || ''; $('batchPurpose').value=state.batchPurpose || 'revision'; $('batchNoteScope').value=state.batchScope || 'whole'; $('noteComposer').hidden = !state.composer; $('scopeChoice').value = state.scope;
    $('noteScopeControls').hidden = !!editingNote;
    $('noteMode').textContent = editingNote ? '编辑返修批注' : '新增返修批注';
    $('saveNote').textContent = editingNote ? '保存修改' : '保存返修批注';
    placeComposer();
    if (editingNote) $('scope').textContent = '原批注范围保持不变';
    else if (selected) $('scope').textContent = selectionStale ? '所选文字已变化：请重新划词，或明确改为整项批注；已写要求保留。'
        : selectionLabel(selected) + '选区：' + selected.value.slice(selected.start, selected.end);
    else scope();
    $('compare').checked = state.compare;
    for (const label of state.editors) if (options.some(o => o.label === label)) $('editor-' + label).hidden = false;
    for (const [id, caret] of Object.entries(state.textareas)) {
        const node = $(id);
        if (node) {node.setSelectionRange(caret.start, caret.end); node.scrollTop = caret.top; node.scrollLeft = caret.left;}
    }
    if (state.focus) $(state.focus)?.focus({preventScroll: true});
    for (const node of document.querySelectorAll('#notes .note details')) node.open = state.expandedNotes.includes(node.closest('.note').dataset.noteId);
    restoration = state;
    document.fonts.ready.then(() => requestAnimationFrame(() => {
        if (restoration !== state) return;
        const anchor = state.anchor && $(state.anchor.id);
        if (anchor?.getClientRects().length) window.scrollBy(0, anchor.getBoundingClientRect().top - state.anchor.top);
        else window.scrollTo(0, state.scrollTop);
        restoration = undefined; remember();
    }));
}
const esc = text => String(text).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const noteKey = row => JSON.stringify([row.id, row.note.id, row.note.version]);
function saveNoteSelection() {
    api.postMessage({type:'noteSelection', instance, repo:current.repo, owner:current.owner, session:currentSession, items:[...noteSelection.values()]});
}
function questionItemIds() {
    if (selectedQuestion==='__unbound__') {
        const linked=new Set(questionRows.flatMap(row=>row.entries.map(entry=>entry.id)));
        return new Set(directoryItems.filter(item=>!linked.has(item.id)).map(item=>item.id));
    }
    return new Set((questionRows.find(row=>row.key===selectedQuestion)?.entries || []).map(entry=>entry.id));
}
const noteInScope = row => (!$('notesPurpose').value || (row.note.purpose || 'revision') === $('notesPurpose').value) &&
    (!$('notesState').value || row.note.status === $('notesState').value) &&
    (!$('notesHeld').value || (row.note.held ? 'held' : 'active') === $('notesHeld').value) &&
    ($('notesScope').value === 'all' || ($('notesScope').value === 'selected' ? batchSelection.has(row.id) :
        $('notesScope').value === 'question' ? questionItemIds().has(row.id) : row.id === current.id));
function noteQuestionOrigin(row) {
    const source=row.note.display_context, question=source?.question || source?.review_question;
    if (!question) return '仅挂关联项，未注明专属问题';
    const key=JSON.stringify([question.id,question.file,question.quote]);
    return (key===selectedQuestion ? '本问题专属批注' : '其他问题专属批注')+' · '+question.id+' · '+question.file+' · '+question.quote;
}
function renderFeedbackManager() {
    const root = $('notesRows'); root.replaceChildren();
    const rows = feedbackRows.filter(noteInScope);
    for (const row of rows) {
        const key = noteKey(row), selected = noteSelection.get(key), label = document.createElement('label'), check = document.createElement('input');
        check.type = 'checkbox'; check.checked = !!selected; check.disabled = !row.note.id || !row.note.version;
        check.addEventListener('change', () => {if (check.checked) noteSelection.set(key, row); else noteSelection.delete(key); saveNoteSelection(); renderFeedbackManager();});
        const text = document.createElement('span');
        const state = {open:'待处理',resolved:'已处理','addressed-pending-review':'待作者核对','closed-by-author-acceptance':'接收后关闭','closed-by-author-rejection':'拒绝后关闭'}[row.note.status] || row.note.status;
        const adaptation = row.id === current?.id && row.version === current.version ? ' · ' + adaptationState(row.note) : '';
        const purpose = {revision:'普通返修',skill:'完善通用 SKILL',personal:'完善我的习惯',paper_requirements:'完善本论文要求',paper_background:'论文背景',discussion:'仅提问或讨论'}[row.note.purpose || 'revision'] || row.note.purpose;
        const origin=row.note.display_context?.kind === 'question' ? '问题原文' : row.note.display_context?.kind === 'translation' ? '译文' : row.note.side === 'candidate' ? '候选正文' : '原文';
        text.textContent = ` ${row.id} · ${row.file} · ${purpose} · ${row.note.version === row.version ? '当前内容' : '此前内容'}${adaptation} · ${row.note.option ? '方案 ' + row.note.option : '整项／原文'} · ${state}${row.note.held ? ' · 暂留' : ''}${check.disabled ? ' · 身份不完整，保留待核' : ''}${selected && JSON.stringify(selected) !== JSON.stringify(row) ? ' · 已变化，请清选后重新选择' : ''}\n${noteQuestionOrigin(row)} · 来源：${origin} · ${row.source === 'previous_feedback' ? '上轮批注' : '本项批注'}\n选区：${row.note.display_context?.quote ?? row.note.quote}\n${row.note.text}`;
        text.style.whiteSpace = 'pre-wrap'; label.append(check, text); const box = document.createElement('div'); box.className = 'note'; box.append(label); root.append(box);
    }
    const visibleKeys=new Set(rows.map(noteKey)), outside=[...noteSelection.keys()].filter(key=>!visibleKeys.has(key)).length;
    const selectedIds = new Set([...noteSelection.values()].map(row => row.id));
    const outgoing = adaptingFeedback ? selectedAdaptationNotes()
        : feedbackRows.filter(row => selectedIds.has(row.id) && row.currentHandoff);
    const button = $('sendSelectedNotes');
    button.disabled = !outgoing.length;
    button.textContent = adaptingFeedback ? '所选批注按现稿适配 → Agent' : '所选审核项新增批注 → Agent';
    $('notesCount').textContent = ` 已选 ${noteSelection.size} 条；交接包含 ${new Set(outgoing.map(row => row.id)).size} 项、${outgoing.length} 条${adaptingFeedback ? '指定批注' : '新增批注'}；当前结果外 ${outside} 条仍保留`;
}
function selectedAdaptationNotes() {
    return [...noteSelection.values()].filter(row => row.id === current.id && row.version === current.version && adaptationState(row.note) === '需要重新适配');
}
function openAdaptation() {
    if (!current) {status('审核项正在载入，请稍后再试。'); return;}
    adaptingFeedback = true;
    noteSelection.clear(); saveNoteSelection(); $('notesScope').value = 'current';
    renderFeedbackManager();
    const rows = feedbackRows.filter(noteInScope);
    $('notesStatus').textContent = !rows.length ? '当前审核项没有待处理批注。' :
        rows.some(row => adaptationState(row.note) === '需要重新适配') ? '请选择需要按现稿适配的具体批注。' :
        '当前审核项没有需要重新适配的批注；可查看已有状态。';
    if (!$('notesDialog').open) showSettings('notesDialog');
}
function send(type, extra = {}, blocks = true) {
    if (!current) return;
    if (phaseOnly) {api.postMessage({type:type==='pdf'?'updateAll':type,instance,...current,session:currentSession,...extra});return;}
    if (actionNames[type] || passiveActions.has(type)) feedbackTargets.set(type, localFeedback);
    if (passiveActions.has(type)) {if (sideBusy.has(type)) return; sideBusy.add(type); buttons();}
    if (blocks && !passiveActions.has(type)) {waiting = type; status(''); buttons();}
    api.postMessage({type, sentAt: Date.now(), instance, repo: current.repo, owner: current.owner, id: current.id, version: current.version, session:currentSession, ...extra});
}
function status(message, error = false, action) {
    const node = feedbackNode;
    if (message) {
        const target = action ? feedbackTargets.get(action) : localFeedback;
        const matches = target && target.item === JSON.stringify([current.repo, current.owner, current.id]);
        const anchor = matches && target.anchor;
        const rect = anchor?.isConnected && anchor.getBoundingClientRect();
        if (rect && rect.width && rect.height && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth)
            anchor.after(node);
        else $('pageFeedback').appendChild(node);
    }
    if (!node.isConnected) $('pageFeedback').appendChild(node);
    node.textContent = message || ''; node.className = error ? 'error' : '';
}
function feedbackFor(button) {
    return {item: JSON.stringify([current.repo, current.owner, current.id]), anchor:button.closest('.optionActions') || button};
}
function noteChanged() {
    return editingNote ? $('note').value !== editingNote.previousText.replace(/\r\n?/g, '\n') || $('notePurpose').value !== (editingNote.previousPurpose || 'revision') : !!$('note').value.trim();
}
function dirty() {
    const candidateDirty = options.some(o => drafts.has(o.label) && drafts.get(o.label) !== o.after.replace(/\r\n/g, '\n'));
    if (!candidateDirty) candidateDraftStale = false;
    if (sourceDraftStale && data?.block && $('blockSource').value === data.block.text.replace(/\r\n/g, '\n')) sourceDraftStale = false;
    draftWarning();
    const changed = candidateDirty || sourceDraftStale ||
        !!data?.block && $('blockSource').value !== data.block.text.replace(/\r\n/g, '\n');
    send('dirty', {dirty: changed, noteDirty: noteChanged() || !!$('batchNote').value.trim(), state: remember(false)}, false);
    buttons(); return changed;
}
function draftWarning() {
    $('draftStale').hidden = !sourceDraftStale && !candidateDraftStale;
    $('draftStale').textContent = [sourceDraftStale && '原文草稿基于旧正文，已保留；请复制或放弃后载入最新。', candidateDraftStale && '候选草稿基于旧正文，已保留；请核对后人工更新。'].filter(Boolean).join(' ');
    $('resetSourceDraft').hidden = !sourceDraftStale || !data?.block;
    $('oldBaseline').hidden = !oldOriginal || !candidateDraftStale && !sourceDraftStale && !$('note').value.trim();
    $('oldBaselineText').textContent = oldOriginal || '';
}
function cardButtonDisabled(button) {
    const targetCurrent = current && button.dataset.target === current.id && button.dataset.targetVersion === current.version;
    const mismatch = button.dataset.targetMismatch === 'true' || targetCurrent && data?.source_match === false;
    return !!waiting || button.dataset.intent === 'accept' && (transactionBlocked || mismatch || button.dataset.postponed==='true' || button.dataset.responseBlocked==='true' || targetCurrent && (unavailable || conflict)) ||
        button.dataset.intent === 'preview' && mismatch;
}
function buttons() {
    if (phaseOnly) {
        const available=new Set(['finalReview','editFinalRequirements','reopen','pdf','appearance','toolbarSettings','toolbarCancel','toolbarSave','toolbarReset','collapseTools','followFont','resetAppearance','emptyPrepare','projectCommand']);
        for (const button of document.querySelectorAll('header button[data-action]')) {
            button.disabled=!available.has(button.dataset.action);
            if (button.disabled) button.title='有待审候选后可用';
        }
        return;
    }
    $('note').readOnly = !!waiting;
    $('blockSource').readOnly = !!waiting;
    for (const b of document.querySelectorAll('[data-action="newNote"],[data-action="cancelNote"],[data-action="editNoteOpen"]')) b.disabled = waiting;
    for (const button of document.querySelectorAll('button[data-write]')) button.disabled = waiting || coordinating && !['accept','acceptBatch'].includes(button.dataset.action) || unavailable || conflict;
    for (const button of document.querySelectorAll('button[data-action]')) {
        if (actionNames[button.dataset.action] || button.dataset.action === 'directory') button.disabled =
            !!(waiting && !passiveActions.has(button.dataset.action) && button.dataset.action !== 'directory') || !!(button.hasAttribute('data-write') && (coordinating && !['accept','acceptBatch'].includes(button.dataset.action) || unavailable || conflict));
        if (passiveActions.has(button.dataset.action)) button.disabled = sideBusy.has(button.dataset.action);
        if (coordinating && coordinatedWrites.has(button.dataset.action) && !['accept','acceptBatch'].includes(button.dataset.action)) button.disabled = true;
    }
    if (data?.source_match === false) for (const b of document.querySelectorAll('[data-action="accept"],[data-action="saveAccept"],[data-action="preview"],[data-action="pdf"]')) b.disabled = true;
    const picked=options.find(o=>o.label===choice);
    const accept=$('acceptChoice');
    accept.disabled ||= !picked || hasDraft(picked) || transactionBlocked;
    accept.textContent=picked ? '接收方案 '+choice : '接收方案';
    const unheld=directoryItems.find(item=>item.id===current?.id)?.unheld_requests;
    $('choiceStatus').textContent=!picked ? '请选择一个方案' : hasDraft(picked) ? '请先保存修改或使用保存并接收' : '已选 '+choice+(unheld ? ' · 接收后清除 '+unheld+' 条未暂留批注' : '');
    $('previewState').textContent=picked ? '已选 '+choice : '仅预览，尚未选择';
    const noteWarning='接收本项时仅暂留的批注保留，其余当前及上一轮批注将精简。';
    for (const button of document.querySelectorAll('[data-action="accept"],[data-action="saveAccept"]')) button.title=noteWarning;
    if (!picked) accept.title='请先选择要接收的方案';
    for (const button of document.querySelectorAll('[data-action="questionCard"]')) button.disabled = cardButtonDisabled(button);
    document.querySelector('[data-action="restoreStash"]').disabled ||= !stashes.find(item => item.id === $('stashChoice').value)?.exact;
    $('operationStatus').textContent = waiting ? current.id + ' · ' + (actionNames[waiting] || '审核操作') + '…' : coordinating ? '正在同步正文；接收可加入待处理队列。' : !unavailable && data?.edit?.freshness === 'needs-recheck' ? '依赖已变化，需复核' + (data.edit.deps?.length ? ' · 关联 ' + data.edit.deps.join('、') : '') : !unavailable && data?.response_readiness ? (data.response_readiness.reason || '回复可审核') : '';
    for (const node of document.querySelectorAll('textarea.edit')) node.readOnly = !!waiting;
    for (const button of document.querySelectorAll('[data-action="save"]')) {
        const o = options.find(o => o.label === button.dataset.option);
        const unchanged = o && !hasDraft(o);
        button.disabled ||= !!unchanged;
        button.title = unchanged ? '候选未修改，无需保存；删除全部文字仍可保存。' : '保存此候选（Ctrl/Cmd+Enter），不接收';
    }
    const staleNote = editingNote && !data?.edit.requests?.some(n => n.id === editingNote.id && n.status === 'open' && n.version === current.version);
    const noteReason = selectionStale ? '请重新选择已变化的文字，或明确改为整项批注。' : staleNote ? '原批注版本已变化；请取消编辑后重新填写。'
        : !$('note').value.trim() ? '请先填写返修要求。' : editingNote && !noteChanged() ? '批注未修改，无需保存。' : '';
    for (const button of document.querySelectorAll('[data-action="note"],[data-action="noteHandoff"]')) {
        button.disabled ||= !!noteReason; button.title = noteReason || (button.dataset.action === 'note' ? '保存当前批注（Ctrl/Cmd+Enter）' : '保存后按设置交接本项当前版本的新增批注；不自动发送');
    }
    selectedCount();
}
function style(value) {
    appearance = value;
    const root = document.documentElement.style;
    root.setProperty('--review-font-size', value.candidateFontSize + 'px');
    root.setProperty('--review-line-height', value.candidateLineHeight);
    root.setProperty('--control-font-size', value.controlFontSize + 'px');
    root.setProperty('--translation-font-size', value.translationFontSize + 'px');
    for (const kind of ['primary','tool','card']) for (const [part,variable] of [['FontSize','font'],['Height','height'],['Padding','padding']])
        root.setProperty('--'+kind+'-button-'+variable,value[kind+'Button'+part]+'px');
    root.setProperty('--review-font-family', value.fontFamily || 'var(--vscode-font-family)');
    document.body.classList.toggle('comfortable', value.cardLayout === 'comfortable');
    for (const [key,css] of [['removedColor','removed'],['addedColor','added']]) {
        const color=value[key];
        document.body.style.setProperty('--'+css,color===diffDefaults[key] ? 'var(--review-'+css+','+color+')' : color);
    }
    root.setProperty('--strike', value.strikeDeleted ? 'line-through' : 'none');
    root.setProperty('--unchanged', value.unchangedColor || 'inherit');
    for (const input of document.querySelectorAll('[data-style]')) if (document.activeElement !== input) input.value = value[input.dataset.style];
    fitToolbar();
}
function saveAppearance(change) {
    appearanceRequest = crypto.randomUUID();
    $('appearanceStatus').textContent = '保存中…'; $('appearanceStatus').className = '';
    send('appearance', {...change, request: appearanceRequest}, false);
}
function renderText(node, raw, changes, side) {
    displayedChanges.set(node, {raw, changes, side});
    const signature = JSON.stringify([raw, changes, side, sourceMode]);
    if (rendered.get(node) === signature && models.has(node)) return;
    models.set(node, math.render(node, raw, changes, side, sourceMode ? 'source' : 'preview', globalThis.katex, models.get(node)));
    rendered.set(node, signature);
}
function renderExcerptViews(container, views, conflict) {
    container.replaceChildren();
    container.className = 'excerptViews';
    container.hidden = !(views?.length || conflict);
    if (conflict) {
        const warning = document.createElement('small'); warning.className = 'excerptError';
        warning.textContent = '正文摘录无法读取：' + conflict; container.appendChild(warning);
    }
    for (const view of views || []) {
        const label = document.createElement('small'), text = document.createElement('div');
        label.textContent = '已保存正文摘录 · ' + view.file + ' · ' + view.block_id;
        text.className = 'review-text'; container.append(label, text);
        math.render(text, view.text, [], 'readonly', sourceMode ? 'source' : 'preview', globalThis.katex);
    }
}
function translationSource(key) {
    return key === 'original' ? data.original : key.startsWith('question') ? data.edit.questions?.[Number(key.slice(8))]?.quote : options.find(o => o.label === key)?.after;
}
function translationNode(key) {
    return key === 'original' ? $('originalZh') : $('zh-' + key);
}
function translationComparison(key, entry, node) {
    if (key.startsWith('question')) return {changes: [], side: 'readonly'};
    const pair = comparison === 'original' ? [] : comparison.split(':');
    const paired = pair.length === 2 && pair.every(label => options.some(o => o.label === label));
    const oldKey = paired ? pair[0] : 'original';
    const newKey = paired ? pair[1] : key === 'original' ? (choice || preview) : key;
    if (paired && !pair.includes(key)) return {changes: [], side: 'readonly'};
    const before = translatedText.get(oldKey), after = translatedText.get(newKey);
    const valid = (k, value) => value && !value.error && !value.warning && !value.noTranslation && typeof value.text === 'string'
        && value.source === translationSource(k) && value.provider === entry.provider
        && !options.some(o => o.label === k && hasDraft(o));
    if (!valid(oldKey, before) || !valid(newKey, after)) return {changes: [], side: 'readonly'};
    return {changes: textChanges(node, before.text, after.text, true), side: key === oldKey ? 'original' : 'candidate'};
}
function renderTranslation(key, entry) {
    const node = translationNode(key);
    if (!node || entry.source !== translationSource(key)) return;
    if (options.some(o => o.label === key && hasDraft(o))) {node.hidden = true; return;}
    const {changes, side} = translationComparison(key, entry, node);
    const signature = JSON.stringify([entry.error, entry.text, entry.noTranslation, entry.warning, sourceMode, changes, side]);
    if (rendered.get(node) === signature) {node.hidden = !chinese || paragraphClosed.has(JSON.stringify([current.id,current.version,key])); return;}
    keepReading(() => {
        if (entry.error || entry.warning) {node.textContent = [entry.text, entry.error ? '翻译未完成：' + entry.error : entry.warning].filter(Boolean).join('\n'); models.delete(node);}
        else if (entry.noTranslation) {node.textContent = entry.noTranslation; models.delete(node);}
        else models.set(node, math.render(node, entry.text, changes, side, sourceMode ? 'source' : 'preview', globalThis.katex, models.get(node)));
        node.dataset.translation = key;
        node.title = entry.warning || (side === 'readonly' ? '中文阅读译文；对照译文尚未就绪时不标差异。'
            : '中文译文之间的文字差异；翻译措辞变化也可能被标记，请结合原文审核。');
        node.hidden = !chinese || paragraphClosed.has(JSON.stringify([current.id,current.version,key]));
    });
    rendered.set(node, signature);
    highlightSelection();
}
function toggleMathMode() {
    sourceMode = !sourceMode;
    $('mathMode').textContent = sourceMode ? '公式预览' : 'LaTeX 源码';
    $('mathMode').setAttribute('aria-pressed', String(sourceMode));
    fitToolbar();
    if (!data || unavailable) return;
    renderReadings();
    renderQuestions(data.edit.questions || []);
    if (reviewMode === 'question') renderQuestionMode();
    // Draft editors, note text, selected source coordinates and version stay intact.
}
function renderTitle() {
    const {edit,intent}=data;
    const kind=edit.kind==='response' ? '回复信' : '正文';
    $('title').textContent=intent?.goal || kind+'审核 · '+(edit.scope_policy==='group' ? '整组审核' : '多案总览');
    $('locationPath').textContent=[edit.file,edit.location!==edit.file && edit.location,
        '审核项 '+current.id+' · v'+(edit.generation ?? edit.versions.length)].filter(Boolean).join('  ›  ');
}
let titleObserver;
function observeTitles() {
    titleObserver?.disconnect();
    const rows=new Map();
    const items=new Map(directoryItems.map(item=>[item.id,item]));
    titleObserver=new IntersectionObserver((entries,observer)=>{
        if(observer!==titleObserver) return;
        for(const {target,isIntersecting} of entries) {
            const item=target===$('title') ? current : items.get(target.dataset.target);
            if(isIntersecting && item) rows.set(target,{id:item.id,version:item.version});
            else rows.delete(target);
        }
        send('visibleTitles',{rows:[...rows.values()]},false);
    });
    titleObserver.observe($('title'));
    for(const node of $('directoryResults').querySelectorAll('button[data-target]')) titleObserver.observe(node);
}
function renderDirectory(items) {
    directoryItems = items;
    const postponed = items.some(item => item.id === current?.id && item.postponed);
    $('postpone').hidden = postponed; $('restorePostponed').hidden = !postponed;
    const pending = items.filter(i => ['pending', 'rework'].includes(i.status));
    const index=items.findIndex(item=>item.id===current?.id);
    $('reviewState').textContent=postponed ? '暂缓' : items[index]?.status==='rework' ? '返修' : '待审';
    $('progress').textContent = current ? (index<0 ? current.id : (index+1)+' / '+items.length)
        + (navigationFilter.query || navigationFilter.kind || navigationFilter.notes ? ' · 已筛选' : '') : '审核项';
    $('progress').title = '本批可操作 ' + items.length + ' 项 · 待处理 ' + pending.length + ' · 暂缓 ' + items.filter(i => i.postponed).length + ' · 定位冲突 ' + items.filter(i => i.source_match === false).length + '；点击搜索编号、位置或关联问题';
    if ($('directoryDialog').open) filterDirectory();
    else {selectedCount();observeTitles();}
    if (reviewMode === 'question') renderQuestionMode();
    fitToolbar();
}
function filterDirectory() {
    const filter = {query: $('directoryQuery').value.trim(), kind: $('directoryKind').value, notes: $('directoryNotes').checked, queue: $('directoryQueue').value};
    if (JSON.stringify(filter) !== JSON.stringify(navigationFilter)) {
        directoryCursor = undefined;
        navigationFilter = filter; send('filter', {filter}, false);
        $('progress').textContent = current.id + (filter.query || filter.kind || filter.notes ? ' · 已筛选' : ' · 全部');
    }
    const searching = filter.query || filter.kind || filter.notes || filter.queue==='deferred';
    const found = searching ? filterItems(directoryItems, navigationFilter) : [];
    $('directoryResults').replaceChildren();
    for (const item of found) {
        const node = document.createElement('button'); node.className = 'secondary'; node.dataset.action = 'switch'; node.dataset.target = item.id;
        node.textContent = item.id + (item.postponed ? ' · 暂缓' : '') + ' · ' + (item.source_match === false ? '定位冲突（需要重新定位）' : item.freshness === 'needs-recheck' ? '依赖已变化，需复核' + (item.deps?.length ? ' · 关联 ' + item.deps.join('、') : '') : item.readiness ? (item.readiness.ready ? '回复可审核' : item.readiness.reason + ' ' + (item.readiness.blockers || []).join(',')) : item.status === 'rework' ? '返修' : '待审') + ' · ' + item.file;
        const location=document.createElement('span');location.className='directoryLocation';
        location.textContent=item.location ? ' · '+item.location : '';
        node.append(location,(item.requests ? ' · 批注 ' + item.requests : '') + (item.summary ? '\n' + item.summary : ''));
        node.disabled = !!waiting;
        const row = document.createElement('div'), check = document.createElement('input'), choice = document.createElement('select');
        check.type = 'checkbox'; check.setAttribute('aria-label', '选择 ' + item.id);
        const saved = batchSelection.get(item.id);
        if (saved && saved.version !== item.version) node.append(' · 已选旧版，需重核');
        check.checked = batchSelection.has(item.id);
        check.disabled = !check.checked && !batchEligible(item);
        for (const label of (item.options || ['A','B','C'])) {const option = document.createElement('option'); option.value = label; option.textContent = label + (item.manual_options?.includes(label) ? '（已手改）' : ''); choice.appendChild(option);}
        choice.value = batchSelection.get(item.id)?.option || (item.id === current.id ? preview : item.option) || 'A';
        choice.setAttribute('aria-label', item.id + ' 接收方案');
        choice.dataset.directoryItem = item.id;
        check.addEventListener('change', () => {if (check.checked) batchSelection.set(item.id,{id:item.id,version:item.version,option:choice.value}); else batchSelection.delete(item.id); check.disabled=!check.checked && !batchEligible(item); saveBatchSelection(); selectedCount();});
        choice.addEventListener('change', () => {if (check.checked && batchSelection.get(item.id)?.version === item.version) {batchSelection.set(item.id,{id:item.id,version:item.version,option:choice.value}); saveBatchSelection(); selectedCount();}});
        row.append(check, choice, node); $('directoryResults').appendChild(row);
    }
    selectedCount();
    if (searching && !found.length) $('directoryResults').textContent = '没有符合条件的可操作审核项。';
    if (!found.some(i => i.id === directoryCursor)) directoryCursor = found[0]?.id;
    markDirectoryCursor();
    observeTitles();
    $('directoryHint').textContent = searching ? found.length + ' 项；↑↓ 选择，Enter 打开，Esc 关闭。'
        : '完整队列在底部“论文评论”。输入关键词或选择筛选条件查找审核项。';
    document.querySelector('[data-action="selectAll"]').textContent=searching?'当前范围全选':filter.queue==='all'?'全选可操作项':'全选活跃项';
}
function insertionGroups() {
    const groups=new Map(), stale=staleBatchSelections(batchSelection,directoryItems);
    for (const selected of batchSelection.values()) {
        const item=directoryItems.find(row=>row.id===selected.id);
        if (!item?.insertion || stale.some(row=>row.id===selected.id)) continue;
        const option=item.insertion.options.find(row=>row.label===selected.option);
        if (!option) continue;
        const key=JSON.stringify([item.file,item.insertion.position]);
        if (!groups.has(key)) groups.set(key,{file:item.file,position:item.insertion.position,items:[]});
        groups.get(key).items.push({selected,after:option.after});
    }
    return [...groups.values()].filter(group=>group.items.length>1);
}
function moveInsertion(id,delta) {
    const group=insertionGroups().find(row=>row.items.some(item=>item.selected.id===id));
    if (!group) return;
    const index=group.items.findIndex(item=>item.selected.id===id), peer=group.items[index+delta];
    if (!peer) return;
    const rows=[...batchSelection.values()],a=rows.findIndex(row=>row.id===id),b=rows.findIndex(row=>row.id===peer.selected.id);
    [rows[a],rows[b]]=[rows[b],rows[a]];batchSelection.clear();for(const row of rows)batchSelection.set(row.id,row);
    saveBatchSelection();selectedCount();
}
function selectedCount() {
    const stale = staleBatchSelections(batchSelection, directoryItems);
    const insertions=insertionGroups();
    for (const choice of $('directoryResults').querySelectorAll('select[data-directory-item]')) {
        const selected = batchSelection.get(choice.dataset.directoryItem);
        if (selected) choice.value = selected.option;
    }
    for (const card of $('questionModeCards').querySelectorAll('article[data-question-target]')) {
        const chosen=batchSelection.get(card.dataset.questionTarget), check=card.querySelector('input[data-question-item]');
        if (check) {check.checked=!!chosen; check.disabled=!chosen && check.dataset.unavailable==='true'; if (chosen?.version===card.dataset.questionVersion) check.nextElementSibling.value=chosen.option;}
        for (const node of card.querySelectorAll('.questionOption[data-batch-option]')) {
            const selected=!!chosen && chosen.version===card.dataset.questionVersion && chosen.option===node.dataset.batchOption;
            node.classList.toggle('selected',selected);
            node.setAttribute('aria-label',card.dataset.questionTarget+' 方案 '+node.dataset.batchOption+'，'+(selected ? '已选择' : '未选择')+'；按回车或空格批量选择');
        }
    }
    $('selectedCount').textContent = '已选 ' + batchSelection.size + ' 项' + (stale.length ? '；' + stale.length + ' 项需重核，整批不能接收' : '') + (batchSelection.size ? '；接收顺序（同点插入依此排列）：' + [...batchSelection.values()].map(i => i.id + '(' + i.option + ')').join(' → ') : '');
    $('staleSelections').replaceChildren();
    for (const selected of batchSelection.values()) {
        const item = directoryItems.find(i => i.id === selected.id);
        const invalid = stale.some(value=>value.id===selected.id);
        const origins = questionRows.filter(row=>row.entries.some(entry=>entry.id===selected.id)).map(row=>[row.question.id,row.question.file,row.question.quote].join(' · '));
        const row = document.createElement('div');
        const button = document.createElement('button'); button.className = 'secondary'; button.dataset.action = 'switch'; button.dataset.target = selected.id;
        const problems=batchProblems.filter(problem=>problem.id===selected.id || problem.other===selected.id);
        button.textContent = selected.id + ' · ' + (item?.file || '位置不可用') + ' · ' + (origins.join(' / ') || '未绑定问题') + (invalid ? ' · 已变化、暂缓或冲突，需重核' : ' · 有效') + (item?.unheld_requests ? ' · 接收将精简未暂留批注' : '') + problems.map(problem=>' · 上次预检：'+problem.error+(problem.other ? '（'+problem.id+' 与 '+problem.other+'）' : '')).join(''); button.disabled = !item || !!waiting;
        const choice = document.createElement('select'); choice.setAttribute('aria-label', selected.id + ' 已选方案');
        for (const label of item?.options || [selected.option]) {const option=document.createElement('option');option.value=label;option.textContent=label;choice.appendChild(option);}
        choice.value=selected.option;choice.disabled=invalid || !!waiting || coordinating;
        choice.addEventListener('change',()=>{batchSelection.set(selected.id,{...selected,option:choice.value});saveBatchSelection();selectedCount();});
        const remove=document.createElement('button');remove.className='secondary';remove.textContent='移除';remove.setAttribute('aria-label','移除已选 '+selected.id);
        remove.addEventListener('click',()=>{batchSelection.delete(selected.id);saveBatchSelection();filterDirectory();});
        row.append(button,choice,remove);
        const group=insertions.find(value=>value.items.some(item=>item.selected.id===selected.id));
        if (group) {
            const position=group.items.findIndex(item=>item.selected.id===selected.id);
            for (const [delta,label] of [[-1,'上移'],[1,'下移']]) {
                const move=document.createElement('button');move.className='secondary';move.textContent=label;move.setAttribute('aria-label',label+'插入项 '+selected.id);
                move.disabled=position+delta<0 || position+delta>=group.items.length || !!waiting || coordinating;
                move.addEventListener('click',()=>moveInsertion(selected.id,delta));row.appendChild(move);
            }
        }
        $('staleSelections').appendChild(row);
    }
    const accept = document.querySelector('[data-action="acceptBatch"]');
    const previewFiles=new Map();
    for (const selected of batchSelection.values()) {
        const item=directoryItems.find(row=>row.id===selected.id);
        const file=item?.file || '文件不可用';if(!previewFiles.has(file))previewFiles.set(file,[]);
        previewFiles.get(file).push(selected.id+' · 方案 '+selected.option+(item?.unheld_requests ? ' · 未暂留批注 '+item.unheld_requests+' 条将精简' : '')+(item?.pdf_associated ? ' · 已关联审核 PDF' : ' · 未关联审核 PDF'));
    }
    $('batchPreview').textContent=[...previewFiles].map(([file,rows])=>file+'\n  '+rows.join('\n  ')).join('\n') || '请先选择审核项。';
    const insertionPreview=$('insertionPreview');insertionPreview.replaceChildren();
    if (!insertions.length) insertionPreview.textContent='没有同位置的多个有效插入项。';
    for (const group of insertions) {
        const heading=document.createElement('small'),text=document.createElement('pre');
        heading.textContent=group.file+' · 同一插入位置 · '+group.items.map(item=>item.selected.id+'('+item.selected.option+')').join(' → ')+'；实际接收仍会核对来源。';
        text.textContent=group.items.map(item=>item.after).join('');insertionPreview.append(heading,text);
    }
    accept.disabled = !batchSelection.size || !!stale.length || !!waiting || unavailable || conflict;
    accept.title = !batchSelection.size ? '请先选择要接收的审核项及方案。' : stale.length ? '请定位并重新选择所有失效项，或明确取消选择。' : '接收所选项时仅暂留的批注保留，其余当前及上一轮批注将精简。';
    const inQuestion = questionItemIds();
    const scoped = [...batchSelection.values()].filter(item=>inQuestion.has(item.id));
    const shared=scoped.filter(item=>questionRows.filter(row=>row.entries.some(entry=>entry.id===item.id)).length>1).length;
    $('questionSelectionScope').textContent='本题已选 '+scoped.length+' 项，其他项 '+(batchSelection.size-scoped.length)+' 项（与底栏分别勾选）'+(shared?'；其中 '+shared+' 项与其他问题共享，取消也影响其他关联问题':'');
    const unsaved=options.some(hasDraft) || candidateDraftStale || sourceDraftStale || !!data?.block && $('blockSource').value!==data.block.text.replace(/\r\n/g,'\n') || noteChanged() || !!$('batchNote').value.trim();
    const currentButton = document.querySelector('[data-action="questionAccept"]'), allButton = document.querySelector('[data-action="questionAcceptAll"]');
    currentButton.textContent = '接收当前问题已选 ' + scoped.length + ' 项';
    allButton.textContent = '接收全部已选 ' + batchSelection.size + ' 项（范围外 ' + (batchSelection.size-scoped.length) + ' 项）';
    currentButton.disabled = !scoped.length || stale.some(item=>inQuestion.has(item.id)) || !!waiting || coordinating || unavailable || conflict || unsaved;
    allButton.disabled = !batchSelection.size || !!stale.length || !!waiting || coordinating || unavailable || conflict || unsaved;
    currentButton.title=allButton.title=unsaved ? '请先保存或暂存候选、原文及返修草稿。' : '接收所选项时仅暂留的批注保留，其余当前及上一轮批注将精简。';
    if ($('batchNote').value.trim()) remember();
}
function renderStash() {
    const d = stashes.find(item => item.id === $('stashChoice').value);
    if (!d) return;
    $('stashStatus').textContent = d.exact ? '基准一致，可恢复草稿；恢复不代表保存或接收。' : '批次、版本或原文基准已变化；仅供对照，不能直接恢复。';
    $('stashOriginal').textContent = d.state.oldOriginal ?? d.block?.text ?? d.original;
    $('stashCurrent').textContent = data.block?.text ?? data.original;
    $('stashContents').textContent = [...Object.entries(d.state.drafts || {}).map(([label,value]) => '候选 ' + label + '\n' + value),
        ...(d.state.blockDraft === undefined ? [] : ['原文草稿\n' + d.state.blockDraft]), ...(d.state.note ? ['未提交批注\n' + d.state.note] : []), ...(d.state.batchNote ? ['未提交共同意见\n' + d.state.batchNote] : [])].join('\n\n');
    document.querySelector('[data-action="restoreStash"]').disabled = !d.exact || !!waiting;
}
function renderQuestionTable(rows) {
    questionRows = rows;
    renderQuestionMode();
    renderQuestionStage();

}
function renderQuestionStage(key) {
    const row = key ? questionRows.find(item => item.key === key) : reviewMode === 'question'
        ? questionRows.find(item => item.key === selectedQuestion)
        : questionRows.find(item => item.entries.some(entry => entry.id === current?.id));
    const root = $('questionStage'); root.hidden = !row;
    if (!row) return;
    root.dataset.questionKey = row.key;
    const prepare=root.querySelector('[data-action="prepareResponse"]');
    prepare.hidden = false;
    prepare.textContent = row.phase === '回复待更新' ? '准备更新回复' : row.phase === '回复审核中' ? '准备回复返修' : '准备撰写回复';
}
function questionEntries() {
    if (selectedQuestion === '__unbound__') {
        const linked = new Set(questionRows.flatMap(row => row.entries.map(entry => entry.id)));
        return directoryItems.filter(item => !linked.has(item.id)).map(item => ({...item,openRequests:item.requests}));
    }
    return (questionRows.find(row => row.key === selectedQuestion)?.entries || []).filter(entry => entry.card || entry.versions?.length>1 || entry.archived).map(entry =>
        ({...entry,openRequests:entry.requests.filter(note => note.held || ['open','addressed-pending-review'].includes(note.status)).length}));
}
function questionEntryDraft(entry) {
    return entry.id===current?.id && entry.version===current.version && (sourceDraftStale || candidateDraftStale || options.some(hasDraft) || !!data?.block && $('blockSource').value!==data.block.text.replace(/\r\n/g,'\n'));
}
function changedLines(text, changes, side) {
    return math.questionExcerpt(text,changes,side);
}
function questionViewKey() {return JSON.stringify([currentSession,selectedQuestion,$('questionViewStyle').value,reviewMode]);}
function questionTranslationControl(parent, entry, side, option, source) {
    const viewStyle=$('questionViewStyle').value, target=entry.id, targetVersion=entry.version;
    const displayKey=JSON.stringify([currentSession,selectedQuestion,target,targetVersion,side,option || '',viewStyle,source]);
    const closeKey=JSON.stringify([currentSession,selectedQuestion,target,targetVersion,side,option || '']);
    const container=document.createElement('div'), button=document.createElement('button'), node=document.createElement('div');
    button.className='secondary'; button.textContent='翻译'; node.className='zh'; node.hidden=true;
    button.setAttribute('aria-label',target+' · '+(side==='question' ? '问题' : side==='original' ? '原文' : '方案 '+option)+'翻译');
    node.setAttribute('role','status');
    const value={session:currentSession,questionKey:selectedQuestion,target,targetVersion,side,option,viewStyle,source,displayKey,closeKey,view:questionViewKey(),node,button};
    questionNodes.set(displayKey,value); container.append(button,node); parent.appendChild(container);
    function draw() {
        const result=questionTranslations.get(displayKey), closed=questionClosed.has(closeKey);
        button.textContent=closed ? '显示中文' : result?.error || result?.warning ? '翻译／重试' : result ? '收起中文' : '翻译';
        node.hidden=closed || !chinese || !result;
        if (!result) return;
        if (result.error || result.warning || result.noTranslation) {node.textContent=[result.text, result.error ? '翻译未完成：'+result.error : result.warning || result.noTranslation].filter(Boolean).join('\n'); models.delete(node);}
        else {models.set(node,math.render(node,result.text,[],'readonly',sourceMode ? 'source' : 'preview',globalThis.katex,models.get(node)));node.dataset.questionTranslation=displayKey;}
        node.title=result.warning || '中文阅读译文，请对照原文。';
    }
    value.draw=draw; draw();
    button.addEventListener('click',()=>{
        chinese=true;
        if (questionClosed.delete(closeKey)) {draw(); if (questionTranslations.has(displayKey)) return;}
        else if (questionTranslations.has(displayKey) && !questionTranslations.get(displayKey).error && !questionTranslations.get(displayKey).warning) {
            questionClosed.add(closeKey);questionVisible.delete(displayKey);
            send('questionTranslationView',{session:currentSession,view:questionViewKey(),visible:[...questionVisible]},false);draw();return;
        }
        button.textContent='翻译中…';
        send('questionTranslate',{...value,node:undefined,button:undefined,draw:undefined,retry:true,auto:false},false);
    });
    return container;
}
function observeQuestionTranslations() {
    questionObserver?.disconnect(); questionVisible=new Set();
    const view=questionViewKey();
    const publish=()=>send('questionTranslationView',{session:currentSession,view,visible:[...questionVisible]},false);
    publish();
    if (reviewMode!=='question' || !chinese) return;
    questionObserver=new IntersectionObserver(changes=>{
        for (const change of changes) {const key=change.target.dataset.translationKey;if(change.isIntersecting) questionVisible.add(key); else questionVisible.delete(key);}
        publish();
        const requests=[];
        for (const key of questionVisible) {
            const value=questionNodes.get(key);
            if (!value || questionClosed.has(value.closeKey) || questionTranslations.has(key)) continue;
            requests.push({...value,node:undefined,button:undefined,draw:undefined,auto:true,retry:false});
        }
        if (requests.length) send('questionTranslateBatch',{requests},false);
    });
    for (const [key,value] of questionNodes) {if (value.node.parentElement.hidden) continue;value.node.parentElement.dataset.translationKey=key;questionObserver.observe(value.node.parentElement);}
}
function observeParagraphTranslations() {
    paragraphObserver?.disconnect();
    const visible=new Set();
    const publish=()=>send('paragraphTranslationView',{visible:[...visible]},false);
    publish();
    if (reviewMode!=='paragraph' || !data || unavailable || !chinese) return;
    const targets=[];
    if (!sourceDraftStale && (!data.block || $('blockSource').value===data.block.text.replace(/\r\n/g,'\n'))) targets.push(['original',$('original')]);
    for (const option of options) if (!hasDraft(option) && !paragraphClosed.has(JSON.stringify([current.id,current.version,option.label]))) targets.push([option.label,$('text-'+option.label)]);
    for (let i=0;i<(data.edit.questions || []).length;i++) targets.push(['question'+i,$('question-text-'+i)]);
    paragraphObserver=new IntersectionObserver(changes=>{
        for (const change of changes) {const key=change.target.dataset.autoTranslation;if(change.isIntersecting) visible.add(key);else visible.delete(key);}
        publish();
    });
    for (const [key,node] of targets) if (node) {node.dataset.autoTranslation=key;paragraphObserver.observe(node);}
}
function bindQuestionOption(node, choose) {
    node.addEventListener('click',event=>{
        if (event.target.closest('button,input,select,textarea,a,summary,details,label,[contenteditable]') || !getSelection().isCollapsed) return;
        choose();
    });
    node.addEventListener('keydown',event=>{if (event.target===node && (event.key==='Enter' || event.key===' ')) {event.preventDefault();choose();}});
}
function renderQuestionMode() {
    const composer=$('noteComposer');
    if ($('questionModeCards').contains(composer) || $('questionModeQuote').contains(composer)) $('questionComposerDock').appendChild(composer);
    questionObserver?.disconnect(); questionNodes.clear(); questionSources.clear();
    const choice = $('questionModeChoice'), previous = selectedQuestion;
    choice.replaceChildren();
    const query=$('questionQuery').value.trim().toLocaleLowerCase();
    const visible=questionRows.filter(row=>[row.question.id,row.question.file,row.question.quote].some(value=>value.toLocaleLowerCase().includes(query)));
    $('questionFilterStatus').textContent='匹配 '+visible.length+' / '+questionRows.length+' 个问题；筛选不会改变当前审核项。';
    if (previous && previous!=='__unbound__' && !visible.some(row=>row.key===previous)) {
        const row=questionRows.find(item=>item.key===previous);
        if (row) {const option=document.createElement('option'); option.value=row.key; option.textContent=row.question.id+' · '+row.question.file+'（当前问题，不在筛选结果中）';choice.appendChild(option);}
    }
    for (const row of visible) {
        const option=document.createElement('option'); option.value=row.key;
        const duplicates = questionRows.filter(other => other.question.id === row.question.id && other.question.file === row.question.file);
        option.textContent=row.question.id + ' · ' + row.question.file + (duplicates.length > 1 ? ' · ' + row.question.quote : '');
        choice.appendChild(option);
    }
    const unbound=document.createElement('option'); unbound.value='__unbound__'; unbound.textContent='未绑定问题的修改'; choice.appendChild(unbound);
    selectedQuestion = [...choice.options].some(option => option.value === previous) ? previous : choice.options[0].value;
    choice.value = selectedQuestion;
    renderQuestionStage();
    $('questionModeQuote').textContent = questionRows.find(row => row.key === selectedQuestion)?.question.quote || '';
    const kindFilter=$('questionType').value;
    const entries=reviewMode !== 'question' ? [] : questionEntries().filter(entry=>!kindFilter || kindFilter==='rework' && entry.status==='rework' || kindFilter==='conflict' && (entry.conflict || entry.source_match===false) ||
        ['number','citation','math','term'].includes(kindFilter) && questionEntryDraft(entry) ||
        entry.card?.options.some(option=>(option.fact_changes || []).some(change=>change.kind===kindFilter))), root=$('questionModeCards'); root.replaceChildren();
    const quote=$('questionModeQuote'); quote.replaceChildren();
    const selectedRow=questionRows.find(row=>row.key===selectedQuestion), quoteEntry=selectedRow?.entries.find(entry=>entry.card);
    if (quoteEntry && reviewMode === 'question') {
        const text=document.createElement('div'); text.className='review-text'; quote.appendChild(text);
        models.set(text,math.render(text,selectedRow.question.quote,[],'readonly',sourceMode ? 'source' : 'preview',globalThis.katex));
        bindQuestionSource(text,quoteEntry,'question',undefined,selectedRow.question.quote);
        questionTranslationControl(quote,quoteEntry,'question',undefined,selectedRow.question.quote);
    } else if (selectedRow) quote.textContent=selectedRow.question.quote;
    for (const [kind,label] of [['manuscript','正文'],['response','回复信']]) {
        const column=document.createElement('section'), heading=document.createElement('h4'); heading.textContent=label; column.appendChild(heading);
        for (const entry of entries.filter(e=>e.kind===kind)) {
            const card=document.createElement('article'), title=document.createElement('h4');
            card.dataset.questionTarget=entry.id; card.dataset.questionVersion=entry.version;
            const activeDraft=questionEntryDraft(entry);
            title.textContent=entry.id + ' · ' + entry.file + (entry.scope_policy === 'group' ? ' · 整组审核' : '') + (entry.version ? ' · 版本 ' + entry.version.slice(0,8) : '') + (entry.location ? ' · ' + (entry.location.heading || '') : '') + (entry.conflict ? ' · 定位冲突' : '') + (entry.card?.postponed ? ' · 暂缓' : '') + (entry.freshness === 'needs-recheck' ? ' · 依赖已变化，需复核' + (entry.deps?.length ? ' · 关联 ' + entry.deps.join('、') : '') : '') + (entry.readiness ? ' · ' + (entry.readiness.ready ? '回复可审核' : entry.readiness.reason + ' ' + (entry.readiness.blockers || []).join(',')) : '') + (entry.status==='rework' ? ' · 返修' : '') + (activeDraft ? ' · 未保存草稿，变化标记待保存后重算' : '') + (entry.openRequests ? ' · 有待处理批注' : '') + (!entry.card ? ' · 已处理或历史不可用' : '');
            if (entry.version) title.title='完整版本：'+entry.version;
            card.appendChild(title);
            if (entry.archived) {const note=document.createElement('p');note.textContent='该已完结项的候选已精简；保留的依赖身份不含可查看的历史正文。';card.appendChild(note);}
            else if (entry.generation > (entry.versions?.length || 0)) {const note=document.createElement('small');note.textContent='部分旧版已精简；只能查看仍保留的版本。';card.appendChild(note);}
            if (entry.card) {
                const check=document.createElement('input'), select=document.createElement('select'); check.type='checkbox'; check.setAttribute('aria-label','选择 '+entry.id);
                const eligible=batchEligible({...entry,postponed:entry.card.postponed});
                check.dataset.unavailable=String(!eligible);
                check.checked=batchSelection.has(entry.id); check.dataset.questionItem=entry.id;
                for (const o of entry.card.options) {const option=document.createElement('option');option.value=o.label;option.textContent=o.label;select.appendChild(option);}
                select.value=batchSelection.get(entry.id)?.option || entry.card.options[0]?.label;
                select.setAttribute('aria-label',entry.id+' 接收方案');
                check.disabled = !check.checked && !eligible;
                check.addEventListener('change',()=>{if(check.checked) batchSelection.set(entry.id,{id:entry.id,version:entry.version,option:select.value}); else batchSelection.delete(entry.id); check.disabled=!check.checked && !eligible; saveBatchSelection(); selectedCount();});
                const reference=document.createElement('div'), referenceTitle=document.createElement('strong'), referenceText=document.createElement('pre'), referenceWarning=document.createElement('small');
                reference.className='questionReference'; referenceTitle.textContent='原文'; referenceText.className='review-text'; reference.append(referenceTitle,referenceText,referenceWarning);
                const comparison=document.createElement('div'); comparison.className='questionOptions';
                const translations=[];
                const compareLabel=document.createElement('label'), compareChoice=document.createElement('select');
                compareLabel.textContent='正文对照（与接收选择独立） ';
                compareChoice.setAttribute('aria-label',entry.id+' 正文对照');
                const originalChoice=document.createElement('option'); originalChoice.value=''; originalChoice.textContent='原文与各方案'; compareChoice.appendChild(originalChoice);
                for (let i=0;i<entry.card.options.length;i++) for (let j=i+1;j<entry.card.options.length;j++) {
                    const pair=document.createElement('option'); pair.value=entry.card.options[i].label+':'+entry.card.options[j].label;
                    pair.textContent=entry.card.options[i].label+' 与 '+entry.card.options[j].label; compareChoice.appendChild(pair);
                }
                const compareKey=JSON.stringify([currentSession,entry.id,entry.version]);
                compareChoice.value=questionComparisons.get(compareKey) || '';
                compareLabel.appendChild(compareChoice);
                const optionNodes=entry.card.options.map(option=>{
                    const node=document.createElement('div'), heading=document.createElement('strong'), text=document.createElement('pre');
                    node.className='questionOption'; node.tabIndex=0; node.setAttribute('role','group'); node.dataset.batchOption=option.label;
                    heading.textContent='方案 '+option.label+(option.label==='A' ? ' · 推荐' : ''); text.className='review-text';
                    const choose=()=>{
                        const live=directoryItems.find(item=>item.id===entry.id), chosen=batchSelection.get(entry.id);
                        if (!live || live.version!==entry.version || chosen && chosen.version!==entry.version) {status('审核项版本已变化，请重新核对所选项。',true);return;}
                        if (waiting || coordinating || unavailable || conflict || entry.conflict || entry.source_match===false || entry.card.postponed || entry.readiness?.ready===false || questionEntryDraft(entry)) {status('当前项暂不可批选，请先处理草稿、暂缓、依赖或定位冲突。',true);return;}
                        select.value=option.label;
                        if (!check.checked) {check.checked=true;check.dispatchEvent(new Event('change'));}
                        else select.dispatchEvent(new Event('change'));
                    };
                    bindQuestionOption(node,choose);
                    const actions=document.createElement('div'); actions.className='optionActions';
                    for (const [intent,label] of [['preview','预览'],['editToggle','编辑'],['optionNote','批注'],['accept','选择并核对']]) {
                        const button=document.createElement('button'); button.dataset.action='questionCard'; button.dataset.intent=intent;
                        button.dataset.target=entry.id; button.dataset.targetVersion=entry.version; button.dataset.questionKey=selectedQuestion; button.dataset.option=option.label;
                        button.dataset.targetMismatch=String(!!entry.conflict || entry.source_match===false);
                        button.dataset.postponed=String(!!entry.card.postponed);
                        button.dataset.responseBlocked=String(entry.readiness?.ready === false);
                        if (intent==='accept' && entry.card.postponed) button.title='本项已暂缓；请打开本项并恢复到活跃队列。';
                        button.textContent=label; if (intent!=='accept') button.className='secondary'; actions.appendChild(button);
                        button.disabled=cardButtonDisabled(button);
                    }
                    node.append(heading,actions,text);
                    (entry.card.fact_evidence || []).forEach((item,index)=>{if(item.option!==option.label)return;const button=document.createElement('button');button.className='secondary';button.dataset.action='evidence';button.dataset.option=option.label;button.dataset.index=index;button.dataset.target=entry.id;button.dataset.targetVersion=entry.version;button.textContent='证据：'+item.file+' · '+item.quote;node.appendChild(button);});
                    comparison.appendChild(node); return {option,node,text};
                });
                const updateExcerpt=()=>{
                    const isCurrent=entry.id===current?.id && entry.version===current.version;
                    const sourceEdited=isCurrent && (sourceDraftStale || data?.block && $('blockSource').value!==data.block.text.replace(/\r\n/g,'\n'));
                    const full=$('questionViewStyle').value==='full';
                    const changes=optionNodes.map(({option})=>math.wordChanges(entry.card.original,isCurrent ? displayed(options.find(item=>item.label===option.label) || option) : option.after));
                    const original=sourceEdited || full ? entry.card.original : changedLines(entry.card.original,changes.flat(),'old') || entry.card.original;
                    models.set(referenceText,math.render(referenceText,original,[],'original',sourceMode ? 'source' : 'preview',globalThis.katex));
                    if (!activeDraft) bindQuestionSource(referenceText,entry,'original',undefined,original);
                    referenceWarning.textContent=sourceEdited ? '原文草稿尚未保存，变更片段暂不可用；请回到本项核对。' : '';
                    optionNodes.forEach(({option,node,text},index)=>{
                        const value=isCurrent ? displayed(options.find(item=>item.label===option.label) || option) : option.after;
                        const clipped=sourceEdited || full ? value : changedLines(value,changes[index],'new') || value;
                        const baseline=sourceEdited || full ? entry.card.original : changedLines(entry.card.original,changes[index],'old') || entry.card.original;
                        const visibleChanges=sourceEdited ? [] : full ? changes[index] : math.wordChanges(baseline,clipped);
                        models.set(text,math.render(text,clipped,visibleChanges,'candidate',sourceMode ? 'source' : 'preview',globalThis.katex));
                        if (!activeDraft) bindQuestionSource(text,entry,'candidate',option.label,clipped);
                        node.querySelector('strong').textContent='方案 '+option.label+(option.label==='A' ? ' · 推荐' : '')+(isCurrent && value!==option.after ? '（未保存草稿）' : '');
                    });
                    const [leftLabel,rightLabel]=compareChoice.value.split(':');
                    if (leftLabel && rightLabel) {
                        const left=optionNodes.find(node=>node.option.label===leftLabel), right=optionNodes.find(node=>node.option.label===rightLabel);
                        const leftValue=isCurrent ? displayed(options.find(item=>item.label===leftLabel) || left.option) : left.option.after;
                        const rightValue=isCurrent ? displayed(options.find(item=>item.label===rightLabel) || right.option) : right.option.after;
                        const pairChanges=math.wordChanges(leftValue,rightValue);
                        const leftText=full ? leftValue : changedLines(leftValue,pairChanges,'old') || leftValue;
                        const rightText=full ? rightValue : changedLines(rightValue,pairChanges,'new') || rightValue;
                        const visible=full ? pairChanges : math.wordChanges(leftText,rightText);
                        reference.hidden=true;
                        optionNodes.forEach(node=>{node.node.hidden=node!==left && node!==right;});
                        left.node.querySelector('strong').textContent+=' · 基准';
                        right.node.querySelector('strong').textContent+=' · 比较';
                        models.set(left.text,math.render(left.text,leftText,visible,'original',sourceMode ? 'source' : 'preview',globalThis.katex));
                        models.set(right.text,math.render(right.text,rightText,visible,'candidate',sourceMode ? 'source' : 'preview',globalThis.katex));
                        if (!activeDraft) {bindQuestionSource(left.text,entry,'candidate',leftLabel,leftText,compareChoice.value);bindQuestionSource(right.text,entry,'candidate',rightLabel,rightText,compareChoice.value);}
                    } else {reference.hidden=false;optionNodes.forEach(node=>{node.node.hidden=false;});}
                    return changes;
                };
                compareChoice.addEventListener('change',()=>{questionComparisons.set(compareKey,compareChoice.value);updateExcerpt();translations.forEach(node=>{node.hidden=!!compareChoice.value;});observeQuestionTranslations();});
                select.addEventListener('change',()=>{if(check.checked && batchSelection.get(entry.id)?.version===entry.version) {batchSelection.set(entry.id,{id:entry.id,version:entry.version,option:select.value});saveBatchSelection();selectedCount();}updateExcerpt();});
                card.append(check,select,compareLabel);
                const changes=updateExcerpt();
                if (!activeDraft) {
                    const full=$('questionViewStyle').value==='full';
                    translations.push(questionTranslationControl(reference,entry,'original',undefined,full ? entry.card.original : changedLines(entry.card.original,changes.flat(),'old')));
                    optionNodes.forEach(({option,node},index)=>translations.push(questionTranslationControl(node,entry,'candidate',option.label,full ? option.after : changedLines(option.after,changes[index],'new'))));
                    translations.forEach(node=>{node.hidden=!!compareChoice.value;});
                }
                const excerpts=document.createElement('div');
                renderExcerptViews(excerpts,entry.card.excerpt_views,entry.card.excerpt_conflict);
                card.append(reference,excerpts,comparison);
            }
            if (entry.versions?.length>1) renderHistory(card,entry);
            const open=document.createElement('button');open.className='secondary';open.dataset.action='questionCard';open.dataset.intent='open';open.dataset.questionKey=selectedQuestion;open.dataset.target=entry.id;open.dataset.targetVersion=entry.version;open.textContent='打开本项（段落审核）';
            if (entry.card) card.appendChild(open);
            column.appendChild(card);
        }
        root.appendChild(column);
    }
    $('questionModeScope').textContent=selectedQuestion === '__unbound__' ? '未绑定不代表没有修改。' : '';
    if (reviewMode === 'question') {
        if ($('notesPanel').parentElement !== $('questionNotesDock')) $('questionNotesDock').append($('previousFeedback'), $('notesPanel'));
    } else if ($('notesPanel').parentElement === $('questionNotesDock')) {
        $('previousFeedbackDock').after($('previousFeedback')); $('notesDock').after($('notesPanel'));
    }
    $('questionNotesDock').hidden = unavailable;
    updateNotesTitle();
    $('questionModeView').hidden=reviewMode!=='question'; $('review').hidden=reviewMode==='question' || unavailable;
    document.querySelector('[data-action="paragraphMode"]').setAttribute('aria-pressed',String(reviewMode==='paragraph'));
    document.querySelector('[data-action="questionMode"]').setAttribute('aria-pressed',String(reviewMode==='question'));
    selectedCount();
    observeQuestionTranslations();
    observeParagraphTranslations();
    placeComposer();
    if (selected?.questionKey && !$('noteComposer').hidden) {
        $('scope').textContent=selectionLabel(selected)+'选区：'+selected.value.slice(selected.start,selected.end)
            +(reviewMode!=='question' || selected.questionKey!==selectedQuestion ? '；原问题已切换，请返回原问题后保存或重新选择。' : '');
    }
}
function renderHistory(card,entry) {
    const history=document.createElement('details'), summary=document.createElement('summary');
    const versionSelect=document.createElement('select'), oldOption=document.createElement('select'), newOption=document.createElement('select');
    const result=document.createElement('div'), message=document.createElement('p');
    summary.textContent='保留版本只读对照'; history.appendChild(summary);
    for (const version of entry.versions.slice(0,-1)) {const o=document.createElement('option');o.value=version;o.textContent=version.slice(0,8);o.title=version;versionSelect.appendChild(o);}
    const key=version=>JSON.stringify([currentSession,selectedQuestion,entry.id,entry.version,version]);
    const draw=()=>{
        result.replaceChildren();
        const previous=historyVersions.get(key(versionSelect.value));
        const latest=entry.card || historyVersions.get(key(entry.version));
        message.textContent=previous?.error || latest?.error || (previous && latest ? '只读比较；历史版本不能接收或覆盖。' : '正在读取保留版本；已精简的内容不可恢复。');
        if (!previous || !latest || previous.error || latest.error) return;
        const fill=(select,values,prefix)=>{const selected=select.value;select.replaceChildren();for(const option of values){const o=document.createElement('option');o.value=option.label;o.textContent=prefix+option.label;select.appendChild(o);}if([...select.options].some(o=>o.value===selected))select.value=selected;};
        fill(oldOption,previous.options,'历史 ');fill(newOption,latest.options,'当前 ');
        const left=previous.options.find(o=>o.label===oldOption.value), currentOption=latest.options.find(o=>o.label===newOption.value);
        if (!left || !currentOption) return;
        const right=entry.id===current?.id && entry.version===current.version ? displayed(options.find(o=>o.label===currentOption.label) || currentOption) : currentOption.after;
        const original=document.createElement('details'), originalTitle=document.createElement('summary'), originalText=document.createElement('pre');
        originalTitle.textContent='历史版本原文';originalText.textContent=previous.original;original.append(originalTitle,originalText);result.appendChild(original);
        const changes=math.wordChanges(left.after,right);
        for (const [label,value,side] of [['历史 '+versionSelect.value.slice(0,8)+' · '+left.label,left.after,'original'],['当前 '+entry.version.slice(0,8)+' · '+currentOption.label,right,'candidate']]) {
            const section=document.createElement('section'), heading=document.createElement('strong'), text=document.createElement('pre');
            heading.textContent=label;text.className='review-text';section.append(heading,text);result.appendChild(section);
            models.set(text,math.render(text,value,changes,side,sourceMode ? 'source' : 'preview',globalThis.katex));
        }
    };
    const request=()=>{
        for(const version of [versionSelect.value,...(entry.card?[]:[entry.version])]) if(!historyVersions.has(key(version)))
            send('historyVersion',{session:currentSession,questionKey:selectedQuestion,target:entry.id,targetVersion:entry.version,historyVersion:version},false);
        draw();
    };
    history.dataset.historyTarget=entry.id;history.addEventListener('historyUpdated',draw);
    history.addEventListener('toggle',()=>{if(history.open)request();});versionSelect.addEventListener('change',request);
    oldOption.addEventListener('change',draw);newOption.addEventListener('change',draw);
    history.append('历史版本 ',versionSelect,' 历史方案 ',oldOption,' 当前方案 ',newOption,message,result);card.appendChild(history);
}
function bindQuestionSource(node,entry,side,option,source,comparison) {
    const viewStyle=$('questionViewStyle').value;
    const key=JSON.stringify([currentSession,selectedQuestion,entry.id,entry.version,side,option || '',viewStyle,source,...(comparison ? [comparison] : [])]);
    node.dataset.questionSource=key;
    questionSources.set(key,{node,session:currentSession,questionKey:selectedQuestion,target:entry.id,targetVersion:entry.version,side,option,viewStyle,source,comparison});
}
function markDirectoryCursor() {
    for (const node of $('directoryResults').querySelectorAll('button')) {
        const active = node.dataset.target === directoryCursor;
        node.classList.toggle('directoryCurrent', active);
        if (active) node.setAttribute('aria-current', 'true'); else node.removeAttribute('aria-current');
    }
}
function renderOption(o) {
    let article = $('option-' + o.label);
    if (!article) {article = document.createElement('article'); article.id = 'option-' + o.label; $('options').appendChild(article);}
    article.dataset.reviewId = current.id; article.dataset.reviewVersion = current.version;
    article.className = [choice === o.label ? 'selected' : '', focused === o.label ? 'focused' : focused ? 'folded' : ''].join(' ');
    if (!article.children.length) article.innerHTML = '<div class="optionHeading"><h4><span class="letter"></span><span class="badge"></span></h4>'
        + '<div class="optionActions"><button data-action="preview" data-option="' + o.label + '" class="secondary" title="预览本方案的审核 PDF">预览</button><button data-action="focus" data-option="' + o.label + '" class="secondary">' + (focused === o.label ? '返回比较' : '展开') + '</button><button data-action="translateCard" data-option="' + o.label + '" class="secondary">翻译／收起</button><button data-action="choose" class="secondary" aria-pressed="false" data-option="' + o.label + '">选择 ' + o.label + '</button><details class="more"><summary title="更多方案操作" aria-label="更多方案操作">⋯</summary><div class="menu"><button data-action="editToggle" data-option="' + o.label + '">编辑候选</button><button data-action="optionNote" data-option="' + o.label + '">针对 ' + o.label + ' 写返修要求</button></div></details></div></div><small class="draftLabel"></small>'
        + '<div class="detail"><div class="review-text" id="text-' + o.label + '" data-side="candidate" data-option="' + o.label + '"></div><div class="evidenceLinks"></div><div class="zh" id="zh-' + o.label + '" ' + (chinese ? '' : 'hidden') + '></div>'
        + '<div id="editor-' + o.label + '" hidden><textarea class="edit" id="edit-' + o.label + '" data-option="' + o.label + '" spellcheck="false"></textarea><button data-action="previewColorMarks" class="secondary" data-option="' + o.label + '">预览合并修订标记</button><p id="colorMarkWarning-' + o.label + '" role="alert" hidden></p><button data-action="save" title="保存此候选（Ctrl/Cmd+Enter）" data-write data-option="' + o.label + '">保存 ' + o.label + '（不接收）</button><button data-action="saveAccept" data-write data-option="' + o.label + '">保存并接收 ' + o.label + '</button><small>“保存”只更新待审版本；“保存并接收”替换正文并进入下一项。</small></div><details class="reason"><summary>修改说明</summary><div class="review-text"></div></details></div>';
    const menu=article.querySelector('.optionActions .menu');
    for (const action of ['focus','translateCard','preview','editToggle','optionNote']) menu.appendChild(article.querySelector('[data-action="'+action+'"]'));
    article.querySelector('[data-action="translateCard"]').textContent='翻译／收起译文';
    const reason=article.querySelector('.reason');
    reason.hidden=!o.reason;
    reason.open=false;
    reason.querySelector('div').textContent=o.reason || '';
    article.querySelector('.evidenceLinks').innerHTML=(data.fact_evidence || []).map((item,index)=>item.option===o.label ? '<button class="secondary" data-action="evidence" data-option="'+esc(o.label)+'" data-index="'+index+'">证据：'+esc(item.file)+' · '+esc(item.quote)+'</button>' : '').join('');
    if (translatedText.has(o.label) && translatedText.get(o.label).source !== o.after) {
        translatedText.delete(o.label); $('zh-' + o.label).textContent = ''; rendered.delete($('zh-' + o.label));
    }
    const text = drafts.get(o.label) ?? o.after.replace(/\r\n/g, '\n');
    if ($('edit-' + o.label).value !== text) $('edit-' + o.label).value = text;
}
function hasDraft(o) {return drafts.has(o.label) && drafts.get(o.label) !== o.after.replace(/\r\n/g, '\n');}
function displayed(o) {return hasDraft(o) ? drafts.get(o.label) : o.after;}
function textChanges(node, before, after, translated = false) {
    const saved = differences.get(node);
    if (saved?.before === before && saved.after === after) return saved.changes;
    const changes = math.wordChanges(before, after, translated);
    differences.set(node, {before, after, changes});
    return changes;
}
function renderReadings() {
    const pair = comparison === 'original' ? [] : comparison.split(':');
    const left = options.find(o => o.label === pair[0]), right = options.find(o => o.label === pair[1]);
    const paired = !!(left && right);
    const pairChanges = paired ? textChanges($('comparisonChoice'), displayed(left), displayed(right)) : undefined;
    const selectedOption = options.find(o => o.label === (choice || preview)) || options[0];
    $('originalTarget').textContent=paired ? '' : '对照方案 '+selectedOption.label;
    const originalChanges = hasDraft(selectedOption) ? textChanges($('text-' + selectedOption.label), data.original, displayed(selectedOption)) : selectedOption.changes;
    renderText($('original'), data.original, paired ? [] : originalChanges, 'original');
    let excerpts = $('excerptViews');
    if (!excerpts) {excerpts = document.createElement('div'); excerpts.id = 'excerptViews'; $('original').after(excerpts);}
    renderExcerptViews(excerpts, data.excerpt_views, data.excerpt_conflict);
    const manual = options.some(o => o.manually_edited || hasDraft(o));
    $('comparisonNotice').hidden = !paired;
    $('comparisonNotice').textContent = paired ? `${left.label} → ${right.label}：仅突出两个方案之间的差异，不改变 PDF 或接收结果；请核对已选方案后再接收。` : '';
    for (const o of options) {
        const article = $('option-' + o.label), draft = hasDraft(o);
        article.hidden = paired && !pair.includes(o.label);
        const pick=article.querySelector('[data-action="choose"]'), isChosen=choice===o.label;
        article.classList.toggle('selected',isChosen);
        pick.setAttribute('aria-pressed',String(isChosen));
        pick.textContent=(isChosen ? '✓ 已选 ' : '选择 ')+o.label;
        article.querySelector('.letter').textContent=o.label;
        article.querySelector('.badge').textContent=paired ? o===left ? '基准' : o===right ? '比较' : '' : o.label==='A' && !manual ? '推荐' : '';
        article.querySelector('.draftLabel').textContent = draft ? '未保存预览；译文保存后更新。'
            : o.manually_edited ? '作者已手动调整。' : '';
        $('zh-' + o.label).hidden = !chinese || draft;
        if (article.hidden) continue;
        const changes = paired ? pairChanges : draft ? textChanges($('text-' + o.label), data.original, displayed(o)) : o.changes;
        const node = $('text-' + o.label);
        renderText(node, displayed(o), changes, paired && o === left ? 'original' : 'candidate');
        if (paired && !models.get(node).text.trim()) {
            node.textContent = o === left ? '基准方案为空。' : '比较方案为空。'; rendered.delete(node);
        }
    }
    highlightSelection();
    placeComposer();
    for (const [key, entry] of translatedText) renderTranslation(key, entry);
    observeParagraphTranslations();
}
function queueDraftPreview() {
    if (draftFrame !== undefined) return;
    draftFrame = requestAnimationFrame(() => {draftFrame = undefined; if (data && !unavailable) keepReading(renderReadings);});
}
function renderQuestions(questions) {
    const container = $('questions'), existing = new Map([...container.children].map(n => [n.dataset.key, n]));
    const entries = new Map([...existing].map(([key, node]) => [key, translatedText.get('question' + node.dataset.index)]));
    for (const key of translatedText.keys()) if (key.startsWith('question')) translatedText.delete(key);
    const keys = new Set(questions.map(q => JSON.stringify([q.id, q.file, q.quote])));
    for (const [key, node] of existing) if (!keys.has(key)) {
        if (node.contains($('noteComposer'))) $('composerDock').appendChild($('noteComposer'));
        node.remove();
    }
    if (!questions.length) {container.textContent = '当前未关联审稿问题；新论文撰写可以不关联。'; highlightSelection(); return;}
    if (!container.children.length) container.textContent = '';
    for (const [index, q] of questions.entries()) {
        const key = JSON.stringify([q.id, q.file, q.quote]);
        let node = existing.get(key);
        if (!node) {
            node = document.createElement('div'); node.className = 'question'; node.dataset.key = key;
            node.innerHTML = '<details><summary><strong></strong></summary><div class="questionHeading"><div><button class="secondary" data-action="question" title="跳转到原始审稿意见文件位置">原始位置</button><button class="secondary" data-action="questionFocus">进入问题审核</button><button class="secondary" data-action="related" title="查看本问题关联的全部改动">全部改动</button></div></div><div class="review-text"></div><div class="zh"></div></details>';
            const summary=Array.from(q.quote.replace(/\s+/g, ' '));
            const tag=document.createElement('span');tag.textContent=q.id;
            node.querySelector('strong').append(tag,summary.slice(0,100).join('') + (summary.length > 100 ? '…' : ''));
        }
        if (container.children[index] !== node) container.insertBefore(node, container.children[index] || null);
        node.dataset.index = String(index);
        for (const b of node.querySelectorAll('button')) b.dataset.index = String(index);
        const text = node.querySelector('.review-text'), zh = node.querySelector('.zh');
        text.id = 'question-text-' + index; zh.id = 'zh-question' + index; zh.hidden = !chinese;
        text.dataset.question = String(index);
        renderText(text, q.quote, [], 'readonly');
        const entry = entries.get(key);
        if (entry && entry.source === q.quote) translatedText.set('question' + index, entry);
    }
    for (const [key, entry] of translatedText) if (key.startsWith('question')) renderTranslation(key, entry);
    highlightSelection();
}
function noteOrigin(n) {
    const context = n.display_context;
    const origin = context ? (context.question ? context.question.id : n.option ? '方案 ' + n.option : '原文') + (context.kind === 'translation' ? '译文' : '审稿问题') : n.option || '整项';
    return origin + ' · ' + ({revision:'普通返修',skill:'完善通用 SKILL',personal:'完善我的习惯',paper_requirements:'完善本论文要求',paper_background:'论文背景',discussion:'仅提问或讨论'}[n.purpose || 'revision']) + ' · ' + (n.version === current.version ? '当前内容' : '此前内容');
}
function validFulfillments(n) {
    if (data.source_match === false || n.held || (n.purpose || 'revision') !== 'revision') return [];
    if (data.block && $('blockSource').value !== data.block.text.replace(/\r\n/g, '\n')) return [];
    return (data.fulfillment || []).filter(m => {
        const option = options.find(o => o.label === m.option);
        return m.request === n.id && m.request_version === n.version && m.request_text === n.text &&
            option && !hasDraft(option) && Number.isInteger(m.start) && Number.isInteger(m.end) &&
            m.start >= 0 && m.start < m.end && m.end <= Array.from(option.after).length && Array.from(option.after).slice(m.start,m.end).join('') === m.quote &&
            ['attempted','partial','author','evidence'].includes(m.status) && typeof m.explanation === 'string' && m.explanation.trim();
    });
}
function adaptationState(n) {
    if (n.held) return '已暂留';
    if ((n.purpose || 'revision') !== 'revision') return '保留原要求';
    if (data.block && $('blockSource').value !== data.block.text.replace(/\r\n/g, '\n')) return '需要重新适配';
    if (validFulfillments(n).length) return '适配结果待审核';
    if (n.side === 'candidate' && options.some(o => o.label === n.option && hasDraft(o))) return '需要重新适配';
    if (data.source_match !== false && !n.source_stale && (data.feedback_associations || []).some(a => a.id === n.id && a.version === n.version)) return '已关联当前内容';
    return '需要重新适配';
}
function adaptationButton(n) {
    return adaptationState(n) === '需要重新适配' && n.id && n.version
        ? '<button class="secondary" data-action="adaptNote" data-note-id="' + esc(n.id) + '" data-note-version="' + esc(n.version) + '">按现稿适配</button>' : '';
}
function handoffNoteButton(n, count) {
    if (!n.id || !n.version) return '';
    if (!count) return '';
    const tip = '按设置交接本项当前版本的 ' + count + ' 条新增批注；不自动发送';
    return '<button class="secondary" data-action="handoffNote" data-note-id="' + esc(n.id) + '" data-note-version="' + esc(n.version) + '" data-tip="' + esc(tip) + '" aria-label="发送本项批注给 Agent。' + esc(tip) + '">发送本项批注给 Agent</button>';
}
function fulfillmentText(n) {
    if (data.block && $('blockSource').value !== data.block.text.replace(/\r\n/g, '\n')) return '<p>原文草稿尚未核对返修说明。</p>';
    const mappings = validFulfillments(n);
    if (mappings.length) return mappings.map(m => '<p>返修说明（已保存本版） · 方案 ' + esc(m.option) + ' · ' + esc(({attempted:'已尝试',partial:'部分',author:'待作者',evidence:'待证据'})[m.status]) + '：' + esc(m.explanation) + ' <button class="secondary" data-action="locateFulfillment" data-mapping="' + data.fulfillment.indexOf(m) + '">查看对应文字：' + esc(m.quote) + '</button></p>').join('');
    return data.source_match === false || n.source_stale ? '<p>原文或批注基准已变化，请重新核对返修说明。</p>' : '<p>本版未说明此要求的处理情况。</p>';
}
function visibleFeedback(note) {
    return note.held || !['resolved', 'closed-by-author-acceptance', 'closed-by-author-rejection'].includes(note.status);
}
function renderPreviousNotes(handoffCount) {
    const container = $('previousNotes');
    const heldPrevious = new Set((data.edit.previous_feedback?.requests || []).filter(n => n.held).map(n => JSON.stringify([n.id,n.version])));
    const active = new Set((data.edit.requests || []).filter(n => visibleFeedback(n) || heldPrevious.has(JSON.stringify([n.id,n.version]))).map(n => JSON.stringify([n.id, n.version])));
    const notes = (data.edit.previous_feedback?.requests || []).filter(n => visibleFeedback(n) && !active.has(JSON.stringify([n.id, n.version])));
    $('previousFeedback').hidden = !notes.length;
    const signature = JSON.stringify([notes, current.version, handoffCount, notes.map(n => [data.edit.versions.indexOf(n.version), adaptationState(n)]), data.fulfillment, data.feedback_associations, options, data.source_match]);
    if (container.dataset.signature === signature) return;
    container.dataset.signature = signature;
    container.innerHTML = notes.map(n => '<div class="note"><strong>' + esc(noteOrigin(n)) + '</strong><div class="review-text">' + esc(n.text) + '</div>' +
        ((n.display_context?.quote ?? n.quote) ? '<details><summary>此前选区</summary><div class="review-text">' + esc(n.display_context?.quote ?? n.quote) + '</div></details>' : '') + '<p>' + esc(adaptationState(n)) + '</p>' + adaptationButton(n) + handoffNoteButton(n, handoffCount) + fulfillmentText(n) + '</div>').join('');
}
function updateNotesTitle() {
    const count=$('notes').children.length;
    $('notesTitle').textContent=(reviewMode==='question' ? '当前项 '+current.id+' · ' : '')+'返修批注 '+count+($('notes').hidden?' ▸':' ▾');
    $('notesTitle').setAttribute('aria-expanded',String(!$('notes').hidden));
}
function renderNotes(requests) {
    const handoffCount = feedbackRows.filter(row => row.id === current.id && row.currentHandoff).length;
    renderPreviousNotes(handoffCount);
    const heldPrevious = new Set((data.edit.previous_feedback?.requests || []).filter(n => n.held).map(n => JSON.stringify([n.id,n.version])));
    requests = requests.filter(n => visibleFeedback(n) || heldPrevious.has(JSON.stringify([n.id,n.version])))
        .map(n => heldPrevious.has(JSON.stringify([n.id,n.version])) ? {...n, held:true} : n);
    const container = $('notes');
    for (const node of [...container.children]) if (!requests.some(n => n.id === node.dataset.noteId)) {
        if (node.contains($('noteComposer'))) $('notes').before($('noteComposer'));
        node.remove();
    }
    for (const n of requests) {
        let node = [...container.children].find(node => node.dataset.noteId === n.id);
        if (!node) {node = document.createElement('div'); node.className = 'note'; node.dataset.noteId = n.id; container.appendChild(node);}
        const mappings = (data.fulfillment || []).filter(m => m.request === n.id && m.request_version === n.version && m.request_text === n.text);
        const signature = JSON.stringify([n, n.version === current.version, handoffCount, mappings, adaptationState(n), data.feedback_associations, options, data.source_match]);
        if (node.dataset.signature === signature) continue;
        node.dataset.signature = signature;
        if (node.contains($('noteComposer'))) $('notes').before($('noteComposer'));
        const context = n.display_context;
        const origin = noteOrigin(n);
        node.innerHTML = '<strong>' + esc(origin) + ' · ' + esc(n.status) + (n.held ? ' · 暂留' : '') + (n.source_stale ? ' · 原批注，内容已变' : '') + '</strong><div class="review-text">' + esc(n.text) + '</div><details><summary>查看批注选区</summary><button class="secondary noteQuote" data-action="locateNote" title="定位并高亮本条批注的准确范围">' + esc(context?.quote ?? n.quote) + '</button></details>' +
            (n.status === 'open' && n.version === current.version ? '<button class="secondary" data-action="editNoteOpen">编辑批注</button>' : '') +
            '<p>' + esc(adaptationState(n)) + '</p>' + adaptationButton(n) + handoffNoteButton(n, handoffCount) + fulfillmentText(n);
    }
    updateNotesTitle();
    placeComposer();
    buttons();
}
function placeComposer() {
    const composer = $('noteComposer'), activeInput = composer.contains(document.activeElement) ? document.activeElement : undefined;
    const previousParent = composer.parentElement;
    const notes = [...$('notes').children], target = editingNote && notes.find(n => n.dataset.noteId === editingNote.id);
    for (const note of notes) note.classList.toggle('editing', note === target);
    if (target) {
        if ($('notes').hidden && !composer.hidden) {$('notes').hidden=false;updateNotesTitle();}
        if (composer.parentElement !== target) target.appendChild(composer);
    }
    else {
        const side = selected?.side || ($('scopeChoice').value === 'original' ? 'original' : 'candidate');
        const label = selected?.option || $('scopeChoice').value;
        const content = selected && (selected.questionSourceKey || ['question', 'translation'].includes(side)) ? selectionNode(selected) : side === 'original' ? $('originalZh') : $('zh-' + label);
        const article = content?.closest('article');
        const obscured = article && (article.hidden || article.classList.contains('folded'));
        if (!composer.hidden && reviewMode==='question' && (!content || !$('questionModeView').contains(content))) {
            if (composer.parentElement !== $('questionComposerDock')) $('questionComposerDock').appendChild(composer);
        }
        else if (!composer.hidden && reviewMode==='paragraph' && content && $('questionModeView').contains(content)) {
            if (composer.parentElement !== $('composerDock')) $('composerDock').appendChild(composer);
        }
        else if (content && !composer.hidden && obscured) {if (composer.parentElement !== $('composerDock')) $('composerDock').appendChild(composer);}
        else if (content && !composer.hidden) {if (content.nextElementSibling !== composer) content.after(composer);}
        else if ($('noteComposer').nextElementSibling !== $('notes')) $('notes').before($('noteComposer'));
    }
    if (activeInput && composer.parentElement !== previousParent) activeInput.focus({preventScroll: true});
}
function closeComposer() {
    status('');
    editingNote = undefined; selected = pendingSelection = undefined; selectionStale = false; highlightSelection(); $('note').value = ''; $('notePurpose').value='revision'; $('noteComposer').hidden = true; $('noteMode').textContent = '新增返修批注';
    $('noteScopeControls').hidden = false; $('saveNote').textContent = '保存返修批注'; placeComposer(); dirty();
}
function openComposer() {$('noteComposer').hidden = false; placeComposer();}
function canChangeNote() {
    if (editingNote || $('note').value.trim()) {status('请先保存或取消当前批注输入。', true); return false;}
    return true;
}
function scope() {
    selected = pendingSelection = undefined; selectionStale = false; highlightSelection();
    $('scope').textContent = (reviewMode==='question' ? '当前审核项 '+current.id+'：' : '') + ($('scopeChoice').value === 'group' ? '针对本项全部方案，不需要逐个拒绝。' : $('scopeChoice').value === 'original' ? '针对完整原文。' : '针对方案 ' + $('scopeChoice').value + ' 整体。');
    placeComposer(); buttons();
}
function highlightSelection() {
    $('useSelection').hidden = !pendingSelection;
    if (!globalThis.CSS?.highlights) return;
    CSS.highlights.delete('review-selection');
    if (!selected || selectionStale) return;
    const node = selectionNode(selected), model = models.get(node);
    if (!model) {
        if (!node || selected.side === 'translation' && (translatedText.get(node.dataset.translation)?.error || translatedText.get(node.dataset.translation)?.warning)) {selectionStale = true; buttons();}
        return;
    }
    if (model.raw.replace(/\r\n/g, '\n') !== selected.value) {selectionStale = true; buttons(); return;}
    CSS.highlights.set('review-selection', new Highlight(...math.selectionRanges(model, selected.start, selected.end)));
}
function selectionNode(value) {
    if (value.questionSourceKey) return questionSources.get(value.questionSourceKey)?.node;
    if (value.questionTranslationKey) return questionNodes.get(value.questionTranslationKey)?.node;
    const index = value.question && (data.edit.questions || []).findIndex(q => q.id === value.question.id && q.file === value.question.file && q.quote === value.question.quote);
    if (value.question && index < 0) return;
    if (value.side === 'question') return $('question-text-' + index);
    if (value.side === 'translation') return value.question ? $('zh-question' + index) : value.option ? $('zh-' + value.option) : $('originalZh');
    return $(value.side === 'original' ? 'original' : 'text-' + value.option);
}
function selectionLabel(value) {
    return (value.questionTarget ? value.questionTarget + ' · ' : '') + (value.question ? value.question.id : value.side==='question' ? '审稿问题' : value.option ? '方案 ' + value.option : '原文')
        + (value.side === 'translation' ? '中文译文' : value.side === 'question' && value.question ? '审稿问题' : '');
}
function bindSelection(value) {
    selected = value; pendingSelection = undefined; selectionStale = false; openComposer();
    $('scope').textContent = selectionLabel(selected) + '选区：' + selected.value.slice(selected.start, selected.end) + (selected.wholeMath ? '（整式；细部请切换源码）' : '');
    highlightSelection(); buttons(); remember();
}

function locateRanges(ranges) {
    if (!ranges.length) {status('该范围在当前预览中没有可显示文字；可切换 LaTeX 源码查看。', true); return;}
    if (globalThis.CSS?.highlights) CSS.highlights.set('review-location', new Highlight(...ranges));
    const rect = ranges[0].getBoundingClientRect(), header = document.querySelector('header').getBoundingClientRect();
    window.scrollBy(0, rect.top - header.bottom - (innerHeight - header.bottom) / 3);
}
function revealCandidate(label) {
    if (!label) return;
    if ($('option-' + label).hidden) {comparison = 'original'; $('comparisonChoice').value = comparison; renderReadings();}
    if ($('option-' + label).classList.contains('folded')) {
        focused = label;
        for (const o of options) {const node = $('option-' + o.label); node.classList.toggle('focused', focused === o.label); node.classList.toggle('folded', focused !== o.label);}
        for (const b of document.querySelectorAll('[data-action="focus"]')) b.textContent = focused === b.dataset.option ? '返回比较' : '展开';
    }
}
function locateNote(id) {
    const note = data.edit.requests.find(n => n.id === id);
    if (!note || note.version !== current.version) {status('该批注属于其他候选版本，未猜测当前位置。', true); return;}
    if (note.display_context) {
        const ctx = note.display_context, value = {side: ctx.kind, question: ctx.question, option: note.option};
        if (ctx.kind==='translation' && ctx.review_question) {
            const questionKey=JSON.stringify([ctx.review_question.id,ctx.review_question.file,ctx.review_question.quote]);
            if (!questionRows.some(row=>row.key===questionKey && row.entries.some(entry=>entry.id===current.id && entry.version===current.version))) {
                status('原关联问题已变化；批注快照仍保留。',true);return;
            }
            selectedQuestion=questionKey; reviewMode='question'; $('questionViewStyle').value=ctx.source_excerpt ? 'snippets' : 'full';
            renderQuestionMode();send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);
            const target=[...questionNodes.values()].find(item=>item.target===current.id && item.targetVersion===current.version &&
                item.side===ctx.source_side && item.option===note.option && item.source===(ctx.source_excerpt || ctx.source));
            const translation=target && questionTranslations.get(target.displayKey);
            if (!target || translation?.provider!==ctx.provider || translation.text!==ctx.text) {status('原译文尚未就绪或已变化，请核对批注快照。',true);return;}
            chinese=true;questionClosed.delete(target.closeKey);target.draw();
            const model=models.get(target.node), offset=n=>Array.from(ctx.text).slice(0,n).join('').replace(/\r\n/g,'\n').length;
            if (!model) {status('原译文尚未就绪，批注快照仍保留。',true);return;}
            locateRanges(math.selectionRanges(model,offset(ctx.start),offset(ctx.end)));return;
        }
        if (note.option) revealCandidate(note.option);
        const node = selectionNode(value), model = models.get(node);
        if (!model || model.raw !== ctx.text) {status('所选问题或译文已变化／尚未就绪，批注快照仍保留，请核对后重新选择。', true); return;}
        if (ctx.kind === 'translation') {chinese = true; node.hidden = false;}
        const offset = n => Array.from(ctx.text).slice(0, n).join('').replace(/\r\n/g, '\n').length;
        locateRanges(math.selectionRanges(model, offset(ctx.start), offset(ctx.end))); return;
    }
    const candidate = note.side === 'candidate' ? options.find(o => o.label === note.option) : undefined;
    const raw = note.side === 'candidate' ? candidate?.after : data.original;
    const {start,end} = note;
    if (raw === undefined || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start
        || Array.from(raw).slice(start, end).join('') !== note.quote) {status('批注摘录与当前准确范围不一致，未猜测位置。', true); return;}
    const label = note.side === 'candidate' ? note.option : undefined;
    if (label && hasDraft(options.find(o => o.label === label))) {status('该方案有未保存编辑，请先保存或恢复后定位批注。', true); return;}
    revealCandidate(label);
    const model = models.get($(label ? 'text-' + label : 'original'));
    const offset = n => Array.from(raw).slice(0, n).join('').replace(/\r\n/g, '\n').length;
    locateRanges(math.selectionRanges(model, offset(start), offset(end)));
}
function locateFulfillment(index) {
    const mapping=data.fulfillment?.[index], option=options.find(o=>o.label===mapping?.option);
    if (!mapping || !option || data.source_match===false || hasDraft(option) || Array.from(option.after).slice(mapping.start,mapping.end).join('')!==mapping.quote) {
        status('返修落点已变化或有未保存编辑；请重新核对，未猜测位置。',true);return;
    }
    revealCandidate(option.label);
    const model=models.get($('text-'+option.label));
    const offset=n=>Array.from(option.after).slice(0,n).join('').replace(/\r\n/g,'\n').length;
    locateRanges(math.selectionRanges(model,offset(mapping.start),offset(mapping.end)));
}
function jumpChange(direction) {
    const targets = [];
    for (const node of document.querySelectorAll('.review-text[data-side]')) {
        if (!node.getClientRects().length) continue;
        const entry = displayedChanges.get(node), model = models.get(node);
        if (!entry || !model) continue;
        for (const [a, b] of math.changedRanges(entry.raw, entry.changes, entry.side)) {
            if (a >= b) continue;
            const ranges = math.selectionRanges(model, entry.raw.slice(0, a).replace(/\r\n/g, '\n').length, entry.raw.slice(0, b).replace(/\r\n/g, '\n').length);
            if (ranges.length) targets.push({node, a, b, raw: entry.raw, ranges});
        }
    }
    if (!targets.length) {status('当前可见内容没有可定位的差异。'); return;}
    const index = targets.findIndex(t => t.node === changeCursor?.node && t.a === changeCursor.a && t.b === changeCursor.b && t.raw === changeCursor.raw);
    const next = index < 0 ? (direction > 0 ? 0 : targets.length - 1) : (index + direction + targets.length) % targets.length;
    changeCursor = targets[next]; locateRanges(changeCursor.ranges);
    status('差异 ' + (next + 1) + '/' + targets.length + ' · ' + (changeCursor.node.dataset.option ? '方案 ' + changeCursor.node.dataset.option : '原文'));
}
function selectionChanged(event) {
    if (editingNote || waiting) return;
    let next;
    if (event.target instanceof HTMLTextAreaElement && event.target.classList.contains('edit')) {
        const node = event.target, o = options.find(o => o.label === node.dataset.option);
        if (node.selectionStart === node.selectionEnd) return;
        next = {side: 'candidate', option: o.label, value: node.value, start: node.selectionStart, end: node.selectionEnd};
    } else {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed || !selection.rangeCount) return;
        const range = selection.getRangeAt(0), ancestor = range.commonAncestorContainer;
        const selector = '.review-text[data-side], .review-text[data-question], .review-text[data-question-source], .zh[data-translation], .zh[data-question-translation]';
        const node = (ancestor.nodeType === Node.ELEMENT_NODE ? ancestor : ancestor.parentElement).closest(selector);
        if (!node || !node.contains(range.startContainer) || !node.contains(range.endContainer)) {
            const touchesReview = [range.startContainer, range.endContainer].some(n => (n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement)?.closest(selector));
            if (touchesReview) status('不能跨原文与候选绑定批注；请在同一内容区内选取。现有范围保持不变。', true);
            return;
        }
        const model = models.get(node);
        if (!model || !model.text) return;
        const bounds = math.selectedRange(node, range, model);
        if (!bounds) {status('该选区不能准确绑定源码；请切换 LaTeX 源码后划词。现有范围保持不变。', true); return;}
        next = {side: node.dataset.side, option: node.dataset.option, value: model.raw.replace(/\r\n/g, '\n'),
            start: model.raw.slice(0, bounds.start).replace(/\r\n/g, '\n').length,
            end: model.raw.slice(0, bounds.end).replace(/\r\n/g, '\n').length, wholeMath: bounds.wholeMath};
        if (node.dataset.questionSource !== undefined) {
            const key=node.dataset.questionSource, value=questionSources.get(key);
            if (!value) return;
            next={...next,side:value.side,option:value.option,questionSourceKey:key,questionTarget:value.target,
                questionTargetVersion:value.targetVersion,questionKey:value.questionKey,questionSource:value.source,
                questionViewStyle:value.viewStyle,questionComparison:value.comparison,session:value.session};
        } else if (node.dataset.questionTranslation !== undefined) {
            const key=node.dataset.questionTranslation, value=questionNodes.get(key), entry=questionTranslations.get(key);
            if (!value || !entry || entry.error || entry.warning || entry.noTranslation) return;
            next={...next,side:'translation',provider:entry.provider,questionTranslationKey:key,questionTarget:value.target,
                questionTargetVersion:value.targetVersion,questionKey:value.questionKey,questionSide:value.side,option:value.option,
                questionSource:value.source,questionViewStyle:value.viewStyle,session:value.session};
        } else if (node.dataset.translation !== undefined) {
            const key = node.dataset.translation, entry = translatedText.get(key);
            if (!entry || entry.error || entry.warning) return;
            next.side = 'translation'; next.provider = entry.provider;
            if (key.startsWith('question')) next.question = data.edit.questions[Number(key.slice(8))];
            else if (key !== 'original') next.option = key;
        } else if (node.dataset.question !== undefined) {next.side = 'question'; next.question = data.edit.questions[Number(node.dataset.question)];}
    }
    if ($('note').value.trim()) {
        pendingSelection = next; highlightSelection();
        status('已有批注输入，保留原绑定范围；需要替换时点击“改用新选区”。');
    } else bindSelection(next);
}
document.addEventListener('mouseup', selectionChanged);
const outsideDialogs = new WeakSet();
for (const dialog of document.querySelectorAll('dialog')) {
    const outside = event => {const box=dialog.getBoundingClientRect(); return event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom;};
    dialog.addEventListener('pointerdown', event => {if (event.target===dialog && outside(event)) outsideDialogs.add(dialog); else outsideDialogs.delete(dialog);});
    dialog.addEventListener('click', event => {if (event.target===dialog && outsideDialogs.has(dialog) && outside(event)) dialog.close(); outsideDialogs.delete(dialog);});
}
document.addEventListener('pointerdown', event => {
    for (const menu of document.querySelectorAll('details.more[open]')) if (!menu.contains(event.target)) menu.open=false;
});
document.addEventListener('pointerdown', event => {
    restoration = undefined;
    if (globalThis.CSS?.highlights) CSS.highlights.delete('review-location');
    for (const menu of document.querySelectorAll('details.more[open]')) if (!menu.contains(event.target)) menu.open = false;
});
document.addEventListener('keyup', event => {if (event.shiftKey) selectionChanged(event);});
document.addEventListener('input', event => {
    restoration = undefined;
    if (event.target.id === 'directoryQuery') filterDirectory();
    if (event.target.classList.contains('edit')) {
        drafts.set(event.target.dataset.option, event.target.value);
        if (!$('note').value.trim() && !editingNote) scope();
        if (!event.isComposing) queueDraftPreview();
    }
    if (event.target.classList.contains('edit') || event.target.id === 'blockSource') {renderNotes(data.edit.requests || []); renderFeedbackManager();}
    if (event.target.matches('textarea')) dirty();
});
document.addEventListener('compositionend', event => {if (event.target.classList.contains('edit')) queueDraftPreview();});
function setTranslationLayout(value) {
    translationLayout=value;chinese=value!=='hidden';
    document.body.classList.toggle('translation-parallel',value==='parallel');
    $('translationLayout').value=value;
    document.querySelectorAll('.zh').forEach(node=>node.hidden=!chinese);
    if(data){renderReadings();for(const entry of questionNodes.values())entry.draw();observeQuestionTranslations();}
    remember();
}
$('translationLayout').addEventListener('change',()=>setTranslationLayout($('translationLayout').value));
$('comparisonChoice').addEventListener('change', () => {
    comparison = $('comparisonChoice').value; focused = undefined;
    for (const article of $('options').children) {article.classList.remove('focused', 'folded'); article.querySelector('[data-action="focus"]').textContent = '展开';}
    keepReading(renderReadings); remember();
});
$('scopeChoice').addEventListener('change', scope);
for (const id of ['directoryKind', 'directoryNotes', 'directoryQueue']) $(id).addEventListener('change', filterDirectory);
$('stashChoice').addEventListener('change', renderStash);
$('directoryDialog').addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.id !== 'directoryQuery' && !event.target.closest('#directoryResults')) return;
    const nodes = [...$('directoryResults').querySelectorAll('button:not(:disabled)')];
    if (!nodes.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const index = nodes.findIndex(n => n.dataset.target === directoryCursor), step = event.key === 'ArrowDown' ? 1 : -1;
        const node = nodes[(index + step + nodes.length) % nodes.length];
        directoryCursor = node.dataset.target; markDirectoryCursor(); node.scrollIntoView({block: 'nearest'});
        if (event.target.id !== 'directoryQuery') node.focus({preventScroll: true});
    } else if (event.key === 'Enter') {
        event.preventDefault(); nodes.find(n => n.dataset.target === directoryCursor)?.click();
    }
});
$('directoryResults').addEventListener('focusin', event => {
    const node = event.target.closest('button[data-target]');
    if (node) {directoryCursor = node.dataset.target; markDirectoryCursor();}
});
document.addEventListener('input', event => {
    const input=event.target;
    if(input.dataset.style && input.validity.valid) style({...appearance,[input.dataset.style]:input.type==='number'?input.valueAsNumber:input.value});
});
document.addEventListener('change', event => {
    const input = event.target;
    if (!input.dataset.style || !input.reportValidity()) return;
    const value = input.type === 'number' ? input.valueAsNumber : input.value;
    style({...appearance, [input.dataset.style]: value});
    saveAppearance({values: {[input.dataset.style]: value}});
});
document.addEventListener('click', () => queueMicrotask(remember));
document.addEventListener('change', () => remember());
document.addEventListener('toggle', queueRemember, true);
document.addEventListener('scroll', queueRemember, true);
document.addEventListener('selectionchange', queueRemember);
document.addEventListener('wheel', () => {restoration = undefined;}, {passive: true});
document.addEventListener('keydown', () => {restoration = undefined;});
document.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const editing = event.target.closest('input,textarea,[contenteditable="true"]');
    let action;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        action = event.target.id === 'note' ? 'note' : event.target.matches('textarea.edit') ? 'save' : undefined;
    } else if (!editing && event.altKey && !event.ctrlKey && !event.metaKey) {
        action = {ArrowLeft: 'previous', ArrowRight: 'next', KeyF: 'directory', KeyN: 'newNote', f: 'directory', n: 'newNote'}[event.code || event.key];
    }
    if (!action) return;
    const option = event.target.dataset.option;
    const button = document.querySelector('button[data-action="' + action + '"]' + (option ? '[data-option="' + option + '"]' : ''));
    if (button && !button.disabled) {event.preventDefault(); button.click();}
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) remember();
    else api.postMessage({type: 'ready', instance, state: api.getState()});
});
$('compare').addEventListener('change', () => send('preview', {option: preview, compare: $('compare').checked}));
$('questionModeChoice').addEventListener('change', () => {selectedQuestion=$('questionModeChoice').value; renderQuestionMode(); send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);});
$('questionQuery').addEventListener('input',renderQuestionMode);
$('questionViewStyle').addEventListener('change', () => {renderQuestionMode();send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);});
$('questionType').addEventListener('change', renderQuestionMode);
$('notesScope').addEventListener('change', renderFeedbackManager);
$('notesPurpose').addEventListener('change', renderFeedbackManager);
for (const id of ['notesState','notesHeld']) $(id).addEventListener('change',renderFeedbackManager);
for (const id of ['notePurpose','batchPurpose','batchNoteScope']) $(id).addEventListener('change', dirty);
function chooseOption(label) {
    choice=label;
    keepReading(renderReadings);
    buttons();
}
function acceptSelection(message) {
    if (message.instance!==instance || !current || currentSession!==message.session ||
        !['repo','owner','id','version'].every(k=>current[k]===message.c[k])) return;
    const button=$('acceptChoice');
    if (!choice) return status('请先选择要接收的方案。');
    if (button.disabled) return status('当前方案暂不能接收，请核对审核状态。');
    requestAcceptance(button);
}
function requestAcceptance(button) {
    const save=button.dataset.action==='saveAccept';
    const label=save ? button.dataset.option : choice;
    if (!button.isConnected || button.disabled || !options.some(o=>o.label===label)) return;
    if (save) chooseOption(label);
    send(save?'saveAccept':'accept',{option:label,...(save ? {value:$('edit-'+label).value,colorSourceRevision:colorRevisions.get(label)} : {})});
}
$('switchDraft').addEventListener('click',event=>{
    const answer=event.target.closest('[data-switch]')?.dataset.switch;
    if (!answer) return;
    $('switchDraft').hidden=true;
    api.postMessage({type:'switchDraft',instance,token:$('switchDraft').dataset.token,answer});
});
document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const type = button.dataset.action, option = button.dataset.option;
    if (type === 'checkLastBatch' || type === 'cancelQueuedAcceptances') {send(type,{},false); return;}
    localFeedback = feedbackFor(button);
    const menu = button.closest('.more'); if (menu) menu.open = false;
    if (type==='choose') {chooseOption(choice===option ? undefined : option);return;}
    if (type==='accept' || type==='saveAccept') {requestAcceptance(button);return;}
    if (type === 'collapseTools') {$('ribbonRow').hidden=!$('ribbonRow').hidden;button.textContent=$('ribbonRow').hidden?'展开工具':'收起工具';button.setAttribute('aria-expanded',String(!$('ribbonRow').hidden));return;}
    if (type === 'projectCommand') {
        const command=button.dataset.command;
        if (!phaseOnly && command==='localLatex.manageReviewNotes') {focusSidebar(command);return;}
        $('projectStatus').textContent='正在打开…';send(type,{command,session:currentSession},false);return;
    }
    if (type === 'toolbarSettings') {
        $('ribbonRow').hidden=false;
        const collapse=document.querySelector('[data-action="collapseTools"]');
        collapse.textContent='收起工具';collapse.setAttribute('aria-expanded','true');
        $('toolbarStatus').textContent=''; document.body.classList.add('toolbar-editing');$('toolbarEditor').hidden=false;
        if (!toolbarDraft) editToolbar(toolbar);
        showSettings('toolbarDialog');return;
    }
    if (type === 'toolbarCancel') {finishToolbarEdit();return;}
    if (type === 'toolbarReset') {editToolbar(toolbarDefault);return;}
    if (type === 'toolbarSave') {
        $('toolbarStatus').textContent='正在保存…';
        const {order,visible}=toolbarDraft;
        send(type,{toolbar:{order:order.filter(id=>Object.hasOwn(reviewActions,id)||visible.includes(id)),visible}},false);return;
    }
    if (phaseOnly && !['appearance','followFont','resetAppearance'].includes(type)) {send(type,{},false);return;}
    if (type === 'adaptOldFeedback') {openAdaptation(); return;}
    if (type === 'manageNotes' || type === 'handoff' || type === 'handoffSelected') {
        adaptingFeedback = false;
        if (type !== 'manageNotes') {noteSelection.clear(); saveNoteSelection(); $('notesScope').value=type==='handoffSelected' ? 'selected' : 'all'; if (type==='handoffSelected') $('directoryDialog').close();}
        renderFeedbackManager(); showSettings('notesDialog'); return;
    }
    if (type === 'closeNotes') {$('notesDialog').close(); return;}
    if (type === 'clearNotes') {for (const [key,row] of noteSelection) if (noteInScope(row)) noteSelection.delete(key); saveNoteSelection(); renderFeedbackManager(); return;}
    if (type === 'selectNotes') {for (const row of feedbackRows.filter(row => row.note.id && row.note.version && noteInScope(row))) if (!noteSelection.has(noteKey(row))) noteSelection.set(noteKey(row),row); saveNoteSelection(); renderFeedbackManager(); return;}
    if (type === 'sendSelectedNotes') {
        const items = adaptingFeedback ? selectedAdaptationNotes() : [...noteSelection.values()];
        if (items.length) send(adaptingFeedback ? 'adaptFeedback' : 'handoffSelected',{items,session:currentSession});
        return;
    }
    if (type === 'adaptNote' || type === 'handoffNote') {
        const row = feedbackRows.find(r => r.id === current.id && r.version === current.version && r.note.id === button.dataset.noteId && r.note.version === button.dataset.noteVersion);
        const displayed = [...(data.edit.requests || []), ...(data.edit.previous_feedback?.requests || [])].find(n => n.id === button.dataset.noteId && n.version === button.dataset.noteVersion && JSON.stringify(n) === JSON.stringify(row?.note));
        if (!row || !displayed || type === 'adaptNote' && adaptationState(displayed) !== '需要重新适配') {status('批注已变化，请重新核对。', true); return;}
        send(type === 'adaptNote' ? 'adaptFeedback' : 'handoffSelected',{items:[row],session:currentSession}); return;
    }
    if (['holdNotes','releaseNotes','deleteNotes'].includes(type)) {
        if (!noteSelection.size) {$('notesStatus').textContent='请先选择批注。'; return;}
        $('notesStatus').textContent=''; send('manageFeedback',{session:currentSession,items:[...noteSelection.values()],action:{holdNotes:'hold',releaseNotes:'release',deleteNotes:'delete'}[type]}); return;
    }
    if (type === 'paragraphMode' || type === 'questionMode') {reviewMode=type === 'questionMode' ? 'question' : 'paragraph';renderQuestionMode();send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);return;}
    if (type === 'questionFocus') {const q=data.edit.questions[Number(button.dataset.index)]; selectedQuestion=JSON.stringify([q.id,q.file,q.quote]); reviewMode='question'; renderQuestionMode(); send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false); return;}
    if (type === 'questionCard') {send(type,{session:currentSession,questionKey:button.dataset.questionKey,target:button.dataset.target,targetVersion:button.dataset.targetVersion,option,intent:button.dataset.intent});return;}
    if (type === 'evidence') {send(type,{index:Number(button.dataset.index),option,target:button.dataset.target,targetVersion:button.dataset.targetVersion},false);return;}
    if (type === 'questionSelectAll') {
        for (const check of $('questionModeCards').querySelectorAll('input[data-question-item]:not(:disabled)')) if (!check.checked) {
            const card=check.closest('article[data-question-target]');
            batchSelection.set(card.dataset.questionTarget,{id:card.dataset.questionTarget,version:card.dataset.questionVersion,option:check.nextElementSibling.value});
        }
        saveBatchSelection();selectedCount();return;
    }
    if (type === 'questionClear') {const ids=questionItemIds();for (const id of ids) batchSelection.delete(id);saveBatchSelection();selectedCount();return;}
    if (type === 'questionNotes') {$('notesScope').value='question';renderFeedbackManager();showSettings('notesDialog');return;}
    if (type === 'questionAccept' || type === 'questionAcceptAll') {
        const ids=questionItemIds();
        const items=[...batchSelection.values()].filter(item=>type==='questionAcceptAll'||ids.has(item.id));
        send('acceptBatch',{items,session:currentSession,questionKey:selectedQuestion,questionOnly:type==='questionAccept'});return;
    }
    if (type === 'appearance') {style(appearance);showSettings('appearanceDialog');return;}
    if (type === 'followFont') {style({...appearance, fontFamily:''}); saveAppearance({values:{fontFamily:''}}); return;}
    if (type === 'resetAppearance') {saveAppearance({reset: true}); return;}
    if (type === 'selectAll') {
        const fields=new Map([...$('directoryResults').querySelectorAll('select[data-directory-item]')].map(node=>[node.dataset.directoryItem,node]));
        for (const item of filterItems(directoryItems,navigationFilter)) {
            if (batchSelection.has(item.id) || !batchEligible(item)) continue;
            const field=fields.get(item.id);
            const option=field?.value || (item.id===current.id ? preview : item.option) || 'A';
            batchSelection.set(item.id,{id:item.id,version:item.version,option});
            if (field) field.previousElementSibling.checked=true;
        }
        saveBatchSelection();selectedCount();return;
    }
    if (type === 'clearSelection') {batchSelection.clear();batchProblems=[]; saveBatchSelection(); filterDirectory(); return;}
    if (type === 'acceptBatch') {send(type,{items:[...batchSelection.values()], session:currentSession}); return;}
    if (type === 'batchNote') {send(type,{items:[...batchSelection.values()].map(item => $('batchNoteScope').value === 'chosen' ? item : {id:item.id,version:item.version}),session:currentSession,text:$('batchNote').value,purpose:$('batchPurpose').value,scope:$('batchNoteScope').value}); return;}
    if (type === 'directory') {filterDirectory(); showSettings('directoryDialog'); $('directoryQuery').focus(); return;}
    if (type === 'clearFilter') {$('directoryQuery').value = ''; $('directoryKind').value = ''; $('directoryNotes').checked = false; $('directoryQueue').value = 'active'; filterDirectory(); return;}
    if (type === 'nextChange' || type === 'previousChange') {jumpChange(type === 'nextChange' ? 1 : -1); return;}
    if (type === 'locateNote') {locateNote(button.closest('.note').dataset.noteId); return;}
    if (type === 'locateFulfillment') {locateFulfillment(Number(button.dataset.mapping)); return;}
    if (type === 'switch') $('directoryDialog').close();
    if (type === 'showNotes') {
        if (editingNote && !$('notes').hidden) {$('note').focus();return;}
        $('notes').hidden=!$('notes').hidden;updateNotesTitle();return;
    }
    if (type === 'stackOptions' || type === 'columns') {
        const stacked=type==='stackOptions' && !$('options').classList.contains('stacked');
        $('options').classList.toggle('stacked',stacked);
        document.querySelector('[data-action="stackOptions"]').setAttribute('aria-pressed',String(stacked));
        document.querySelector('[data-action="columns"]').setAttribute('aria-pressed',String(!stacked));
        return;
    }
    if (type === 'toggleDiff') {button.setAttribute('aria-pressed',String(!document.body.classList.toggle('plainText')));return;}
    if (type === 'newNote') {if (!canChangeNote()) return; scope(); $('noteMode').textContent = '新增返修批注'; openComposer(); $('note').focus(); return;}
    if (type === 'cancelNote') {closeComposer(); return;}
    if (type === 'useSelection') {if (pendingSelection) bindSelection(pendingSelection); return;}
    if (type === 'editNoteOpen') {
        const id = button.closest('.note').dataset.noteId;
        if (editingNote?.id === id) {$('note').focus(); return;}
        if (!canChangeNote()) return;
        const note = data.edit.requests.find(n => n.id === id);
        editingNote = {id, previousText: note.text, previousPurpose:note.purpose || 'revision'}; selected = undefined;
        $('note').value = note.text; $('notePurpose').value=note.purpose || 'revision'; $('noteMode').textContent = '编辑返修批注';
        $('noteScopeControls').hidden = true; $('scope').textContent = '原批注范围保持不变：' + (note.option || '整项');
        $('saveNote').textContent = '保存修改'; placeComposer(); openComposer(); $('note').focus(); dirty(); return;
    }
    if (type === 'mathMode') {toggleMathMode(); return;}
    if (type === 'toggleChinese') {setTranslationLayout(chinese?'hidden':translationLayout==='parallel'?'parallel':'below');return;}
    if (type === 'toggleOriginalTranslation') {
        const key=JSON.stringify([current.id,current.version,'original']),entry=translatedText.get('original');
        const visible=chinese && !paragraphClosed.has(key) && !!entry;
        if(visible)paragraphClosed.add(key);else {paragraphClosed.delete(key);if(!chinese)setTranslationLayout('below');}
        if(entry)renderTranslation('original',entry);else send('translate',{},false);remember();return;
    }
    if (type === 'translate' && reviewMode==='question') {
        chinese=true;
        questionVisible=new Set([...questionNodes].filter(([,value])=>{const r=value.node.parentElement.getBoundingClientRect();return r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth;}).map(([key])=>key));
        send('questionTranslationView',{session:currentSession,view:questionViewKey(),visible:[...questionVisible]},false);
        for (const key of questionVisible) {const value=questionNodes.get(key);if (!value) continue;questionClosed.delete(value.closeKey);value.draw();send('questionTranslate',{...value,node:undefined,button:undefined,draw:undefined,auto:false,retry:true},false);}
        observeQuestionTranslations();
        return;
    }
    if (type === 'translateCard') {
        const item=options.find(value=>value.label===option), key=JSON.stringify([current.id,current.version,option]), result=translatedText.get(option);
        if (!item || hasDraft(item)) {status('候选含未保存草稿，请先保存后翻译。',true);return;}
        const visible=chinese && !paragraphClosed.has(key) && result && !result.error && !result.warning;
        if(visible)paragraphClosed.add(key);else {paragraphClosed.delete(key);if(!chinese)setTranslationLayout('below');}
        if(result && !result.error && !result.warning) {renderTranslation(option,result);remember();return;}
        send('translateCard',{option},false);return;
    }
    if (type === 'focus') {
        focused = focused === option ? undefined : option;
        for (const o of options) {const node = $('option-' + o.label); node.classList.toggle('focused', focused === o.label); node.classList.toggle('folded', !!focused && focused !== o.label);}
        for (const b of document.querySelectorAll('[data-action="focus"]')) b.textContent = focused === b.dataset.option ? '返回比较' : '展开'; placeComposer(); return;
    }
    if (type === 'whole') {$('scopeChoice').value = 'group'; scope(); return;}
    if (type === 'optionNote') {if (!canChangeNote()) return; $('scopeChoice').value = option; scope(); openComposer(); $('note').focus(); return;}
    if (type === 'editToggle') {$('editor-' + option).hidden = !$('editor-' + option).hidden; if (!$('editor-' + option).hidden) $('edit-' + option).focus(); return;}
    if (type === 'previewColorMarks') {const item=options.find(o=>o.label===option); if (!item || hasDraft(item)) {status('请先保存当前方案草稿，再预览合并。',true);return;} send(type,{option}); return;}
    if (type === 'resetSourceDraft') {$('blockSource').value = data.block.text.replace(/\r\n/g, '\n'); sourceDraftStale = false; draftWarning(); dirty(); return;}
    if (type === 'manualRebase') {
        if (!data?.block || selectedBlockRevision !== data.block.source_revision) {status('请先在最新正文块中选择范围或插入位置。', true); return;}
        const field = $('currentBlock'), start = Array.from(field.value.slice(0, field.selectionStart)).length, end = Array.from(field.value.slice(0, field.selectionEnd)).length;
        send(type, {source_revision:data.block.source_revision, block_id:data.block.id, start, end, quote:Array.from(field.value).slice(start,end).join(''),
            options:options.map(o => ({label:o.label, after:drafts.get(o.label) ?? o.after.replace(/\r\n/g, '\n')}))}); return;
    }
    if (type === 'saveSource') {send(type, {value: $('blockSource').value}); return;}
    if (type === 'stashClose') {send(type, {state:snapshot()}); return;}
    if (type === 'restoreStash' || type === 'discardStash') {send(type, {stash:$('stashChoice').value}); return;}
    if (type === 'prepareResponse') {
        const row=questionRows.find(item=>item.key===$('questionStage').dataset.questionKey); if (!row) return;
        send(type,{questionKey:row.key,snapshot:row.snapshot,session:currentSession}); return;
    }
    if (type === 'questionEntry') {
        const row=questionRows.find(item=>item.key===button.dataset.questionKey); if (!row) return;
        const entry=row.entries.find(item=>item.id===button.dataset.target);
        send(type,{questionKey:row.key,snapshot:row.snapshot,target:entry?.id,targetVersion:entry?.version}); return;
    }
    if (type === 'note' || type === 'noteHandoff') {
        const handoff = type === 'noteHandoff';
        if (editingNote) {send('editNote', {request: editingNote.id, text: $('note').value, purpose:$('notePurpose').value, previousText: editingNote.previousText, previousPurpose:editingNote.previousPurpose || 'revision', handoff}); return;}
        const value = $('scopeChoice').value;
        const scope = selected || (/^[ABC]$/.test(value) ? {side:'candidate', option:value, whole:true} : {side:'original'});
        send('note', {...scope, text: $('note').value, purpose:$('notePurpose').value, handoff}); return;
    }
    const clicked = button.closest('article');
    send(type, {...(clicked ? {id:clicked.dataset.reviewId,version:clicked.dataset.reviewVersion} : {}), option, target: button.dataset.target, index: Number(button.dataset.index),
        compare: $('compare').checked, ...(type==='save' ? {value: $('edit-' + option).value, colorSourceRevision:colorRevisions.get(option)} : {})});
});
function activateCardAction() {
    const action=pendingCardAction;
    if (!action || waiting || action.token===consumedCardAction) return;
    pendingCardAction=undefined;
    if (!current || current.repo!==action.c.repo || current.owner!==action.c.owner || current.id!==action.c.id || current.version!==action.c.version || currentSession!==action.session) return;
    consumedCardAction=action.token;
    send('cardActionClaim',{token:action.token},false);
}
function executeCardAction(action) {
    if (!action || waiting || action.token!==consumedCardAction || !current || current.repo!==action.c.repo || current.owner!==action.c.owner || current.id!==action.c.id || current.version!==action.c.version || currentSession!==action.session) return;
    consumedCardAction=undefined;
    if (reviewMode!=='paragraph') {reviewMode='paragraph';renderQuestionMode();send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);}
    if (action.intent==='questions') {
        const rows=[...$('questions').querySelectorAll('details')];
        if(!rows.length) {status('当前项未关联审稿问题。');return;}
        const expand=rows.some(row=>!row.open);
        for(const row of rows) row.open=expand;
        $('questions').scrollIntoView({block:'nearest'});
        return;
    }
    if (action.intent==='translate') {
        const visible=chinese && [...translatedText].some(([key,entry])=>
            entry.source===translationSource(key) && translationNode(key)?.hidden===false);
        if (chinese && !visible) {
            for (const key of translatedText.keys()) paragraphClosed.delete(JSON.stringify([current.id,current.version,key]));
        }
        setTranslationLayout(visible?'hidden':'below');
        if(!visible)send('translate',{},false);
        return;
    }
    if (action.intent==='edit') {
        const target=$('option-'+action.option)?.querySelector('[data-action="editToggle"]');
        if (!target || target.disabled) {status('当前方案不可编辑，请核对状态。',true);return;}
        if ($('editor-'+action.option).hidden) target.click();
        else $('edit-'+action.option).focus();
        return;
    }
    if (action.intent==='open') {status('已打开 '+current.id+' 的段落审核；可切回问题审核。');return;}
    if (action.intent==='accept') {chooseOption(action.option);revealCandidate(action.option);$('acceptChoice').focus();return;}
    const target=$('option-'+action.option)?.querySelector('[data-action="'+action.intent+'"]');
    if (!target || target.disabled) {status('目标方案当前不可操作，请核对状态。',true);return;}
    target.click();
}
function positionProjectMenu() {
    if (!$('projectTools').open) return;
    const box=$('projectTools').getBoundingClientRect(),menu=$('projectMenu');
    menu.style.left=Math.max(8-box.left,Math.min(0,innerWidth-8-box.left-menu.getBoundingClientRect().width))+'px';
    menu.style.maxHeight=Math.max(0,innerHeight-box.bottom-8)+'px';
}
$('projectTools').addEventListener('toggle',positionProjectMenu);
$('projectTools').addEventListener('keydown',event=>{
    if(event.key==='Escape' && !event.isComposing) {event.preventDefault();event.stopPropagation();$('projectTools').open=false;$('projectTrigger').focus();}
});
const clearProjectSearch = bindActionSearch($('projectMenu'));
function showProjectTools(command) {
    $('projectTools').open=true;positionProjectMenu();
    clearProjectSearch();
    for(const button of $('projectTools').querySelectorAll('[data-command]')) {
        const selected=button.dataset.command===command;button.classList.toggle('selected',selected);
        if(selected) {
            button.closest('.actionGroup').open=true;
            button.focus();button.scrollIntoView({block:'nearest'});
        }
    }
}
function focusSidebar(command) {
    if (command==='localLatex.reviewWorkbench') return;
    if (command==='localLatex.openReviewList') {
        $('projectTools').open=false;send('projectCommand',{command},false);return;
    }
    if (!phaseOnly && command==='localLatex.manageReviewNotes') {
        $('projectTools').open=false;toolbarNodes.manageNotes.click();return;
    }
    showProjectTools(command);
}
window.addEventListener('message', ({data: message}) => {
    if (message.type==='acceptSelection') return acceptSelection(message);
    if (message.type==='switchDraft') {
        const bar=$('switchDraft');
        bar.dataset.token=message.token;bar.hidden=false;return;
    }
    if (message.type==='sidebarFocus') {focusSidebar(message.command);return;}
    if (message.type==='projectResult') {$('projectStatus').textContent=message.message;if(message.error)showProjectTools();return;}
    if (message.type === 'emptyContent') {
        choice=undefined;
        phaseOnly=true;current=message.scope;currentSession=message.session;
        $('layout').hidden=true;$('phaseView').hidden=false;$('progress').textContent='暂无待审候选';
        style(message.style);if(!toolbarDraft)applyToolbar(message.toolbar);buttons();
        const root=$('phaseQuestions');root.replaceChildren();
        for (const row of message.questions) {
            const details=document.createElement('details'),summary=document.createElement('summary'),quote=document.createElement('pre'),button=document.createElement('button');
            summary.textContent=row.question.id+' · '+row.question.file;quote.textContent=row.question.quote;button.textContent='准备回复候选';
            button.addEventListener('click',()=>send('emptyPrepare',{questionKey:row.key,snapshot:row.snapshot},false));
            details.append(summary,quote,button);details.open=row.key===message.selected;root.appendChild(details);
        }
        return;
    }
    if (message.type === 'emptyResult') {status(message.message,!!message.error);return;}

    if (message.type === 'toolbarResult') {
        $('toolbarStatus').textContent=message.message || '';
        if (!message.error) finishToolbarEdit(message.toolbar);
        return;
    }
    if (message.type === 'cardActionGrant') {executeCardAction(message.action); return;}
    if (message.type === 'relatedReturn') {showRelatedReturn(message.id); return;}
    if (message.type === 'historyVersion') {
        if (message.session!==currentSession) return;
        const key=JSON.stringify([currentSession,message.questionKey,message.target,message.targetVersion,message.historyVersion]);
        historyVersions.set(key,message);
        if (message.questionKey===selectedQuestion) for (const node of $('questionModeCards').querySelectorAll('[data-history-target]'))
            if (node.dataset.historyTarget===message.target) node.dispatchEvent(new Event('historyUpdated'));
        return;
    }
    if (message.type === 'questionRows') {
        const before=selectedQuestion, composer=$('noteComposer'), rect=composer.getBoundingClientRect();
        const preserveComposer=reviewMode==='question' && !composer.hidden && rect.bottom>0 && rect.top<innerHeight;
        const card=reviewMode==='question' ? [...$('questionModeCards').querySelectorAll('article[data-question-target]')].find(node=>node.getBoundingClientRect().bottom>document.querySelector('header').getBoundingClientRect().bottom) : undefined;
        const cardKey=card && [card.dataset.questionTarget,card.dataset.questionVersion], top=preserveComposer ? rect.top : card?.getBoundingClientRect().top;
        renderQuestionTable(message.questions);
        if (reviewMode==='question' && selectedQuestion===before && top!==undefined) {
            const target=preserveComposer ? composer : [...$('questionModeCards').querySelectorAll('article[data-question-target]')].find(node=>node.dataset.questionTarget===cardKey[0] && node.dataset.questionVersion===cardKey[1]);
            if (target?.isConnected) window.scrollBy(0,target.getBoundingClientRect().top-top);
        }
        if (reviewMode==='question' && selectedQuestion!==before) send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);
        return;
    }
    if (message.type === 'responsePhase') {
        if (message.unavailable) unavailable = true;
        selectedQuestion = message.questionKey;
        renderQuestionTable(message.questions);
        renderQuestionStage(message.questionKey);
        status(message.message);
        if (message.unavailable) {$('empty').textContent=message.message; $('empty').hidden=false; $('review').hidden=true; buttons();}
        return;
    }
    if (message.type === 'locateDraft') {
        if (!current || message.session !== currentSession || !['repo','owner','id','version'].every(k => message.c[k] === current[k])) return;
        if ($('batchNote').value.trim()) {
            if (!$('directoryDialog').open) showSettings('directoryDialog');
            $('batchNote').closest('details').open = true;
            $('batchNote').focus();
        } else {
            for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
            if (noteChanged()) {openComposer(); $('note').focus();}
            else if (sourceDraftStale || data?.block && $('blockSource').value !== data.block.text.replace(/\r\n/g,'\n')) {
                reviewMode='paragraph'; renderQuestionMode(); $('blockEditor').open=true; $('blockSource').focus();
            } else {
                const option=options.find(hasDraft);
                if (option) {reviewMode='paragraph'; renderQuestionMode(); revealCandidate(option.label); $('editor-'+option.label).hidden=false; $('edit-'+option.label).focus();}
            }
        }
        return;
    }
    if (message.type === 'openAdaptation') {
        if (message.session === currentSession && current && ['repo','owner','id','version'].every(k => message.c[k] === current[k])) openAdaptation();
        return;
    }
    if (message.type === 'focusQuestion') {
        if (reviewMode!=='question' || message.session!==currentSession) return;
        const row=message.questionKey==='__unbound__' ? null : questionRows.find(item=>item.key===message.questionKey);
        const entries=message.questionKey==='__unbound__' ? directoryItems.filter(item=>!questionRows.some(group=>group.entries.some(entry=>entry.id===item.id))) : row?.entries.filter(entry=>entry.card);
        if (!entries?.length || message.target && !entries.some(entry=>entry.id===message.target && entry.version===message.version)) {status('问题或审核项已变化，请重新选择。',true);return;}
        selectedQuestion=message.questionKey;
        if (message.target) $('questionType').value='';
        renderQuestionMode();
        const card=[...$('questionModeCards').querySelectorAll('article[data-question-target]')].find(node=>node.dataset.questionTarget===message.target && node.dataset.questionVersion===message.version);
        (card || $('questionModeChoice')).scrollIntoView({block:'start'});
        send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);
        return;
    }
    if (message.type === 'handoffRetry') {$('retryHandoff').hidden = !message.available; return;}
    if (message.type === 'busy') {waiting = message.action; buttons(); activateCardAction(); return;}
    if (message.type === 'coordinating') {coordinating = message.busy; buttons(); return;}
    if (message.type === 'batchAccepted') {
        if (current?.repo === message.repo && current.owner === message.owner && currentSession === message.session) {
            batchProblems=[];
            for (const item of message.items) {
                const selected = batchSelection.get(item.id);
                if (selected?.version === item.version) batchSelection.delete(item.id);
            }
            selectedCount();
        }
        return;
    }
    if (message.type === 'batchNoteSaved') {
        const items=[...batchSelection.values()].map(item=>message.scope==='chosen' ? item : {id:item.id,version:item.version});
        if ($('batchNote').value === message.text && $('batchPurpose').value === message.purpose && $('batchNoteScope').value===message.scope && JSON.stringify(items)===JSON.stringify(message.items)) {$('batchNote').value = ''; $('batchPurpose').value='revision'; $('batchNoteScope').value='whole';}
        dirty(); status(message.message); return;
    }
    if (message.type === 'actionResult') {sideBusy.delete(message.action); buttons(); if (message.message) status(message.message, message.error, message.action); return;}
    if (message.type === 'appearanceResult') {
        if (message.request !== appearanceRequest) return;
        $('appearanceStatus').textContent = message.message; $('appearanceStatus').className = message.error ? 'error' : ''; return;
    }
    if (message.type === 'sourceSelection') {
        if (!canChangeNote()) return;
        if (message.selection) bindSelection(message.selection);
        else {$('scopeChoice').value = 'group'; scope(); openComposer();}
        $('note').focus(); return;
    }
    if (message.type === 'configuration') {
        $('configuration').textContent = message.mcpRuntime?.state === 'mismatch' ? 'MCP 需更新'
            : message.ready && message.mcpRuntime?.state === 'unknown' ? '已配置 · MCP 待核验' : message.ready ? '已配置' : '配置待完善';
        $('configuration').title = message.ready ? '可检测配置已通过，点击重新检查；最近活动 MCP ' + (message.mcpRuntime?.actual || '尚未报告版本') + '；不代表论文已编译' : message.issues.join('；'); return;
    }
    if (message.type === 'style') {style(message.style); return;}
    if (message.type === 'translation') {
        if (message.source !== translationSource(message.key)) return;
        const entry = {...message};
        translatedText.set(message.key, entry);
        for (const [key, value] of translatedText) renderTranslation(key, value);
        return;
    }
    if (message.type === 'translationStatus') {$('translateStatus').textContent = message.message; return;}
    if (message.type === 'questionTranslationReset') {
        $('translateStatus').textContent='';
        questionTranslations.clear(); translatedText.clear();
        for (const node of document.querySelectorAll('#review .zh')) {node.textContent='';rendered.delete(node);}
        renderQuestionMode(); return;
    }
    if (message.type === 'questionTranslation') {
        const value=questionNodes.get(message.displayKey);
        if (!value || message.view!==questionViewKey() || value.view!==message.view || value.source!==message.source || value.targetVersion!==message.targetVersion) return;
        questionTranslations.set(message.displayKey,message); value.draw(); return;
    }
    if (message.type === 'factEvidence') {data.fact_evidence = message.evidence; keepReading(() => {options.forEach(renderOption); renderReadings();}); return;}
    if (message.type === 'excerptViews') {data.excerpt_views = message.views; data.excerpt_conflict = message.conflict; keepReading(renderReadings); return;}
    if (message.type === 'pdfStatus') {pdfStatus(message.message); return;}
    if (message.type === 'syncStatus') {$('syncStatus').textContent=message.message;return;}
    if (message.type === 'batchConflicts') {batchProblems=message.conflicts;selectedCount();status(message.message,true);if (!$('directoryDialog').open) showSettings('directoryDialog');return;}
    if (message.type === 'locationStatus') {
        const oldBlock = data.block, changed = oldBlock?.text !== message.block?.text;
        const sourceDirty = oldBlock && $('blockSource').value !== oldBlock.text.replace(/\r\n/g, '\n');
        if (changed && sourceDirty) sourceDraftStale = true;
        if (changed && options.some(o => drafts.has(o.label) && drafts.get(o.label) !== o.after.replace(/\r\n/g, '\n'))) candidateDraftStale = true;
        selectedBlockRevision = undefined;
        data.block = message.block; data.source_match = message.source_match; data.conflict = message.conflict; data.excerpt_conflict = message.excerpt_conflict;
        if (data.block && !sourceDraftStale && !sourceDirty) $('blockSource').value = data.block.text.replace(/\r\n/g, '\n');
        $('blockEditor').hidden = !data.block && !sourceDraftStale;
        $('currentBlockPanel').hidden = !data.block || message.source_match !== false && !candidateDraftStale && !sourceDraftStale && !(oldOriginal && $('note').value.trim());
        $('currentBlock').value = data.block?.text.replace(/\r\n/g, '\n') || '';
        $('locationConflict').hidden = message.source_match !== false;
        $('locationConflict').textContent = message.source_match === false ? '正文或审核块需核对：' + message.conflict + '。候选和批注仍保留。' : '';
        $('syncBlock').hidden = !data.block || message.source_match !== false || !!data.excerpt_conflict;
        $('repairBlock').hidden = current.owner !== '.codex-review/state.json' || !data.edit.block_id || message.source_match !== false || !!data.excerpt_conflict;
        renderNotes(data.edit.requests || []); draftWarning(); dirty(); return;}
    if (message.type === 'titles') {
        if (message.repo!==current?.repo || message.owner!==current.owner || message.session!==currentSession) return;
        const locations=new Map(message.locations.map(([id,version,location])=>[id,{version,location}]));
        for(const item of directoryItems) {
            const value=locations.get(item.id);
            if(value && value.version===item.version) item.location=value.location;
            else locations.delete(item.id);
        }
        const own=locations.get(current.id);
        if(own && own.version===current.version) {
            data.edit.location=own.location;
            renderTitle();
        }
        for(const node of $('directoryResults').querySelectorAll('button[data-target]')) {
            const item=locations.get(node.dataset.target);
            const label=node.querySelector('.directoryLocation');
            if(item && label)label.textContent=item.location ? ' · '+item.location : '';
        }
        return;
    }
    if (message.type === 'titleStatus') {$('titleStatus').textContent = message.message; return;}
    if (message.type === 'queueStatus') {
        if (message.hidden?.length && current?.repo === message.repo && current.owner === message.owner && currentSession === message.session) {
            const hidden = new Set(message.hidden);
            const visible = directoryItems.filter(item=>!hidden.has(item.id));
            if (visible.length !== directoryItems.length) renderDirectory(visible);
        }
        const parts=[];
        if(message.pending) parts.push(`待接收 ${message.pending} 项${message.deadline ? ' · '+new Date(message.deadline).toLocaleTimeString()+' 提交' : ' · 等待写入'}`);
        if(message.writing) parts.push(`写入中 ${message.writing} 项`);
        $('queueStatus').textContent=parts.join(' · ');
        $('cancelQueuedAcceptances').hidden=!message.pending;
        return;
    }
    if (message.type === 'batchCheck') {
        $('statusTools').open=true;
        $('batchCheck').textContent = message.error ? '核对失败：' + message.error : message.rows.length ?
            '只读核对，不重发决定：\n' + message.rows.map(row => row.id + ' · ' + row.version + ' · ' + row.option + '：' + row.result).join('\n') : '没有结果不明的批量接收记录。';
        return;
    }
    if (message.type === 'backupStatus') {
        $('backupStatus').textContent = message.message || '后台 Git 备份尚无任务';
        $('backupNotice').textContent = message.status === 'failed' ? '备份失败' : message.status === 'local' ? '仅本地备份' : '';
        return;
    }
    if (message.type === 'directory') {renderDirectory(message.directory); return;}
    if (message.type === 'feedbackRows') {feedbackRows = message.rows; if (data) renderNotes(data.edit.requests || []); renderFeedbackManager(); return;}
    if (message.type === 'feedbackManaged') {if (message.items) {noteSelection.clear(); for (const item of message.items) noteSelection.set(noteKey(item),item);} if (message.rows) feedbackRows=message.rows; $('notesStatus').textContent=message.message || (message.cancelled ? '已取消，批注未改变。' : ''); renderFeedbackManager();}
    if (message.type === 'preview') {
        preview = message.option;
        renderReadings(); return;
    }
    if (message.type === 'noteEdited') {data.edit.requests = message.requests; data.edit.previous_feedback = message.previous_feedback; if (!message.preserveInput) closeComposer(); renderNotes(message.requests);}
    if (message.type === 'notes') {data.edit.requests = message.requests; data.edit.questions = message.questions; data.edit.previous_feedback = message.previous_feedback; data.edit.freshness = message.freshness; data.edit.deps = message.deps; data.fulfillment = message.fulfillment; data.feedback_associations = message.feedback_associations; data.response_readiness = message.response_readiness;
        keepReading(() => {renderNotes(message.requests); renderQuestions(message.questions); renderFeedbackManager(); buttons();}); return;}
    if (message.type === 'noteSaved' && !message.preserveInput) closeComposer();
    if (message.type === 'conflict') {
        conflict = true;
        if (!$('latest')) {const b = document.createElement('button'); b.id = 'latest'; b.dataset.action = 'latest'; b.textContent = '载入最新版本'; $('pageFeedback').appendChild(b);}
    }
    if (message.type === 'unavailable') {unavailable = true; transactionBlocked = !!message.transaction; $('empty').textContent=message.message || '当前没有可显示的审核项。'; $('empty').hidden = false; $('review').hidden = true;}
    if (message.type === 'stashes') {
        stashes = message.stashes || [];
        const priorStash = $('stashChoice').value;
        $('stashChoice').replaceChildren();
        for (const item of stashes) {const option = document.createElement('option'); option.value=item.id; option.title=item.version; option.textContent='批次 ' + item.session.slice(0,8) + ' · 版本 ' + item.version.slice(0,8) + (item.exact ? '' : ' · 基准已变化'); $('stashChoice').appendChild(option);}
        if (stashes.some(item => item.id === priorStash)) $('stashChoice').value = priorStash;
        $('stashedDrafts').hidden = !stashes.length; if (stashes.length) renderStash();
        return;
    }
    if (message.type === 'selectedDirectory') {
        batchSelection.clear(); for (const item of message.items) batchSelection.set(item.id,item);
        saveBatchSelection(); filterDirectory();
        if (!$('directoryDialog').open) showSettings('directoryDialog');
        return;
    }
    if (message.type === 'colorMarksPreview') {
        if (message.requiresConfirmation) colorWarnings.set(message.option,'宏 ' + message.macro + '：' + message.message + ' 现有选区批注保留在原版本。');
        else colorWarnings.delete(message.option);
        if (message.changed) colorRevisions.set(message.option,message.sourceRevision); else colorRevisions.delete(message.option);
        if (message.changed) {const value=message.after.replace(/\r\n/g, '\n'); drafts.set(message.option,value); $('edit-' + message.option).value=value;}
        const warning=$('colorMarkWarning-' + message.option); warning.hidden=!message.requiresConfirmation;
        warning.textContent=colorWarnings.get(message.option) || '';
        if (message.changed) dirty();
        status(message.requiresConfirmation ? '' : message.message); return;
    }
    if (message.type === 'content' || message.type === 'saved') {
        const renderStarted = performance.now();
        rendering = true; restoration = undefined;
        const saved = message.type === 'saved';
        const refresh = !saved && current && current.repo === message.c.repo && current.owner === message.c.owner && current.id === message.c.id;
        if (!refresh || current.version!==message.c.version || currentSession!==message.session) {
            choice=undefined; $('notes').hidden=true; $('previousFeedback').open=false; $('intentPanel').open=false;
            $('translateStatus').textContent='';
        }
        const oldOptions = options;
        if (message.session !== undefined && (currentSession !== message.session || current && (current.repo !== message.c.repo || current.owner !== message.c.owner))) {selectedQuestion = message.questionPosition || '';batchProblems=[];$('batchCheck').textContent='';}
        if (Array.isArray(message.batchItems)) {batchSelection.clear(); for (const item of message.batchItems) batchSelection.set(item.id,item);}
        else if (message.session !== undefined && (currentSession !== message.session || current && (current.repo !== message.c.repo || current.owner !== message.c.owner))) batchSelection.clear();
        if (Array.isArray(message.noteItems)) {noteSelection.clear(); for (const item of message.noteItems) noteSelection.set(noteKey(item),item);}
        feedbackRows = message.feedbackRows || [];
        if (message.session !== undefined) currentSession = message.session;
        phaseOnly=false;$('phaseView').hidden=true;$('layout').hidden=false;
        current = message.c; data = message.data; options = message.options;
        renderFeedbackManager();
        if (message.toolbar && !toolbarDraft) applyToolbar(message.toolbar);
        renderQuestionTable(message.questions || []);
        stashes = message.stashes || [];
        const priorStash = $('stashChoice').value;
        $('stashChoice').replaceChildren();
        for (const item of stashes) {const option = document.createElement('option'); option.value=item.id; option.title=item.version; option.textContent='批次 ' + item.session.slice(0,8) + ' · 版本 ' + item.version.slice(0,8) + (item.exact ? '' : ' · 基准已变化'); $('stashChoice').appendChild(option);}
        if (stashes.some(item => item.id === priorStash)) $('stashChoice').value = priorStash;
        $('stashedDrafts').hidden = !stashes.length; if (stashes.length) renderStash();
        const resume = message.resume;
        selectedBlockRevision = undefined;
        sourceDraftStale = !!resume?.sourceDraftStale; candidateDraftStale = !!resume?.candidateDraftStale; oldOriginal = resume?.oldOriginal;
        showRelatedReturn(message.relatedReturn);
        navigationFilter = message.navigationFilter;
        $('directoryQuery').value = navigationFilter.query; $('directoryKind').value = navigationFilter.kind; $('directoryNotes').checked = navigationFilter.notes; $('directoryQueue').value = navigationFilter.queue || 'active';
        const postponed = message.directory.some(item => item.id === current.id && item.postponed);
        $('postpone').hidden = postponed; $('restorePostponed').hidden = !postponed;
        if (message.reading) {sourceMode = message.reading.sourceMode; chinese = message.reading.chinese;}
        translationLayout=resume?.translationLayout || translationLayout;
        document.body.classList.toggle('translation-parallel',translationLayout==='parallel');$('translationLayout').value=chinese?translationLayout==='hidden'?'below':translationLayout:'hidden';
        $('originalZh').hidden = !chinese;
        $('mathMode').textContent = sourceMode ? '公式预览' : 'LaTeX 源码';
        $('mathMode').setAttribute('aria-pressed', String(sourceMode));
        preview = message.preview; unavailable = conflict = transactionBlocked = false; $('latest')?.remove();
        style(message.style); $('empty').hidden = true; $('review').hidden = false;
        renderTitle();
        pdfStatus(message.pdfStatus);$('syncStatus').textContent=message.syncStatus || '';
        $('locationConflict').hidden = data.source_match !== false;
        $('locationConflict').textContent = data.source_match === false ? '正文或审核块需核对：' + data.conflict + '。候选和批注仍保留。' : '';
        $('syncBlock').hidden = !data.block || data.source_match !== false || !!data.excerpt_conflict;
        $('repairBlock').hidden = current.owner !== '.codex-review/state.json' || !data.edit.block_id || data.source_match !== false || !!data.excerpt_conflict;
        $('blockEditor').hidden = !data.block && !sourceDraftStale;
        $('blockSource').value = resume?.blockDraft ?? data.block?.text.replace(/\r\n/g, '\n') ?? '';
        $('currentBlockPanel').hidden = !data.block || data.source_match !== false && !candidateDraftStale && !sourceDraftStale && !(oldOriginal && resume?.note?.trim());
        $('currentBlock').value = data.block?.text.replace(/\r\n/g, '\n') || '';
        draftWarning();
        renderDirectory(message.directory);
        if (!saved) {
            editingNote = undefined; $('noteComposer').hidden = true; placeComposer(); $('noteScopeControls').hidden = false;
            $('saveNote').textContent = '保存返修批注'; drafts.clear(); selected = pendingSelection = undefined; selectionStale = false;
            focused = undefined; changeCursor = undefined; $('compare').checked = false; $('note').value = ''; $('notePurpose').value='revision'; $('batchNote').value=''; $('batchPurpose').value='revision';
            if (!refresh) {
                $('pageFeedback').appendChild(feedbackNode); status(''); feedbackTargets.clear(); localFeedback = undefined;
                translatedText.clear(); $('options').replaceChildren(); models.delete($('original')); rendered.delete($('original'));
                differences.delete($('comparisonChoice')); $('originalZh').textContent = ''; rendered.delete($('originalZh')); $('questions').replaceChildren();
            } else {
                for (const node of [...$('options').children]) if (!options.some(o => node.id === 'option-' + o.label)) node.remove();
                if (translatedText.has('original') && translatedText.get('original').source !== data.original) {
                    translatedText.delete('original'); $('originalZh').textContent = ''; rendered.delete($('originalZh'));
                }
            }
        }
        else drafts.delete(message.option);
        colorWarnings.clear(); colorRevisions.clear();
        if (resume) {for (const [label, value] of Object.entries(resume.drafts)) drafts.set(label, value); for (const [label, value] of Object.entries(resume.colorWarnings || {})) if (drafts.has(label)) colorWarnings.set(label,value); for (const [label, value] of Object.entries(resume.colorRevisions || {})) if (drafts.has(label)) colorRevisions.set(label,value); focused = options.some(o => o.label === resume.focused) ? resume.focused : undefined;}
        for (const o of options) {
            if (saved ? o.label === message.option : !refresh || JSON.stringify(o) !== JSON.stringify(oldOptions.find(old => old.label === o.label))) renderOption(o);
            if (resume && drafts.has(o.label)) $('edit-' + o.label).value = drafts.get(o.label);
            const warning=$('colorMarkWarning-' + o.label); warning.hidden=!colorWarnings.has(o.label); warning.textContent=colorWarnings.get(o.label) || '';
            const article = $('option-' + o.label);
            article.classList.toggle('focused', focused === o.label); article.classList.toggle('folded', !!focused && focused !== o.label);
            article.querySelector('[data-action="focus"]').textContent = focused === o.label ? '返回比较' : '展开';
        }
        if (!saved) {
            comparison = resume?.comparison || 'original'; $('retryHandoff').hidden = true;
            $('comparisonChoice').innerHTML = '<option value="original">原文对照</option>' + options.flatMap((o, i) => options.slice(i + 1).map(other =>
                '<option value="' + o.label + ':' + other.label + '">' + o.label + ' ↔ ' + other.label + '</option>')).join('');
            if (![...$('comparisonChoice').options].some(o => o.value === comparison)) comparison = 'original';
            $('comparisonChoice').value = comparison;
        }
        renderReadings();
        $('scopeChoice').innerHTML = '<option value="group">本项全部方案（默认）</option><option value="original">完整原文</option>' + options.map(o => '<option value="' + o.label + '">方案 ' + o.label + ' 整体</option>').join('');
        scope(); renderNotes(data.edit.requests || []); renderQuestions(data.edit.questions || []);
        if (resume) restoreInputs(resume);
        else if (message.sourceSelection) {
            bindSelection(message.sourceSelection);
            $('note').focus();
        }
        $('fewer').textContent = data.fewer_options_reason || '';
        $('intentPanel').hidden = !data.intent;
        $('intent').textContent = data.intent ? '本项目标：' + data.intent.goal + '　保留：' + data.intent.preserve : '';
        rendering = false;
        api.postMessage({type:'rendered',id:current.id,version:current.version,ms:performance.now()-renderStarted,instance});
        highlightSelection();
        dirty();
    }
    if (message.type === 'content') {waiting = message.busy; coordinating = message.coordinating; reviewMode=message.mode || 'paragraph'; $('questionViewStyle').value=message.questionViewStyle || 'snippets'; selectedQuestion=message.questionPosition || selectedQuestion; pendingCardAction=message.pendingCardAction; renderQuestionMode(); if (reviewMode==='question') send('reviewMode',{mode:reviewMode,questionKey:selectedQuestion,viewStyle:$('questionViewStyle').value},false);}
    if (message.focusNote) {
        const note=[...$('notes').children].find(node=>node.dataset.noteId===message.focusNote);
        if (note) {
            restoration=undefined;
            $('notes').hidden=false;updateNotesTitle();
            note.tabIndex=-1;note.focus({preventScroll:true});note.scrollIntoView({block:'center'});
        }
    }
    if (message.message && !(message.type === 'feedbackManaged' && $('notesDialog').open))
        status(message.message, message.error, message.action);
    buttons();
    activateCardAction();
});
api.postMessage({type: 'ready', instance, state: api.getState()});
