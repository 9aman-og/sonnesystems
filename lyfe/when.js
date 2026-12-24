/* Lyfe: reads dates, times and repeats out of plain text.
   Runs in the browser with no network access. Checked by tests/when.test.js.

   LyfeWhen.parse("call mum tomorrow 6pm") gives
     { title: "call mum", due: "2026-12-25", time: "18:00", end: "", repeat: null, ... }

   When a phrase has more than one fair reading, `choices` lists them all. The
   first one is what Lyfe will use unless the person picks another. */
(function (root) {
  "use strict";

  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
  const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, "a couple of": 2, half: .5, "half a": .5, "half an": .5 };
  const NTH = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, last: -1 };

  const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  const DAY = "(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
  const NUM = "(\\d{1,3}(?:\\.5)?|a couple of|half an?|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
  const AMPM = "(a\\.?m\\b\\.?|p\\.?m\\b\\.?)";
  const DASH = "(?:-|\\u2013|to|till|until)";
  // US zones follow the clock on the wall there, so "9am EST" in July is still 9 in New York
  const ZONES = {
    utc: 0, gmt: 0, z: 0, ist: 330, pkt: 300, gst: 240, sgt: 480, hkt: 480, jst: 540,
    bst: "Europe/London", cet: "Europe/Paris", cest: "Europe/Paris",
    est: "America/New_York", edt: "America/New_York", et: "America/New_York",
    cst: "America/Chicago", cdt: "America/Chicago", ct: "America/Chicago",
    mst: "America/Denver", mdt: "America/Denver", mt: "America/Denver",
    pst: "America/Los_Angeles", pdt: "America/Los_Angeles", pt: "America/Los_Angeles",
    aest: "Australia/Sydney", aedt: "Australia/Sydney",
  };

  /* ---- calendar arithmetic on plain YYYY-MM-DD strings ---- */
  const two = n => String(n).padStart(2, "0");
  const isoOf = d => d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
  const split = iso => iso.split("-").map(Number);
  const lastOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();          // m is 1 to 12
  const real = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= lastOf(y, m) ? y + "-" + two(m) + "-" + two(d) : null;
  function plusDays(iso, n) {
    const [y, m, d] = split(iso), t = new Date(Date.UTC(y, m - 1, d + n));
    return t.getUTCFullYear() + "-" + two(t.getUTCMonth() + 1) + "-" + two(t.getUTCDate());
  }
  function plusMonths(iso, n, day) {
    const [y, m, d] = split(iso), k = y * 12 + m - 1 + n, yy = Math.floor(k / 12), mm = k - yy * 12 + 1;
    return real(yy, mm, Math.min(day || d, lastOf(yy, mm)));
  }
  const weekday = iso => { const [y, m, d] = split(iso); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const gap = (a, b) => Math.round((Date.UTC(split(b)[0], split(b)[1] - 1, split(b)[2]) - Date.UTC(split(a)[0], split(a)[1] - 1, split(a)[2])) / 864e5);
  const dayIndex = word => DAYS.indexOf(word.slice(0, 3).toLowerCase());
  const monthIndex = word => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;
  const count = word => { const w = word.toLowerCase(); return w in COUNT ? COUNT[w] : Number(w); };
  function nthDay(y, m, nth, day) {
    if (nth > 0) {
      const first = real(y, m, 1);
      return plusDays(first, (day - weekday(first) + 7) % 7 + (nth - 1) * 7);
    }
    const last = real(y, m, lastOf(y, m));
    return plusDays(last, -((weekday(last) - day + 7) % 7));
  }

  /* ---- repeats ----
     { unit: "day"|"week"|"month"|"year", every: 2, days: [1, 3], date: 31, nth: 1, until: iso } */
  function matches(rule, start, iso) {
    if (rule.unit === "week") {
      const days = rule.days && rule.days.length ? rule.days : [weekday(start)];
      if (!days.includes(weekday(iso))) return false;
      const monday = x => plusDays(x, -((weekday(x) + 6) % 7));
      return gap(monday(start), monday(iso)) / 7 % (rule.every || 1) === 0;
    }
    return gap(start, iso) % (rule.every || 1) === 0;
  }
  function nextDate(rule, due, after) {
    const every = Math.max(1, Math.floor(rule.every) || 1);
    const floor = after && after > due ? after : due;
    let next = null;
    if (rule.unit === "month" || rule.unit === "year") {
      const step = rule.unit === "year" ? every * 12 : every, [y, m, d] = split(due);
      const anchor = rule.date || d;
      for (let i = 0; i <= 2400 && !next; i++) {
        const k = y * 12 + m - 1 + i * step, yy = Math.floor(k / 12), mm = k - yy * 12 + 1;
        const at = rule.nth ? nthDay(yy, mm, rule.nth, rule.days[0]) : real(yy, mm, Math.min(anchor, lastOf(yy, mm)));
        if (at > floor) next = at;
      }
    } else {
      for (let i = 1; i <= 3700 && !next; i++) {
        const at = plusDays(floor, i);
        if (matches(rule, due, at)) next = at;
      }
    }
    return next && !(rule.until && next > rule.until) ? next : null;
  }
  const dayLabel = iso => { const [y, m, d] = split(iso); return d + " " + MONTH_NAMES[m - 1] + " " + y; };
  function repeatLabel(rule) {
    if (!rule) return "";
    const n = Math.max(1, Number(rule.every) || 1), list = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
    const until = rule.until ? " until " + dayLabel(rule.until) : "";
    if (rule.nth) return "Every " + (rule.nth < 0 ? "last" : ["", "first", "second", "third", "fourth"][rule.nth]) + " " + DAY_NAMES[rule.days[0]] + " of the month" + until;
    if (rule.unit === "week" && rule.days && rule.days.length) {
      const names = rule.days.join() === "1,2,3,4,5" ? "weekday" : rule.days.length === 7 ? "day" : list(rule.days.map(d => rule.days.length > 1 ? DAY_NAMES[d].slice(0, 3) : DAY_NAMES[d]));
      return (n === 1 ? "Every " : n === 2 ? "Every other " : "Every " + n + " weeks on ") + names + until;
    }
    const tail = rule.unit === "month" && rule.date ? rule.date >= 31 ? " on the last day" : " on the " + ordinal(rule.date) : "";
    return "Every " + (n === 1 ? rule.unit : n + " " + rule.unit + "s") + tail + until;
  }
  const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");

  /* ---- labels ---- */
  function dateLabel(iso, today) {
    const diff = gap(today, iso), [y, m, d] = split(iso);
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    if (diff === -1) return "Yesterday";
    return DAY_NAMES[weekday(iso)].slice(0, 3) + " " + d + " " + MONTH_NAMES[m - 1] + (y !== split(today)[0] ? " " + y : "");
  }
  function timeLabel(time) {
    if (!/^\d{1,2}:\d{2}$/.test(time || "")) return "";
    const [h, m] = time.split(":").map(Number);
    return (h % 12 || 12) + (m ? ":" + two(m) : "") + (h < 12 ? " am" : " pm");
  }
  function describe(r, now) {
    const today = isoOf(now ? new Date(now) : new Date()), out = [];
    if (r.repeat) out.push(repeatLabel(r.repeat));
    if (r.due) out.push((r.repeat ? "from " : "") + (r.repeat ? dateLabel(r.due, today).replace(/^To/, "to") : dateLabel(r.due, today)));
    if (r.time) out.push(timeLabel(r.time) + (r.end ? " to " + timeLabel(r.end) : ""));
    return out.join(", ");
  }

  /* ---- time zones ---- */
  function offsetIn(zone, ms) {
    if (typeof zone === "number") return zone;
    const p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" })
      .formatToParts(new Date(ms)).forEach(x => { p[x.type] = Number(x.value); });
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 6e4);
  }
  function toLocal(iso, minutes, zone) {
    const [y, m, d] = split(iso), wall = Date.UTC(y, m - 1, d, 0, minutes);
    let ms = wall - offsetIn(zone, wall) * 6e4;
    ms = wall - offsetIn(zone, ms) * 6e4;
    const t = new Date(ms);
    return { due: isoOf(t), time: two(t.getHours()) + ":" + two(t.getMinutes()) };
  }

  /* ---- the reader ---- */
  const patterns = new Map();       // compiled once, used on every keystroke
  function parse(input, options) {
    const opt = options || {}, source = String(input == null ? "" : input).slice(0, 2000);
    const now = opt.now ? new Date(opt.now) : new Date(), today = isoOf(now), nowMin = now.getHours() * 60 + now.getMinutes();
    const mdy = opt.order === "mdy";
    const blank = "\u0001";
    let text = source, bad = "", past = false, remind = false;
    let due = null, dueWhy = "", time = null, end = null, zone = null, repeat = null, part = "", soft = null;
    const choices = [];

    const kept = [];
    const cut = (at, length) => { text = text.slice(0, at) + blank.repeat(length) + text.slice(at + length); };
    const bare = s => !s.replace(/\u0001/g, " ").replace(/\b(?:on|by|at|due|before|the|from|starting|and|of|in|for)\b/gi, "").replace(/[\s,.;:!?()-]/g, "");
    const atEnd = i => bare(text.slice(i));
    const atStart = i => bare(text.slice(0, i));
    const lead = (i, re) => re.test(text.slice(0, i));
    const PREP = /(?:^|[\s\u0001,(])(?:on|by|due|before|from|starting|for|until|till)\s*(?:the\s+)?$/i;
    // a time or something already understood sits right beside this spot
    const beside = (i, j) => /\u0001[\s,]*(?:(?:on|at|by)\s+)?$/i.test(text.slice(0, i)) || /^[\s,]*(?:(?:at|on|from|by)\s+)?(?:\u0001|\d{1,2}(?::\d\d|\s*[ap]\.?m\b))/i.test(text.slice(j)) || /^[\s,]*(?:at\s|@\s*)\d/i.test(text.slice(j));
    function take(pattern, use) {
      const re = patterns.get(pattern) || patterns.set(pattern, new RegExp(pattern, "gi")).get(pattern);
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const skip = /^[\s,(]/.test(m[0]) ? 1 : 0;
        const at = m.index + skip, length = m[0].length - skip;
        const used = use(m, at, at + length);
        if (used !== false) { cut(at, length); if (used === "keep") kept.push([at, at + length]); return m; }
        re.lastIndex = m.index + Math.max(1, skip);        // the text is unchanged, so look a little further on
      }
      return null;
    }
    const setDay = (iso, why) => { due = iso; dueWhy = why; };

    /* "remind me to ..." */
    text = text.replace(/^\s*(?:please\s+)?(?:remind me(?: to)?|remember to|don['\u2019]?t forget to)\s+/i, m => { remind = /remind/i.test(m); return blank.repeat(m.length); });

    /* repeats */
    const dayList = s => [...new Set((s.match(new RegExp("\\b" + DAY + "s?\\b", "gi")) || []).map(dayIndex))].sort((a, b) => a - b);
    const several = DAY + "s?(?:\\s*(?:,\\s*and|,|and|&|/)\\s*" + DAY + "s?)*\\b";
    take("\\b(?:on\\s+the\\s+|on\\s+|every\\s+|the\\s+)?(first|second|third|fourth|last|1st|2nd|3rd|4th)\\s+" + DAY + "(\\s+of\\s+(?:every|each|the)\\s+month)?\\b", m => {
      if (!m[3] && (!/^every/i.test(m[0]) || /^(?:second|2nd)$/i.test(m[1]))) return false;
      repeat = { unit: "month", every: 1, nth: NTH[m[1].toLowerCase()], days: [dayIndex(m[2])] };
    });
    if (!repeat) take("\\b(?:on\\s+(?:the\\s+)?)?(?:last day|end) of (?:every|each) month\\b|\\bevery month[ -]end\\b", () => { repeat = { unit: "month", every: 1, date: 31 }; });
    if (!repeat) take("\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(?:every|each)\\s+month\\b|\\b(?:every|each)\\s+month\\s+on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b|\\bmonthly\\s+on\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b|\\b(?:every|each)\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s*(?:and|,|&)\\s*\\d)", m => {
      const d = Number(m[1] || m[2] || m[3] || m[4]);
      if (d < 1 || d > 31) return false;
      repeat = { unit: "month", every: 1, date: d };
    });
    if (!repeat) take("\\b(?:every|each)\\s+(?=\\d{1,2}(?:st|nd|rd|th)?\\s+" + MONTH + "\\b|" + MONTH + "\\s+\\d{1,2}\\b)", () => { repeat = { unit: "year", every: 1 }; });
    if (!repeat) take("\\b(?:every|each)\\s+(?:(other|second|alternate|2nd)\\s+)?" + several, m => { repeat = { unit: "week", every: m[1] ? 2 : 1, days: dayList(m[0]) }; });
    if (!repeat) take("\\b(?:every|each)\\s+(?:(other|second|alternate|\\d{1,3}|two|three|four|five|six)\\s+)?(day|weekday|weekend|week|month|quarter|year|morning|afternoon|evening|night)s?\\b(?:\\s+on\\s+" + several + ")?|\\b(?:on\\s+)?alternate days\\b", m => {
      const word = (m[2] || "day").toLowerCase(), n = /alternate days/i.test(m[0]) ? 2 : m[1] ? /other|second|alternate/i.test(m[1]) ? 2 : count(m[1]) : 1;
      if (!n) return false;
      if (word === "weekday") repeat = { unit: "week", every: 1, days: [1, 2, 3, 4, 5] };
      else if (word === "weekend") repeat = { unit: "week", every: n, days: [6] };
      else if (word === "quarter") repeat = { unit: "month", every: 3 * n };
      else if (["morning", "afternoon", "evening", "night"].includes(word)) { repeat = { unit: "day", every: n }; part = word; }
      else repeat = { unit: word, every: n };
      if (word === "week" && m[3]) repeat.days = dayList(m[0]);
    });
    if (!repeat) take("\\b(?:on\\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)days(?:\\s*(?:,\\s*and|,|and|&)\\s*" + DAY + "s)*\\b", (m, i, j) => {
      if (!atEnd(j) && !/^\s*(?:at|from|starting|until|@|\d)\b/i.test(text.slice(j)) || atStart(i) && atEnd(j)) return false;
      repeat = { unit: "week", every: 1, days: dayList(m[0]) };
    });
    if (!repeat) take("\\b(daily|weekly|fortnightly|monthly|quarterly|yearly|annually|(?:on )?weekdays|(?:on )?weekends)\\b(?:\\s+on\\s+" + several + ")?", (m, i, j) => {
      const word = m[1].toLowerCase().replace(/^on /, "");
      if (!atEnd(j) && !/^\s*(?:at|from|starting|until|@|\d|on)\b/i.test(text.slice(j))) return false;
      if (atStart(i) && atEnd(j) || /\b(?:once|twice|thrice|times|a)\s+$/i.test(text.slice(0, i))) return false;
      repeat = { daily: { unit: "day", every: 1 }, weekly: { unit: "week", every: 1 }, fortnightly: { unit: "week", every: 2 }, monthly: { unit: "month", every: 1 }, quarterly: { unit: "month", every: 3 }, yearly: { unit: "year", every: 1 }, annually: { unit: "year", every: 1 }, weekdays: { unit: "week", every: 1, days: [1, 2, 3, 4, 5] }, weekends: { unit: "week", every: 1, days: [6] } }[word];
      if (m[2]) repeat.days = dayList(m[0]);
    });

    /* written dates */
    function written(y, m, d, i, j, given) {
      if (y != null && y < 100) y += 2000;
      if (y != null && (y < 1970 || y > 2199)) return false;
      let iso;
      if (y != null) iso = real(y, m, d);
      else {
        const year = split(today)[0];
        for (let k = 0; k < 9 && (!iso || iso < today); k++) iso = real(year + k, m, d);
        const missed = real(year, m, d);
        if (iso && missed && missed < today && gap(missed, today) <= 45) soft = [iso, missed];
      }
      if (!iso) { if (m >= 1 && m <= 12 && d <= 31 || given) bad = source.slice(i, j).trim(); return false; }
      setDay(iso, "date");
      past = iso < today;
      return true;
    }
      const SPAN = "\\s*(?:-|\\u2013|to|till|until)\\s*", NTHS = "(?:st|nd|rd|th)?";
    take("\\b(\\d{1,2})" + NTHS + "(?:\\s+" + MONTH + ")?" + SPAN + "(\\d{1,2})" + NTHS + "\\s+" + MONTH + "\\b", (m, i, j) => {
      if (+m[3] > 31 || !written(null, monthIndex(m[2] || m[4]), +m[1], i, j)) return false;
      return "keep";
    });
    if (!due && !bad) take("\\b" + MONTH + "\\s+(\\d{1,2})" + NTHS + SPAN + "(?:" + MONTH + "\\s+)?(\\d{1,2})" + NTHS + "\\b(?!:|\\s*[ap]\\.?m\\b)", (m, i, j) => +m[4] <= 31 && written(null, monthIndex(m[1]), +m[2], i, j) ? "keep" : false);
    if (!due && !bad) take("\\b(\\d{4})-(\\d{1,2})-(\\d{1,2})(?:[T ](?=\\d{2}:\\d{2}))?(?!\\d)", (m, i, j) => written(+m[1], +m[2], +m[3], i, j, true));
    if (!due && !bad) take("\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+" + MONTH + "\\b(?:,?[\\s-]*(?:'|\\u2019)?(\\d{4}|\\d{2})(?![\\d:.]|\\s*[ap]\\.?m\\b|\\s*hrs?\\b))?", (m, i, j) => {
      // "12 may help" is not a date; "12 May" at the end or before a time is
      if (/^may$/.test(m[2]) && !m[3] && !atEnd(j) && !lead(i, PREP) && !beside(i, j)) return false;
      return written(m[3] ? +m[3] : null, monthIndex(m[2]), +m[1], i, j);
    });
    if (!due && !bad) take("\\b" + MONTH + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:.]\\d|\\s*[ap]\\.?m\\b)(?:,?\\s+(\\d{4})\\b(?!\\s*hrs?\\b))?", (m, i, j) => !(/^(?:may|march)$/.test(m[1]) && !m[3] && !atStart(i) && !atEnd(j) && !lead(i, PREP) && !beside(i, j)) && written(m[3] ? +m[3] : null, monthIndex(m[1]), +m[2], i, j));
    if (!due && !bad) take("(?:^|[\\s,(])(\\d{1,2})([/.-])(\\d{1,2})(?:\\2(\\d{4}|\\d{2}))?(?![\\d/]|[.-]\\d)", (m, i, j) => {
      const a = +m[1], b = +m[3], year = m[4] ? +m[4] : null;
      if (year == null) {
        if (m[2] !== "/" || a === 24 && b === 7) return false;
        const named = new RegExp("\\b" + DAY + "[\\s,]*$", "i").test(text.slice(0, i));
        if (!lead(i, PREP) && !named && !(!atStart(i) && (atEnd(j) || beside(i, j))) && !(atStart(i) && Math.max(a, b) > 12)) return false;
        if (a > 31 || b > 31 || a > 12 && b > 12) return false;
      }
      const dmy = b <= 12, usa = a <= 12;
      if (!dmy && !usa) { bad = m[0].trim(); return false; }
      const first = dmy && usa ? mdy ? [a, b] : [b, a] : dmy ? [b, a] : [a, b];
      if (!written(year, first[0], first[1], i, j, true)) return false;
      if (dmy && usa && a !== b) {
        const chosen = due, other = [first[1], first[0]], wasPast = past, wasSoft = soft;
        if (written(year, other[0], other[1], i, j)) choices.push({ kind: "date", due: chosen }, { kind: "date", due });
        due = chosen; past = wasPast; soft = wasSoft && null;
      }
      return true;
    });
    if (due && dueWhy === "date") {
      // "Monday 4 Jan": the date wins. If the two disagree, offer both.
      take("\\b(?:on\\s+)?" + DAY + "\\b[\\s,]*(?=\\u0001)|\\u0001[\\s,]*\\(?" + DAY + "\\b\\)?", (m, i) => {
        const d = dayIndex(m[1] || m[2]);
        if (/\blast\s*$/i.test(text.slice(0, i))) return false;
        if (d !== weekday(due)) {
          const other = plusDays(today, (d - weekday(today) + 7) % 7 || 7);
          choices.push({ kind: "date", due }, { kind: "date", due: other });
        }
      });
    }

    if (due) take("\\b(?:the\\s+)?(?:" + NUM + "\\s+)?(day|week|month)s?\\s+before\\s+(?:the\\s+)?(?=\\u0001)", m => {
      const n = m[1] ? count(m[1]) : 1;
      if (n % 1) return false;
      due = /^m/i.test(m[2]) ? plusMonths(due, -n) : plusDays(due, -n * (/^w/i.test(m[2]) ? 7 : 1));
      choices.length = 0; soft = null;
    });

    /* words for days */
    const eve = d => { setDay(d, "word"); };
    const near = !due && !bad;
    if (near) take("\\bday after (?:tomorrow|tmrw|tmr|tmw)\\b", () => eve(plusDays(today, 2)));
    if (near && !due) take("\\b(?:in\\s+|after\\s+)?" + NUM + "\\s+weeks?\\s+from\\s+(?:(today|now|tomorrow)|" + DAY + ")\\b", m => {
      const n = count(m[1]) * 7, base = m[3] ? plusDays(today, (dayIndex(m[3]) - weekday(today) + 7) % 7 || 7) : plusDays(today, /tom/i.test(m[2]) ? 1 : 0);
      eve(plusDays(base, n));
    });
    if (near && !due) take("\\b(?:in|within|after)\\s+(?:the next\\s+)?" + NUM + "\\s*(min(?:ute)?s?|hours?|hrs?|days?|weeks?|months?|years?)\\b(?:\\s+time)?|\\b" + NUM + "\\s+(days?|weeks?|months?|years?|hours?|minutes?)\\s+from\\s+(?:now|today)\\b", (m, i, j) => {
      if (/^after/i.test(m[0]) && !atEnd(j)) return false;
      const n = count(m[1] || m[3]), unit = (m[2] || m[4]).toLowerCase();
      if (!Number.isFinite(n)) return false;
      if (/^(?:min|h)/.test(unit)) {
        const t = new Date(now.getTime() + n * (/^m/.test(unit) ? 6e4 : 36e5));
        setDay(isoOf(t), "exact");
        time = t.getHours() * 60 + t.getMinutes();
      } else if (n % 1) return false;
      else if (/^d/.test(unit)) eve(plusDays(today, n));
      else if (/^w/.test(unit)) eve(plusDays(today, n * 7));
      else eve(plusMonths(today, /^y/.test(unit) ? n * 12 : n));
    });
    const PART = "(?:\\s+(morning|afternoon|evening|night|noon|midnight))?";
    if (near && !due) take("\\b(tomorrow|tmrw|tmr|tmw)\\b(?!['\\u2019]s)" + PART, m => { eve(plusDays(today, 1)); part = m[2] || part; });
    if (near && !due) take("\\btonight\\b", () => { eve(today); part = "night"; });
    if (near && !due) take("\\bthis\\s+(morning|afternoon|evening)\\b", m => { eve(today); part = m[1]; });
    if (near && !due) take("\\b(?:today\\b(?!['\\u2019]s)" + PART + "|eod\\b|(?:the\\s+)?end of (?:the\\s+)?day\\b)", m => { eve(today); part = m[1] || part; });
    if (near && !due) take("\\byesterday\\b(?!['\\u2019]s)", () => { eve(plusDays(today, -1)); past = true; });
    if (near && !due && !repeat) take("\\b(?:the\\s+)?(?:end of (?:the |this )?month|month[ -]end|eom)\\b", () => eve(real(split(today)[0], split(today)[1], lastOf(split(today)[0], split(today)[1]))));
    if (near && !due && !repeat) take("\\b(?:the\\s+)?end of (?:the |this )?week\\b", () => eve(plusDays(today, (5 - weekday(today) + 7) % 7)));
    if (near && !due) take("\\b(?:on\\s+)?(?:(this|the|next)\\s+)weekend\\b", m => {
      const wd = weekday(today), sat = wd === 0 ? today : plusDays(today, 6 - wd);
      eve(/next/i.test(m[1]) ? plusDays(wd === 0 ? plusDays(today, 6) : sat, wd === 0 ? 0 : 7) : sat);
    });
    if (near && !due) take("\\bnext\\s+(week|month|year)\\b(?!['\\u2019]s)", m => {
      const [y, mo] = split(today);
      if (/^w/i.test(m[1])) eve(plusDays(today, 7 - (weekday(today) + 6) % 7));
      else if (/^m/i.test(m[1])) eve(plusMonths(real(y, mo, 1), 1));
      else eve(real(y + 1, 1, 1));
    });

    /* times */
    const clock = (h, m, ap) => {
      h = Number(h); m = Number(m || 0);
      if (m > 59) return null;
      if (ap) { if (h < 1 || h > 12) return null; h = h % 12 + (/^p/i.test(ap) ? 12 : 0); }
      return h > 23 ? null : h * 60 + m;
    };
    let guess = false;
    const zoneTail = "(?:\\s*(UTC|GMT)\\s*([+-]\\d{1,2})(?::?(\\d{2}))?|\\s*(utc|gmt|ist|pkt|gst|sgt|hkt|jst|bst|cet|cest|est|edt|cst|cdt|mst|mdt|pst|pdt|aest|aedt|ET|CT|MT|PT)\\b)?";
    const readZone = (m, k) => {
      if (m[k]) zone = (Math.abs(+m[k + 1]) * 60 + Number(m[k + 2] || 0)) * (+m[k + 1] < 0 ? -1 : 1);
      else if (m[k + 3] && !(/^(?:et|ct|mt|pt)$/i.test(m[k + 3]) && m[k + 3] !== m[k + 3].toUpperCase())) zone = ZONES[m[k + 3].toLowerCase()];
    };
    const half = h => h >= 1 && h <= 6 ? 12 : 0;    // 1 to 6 with no am or pm is read as the afternoon
    const late = () => /night|evening|afternoon/.test(part) || /\b(?:dinner|supper|drinks|party)\b/i.test(source);
    const guessHour = h => late() && h < 12 ? h + 12 : h + half(h);
    if (time == null) take("\\b(?:(from|between)\\s+|at\\s+|@\\s*)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*" + AMPM + "?\\s*" + DASH.replace(")", "|and)") + "\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*" + AMPM + "?(?![\\d/%])" + zoneTail, m => {
      if (/\band\b/i.test(m[0]) && !/between/i.test(m[1] || "")) return false;
      if (!m[4] && !m[7] && !(m[3] && m[6] && /:/.test(m[0])) && !m[1]) return false;
      let b = clock(m[5], m[6], m[7]), a = clock(m[2], m[3], m[4] || null);
      if (a == null || b == null) return false;
      if (!m[4] && m[7]) { a = clock(m[2], m[3], m[7]); if (a == null) return false; if (a >= b) a = (a + 720) % 1440; }
      if (m[4] && !m[7]) { while (b <= a && b + 720 < 1440) b += 720; }
      if (!m[4] && !m[7] && !/^0/.test(m[2])) { const h = m[3] && +m[2] > 6 && !late() ? +m[2] : guessHour(+m[2]); guess = !m[3] && +m[2] <= 12 && !part; a = h * 60 + Number(m[3] || 0); if (b <= a && b + 720 < 1440) b += 720; }
      if (b <= a) return false;
      time = a; end = b; readZone(m, 8);
    });
    const AT = "(?:\\b(?:at|by|around|for|before|after)\\s+|@\\s*)?";
    if (time == null) take(AT + "\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*" + AMPM + "(?![\\w])" + zoneTail, m => {
      const t = clock(m[1], m[2], m[3]);
      if (t == null) return false;
      time = t; readZone(m, 4);
    });
    if (time == null) take(AT + "\\b([01]\\d|2[0-3]):?([0-5]\\d)\\s*(?:hrs?|hours)\\b\\.?" + zoneTail, m => { time = clock(m[1], m[2]); readZone(m, 3); });
    if (time == null) take("(?:\\bat\\s+|@\\s*)([01]\\d|2[0-3])([0-5]\\d)\\b", (m, i, j) => { if (!atEnd(j) && !beside(i, j)) return false; time = clock(m[1], m[2]); });
    if (time == null) take(AT + "\\b([01]?\\d|2[0-3]):([0-5]\\d)\\b(?!:)" + zoneTail, m => {
      const h = +m[1], sure = h === 0 || h > 6 && !late() || h > 12 || /^0/.test(m[1]);
      readZone(m, 3);
      time = (sure || zone != null ? h : guessHour(h)) * 60 + +m[2];
      guess = !sure && zone == null && !part;
    });
    if (time == null) take("(?:\\bat\\s+|@\\s*)(\\d{1,2})(?:\\.([0-5]\\d))?(?:\\s*o['\\u2019]?clock)?(?![\\d:/%]|[.,]\\d|st\\b|nd\\b|rd\\b|th\\b)", (m, i, j) => {
      const h = +m[1], rest = text.slice(j);
      if (h > 23 || h < 1) return false;
      if (!atEnd(j) && !/^\s*(?:[,;.]|\u0001|sharp\b|with\b|for\b|on\b|to\b|in\b|at\b|and\b|today\b|tomorrow\b|about\b)/i.test(rest) && !new RegExp("^\\s*" + DAY + "\\b", "i").test(rest)) return false;
      time = (h <= 12 ? guessHour(h) : h) * 60 + Number(m[2] || 0);
      guess = h <= 12 && !part;
    });
    if (time == null) take("\\b(?:at|by|@)\\s+(noon|midday|midnight)\\b", m => { time = /mid(?!d)/i.test(m[1]) ? 1439 : 720; });
    if (time == null && due) take("\\b(noon|midday|midnight)\\b", (m, i, j) => { if (!atEnd(j) && !beside(i, j)) return false; time = /mid(?!d)/i.test(m[1]) ? 1439 : 720; });
    if (time != null && end == null) take("\\bfor\\s+" + NUM + "\\s*(hours?|hrs?|h|min(?:ute)?s?)\\b", (m, i) => {
      if (!/\u0001/.test(text.slice(0, i)) && !atStart(i)) return false;
      const n = count(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
      if (!(n > 0) || time + n > 1439) return false;
      end = time + n;
    });

    /* days of the week, once the times are out of the way */
    if (!due && !repeat && !bad) {
      take("\\b(?:on\\s+|by\\s+|due\\s+)?(?:(this|next|coming|last)\\s+)?" + DAY + "\\b(?!['\\u2019]s)(?:\\s+(morning|afternoon|evening|night|noon))?", (m, i, j) => {
        const word = m[2], short = /^(?:sun|sat|mon|wed)$/i.test(word), how = (m[1] || "").toLowerCase();
        const led = /^(?:on|by|due)\s/i.test(m[0]) || !!how || lead(i, PREP), edge = atEnd(j) || atStart(i);
        if (how === "last") return false;
        if (!led && !beside(i, j) && !m[3]) {
          if (!edge || /\b(?:the|a|an|my|our|his|her)\s+$/i.test(text.slice(0, i))) return false;
          if (short && !/^[A-Z]/.test(word)) return false;
          // "Friday Night Lights" and "Monday blues playlist" are names, not dates
          if (atStart(i) && !atEnd(j) && /^\s*(?:[A-Z]|['\u2019])/.test(text.slice(j)) && /^\s*[A-Z][a-z]+\s+[A-Z]/.test(text.slice(j))) return false;
        }
        if (m[3] && !led && /^[A-Z]/.test(m[3]) && /^\s+[A-Z]/.test(text.slice(j))) return false;
        const d = dayIndex(word), wd = weekday(today), ahead = (d - wd + 7) % 7;
        if (how === "next") {
          const target = plusDays(today, 7 - (wd + 6) % 7 + (d + 6) % 7);
          setDay(target, "day");
          const close = plusDays(today, ahead || 7);
          if (close !== target) choices.push({ kind: "date", due: target }, { kind: "date", due: close });
        } else if (ahead === 0 && how !== "this" && how !== "coming") {
          setDay(plusDays(today, 7), "day");
          choices.push({ kind: "date", due }, { kind: "date", due: today });
        } else setDay(plusDays(today, ahead), "day");
        if (m[3]) part = m[3];
      });
    }
    /* "on the 5th" */
    if (!due && !repeat && !bad) take("\\b(?:on|by|due|before)\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\b", (m, i, j) => {
      if (!atEnd(j) && !beside(i, j) && !/^\s*(?:of this month|with|at|to|for)\b/i.test(text.slice(j))) return false;
      const d = +m[1]; let [y, mo] = split(today), iso = null;
      for (let k = 0; k < 13 && (!iso || iso < today); k++) { iso = real(y, mo, d); if (++mo > 12) { mo = 1; y++; } }
      if (!iso) return false;
      setDay(iso, "date");
    });
    if (time == null && !part) take("\\bin the\\s+(morning|afternoon|evening)\\b", (m, i, j) => { if (!atEnd(j)) return false; part = m[1]; });

    /* put it together */
    if (time == null && part) {
      time = { morning: 540, noon: 720, afternoon: 900, evening: 1080, night: 1200, midnight: 1439 }[part.toLowerCase()];
    } else if (time != null && /night|evening|afternoon/i.test(part) && time < 720 && !/\d\s*a\.?m/i.test(source)) {
      time += 720; if (end != null && end < time) end += 720;
      guess = false;
    }
    if (repeat) {
      const until = take("\\b(?:until|till|ending)\\s*(?=\\u0001)", () => {});
      if (until && due) { repeat.until = due; due = null; past = false; }
      let first = due || today;
      const hits = iso => repeat.nth ? iso === nthDay(split(iso)[0], split(iso)[1], repeat.nth, repeat.days[0])
        : repeat.unit === "month" && repeat.date ? split(iso)[2] === Math.min(repeat.date, lastOf(split(iso)[0], split(iso)[1]))
          : repeat.unit === "week" && repeat.days ? repeat.days.includes(weekday(iso)) : true;
      if (!due && time != null && time <= nowMin && zone == null && hits(today)) first = plusDays(today, 1);
      for (let k = 0; k < 400 && !hits(first); k++) first = plusDays(first, 1);
      setDay(first, dueWhy || "repeat");
    } else if (!due && time != null) {
      setDay(time > nowMin || zone != null ? today : plusDays(today, 1), "time");
      if (zone != null && toLocal(due, time, zone).due + toLocal(due, time, zone).time < today + two(now.getHours()) + ":" + two(now.getMinutes())) due = plusDays(due, 1);
      if (due !== today && !part) choices.push({ kind: "date", due }, { kind: "date", due: today });
    }
    if (time != null && zone != null && due) {
      const span = end != null ? end - time : 0, at = toLocal(due, time, zone);
      due = at.due; time = split(at.time.replace(":", "-") + "-0")[0] * 60 + Number(at.time.slice(3));
      end = span ? Math.min(1439, time + span) : null;
    }
    const hhmm = t => t == null ? "" : two(Math.floor(t / 60)) + ":" + two(t % 60);
    if (guess && time != null && zone == null) {
      const other = (time + 720) % 1440;
      if (!choices.some(c => c.kind === "date")) choices.push({ kind: "time", due, time: hhmm(time) }, { kind: "time", due, time: hhmm(other) });
    }
    if (soft && !choices.length && due === soft[0]) choices.push({ kind: "date", due: soft[0] }, { kind: "date", due: soft[1] });
    if (due) past = due < today || due === today && time != null && time < nowMin;

    /* what is left is the title */
    let title = source;
    if (due || remind || repeat) {
      title = "";
      for (let i = 0; i < source.length; i++) title += text[i] === blank && !kept.some(k => i >= k[0] && i < k[1]) ? blank : source[i];
      title = title.replace(/[\s,;:(-]*(?:\b(?:on|by|due|at|before|from|starting|for|and|the|until|till|every)\b[\s,:(-]*)*\u0001+(?:[\s,;)-]*\u0001+)*/gi, m => /[^\s\u0001]/.test(m) || /\s/.test(m) ? " " : "")
        .replace(/\u0001/g, " ").replace(/\s{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").trim()
        .replace(/^(?:on|by|at|due|to|and)\s+(?=\S)/i, m => atStart(0) && /^to/i.test(m) ? "" : m)
        .replace(/[\s,;:-]+$/, "").replace(/^[\s,;:-]+/, "");
      title = title.replace(/\s+(?:on|by|at|due|from|until)$/i, "");
    }
    return {
      title: title.trim(), due, time: due ? hhmm(time) : "", end: due ? hhmm(end) : "", repeat, remind,
      past, bad, choices: choices.map(c => Object.assign({}, c)), understood: !!(due || repeat),
    };
  }

  const api = { parse, describe, nextDate, repeatLabel, dateLabel, timeLabel, plusDays, plusMonths, weekday, gap };
  root.LyfeWhen = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
