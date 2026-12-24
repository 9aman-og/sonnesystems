/* Run: node aero/tests/promises.test.cjs [-v]
   Two readers look at pasted notes: the rules in promises.js and those in reader.js.

   Notes the shipped finder was not adjusted to, 24 December 2026, run once with these files:
     50 invented notes with 131 promises, from the held-out set of PlanBench.
     Both readers:  123 found, 8 missed, 11 wrongly suggested, 1 wrong name, 0 wrong dates,
                    12 names or dates left empty. 25 of 50 notes needed no correction.
     First alone:    91 found, 40 missed, 11 wrongly suggested, 6 wrong names, 0 wrong dates.
     The author of those notes also wrote the second reader, which flatters this result.

   How each reader did alone on the other author's notes, with one scorer for both:
     First on PlanBench:   91 of 131 found, 11 wrongly suggested, 16 of 50 notes fully right.
     Second on the 50 notes below: 116 of 162 found, 6 wrongly suggested, 7 wrong names,
                           7 wrong dates, 16 of 50 notes fully right.

   The 50 notes below were used to adjust the first reader, so its results here only guard
   against mistakes in later changes. */
const assert = require('node:assert/strict');
const P = require('../promises.js'), notes = require('./notes.cjs'), score = require('./score.cjs');
const find = P.find;
const total = {expected: 0, found: 0, missed: 0, invented: 0, wrongWho: 0, wrongDate: 0, badQuote: 0};
for (const set of ['tune', 'fresh', 'final', 'last']) {
  const r = score(notes.filter(n => n.set === set), find, process.argv.includes('-v'));
  for (const k of Object.keys(total)) total[k] += r[k];
  console.log(`${set.padEnd(6)} ${r.notes} notes, ${r.expected} promises: ${r.found} found, ${r.missed} missed, ${r.invented} wrongly suggested, ${r.wrongWho} wrong name, ${r.wrongDate} wrong date`);
}
assert.equal(total.badQuote, 0, 'every quote must be in the notes word for word');
assert.equal(total.wrongWho + total.wrongDate, 0, 'an unclear name or date must stay empty');
assert.ok(total.invented <= 1 && total.missed <= 7, 'worse than on 24 December 2026');

// With the second reader: nothing found before is lost, and no name or date is guessed.
const alone = one => P.read(one.text, {today: '2026-12-24', my: ''}).items.length;
const before = notes.reduce((n, x) => n + alone(x), 0);
require('../reader.js');
const both = score(notes, P.find, process.argv.includes('-v'));
console.log(`both readers on all 50: ${both.found} of ${both.expected} found, ${both.missed} missed, ${both.invented} wrongly suggested, ${both.wrongWho + both.wrongDate} names or dates left empty`);
assert.ok(both.found >= total.found && both.invented <= 2 && both.badQuote === 0);
for (const n of notes) for (const p of P.find(n.text, {today: '2026-12-24', my: ''}).items) {
  const wants = n.want.filter(([, words]) => words.toLowerCase().split(' ').every(w => p.what.toLowerCase().includes(w)));
  if (!wants.length) continue;
  if (p.owner.name || p.owner.me) assert.ok(wants.some(w => w[0] === (p.owner.me ? 'me' : p.owner.name)), `wrong name shown in ${n.name}: ${p.what}`);
  if (p.date) assert.ok(wants.some(w => w[2] === p.date), `wrong date shown in ${n.name}: ${p.what}`);
}
// When the readers differ, the field is empty and says so.
const split = P.combine([{what: 'Send the plan', quote: 'x', owner: {me: false, name: 'Ana', note: ''}, date: '2027-01-08'}], [{what: 'Send plan', quote: 'x', owner: {me: false, name: 'Ben', note: ''}, date: '2027-01-15'}]);
assert.equal(split.length, 1); assert.equal(split[0].owner.name, ''); assert.match(split[0].owner.note, /Ana or Ben/); assert.equal(split[0].date, null); assert.match(split[0].dateNote, /two dates/);

// Unclear things stay empty and say why.
const one = (text, options) => find(text, {today: '2026-12-24', ...options}).items;
const [a] = one('Raj will send the vendor list soon.');
assert.deepEqual([a.date, a.dateNote], [null, '“soon” is not an exact date.']);
const [b] = one('She will send the numbers on 3/4.');
assert.equal(b.owner.name, ''); assert.match(b.owner.note, /“she”/); assert.equal(b.date, null);
assert.equal(one('Tom will ring the bank by Thursday.')[0].date, null, 'a weekday that is today is unclear');
assert.equal(one('Tom will ring the bank tomorrow.', {date: '2026-12-22'})[0].date, '2026-12-23', 'dates follow the day of the meeting');
assert.equal(one('Will Priya send the file? Priya will not send the file. Priya sent the file.').length, 0);
assert.equal(one('').length, 0);
assert.ok(find('Sam will call Priya. '.repeat(5000), {today: '2026-12-24'}).items.length >= 1);
console.log('Promise finder checks passed');
