/* Date and time reading. Run: node lyfe/tests/when.test.js [-v]
   main and found were used to build the parser. aside was not: it scored 40 of 42
   the first time it was run.
   Every phrase is checked in seven time zones. */
"use strict";
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { main, aside, found } = require("./when.phrases.js");
const ZONES = ["Asia/Kolkata", "America/New_York", "America/Los_Angeles", "Europe/London", "Australia/Sydney", "Pacific/Kiritimati", "UTC"];

const rule = r => !r ? "" : r.unit + "/" + r.every + (r.nth ? "/" + (r.nth < 0 ? "last" : ["", "1st", "2nd", "3rd", "4th"][r.nth]) + r.days[0] : r.days ? "/" + r.days.join() : r.date ? "/" + r.date : "");
function check(When, row) {
  const [phrase, title, due, time, extra = {}] = row;
  const r = When.parse(phrase, { now: extra.now || "2026-12-24T10:00", order: extra.order || "dmy" });
  const got = { title: r.title, due: r.due, time: r.time, end: r.end, repeat: rule(r.repeat), ask: r.choices.length > 0, past: r.past, remind: r.remind, bad: !!r.bad };
  const want = { title, due, time, end: extra.end || "", repeat: extra.repeat || "", ask: !!extra.ask, past: !!extra.past, remind: !!extra.remind, bad: !!extra.bad };
  const wrong = Object.keys(want).filter(k => want[k] !== got[k]);
  return wrong.length ? phrase + "  ->  " + wrong.map(k => k + ": wanted " + JSON.stringify(want[k]) + ", got " + JSON.stringify(got[k])).join("; ") : "";
}

if (process.env.LYFE_ZONE) {
  const When = require("../when.js"), zone = process.env.LYFE_ZONE;
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone.replace("Calcutta", "Kolkata"), zone);
  const run = rows => {
    const fit = rows.filter(r => (r[4] && r[4].zone || (/\b(?:EST|PST|UTC|GMT|IST)\b/.test(r[0]) ? "Asia/Kolkata" : zone)) === zone);
    return { total: fit.length, wrong: fit.map(r => check(When, r)).filter(Boolean) };
  };
  process.stdout.write(JSON.stringify({ main: run(main), aside: run(aside), found: run(found) }));
} else {
  const When = require("../when.js");
  let failed = 0;
  for (const zone of ZONES) {
    const p = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: zone, LYFE_ZONE: zone }), encoding: "utf8" });
    if (p.status) { console.error(p.stderr); process.exit(1); }
    const out = JSON.parse(p.stdout);
    for (const part of ["main", "aside", "found"]) {
      const { total, wrong } = out[part];
      failed += wrong.length;
      console.log(zone.padEnd(20), part.padEnd(5), (total - wrong.length) + " of " + total);
      if (wrong.length && (zone === ZONES[0] || process.argv.includes("-v"))) wrong.forEach(w => console.log("   ", w));
    }
  }

  /* repeats: the next date after finishing one */
  const next = (r, due, after) => When.nextDate(r, due, after);
  assert.equal(next({ unit: "day", every: 1 }, "2026-12-24", "2026-12-24"), "2026-12-25");
  assert.equal(next({ unit: "day", every: 1 }, "2026-12-20", "2026-12-24"), "2026-12-25", "a daily task that slipped does not pile up");
  assert.equal(next({ unit: "day", every: 3 }, "2026-12-20", "2026-12-24"), "2026-12-26", "every 3 days keeps its rhythm");
  assert.equal(next({ unit: "week", every: 1, days: [1] }, "2026-12-28", "2026-12-24"), "2027-01-04", "finishing early still moves on one step");
  assert.equal(next({ unit: "week", every: 1, days: [1, 3, 5] }, "2026-12-25", "2026-12-25"), "2026-12-28");
  assert.equal(next({ unit: "week", every: 2, days: [2] }, "2026-12-29", "2026-12-29"), "2027-01-12");
  assert.equal(next({ unit: "month", every: 1, date: 31 }, "2027-01-31", "2027-01-31"), "2027-02-28", "month end in February");
  assert.equal(next({ unit: "month", every: 1, date: 31 }, "2027-02-28", "2027-02-28"), "2027-03-31", "and back to the 31st");
  assert.equal(next({ unit: "month", every: 1, nth: 1, days: [5] }, "2027-01-01", "2027-01-01"), "2027-02-05", "first Friday");
  assert.equal(next({ unit: "month", every: 1, nth: -1, days: [5] }, "2027-01-29", "2027-01-29"), "2027-02-26", "last Friday");
  assert.equal(next({ unit: "year", every: 1, date: 29 }, "2028-02-29", "2028-02-29"), "2029-02-28", "29 February in a normal year");
  assert.equal(next({ unit: "week", every: 1, days: [1], until: "2027-01-05" }, "2027-01-04", "2027-01-04"), null, "a repeat can end");

  /* never throws, never loses the words, whatever is typed */
  const words = ["at", "5", "12/13", "31/2", "every", "Monday", "tomorrow", "to", "3-4pm", "for", "2", "hours", "in", "a", "week", "from", "the", "1st", "of", "month", "until", "9:75", "25:00", "June", "", "note", "99/99/9999", "\u0001", "UTC", "noon", "0", "last", "day"];
  let seed = 11;
  const any = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let i = 0; i < 20000; i++) {
    const phrase = Array.from({ length: 1 + any(8) }, () => words[any(words.length)]).join(" ");
    const r = When.parse(phrase, { now: "2026-12-31T23:30" });
    assert.ok(r.due === null || /^\d{4}-\d\d-\d\d$/.test(r.due) && When.plusDays(r.due, 0) === r.due, phrase);
    assert.ok(/^(?:|([01]\d|2[0-3]):[0-5]\d)$/.test(r.time), phrase + " " + r.time);
    if (!r.understood && !r.remind) assert.equal(r.title, phrase.trim());
  }
  if (failed) { console.error(failed + " phrases were misread"); process.exit(1); }
  console.log("Dates, times and repeats passed");
}
