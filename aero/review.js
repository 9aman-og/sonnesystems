/* The Aero conversation: shows proposed changes and lets the person decide.
   It replaces the chat view of the Lyfe app it is loaded into. It holds no
   planning logic: questions go to AeroEngine, decisions go to AeroChanges. */
(function () {
'use strict';
if (window.AeroReview) return;

const needs = {deskChat: typeof deskChat, bubbleHtml: typeof bubbleHtml, handleUserMessage: typeof handleUserMessage, pushChat: typeof pushChat, openModal: typeof openModal, closeModal: typeof closeModal, save: typeof save, loadData: typeof loadData, render: typeof render, esc: typeof esc, uid: typeof uid, toast: typeof toast};
if (Object.values(needs).some(t => t !== 'function') || !window.AeroEngine || !window.AeroChanges || !window.AeroPlanner) {
  console.warn('Aero review is not loaded', needs);
  return;
}

window.AeroReview = {version: 1};
const SHOWN = 12;
const open = new Set();     // messages whose full list is shown
let editing = null;         // id of the change being edited
let speech = false;
const today = () => AeroPlanner.iso(new Date());
const settings = () => state.data.settings;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
const short = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '...' : s; };

/* Contacts live beside the workspace, in their own record. null means unreadable: leave it alone. */
function readBook() {
  try {
    const raw = localStorage.getItem(contactKey()), book = raw ? JSON.parse(raw) : {};
    if (!book || typeof book !== 'object') return null;
    if (!Array.isArray(book.people)) book.people = [];
    return {raw, book};
  } catch { return null; }
}
const world = found => ({...state.data, people: found ? found.book.people : []});

/* ---------- words for a change ---------- */

function verb(c) {
  if (c.op === 'remove') return c.type === 'memory' ? 'Forget' : 'Delete task';
  if (c.op === 'create') return {task: c.after.kind === 'event' ? 'Add event' : c.after.important ? 'Add reminder' : 'Add task', followup: 'Add follow-up', note: 'Add note', doc: 'Add document', goal: 'Add goal', project: 'Add project', learning: 'Add to learning', log: 'Log work', memory: 'Remember'}[c.type];
  if ('status' in c.after) return c.after.status === 'done' ? 'Mark as done' : 'Reopen task';
  if ('due' in c.after || 'dueTime' in c.after) return c.after.due === '' ? 'Remove date' : 'Move task';
  if ('title' in c.after) return 'Rename';
  if ('body' in c.after) return c.adds ? 'Add to note' : 'Change note';
  if ('repeat' in c.after) return c.after.repeat ? 'Change repeat' : 'Stop repeating';
  if ('priority' in c.after) return 'Change priority';
  return 'Change';
}
const itemOf = c => c.op !== 'create' && c.ref && AeroChanges.KINDS[c.type].list(state.data).find(x => x.id === c.ref);
const whenText = (due, time, end) => AeroPlanner.whenLabel(due || '', time || '', today()) + (due && time && end ? ` to ${end}` : '') + (due && due < today() ? ' (past)' : '');
const repeatText = rule => window.LyfeWhen ? LyfeWhen.repeatLabel(rule) : 'Yes';

/* Rows of [field, now, after, remark]. For a new item "now" is null and spans the table. */
function rows(c) {
  const from = c.before || {}, to = c.after || {}, item = itemOf(c) || {}, s = c.source, out = [];
  const has = key => key in to || c.op === 'remove' && key in from;
  if (s) out.push(['Who', '', c.type === 'followup' ? to.person : s.who === 'me' || c.edited ? 'Me' : '', c.type === 'task' && s.who !== 'me' && !c.edited ? s.whoNote : '']);
  if (has('title')) out.push([s ? 'What' : {memory: 'Memory', log: 'Work', note: 'Title', doc: 'Title'}[c.type] || 'Name', from.title, to.title, s ? s.whatNote : '']);
  if (c.adds) out.push(['Text', short(from.body, 120) || 'Empty', `adds “${short(c.adds, 200)}”`]);
  else if (has('body')) out.push(['Text', from.body && short(from.body, 200), short(to.body, 260)]);
  if (has('due') || has('dueTime')) {
    const oldDue = 'due' in from ? from.due : item.due, oldTime = 'dueTime' in from ? from.dueTime : item.dueTime;
    const next = 'due' in to ? to.due : oldDue;
    out.push(['When', whenText(oldDue, oldTime), c.op === 'remove' ? null : s && !next ? '' : whenText(next, 'dueTime' in to ? to.dueTime : oldTime, to.endTime), s && !next ? s.dateNote || 'The notes give no date.' : c.op === 'update' && item.repeat ? (next ? 'This task repeats. Only this one moves.' : 'This task repeats. Without a date it stops.') : '']);
  }
  if (has('important') && (c.op === 'update' || to.important)) out.push(['Alarm', from.important ? 'On' : 'Off', to.important ? 'Rings while Lyfe is open' : 'Off']);
  if (has('repeat') && (to.repeat || c.op === 'update')) out.push(['Repeats', from.repeat ? repeatText(from.repeat) : 'No', to.repeat ? repeatText(to.repeat) : 'No']);
  if (has('priority')) out.push(['Priority', from.priority, to.priority]);
  if (has('status')) out.push(['Status', from.status === 'done' ? 'Done' : 'Open', to.status === 'done' ? 'Done' : 'Open', item.repeat && to.status === 'done' ? 'This task repeats, so the next one is added.' : '']);
  if (has('hours') && to.hours != null) out.push(['Hours', '', String(to.hours)]);
  if (has('date')) out.push(['Date', '', AeroPlanner.dayLabel(to.date, today())]);
  if (to.notes && !s) out.push(['Notes', '', short(to.notes, 160)]);
  return out;
}
function summary(c) {
  const plain = text => text.replace(/^(?:Today|Tomorrow), /, '');   // this line is kept, and tomorrow it would be wrong
  if (c.op === 'create') return `${c.type === 'followup' ? `${c.after.person}: ` : ''}${short(c.after.title, 90)}${c.after.due ? ` (${plain(AeroPlanner.whenLabel(c.after.due, c.after.dueTime, today()))})` : ''}`;
  if (c.op === 'remove') return short(c.title, 90);
  return `${short(c.title, 70)}: ${rows(c).map(([name, a, b]) => name === 'When' || name === 'Name' ? `${plain(a)} to ${plain(b)}` : `${name.toLowerCase()} ${b}`).join(', ')}`;
}

/* ---------- drawing ---------- */

const tick = '<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>';
const button = (act, label, c, extra) => `<button type="button" class="ax-btn ${extra || ''}" data-aero="${act}"${c ? ` data-change="${esc(c.id)}"` : ''}>${label}</button>`;

function table(c) {
  const list = rows(c);
  return `<table class="ax-table"><thead><tr><td></td><th scope="col">Now</th><th scope="col">After</th></tr></thead><tbody>${list.map(([name, before, after, remark], i) => `<tr><th scope="row">${esc(name)}</th>${
    c.op === 'create' ? (i ? '' : `<td class="ax-now" rowspan="${list.length}">Not in Lyfe</td>`) : `<td class="ax-now">${esc(before || 'Not set')}</td>`}${
    c.op === 'remove' ? (i ? '' : `<td class="ax-after" rowspan="${list.length}">${c.type === 'memory' ? 'Forgotten' : 'Deleted'}</td>`) : `<td class="ax-after">${after ? esc(after) : 'Not set'}${remark ? `<small class="ax-remark">${esc(remark)}</small>` : ''}</td>`}</tr>`).join('')}</tbody></table>`;
}

const field = (label, control) => `<label class="ax-field"><span>${label}</span>${control}</label>`;
function form(c) {
  const item = itemOf(c) || {}, name = AeroChanges.KINDS[c.type].name;
  const value = key => key in c.after ? c.after[key] : item[key === 'title' ? name : key];
  const text = (key, label, max, hint) => field(label, `<input name="${key}" maxlength="${max || 200}" autocomplete="off" value="${esc(value(key) || '')}"${hint ? ` placeholder="${hint}"` : ''}>`);
  const date = `${field('Date', `<input type="date" name="due" value="${esc(value('due') || '')}">`)}`, time = field('Time', `<input type="time" name="dueTime" value="${esc(value('dueTime') || '')}">`);
  let body;
  if (c.source) body = text('person', 'Who (leave empty for yourself)', 120, 'Me') + text('title', 'What') + `<div class="ax-pair">${date}${c.type === 'task' ? time : ''}</div>`;
  else if (c.type === 'task') {
    const p = value('priority') || 'Medium';
    body = text('title', 'Name') + `<div class="ax-pair">${date}${time}${field('Priority', `<select name="priority">${['High', 'Medium', 'Low'].map(x => `<option ${x === p ? 'selected' : ''}>${x}</option>`).join('')}</select>`)}</div>
      <label class="ax-check"><input type="checkbox" name="important" ${value('important') ? 'checked' : ''}><span>Ring at this time, while Lyfe or Aero is open</span></label>`;
  } else if (c.type === 'note' || c.type === 'doc') body = text('title', 'Title') + field('Text', `<textarea name="body" rows="6" maxlength="16000">${esc(value('body') || '')}</textarea>`);
  else if (c.type === 'log') body = text('title', 'Work') + `<div class="ax-pair">${field('Hours', `<input type="number" name="hours" min="0" max="24" step="0.25" value="${esc(value('hours') == null ? '' : value('hours'))}">`)}${field('Date', `<input type="date" name="date" value="${esc(value('date') || '')}">`)}</div>`;
  else if (c.type === 'memory') body = field('Memory', `<textarea name="title" rows="3" maxlength="800">${esc(value('title') || '')}</textarea>`);
  else body = text('title', 'Name');
  return `<form class="ax-form" data-aero-form="edit" data-change="${esc(c.id)}" novalidate>${body}<p class="ax-error" role="alert" hidden></p>
    <div class="ax-actions"><button class="ax-btn ax-yes" type="submit">Accept with my edits</button>${button('edit-cancel', 'Cancel', c)}</div></form>`;
}

const STALE = {gone: 'This item is no longer in Lyfe, so nothing was changed.', changed: 'This item was edited after Aero suggested this, so nothing was changed.', full: 'The note for this contact is full, so nothing was added.', storage: 'Your contacts could not be read in this browser, so nothing was added.'};
const FINAL = new Set(['gone', 'storage']);
function row(c, i, total) {
  const title = `<div class="ax-head"><span class="ax-verb">${esc(verb(c))}</span>${c.op === 'create' ? '' : `<strong>${esc(short(c.title, 120))}</strong>`}</div>`;
  const facts = () => `<dl class="ax-facts">${rows(c).map(([name, , after, remark]) => `<div><dt>${esc(name)}</dt><dd>${after ? esc(after) : '<span class="ax-blank">Left empty</span>'}${remark ? `<small class="ax-mark">Check: ${esc(remark)}</small>` : ''}</dd></div>`).join('')}</dl>`;
  const quote = c.source ? `<blockquote class="ax-quote"><span class="ax-sr">From your notes: </span>${esc(c.source.quote)}</blockquote>${c.source.condition ? '<p class="ax-why">Check: this one depends on something else happening first.</p>' : ''}${c.source.alone ? '<p class="ax-why">Less certain: Aero reads notes in two ways, and only one of them found this.</p>' : ''}` : '';
  let inside;
  if (editing === c.id && c.status === 'pending') inside = title + quote + form(c);
  else if (c.status === 'pending') inside = `${title}${quote}${c.source ? facts() : table(c)}${c.why ? `<p class="ax-why">${c.source ? 'Check' : 'Why'}: ${esc(c.why)}.</p>` : ''}
    <div class="ax-actions">${button('accept', 'Accept', c, 'ax-yes')}${c.op === 'remove' ? '' : button('edit', 'Edit', c)}${button('skip', 'Skip', c)}</div>`;
  else if (c.status === 'accepted') inside = `<div class="ax-done"><span class="ax-state ax-ok">${tick}Accepted</span><p><b>${esc(verb(c))}.</b> ${esc(c.summary || c.title)}</p>${c.undo ? button('undo', 'Undo', c) : ''}</div>`;
  else if (c.status === 'stale') inside = `<div class="ax-done"><span class="ax-state">Not applied</span><p>${esc(STALE[c.reason] || STALE.changed)}</p>${FINAL.has(c.reason) ? '' : button('reopen', 'Compare again', c)}</div>`;
  else inside = `<div class="ax-done"><span class="ax-state">${c.status === 'undone' ? 'Undone' : 'Skipped'}</span><p>${esc(verb(c))}. ${esc(c.op === 'update' ? short(c.title, 90) : summary(c))}</p>${button('reopen', 'Put back', c)}</div>`;
  return `<li class="ax-row is-${esc(c.status)}" data-row="${esc(c.id)}" tabindex="-1" aria-label="Change ${i + 1} of ${total}: ${esc(verb(c))}, ${esc(short(c.title, 120))}">${inside}</li>`;
}

function card(m) {
  const list = m.changes, count = s => list.filter(c => c.status === s).length;
  const waiting = count('pending'), taken = count('accepted'), undoable = list.filter(c => c.status === 'accepted' && c.undo).length;
  const all = open.has(m.id) || list.length <= SHOWN, shown = all ? list : list.slice(0, SHOWN);
  const foot = [];
  if (!all) foot.push(button('show-all', `Show all ${list.length}`, null));
  else if (waiting > 1) foot.push(button('accept-all', `Accept all ${waiting}`, null, 'ax-yes'), button('skip-all', 'Skip all', null));
  if (undoable > 1) foot.push(button('undo-all', `Undo all ${undoable}`, null));
  const owed = list.some(c => c.type === 'followup' && c.status === 'accepted');
  const tally = [taken && `${taken} accepted`, count('skipped') && `${count('skipped')} skipped`, count('undone') && `${count('undone')} undone`, count('stale') && `${count('stale')} not applied`].filter(Boolean).join(', ');
  return `<section class="ax-card" aria-label="Proposed changes"><header><h3>${waiting ? plural(waiting, list.some(c => c.source) ? 'promise' : 'change') + ' to check' : 'All checked'}</h3><p>${waiting ? list.some(c => c.source) ? 'Now: not in your plan. Nothing is added until you accept it.' : 'Nothing changes until you accept it.' : esc(tally)}</p></header>
    ${m.warnings && waiting ? `<p class="ax-warn">${m.warnings.map(w => `Check: ${esc(w)}`).join('<br>')}</p>` : ''}
    <ol>${shown.map((c, i) => row(c, i, list.length)).join('')}</ol>
    ${foot.length ? `<div class="ax-foot">${foot.join('')}</div>` : ''}
    ${owed ? '<p class="ax-keys">Follow-ups are kept in <a href="/lyfe/people.html#notifications">People</a>, in this browser only.</p>' : ''}
    ${waiting ? '<p class="ax-keys ax-fine">Keyboard: press the up arrow in an empty message box to open this list. Then A accepts, E edits, S skips and U undoes.</p>' : ''}</section>`;
}

function oldCard(p) {
  return `<section class="ax-card"><header><h3>${p.status === 'applied' ? 'Accepted earlier' : 'Not applied'}</h3></header><ol>${p.actions.slice(0, 12).map(a => `<li class="ax-row"><p>${esc(short(a.title || a.name || a.claim || a.text || a.body || a.type, 160))}</p></li>`).join('')}</ol></section>`;
}

bubbleHtml = function (m) {
  if (m.role === 'user') return `<div class="msg user" data-msg="${esc(m.id)}"><div class="bubble"><span class="ax-sr">You: </span>${esc(m.text)}</div></div>`;
  const options = m.ask && !m.ask.closed && m.ask.options.length
    ? `<div class="ax-options" role="group" aria-label="Answers">${m.ask.options.map((o, i) => `<button type="button" class="ax-btn" data-aero="choose" data-index="${i}">${esc(o.label)}</button>`).join('')}</div>` : '';
  const extra = m.action === 'connect' ? `<div class="ax-options">${button('connection', 'Connect a model', null)}</div>` : m.action === 'sources' ? `<div class="ax-options">${button('sources', 'Open Sources', null)}</div>` : '';
  const by = m.engine && m.engine.kind !== 'built-in' ? `<p class="ax-by">Answered by ${esc(m.engine.label)} ${esc(m.engine.where)}</p>` : '';
  return `<div class="msg sol" data-msg="${esc(m.id)}"><span class="ax-face" aria-hidden="true"><img src="/assets/lyfe-aero.svg?v=14" width="28" height="28" alt=""></span>
    <div class="bubble"><span class="ax-sr">Aero: </span>${RexAero.markdown(m.text)}${options}${extra}${m.changes && m.changes.length ? card(m) : m.proposal && m.proposal.status !== 'pending' && Array.isArray(m.proposal.actions) ? oldCard(m.proposal) : ''}${by}</div></div>`;
};

/* Proposals saved by the earlier version become changes the new card can show. */
function migrate() {
  for (const m of state.data.chat) {
    if (!m.proposal || m.proposal.status !== 'pending' || m.changes || !Array.isArray(m.proposal.actions)) continue;
    const made = AeroEngine.fromActions(m.proposal.actions, state.data, settings().aeroSources || {});
    m.changes = made.changes.map(c => AeroChanges.check(c, state.data, uid)).filter(Boolean);
    m.proposal = null;
  }
}

const icon = name => typeof deskIcon === 'function' ? deskIcon(name) : '';
const BUSY = () => `<div class="ax-busy" id="ax-busy" role="status"><span class="ax-dots" aria-hidden="true"><i></i><i></i><i></i></span>Waiting for ${esc(AeroEngine.connection(settings()).label)}${AeroEngine.busy() ? button('stop', 'Stop', null) : ''}</div>`;

deskChat = function () {
  migrate();
  const log = state.data.chat.map(bubbleHtml).join(''), link = AeroEngine.connection(settings());
  return `<div class="desk-chat ax-chat ${log ? 'has-chat' : ''}">
    <div class="desk-row chat-top"><div class="desk-label"><img src="/assets/lyfe-aero.svg?v=14" width="26" height="26" alt="">Aero</div><div class="chat-options">
      <button type="button" class="ax-again" aria-label="Paste notes" data-aero="notes">${icon('note')}<span>Paste notes</span></button>
      <button type="button" aria-label="Chat history" data-desk="threads">${icon('clock')}<span>History</span></button>
      <button type="button" aria-label="New chat" data-desk="fresh">${icon('add')}<span>New chat</span></button>
      <button type="button" aria-label="Aero settings" data-aero="more"><b aria-hidden="true">...</b></button></div></div>
    <div id="chat-log" role="log" aria-label="Conversation with Aero" tabindex="0">${log}${AeroEngine.busy() ? BUSY() : ''}</div>
    <div class="desk-compose">
      <div class="desk-intro">${typeof deskArt === 'function' ? deskArt() : ''}<h1>Who promised what?</h1><p class="ax-lead">Paste your meeting notes. Aero lists who promised what, and by when. You accept, edit or skip each one.</p>
        <div class="ax-start"><button type="button" class="ax-btn ax-yes ax-big" data-aero="notes">${icon('note')}Paste notes</button></div><p class="ax-or">or ask for something</p></div>
      <form class="desk-prompt" data-form="sol">
        <textarea id="sol-input" maxlength="2000" rows="${log ? 1 : 2}" aria-label="Message Aero" placeholder="${log ? 'Message Aero' : 'Add a task to call the bank on Friday at 10am'}"></textarea>
        <div class="desk-row"><div><button type="button" data-aero="import" title="Import a file" aria-label="Import a file">${icon('add')}</button>
          <button type="button" data-aero="connection" title="How Aero answers">${esc(short(link.label, 24))}</button>
          <button type="button" data-aero="sources" title="What Aero can see">Sources</button></div><div>
          <button type="button" data-desk="dictate" aria-label="Dictate on this device" title="Dictate on this device" ${speech ? '' : 'hidden'}>${icon('mic')}</button>
          <button class="desk-send" aria-label="Send message" type="submit">${icon('up')}</button></div></div></form>
      <div class="desk-prompts">
        <button type="button" data-action="sol-chip" data-t="Plan my day" data-send="1">${icon('today')}Plan my day</button>
        <button type="button" data-action="sol-chip" data-t="What is slipping?" data-send="1">${icon('clock')}What is slipping?</button>
        <button type="button" data-action="sol-chip" data-t="Add a task to ">${icon('tasks')}Add a task</button>
        <button type="button" data-action="sol-chip" data-t="Remind me in 20 minutes to ">${icon('clock')}Remind me</button></div>
      <p class="desk-disclose">${CLOUD_MODE ? 'Signed in. Your chat syncs with your Lyfe account.' : 'Guest. Your chat is saved in this browser only.'}</p></div>
  </div>`;
};

/* ---------- conversation ---------- */

const lastAnswer = () => [...state.data.chat].reverse().find(m => m.role !== 'user');
const node = id => document.querySelector(`[data-msg="${CSS.escape(id)}"]`);
function redraw(m) { const el = node(m.id); if (el) el.outerHTML = bubbleHtml(m); }
function lastTask() {
  for (const m of [...state.data.chat].reverse().slice(0, 12)) {
    const refs = [...new Set((m.changes || []).filter(c => c.type === 'task' && c.ref && c.op !== 'remove').map(c => c.ref))];
    if (refs.length) return refs.length === 1 ? refs[0] : null;
  }
  return null;
}
function closeQuestion(m) { if (m && m.ask && !m.ask.closed) { m.ask.closed = true; redraw(m); } }

async function send(text, choice) {
  if (deskWaiting) return toast('Wait for the current reply.');
  const before = lastAnswer(), quick = text.trim().toLowerCase().replace(/[.!]+$/, '');
  if (!choice && before) {
    const waiting = (before.changes || []).filter(c => c.status === 'pending');
    if (waiting.length && /^(?:yes|y|yep|yes please|ok|okay|accept|accept all|sure|go ahead|do it)$/.test(quick)) {
      const hidden = before.changes.length > SHOWN && !open.has(before.id);
      pushChat('user', text);
      if (hidden) { open.add(before.id); redraw(before); return pushChat('sol', `There are ${waiting.length} changes and some were hidden. The full list is open now. Check it, then accept.`); }
      return decide(before.id, waiting.map(c => c.id), 'accept', true);
    }
    if (waiting.length && /^(?:no|n|nope|skip|skip all|no thanks|cancel|never mind|nevermind)$/.test(quick)) { pushChat('user', text); return decide(before.id, waiting.map(c => c.id), 'skip', true); }
    if (/^undo(?: that| it| all)?$/.test(quick)) {
      const m = [...state.data.chat].reverse().find(x => (x.changes || []).some(c => c.status === 'accepted' && c.undo));
      pushChat('user', text);
      return m ? decide(m.id, m.changes.filter(c => c.status === 'accepted' && c.undo).map(c => c.id), 'undo', true) : pushChat('sol', 'There is nothing to undo.');
    }
  }
  const asked = before && before.ask && !before.ask.closed;
  if (!choice && !asked && /^(?:yes|y|yep|ok|okay|no|n|nope|sure|accept|skip)$/.test(quick)) {
    pushChat('user', text);
    return pushChat('sol', 'There is nothing waiting for an answer.');
  }
  const waitingFor = asked ? before.ask.waiting : null, focus = lastTask();
  closeQuestion(before);
  pushChat('user', text);
  deskWaiting++;
  let answer;
  try {
    const pending = AeroEngine.reply({text, choice, waiting: waitingFor, focus, data: world(readBook()), settings: settings()});
    if (AeroEngine.busy()) {
      const log = document.getElementById('chat-log');
      if (log && !document.getElementById('ax-busy')) { log.insertAdjacentHTML('beforeend', BUSY()); log.scrollTop = log.scrollHeight; }
    }
    answer = await pending;
  } catch (error) {
    console.error(error);
    answer = {text: 'Something went wrong while reading that. Nothing was changed. Please try other words.', changes: []};
  } finally {
    deskWaiting--;
    const busy = document.getElementById('ax-busy');
    if (busy) busy.remove();
  }
  post(answer);
}
function post(answer) {
  const m = pushChat('sol', answer.text, {engine: answer.engine || null, action: answer.action || null, proposal: null,
    changes: answer.changes && answer.changes.length ? answer.changes : null, warnings: answer.warnings || null,
    ask: answer.question ? {options: answer.question.options || [], waiting: answer.question.waiting || null, closed: false} : null});
  const el = node(m.id), log = document.getElementById('chat-log'), input = document.getElementById('sol-input');
  if (input) { input.placeholder = 'Message Aero'; input.rows = 1; }
  // A long answer starts at its first line, not at its end.
  if (el && log && el.offsetHeight > log.clientHeight - 40) log.scrollTop += el.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
  return m;
}
handleUserMessage = text => { send(String(text)); };

/* ---------- decisions ---------- */

const REASON = {gone: 'It is no longer in Lyfe.', changed: 'It was edited since, so it was left as it is.', used: 'Tasks belong to this project now, so it was left in place.', same: 'It is already like that.', full: 'The note for this contact is full.', storage: 'Your contacts could not be read in this browser.'};
function decide(messageId, ids, act, viaText) {
  if (typeof syncFromStorage === 'function') syncFromStorage();   // another tab may have saved
  const m = state.data.chat.find(x => x.id === messageId);
  if (!m || !m.changes) return;
  const now = Date.now(), done = [], failed = [], found = readBook(), data = world(found);
  const list = ids.map(id => m.changes.find(c => c.id === id)).filter(Boolean);
  if (act === 'undo') list.reverse();
  for (const c of list) {
    let result = {ok: true};
    if ((act === 'accept' || act === 'undo') && c.type === 'followup' && !found) result = {reason: 'storage'};
    else if (act === 'accept') {
      const words = summary(c);
      result = AeroChanges.accept(c, data, now, uid, {finish: typeof finishTask === 'function' ? finishTask : null, repeat: typeof settleRepeat === 'function' ? settleRepeat : null});
      if (result.ok) c.summary = words;
    } else if (act === 'undo') result = AeroChanges.undo(c, data);
    else if (act === 'reopen') result = AeroChanges.reopen(c, data);
    else AeroChanges.skip(c);
    if (act === 'accept' && !result.ok && c.status !== 'accepted') { c.status = 'stale'; c.reason = result.reason; }
    (result.ok ? done : failed).push({c, reason: result.reason});
  }
  let saved = true;
  try {
    if ((act === 'accept' || act === 'undo') && done.some(x => x.c.type === 'followup')) localStorage.setItem(contactKey(), JSON.stringify(found.book));
  } catch { saved = false; }
  if (!saved || !save(false, true)) {
    try { if (saved && found && found.raw !== null) localStorage.setItem(contactKey(), found.raw); } catch { /* storage is unavailable */ }
    state.data = loadData(); render();
    return toast('That could not be saved, so nothing was changed. Try again.');
  }
  if (list.some(c => c.id === editing)) editing = null;
  redraw(m);
  if (typeof renderNav === 'function') renderNav();
  if (act === 'accept' && done.length === 1 && done[0].c.type === 'task' && (done[0].c.after || {}).status === 'done' && typeof onTaskCompleted === 'function') onTaskCompleted(done[0].c.title);
  const past = {accept: 'Accepted', undo: 'Undone', skip: 'Skipped', reopen: 'Back for your decision'}[act];
  const words = done.length ? `${past}${done.length > 1 ? `: ${plural(done.length, 'change')}` : ''}.` : '';
  const trouble = failed.length ? ` ${failed.length > 1 ? `${failed.length} could not be done. ` : ''}${REASON[failed[0].reason] || 'It was already decided.'}` : '';
  if (viaText) return pushChat('sol', (words + trouble).trim() + (act === 'accept' && done.length ? ' You can still undo it above.' : ''));
  toast((words + trouble).trim());
  const from = m.changes.indexOf(list[list.length - 1]), ahead = c => c.status === 'pending' && (open.has(m.id) || m.changes.indexOf(c) < SHOWN);
  const next = act === 'accept' || act === 'skip' ? m.changes.find((c, i) => i > from && ahead(c)) || m.changes.find(ahead) : null;
  focusRow(next && ids.length === 1 ? next.id : list[0].id);
}
function focusRow(id) {
  const el = document.querySelector(`[data-row="${CSS.escape(id)}"]`);
  if (!el) return;
  el.focus({preventScroll: true});
  el.scrollIntoView({block: 'nearest'});
}
function startEdit(m, id) {
  editing = id; redraw(m);
  const first = document.querySelector(`[data-row="${CSS.escape(id)}"] .ax-form :is(input,textarea)`);
  if (first) { first.focus(); first.closest('.ax-row').scrollIntoView({block: 'nearest'}); }
}

/* ---------- panels ---------- */

const cross = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 5l14 14M19 5 5 19"/></svg>';
const panel = (title, body) => openModal(`<div class="ax-panel-head"><h2>${title}</h2><button type="button" data-action="modal-close" aria-label="Close">${cross}</button></div>${body}`, 'ax-panel');
const badge = (text, on) => `<span class="ax-badge ${on ? 'is-on' : ''}">${text}</span>`;
let found = null;

const EXAMPLE = `Workshop planning
- Sam will send the room list by Friday
- I'll draft the agenda tomorrow
- Priya to check the projector
- Someone needs to order name badges`;
function notesPanel(text) {
  panel('Paste notes', `<form data-aero-form="notes" class="ax-form"><p>Aero looks for promises: what, who and by when. Your notes are read in this browser. Nothing is added to your plan until you accept it.</p>
    ${field('Meeting notes', `<textarea name="notes" rows="11" maxlength="60000" placeholder="Paste here">${esc(text || '')}</textarea>`)}
    ${field('Date of the meeting (empty means today)', '<input type="date" name="date">')}
    <p class="ax-error" role="alert" hidden></p>
    <div class="ax-actions"><button class="ax-btn ax-yes" type="submit">Find promises</button>${text ? '' : button('example', 'Try an example', null)}</div>
    <p class="ax-note">It can miss promises or read them wrongly. When a name or date is not clear, it is left empty and marked. It reads English only. The sentences it finds stay in this chat; the rest of your notes are not kept.</p></form>`);
}

function connectionPanel() {
  const s = settings(), link = AeroEngine.connection(s), signedIn = !!(window.LyfeCloud && LyfeCloud.user);
  let result = '';
  if (found && found.state === 'ready') result = `<form data-aero-form="local" class="ax-form"><p>Ollama answered. Choose a model:</p>${field('Model', `<select name="model">${found.models.map(x => `<option ${x === s.ollamaModel ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`)}<button class="ax-btn ax-yes" type="submit">Use this model</button></form>`;
  else if (found && found.state === 'empty') result = '<p>Ollama is running, but it has no model yet. Run <code>ollama pull qwen3:8b</code> in a terminal, then check again.</p>';
  else if (found && found.state === 'address') result = '<p>Use an address on this computer, such as http://localhost:11434.</p>';
  else if (found) result = `<p>No answer from that address. Three things to check:</p><ol><li>Ollama is installed and running on this computer.</li><li>Ollama allows this site. Set <code>OLLAMA_ORIGINS</code> to <code>${esc(location.origin)}</code> and restart Ollama.</li><li>Your browser may ask before a site can reach apps on your device. Allow it.</li></ol>`;
  panel('How Aero answers', `<div class="ax-list">
    <section><header><h3>Built-in planner</h3>${badge(link.kind === 'built-in' ? 'In use' : 'Always on', true)}</header>
      <p>Finds promises in notes, plans your day, adds and moves tasks, sets reminders and finds notes. It runs in this browser and needs no account or key.</p>
      ${link.kind === 'built-in' ? '' : button('built-in', 'Use only this', null)}</section>
    <section><header><h3>Model on your computer</h3>${badge(link.kind === 'local' ? 'In use' : 'Off', link.kind === 'local')}</header>
      <p>${link.kind === 'local' ? `Using <b>${esc(link.label)}</b> at ${esc(s.ollamaUrl || 'http://localhost:11434')} for questions the planner cannot answer.` : 'Answers open questions through <a href="https://ollama.com" rel="noopener" target="_blank">Ollama</a>, a separate app that runs models on your own computer.'}</p>
      <p>Aero sends that model your message, the last few messages, your saved memories and the sources you allow. Its suggestions still need your yes.</p>
      <form data-aero-form="check" class="ax-form">${field('Ollama address', `<input name="url" inputmode="url" autocomplete="off" spellcheck="false" value="${esc(found && found.typed || s.ollamaUrl || 'http://localhost:11434')}">`)}<button class="ax-btn" type="submit">Check connection</button></form><div id="ax-found" aria-live="polite">${result}</div></section>
    <section><header><h3>Cloud model</h3>${badge(link.kind === 'cloud' ? 'In use' : 'Not available yet', link.kind === 'cloud')}</header>
      ${link.kind === 'cloud' ? `<p>Questions that do not look personal go to Groq through our server: only that message and today’s date. Your tasks, notes and memories are not sent.</p>${button('cloud-off', 'Turn off', null)}`
        : signedIn ? `<p>Access is limited to accounts we approve by hand for now.</p>${button('cloud-check', 'Check my access', null)}`
        : '<p>There is no cloud model for new users yet, and you cannot add your own key yet.</p>'}</section></div>`);
}

const SOURCES = [
  ['today', 'Today', 'What is due, and when', d => plural(d.tasks.filter(t => t.status !== 'done' && t.due && t.due <= today()).length, 'task')],
  ['tracking', 'Tasks', 'Tasks, projects, goals and work log', d => plural(d.tasks.filter(t => t.status !== 'done').length, 'open task')],
  ['library', 'Notes', 'Notes, docs and saved items', d => plural(d.notes.length + d.docs.length, 'item')],
  ['connect', 'People', 'What others owe you, and when', d => plural(d.people.length, 'person', 'people')],
  ['profile', 'Profile', 'What you wrote in About you', d => d.settings.name || d.settings.headline ? 'Filled in' : 'Empty'],
  ['gmail', 'Gmail', 'Sender, subject and preview of recent mail', () => window.LyfeCloud && LyfeCloud.gmailToken ? 'Connected' : 'Not connected'],
  ['knowledge', 'Imported chats', 'Files you imported in Settings', () => window.AeroKnowledge ? plural(AeroKnowledge.stats().records, 'record') : '']
];
function sourcesPanel() {
  const on = settings().aeroSources || {}, link = AeroEngine.connection(settings()), data = world(readBook());
  const item = ([key, name, detail, now]) => `<label class="ax-switch"><input type="checkbox" data-aero-source="${key}" ${on[key] === false ? '' : 'checked'}><span><b>${name}</b><small>${detail}</small></span><em>${esc(now(data))}</em></label>`;
  panel('What Aero can see', `<p>Turn off anything Aero should not read. This does not delete it.</p>
    <h3>Used by the built-in planner</h3>${SOURCES.slice(0, 4).map(item).join('')}
    <h3>Used only with a model on your computer</h3>${SOURCES.slice(4).map(item).join('')}
    <p class="ax-note">${link.kind === 'local' ? 'Your local model gets everything that is on here.' : link.kind === 'cloud' ? 'None of this is sent to the cloud model.' : 'No model is connected, so none of this leaves the page.'} Saved memories are always included. ${button('memory', 'Open Memory', null, 'ax-link')}</p>`);
}

const dropped = new Map();
function memoryPanel() {
  const list = (state.data.aero.memories || []).slice().reverse();
  const gone = [...dropped.values()].map(m => `<li><p>Removed: ${esc(short(m.claim, 120))}</p><button type="button" class="ax-btn" data-aero="memory-back" data-id="${esc(m.id)}">Undo</button></li>`).join('');
  panel('Memory', `<p>Short facts Aero keeps in mind, such as how you like to plan.</p>
    <form data-aero-form="memory" class="ax-form">${field('Add a memory', '<textarea name="claim" rows="2" maxlength="800" required placeholder="I like the hardest task first."></textarea>')}<button class="ax-btn ax-yes" type="submit">Save</button></form>
    <ul class="ax-memories">${gone}${list.map(m => `<li><p>${esc(m.claim)}<small>${m.sourceMode === 'inferred' ? `Noticed by an earlier version of Aero${m.status === 'candidate' ? ', not in use' : ''}` : 'Saved by you'}</small></p><button type="button" class="ax-btn" data-aero="memory-drop" data-id="${esc(m.id)}" aria-label="Remove: ${esc(short(m.claim, 60))}">Remove</button></li>`).join('') || (gone ? '' : '<li><p>Nothing saved yet.</p></li>')}</ul>`);
}
function importPanel() {
  panel('Import a file', `<p>Choose a text or Markdown note, a saved email, a Slack day file or an Aero export. The file is read in this browser. You check every item before it is added.</p>
    <form data-aero-form="import" class="ax-form">${field('File', '<input type="file" name="file" accept=".txt,.md,.eml,.json">')}<p class="ax-error" role="alert" hidden></p></form>
    <p class="ax-note">Meeting notes? Use ${button('notes', 'Paste notes', null, 'ax-link')} to find the promises in them. Restoring a Lyfe backup? Open Settings and choose Restore a backup.</p>`);
}
function morePanel() {
  const go = (attr, name, note) => `<button type="button" class="ax-go" ${attr}><b>${name}</b><small>${note}</small></button>`;
  panel('Aero', `<div class="ax-menu">${go('data-aero="notes"', 'Paste notes', 'Find promises in meeting notes')}${go('data-aero="import"', 'Import a file', 'Notes, email, Slack or an Aero export')}${go('data-aero="connection"', 'How Aero answers', esc(AeroEngine.connection(settings()).label))}${go('data-aero="sources"', 'What Aero can see', 'Choose your sources')}${go('data-aero="memory"', 'Memory', plural((state.data.aero.memories || []).length, 'saved item'))}${go('data-action="settings"', 'Settings', 'Account, appearance and backups')}
    <a class="ax-go" href="/product.html"><b>About Lyfe and Aero</b><small>What it does and where your data goes</small></a></div>`);
}
const PANELS = {notes: () => notesPanel(''), connection: () => { found = null; connectionPanel(); }, sources: sourcesPanel, memory: () => { dropped.clear(); memoryPanel(); }, import: importPanel, more: morePanel};
if (typeof aeroContextModal === 'function') aeroContextModal = sourcesPanel;

/* ---------- events ---------- */

function refreshChat() { if (state.view === 'sol') render(); }
/* Pasted notes and imported files both arrive as a card of changes in the chat. */
function bring(label, answer) {
  closeModal();
  if (state.view !== 'sol') setView('sol');
  closeQuestion(lastAnswer());
  pushChat('user', label);
  const m = post(answer);
  setTimeout(() => { if (m.changes) focusRow(m.changes[0].id); const el = node(m.id), log = document.getElementById('chat-log'); if (el && log) log.scrollTop += el.getBoundingClientRect().top - log.getBoundingClientRect().top - 8; }, 30);
}

document.addEventListener('click', async event => {
  const b = event.target.closest('[data-aero]');
  if (!b) return;
  const act = b.dataset.aero, holder = b.closest('[data-msg]');
  const m = holder && state.data.chat.find(x => x.id === holder.dataset.msg), id = b.dataset.change;
  if (PANELS[act]) return PANELS[act]();
  if (['accept', 'skip', 'undo', 'reopen'].includes(act)) return m && decide(m.id, [id], act);
  if (act === 'accept-all' || act === 'skip-all') return m && decide(m.id, m.changes.filter(c => c.status === 'pending').map(c => c.id), act.slice(0, -4));
  if (act === 'undo-all') return m && decide(m.id, m.changes.filter(c => c.status === 'accepted' && c.undo).map(c => c.id), 'undo');
  if (act === 'edit') return m && startEdit(m, id);
  if (act === 'edit-cancel') { editing = null; if (m) redraw(m); return focusRow(id); }
  if (act === 'show-all') { open.add(m.id); redraw(m); return focusRow(m.changes[SHOWN].id); }
  if (act === 'choose') { const o = m && m.ask && !m.ask.closed && m.ask.options[Number(b.dataset.index)]; if (o) send(o.label, o.intent); return; }
  if (act === 'example') { const box = b.closest('form').elements.notes; box.value = EXAMPLE; box.focus(); return; }
  if (act === 'stop') return AeroEngine.stop();
  if (act === 'built-in') { settings().provider = 'offline'; save(false, true); refreshChat(); connectionPanel(); return toast('Aero now uses only the built-in planner.'); }
  if (act === 'cloud-off') { settings().aeroCloudEnabled = false; if (settings().provider === 'groq') settings().provider = 'auto'; save(false, true); refreshChat(); connectionPanel(); return toast('Cloud model turned off.'); }
  if (act === 'cloud-check') {
    b.disabled = true; b.textContent = 'Checking...';
    try {
      await LyfeCloud.invokeAero({prompt: 'Reply with the word ready.', date: today(), kind: 'general'});
      settings().aeroCloudEnabled = true; settings().provider = 'auto'; save(false, true); refreshChat(); connectionPanel(); toast('Cloud model turned on.');
    } catch (error) { b.disabled = false; b.textContent = 'Check my access'; toast(error && error.message || 'No access yet.'); }
    return;
  }
  if (act === 'memory-drop') {
    const list = state.data.aero.memories, at = list.findIndex(x => x.id === b.dataset.id);
    if (at < 0) return;
    dropped.set(b.dataset.id, list.splice(at, 1)[0]); save(false, true); memoryPanel(); return toast('Memory removed.');
  }
  if (act === 'memory-back') { const kept = dropped.get(b.dataset.id); if (kept) { state.data.aero.memories.push(kept); dropped.delete(b.dataset.id); save(false, true); } return memoryPanel(); }
});

const problem = (form, text) => { const p = form.querySelector('.ax-error'); if (p) { p.textContent = text; p.hidden = !text; } };
document.addEventListener('submit', async event => {
  const form = event.target, kind = form.dataset && form.dataset.aeroForm;
  if (!kind) return;
  event.preventDefault();
  const data = new FormData(form), text = key => String(data.get(key) || '').trim();
  if (kind === 'notes') {
    if (!text('notes')) return problem(form, 'Paste some notes first.');
    if (deskWaiting) return problem(form, 'Wait for the current reply.');
    const notes = text('notes'), lines = notes.split('\n').filter(l => l.trim()).length, b = form.querySelector('[type=submit]');
    b.disabled = true; b.textContent = 'Reading...';
    const answer = await AeroEngine.readNotes(notes, {date: text('date')}, world(readBook()), settings());
    return form.isConnected ? bring(`Pasted notes (${plural(lines, 'line')})`, answer) : undefined;
  }
  if (kind === 'edit') {
    const m = state.data.chat.find(x => x.id === form.closest('[data-msg]').dataset.msg), c = m.changes.find(x => x.id === form.dataset.change);
    const fields = Object.fromEntries([...data.entries()].map(([k, v]) => [k, String(v)]));
    if (c.type === 'task' && !c.source) fields.important = data.has('important');
    const result = AeroChanges.edit(c, fields, world(readBook()));
    return result.error ? problem(form, result.error) : decide(m.id, [c.id], 'accept');
  }
  if (kind === 'check') {
    const b = form.querySelector('button'), url = text('url');
    b.disabled = true; b.textContent = 'Checking...';
    found = await AeroEngine.findLocal(url);
    if (!form.isConnected) return;
    found.typed = url; connectionPanel();
    return document.getElementById('ax-found').scrollIntoView({block: 'nearest'});
  }
  if (kind === 'local') {
    Object.assign(settings(), {ollamaUrl: found.base, ollamaModel: text('model'), provider: 'ollama'});
    save(false, true); refreshChat(); found = null; connectionPanel();
    return toast('Aero will use this model for open questions.');
  }
  if (kind === 'memory') {
    const c = text('claim') && AeroChanges.check({op: 'create', type: 'memory', after: {title: text('claim')}}, state.data, uid);
    if (!c) return;
    AeroChanges.accept(c, state.data, Date.now(), uid); save(false, true); memoryPanel(); toast('Memory saved.');
  }
});
document.addEventListener('change', async event => {
  const el = event.target;
  if (el.dataset && el.dataset.aeroSource) {
    const s = settings();
    s.aeroSources = {...(s.aeroSources || {}), [el.dataset.aeroSource]: el.checked};
    save(false, true);
    const name = SOURCES.find(x => x[0] === el.dataset.aeroSource)[1];
    return toast(`${name}: ${el.checked ? 'Aero can see this.' : 'hidden from Aero.'}`);
  }
  const form = el.closest && el.closest('[data-aero-form="import"]');
  if (form && el.files && el.files[0]) {
    problem(form, '');
    try {
      const file = el.files[0], answer = await AeroEngine.importFile(file, world(readBook()));
      if (form.isConnected) bring(`Import ${file.name}`, answer);
    } catch (error) { el.value = ''; problem(form, error.message); }
  }
});
document.addEventListener('input', event => {
  const form = event.target.closest && event.target.closest('[data-aero-form]');
  if (form) problem(form, '');
});
/* The message box holds 2,000 characters, so longer pasted notes open in the notes panel. */
document.addEventListener('paste', event => {
  const el = event.target;
  if (el.id !== 'sol-input' || el.value.trim()) return;
  const text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
  if (text.split('\n').filter(l => l.trim()).length < 4 && text.length < 600) return;
  event.preventDefault();
  notesPanel(text);
});

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const el = event.target;
  if (el.id === 'sol-input') {
    if (event.key !== 'ArrowUp' || el.value) return;
    const m = lastAnswer(), c = m && (m.changes || []).find(x => x.status === 'pending');
    if (c) { event.preventDefault(); focusRow(c.id); }
    return;
  }
  const box = el.closest && el.closest('.ax-row[data-row]');
  if (!box) return;
  if (event.key === 'Escape' && editing) { event.preventDefault(); const b = box.querySelector('[data-aero="edit-cancel"]'); if (b) b.click(); return; }
  if (/^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const list = [...box.parentElement.children], next = list[list.indexOf(box) + (event.key === 'ArrowDown' ? 1 : -1)];
    event.preventDefault();
    if (next) focusRow(next.dataset.row); else if (event.key === 'ArrowDown') { const input = document.getElementById('sol-input'); if (input) input.focus(); }
    return;
  }
  const act = {a: 'accept', e: 'edit', s: 'skip', u: 'undo'}[event.key.toLowerCase()];
  const target = act && !event.repeat && !event.shiftKey && box.querySelector(`[data-aero="${act}"]`);
  if (target) { event.preventDefault(); target.click(); }
});

// Offer dictation only where the browser can do it on the device.
if (RexAero.speechAvailability) RexAero.speechAvailability().then(({state: ready}) => { if (ready === 'available') { speech = true; const b = document.querySelector('[data-desk="dictate"]'); if (b) b.hidden = false; } }).catch(() => {});
if (booted) render();

// /aero/?start=notes opens the notes panel as soon as the app is ready.
if (new URLSearchParams(location.search).get('start') === 'notes') {
  let tries = 0;
  const wait = setInterval(() => {
    if (++tries > 100) return clearInterval(wait);
    if (!booted || !document.querySelector('.ax-chat')) return;
    clearInterval(wait);
    const url = new URL(location.href);
    url.searchParams.delete('start');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    notesPanel('');
  }, 60);
}
})();
