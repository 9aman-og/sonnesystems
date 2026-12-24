/* Finds promises in pasted notes: what, who owes it, by when, and the exact
   sentence it came from. Plain rules, no model, no network, nothing is saved.
   When the notes do not say who or when, the field stays empty and is marked.
   It can miss things: see aero/tests/promises.test.cjs for measured results. */
(function (root) {
'use strict';
if (root.AeroPromises) return;
const P = root.AeroPlanner || (typeof require !== 'undefined' && require('./planner.js'));

/* Things a person can take on. Kept to verbs so that "sales will rise" is not a promise. */
const VERBS = new Set(`accept add address adjust agree amend analyse analyze announce answer apply appoint approve arrange ask assemble assess assign attach attend audit bake book borrow bring brief build buy calculate call cancel change charge chase check choose circulate clean clear close collect compare compile complete compress confirm connect contact convert coordinate copy correct cost cover create cut deal decide define deliver demo deploy design develop discuss distribute document download draft draw drive drop edit email enable engage escalate estimate evaluate examine exclude expand explain explore export extend extract fetch file fill finalise finalize find finish fix flag follow forward gather get give go hand handle help hire host identify implement import improve include inform inspect install integrate interview introduce investigate invite invoice issue join keep label launch lead learn lend let list load log look make manage map mark measure meet mend merge message migrate mock monitor move negotiate notify obtain offer open order organise organize outline own pack paint pay phone pick pilot place plan plant post prepare present print prioritise prioritize process procure produce proofread propose prototype provide publish pull purchase push put raise read rebuild recheck reconcile record recruit redesign redo reduce refactor refund register rehearse remind remove rename renew reorder repaint repair replace reply report request rerun research reschedule reserve resolve respond restart restock restore retest return review revise rewrite ring run save schedule scope secure sell send set share ship shorten show sign simplify sketch solve sort source speak split start stop store submit suggest summarise summarize supply survey switch take talk teach tell test thank tidy trace track train transcribe transfer translate try type unblock advertise calibrate capture carry chair coach code comment commission compose conduct consolidate construct convene cook count debug decorate delegate delete demonstrate deposit describe direct disable dispatch display dispose do donate edit empty enrol ensure enter establish exchange execute feed film gather generate grade grant guide hang hold insert insure iron lay load locate lock lower mail maintain mow nominate operate optimise optimize oversee pass perform photograph photocopy pitch plug polish practise practice prep prune query quote rate reach rebook recommend recover recycle refill refresh reinstall reissue release relocate remake rent reopen repeat reprint resend reset rework roll sample scan screen script seal search serve service settle sew shoot shop shortlist sit specify staff stamp stick stock study supervise support swap sweep sync tag tackle text tie tighten transport treat trim tune turn unlock unpack volunteer walk warn water weigh wire withdraw zip update upgrade upload validate verify visit wash work wrap write`.split(' '));
const verbForm = [...VERBS].sort((a, b) => b.length - a.length).join('|');
const HELPER = "(?:also |then |now |first |still |just |please |personally |all |both |each |kindly )*";

/* Capitalised words that are not people. */
const NOT_NAMES = new Set(`the a an this that these those it there here what when where why how who which if and but or so then also next last first please thanks thank yes no ok okay sure great good hi hello hey dear best regards action actions item items decision decisions note notes agenda minutes summary status update updates meeting call project team budget date dates time venue location weather question questions idea ideas feedback design timeline follow ups up apologies attendees present absent today tomorrow tonight yesterday monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec invitations need needs still done safety roof plumbing electrics price prices sales launch demo report website newsletter subscribers owner due everyone someone somebody anyone nobody everybody neither either both we i you he she they my our your his her their maybe perhaps hopefully lead cost costs rent trip`.split(' '));
const GROUP = 'someone|somebody|anyone|everyone|everybody|one of us';
const ROLES = 'client|customer|team|supplier|vendor|agency|landlord|landlady|lawyer|solicitor|accountant|contractor|builder|plumber|electrician|engineer|manager|bank|school|teacher|doctor|chair|chairman|chairwoman|chairperson|secretary|treasurer|board|committee|council|office|caterer|photographer|designer|developer|printer|agent|broker|buyer|seller|tenant|foreman|director|assistant|editor|publisher|partner|sponsor|host|speaker|trainer|coach|consultant|architect|surveyor|insurer|recruiter|warehouse|supervisor|organiser|organizer|registrar';
const TITLE = '(?:(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Professor|Aunt|Auntie|Uncle|Sir|Sister|Father)\\.?\\s+)';
const NAME = `(?:${TITLE}\\p{Lu}[\\p{L}’'-]*|\\p{Lu}[\\p{L}’'-]*(?:\\s+\\p{Lu}\\p{Ll}[\\p{L}’'-]*)?)`;
const NAMES = `${NAME}(?:(?:\\s*,\\s*${NAME})*\\s*(?:and|&|\\+|/)\\s*(?:I\\b|me\\b|${NAME}))?`;
const SOMEONE = `(?:I|[Ww]e|[Yy]ou|[Hh]e|[Ss]he|[Tt]hey|${GROUP}|(?:[Tt]he|[Oo]ur|[Tt]heir|[Hh]is|[Hh]er|[Mm]y)\\s+(?:${ROLES})|${NAMES})`;

const SPLIT = /\s*(?:,\s*(?:and\s+)?|&|\+|\/)\s*|\s+and\s+/;
const PRONOUN = /^(?:I|[Ww]e|[Yy]ou|[Hh]e|[Ss]he|[Tt]hey)$/;
const tidy = s => s.replace(/\s+/g, ' ').trim();
const isName = (word, known) => {
  const parts = tidy(word).split(' ');
  if (known.has(tidy(word).toLowerCase())) return true;
  if (new RegExp('^' + TITLE, 'u').test(word)) return true;
  return parts.every(p => /^\p{Lu}/u.test(p) && !NOT_NAMES.has(p.toLowerCase().replace(/['’]s$/, ''))) && !/['’]s$/.test(word);
};

/* ---------- dates: exact or left empty ---------- */

const D = P.DATE, day = P.dayName;
const VAGUE = new RegExp(`\\b(?:(?:by|before|at|over|during|in|for|until|till|from|after|within|around)\\s+)?(?:the\\s+)?(?:end of (?:the |this |next )?(?:week|month|year|quarter|term)|(?:sometime |later |early |late )?(?:this|next|the coming|in the next) (?:week|month|quarter|year|term)s?|next ${day}|(?:this |next )?weekend|asap|as soon as possible|soon|shortly|eow|eom|(?:a few|a couple of|the next few|the coming|few) (?:days|weeks|months)|within ${P.count} (?:days?|weeks?|months?)|the week (?:of|commencing|beginning|starting) (?:the )?(?:${D})|(?<=\\b(?:by|before|after|over|during|in|until) )(?:the )?(?:new year|holidays?|spring|summer|autumn|winter|easter|christmas)|(?:early|mid|late)[ -]${P.monthName})\\b`, 'gi');
const EXACT = new RegExp(`(?:\\b(by the end of|by end of|end of|by|before|due on|due by|due|on|until|till|for|from|after|since|at|this)\\s*:?\\s+)?(?:\\b(${day}),?\\s+(?:the\\s+)?)?((?<![\\p{L}\\d/.-])(?:this (?:morning|afternoon|evening)|(?:${D}))(?![\\p{L}\\d/-]))((?:\\s+(?:morning|afternoon|evening|night|lunchtime))?)(['’]s\\b)?`, 'giu');
const DAY_END = /\b(?:by |before )?(?:the )?(?:end of (?:the |play |business )?day|eod|cob|close of (?:play|business))\b/gi;
const CLOCK = /(?:\b(?:by|at|before)\s+|@\s*)?\b(\d{1,2}(?::\d{2})?\s*[ap]\.?m\b\.?|(?:[01]?\d|2[0-3]):[0-5]\d)/i;

function readWhen(text, base) {
  const spans = [], hits = [];
  const vague = [];
  let m;
  VAGUE.lastIndex = 0;
  while ((m = VAGUE.exec(text))) { vague.push(tidy(m[0]).replace(/^(?:by|before|at|over|during|in|for|until|from|after|within|around) (?=.)/i, '')); spans.push([m.index, m.index + m[0].length]); }
  EXACT.lastIndex = 0;
  while ((m = EXACT.exec(text))) {
    const [all, lead = '', weekday, phrase, , owned] = m, start = m.index, end = start + all.length;
    if (spans.some(([a, b]) => start < b && end > a)) continue;
    const beforeIt = text.slice(0, start).match(/(\p{L}+)\s*$/u);
    if (owned || (!lead && beforeIt && /^(?:the|a|an|last|our|every|each|past|previous|all|most|since)$/i.test(beforeIt[1]) && !/^the/i.test(phrase))) continue;
    if (/^may$/i.test(phrase)) continue;
    if (/^(?:until|till|from|after|since)$/i.test(lead)) { vague.push(tidy(all)); spans.push([start, end]); continue; }
    const got = /^this /i.test(phrase) ? {date: base} : P.readDate(phrase, base);
    if (!got) continue;
    let problem = '';
    if (got.bad) problem = `“${tidy(phrase)}” is not a real date.`;
    else if (got.either) problem = `“${tidy(phrase)}” can be read as two dates.`;
    else if (new RegExp(`^${day}$`, 'i').test(phrase) && got.date === P.plusDays(base, 7)) problem = `“${tidy(phrase)}” could be this week or next.`;
    else if ((P.fromIso(got.date) - P.fromIso(base)) / 864e5 > 330 && !/\d{4}/.test(phrase)) problem = `“${tidy(phrase)}” has just passed, so the year is not clear.`;
    else if (weekday && P.fromIso(got.date).toLocaleDateString('en-GB', {weekday: 'short'}).toLowerCase() !== weekday.slice(0, 3).toLowerCase()) problem = `“${tidy(weekday + ' ' + phrase)}” do not match in the calendar.`;
    hits.push({date: problem ? null : lead.toLowerCase() === 'before' ? P.plusDays(got.date, -1) : got.date, problem});
    spans.push([start, end]);
  }
  DAY_END.lastIndex = 0;
  while ((m = DAY_END.exec(text))) {
    const start = m.index, end = start + m[0].length;
    if (spans.some(([a, b]) => start < b && end > a)) continue;
    if (!hits.length) hits.push({date: base, problem: ''});
    spans.push([start, end]);
  }
  const dates = [...new Set(hits.map(h => h.date).filter(Boolean))], problem = hits.map(h => h.problem).find(Boolean);
  let date = null, note = '';
  if (problem) note = problem;
  else if (dates.length > 1) note = 'The sentence has more than one date.';
  else if (dates.length === 1 && !vague.length) date = dates[0];
  else if (dates.length === 1) date = dates[0];
  else if (vague.length) note = `“${vague[0]}” is not an exact date.`;
  let time = '';
  if (date) {
    const c = text.match(CLOCK), t = c && P.readTime(c[0].replace(/^before/i, 'by'));
    if (t && t.time) { time = t.time; spans.push([c.index, c.index + c[0].length]); }
  }
  let rest = text;
  for (const [a, b] of spans.sort((x, y) => y[0] - x[0])) rest = rest.slice(0, a) + ' ' + rest.slice(b);
  return {date, time, note, rest, found: hits.length + vague.length > 0};
}

/* ---------- cleaning up what is left ---------- */

function trim(s) {
  let out = tidy(s);
  for (let i = 0; i < 4; i++) {
    out = out.replace(/\(\s*[,;:]*\s*\)|\[\s*\]/g, ' ').replace(/^[\s,;:.*•-]+/, '').replace(/[\s,;:.!-]+$/, '')
      .replace(/\s+(?:and|but|or|so|then|while|by|on|for|at|due|to|the|before|with|as)$/i, '').replace(/^(?:and|to|please|then|also)\s+/i, '');
    out = tidy(out);
  }
  if ((out.match(/\(/g) || []).length !== (out.match(/\)/g) || []).length) out = tidy(out.replace(/[()]/g, ' '));
  return out.replace(/\s+([,;:.])/g, '$1');
}
const title = s => { const t = trim(s); return t.charAt(0).toUpperCase() + t.slice(1, 200); };
const VAGUE_WHAT = /^(?:do|send|take|handle|check|fix|share|bring|get|sort|look (?:into|at)|take care of|deal with)\s+(?:it|that|this|them|those|these)(?:\s+(?:over|out|up|on|along))?$/i;

/* "Making the cake" becomes "Make the cake". */
const plainVerb = s => s.replace(/^\p{L}+/u, w => {
  const stem = w.toLowerCase().replace(/ing$/, '');
  const base = [stem, stem + 'e', stem.replace(/(.)\1$/, '$1')].find(v => VERBS.has(v)) || w.toLowerCase();
  return base.charAt(0).toUpperCase() + base.slice(1);
});

function whose(subject, ctx) {
  const s = tidy(subject), low = s.toLowerCase();
  if (/^(?:i|me|myself)$/.test(low)) return ctx.speaker ? whose(ctx.speaker, {...ctx, speaker: null}) : {me: true, name: '', note: ''};
  if (ctx.my && (low === ctx.my.toLowerCase() || low === ctx.my.toLowerCase().split(' ')[0])) return {me: true, name: '', note: ''};
  if (/\s(?:and|&|\+)\s|\/|,/.test(` ${s} `)) return {me: false, name: '', note: `The notes name more than one person: ${s}.`};
  if (new RegExp(`^(?:we|you|he|she|they|${GROUP}|(?:the|our|their|his|her|my)\\s.+)$`, 'i').test(s)) return {me: false, name: '', note: `The notes only say “${low}”.`};
  return {me: false, name: s, note: ''};
}
const NOBODY = {me: false, name: '', note: 'The notes do not say who.'};

/* ---------- sentences ---------- */

function sentences(line) {
  const out = [];
  let from = 0;
  const stop = /[.!?]+(?=["”’)]*\s+(?:["“‘(]?[\p{Lu}\d]|i\b))/gu;
  let m;
  while ((m = stop.exec(line))) {
    const before = line.slice(from, m.index + 1);
    if (/\b(?:Mr|Mrs|Ms|Dr|Prof|St|No|no|vs|approx|e\.g|i\.e|etc|Inc|Ltd|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|a\.m|p\.m)\.$/.test(before) || /(?:^|\s)\p{Lu}\.$/u.test(before)) continue;
    out.push(line.slice(from, m.index + m[0].length).trim());
    from = m.index + m[0].length;
  }
  out.push(line.slice(from).trim());
  return out.filter(Boolean);
}

const DUTY = "(?:will|['’]ll|(?:is|are|am|['’]m|['’]re|['’]s) going to|(?:has|have|['’]ve got|has got) to|needs? to|must|(?:is|are) to|(?:has |have )?(?:agreed|promised|offered|volunteered|undertook|committed|pledged) to|to)";
const HEAD = new RegExp(`(?<![\\p{L}’'-])(${SOMEONE})(?:\\s(?:from|at|in)\\s(?:the |their |our |his |her )?\\p{L}+(?: \\p{L}+)?(?=\\s(?:will|to|has to|needs to|is going to|agreed|promised)\\s))?(?:\\s+(?:said|says|confirmed|promised|agreed|mentioned|added|told us|told me)(?:\\s+that)?\\s+(he|she|they|I|we)\\s*(?:\\s(?:will|would)|['’]ll|['’]d)|\\s*(?:(?<=\\p{L})(?:['’]ll|['’](?:m|re|s) going to)|\\s${HELPER}${DUTY}))\\s+${HELPER}(${verbForm}|have(?=[^.;]{2,80}\\b(?:ready|done|finished|drafted|fixed|printed)\\b))\\b`, 'gu');
const AGREED = new RegExp(`\\b(?:agreed|decided|confirmed|promised|noted) that (${SOMEONE}) (?:would|will|should|is to) ${HELPER}(${verbForm})\\b`, 'gu');
const TOLD = new RegExp(`\\b(?:said|told (?:${NAME}|him|her|them|everyone)|promised(?: ${NAME}| him| her| them)?|agreed|confirmed)(?: that)? (I|we|he|she|they)(?: (?:would|will)|['’]d|['’]ll) ${HELPER}(${verbForm})\\b`, 'gu');
const WANTS = new RegExp(`\\b(?:wants?|needs?|expects?|expecting|waiting for|awaiting)\\s+((?:an?|the|some|any|his|her|their|our|last|this|next|\\d+)\\s[^.;]{3,90}?)\\s+from\\s+(${NAME}|me|us)`, 'gu');
const PLEASE = new RegExp(`^(\\p{L}+(?: \\p{L}+)?),? please (${verbForm})\\b`, 'gu');
const SHARED = new RegExp(`(?<=^|:\\s)(${SOMEONE})\\s[^;:]*?[\\s,](?:and|but|then|so)\\s+(?:he |she |they )?(?:will|is going to|needs to|has to|must) ${HELPER}(${verbForm})\\b`, 'gu');
const CAN = new RegExp(`(?<![\\p{L}])(I) can ${HELPER}(${verbForm})\\b`, 'gu');
const LET_ME = new RegExp(`\\b(let me|allow me to) ${HELPER}(${verbForm})\\b`, 'giu');
const IS_ON = new RegExp(`(?<![\\p{L}’'-])(${SOMEONE})(?:\\s(?:is|am|are)|['’](?:m|s|re)) (?:responsible for|in charge of|handling|taking care of|looking after)\\s+`, 'gu');
const DOING = 'arranging|booking|bringing|buying|chasing|choosing|collecting|designing|fixing|paying|printing|sorting|drafting|hosting|making|ordering|organising|organizing|preparing|sending|writing';
const IS_DOING = new RegExp(`(?<![\\p{L}’'-])(I|[Ww]e|[Hh]e|[Ss]he|[Tt]hey|${NAMES})\\s*(?:\\s(?:is|are|am)|['’](?:m|s|re)) ${HELPER}(${DOING})\\b`, 'gu');
const GAVE_WORD = new RegExp(`(?<![\\p{L}’'-])(${SOMEONE}) (?:has |have )?promised (?!to\\b|that\\b|he\\b|she\\b|they\\b|I\\b|we\\b|us\\b|me\\b)`, 'gu');

function heads(sentence, known) {
  const found = [];
  const add = (index, subject, start) => {
    if (found.some(f => Math.abs(f.start - start) < 3)) return;
    found.push({index, subject, start});
  };
  const usable = (subject, index) => {
    const words = tidy(subject), before = sentence.slice(0, index).match(/(\p{L}+)\s*$/u);
    if (before && /^(?:with|of|from|about|by|at|than|like|via|per|near|if|whether|when|once|unless|until|did|does|do|can|could|would|should|nobody|and\/or)$/i.test(before[1])) return null;
    if (PRONOUN.test(words) || new RegExp(`^(?:${GROUP}|(?:the|our|their|his|her|my)\\s.+)$`, 'i').test(words)) return words;
    if (words.split(SPLIT).every(n => /^(?:I|me)$/.test(n) || isName(n, known))) return words;
    // "Yesterday Priya will": the first word is not part of the name.
    const tail = words.split(' ').slice(1).join(' ');
    return tail && isName(tail, known) ? tail : null;
  };
  for (const [pattern, kind] of [[AGREED, 'agreed'], [HEAD, 'head'], [TOLD, 'head'], [SHARED, 'shared'], [LET_ME, 'let'], [CAN, 'can'], [IS_DOING, 'doing'], [IS_ON, 'on'], [GAVE_WORD, 'word']]) {
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(sentence))) {
      const last = m[m.length - 1];
      if (kind === 'let') { add(m.index, 'I', m.index + m[0].length - last.length); continue; }
      let subject = usable(m[1], m.index);
      if (!subject) { pattern.lastIndex = m.index + Math.max(1, m[1].split(' ')[0].length); continue; }
      if (kind === 'head' && m[2] && /^(?:I|we)$/.test(m[2]) && subject !== m[2]) subject = m[2];
      if (kind === 'on' || kind === 'word') add(m.index, subject, m.index + m[0].length);
      else if (kind === 'shared') { const start = m.index + m[0].length - last.length; if (!found.some(f => f.start > 0 && f.start < start && sentence.slice(f.start, start).search(/,| and /) < 0)) add(start, subject, start); else continue; }
      else add(m.index, subject, m.index + m[0].length - last.length);
      found[found.length - 1].kind = kind;
    }
  }
  let m;
  PLEASE.lastIndex = 0;
  if ((m = PLEASE.exec(sentence)) && !/^(?:so|and|but|can|could|also|then|yes|ok|thanks|hi|hello)$/i.test(m[1])) {
    found.push({index: 0, subject: isName(m[1], known) ? m[1] : null, said: m[1], start: m[0].length - m[2].length, kind: 'please'});
  }
  WANTS.lastIndex = 0;
  while ((m = WANTS.exec(sentence))) {
    if (!/^(?:me|us)$/.test(m[2]) && !isName(m[2], known)) continue;
    const from = m.index + m[0].indexOf(m[1]);
    found.push({index: m.index, subject: m[2] === 'me' ? 'I' : m[2] === 'us' ? 'we' : m[2], start: from, stop: from + m[1].length, kind: 'wants'});
  }
  return found.sort((a, b) => a.start - b.start);
}

/* ---------- list items ---------- */

const BULLET = /^\s*(?:[-*•‣◦\u2013]|\d{1,2}[.)]|[a-z][.)])\s+/;
const BOX = /^\s*(?:[-*•]\s*)?\[( |x|X)?\]\s*/;
const TAG = /^\s*(?:[-*•]\s*)?(?:todo|to-do|action(?: item| point)?|ap|ai|task)\s*(?:[:-]|for (?=\p{Lu}))\s*/iu;
const ACTIONS = /^\s*(?:#+\s*)?(?:\*\*)?(?:(?:summary of|agreed|key|open|new|our|list of)\s+)?(?:actions?(?: items?| points?| list)?|next steps?|to[- ]?dos?(?: list)?|follow[- ]?ups?|tasks|commitments|who does what|decisions and actions)(?:\*\*)?\s*:?\s*(?:\*\*)?\s*$/i;
const DONE = /(?:\(done\)|[-,:]\s*done\.?|✓|✔|✅|☑)\s*$|^\s*(?:done|✓|✔|✅|☑)\b|~~.+~~/i;
const startsWithVerb = s => { const m = s.match(/^(?:to |please )?(\p{L}+)(?![-’'])(?:\s+(\p{L}+))?/iu); return !!m && VERBS.has(m[1].toLowerCase()) && !/^(?:of|is|was|are|were|looks?|went|and|has|had|times?|ok|okay|fine|good|agreed|confirmed|done)$/i.test(m[2] || ''); };

function item(line, ctx, strong) {
  let body = tidy(line), owner = null;
  const when = readWhen(body, ctx.base);
  body = trim(when.rest);
  let m;
  const labelled = body.match(new RegExp(`[(\\[,;]?\\s*\\b(?:owner|assigned to|assignee|responsible|who)\\s*[:=]?\\s*(${NAMES}|me)\\s*[)\\]]?`, 'u'));
  if (labelled) { owner = labelled[1]; body = trim(body.replace(labelled[0], ' ')); }
  if (!owner && (m = body.match(new RegExp(`^@?(${NAMES}|me|Me|ME|I)\\s*(?::|\\s[-]\\s|\\])\\s*(.+)$`, 'u'))) && (/^(?:me|i)$/i.test(m[1]) || m[1].split(SPLIT).every(n => /^(?:I|me)$/i.test(n) || isName(n, ctx.known)))) { owner = m[1]; body = m[2]; }
  if (!owner && (m = body.match(new RegExp(`^[@\\[](${NAME})\\]?:?\\s+(.+)$`, 'u')))) {
    // "@Luca Send": a capital after the name may be the verb.
    const parts = m[1].split(' ');
    if (parts.length === 2 && VERBS.has(parts[1].toLowerCase())) { owner = parts[0]; body = `${parts[1]} ${m[2]}`; } else { owner = m[1]; body = m[2]; }
  }
  if (!owner && (m = body.match(new RegExp(`^(.+?)\\s*(?:[(\\[@]|\\s-\\s*|:\\s*|,\\s*)\\s*@?(${NAMES}|me)\\s*[)\\]]?$`, 'u'))) && startsWithVerb(m[1])
    && (/^me$/i.test(m[2]) || m[2].split(SPLIT).every(n => /^(?:I|me)$/i.test(n) || isName(n, ctx.known) && !/^\p{Lu}{2,}$/u.test(n)))) { owner = m[2]; body = m[1]; }
  body = trim(body);
  if (!body || !(startsWithVerb(body) || strong && (owner && !/^(?:no|not|none|nothing|same|unchanged|ok|n\/a)\b/i.test(body) || strong === 'box'))) return null;
  return {what: title(body), owner: owner ? whose(owner, ctx) : NOBODY, date: when.date, time: when.time, dateNote: when.note, quote: tidy(line)};
}

function table(lines, ctx) {
  const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(tidy);
  const head = cells(lines[0]).map(c => /^(?:owner|who|name|responsible|assignee|person)/i.test(c) ? 'who' : /^(?:action|task|what|item|to ?do|description|promise)/i.test(c) ? 'what' : /^(?:due|when|date|deadline|by)/i.test(c) ? 'when' : /^(?:status|state|done)/i.test(c) ? 'status' : '');
  if (!head.includes('what')) return [];
  return lines.slice(1).filter(l => !/^[\s|:-]+$/.test(l)).map(l => {
    const row = cells(l), cell = key => row[head.indexOf(key)] || '';
    if (!cell('what') || /^(?:done|complete|completed|closed|cancelled|yes)$/i.test(head.includes('status') ? cell('status') : '')) return null;
    const when = readWhen(cell('when') || cell('what'), ctx.base);
    return {what: title(cell('when') ? cell('what') : when.rest), owner: cell('who') ? whose(cell('who'), ctx) : NOBODY, date: when.date, time: when.time, dateNote: when.note || (cell('when') && !when.found ? `“${cell('when')}” is not an exact date.` : ''), quote: tidy(l.replace(/^\s*\||\|\s*$/g, '')).replace(/\s*\|\s*/g, ' | ')};
  }).filter(Boolean);
}

/* ---------- the whole text ---------- */

function noteDate(text, today) {
  const top = text.split('\n').filter(l => l.trim()).slice(0, 4);
  for (const l of top) {
    if (/\b(?:by|due|before|next meeting|will|to)\b/i.test(l) || l.length > 90) continue;
    const m = l.match(new RegExp(`\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?(?: of)? ${P.monthName},? \\d{4}|${P.monthName} \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}`, 'i'));
    const got = m && P.readDate(m[0], today);
    if (got && got.date) return got.date;
  }
  return null;
}

/* The first reader: the rules in this file. */
function read(text, options) {
  const today = options.today, source = String(text || '').replace(/\r/g, '').slice(0, 60000);
  const stated = noteDate(source, today), base = options.date || stated || today;
  const raw = source.split('\n'), used = raw.filter(l => /\p{L}/u.test(l));
  // Quick notes are often typed without capitals. Same length, so sentences still map back.
  const small = used.length > 2 && used.filter(l => /^[^\p{L}]*\p{Ll}/u.test(l)).length / used.length > 0.7;
  const lines = raw.map(l => (small ? l.replace(/^[^\p{L}]*\p{Ll}/u, x => x.toUpperCase()) : l).replace(/(?<![\p{L}\d'’.])i(?=$|\s|['’](?:ll|m|ve|d)\b)/gu, 'I'));
  const known = new Set(), out = [];
  const original = (i, s) => { const at = lines[i].indexOf(s); return at < 0 ? s : raw[i].slice(at, at + s.length); };
  for (const l of lines) {
    const people = l.match(/^\s*(?:attendees|present|people|with|in the room|participants)\s*[:-]\s*(.+)$/i);
    if (people) people[1].split(/\s*(?:,|;|\band\b|&)\s*/).forEach(n => { if (/^\p{Lu}/u.test(n)) known.add(tidy(n).toLowerCase()); });
  }
  const spoken = lines.map(l => !BULLET.test(l) && l.match(new RegExp(`^\\s*(${NAME})\\s*(?:\\([^)]*\\))?:\\s+\\S`, 'u'))).filter(Boolean).map(m => m[1]);
  const voices = spoken.filter(n => !NOT_NAMES.has(n.toLowerCase()));
  const transcript = voices.length >= 3 && new Set(voices).size >= 2 && new Set(voices).size < voices.length;
  const ctx = {base, known, my: options.my || ''};
  let section = false, bullets = false, gap = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) { gap = true; continue; }
    if ((line.match(/\|/g) || []).length >= 2) {
      const block = [];
      while (i < lines.length && (lines[i].match(/\|/g) || []).length >= 2) block.push(lines[i++]);
      i--; out.push(...table(block, ctx)); continue;
    }
    if (ACTIONS.test(line)) { section = true; bullets = false; gap = false; continue; }
    const box = line.match(BOX), listed = BULLET.test(line) || !!box;
    if (/^\s*#/.test(line) || !listed && /^[^.!?]{1,60}:\s*$/.test(line)) { section = false; continue; }
    if (section && gap && !listed && bullets) section = false;
    gap = false;
    if (listed) bullets = true;
    if (box && /x/i.test(box[1] || '') || DONE.test(line)) continue;
    const tagged = TAG.test(line);
    const plain = line.replace(BOX, '').replace(BULLET, '').replace(tagged ? TAG : /$^/, '').replace(/\*\*/g, '').trim();
    if (!plain || /\?\s*$/.test(plain) && !box) { if (!transcript || !/[.!]\s/.test(plain)) continue; }

    let speaker = null, said = plain;
    if (transcript && !listed) {
      const m = plain.match(new RegExp(`^(${NAME})\\s*(?:\\([^)]*\\))?:\\s+(.*)$`, 'u'));
      if (m && !NOT_NAMES.has(m[1].toLowerCase())) { speaker = m[1]; said = m[2]; }
    }
    const here = {...ctx, speaker};
    let got = 0;
    for (const s of sentences(said)) {
      if (/\?["”’)]*$/.test(s)) continue;
      const list = heads(s, known);
      list.forEach((h, n) => {
        const next = list[n + 1];
        const part = h.stop ? s.slice(h.start, h.stop) + ' ' + s.slice(h.stop).replace(/^\s+from\s+\S+/, '') : s.slice(h.start, next ? next.index : s.length);
        const lead = n ? '' : s.slice(0, h.index);
        const when = readWhen(part, base), early = !when.found && lead ? readWhen(lead, base) : null;
        const use = early && early.found ? early : when;
        let what = title(when.rest);
        if (!what) return;
        if (h.kind === 'doing') what = plainVerb(what);
        const owner = h.subject ? whose(h.subject, here) : {me: false, name: '', note: `The notes only say “${h.said}”.`};
        const condition = lead.match(/^\s*(if|once|unless|when|after|as soon as)\b/i) || part.match(/\b(if|unless|once|as soon as)\b/i);
        out.push({what, owner, date: use.date, time: use.time, dateNote: use.note, quote: original(i, s), ...(condition ? {condition: true} : {}), ...(VAGUE_WHAT.test(what) ? {whatNote: 'The sentence does not say what this refers to.'} : {})});
        got++;
      });
      if (!list.length && !speaker) {
        const need = s.match(new RegExp(`^(?:(?:still|also|we|we still|we also) )*(?:need|have|remember|don['’]t forget) to ${HELPER}(${verbForm})\\b`, 'i'));
        if (need) { const when = readWhen(s.slice(need[0].length - need[1].length), base); out.push({what: title(when.rest), owner: NOBODY, date: when.date, time: when.time, dateNote: when.note, quote: original(i, s)}); got++; }
      }
    }
    if (!got && !speaker) {
      const strong = box ? 'box' : tagged || section ? 'section' : null;
      const label = plain.match(new RegExp(`^(${NAME}|me|Me|ME)\\s*(?::|\\s-)\\s*(.+)$`, 'u'));
      const named = label && (/^me$/i.test(label[1]) || isName(label[1], known)) && startsWithVerb(label[2]);
      if (strong || listed && (startsWithVerb(plain) || named) || named && !transcript) { const one = item(plain, ctx, strong || (named ? 'section' : null)); if (one) out.push({...one, quote: tidy(original(i, one.quote))}); }
    }
  }
  return {base, stated, items: merge(out)};
}

/* The same promise often appears in the discussion and again in the summary. */
const key = s => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !/^(?:the|and|for|with|our|their|his|her|from|that|this)$/.test(w)));
function merge(list) {
  const out = [];
  for (const p of list) {
    const mine = key(p.what);
    const twin = out.find(q => {
      const same = q.owner.me === p.owner.me && q.owner.name.toLowerCase() === p.owner.name.toLowerCase();
      if (!same) return false;
      const theirs = key(q.what), shared = [...mine].filter(w => theirs.has(w)).length;
      return shared >= 2 && shared / Math.min(mine.size, theirs.size) >= 0.75 || shared === mine.size && mine.size === theirs.size && shared > 0;
    });
    if (!twin) { out.push(p); continue; }
    if (twin.date && p.date && twin.date !== p.date) { twin.date = null; twin.time = ''; twin.dateNote = 'The notes give two dates for this.'; }
    else if (!twin.date && p.date) { twin.date = p.date; twin.time = p.time; twin.dateNote = ''; twin.quote = p.quote; }
  }
  return out;
}

/* ---------- two readers ----------
   A second reader (aero/reader.js) was written separately, with other rules. Tested on
   notes neither was tuned on, each misses about three promises in ten, but not the same
   ones. So both read the notes and every promise found by either is listed.
   - The same promise is one line. Two promises are the same when they come from the same
     sentence and share at least half of their words, or are the only one each reader
     found in that sentence.
   - When the readers give different names or dates, or only one gives any, the field is
     left empty and marked. */
const flat = s => s.replace(/\s+/g, ' ').trim();
const LITTLE = new Set('the a an and for with our their his her from that this to of my it them on in at by all up'.split(' '));
const stems = s => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => !LITTLE.has(w)).map(w => w.replace(/(?:ing|ed|es|s)$/, '')))];
const covers = (a, b) => { const mine = stems(a), other = new Set(stems(b)); return mine.length ? mine.filter(w => other.has(w)).length / mine.length : 0; };
const sameSentence = (p, q) => { const a = flat(p.quote), b = flat(q.quote); return a.includes(b) || b.includes(a); };
const plainName = n => n.toLowerCase().replace(new RegExp('^' + TITLE, 'i'), '').replace(/\.$/, '');
function sameName(a, b) {
  const x = plainName(a), y = plainName(b), letters = n => n.split(/\s+/).map(w => w[0]).join('');
  return x === y || x.split(' ')[0] === y.split(' ')[0] || /^[A-Z]{2,3}$/.test(a) && a.toLowerCase() === letters(y) || /^[A-Z]{2,3}$/.test(b) && b.toLowerCase() === letters(x);
}
function agree(a, b) {
  if (a.me || b.me) return a.me && b.me ? a : null;
  if (!a.name && !b.name) return a;
  if (!a.name || !b.name || !sameName(a.name, b.name)) return null;
  return a.name.length >= b.name.length ? a : b;
}
const said = o => o.me ? 'you' : o.name || 'nobody';
function combine(first, second) {
  const out = [], used = new Set();
  for (const p of first) {
    const here = second.filter(q => !used.has(q) && sameSentence(p, q));
    let hits = here.filter(q => covers(q.what, p.what) >= 0.5 || covers(p.what, q.what) >= 0.5);
    if (!hits.length && here.length === 1 && first.filter(q => sameSentence(p, q)).length === 1) hits = here;
    if (hits.length > 1 && !hits.every(q => covers(q.what, p.what) >= 0.5)) hits = [hits.sort((x, y) => covers(y.what, p.what) - covers(x.what, p.what))[0]];
    if (!hits.length) { out.push({...p, readers: 1}); continue; }
    for (const q of hits) {
      used.add(q);
      const item = {...p, readers: 2}, owner = agree(p.owner, q.owner);
      item.owner = owner || {me: false, name: '', note: `Aero read this in two ways: ${said(p.owner)} or ${said(q.owner)}.`};
      if ((p.date || null) !== (q.date || null)) {
        const shown = [p.date, q.date].filter(Boolean).map(d => P.dayLabel(d, ''));
        item.date = null; item.time = '';
        item.dateNote = shown.length > 1 ? `Aero read two dates: ${shown.join(' or ')}.` : p.dateNote || `This may be ${shown[0]}.`;
      }
      if (hits.length > 1 || p.whatNote) { item.what = q.what.charAt(0).toUpperCase() + q.what.slice(1); if (hits.length === 1 && !VAGUE_WHAT.test(q.what)) delete item.whatNote; }
      out.push(item);
    }
  }
  // What only the second reader found must belong to someone who can be a person ("Prices will
  // fall" does not) or start with an action, and must be something to do rather than a state.
  const doable = q => !/^(?:be|remember)\b/i.test(q.what) && (q.owner.me || (q.owner.name ? isName(q.owner.name, new Set()) : startsWithVerb(q.what)));
  for (const q of second) if (!used.has(q) && doable(q)) out.push({...q, readers: 1});
  return out;
}

/* find(text, {today, date, my}) -> {base, stated, items}
   today: YYYY-MM-DD. date: the day of the meeting, if the person gave it. my: their name.
   Works with the first reader alone when the second is not loaded. */
function find(text, options) {
  const one = read(text, options), other = root.AeroReader;
  if (!other) return one;
  const source = String(text || '').replace(/\r/g, '').slice(0, 60000);
  let more = [];
  try { more = other.findPromises({text: source, me: options.my || '', date: one.base}); } catch (error) { return one; }
  const my = options.my || '', initials = my.split(/\s+/).map(w => w[0]).join('');
  if (initials.length > 1) one.items.forEach(p => { if (p.owner.name === initials) p.owner = {me: true, name: '', note: ''}; });
  const second = more.map(p => {
    const people = p.owner && p.owner !== 'me' && SPLIT.test(p.owner);
    return {what: p.title.charAt(0).toUpperCase() + p.title.slice(1, 200), quote: p.source, date: p.due || null, time: '',
      dateNote: p.due ? '' : p.dueText ? `“${p.dueText}” is not an exact date.` : '',
      owner: p.owner === 'me' ? {me: true, name: '', note: ''} : people ? {me: false, name: '', note: `The notes name more than one person: ${p.owner}.`} : p.owner ? {me: false, name: p.owner, note: ''} : NOBODY};
  });
  const items = combine(one.items, second), order = flat(source);
  const place = p => { const at = order.indexOf(flat(p.quote)); return at < 0 ? order.length : at; };
  return {...one, items: items.map((p, i) => ({p, i, at: place(p)})).sort((a, b) => a.at - b.at || a.i - b.i).map(x => x.p)};
}

const api = {find, read, combine, noteDate, sentences, version: 'two-readers-1'};
root.AeroPromises = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
