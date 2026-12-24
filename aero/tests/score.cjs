/* Compares the finder with the expected answers. Matching is strict: every key word must be in the task. */
module.exports = function score(notes, find, detail) {
  const t = {notes: notes.length, expected: 0, found: 0, missed: 0, invented: 0, wrongWho: 0, wrongDate: 0, badQuote: 0};
  const flat = s => s.replace(/\s+/g, ' ');
  for (const n of notes) {
    const got = find(n.text, {today: '2026-12-24', my: ''}).items.slice(), log = [];
    t.expected += n.want.length;
    for (const g of got) {
      const q = g.quote.split(' | ').join(' ');
      if (!flat(n.text.replace(/\|/g, ' ')).replace(/\*\*/g, '').includes(flat(q))) { t.badQuote++; log.push(`QUOTE ${g.quote}`); }
    }
    for (const [who, words, date] of n.want) {
      const keys = words.toLowerCase().split(' ');
      const hits = got.filter(g => keys.every(k => g.what.toLowerCase().includes(k)));
      const name = g => g.owner.me ? 'me' : g.owner.name || null;
      const hit = hits.find(g => name(g) === who) || hits[0];
      if (!hit) { t.missed++; log.push(`missed   ${who} / ${words} / ${date}`); continue; }
      got.splice(got.indexOf(hit), 1); t.found++;
      if (name(hit) !== who) { t.wrongWho++; log.push(`who      ${words}: ${name(hit)} instead of ${who}`); }
      if ((hit.date || null) !== date) { t.wrongDate++; log.push(`date     ${words}: ${hit.date} instead of ${date} ${hit.dateNote || ''}`); }
    }
    for (const g of got) { t.invented++; log.push(`invented ${g.owner.me ? 'me' : g.owner.name || null} / ${g.what} / ${g.date} <- ${g.quote}`); }
    if (detail && log.length) console.log(`${n.name}\n  ${log.join('\n  ')}`);
  }
  return t;
};
