/* Proposed changes: check, edit, accept and undo.
   A change says what is there now (before) and what would be there (after).
   Accepting applies exactly what was shown. If the item was edited in the
   meantime, nothing is applied and the person is told. Undo works the same way:
   it restores the earlier state only while the item is still as Aero left it. */
(function (root) {
'use strict';
if (root.AeroChanges) return;

const PRIORITIES = ['High', 'Medium', 'Low'];
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T12:00:00Z')) && new Date(s + 'T12:00:00Z').toISOString().slice(0, 10) === s;
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
const line = (s, max) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max || 200);
const body = (s, max) => String(s == null ? '' : s).trim().slice(0, max || 16000);

/* Where each kind of item lives, which of its fields a change may touch, and how
   a new one is built in the shape the rest of Lyfe expects. */
const KINDS = {
  task: {list: d => d.tasks, name: 'title',
    fields: {title: '', due: '', dueTime: '', endTime: '', priority: 'Medium', status: 'open', important: false, repeat: null},
    make: (a, now) => ({title: a.title, area: a.area || 'Personal', priority: a.priority || 'Medium', due: a.due || null, dueTime: a.dueTime || '',
      important: !!a.important, alarmAck: false, projectId: a.projectId || null, notes: a.notes || '', status: a.status || 'open', createdAt: now, updatedAt: now, completedAt: a.status === 'done' ? now : null,
      ...(a.kind === 'event' ? {kind: 'event'} : {}), ...(a.endTime ? {endTime: a.endTime} : {}), ...(a.repeat && a.due ? {repeat: a.repeat} : {})})},
  note: {list: d => d.notes, name: 'title', first: true, fields: {title: '', body: ''},
    make: (a, now) => ({title: a.title || 'Untitled', body: a.body || '', tags: a.tags || [], pinned: false, createdAt: now, updatedAt: now})},
  doc: {list: d => d.docs, name: 'title', first: true, fields: {title: '', body: ''},
    make: (a, now) => ({title: a.title || 'Untitled', body: a.body || '', pinned: false, createdAt: now, updatedAt: now})},
  goal: {list: d => d.goals, name: 'title', fields: {title: ''},
    make: (a, now) => ({title: a.title, why: a.why || '', horizon: isDate(a.horizon) ? a.horizon : null, status: 'active', milestones: [], createdAt: now})},
  project: {list: d => d.projects, name: 'name', fields: {title: ''},
    make: (a, now) => ({name: a.title, area: a.area || 'Work', status: 'active', progress: 0, targetDate: null, description: a.description || '', createdAt: now})},
  learning: {list: d => d.education, name: 'title', fields: {title: ''},
    make: (a, now) => ({title: a.title, provider: a.provider || '', kind: a.kind || 'Course', status: 'in-progress', progress: 0, startDate: null, targetDate: null, notes: '', createdAt: now})},
  log: {list: d => d.worklog, name: 'text', fields: {title: '', hours: null, date: ''},
    make: (a, now) => ({text: a.title, hours: a.hours == null ? null : a.hours, date: a.date, createdAt: now})},
  /* Something another person owes. Lyfe keeps one note and one follow-up date for each
     contact, so each promise is a line in that note and the date is the earliest one. */
  followup: {list: d => d.people || [], name: 'name', fields: {title: '', person: '', due: ''}},
  memory: {list: d => d.aero.memories, name: 'claim', fields: {title: ''},
    make: (a, now) => ({claim: a.title, type: a.memoryType || 'semantic', scope: a.scope || 'global', sourceMode: 'explicit', status: 'active', confidence: 1,
      evidence: ['Accepted in Aero'], successCount: 0, failureCount: 0, distinctDays: [], contradictions: [], episodeOutcomes: [], wasPromoted: false, createdAt: now, updatedAt: now})}
};

/* True while an item Aero added still holds everything it was added with. */
const untouched = (made, item) => Object.keys(made).every(k => ['updatedAt', 'alarmAck'].includes(k) || JSON.stringify(made[k]) === JSON.stringify(item[k]));
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const read = (kind, item, key) => {
  const value = item[key === 'title' ? kind.name : key];
  return value == null || value === '' ? kind.fields[key] : value;
};
const matches = (kind, item, fields) => Object.keys(fields).filter(k => k in kind.fields).every(k => {
  const want = fields[k] == null || fields[k] === '' ? kind.fields[k] : fields[k];
  return same(read(kind, item, k), want);
});

/* Turns any engine's answer into changes this file can apply, and drops what it cannot. */
function check(change, data, newId) {
  const kind = change && KINDS[change.type];
  if (!kind || !['create', 'update', 'remove'].includes(change.op)) return null;
  const item = change.op === 'create' ? null : kind.list(data).find(x => x.id === change.ref);
  if (change.op !== 'create' && !item) return null;
  if (change.type === 'followup' && change.op !== 'create') return null;
  const out = {...(change.source ? {source: change.source} : {}), id: change.id || newId(), op: change.op, type: change.type, ref: change.ref || null, why: line(change.why, 160), status: 'pending',
    title: line(change.title || (change.after || change.before || {}).title || (item && read(kind, item, 'title')), 300), before: null, after: null};
  if (change.op === 'remove') {
    if (change.type !== 'task' && change.type !== 'memory') return null;
    out.before = {};
    for (const key of Object.keys(change.before || {title: 1})) if (key in kind.fields) out.before[key] = read(kind, item, key);
    return out;
  }
  const after = tidy(change.type, change.after || {}, item && {due: read(kind, item, 'due')});
  if (after.error) return null;
  if (change.op === 'create') { out.after = after.value; if (change.itemId) out.itemId = String(change.itemId); if (change.type === 'followup' && !after.value.person) return null; return after.value.title || after.value.body ? out : null; }
  out.before = {}; out.after = {};
  for (const key of Object.keys(after.value)) {
    if (!(key in kind.fields)) continue;
    const now = read(kind, item, key);
    if (!same(now, after.value[key])) { out.before[key] = now; out.after[key] = after.value[key]; }
  }
  if (change.adds) out.adds = body(change.adds);
  return Object.keys(out.after).length ? out : null;
}

function tidy(type, raw, current) {
  const value = {};
  const fail = error => ({error});
  for (const [key, given] of Object.entries(raw)) {
    if (key === 'title') value.title = line(given, type === 'memory' ? 800 : 200);
    else if (key === 'person') value.person = line(given, 120);
    else if (key === 'body' || key === 'notes' || key === 'description' || key === 'why') value[key] = body(given);
    else if (key === 'due') { if (given && !isDate(given)) return fail('Choose a valid date.'); value.due = given || ''; }
    else if (key === 'dueTime') { if (given && !isTime(given)) return fail('Choose a valid time.'); value.dueTime = given || ''; }
    else if (key === 'endTime') { if (isTime(given)) value.endTime = given; }
    else if (key === 'repeat') { if (given === null) value.repeat = null; else if (given && typeof given === 'object' && ['day', 'week', 'month', 'year'].includes(given.unit)) value.repeat = given; }
    else if (key === 'kind' && type === 'task') { if (given === 'event') value.kind = 'event'; }
    else if (key === 'date') { if (!isDate(given)) return fail('Choose a valid date.'); value.date = given; }
    else if (key === 'priority') value.priority = PRIORITIES.includes(given) ? given : 'Medium';
    else if (key === 'status') value.status = given === 'done' ? 'done' : 'open';
    else if (key === 'important') value.important = !!given;
    else if (key === 'hours') { const n = Number(given); value.hours = given == null || given === '' || !Number.isFinite(n) ? null : Math.max(0, Math.min(24, n)); }
    else if (key === 'tags') value.tags = Array.isArray(given) ? given.map(t => line(t, 40)).filter(Boolean).slice(0, 12) : [];
    else if (['area', 'horizon', 'provider', 'kind', 'memoryType', 'scope', 'projectId'].includes(key) && given) value[key] = line(given, 120);
  }
  if ('title' in raw && !value.title && !value.body) return fail('Give it a name.');
  const due = 'due' in value ? value.due : current && current.due;
  if (value.dueTime && !due) return fail('Choose a date for that time.');
  if (value.endTime && (!value.dueTime || value.endTime <= value.dueTime)) delete value.endTime;
  if (value.repeat && !due) delete value.repeat;
  return {value};
}

/* The person's own edit of a pending change. */
function edit(change, fields, data) {
  if ('person' in fields && change.op === 'create') {
    // Naming someone else turns a task into a follow-up, and the other way round.
    const person = line(fields.person, 120), mine = !person || /^(?:me|i|myself)$/i.test(person);
    const next = tidy(mine ? 'task' : 'followup', {...change.after, ...fields, person: mine ? '' : person});
    if (next.error) return next;
    change.type = mine ? 'task' : 'followup';
    change.after = next.value; change.title = line(next.value.title, 300); change.edited = true;
    return {};
  }
  const kind = KINDS[change.type];
  const item = change.op === 'update' ? kind.list(data).find(x => x.id === change.ref) : null;
  const merged = {...change.after, ...fields};
  const result = tidy(change.type, merged, item && {due: read(kind, item, 'due')});
  if (result.error) return result;
  if (merged.important && !(result.value.due || item && read(kind, item, 'due'))) return {error: 'A reminder needs a date and a time.'};
  if (change.op === 'create') { change.after = result.value; change.title = line(result.value.title, 300); change.edited = true; return {}; }
  if (!item) return {error: 'This item is no longer in Lyfe.'};
  const before = {}, after = {};
  for (const key of Object.keys(result.value)) {
    if (!(key in kind.fields)) continue;
    const now = read(kind, item, key);
    if (now !== result.value[key]) { before[key] = now; after[key] = result.value[key]; }
  }
  if (!Object.keys(after).length) return {error: 'That is how it already is.'};
  change.before = before; change.after = after; change.edited = true;
  delete change.adds;
  return {};
}

/* Applies one accepted change. Returns {ok} or {reason: 'gone' | 'changed'}.
   hooks.finish(task) lets the app add the next one of a repeating task and return it.
   hooks.repeat(rule, date) fixes a repeat rule to its first date. */
function accept(change, data, now, newId, hooks = {}) {
  if (change.status !== 'pending') return {reason: 'decided'};
  const kind = KINDS[change.type], list = kind.list(data);
  if (change.type === 'followup') {
    const result = owe(change, list, newId);
    if (result.ok) { change.status = 'accepted'; change.decidedAt = now; }
    return result;
  }
  if (change.op === 'create') {
    if (change.after.repeat && hooks.repeat) change.after.repeat = hooks.repeat(change.after.repeat, change.after.due);
    const made = {id: change.itemId && !list.some(x => x.id === change.itemId) ? change.itemId : newId(), ...kind.make(change.after, now)};
    if (made.projectId && !data.projects.some(p => p.id === made.projectId)) made.projectId = null;
    kind.first ? list.unshift(made) : list.push(made);
    change.ref = made.id; change.undo = {made: JSON.parse(JSON.stringify(made))};
  } else {
    const index = list.findIndex(x => x.id === change.ref), item = list[index];
    if (!item) { change.status = 'stale'; return {reason: 'gone'}; }
    if (!matches(kind, item, change.before)) { change.status = 'stale'; return {reason: 'changed'}; }
    if (change.op === 'remove') {
      change.undo = {index, item: JSON.parse(JSON.stringify(item))};
      list.splice(index, 1);
    } else {
      const keep = {}, absent = [];
      for (const key of [...Object.keys(change.after).map(k => k === 'title' ? kind.name : k), 'updatedAt', ...(change.type === 'task' ? ['completedAt', 'alarmAck', 'repeat', 'repeatFrom', 'rank', 'rankIn'] : [])]) {
        if (item[key] === undefined) absent.push(key); else keep[key] = item[key];
      }
      if (change.type === 'task' && 'due' in change.after) {
        // Moving one of a repeating task leaves the rest of the series where it was.
        if (item.repeat && !item.repeatFrom && !('repeat' in change.after)) item.repeatFrom = item.due;
        if (!change.after.due) { delete item.repeat; delete item.repeatFrom; }
        delete item.rank; delete item.rankIn;
      }
      if (change.after.repeat && hooks.repeat) change.after.repeat = hooks.repeat(change.after.repeat, change.after.due || item.due);
      for (const [key, value] of Object.entries(change.after)) item[key === 'title' ? kind.name : key] = key === 'due' ? value || null : value;
      let next = null;
      if ('status' in change.after) {
        item.completedAt = change.after.status === 'done' ? now : null;
        if (change.after.status === 'done' && hooks.finish) { const made = hooks.finish(item); if (made) next = made.id; }
      }
      if ('due' in change.after || 'dueTime' in change.after) item.alarmAck = false;
      item.updatedAt = now;
      change.undo = {keep, absent, ...(next ? {next} : {})};
    }
  }
  change.status = 'accepted'; change.decidedAt = now;
  return {ok: true};
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const spoken = d => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const unspoken = s => { const [day, month, year] = s.split(' '); const d = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`; return isDate(d) ? d : ''; };
const oweLine = a => `Owes: ${a.title}${a.due ? ` (due ${spoken(a.due)})` : ''}`;
const OWED = /^Owes: (.+?)(?: \(due (\d{1,2} [A-Z][a-z]{2} \d{4})\))?$/;
/* The promises kept in a contact's note. */
const owed = person => String(person.note || '').split('\n').map(l => l.match(OWED)).filter(Boolean).map(m => ({title: m[1], due: m[2] ? unspoken(m[2]) : ''}));
function owe(change, people, newId) {
  const a = change.after, text = oweLine(a);
  let person = people.find(p => line(p.name).toLowerCase() === a.person.toLowerCase());
  if (!person) {
    person = {id: newId(), name: a.person, email: '', project: '', note: text, date: a.due || ''};
    people.push(person);
    change.undo = {line: text, was: '', set: person.date, made: true};
  } else {
    const note = person.note ? `${person.note}\n${text}` : text, was = person.date || '';
    if (note.length > 4000) return {reason: 'full'};
    person.note = note;
    if (a.due && (!was || a.due < was)) person.date = a.due;
    change.undo = {line: text, was, set: person.date || '', made: false};
  }
  change.ref = person.id;
  return {ok: true};
}
function unowe(change, people) {
  const at = people.findIndex(p => p.id === change.ref), person = people[at], u = change.undo;
  if (!person) return {reason: 'gone'};
  const lines = String(person.note || '').split('\n'), i = lines.lastIndexOf(u.line);
  if (i < 0) return {reason: 'changed'};
  lines.splice(i, 1); person.note = lines.join('\n');
  if ((person.date || '') === u.set) {
    const left = owed(person).map(p => p.due).filter(Boolean).sort()[0] || '';
    person.date = u.made ? left : [u.was, left].filter(Boolean).sort()[0] || '';
  }
  if (u.made && !person.note.trim() && !person.email && !person.project && !person.date) people.splice(at, 1);
  return {ok: true};
}

function undo(change, data) {
  if (change.status !== 'accepted' || !change.undo) return {reason: 'decided'};
  if (change.type === 'followup') {
    const result = unowe(change, data.people || []);
    if (result.ok) { delete change.undo; delete change.decidedAt; change.ref = null; change.status = 'undone'; }
    return result;
  }
  const kind = KINDS[change.type], list = kind.list(data), index = list.findIndex(x => x.id === change.ref), item = list[index];
  if (change.op === 'remove') {
    if (!item) list.splice(Math.min(change.undo.index, list.length), 0, change.undo.item);
  } else if (!item) return {reason: 'gone'};
  else if (change.op === 'create' ? !untouched(change.undo.made, item) : !matches(kind, item, change.after)) return {reason: 'changed'};
  else if (change.op === 'create') {
    if (change.type === 'project' && data.tasks.some(t => t.projectId === change.ref)) return {reason: 'used'};
    list.splice(index, 1);
    change.itemId = change.ref; change.ref = null;
  } else {
    Object.assign(item, change.undo.keep);
    for (const key of change.undo.absent || []) delete item[key];
    const extra = change.undo.next ? list.findIndex(x => x.id === change.undo.next && x.status !== 'done') : -1;
    if (extra >= 0) list.splice(extra, 1);
  }
  delete change.undo; delete change.decidedAt;
  change.status = 'undone';
  return {ok: true};
}

const skip = change => { if (change.status === 'pending' || change.status === 'stale') change.status = 'skipped'; };

/* Puts a skipped, undone or out-of-date change back up for a decision, compared with what is there now. */
function reopen(change, data) {
  if (!['skipped', 'undone', 'stale'].includes(change.status)) return {reason: 'decided'};
  if (change.op === 'create') { change.ref = null; change.status = 'pending'; return {ok: true}; }
  const kind = KINDS[change.type], item = kind.list(data).find(x => x.id === change.ref);
  if (!item) return {reason: 'gone'};
  const keys = Object.keys(change.op === 'remove' ? change.before : change.after);
  const before = Object.fromEntries(keys.map(k => [k, read(kind, item, k)]));
  if (change.op === 'update' && keys.every(k => before[k] === change.after[k])) return {reason: 'same'};
  change.before = before; change.status = 'pending'; change.title = line(read(kind, item, 'title'), 300);
  return {ok: true};
}

const api = {owed, KINDS, check, edit, accept, undo, skip, reopen, tidy};
root.AeroChanges = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
