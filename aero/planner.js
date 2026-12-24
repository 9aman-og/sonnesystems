/* Aero's built-in planner.
   Reads a plain request and a copy of the workspace, and answers with text,
   proposed changes or one short question. It never writes anything: the
   interface shows each change and applies it only after the person accepts.
   No network, no model, no account. Runs in the browser and in Node tests. */
(function (root) {
'use strict';
if (root.AeroPlanner) return;   // the page and the app may both ask for this file

/* Lyfe's own date reader, so the add field and Aero read the same words the same way. */
const When = () => root.LyfeWhen || (typeof require !== 'undefined' && typeof window === 'undefined' ? require('../lyfe/when.js') : null);
const DAY = 86400000;
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const plusDays = (s, n) => { const d = fromIso(s); d.setDate(d.getDate() + n); return iso(d); };
const clean = (s, max = 200) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
const capital = s => s.charAt(0).toUpperCase() + s.slice(1);
const titled = s => capital(clean(s).replace(/^["“'‘]+|["”'’]+$/g, '').replace(/[.!,;:]+$/, '').trim());
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && iso(fromIso(s)) === s;

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUMBERS = {a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10};
const dayName = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const monthName = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const count = '(?:\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten)';
const toCount = s => NUMBERS[s] || Number(s);

/* ---------- reading dates and times ---------- */

const DATE = [
  '(?:the )?day after tomorrow', 'today', 'tonight', 'tomorrow', 'tmrw', 'tmr',
  `(?:this |next |coming )?${dayName}`, '(?:this |the |next )?weekend', 'next week', 'next month',
  `in ${count} (?:days?|weeks?|months?)`, `${count} (?:days?|weeks?) from now`,
  '\\d{4}-\\d{2}-\\d{2}',
  `(?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${monthName}(?:,? \\d{4})?`,
  `${monthName} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?`,
  '\\d{1,2}[/.]\\d{1,2}(?:[/.]\\d{4})?', 'the \\d{1,2}(?:st|nd|rd|th)'
].join('|');
const TIME = '(?:at |@ ?|by )?(?:\\d{1,2}:\\d{2} ?(?:[ap]\\.?m\\.?)?|\\d{1,2} ?[ap]\\.?m\\.?)|(?:at |@ ?)\\d{1,2}(?: ?o\'?clock)?|(?:at )?(?:noon|midday)';
const PART = "(?:in the |this )?(?:morning|afternoon|evening)|at night";
const JOIN = '(?:by |on |for |due(?: on| by)? |before |until |from )?';
const whole = source => new RegExp('^(?:' + source + ')$', 'i');
const lastBit = source => new RegExp('(?:^|[\\s,]+)(' + source + ')$', 'i');
const WHEN_BITS = [lastBit(TIME), lastBit(PART), lastBit(JOIN + '(?:' + DATE + ')')];

function readDate(raw, today) {
  const s = raw.toLowerCase().replace(/^(?:by|on|for|due on|due by|due|before|until|from)\s+/, '').trim();
  const base = fromIso(today);
  let m;
  if (s === 'today' || s === 'tonight') return {date: today};
  if (/^(?:tomorrow|tmrw|tmr)$/.test(s)) return {date: plusDays(today, 1)};
  if (/day after tomorrow$/.test(s)) return {date: plusDays(today, 2)};
  if ((m = s.match(new RegExp(`^(this |next |coming )?(${dayName})$`)))) {
    const target = DAYS.findIndex(d => d.startsWith(m[2].slice(0, 3)));
    let ahead = (target - base.getDay() + 7) % 7 || 7;
    if (m[1] === 'next ') {
      const toMonday = (8 - base.getDay()) % 7 || 7;
      ahead = toMonday + (target + 6) % 7;
    }
    return {date: plusDays(today, ahead)};
  }
  if (/weekend$/.test(s)) {
    const toSaturday = (6 - base.getDay() + 7) % 7 || (base.getDay() === 6 ? 0 : 7);
    return {date: plusDays(today, toSaturday + (/^next/.test(s) ? 7 : 0))};
  }
  if (s === 'next week') return {date: plusDays(today, (8 - base.getDay()) % 7 || 7)};
  if (s === 'next month') return {date: iso(new Date(base.getFullYear(), base.getMonth() + 1, 1, 12))};
  if ((m = s.match(new RegExp(`^(?:in )?(${count}) (day|week|month)s?(?: from now)?$`)))) {
    const n = toCount(m[1]);
    if (m[2] === 'month') {
      const d = new Date(base.getFullYear(), base.getMonth() + n, 1, 12);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(base.getDate(), last));
      return {date: iso(d)};
    }
    return {date: plusDays(today, n * (m[2] === 'week' ? 7 : 1))};
  }
  if (/^\d{4}-/.test(s)) return isDate(s) ? {date: s} : {bad: raw};
  const monthOf = word => MONTHS.findIndex(x => x.startsWith(word.slice(0, 3)));
  const settle = (day, month, year) => {
    const make = y => { const d = new Date(y, month, day, 12); return d.getMonth() === month && d.getDate() === day ? iso(d) : null; };
    if (year) return make(Number(year)) ? {date: make(Number(year))} : {bad: raw};
    const now = make(base.getFullYear()), later = make(base.getFullYear() + 1);
    if (now && now >= today) return {date: now};
    return later ? {date: later} : {bad: raw};
  };
  if ((m = s.match(new RegExp(`^(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${monthName})(?:,? (\\d{4}))?$`)))) return settle(+m[1], monthOf(m[2]), m[3]);
  if ((m = s.match(new RegExp(`^(${monthName}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`)))) return settle(+m[2], monthOf(m[1]), m[3]);
  if ((m = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?$/))) {
    const a = +m[1], b = +m[2];
    if (a > 12 && b > 12 || !a || !b) return {bad: raw};
    if (a > 12 || a === b) return settle(a, b - 1, m[3]);
    if (b > 12) return settle(b, a - 1, m[3]);
    const first = settle(a, b - 1, m[3]), second = settle(b, a - 1, m[3]);
    return {either: [first.date, second.date]};
  }
  if ((m = s.match(/^the (\d{1,2})/))) {
    for (let i = 0; i < 13; i++) {
      const d = new Date(base.getFullYear(), base.getMonth() + i, +m[1], 12);
      if (d.getDate() === +m[1] && iso(d) >= today) return {date: iso(d)};
    }
    return {bad: raw};
  }
  return null;
}

function readTime(raw) {
  const s = raw.toLowerCase().replace(/^(?:at|@|by)\s*/, '').replace(/\s*o'?clock$/, '').replace(/\./g, '').trim();
  if (s === 'noon' || s === 'midday') return {time: '12:00'};
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m)?$/);
  if (!m) return null;
  let hour = +m[1];
  const minute = +(m[2] || 0);
  if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return {bad: raw};
  if (m[3]) hour = hour % 12 + (m[3] === 'pm' ? 12 : 0);
  else if (!m[2] && hour >= 1 && hour <= 12) return {either: [`${pad(hour % 12)}:00`, `${pad(hour % 12 + 12)}:00`]};
  return {time: `${pad(hour)}:${pad(minute)}`};
}

/* Takes date and time words off the end of a sentence and returns what is left. */
function takeWhen(text, today) {
  let rest = clean(text, 400).replace(/[.!?]+$/, '');
  const when = {date: null, time: null};
  let part = '';
  for (let pass = 0; pass < 4; pass++) {
    let found = false;
    for (const [i, pattern] of WHEN_BITS.entries()) {
      const m = rest.match(pattern);
      if (!m) continue;
      const kind = i === 0 ? 'time' : i === 1 ? 'part' : 'date';
      if (kind === 'time' && (when.time || when.eitherTime) || kind === 'part' && part || kind === 'date' && (when.date || when.eitherDate)) continue;
      const got = kind === 'part' ? {} : kind === 'time' ? readTime(m[1]) : readDate(m[1], today);
      if (!got) continue;
      if (got.bad) when.bad = got.bad;
      if (kind === 'part') part = m[1].toLowerCase();
      if (kind === 'time') { when.time = got.time || null; when.eitherTime = got.either; }
      if (kind === 'date') { when.date = got.date || null; when.eitherDate = got.either; if (/tonight/i.test(m[1])) part ||= 'evening'; }
      rest = rest.slice(0, m.index).replace(/[\s,]+$/, '').replace(/\s+(?:by|on|for|due|at)$/i, '');
      found = true;
      break;
    }
    if (!found) break;
  }
  if (part && when.eitherTime) {
    when.time = when.eitherTime[/morning/.test(part) ? 0 : 1];
    delete when.eitherTime;
  }
  if (part && !when.date && !when.eitherDate) when.date = today;
  if (part) when.part = /morning/.test(part) ? 'morning' : /afternoon/.test(part) ? 'afternoon' : 'evening';
  when.found = !!(when.date || when.time || when.eitherDate || when.eitherTime || when.bad);
  return {rest, when};
}

/* ---------- writing dates ---------- */

function dayLabel(date, today) {
  if (!date) return 'No date';
  const d = fromIso(date);
  const text = d.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() === fromIso(today).getFullYear() ? {} : {year: 'numeric'})}).replace(',', '');
  return date === today ? `Today, ${text}` : date === plusDays(today, 1) ? `Tomorrow, ${text}` : text;
}
const whenLabel = (date, time, today) => dayLabel(date, today) + (date && time ? ` at ${time}` : '');

/* ---------- finding what the person means ---------- */

const SMALL = new Set(['the', 'a', 'an', 'my', 'to', 'task', 'tasks', 'for', 'of', 'and', 'with', 'about', 'on', 'in', 'that', 'this', 'one']);
const words = s => (String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !SMALL.has(w));
function findTasks(query, tasks) {
  const plain = clean(query).toLowerCase().replace(/^(?:the|my)\s+/, '').replace(/\s+task$/, '').replace(/["“”]/g, '');
  const open = tasks.filter(t => t.status !== 'done');
  const same = open.filter(t => clean(t.title).toLowerCase() === plain);
  if (same.length) return {sure: same, near: []};
  const q = words(plain);
  if (!q.length) return {sure: [], near: []};
  const scored = open.map(t => {
    const own = words(t.title);
    const hits = q.filter(w => own.some(o => o === w || w.length > 3 && o.startsWith(w) || o.length > 3 && w.startsWith(o))).length;
    return {t, hits};
  });
  return {sure: scored.filter(x => x.hits === q.length).map(x => x.t),
    near: scored.filter(x => x.hits && x.hits < q.length).sort((a, b) => b.hits - a.hits).map(x => x.t).slice(0, 3)};
}
const RANK = {High: 0, Medium: 1, Low: 2};
const byUse = (a, b) => (a.due || '9').localeCompare(b.due || '9') || (a.dueTime || '99').localeCompare(b.dueTime || '99')
  || (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1) || (a.createdAt || 0) - (b.createdAt || 0);

/* ---------- building changes ---------- */

const create = (type, after, why) => ({op: 'create', type, ref: null, before: null, after, why: why || ''});
function update(task, fields, why) {
  const before = {}, after = {};
  for (const [key, value] of Object.entries(fields)) {
    const now = task[key] || (key === 'priority' ? 'Medium' : '');
    if (now !== (value || '')) { before[key] = now; after[key] = value || ''; }
  }
  return Object.keys(after).length ? {op: 'update', type: 'task', ref: task.id, title: task.title, before, after, why: why || ''} : null;
}
const removal = (type, item, before, why) => ({op: 'remove', type, ref: item.id, title: before.title, before, after: null, why: why || ''});

const say = (text, changes) => ({text, changes: (changes || []).filter(Boolean), question: null});
const ask = (text, options, waiting) => ({text, changes: [], question: {options: options || [], waiting: waiting || null}});
const option = (label, intent) => ({label, intent});

/* ---------- acting on an intent ---------- */

function run(intent, env) {
  const {today, now, tasks} = env;
  const clock = new Date(now);
  const nowTime = `${pad(clock.getHours())}:${pad(clock.getMinutes())}`;
  const again = extra => ({...intent, ...extra});
  const when = intent.when || {};
  const needsTasks = ['move', 'done', 'delete', 'rename', 'priority', 'moveMany', 'plan', 'due', 'slipping'].includes(intent.type);
  if (needsTasks && !env.canReadTasks) {
    return {...say('I can’t see your tasks. They are switched off in Sources.'), action: 'sources'};
  }

  if (when.bad) return ask(`I can’t place “${clean(when.bad, 40)}” on the calendar. Which date or time did you mean?`, [], {expects: 'when', intent: again({when: {}})});
  if (when.eitherDate) return ask('Which date did you mean?', when.eitherDate.filter(Boolean).map(date => option(dayLabel(date, today), again({when: {...when, date, eitherDate: undefined}}))), {expects: 'when', intent: again({when: {...when, eitherDate: undefined}})});
  if (when.eitherTime) return ask(`Morning or afternoon?`, when.eitherTime.map(time => option(time, again({when: {...when, time, eitherTime: undefined}}))), {expects: 'when', intent: again({when: {...when, eitherTime: undefined}})});

  if (intent.type === 'add' || intent.type === 'remind') {
    if (!intent.title) return ask(intent.type === 'remind' ? 'What should I remind you about?' : 'What is the task?', [], {expects: 'title', intent});
    let {date, time} = when;
    if (intent.type === 'remind' && !time) {
      const times = when.part === 'afternoon' ? ['13:00', '15:00', '17:00'] : when.part === 'evening' ? ['18:00', '19:00', '20:00'] : ['09:00', '12:00', '17:00'];
      const day = date || today;
      const slots = times.filter(t => day > today || t > nowTime).map(t => [day, t]);
      if (!slots.length || !date && slots.length < 3) slots.push([plusDays(day, 1), times[0]]);
      return ask(date ? 'What time?' : 'When should I remind you?', slots.map(([d, t]) => option(`${dayLabel(d, today).replace(/,.*/, '')} at ${t}`, again({when: {date: d, time: t}}))),
        {expects: 'when', intent: again({when: {date: date || null}})});
    }
    if (time && !date) date = today;
    if (time && date === today && time <= nowTime && !intent.late) {
      return ask(`${time} today has already passed. When then?`, [
        option(`Tomorrow at ${time}`, again({when: {date: plusDays(today, 1), time}})),
        ...(intent.type === 'add' ? [option('Today, no time', again({when: {date: today, time: null}}))] : [])
      ], {expects: 'when', intent: again({when: {}})});
    }
    const title = titled(intent.title);
    if (!title) return ask('What is the task?', [], {expects: 'title', intent: again({title: ''})});
    if (env.canReadTasks && !intent.twice) {
      const twin = tasks.find(t => t.status !== 'done' && clean(t.title).toLowerCase() === title.toLowerCase());
      if (twin) {
        const options = [option('Add another', again({twice: true}))];
        if (date && (twin.due !== date || (time && twin.dueTime !== time))) options.unshift(option(`Move it to ${whenLabel(date, time, today)}`, {type: 'move', id: twin.id, when: {date, time}}));
        return ask(`You already have “${twin.title}” (${whenLabel(twin.due, twin.dueTime, today)}). What should I do?`, options, null);
      }
    }
    const after = {title, due: date || '', dueTime: date && time ? time : ''};
    if (intent.priority) after.priority = intent.priority;
    if (intent.type === 'remind') after.important = true;
    if (intent.rule && date) after.repeat = intent.rule;
    if (intent.end && time) after.endTime = intent.end;
    if (intent.event || intent.end) after.kind = 'event';
    if (after.kind === 'event' && !date) return ask('Which day is it?', quickDays(today).map(d => option(dayLabel(d, today), again({when: {date: d, time: time || null}}))), {expects: 'when', intent: again({when: {}})});
    const repeat = intent.repeat ? ' I can only add it once.' : '';
    const lead = intent.external ? 'Aero cannot do this outside Lyfe, but it can put it on your list.' : intent.type === 'remind'
      ? 'Here is the reminder. It rings only while Lyfe or Aero is open.' : after.kind === 'event' ? 'Here is the event.' : 'Here is the task.';
    return say(lead + repeat, [create('task', after)]);
  }

  if (intent.type === 'addMany') {
    const changes = [], skipped = [];
    for (const item of intent.items.slice(0, 20)) {
      const {rest, when: own} = takeWhen(item, today);
      const title = titled(rest);
      if (!title) continue;
      if (env.canReadTasks && tasks.some(t => t.status !== 'done' && clean(t.title).toLowerCase() === title.toLowerCase())) { skipped.push(title); continue; }
      const clock = own.time && !own.date && !intent.date ? own.time > nowTime ? today : plusDays(today, 1) : '';
      const date = own.date || intent.date || clock;
      changes.push(create('task', {title, due: date, dueTime: date && own.time ? own.time : ''}));
    }
    if (!changes.length) return say(skipped.length ? 'Those are already on your list.' : 'I did not find a task in that. Try one task on each line.');
    return say(`Here ${changes.length === 1 ? 'is the task' : `are ${changes.length} tasks`}.` + (skipped.length ? ` Already on your list: ${skipped.join(', ')}.` : ''), changes);
  }

  if (['move', 'done', 'delete', 'rename', 'priority'].includes(intent.type)) {
    let task = intent.id && tasks.find(t => t.id === intent.id && t.status !== 'done');
    if (!task) {
      const verb = {move: 'move', done: 'mark as done', delete: 'delete', rename: 'rename', priority: 'change'}[intent.type];
      const open = tasks.filter(t => t.status !== 'done').sort(byUse);
      if (!open.length) return say('You have no open tasks yet. Try “Add a task to call the bank on Friday”.');
      const pointer = !intent.query || /^(?:it|that|this|that one|this one|that task|this task)$/i.test(intent.query);
      const match = pointer ? {sure: env.focus ? tasks.filter(t => t.id === env.focus && t.status !== 'done') : [], near: open.slice(0, 4)} : findTasks(intent.query, tasks);
      if (match.sure.length === 1) task = match.sure[0];
      else {
        const list = (match.sure.length ? match.sure : match.near).slice(0, 4);
        const text = match.sure.length ? `${match.sure.length} tasks match. Which one?` : pointer ? `Which task should I ${verb}?` : `I can’t find an open task called “${clean(intent.query, 80)}”.${list.length ? ' Did you mean one of these?' : ' Check the name, or open Tasks to see your list.'}`;
        return ask(text, list.map(t => option(`${t.title} (${whenLabel(t.due, t.dueTime, today)})`, again({id: t.id}))), list.length || pointer ? {expects: 'task', intent: again({id: null, query: ''})} : null);
      }
    }
    const named = again({id: task.id});
    if (intent.type === 'done') return say('Ready to tick off.', [update(task, {status: 'done'})]);
    if (intent.type === 'delete') return say('This removes the task. You can undo it afterwards.', [removal('task', task, {title: task.title, due: task.due || '', dueTime: task.dueTime || ''})]);
    if (intent.type === 'rename') {
      if (!intent.title) return ask('What should it be called?', [], {expects: 'title', intent: named});
      const change = update(task, {title: titled(intent.title)});
      return change ? say('Here is the new name.', [change]) : say('It already has that name.');
    }
    if (intent.type === 'priority') {
      const change = update(task, {priority: intent.priority});
      return change ? say('Here is the change.', [change]) : say(`“${task.title}” is already ${intent.priority.toLowerCase()} priority.`);
    }
    let {date, time} = when;
    if (intent.shift) {
      if (!task.due) return ask(`“${task.title}” has no date yet. When should it be?`, quickDays(today).map(d => option(dayLabel(d, today), {type: 'move', id: task.id, when: {date: d}})), {expects: 'when', intent: {type: 'move', id: task.id}});
      date = plusDays(task.due < today ? today : task.due, intent.shift);
    }
    if (intent.clear) {
      const change = update(task, {due: '', dueTime: ''});
      return change ? say('Here is the task without a date.', [change]) : say(`“${task.title}” has no date.`);
    }
    if (!date && !time) return ask(`When should “${task.title}” be?`, quickDays(today).map(d => option(dayLabel(d, today), {...named, when: {date: d}})), {expects: 'when', intent: named});
    const day = date || (task.due && task.due >= today ? task.due : today);
    const at = time || task.dueTime || '';
    if (time && day === today && time <= nowTime) return ask(`${time} today has already passed. When then?`, [option(`Tomorrow at ${time}`, {...named, when: {date: plusDays(today, 1), time}})], {expects: 'when', intent: named});
    const change = update(task, {due: day, dueTime: at});
    return change ? say('Here is the move.', [change]) : say(`“${task.title}” is already set for ${whenLabel(day, at, today)}.`);
  }

  if (intent.type === 'moveMany') {
    const list = tasks.filter(t => t.status !== 'done' && t.kind !== 'event' && t.due && (intent.from === 'overdue' ? t.due < today : t.due === intent.from)).sort(byUse);
    const label = intent.from === 'overdue' ? 'overdue' : `due ${dayLabel(intent.from, today).toLowerCase()}`;
    if (!list.length) return say(`Nothing is ${label}.`);
    if (!when.date) return ask(`Move ${list.length === 1 ? 'it' : `all ${list.length}`} to which day?`, quickDays(today).map(d => option(dayLabel(d, today), again({when: {date: d}}))), {expects: 'when', intent});
    return say(`${list.length === 1 ? 'One task is' : `${list.length} tasks are`} ${label}. You can accept or skip each one.`, list.slice(0, 40).map(t => update(t, {due: when.date})));
  }

  if (intent.type === 'plan') return plan(intent.date || today, env, nowTime);
  if (intent.type === 'due') return dueList(intent, env);
  if (intent.type === 'slipping' || intent.type === 'owed') return slipping(intent.type, env);

  if (intent.type === 'findNotes') {
    if (!env.canReadLibrary) return {...say('I can’t see your notes. They are switched off in Sources.'), action: 'sources'};
    const q = words(intent.query);
    const hits = env.notes.map(n => {
      const title = words(n.title), body = words(n.body);
      return {n, score: q.filter(w => title.includes(w)).length * 3 + q.filter(w => body.includes(w)).length};
    }).filter(x => x.score && q.length).sort((a, b) => b.score - a.score || (b.n.updatedAt || 0) - (a.n.updatedAt || 0)).slice(0, 4);
    if (!hits.length) return say(env.notes.length ? `None of your notes mention “${clean(intent.query, 80)}”.` : 'You have no notes yet.');
    return say(hits.map(({n}) => {
      const body = clean(n.body, 4000), at = Math.max(0, ...q.map(w => body.toLowerCase().indexOf(w)));
      const start = Math.max(0, at - 50);
      return `- **${clean(n.title, 90) || 'Untitled'}**${body ? `: ${start ? '...' : ''}${body.slice(start, start + 150)}${body.length > start + 150 ? '...' : ''}` : ''}`;
    }).join('\n'));
  }
  if (intent.type === 'note') {
    if (!intent.body) return ask('What should the note say?', [], {expects: 'body', intent});
    const body = String(intent.body).trim().slice(0, 16000);
    const line = clean(body.split('\n')[0], 400);
    return say('Here is the note.', [create('note', {title: titled(line.length > 60 ? line.slice(0, 60).replace(/\s+\S*$/, '') : line), body})]);
  }
  if (intent.type === 'remember') {
    const claim = clean(intent.claim, 800);
    if (!claim) return ask('What should I remember?', [], {expects: 'claim', intent});
    if (env.memories.some(m => clean(m.claim, 800).toLowerCase() === claim.toLowerCase())) return say('I already remember that.');
    return say('I will keep this only if you accept it. You can remove it in Memory at any time.', [create('memory', {title: capital(claim)})]);
  }
  if (intent.type === 'forget' || intent.type === 'recall') {
    const q = words(intent.query);
    const hits = env.memories.filter(m => !q.length || q.some(w => words(m.claim).includes(w)));
    if (intent.type === 'recall') return say(hits.length ? hits.slice(0, 8).map(m => `- ${clean(m.claim, 300)}`).join('\n') : env.memories.length ? 'I have no memory about that.' : 'I have no saved memories. Say “Remember that...” to add one.');
    const exact = q.length ? env.memories.filter(m => q.every(w => words(m.claim).includes(w))) : [];
    if (!exact.length) return say(q.length ? 'I have no memory that matches.' : 'Tell me which memory to remove, for example “Forget that I work late on Fridays”.');
    return say(exact.length === 1 ? 'Here is what I would forget.' : `${exact.length} memories match. Accept only the ones to forget.`, exact.slice(0, 10).map(m => removal('memory', m, {title: clean(m.claim, 800)})));
  }
  if (intent.type === 'log') return say('Here is the work log entry.', [create('log', {title: titled(intent.title) || 'Work', hours: intent.hours, date: today})]);
  if (intent.type === 'goal') return say('Here is the goal.', [create('goal', {title: titled(intent.title)})]);
  if (intent.type === 'project') return say('Here is the project.', [create('project', {title: titled(intent.title)})]);
  if (intent.type === 'keep') return say('Left as it is.');
  return null;
}

function quickDays(today) {
  const monday = plusDays(today, (8 - fromIso(today).getDay()) % 7 || 7);
  return [...new Set([plusDays(today, 1), plusDays(today, 2), monday])];
}

const line = (t, today) => `- ${t.dueTime ? `${t.dueTime}${t.endTime ? ` to ${t.endTime}` : ''} ` : ''}${t.title}${t.due && t.due < today ? ` (${dayLabel(t.due, today)}, overdue)` : ''}${t.priority === 'High' ? ' (high priority)' : ''}`;

function plan(day, env, nowTime) {
  const {tasks, today} = env;
  const isToday = day === today;
  const open = tasks.filter(t => t.status !== 'done');
  const label = isToday ? 'today' : day === plusDays(today, 1) ? 'tomorrow' : dayLabel(day, today);
  if (!open.length) return ask(`Your list is empty. What do you need to get done ${label}? Separate tasks with commas.`, [], {expects: 'tasks', intent: {type: 'addMany', date: day}});
  const event = t => t.kind === 'event';
  const set = open.filter(t => t.due === day).sort((a, b) => (a.dueTime || '99').localeCompare(b.dueTime || '99') || (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1));
  const late = isToday ? open.filter(t => t.due && t.due < today).sort(byUse) : [];
  const loose = open.filter(t => !t.due && !event(t)).sort(byUse);
  const changes = [];
  for (const t of late.slice(0, 12)) {
    const days = Math.round((fromIso(today) - fromIso(t.due)) / DAY);
    changes.push(update(t, {due: today, dueTime: t.dueTime && t.dueTime <= nowTime ? '' : t.dueTime}, `${days} day${days === 1 ? '' : 's'} overdue`));
  }
  const total = set.filter(t => !event(t)).length + changes.length;
  const room = Math.max(0, 3 - total);
  for (const t of loose.slice(0, room)) changes.push(update(t, {due: day}, 'Has no date yet'));
  if (total > 7) {
    for (const t of set.filter(t => t.priority === 'Low' && !t.dueTime && !event(t)).slice(0, total - 7)) changes.push(update(t, {due: plusDays(day, 1)}, `Low priority, and ${label} already has ${total} tasks`));
  }
  const parts = [];
  if (set.length) parts.push(`**${capital(label)}**\n${set.slice(0, 10).map(t => line(t, today)).join('\n')}${set.length > 10 ? `\n- and ${set.length - 10} more` : ''}`);
  else parts.push(`Nothing is set for ${label} yet.`);
  if (changes.length) parts.push(changes.length === 1 ? 'I suggest one change.' : `I suggest ${changes.length} changes. Take the ones you want.`);
  else if (set.length) parts.push(set.length === 1 ? 'That is the whole list.' : 'Start at the top. Nothing needs to move.');
  else {
    const next = open.filter(t => t.due > day).sort(byUse)[0];
    if (next) parts.push(`Next up is “${next.title}”, ${whenLabel(next.due, next.dueTime, today)}.`);
  }
  return say(parts.join('\n\n'), changes);
}

/* What people owe, read from the lines Aero adds to a contact's note. Marking a
   follow-up done in Contacts clears its date, so lines with no live date are left out. */
const OWES = /^Owes: (.+?)(?: \(due (\d{1,2} [A-Z][a-z]{2} \d{4})\))?$/;
function owing(env) {
  const out = [];
  for (const p of env.people) {
    const lines = String(p.note || '').split('\n').map(l => l.match(OWES)).filter(Boolean);
    for (const m of lines) if (!m[2] || p.date) out.push({name: p.name, title: m[1], due: m[2] ? (readDate(m[2], env.today) || {}).date || '' : ''});
    if (p.date && !lines.some(m => m[2])) out.push({name: p.name, title: 'follow up', due: p.date});
  }
  return out.sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
}
function slipping(type, env) {
  const {today} = env, days = d => Math.round((fromIso(today) - fromIso(d)) / DAY);
  const ago = d => `${days(d)} day${days(d) === 1 ? '' : 's'} late`;
  const all = owing(env), hidden = env.canReadPeople ? '' : '\n\nPeople are switched off in Sources, so I can’t see what others owe you.';
  if (type === 'owed') return say((all.length ? all.slice(0, 20).map(o => `- **${o.name}**: ${o.title}${o.due ? ` (${dayLabel(o.due, today)}${o.due < today ? `, ${ago(o.due)}` : ''})` : ' (no date)'}`).join('\n') : 'Nobody owes you anything that I can see.') + hidden);
  const mine = env.tasks.filter(t => t.status !== 'done' && t.due && t.due < today).sort(byUse), theirs = all.filter(o => o.due && o.due < today);
  const parts = [];
  if (mine.length) parts.push(`**You**\n${mine.slice(0, 12).map(t => `- ${t.title} (${ago(t.due)})`).join('\n')}${mine.length > 12 ? `\n- and ${mine.length - 12} more` : ''}`);
  if (theirs.length) parts.push(`**Others**\n${theirs.slice(0, 12).map(o => `- ${o.name}: ${o.title} (${ago(o.due)})`).join('\n')}`);
  if (!parts.length) {
    const soon = env.tasks.filter(t => t.status !== 'done' && t.due >= today && t.due <= plusDays(today, 6)).length + all.filter(o => o.due >= today && o.due <= plusDays(today, 6)).length;
    parts.push(`Nothing is late.${soon ? ` ${soon} thing${soon === 1 ? ' is' : 's are'} due in the next 7 days.` : ''}`);
  }
  const result = say(parts.join('\n\n') + hidden);
  if (mine.length) result.question = {options: [option('Move mine to another day', {type: 'moveMany', from: 'overdue', when: {}})], waiting: null};
  return result;
}

function dueList(intent, env) {
  const {tasks, today} = env;
  const open = tasks.filter(t => t.status !== 'done').sort(byUse);
  if (!open.length) return say('You have no open tasks.');
  const until = intent.range === 'week' ? plusDays(today, 6) : intent.date || today;
  const from = intent.range === 'week' ? today : intent.date || today;
  const late = open.filter(t => t.due && t.due < today);
  if (intent.range === 'overdue') return say(late.length ? late.slice(0, 12).map(t => line(t, today)).join('\n') : 'Nothing is overdue.');
  if (intent.range === 'all') return say(`${open.length} open task${open.length === 1 ? '' : 's'}:\n` + open.slice(0, 12).map(t => `- ${t.title} (${whenLabel(t.due, t.dueTime, today)})`).join('\n') + (open.length > 12 ? `\n- and ${open.length - 12} more in Tasks` : ''));
  const list = open.filter(t => t.due >= from && t.due <= until);
  const label = intent.range === 'week' ? 'in the next 7 days' : from === today ? 'today' : `on ${dayLabel(from, today)}`;
  const parts = [list.length ? list.slice(0, 12).map(t => intent.range === 'week' ? `- ${t.title} (${whenLabel(t.due, t.dueTime, today)})` : line(t, today)).join('\n') : `Nothing is due ${label}.`];
  if (late.length && from === today) parts.push(`${late.length} overdue: ${late.slice(0, 4).map(t => t.title).join(', ')}${late.length > 4 ? ' and more' : ''}. Say “Plan my day” to sort ${late.length === 1 ? 'it' : 'them'} out.`);
  return say(parts.join('\n\n'));
}

/* ---------- from words to an intent ---------- */

const POLITE = /^(?:(?:hey|hi|hello|ok|okay)[\s,!]+)?(?:aero[\s,!:]+)?(?:(?:please|pls)\s+)?(?:(?:can|could|will|would)\s+you\s+(?:please\s+)?)?(?:(?:please|pls)\s+)?/i;
const splitList = s => {
  const lines = String(s).split(/\n|;/).map(x => x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  if (lines.length > 1) return lines;
  const one = lines[0] || '';
  const byComma = one.split(/\s*,\s*(?:and\s+)?/).filter(Boolean);
  if (byComma.length < 2) return [one].filter(Boolean);
  const tail = byComma.pop().split(/\s+and\s+/);
  return byComma.concat(tail).map(x => x.replace(/^and\s+/, '')).filter(Boolean);
};

function takePriority(s) {
  let priority = null;
  const rest = s.replace(/[\s,]*\(?\b(?:(high|medium|low)[ -]priority|priority[ :]+(high|medium|low)|(urgent|asap))\)?(?=[\s,.!]*(?:$|\bby\b|\bon\b|\bat\b|\btoday\b|\btomorrow\b))/i, (all, a, b, c) => { priority = c ? 'High' : capital((a || b).toLowerCase()); return ''; });
  return {rest, priority};
}

/* A date in the middle of a sentence counts only when it is clearly meant as a date. */
function takeMiddle(s, today) {
  const m = s.match(new RegExp(`^(.+?)\\s+((?:today|tomorrow|(?:on|by|this)\\s+${dayName})(?:\\s+(?:${TIME}))?)\\s+(?!and\\b|or\\b)(.+)$`, 'i'));
  if (!m || /['’]s?$/.test(m[2])) return null;
  const inner = takeWhen(m[2], today);
  return inner.rest || !inner.when.found ? null : {rest: `${m[1]} ${m[3]}`, when: inner.when};
}

function addIntent(raw, env, extra) {
  let text = raw.trim();
  let repeat = false;
  text = text.replace(/[\s,]+(?:every|each) (?:day|morning|evening|night|week|month|weekday|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b(?=[\s.!]*(?:$|at\b))/i, all => {
    repeat = true;
    const day = all.match(/(?:mon|tues|wednes|thurs|fri|satur|sun)day/i);
    return day ? ` on ${day[0]}` : '';
  });
  const p = takePriority(text);
  const lead = p.rest.match(new RegExp(`^(?:for|on|by)\\s+((?:${DATE})(?:\\s+(?:${TIME}))?)\\s*(?:to|:|,)\\s*(.+)$`, 'i'));
  let {rest, when} = lead ? {rest: lead[2], when: takeWhen(lead[1], env.today).when} : takeWhen(p.rest, env.today);
  if (!when.found) { const middle = takeMiddle(rest, env.today); if (middle) ({rest, when} = middle); }
  return {type: 'add', title: rest.replace(/^to\s+/i, ''), when, priority: p.priority, repeat, ...extra};
}

/* The same through Lyfe's reader, which also knows repeats, end times and parts of the day. */
function readAdd(raw, env, extra) {
  const W = When();
  if (!W) return addIntent(raw, env, extra);
  const p = takePriority(raw.trim());
  const lead = p.rest.match(new RegExp(`^(?:for|on|by)\\s+((?:${DATE})(?:\\s+(?:${TIME}))?)\\s*(?:to|:|,)\\s*(.+)$`, 'i'));
  const clock = new Date(env.now), nowTime = `${pad(clock.getHours())}:${pad(clock.getMinutes())}`;
  const r = W.parse(clean(lead ? `${lead[2]} ${lead[1]}` : p.rest, 400).replace(/[.!]+$/, ''), {now: `${env.today}T${nowTime}`, order: env.order});
  if (r.bad) return {...addIntent(raw, env, extra), when: {bad: r.bad, found: true}};
  const when = {date: r.due || null, time: r.time || null, found: !!(r.due || r.time)};
  const choices = r.choices || [];
  if (choices.length > 1) {
    if (choices[0].kind === 'time') { when.time = null; when.eitherTime = choices.map(c => c.time).sort(); }
    else {
      const dates = choices.map(c => c.due).filter(d => !(r.time && d === env.today && r.time <= nowTime));
      if (dates.length > 1) { when.date = null; when.eitherDate = dates.sort(); } else when.date = dates[0] || r.due;
    }
  }
  return {type: 'add', title: r.title.replace(/^to\s+/i, ''), when, priority: p.priority, rule: r.repeat || null, end: r.end || '', ...extra};
}

function relative(s, now) {
  const m = s.match(new RegExp(`^in (?:(half an hour)|(${count}) ?(minutes?|mins?|hours?|hrs?)(?: and (${count}) ?(?:minutes?|mins?))?)$`, 'i'));
  if (!m) return null;
  const minutes = m[1] ? 30 : toCount(m[2].toLowerCase()) * (/^h/i.test(m[3]) ? 60 : 1) + (m[4] ? toCount(m[4].toLowerCase()) : 0);
  if (!minutes || minutes > 366 * 1440) return null;
  const at = new Date(Math.ceil((now + minutes * 60000) / 60000) * 60000);
  return {date: iso(at), time: `${pad(at.getHours())}:${pad(at.getMinutes())}`, found: true};
}

function parse(raw, env) {
  const full = String(raw).trim();
  const text = full.replace(POLITE, '').trim() || full;
  const flat = text.replace(/\s+/g, ' ').replace(/[?!.]+$/, '');
  const {today} = env;
  let m;

  if ((m = flat.match(/^(?:\/plan|(?:help me )?(?:plan|organi[sz]e|sort out|sort))(?: (?:my|the))?(?: (day|today|tomorrow|work|tasks|list))?(?: (?:for )?(today|tomorrow))?$/i))) {
    return {type: 'plan', date: /tomorrow/i.test(flat) ? plusDays(today, 1) : today};
  }
  if ((m = flat.match(new RegExp(`^(?:help me )?plan (?:for )?(?:my )?(${DATE})$`, 'i')))) {
    const got = readDate(m[1], today);
    if (got && got.date) return {type: 'plan', date: got.date};
  }
  if (/^(?:what(?:’s|'s| is) (?:slipping|late|behind)|(?:show )?(?:what is )?slipping|what am i (?:late|behind) on|what have i missed)$/i.test(flat)) return {type: 'slipping'};
  if (/^(?:who owes me(?: what| something| anything)?|what (?:do|are) (?:people|others|they) owe me|what am i waiting (?:for|on)|(?:show )?(?:my )?follow[- ]?ups)$/i.test(flat)) return {type: 'owed'};
  if (/^(?:what(?:’s|'s| is) overdue|(?:show )?(?:my )?overdue(?: tasks)?)$/i.test(flat)) return {type: 'due', range: 'overdue'};
  if (/^(?:what(?:’s|'s| is) (?:due|on|happening) (?:this week|in the next (?:7|seven) days)|(?:show )?(?:my )?week|what do i have this week)$/i.test(flat)) return {type: 'due', range: 'week'};
  if (/^(?:show|list|what are)(?: me)?(?: all)?(?: of)?(?: my)?(?: open)? tasks$/i.test(flat)) return {type: 'due', range: 'all'};
  if (/^(?:show )?(?:my )?(?:day|today|agenda)$/i.test(flat)) return {type: 'due', date: today};
  if ((m = flat.match(new RegExp(`^(?:what(?:’s|'s| is) (?:due|next|on|on my (?:list|plate|agenda|calendar)|the plan)|what do i (?:have|need) (?:to do|on)|what should i do(?: next| now)?|what am i doing)(?: (?:for )?(${DATE}))?$`, 'i')))) {
    const got = m[1] ? readDate(m[1], today) : null;
    return {type: 'due', date: got && got.date || today};
  }

  if ((m = flat.match(/^(?:add|put)\s+(.+?)\s+(?:to|on|in) (?:my|the) (?:list|to-?do list|tasks?(?: list)?)(?:\s+(.+))?$/i))) return readAdd(`${m[1]}${m[2] ? ` ${m[2]}` : ''}`, env);

  // Many tasks at once.
  if ((m = text.match(/^(?:add|create|new)\s+(?:these |some |my |the following )?tasks\b[\s:]*([\s\S]*)$/i))) {
    const items = splitList(m[1]);
    return items.length ? {type: 'addMany', items} : {type: 'add', title: ''};
  }
  if ((m = text.match(/^(?:\/task|add(?: (?:a |another )?(?:new )?(?:task|to-?do|to my list))|(?:create|make|new) (?:a )?(?:new )?(?:task|to-?do)|task|to-?do|i (?:need|have) to(?! (?:know|see|find out|ask))|i must|i(?:’|')?ve got to|don(?:’|')?t (?:let me )?forget to|remember to)\b\s*:?\s*([\s\S]*)$/i))) {
    const body = m[1].replace(/^(?:called|named)\s+/i, '').replace(/\s+(?:on|to) my (?:list|to-?do list|tasks)$/i, '').trim();
    if (body.includes('\n')) return {type: 'addMany', items: splitList(body)};
    return readAdd(body.replace(/^to$/i, ''), env);
  }
  if ((m = flat.match(/^(?:add|create|new)\s+(?:an? )?(?:new )?event\b\s*:?\s*(.*)$/i))) return readAdd(m[1].replace(/^(?:called|named|for)\s+/i, ''), env, {event: true});

  // Reminders.
  if ((m = flat.match(/^(?:set (?:a |an )?(?:reminder|alarm)|remind me|reminder|alarm)\b\s*:?\s*(.*)$/i))) {
    let body = m[1].replace(/^(?:for|about) /i, w => /^for/i.test(w) ? '' : '');
    const span = `(?:in (?:half an hour|${count} ?(?:minutes?|mins?|hours?|hrs?)(?: and ${count} ?(?:minutes?|mins?))?))`;
    let q = body.match(new RegExp(`^(${span})(?:\\s*(?:,|to|about|that)\\s*(.*))?$`, 'i'));
    if (!q) { const tail = body.match(new RegExp(`^(.*?)\\s+(${span})$`, 'i')); if (tail) q = [0, tail[2], tail[1]]; }
    if (q) {
      const when = relative(q[1], env.now);
      if (when) return {type: 'remind', title: clean((q[2] || '').replace(/^(?:to|about)(?:\s+|$)/i, '')), when};
    }
    const front = body.match(new RegExp(`^((?:${JOIN}(?:${DATE}|${PART})|${TIME})(?:[\\s,]+(?:${TIME}|${PART}|${JOIN}(?:${DATE})))*)(?:\\s+(?:to|about|that)\\s+|\\s*:\\s*)(.+)$`, 'i'));
    if (front) {
      const got = takeWhen(front[1], today);
      if (!got.rest && got.when.found) return {type: 'remind', title: front[2], when: got.when};
    }
    return readAdd(body.replace(/^(?:to|about)\s+/i, '').replace(/^(?:to|about)$/i, ''), env, {type: 'remind'});
  }

  // Changes to a task that exists.
  if ((m = flat.match(/^(?:move|reschedule|push|postpone|delay|defer|shift|bring(?=\s+forward\b|.*\sforward\b)|(?:change|set)(?!\s+(?:an? |my )?(?:goal|project|note|alarm|reminder)\b)(?=.*\sto\s))\s+(?:back\s+|forward\s+)?(.*)$/i))) {
    const verb = flat.split(' ')[0].toLowerCase();
    let body = m[1].replace(/\s+(?:back|forward)(?=\s+(?:to|by|until)\b)/i, '').replace(/^(?:the )?(?:date|due date|deadline|time) (?:of|for|on) /i, '');
    const p = body.match(/^(.+?)\s+(?:to|as)\s+(high|medium|low|normal)(?: priority)?$/i) || (/^(?:change|set) (?:the )?priority (?:of|for|on) /i.test(flat) ? flat.match(/priority (?:of|for|on) (.+?) to (high|medium|low|normal)$/i) : null);
    if (p) return {type: 'priority', query: p[1], priority: /normal/i.test(p[2]) ? 'Medium' : capital(p[2].toLowerCase())};
    const by = body.match(new RegExp(`^(.+?)\\s+by\\s+(${count})\\s+(day|week)s?$`, 'i'));
    if (by) return {type: 'move', query: by[1], shift: toCount(by[2].toLowerCase()) * (/week/i.test(by[3]) ? 7 : 1)};
    const {rest, when} = takeWhen(body, today);
    const query = rest.replace(/\s+(?:to|until|till|for|on|by|back|forward)$/i, '').trim();
    const many = query.match(/^(?:all (?:of )?|every(?:thing)? |any )?(?:my |the )?(?:(overdue|late)(?: tasks?| ones| things| items)?|(?:(?:tasks?|that is|that's|that’s|things|from|due) )*(today|tomorrow)(?:['’]s)?(?: tasks?| list)?)$/i)
      || query.match(/^(?:everything|all (?:my )?tasks) (?:(?:that is|that's|that’s|from|due|on) )*(overdue|late)?(today|tomorrow)?$/i);
    if (many && (many[1] || many[2])) return {type: 'moveMany', from: many[1] ? 'overdue' : /tomorrow/i.test(many[2]) ? plusDays(today, 1) : today, when};
    const today2 = body.match(/^(?:everything|all (?:my )?tasks|my tasks|tasks)(?: (?:from|due|for|on))? (today|tomorrow) (?:to|until|on) (.+)$/i);
    if (today2) return {type: 'moveMany', from: /tomorrow/i.test(today2[1]) ? plusDays(today, 1) : today, when: takeWhen(today2[2], today).when};
    if (when.part && when.date && !when.time && When()) when.time = When().parse(`x tomorrow ${when.part}`, {now: `${today}T00:00`, order: env.order}).time || null;
    if (when.found || ['move', 'reschedule', 'postpone', 'push', 'delay', 'defer', 'shift'].includes(verb)) return {type: 'move', query, when};
  }
  if ((m = flat.match(/^(?:clear|remove|drop) (?:the )?(?:due )?date (?:from|on|of|for) (.+)$/i))) return {type: 'move', query: m[1], clear: true};
  if ((m = flat.match(/^(?:rename|retitle)\s+(.+?)(?:\s+(?:to|as)\s+(.+))?$/i))) return {type: 'rename', query: m[1], title: m[2] || ''};
  if ((m = flat.match(/^(?:make|mark)\s+(.+?)\s+(?:as\s+)?(?:a\s+)?(high|medium|low|normal)(?: priority)?$/i))) return {type: 'priority', query: m[1], priority: /normal/i.test(m[2]) ? 'Medium' : capital(m[2].toLowerCase())};
  if ((m = flat.match(/^(?:make|mark)\s+(.+?)\s+(?:as\s+)?(?:urgent|important)$/i))) return {type: 'priority', query: m[1], priority: 'High'};
  if ((m = flat.match(/^(?:mark|tick|check|set)(?: off)?\s+(.+?)(?:\s+(?:as|off|to))*\s+(?:done|complete|completed|finished|off)$/i))
    || (m = flat.match(/^(?:tick off|check off|cross off)\s+(.+)$/i))
    || (m = flat.match(/^(?:i\s+did|(?:i(?:(?:’|')?ve| have)?\s+)?(?:just\s+)?(?:done|finished|completed))(?: with)?\s+(.+)$/i))
    || !ASKING.test(flat) && (m = flat.match(/^(.+?) is (?:done|finished|complete)$/i))) return {type: 'done', query: m[1]};
  if ((m = flat.match(/^delete\s+(.+)$/i)) && !/\b(?:notes?|memor(?:y|ies)|goal|project|account|everything|all)\b/i.test(m[1])) return {type: 'delete', query: m[1].replace(/^(?:the )?task (?:called |named |to )?/i, '')};
  // "Finish the slides" and "cancel the gym" can be about a task on the list or a new errand.
  if ((m = flat.match(/^(complete|finish|close|cancel|remove|drop|scrap)\s+(.+)$/i)) && !takeWhen(m[2], today).when.found && findTasks(m[2], env.tasks).sure.length) {
    return {type: /^(?:complete|finish|close)$/i.test(m[1]) ? 'done' : 'delete', query: m[2]};
  }

  if ((m = flat.match(/^add\s+(.+)$/i)) && !/^(?:an? )?(?:note|goal|project|memory|doc)\b/i.test(m[1])) return readAdd(m[1], env);

  // Notes, memory and the rest of the workspace.
  if ((m = text.match(/^(?:(?:add|make|take|save|write|new|create)(?: a)?(?: new)? note(?: that| to say| saying| down)?|note(?: down| that)?|jot(?: down)?)\b\s*:?\s*([\s\S]*)$/i)) && !/^s\b/i.test(m[1])) return {type: 'note', body: m[1]};
  if ((m = flat.match(/^(?:find|search|look up|look for|show)(?: me)?(?: (?:my|the|all|any))?(?: notes?)(?: (?:about|on|for|with|that mention|mentioning|called))? (.+)$/i))
    || (m = flat.match(/^(?:what (?:do|did) (?:my notes|i (?:write|note)(?: down)?) (?:say )?(?:about|on)|where did i (?:write|note)(?: down)?(?: about)?) (.+)$/i))) return {type: 'findNotes', query: m[1]};
  if ((m = flat.match(/^what do you (?:remember|know)(?: about (.+))?$/i)) || (m = flat.match(/^(?:show|list)(?: me)? (?:your|my|saved) memor(?:y|ies)()$/i))) return {type: 'recall', query: /^me$/i.test(m[1] || '') ? '' : m[1] || ''};
  if ((m = flat.match(/^remember(?: that)?\b\s*:?\s*(.*)$/i))) return {type: 'remember', claim: m[1]};
  if ((m = flat.match(/^forget(?: that| about)?\b\s*:?\s*(.*)$/i))) return {type: 'forget', query: m[1]};
  if ((m = flat.match(/^(?:log|i worked|worked|i spent|spent)\s+(?:(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\s*(?:(\d+)\s*(?:m|mins?|minutes?))?)\s*(?:on|for|of|doing)?\s*(.*)$/i))) {
    const hours = /^m/i.test(m[2]) ? +m[1] / 60 : +m[1] + (m[3] ? +m[3] / 60 : 0);
    if (hours > 0 && hours <= 24) return {type: 'log', title: m[4], hours: Math.round(hours * 100) / 100};
  }
  if ((m = flat.match(/^(?:(?:add|new|create|set)(?: a)?(?: new)? goal(?: to)?|goal|my goal is(?: to)?)\b\s*:?\s*(.+)$/i))) return {type: 'goal', title: m[1]};
  if ((m = flat.match(/^(?:(?:add|new|create|start)(?: a)?(?: new)? project(?: called| named)?|project)\b\s*:?\s*(.+)$/i))) return {type: 'project', title: m[1]};
  return null;
}

const ASKING = /^(?:what|when|where|who|whom|whose|why|which|how|is|are|am|was|were|do|does|did|can|could|should|would|will|has|have|explain|tell|describe|summari[sz]e|translate|define|compare|write|draft|suggest|give|help)\b/i;
const ERRAND = /^(?:cancel|book|bring|take|drop off|make|get|go to|ask|check|update|call|email|e-mail|text|message|send|pay|buy|order|book|visit|meet|submit|post|print|collect|pick up|return|renew|clean|wash|fix|finish|complete|prepare|review|read|practise|practice|study)\b/i;
const OUTSIDE = /^(?:email|e-mail|text|message|send|pay|buy|order|book|post|submit)\b/i;

/* Someone may type a plain errand such as "buy milk tomorrow". A proposal is itself
   a question, so offer it as a task. Longer or question-like text is left alone. */
function loose(raw, env) {
  const flat = clean(raw.replace(POLITE, ''), 300);
  if (!flat || ASKING.test(flat) || /\?$/.test(flat) || flat.split(' ').length > 14) return null;
  const intent = readAdd(flat, env);
  if (!intent.title || !(intent.when.found || ERRAND.test(flat))) return null;
  return {...intent, external: OUTSIDE.test(flat) && !intent.when.found};
}

function answer(waiting, raw, env) {
  const text = String(raw).trim(), flat = clean(text, 400).replace(/[.!]+$/, '');
  const intent = waiting.intent;
  if (/^(?:never ?mind|cancel|no|nothing|leave it|stop|skip|skip it)$/i.test(flat)) return {type: 'keep'};
  if (waiting.expects === 'when') {
    const soon = relative(/^in /i.test(flat) ? flat : `in ${flat}`, env.now);
    const got = soon ? {rest: '', when: soon} : takeWhen(/^\d{1,2}$/.test(flat) ? `at ${flat}` : flat, env.today);
    if (got.rest || !got.when.found) return null;
    return {...intent, when: {...(intent.when || {}), ...Object.fromEntries(Object.entries(got.when).filter(([, v]) => v))}};
  }
  if (waiting.expects === 'title') {
    const got = intent.type === 'rename' ? {title: flat} : readAdd(flat, env);
    const known = intent.when || {};
    return {...intent, title: got.title, ...(got.when && got.when.found && !known.found ? {when: got.when} : {})};
  }
  if (waiting.expects === 'task') return {...intent, query: flat};
  if (waiting.expects === 'tasks') return {...intent, items: splitList(text)};
  if (waiting.expects === 'body') return {...intent, body: text};
  if (waiting.expects === 'claim') return {...intent, claim: flat};
  return null;
}

/* The one entry point.
   input:  text or choice (an intent from an earlier option), now, data, sources, waiting, focus
   output: {handled, text, changes, question, action} */
function propose(input) {
  const now = Number(input.now) || Date.now();
  const data = input.data || {}, sources = input.sources || {};
  const env = {now, today: iso(new Date(now)), focus: input.focus || null,
    canReadTasks: sources.today !== false && sources.tracking !== false, canReadLibrary: sources.library !== false,
    order: input.order || 'dmy',
    // An event that is over is not a task left undone.
    tasks: sources.today === false || sources.tracking === false ? [] : (data.tasks || []).filter(t => !(t.kind === 'event' && t.due && t.due < iso(new Date(now)))),
    notes: sources.library === false ? [] : (data.notes || []).concat(data.docs || []),
    canReadPeople: sources.connect !== false, people: sources.connect === false ? [] : (data.people || []),
    memories: ((data.aero || {}).memories || []).filter(m => m.status !== 'disputed')};
  const finish = result => ({handled: true, action: null, ...result});
  const reader = !!root.AeroReader && env.canReadTasks;
  if (input.choice && input.choice.type === 'reader') return finish(reader && viaReader(input.choice.request, env, input.choice.without) || say('That option no longer applies.'));
  if (input.choice) return finish(run(input.choice, env) || say('That option no longer applies.'));
  const text = String(input.text || '').trim();
  const flat = clean(text.replace(POLITE, '') || text, 400);

  const command = parse(text, env);
  // A reply to an open question is read as the answer unless it is clearly a new command.
  if (input.waiting) {
    const wants = input.waiting.expects;
    if (wants === 'detail') { const done = reader && answerDetail(input.waiting, text, env); if (done) return finish(done); }
    let reply = null;
    if (['body', 'claim', 'when'].includes(wants) || !command) reply = answer(input.waiting, text, env);
    else if (wants === 'title' && command.type === 'add' && command.title && !(command.when.found && (input.waiting.intent.when || {}).found)) {
      reply = {...input.waiting.intent, title: command.title, ...(command.when.found ? {when: command.when} : {})};
    }
    if (reply) return finish(run(reply, env));
  }
  // The reader takes every request that changes something. Looking things up and planning stay here.
  const mine = command && ['plan', 'due', 'slipping', 'owed', 'findNotes', 'recall', 'forget', 'remember'].includes(command.type);
  if (reader && !mine) { const result = viaReader(text, env); if (result) return finish(result); }
  if (command && (mine || !reader)) { const result = run(command, env); if (result) return finish(result); }

  if (/^(?:hi+|hey+|hello|yo|good (?:morning|afternoon|evening))\b[\s!.]*$/i.test(text)) return finish(say('Hello. Say “Plan my day”, or tell me something you need to do.'));
  if (/^(?:thanks?(?: you)?|thank you(?: so much| very much)?|cheers|great|perfect|nice)[\s!.]*$/i.test(flat)) return finish(say('You’re welcome.'));
  if (/^(?:help|what can you do|how do you work|how does this work)\??$/i.test(flat)) return finish(say(HELP));
  if (reader) return {handled: false, text: '', changes: [], question: null, action: null, unclear: offer(flat, env)};
  const lines = splitList(text.includes('\n') ? text : '');
  if (lines.length > 1 && lines.length <= 20 && lines.every(l => l.split(' ').length <= 14 && !/\?$/.test(l))) return finish(run({type: 'addMany', items: lines}, env));
  const errand = loose(text, env);
  if (errand) { const result = run(errand, env); if (result) return finish(result); }
  return {handled: false, text: '', changes: [], question: null, action: null, unclear: unclear(flat, env)};
}

/* ---------- the request reader ----------
   aero/reader.js reads requests that change something. It returns actions, a question or
   nothing. The code here gives it Lyfe's tasks, turns its actions into changes to review,
   and turns its questions into buttons. A button is offered only after the reader has
   shown that it leads to a proposal. Without reader.js the rules above do the work. */
const RULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], UNITS = {day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY'};
const ruleText = r => r && UNITS[r.unit] ? ['FREQ=' + UNITS[r.unit], r.every > 1 && 'INTERVAL=' + r.every,
  r.nth ? 'BYDAY=' + r.nth + RULE_DAYS[r.days[0]] : r.days && r.days.length && 'BYDAY=' + r.days.map(d => RULE_DAYS[d]).join(','),
  r.date && 'BYMONTHDAY=' + r.date, r.until && 'UNTIL=' + r.until.replace(/-/g, '')].filter(Boolean).join(';') : null;
function ruleFrom(text) {
  const part = Object.fromEntries(String(text).toUpperCase().split(';').map(p => p.split('=')));
  const unit = Object.keys(UNITS).find(k => UNITS[k] === part.FREQ);
  if (!unit) return null;
  const rule = {unit, every: Number(part.INTERVAL) || 1};
  if (part.BYDAY) {
    const days = part.BYDAY.split(',').map(d => d.match(/^(-?\d)?([A-Z]{2})$/)).filter(Boolean);
    rule.days = days.map(d => RULE_DAYS.indexOf(d[2]));
    if (days[0] && days[0][1]) rule.nth = Number(days[0][1]);
    if (unit === 'day') rule.unit = 'week';
  }
  if (part.BYMONTHDAY) rule.date = Number(part.BYMONTHDAY) < 0 ? 31 : Number(part.BYMONTHDAY);   // the last day of the month
  if (part.UNTIL) rule.until = part.UNTIL.replace(/^(\d{4})-?(\d{2})-?(\d{2}).*$/, '$1-$2-$3');
  return rule;
}

/* The reader is surest of a time at the end. This writes "5 30 pm" and "5.30 pm" as 5:30 pm,
   and moves a day and time from the front: "Tomorrow at half past five call Omar". */
const SPOKEN = '(?:half|quarter) (?:past|to) \\w+';
const FRONT = new RegExp(`^((?:${JOIN}(?:${DATE})|${TIME}|(?:at )?${SPOKEN})(?:[ ,]+(?:${JOIN}(?:${DATE})|${TIME}|(?:at )?${SPOKEN}))*)\\s*(?::(?!\\d)|,|-)?\\s+(?!to\\b|for\\b|until\\b|and\\b|or\\b)(\\p{L}.+)$`, 'iu');
const NEAR_TIME = new RegExp(`\\b(at|today|tomorrow|tonight|${dayName}) (\\d{1,2})\\.(00|15|30|45)\\b(?!\\s*[ap]\\.?m|[./]\\d)`, 'gi');
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
function prepare(text, env) {
  // The reader takes 3/4 the way the time zone suggests. Lyfe's own setting comes first.
  const zoneOrder = /^America\/(?!Sao|Argentina|Bogota|Lima|Santiago|Mexico)/.test(zone()) ? 'mdy' : 'dmy';
  if (env.order !== zoneOrder && !/^\W*(?:note|jot|remember|write down|save)\b/i.test(text)) text = text.replace(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d])/g, '$2/$1');
  const t = text.replace(/\b(\d{1,2})[ .]([0-5]\d) ?([ap])\.?m\b\.?/gi, '$1:$2 $3m').replace(NEAR_TIME, '$1 $2:$3');
  const front = t.match(FRONT);
  if (!front || !new RegExp(`${SPOKEN}|\\d ?[ap]m|\\d:\\d\\d|noon|midday`, 'i').test(front[1])) return t;
  return /,|^(?:move|push|shift|mark|delete|remind|add|please|i|we)\b/i.test(front[2]) && !/^(?:remind me to|add|please|i (?:need|have) to)\b/i.test(front[2]) ? t : `${front[2]} ${front[1]}`;
}

function readRequest(request, env, without) {
  const hidden = new Set(without || []);
  return root.AeroReader.interpret({request, now: env.now, timezone: zone(), activeTaskId: env.focus,
    tasks: env.tasks.filter(t => !hidden.has(t.id)).map(t => ({...t, due: t.due || null, dueTime: t.dueTime || '', priority: t.priority || 'Medium', repeat: ruleText(t.repeat)})), notes: env.notes});
}

function toChanges(result, request, env) {
  const rings = /\b(?:remind|reminder|alarm|nudge|alert)\b/i.test(request), out = [];
  for (const a of result.actions) {
    const task = a.id && env.tasks.find(t => t.id === a.id);
    if (a.type === 'add_task') {
      const after = {title: titled(a.title), due: a.due || '', dueTime: a.dueTime || ''};
      if (a.priority && a.priority !== 'Medium') after.priority = a.priority;
      if (a.area) after.area = a.area;
      if (a.due && a.dueTime && (a.alarm || rings)) after.important = true;
      if (a.repeat && a.due) after.repeat = ruleFrom(a.repeat);
      const end = a.due && a.dueTime && When() ? When().parse(request, {now: `${env.today}T00:00`, order: env.order}).end : '';
      if (end && result.actions.length === 1) { after.endTime = end; after.kind = 'event'; }
      out.push(create('task', after));
    } else if (a.type === 'update_task' && task) {
      const fields = {};
      for (const key of ['title', 'due', 'dueTime', 'priority']) if (a[key] !== undefined) fields[key] = a[key] || '';
      if (a.alarm !== undefined) fields.important = !!a.alarm;
      if (a.repeat !== undefined) fields.repeat = a.repeat ? ruleFrom(a.repeat) : null;
      out.push({op: 'update', type: 'task', ref: task.id, title: task.title, before: {}, after: fields, why: ''});
    } else if ((a.type === 'complete_task' || a.type === 'reopen_task') && task) out.push({op: 'update', type: 'task', ref: task.id, title: task.title, before: {}, after: {status: a.type === 'complete_task' ? 'done' : 'open'}, why: ''});
    else if (a.type === 'remove_task' && task) out.push(removal('task', task, {title: task.title, due: task.due || '', dueTime: task.dueTime || ''}));
    else if (a.type === 'update_note') { const note = env.notes.find(n => n.id === a.id); if (note) out.push({op: 'update', type: 'note', ref: note.id, title: note.title, before: {}, after: {body: `${note.body ? note.body + '\n' : ''}${a.append}`}, adds: a.append, why: ''}); }
    else if (a.type === 'add_note') { const intent = run({type: 'note', body: a.body}, env); out.push(...intent.changes); }
    else if (a.type === 'add_doc') out.push(create('doc', {title: titled(a.title), body: a.body || ''}));
    else if (a.type === 'add_goal') out.push(create('goal', {title: titled(a.title)}));
    else if (a.type === 'add_project') out.push(create('project', {title: titled(a.name)}));
    else if (a.type === 'add_education') out.push(create('learning', {title: titled(a.title)}));
    else if (a.type === 'log_work') out.push(create('log', {title: titled(a.text) || 'Work', hours: a.hours == null ? null : a.hours, date: a.date || env.today}));
    else if (a.type === 'memory_upsert') out.push(...run({type: 'remember', claim: a.claim}, env).changes);
    else if (a.type === 'memory_forget') out.push(...run({type: 'forget', query: a.query}, env).changes);
  }
  return out;
}

function leadFor(changes, request) {
  if (changes.length > 1) return `Here are ${changes.length} changes. You can accept or skip each one.`;
  const c = changes[0], a = c.after || {};
  if (c.op === 'remove') return 'This removes it. You can undo that afterwards.';
  if (c.op === 'create' && c.type === 'task') {
    if (a.important) return 'Here is the reminder. It rings only while Lyfe or Aero is open.';
    if (/\b(?:remind|reminder|alarm)\b/i.test(request)) return 'Here is the task. It has no time, so it will not ring. Use Edit to set one.';
    return OUTSIDE.test(request.replace(POLITE, '')) && !a.due ? 'Aero cannot do this outside Lyfe, but it can put it on your list.' : `Here is the ${a.kind === 'event' ? 'event' : 'task'}.`;
  }
  if (c.op === 'create') return `Here is the ${{log: 'work log entry', learning: 'entry', doc: 'document'}[c.type] || c.type}.`;
  return a.status === 'done' ? 'Ready to tick off.' : 'due' in a || 'dueTime' in a ? 'Here is the move.' : 'Here is the change.';
}

/* Rewrites a request once for each answer the question names, and keeps those that work. */
function answers(request, question, env) {
  const named = [...question.matchAll(/“([^”]+)”/g)].map(m => m[1]), tries = [];
  let m;
  if (/^(?:Which one do you mean|Which note do you mean)/.test(question) && named.length > 1) {
    const all = env.tasks.filter(t => t.status !== 'done' && named.includes(t.title));
    for (const t of all.slice(0, 5)) tries.push([`${t.title} (${whenLabel(t.due, t.dueTime, env.today)})`, request, all.filter(x => x !== t).map(x => x.id)]);
  } else if ((m = question.match(/^Is that (\d{1,2}(?::\d\d)?) (am|pm) or (\d{1,2}(?::\d\d)?) (am|pm)\?$/))) {
    const hour = new RegExp(`\\b0?${m[1].replace(/:00$/, '')}(?::00)?\\b(?!\\s*(?:[ap]\\.?m|[:/.]\\d))`, 'i');
    for (const half of [m[2], m[4]]) tries.push([`${m[1]} ${half}`, hour.test(request) ? request.replace(hour, `${m[1]} ${half}`) : `${request} ${m[1]} ${half}`]);
  } else if ((m = question.match(/^(?:Do you mean|Which day should I use:?) (.+)\?$/)) || (m = question.match(/^(Saturday or Sunday)\?$/))) {
    const phrase = new RegExp(`\\b(?:next|this|coming) ${dayName}|(?:the |this |next )?weekend|\\d{1,2}[/.]\\d{1,2}|${dayName}(?:,| or) (?:${dayName})|(?:${DATE})\\b`, 'i');
    for (const day of m[1].split(/\s+or\s+|,\s*/)) {
      const got = readDate(day.replace(new RegExp(`^${dayName}\\s+(?=\\d)`, 'i'), ''), env.today);
      if (got && got.date) tries.push([dayLabel(got.date, env.today), request.replace(phrase, got.date), null, got.date]);
    }
  } else if ((m = question.match(/^Should I add “(.+)” as a task\?$/))) return [option('Add it as a task', {type: 'add', title: m[1], when: {}}), option('Save it as a note', {type: 'note', body: m[1]})];
  else if ((m = question.match(/^“(.+)” is already on your list/))) {
    const task = env.tasks.find(t => t.title === m[1] && t.status !== 'done'), fresh = readAdd(request.replace(POLITE, '').replace(/^(?:add|create|new)(?: a)?(?: task)?(?: to)?\s+/i, ''), env, {twice: true});
    const move = task && fresh.when && fresh.when.date && /Move it to/.test(question) ? [option(`Move it to ${dayLabel(fresh.when.date, env.today)}`, {type: 'move', id: task.id, when: {date: fresh.when.date, time: fresh.when.time}})] : [];
    return [...move, option('Add another', fresh)];
  } else if ((m = question.match(/^Should I (delete|move) “(.+?)”/))) {
    const task = env.tasks.find(t => t.title === m[2] && t.status !== 'done');
    if (task) return m[1] === 'delete' && !/ or move/.test(question) ? [option('Delete it', {type: 'delete', id: task.id})]
      : m[1] === 'delete' ? [option('Delete it', {type: 'delete', id: task.id}), option('Move it', {type: 'move', id: task.id})] : [option('Move it', {type: 'move', id: task.id, when: takeWhen(request, env.today).when})];
  }
  return tries.filter(([, text, without, date]) => {
    const r = readRequest(text, env, without);
    return r.mode === 'propose' && (!date || r.actions.some(a => a.due === date));
  }).map(([label, text, without]) => option(label, {type: 'reader', request: text, without}));
}

function viaReader(raw, env, without) {
  const request = prepare(String(raw).trim(), env);
  const result = readRequest(request, env, without);
  // "Finish the slides, call mum at 4pm, buy milk" is three tasks, not one.
  const parts = result.mode === 'propose' && result.actions.length === 1 && result.actions[0].type === 'add_task' && /,/.test(result.actions[0].title) ? splitList(request) : [];
  if (parts.length > 2 && parts.every(p => ERRAND.test(p) && p.split(' ').length <= 9)) return {...run({type: 'addMany', items: parts}, env), warnings: parts.flatMap(p => readRequest(prepare(p, env), env).warnings.map(w => w.message))};
  const changes = toChanges(result, request, env);
  const warnings = (result.warnings || []).map(w => w.message);
  if (result.question) {
    const options = answers(request, result.question, env);
    if (!options.length && /^Which (?:one|task|two)|^I can’t find an open task|^I’m not sure/.test(result.question)) {
      const open = env.tasks.filter(t => t.status !== 'done').sort(byUse).slice(0, 4);
      for (const t of open) for (const text of withAnswer(request, t.title)) {
        if (readRequest(text, env).mode === 'propose') { options.push(option(`${t.title} (${whenLabel(t.due, t.dueTime, env.today)})`, {type: 'reader', request: text})); break; }
      }
    }
    if (!options.length && /^(?:When should|Which day|What day|That date does not exist)/.test(result.question)) {
      for (const day of quickDays(env.today)) for (const text of withAnswer(request, day)) {
        const r = readRequest(text, env);
        if (r.mode === 'propose' && r.actions.every(a => a.due === day)) { options.push(option(dayLabel(day, env.today), {type: 'reader', request: text})); break; }
      }
    }
    if (!options.length && !changes.length && /^I’m not sure/.test(result.question) && request.split(' ').length <= 6) options.push(option('Add it as a task', {type: 'add', title: request, when: {}}), option('Save it as a note', {type: 'note', body: request}));
    return {text: result.question, changes, warnings, question: {options, waiting: {expects: 'detail', request}}};
  }
  // A reminder with no day and no time would never ring, so ask instead.
  if (changes.length === 1 && changes[0].op === 'create' && changes[0].type === 'task' && !changes[0].after.due && /\bremind me\b/i.test(request)) return run({type: 'remind', title: changes[0].after.title, when: {}, priority: changes[0].after.priority}, env);
  if (changes.length) return {text: leadFor(changes, request), changes, warnings, question: null};
  return result.message ? say(result.message) : null;
}

/* Ways to put a typed answer back into the request it belongs to. */
const withAnswer = (request, reply) => [
  request.replace(/\b(?:it|that|this|them|the thing|that one|my tasks?)\b(?!\s+\w+(?:'s)? (?:is|was))/i, reply),
  request.replace(new RegExp(`\\b(?:${DATE})\\b`, 'i'), reply), `${request} ${reply}`, `${request} to ${reply}`, `${request} at ${reply}`
].filter((t, i, all) => t !== request && all.indexOf(t) === i);
function answerDetail(waiting, text, env) {
  const flat = clean(text, 400).replace(/[.!]+$/, '');
  if (/^(?:never ?mind|cancel|no|nothing|leave it|stop|skip|skip it)$/i.test(flat)) return say('Left as it is.');
  for (const request of withAnswer(waiting.request, flat)) {
    const r = viaReader(request, env);
    if (r && r.changes.length && !r.question) return r;
  }
  return null;
}

/* Used when no model is connected: one short question instead of a guess. */
function unclear(flat, env) {
  if (!flat || ASKING.test(flat) || /\?$/.test(flat) || flat.split(' ').length > 14) return null;
  const hit = findTasks(flat, env.tasks).sure;
  const options = hit.length === 1
    ? [option('Mark it as done', {type: 'done', id: hit[0].id}), option('Move it', {type: 'move', id: hit[0].id}), option('Delete it', {type: 'delete', id: hit[0].id})]
    : [option('Add it as a task', {type: 'add', title: flat, when: {}}), option('Save it as a note', {type: 'note', body: flat})];
  return {...ask(hit.length === 1 ? `What should I do with “${hit[0].title}”?` : `What should I do with “${clean(flat, 80)}”?`, options, null), handled: true, action: null};
}

/* The reader saw nothing to change. Say so, and leave two buttons in case it was wrong. */
function offer(flat, env) {
  if (!flat || ASKING.test(flat) || /\?$/.test(flat) || flat.split(' ').length > 14) return null;
  const base = unclear(flat, env);
  return base && {...base, text: 'I did not see anything to change there.'};
}

const HELP = `I can:

- plan your day: “Plan my day”
- add tasks: “Add a task to call the bank on Friday at 10am”
- move tasks: “Move the report to Monday”
- tick off, rename or delete a task: “Mark the report as done”
- set a reminder: “Remind me in 20 minutes to stretch”
- save or find notes: “Note: the door code changed”, “Find notes about the workshop”

- show what is late, yours and other people's: “What is slipping?”

To turn meeting notes into a list of promises, choose Paste notes.

You see each change first, and nothing changes until you accept it.`;

const api = {propose, parse, takeWhen, readDate, readTime, DATE, count, dayName, monthName, fromIso, dayLabel, whenLabel, isDate, plusDays, iso, titled, clean, findTasks, HELP, version: 'built-in-1'};
root.AeroPlanner = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
