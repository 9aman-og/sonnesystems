/* Run: node aero/tests/review.test.cjs
   The built-in planner and the approval step, without a browser. Runs twice: with
   reader.js, as in the app, and with the smaller rules used when it cannot load. */
const alone = process.argv.includes('--without-reader');
process.env.TZ = 'Asia/Kolkata';
const assert = require('node:assert/strict');
const P = require('../planner.js'), C = require('../changes.js');
if (!alone) require('../reader.js');
const now = new Date(2026, 11, 24, 10, 0).getTime();
let n = 0;
const id = () => 'id' + (++n);
const task = (key, title, due, more) => ({id: key, title, due: due || null, dueTime: '', priority: 'Medium', status: 'open', createdAt: Number(key.slice(1)), ...more});
const workspace = () => ({tasks: [task('t1', 'Proofread the report', '2026-12-22'), task('t2', 'Call the bank', '2026-12-24', {dueTime: '15:00'}),
  task('t3', 'Book dentist'), task('t4', 'Dentist invoice', '2026-12-28'), task('t5', 'Old party', '2026-12-20', {kind: 'event'})],
  notes: [{id: 'n1', title: 'Workshop', body: 'Door code is 1234.'}], docs: [], projects: [], goals: [], education: [], worklog: [], people: [], aero: {memories: []}});
const ask = (text, data, more) => P.propose({text, now, data: data || workspace(), sources: {}, ...more});
const after = r => r.changes.map(c => c.after);

// Adding, with dates read the same way as Lyfe's own add field.
assert.deepEqual(after(ask('Add a task to proofread the slides tomorrow at 3pm')), [{title: 'Proofread the slides', due: '2026-12-25', dueTime: '15:00'}]);
assert.deepEqual(after(ask('buy milk by friday')), [{title: 'Buy milk', due: '2026-12-25', dueTime: ''}]);
assert.equal(after(ask('Water the garden every friday'))[0].repeat.unit, 'week');
assert.equal(after(ask('Team meeting friday 3-4pm'))[0].endTime, '16:00');
assert.equal(ask('add tasks: slides tomorrow, email Sam friday and buy bread').changes.length, 3);
assert.equal(after(ask("add a task to update tomorrow's slides"))[0].due, '');
// Moving.
assert.deepEqual(after(ask('Move the report to Monday')), [{due: '2026-12-28'}]);
assert.deepEqual(after(ask('push call the bank by 2 days')), [{due: '2026-12-26'}]);
assert.equal(ask('move everything overdue to today').changes.length, 1, 'a past event is not overdue work');
// Unclear requests get one question and no change.
for (const text of ['move dentist to friday', 'remind me to pay rent', 'add a task', alone ? 'call sam at 5' : 'call sam at 9', 'call mum next friday', 'move it to friday', 'move the unknown thing to friday', 'submit the form on 31 february']) {
  const r = ask(text);
  assert.equal(r.changes.length, 0, text + ' ' + JSON.stringify(r.changes));
  assert.ok(r.question, text + ' should be a question');
  assert.ok(r.text.length < 120, text);
}
// An answer finishes the request.
let r = ask('remind me to pay rent');
r = ask('tomorrow at 8pm', null, {waiting: r.question.waiting});
assert.deepEqual(after(r), [{title: 'Pay rent', due: '2026-12-25', dueTime: '20:00', important: true}]);
r = ask('move dentist to friday');
assert.equal(ask('x', null, {choice: r.question.options[1].intent}).changes[0].ref, 't4');
r = ask('call mum next friday');
assert.deepEqual(after(ask('x', null, {choice: r.question.options[1].intent})), [{title: 'Call mum', due: '2027-01-01', dueTime: ''}]);
r = ask('postpone the report');
assert.deepEqual(after(ask('in 3 days', null, {waiting: r.question.waiting})), [{due: '2026-12-27'}]);
// A time is read wherever it stands.
const TIMES = {'5:30': '17:30', '5.30 pm': '17:30', '5:30pm': '17:30', '5 30 pm': '17:30', '17:30': '17:30', 'half past five': '17:30', 'half past 5': '17:30', 'quarter past five': '17:15', 'quarter to six': '17:45', '9:15 am': '09:15', 'noon': '12:00'};
const PLACES = ['Tomorrow at {} call Omar', 'Tomorrow {} call Omar', 'Tomorrow at {}, call Omar', 'Tomorrow at {}: call Omar', 'At {} tomorrow call Omar', '{} tomorrow: call Omar', 'Call Omar tomorrow at {}',
  'Call Omar at {} tomorrow', 'Remind me tomorrow at {} to call Omar', 'Remind me to call Omar tomorrow at {}', 'Add a task to call Omar tomorrow at {}', 'I need to call Omar tomorrow at {}'];
if (!alone) for (const [said, want] of Object.entries(TIMES)) for (const place of PLACES) {
  const text = place.replace('{}', said), [a, ...more] = after(ask(text));
  assert.ok(a && !more.length, text);
  assert.deepEqual([a.title, a.due, a.dueTime], ['Call Omar', '2026-12-25', want], text);
}
if (!alone) {
  assert.deepEqual(after(ask('add dentist')), [{title: 'Dentist', due: '', dueTime: ''}], 'the word Add is not part of the title');
  assert.ok(ask('Add lunch today at 3pm').warnings[0].includes('Call the bank'), 'a clash is mentioned');
  assert.equal(ask('I love Fridays').changes.length, 0);
  assert.equal(after(ask('pay the invoice on 3/4', null, {order: 'dmy'}))[0].due, '2027-04-03');
  assert.equal(after(ask('pay the invoice on 3/4', null, {order: 'mdy'}))[0].due, '2027-03-04');
}
// Planning proposes, and says why.
r = ask('Plan my day');
assert.match(r.text, /15:00 Call the bank/);
assert.deepEqual(r.changes.map(c => [c.ref, c.why]), [['t1', '2 days overdue'], ['t3', 'Has no date yet']]);
r = ask('Plan my day', {...workspace(), tasks: []});
assert.equal(ask('finish slides, call mum at 4pm, buy milk', {...workspace(), tasks: []}, {waiting: r.question.waiting}).changes.length, 3);
// Open questions are not guessed at. Hidden sources stay hidden.
assert.equal(ask('What is the capital of France?').handled, false);
assert.match(ask('Plan my day', null, {sources: {today: false}}).text, /switched off/);
assert.match(ask('find notes about workshop', null, {sources: {library: false}}).text, /switched off/);

// The approval step.
const settle = (change, data) => { const c = C.check(change, data, id); assert.ok(c, 'valid change'); return c; };
let d = workspace(), before = JSON.stringify(d), c = settle(ask('Move the report to Monday').changes[0], d);
assert.equal(JSON.stringify(d), before, 'a proposal changes nothing');
assert.deepEqual([c.before, c.after], [{due: '2026-12-22'}, {due: '2026-12-28'}]);
assert.ok(C.accept(c, d, now, id).ok); assert.equal(d.tasks[0].due, '2026-12-28');
assert.equal(C.accept(c, d, now, id).reason, 'decided', 'cannot be applied twice');
assert.ok(C.undo(c, d).ok); assert.equal(JSON.stringify(d), before, 'undo restores everything');
assert.ok(C.reopen(c, d).ok);
d.tasks[0].due = '2027-01-01';
assert.equal(C.accept(c, d, now, id).reason, 'changed', 'an edited task is left alone'); assert.equal(d.tasks[0].due, '2027-01-01');
assert.ok(C.reopen(c, d).ok); assert.deepEqual(c.before, {due: '2027-01-01'});
assert.match(C.edit(c, {due: 'someday'}, d).error, /valid date/);
assert.deepEqual(C.edit(c, {due: '2027-02-02', title: 'Read the report'}, d), {});
C.accept(c, d, now, id); assert.deepEqual([d.tasks[0].due, d.tasks[0].title], ['2027-02-02', 'Read the report']);
d.tasks[0].title = 'Mine'; assert.equal(C.undo(c, d).reason, 'changed', 'undo never overwrites later edits');
// Deleting and bringing back keeps every field and the place in the list.
d = workspace(); before = JSON.stringify(d); c = settle(ask('delete call the bank').changes[0], d);
C.accept(c, d, now, id); assert.equal(d.tasks.length, 4); C.undo(c, d); assert.equal(JSON.stringify(d), before);
// New items: undo removes them only while untouched.
c = settle(ask('add a task to buy stamps').changes[0], d); C.accept(c, d, now, id);
d.tasks.at(-1).notes = 'my own words'; assert.equal(C.undo(c, d).reason, 'changed');
// A repeating task adds its next one through the app, and undo takes that away.
d = workspace(); d.tasks[0].repeat = {unit: 'week', every: 1}; before = JSON.stringify(d);
c = settle(ask('mark the report as done', d).changes[0], d);
C.accept(c, d, now, id, {finish: t => { t.status = 'done'; const next = {...t, id: 'next', status: 'open'}; d.tasks.push(next); return next; }});
assert.equal(d.tasks.length, 6); C.undo(c, d); assert.equal(JSON.stringify(d), before);
// Follow-ups go into the contact format Lyfe already has.
d = workspace(); const owe = (title, due) => { const x = settle({op: 'create', type: 'followup', after: {person: 'Priya', title, due}}, d); C.accept(x, d, now, id); return x; };
const first = owe('Send the budget', '2027-01-08'), second = owe('Share the slides', '2027-01-04');
assert.equal(d.people.length, 1);
assert.deepEqual(Object.keys(d.people[0]).sort(), ['date', 'email', 'id', 'name', 'note', 'project']);
assert.equal(d.people[0].date, '2027-01-04'); assert.equal(C.owed(d.people[0]).length, 2);
C.undo(second, d); assert.equal(d.people[0].date, '2027-01-08'); C.undo(first, d); assert.equal(d.people.length, 0);
d.people = [{id: 'p', name: 'priya', email: 'p@example.com', project: '', note: 'Met in May', date: ''}];
const third = owe('Call back', ''); assert.equal(d.people.length, 1); C.undo(third, d); assert.deepEqual(d.people[0], {id: 'p', name: 'priya', email: 'p@example.com', project: '', note: 'Met in May', date: ''});
// Late work, mine and theirs.
d.people = [{id: 'p', name: 'Priya', date: '2026-12-21', note: 'Owes: Send the budget (due 21 Dec 2026)'}];
assert.match(ask('What is slipping?', d).text, /Proofread the report \(2 days late\)[\s\S]*Priya: Send the budget \(3 days late\)/);
assert.doesNotMatch(ask('What is slipping?', d).text, /Old party/);
// Nothing outside the fixed list can be proposed.
for (const bad of [{op: 'create', type: 'email', after: {title: 'x'}}, {op: 'remove', type: 'note', ref: 'n1'}, {op: 'update', type: 'task', ref: 'gone', after: {title: 'x'}}, {op: 'create', type: 'task', after: {title: '', due: ''}}, null]) assert.equal(C.check(bad, d, id), null);
console.log(`Aero planner and approval checks passed ${alone ? 'without' : 'with'} reader.js`);
if (!alone) require('node:child_process').execFileSync(process.execPath, [__filename, '--without-reader'], {stdio: 'inherit'});
