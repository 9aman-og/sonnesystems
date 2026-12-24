/* ============================================================
   Lyfe - your life, lightly kept
   Vanilla JavaScript. No dependencies. Data in localStorage.
   Aero, the personal intelligence layer, works offline with deterministic tools
   and can route permitted context to a local Ollama model.
   ============================================================ */
"use strict";

/* ---------------- constants ---------------- */

const STORAGE_KEY = "lyfe.v1";

/* Which localStorage key holds the live data. Guests use STORAGE_KEY (as always);
   signed-in users get a per-account cache key so accounts and guest never collide
   on a shared browser. Set by enterGuest()/enterCloud() during boot. */
let ACTIVE_KEY = STORAGE_KEY;
let CLOUD_MODE = false;

function readKey(k) {
  try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : null; }
  catch (e) { return null; }
}

const TRACKING_VIEWS = ["tasks", "projects", "goals", "work", "education"];
const LIBRARY_VIEWS = ["notes", "docs", "saved"];
const ROUTE_VIEWS = ["today", "calendar", "aero", "sol", "tracking", "library", "profile", "wander"]
  .concat(TRACKING_VIEWS, LIBRARY_VIEWS);

function topSectionOf(view) {
  if (TRACKING_VIEWS.includes(view)) return "tracking";
  if (LIBRARY_VIEWS.includes(view)) return "library";
  return view;
}

function resolvedViewId(view) {
  if (view === "aero") return "sol";
  if (view === "tracking") return state.trackingView || "tasks";
  if (view === "library") return state.libraryView || "notes";
  if (view === "wander") return "today";      // an old address
  return view;
}

const AREAS = ["Work", "Research", "Education", "Personal", "Health", "Other"];
const PRIORITIES = ["High", "Medium", "Low"];
const PRIO_W = { High: 0, Medium: 1, Low: 2 };

const PROJECT_STATUSES = [["active", "Active"], ["paused", "Paused"], ["completed", "Completed"]];
const PROJ_ORDER = { active: 0, paused: 1, completed: 2 };

const EDU_KINDS = ["Course", "Degree", "Certification", "Language", "Book", "Paper", "Skill", "Other"];
const EDU_STATUSES = [
  ["in-progress", "In progress"],
  ["planned",     "Planned"],
  ["paused",      "Paused"],
  ["completed",   "Completed"],
];
const EDU_ORDER = { "in-progress": 0, planned: 1, paused: 2, completed: 3 };

const GOAL_STATUSES = [["active", "Working on it"], ["achieved", "Achieved"]];

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const WDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* pads: notes + docs share one implementation */
const PADS = {
  notes: { key: "notes", sel: "noteId", query: "noteQuery", noun: "note", searchPh: "Search notes", emptyList: "No notes yet" },
  docs: { key: "docs", sel: "docId", query: "docQuery", noun: "doc", searchPh: "Search docs", emptyList: "No docs yet" },
};

/* ---------------- helpers ---------------- */

function uid() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch (e) { /* fall through */ }
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function isoOf(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function todayStr() { return isoOf(new Date()); }
function parseISO(s) {
  const p = String(s).split("-").map(Number);
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
}
function addDaysISO(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
}
function fmtShortFromDate(d) {
  const yr = d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : "";
  return d.getDate() + " " + MONTHS[d.getMonth()].slice(0, 3) + yr;
}
function fmtShort(iso) { return iso ? fmtShortFromDate(parseISO(iso)) : ""; }
function fmtLongISO(iso) {
  const d = parseISO(iso);
  return WDAYS[d.getDay()] + ", " + d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear();
}
function timeAgo(ts) {
  if (!ts) return "";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
  const h = Math.floor(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  return fmtShortFromDate(new Date(ts));
}
function clock(ts) {
  const d = new Date(ts);
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, "0");
  return ((h % 12) || 12) + ":" + m + (h < 12 ? " am" : " pm");
}
function fmtHours(h) {
  const r = Math.round(h * 10) / 10;
  return r % 1 === 0 ? String(Math.round(r)) : String(r);
}
function labelOf(pairs, key) {
  const hit = pairs.find(p => p[0] === key);
  return hit ? hit[1] : key;
}
function snippet(body) {
  const s = String(body || "").replace(/\s+/g, " ").trim();
  return s.slice(0, 84);
}

/* ---------------- data & state ---------------- */

const LEDGER_LISTS = ["tasks", "projects", "goals", "education", "worklog", "notes", "docs", "saved", "chat"];

function defaultData() {
  return {
    // rev/savedAt guard multi-tab writes. rev must stay the FIRST key so
    // revOfRaw() can read it off the raw string without a full JSON.parse.
    rev: 0,
    savedAt: 0,
    version: 1,
    settings: {
      name: "",
      nameSet: false,
      theme: "system",               // system | auto (by the clock) | light | dark
      dateOrder: "",                 // "dmy" | "mdy"; empty means decide from the device
      sections: {},                  // optional sections the person switched on
      provider: "auto",              // auto | ollama | groq | offline
      ollamaUrl: "http://localhost:11434",
      ollamaModel: "qwen3:8b",
      aeroCloudEnabled: false,        // current cloud-safe prompt only, never Lyfe context
      aeroSources: {
        today: true,
        tracking: true,
        library: true,
        connect: true,
        gmail: true,
        profile: true,
        knowledge: true,
      },
      aeroLocalLearning: true,
      aeroTrainingConsent: false,
      lastGreeted: "",
      sound: false,
      alarmSound: true,
      age: "",
      country: "",
      username: "",
      headline: "",
      city: "",
      bio: "",
      website: "",
      profileInterests: [],
      connectSync: true,
      focus: [],
      commitment: "",
      onboarded: false,
    },
    game: { xp: 0, streak: 0, lastActiveDay: "", bestStreak: 0, logins: [] },
    tasks: [],
    projects: [],
    goals: [],
    education: [],
    worklog: [],
    notes: [],
    docs: [],
    saved: [],
    chat: [],
    aero: window.AeroCore ? AeroCore.freshState() : { version: 1, memories: [], episodes: [], lastContext: null },
  };
}

/* The consumer companion is now Aero. Keep the storage schema and
   internal view id stable, but repair old assistant-visible copy when an
   existing guest or cloud snapshot is opened after the rename. User-authored
   messages and notes are left untouched. */
function migrateLegacyCompanionText(value) {
  const migrated = String(value || "")
    .replace(/\b(?:SOL|EOS)\b/g, "AERO")
    .replace(/\b(?:Sol|Eos)\b/g, "Aero")
    .replace(/\b(?:sol|eos)\b/g, "aero");
  const legacyIntro = {
    "hey, i'm aero.": "I’m Aero.",
    "i carry the Lyfe context you allow, remember only what earns persistence, and preview every workspace change.": "I use the Lyfe context you allow and preview changes before they happen.",
    "start with \"what actually matters?\" or teach me a workflow you want to shorten over time.": "Ask what matters now, or show me a workflow you repeat.",
  };
  return legacyIntro[migrated] || migrated;
}

/* A file or an older copy can hold anything. Repair each item so one bad
   value can never blank the app, and keep the words of anything unreadable. */
const DATE_FIELDS = ["due", "targetDate", "startDate", "horizon", "date"];
const TEXT_FIELDS = ["title", "name", "body", "text", "notes", "description", "why", "provider", "area", "priority", "status", "kind", "source"];
const SAFE_IMAGE = /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

function realDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? m[0] : null;
}
function realTime(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
  return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, "0") + ":" + m[2] : "";
}
function cleanRepeat(rule) {
  if (!rule || typeof rule !== "object" || !["day", "week", "month", "year"].includes(rule.unit)) return null;
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const out = { unit: rule.unit, every: whole(rule.every, 1, 999) ? rule.every : 1 };
  if (Array.isArray(rule.days)) { const days = [...new Set(rule.days.filter(d => whole(d, 0, 6)))]; if (days.length) out.days = days; }
  if (whole(rule.date, 1, 31)) out.date = rule.date;
  if (whole(rule.nth, -1, 4) && rule.nth && out.days) out.nth = rule.nth;
  if (realDate(rule.until)) out.until = rule.until;
  return out;
}
function cleanItem(kind, item, seen) {
  const x = Object.assign({}, item);
  if (typeof x.id !== "string" || !x.id || seen.has(x.id)) x.id = x.id != null && x.id !== "" && !seen.has(String(x.id)) ? String(x.id) : uid();
  seen.add(x.id);
  for (const k of TEXT_FIELDS) if (k in x && typeof x[k] !== "string") x[k] = x[k] == null ? "" : typeof x[k] === "object" ? JSON.stringify(x[k]) : String(x[k]);
  for (const k of DATE_FIELDS) if (x[k] && !realDate(x[k])) {
    if (kind === "tasks" && k === "due") x.notes = [x.notes, "Due: " + x[k]].filter(Boolean).join("\n");
    x[k] = kind === "worklog" ? todayStr() : null;
  }
  if (kind === "tasks") {
    x.title = x.title || "Untitled";
    if (x.dueTime) x.dueTime = realTime(x.dueTime);
    if (x.endTime) x.endTime = realTime(x.endTime);
    if (x.repeat) x.repeat = x.due ? cleanRepeat(x.repeat) : null;
    if (x.status !== "done") x.status = "open";
  } else if (kind === "notes" || kind === "docs") {
    x.title = x.title || ""; x.body = x.body || "";
    if (x.images) x.images = Array.isArray(x.images) ? x.images.filter(i => i && SAFE_IMAGE.test(String(i.data))).map(i => Object.assign({}, i, { id: String(i.id || uid()) })) : [];
  } else if (kind === "goals") {
    x.title = x.title || "Untitled";
    x.milestones = Array.isArray(x.milestones) ? x.milestones.filter(m => m && typeof m === "object").map(m => ({ id: String(m.id || uid()), text: String(m.text || ""), done: !!m.done })) : [];
  } else if (kind === "projects") x.name = x.name || x.title || "Untitled";
  else if (kind === "education") x.title = x.title || "Untitled";
  else if (kind === "worklog") { x.text = x.text || ""; x.date = x.date || todayStr(); if (x.hours != null && !Number.isFinite(x.hours)) x.hours = null; }
  return x;
}

function normalize(raw) {
  const base = defaultData();
  if (!raw || typeof raw !== "object") return base;
  // keep anything a newer version of Lyfe may have added
  for (const k of Object.keys(raw)) if (!(k in base) && k !== "contacts") base[k] = raw[k];
  for (const k of LEDGER_LISTS) {
    const seen = new Set();
    base[k] = Array.isArray(raw[k]) ? raw[k].filter(x => x && typeof x === "object" && !Array.isArray(x)).map(x => cleanItem(k, x, seen)) : [];
  }
  base.threads = Array.isArray(raw.threads) ? raw.threads.filter(t => Array.isArray(t) && t.every(m => m && typeof m.text === "string")) : [];
  base.chat = base.chat.map(message => Object.assign({}, message, {
    text: String(message.text || "").replace(/\s*[\u2014\u2013]\s*/g, ", "),
  }));
  base.chat = base.chat.map(message => {
    if (message.role === "user") return message;
    const text = migrateLegacyCompanionText(message.text);
    return text === message.text ? message : Object.assign({}, message, { text });
  });
  base.notes = base.notes.map(note => {
    const body = String(note.body || "");
    const isOriginalWelcome = note.title === "Welcome to Lyfe" && note.pinned === true
      && /Lyfe keeps (?:everything in one calm place|what matters close)/i.test(body)
      && /\b(?:sol|eos)\b/i.test(body);
    if (!isOriginalWelcome) return note;
    const migratedBody = migrateLegacyCompanionText(body);
    return migratedBody === body ? note : Object.assign({}, note, { body: migratedBody });
  });
  if (raw.settings && typeof raw.settings === "object") {
    base.settings = Object.assign(base.settings, raw.settings);
    // someone who had turned sounds off keeps silent alarms too
    if (typeof raw.settings.alarmSound !== "boolean") base.settings.alarmSound = raw.settings.sound !== false;
  }
  for (const k of ["name", "headline", "username", "city", "country", "bio", "website"]) base.settings[k] = String(base.settings[k] == null ? "" : base.settings[k]);
  if (!base.settings.sections || typeof base.settings.sections !== "object") base.settings.sections = {};
  base.settings.aeroSources = Object.assign({
    today: true, tracking: true, library: true, connect: true, gmail: true, profile: true, knowledge: true,
  }, raw.settings && raw.settings.aeroSources && typeof raw.settings.aeroSources === "object" ? raw.settings.aeroSources : {});
  base.settings.aeroLocalLearning = base.settings.aeroLocalLearning !== false;
  base.settings.aeroTrainingConsent = base.settings.aeroTrainingConsent === true;
  base.settings.aeroCloudEnabled = base.settings.aeroCloudEnabled === true;
  // Retire legacy direct-browser cloud credentials. Consumer subscriptions are
  // not API credentials, and private Lyfe context must never leave through an
  // old saved provider setting.
  if (!["auto", "ollama", "groq", "offline"].includes(base.settings.provider)) base.settings.provider = "auto";
  delete base.settings.apiKey;
  delete base.settings.model;
  delete base.settings.aeroCloudContext;
  base.settings.profileInterests = Array.isArray(base.settings.profileInterests)
    ? base.settings.profileInterests.map(String).filter(Boolean).slice(0, 12)
    : [];
  base.settings.connectSync = base.settings.connectSync !== false;
  // older builds shipped "Aman" as the default name; clear that leftover so no
  // one ever sees it. `nameSet` is true only once the user actually chooses a
  // name, so a deliberately kept "Aman" survives while the stale default is wiped.
  if (raw.settings && base.settings.name === "Aman" && !base.settings.nameSet) {
    base.settings.name = "";
  }
  // heal a bad model id that shipped briefly (qwen3.5:9b is not a real Ollama tag)
  if (base.settings.ollamaModel === "qwen3.5:9b") base.settings.ollamaModel = "qwen3:8b";
  // theme names moved from day/night to light/dark - carry old choices over
  if (base.settings.theme === "day") base.settings.theme = "light";
  if (base.settings.theme === "night") base.settings.theme = "dark";
  if (raw.game && typeof raw.game === "object") {
    base.game = Object.assign(base.game, raw.game);
  }
  if (!Array.isArray(base.game.logins)) base.game.logins = [];
  // pre-rev payloads (and hand-rolled backups) count as revision 0
  if (typeof raw.rev === "number" && isFinite(raw.rev) && raw.rev >= 0) base.rev = Math.floor(raw.rev);
  if (typeof raw.savedAt === "number" && isFinite(raw.savedAt)) base.savedAt = raw.savedAt;
  base.aero = window.AeroCore ? AeroCore.normalize(raw.aero) : (raw.aero || base.aero);
  return base;
}

/* What this tab last read from or wrote to storage. It is the common ground
   when another tab has saved in the meantime. */
let lastRaw = null;
let damagedCopy = "";

/* Never write over something that could not be read. Put it aside first. */
function stashDamaged(raw) {
  damagedCopy = ACTIVE_KEY + ".damaged";
  try { if (!localStorage.getItem(damagedCopy)) localStorage.setItem(damagedCopy, raw); }
  catch (e) { try { localStorage.removeItem(ACTIVE_KEY); localStorage.setItem(damagedCopy, raw); } catch (err) { /* nothing more can be done here */ } }
}

function loadData() {
  let raw = null;
  try { raw = localStorage.getItem(ACTIVE_KEY); } catch (e) { return defaultData(); }
  lastRaw = raw;
  if (!raw) return defaultData();
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") throw new Error("not a workspace");
    return normalize(parsed);
  } catch (e) {
    stashDamaged(raw);
    lastRaw = null;
    return defaultData();
  }
}

/* multi-tab safety: every payload carries a revision counter. A tab that is
   behind folds the newer copy into its own before it writes. */
function revOfRaw(raw) {
  if (raw == null) return -1;              // nothing stored yet
  const m = /^\{"rev":(\d+)/.exec(raw);    // rev is always the first key
  return m ? Number(m[1]) : 0;             // no match = legacy pre-rev payload
}

function foldIn(raw) {
  let theirs = null, known = null;
  try { theirs = normalize(JSON.parse(raw)); } catch (e) { stashDamaged(raw); return; }
  try { known = lastRaw ? LyfeLedger.basis(normalize(JSON.parse(lastRaw))) : null; } catch (e) { /* no common ground: keep everything */ }
  state.data = LyfeLedger.merge(state.data, theirs, known);
}

/* ---- what the person sees about saving ---- */
let saveProblem = false;
function showSaveState() {
  const el = document.getElementById("save-state");
  if (el) {
    const [kind, text] = saveProblem ? ["bad", "Not saved"] : CLOUD_MODE ? syncText() : ["ok", "Saved on this device"];
    if (el.textContent !== text) el.textContent = text;
    el.dataset.state = kind;
  }
  let bar = document.getElementById("save-problem");
  if (!saveProblem) { if (bar) bar.remove(); return; }
  if (bar) return;
  bar = document.createElement("div");
  bar.id = "save-problem";
  bar.setAttribute("role", "alert");
  bar.innerHTML = `<p><strong>Your latest changes are not saved.</strong> This browser has no room left for Lyfe. Download a backup now, then delete some photos or old notes.</p><button type="button" class="btn" data-action="export">Download backup</button>`;
  document.body.prepend(bar);
}

function save(force, immediateCloud) {
  if (typeof force !== "boolean") force = false;    // also used as a timer callback
  try {
    const raw = localStorage.getItem(ACTIVE_KEY);
    if (!force && raw !== lastRaw && revOfRaw(raw) >= (state.data.rev || 0) && raw) foldIn(raw);
    state.data.rev = Math.max(state.data.rev || 0, revOfRaw(raw)) + 1;
    state.data.savedAt = Date.now();
    const next = JSON.stringify(state.data);
    localStorage.setItem(ACTIVE_KEY, next);
    lastRaw = next;
    padDirty = false;
    saveProblem = false;
  } catch (e) {
    saveProblem = true;
    showSaveState();
    return false;
  }
  if (CLOUD_MODE) queueSync(immediateCloud ? 0 : 900);
  showSaveState();
  return true;
}

const state = {
  data: loadData(),
  view: "today",
  trackingView: "tasks",
  libraryView: "notes",
  taskStatusFilter: "open",
  taskAreaFilter: "all",
  eduFilter: "all",
  noteId: null,
  noteQuery: "",
  docId: null,
  docQuery: "",
  doneOpen: false,
  laterOpen: null,
  showAll: "",
  calDay: "",
  calMonth: "",
  unread: 0,
  aeroSourceView: "today",
  aeroObject: null,
};

/* ---------------- account sync ----------------
   The copy in this browser is always complete and always opens, online or not.
   `agreed` records what this device and the account last had in common:
     { rev, local, basis }   account revision, our revision then, fingerprints
   A push only lands if the account still holds that revision. If it does not,
   the two copies are merged first, so no device can erase another. */

let syncUser = "";          // account id, known from the stored session even when offline
let syncState = "idle";     // idle | busy | offline | signed-out | error
let syncTimer = null;
let syncRunning = null;
let syncAgain = "";
let lastPull = 0;
let agreed = null;

const syncKey = () => "lyfe.sync." + syncUser;
function readAgreed() { const s = readKey(syncKey()); return s && typeof s.rev === "number" && s.basis ? s : null; }
function setAgreed(rev, local, data) {
  agreed = { rev, local, basis: LyfeLedger.basis(data) };
  // without this record the next sync simply merges and deletes nothing
  try { localStorage.setItem(syncKey(), JSON.stringify(agreed)); }
  catch (e) { try { localStorage.removeItem(syncKey()); } catch (err) { /* storage is unavailable */ } }
  return agreed;
}
function hasUnsynced() { return !agreed || agreed.local !== state.data.rev; }

function syncText() {
  if (syncState === "signed-out") return ["warn", "Signed out. Saved on this device"];
  if (syncState === "offline") return ["warn", hasUnsynced() ? "Offline. Saved here, will sync" : "Offline"];
  if (syncState === "error") return ["warn", "Saved here. Sync will retry"];
  if (syncState === "busy" || hasUnsynced()) return ["busy", "Saving to your account"];
  return ["ok", "Saved to your account"];
}

/* Swap in a new working copy without disturbing someone who is typing. */
function swapIn(data, write) {
  state.data = data;
  if (write) {
    try { const next = JSON.stringify(data); localStorage.setItem(ACTIVE_KEY, next); lastRaw = next; saveProblem = false; }
    catch (e) { saveProblem = true; }
  }
  if (!booted) return;
  if (state.noteId && !data.notes.some(n => n.id === state.noteId)) state.noteId = null;
  if (state.docId && !data.docs.some(n => n.id === state.docId)) state.docId = null;
  applyTheme();
  const field = document.activeElement;
  const typing = field && (field.id === "pad-title" || field.id === "pad-body") ? currentPad(field.dataset.kind) : null;
  if (typing) {
    const now = field.id === "pad-title" ? typing.title : typing.body;
    if (field.value !== now) { const at = field.selectionStart; field.value = now; field.setSelectionRange(at, at); }
  } else render();
  showSaveState();
}

/* Take the account's copy, or merge it if this device has changes of its own. */
function takeRemote(cloud) {
  const rev = Number(cloud.rev) || 0;
  if (agreed && agreed.rev === rev) return;
  flushPad();
  const theirs = normalize(cloud.data), mine = state.data;
  const clean = agreed ? agreed.local === mine.rev
    : !workCount(mine) || !(mine.rev > rev || mine.savedAt > theirs.savedAt);
  if (clean) {
    theirs.rev = Math.max(rev, mine.rev || 0) + 1;
    swapIn(theirs, true);
    setAgreed(rev, theirs.rev, theirs);
  } else {
    const merged = LyfeLedger.merge(mine, theirs, agreed && agreed.basis);
    merged.rev = Math.max(merged.rev, rev) + 1;
    merged.savedAt = Date.now();
    swapIn(merged, true);
    setAgreed(rev, -1, theirs);
  }
}

async function syncOnce(pull) {
  agreed = readAgreed();
  if (pull || !agreed) {
    const cloud = await LyfeCloud.pull();
    lastPull = Date.now();
    if (cloud && cloud.data) takeRemote(cloud);
    else agreed = null;
  }
  for (let turn = 0; turn < 6; turn++) {
    if (agreed && agreed.local === state.data.rev) return;
    const local = state.data.rev || 0, expected = agreed ? agreed.rev : null;
    const sent = JSON.parse(JSON.stringify(state.data));
    sent.rev = Math.max(local, (expected || 0) + 1);
    if (await LyfeCloud.swap(sent, sent.rev, expected)) { setAgreed(sent.rev, local, sent); continue; }
    const cloud = await LyfeCloud.pull();
    if (cloud && cloud.data) { if (agreed && agreed.rev === Number(cloud.rev)) throw new Error("The account refused the change"); takeRemote(cloud); }
    else agreed = null;
  }
}

function queueSync(wait) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(false), wait);
}

function syncNow(pull) {
  if (!CLOUD_MODE || !(window.LyfeCloud && LyfeCloud.user && LyfeCloud.user.id === syncUser)) { showSaveState(); return Promise.resolve(false); }
  if (syncRunning) { syncAgain = pull || syncAgain === "pull" ? "pull" : "push"; return syncRunning; }
  clearTimeout(syncTimer);
  syncState = "busy";
  showSaveState();
  syncRunning = syncOnce(pull).then(() => true, () => false).then(ok => {
    syncRunning = null;
    syncState = ok ? "idle" : navigator.onLine === false ? "offline" : "error";
    const again = syncAgain;
    syncAgain = "";
    showSaveState();
    if (!ok) { queueSync(30000); return false; }
    return again ? syncNow(again === "pull") : true;
  });
  return syncRunning;
}

/* a live change from another device */
function onCloudRemote(payload) {
  if (syncRunning) { syncAgain = "pull"; return; }
  if (payload && agreed && Number(payload.rev) <= agreed.rev) return;
  syncNow(true);
}

/* Connect in the background. Lyfe is already open by now. */
async function connectAccount() {
  let status = "unconfigured";
  try { status = await LyfeCloud.init(); } catch (e) { /* handled as offline */ }
  if (status === "cloud" && LyfeCloud.user.id !== syncUser) { location.reload(); return; }
  if (status !== "cloud") {
    syncState = status === "gate" ? "signed-out" : navigator.onLine === false ? "offline" : "error";
    if (syncState === "error") setTimeout(connectAccount, 60000);
    showSaveState();
    return;
  }
  LyfeCloud.subscribe(onCloudRemote);
  await syncNow(true);
  if (!state.data.settings.name && LyfeCloud.user.name) { state.data.settings.name = LyfeCloud.user.name; save(); render(); }
  if (state.view === "today") loadGmailInbox(false);
  offerGuestWork();
}

window.addEventListener("online", () => {
  if (!CLOUD_MODE) return;
  if (LyfeCloud.user) syncNow(true); else connectAccount();
});
window.addEventListener("offline", () => { if (CLOUD_MODE && syncState !== "signed-out") { syncState = "offline"; showSaveState(); } });

/* ---- bringing guest work into an account ---- */
function workCount(d) { return LEDGER_LISTS.reduce((n, k) => k === "chat" ? n : n + (d[k] || []).length, 0); }
function workSummary(d, people) {
  const names = [["tasks", "task"], ["notes", "note"], ["docs", "doc"], ["projects", "project"], ["goals", "goal"], ["worklog", "work entry", "work entries"], ["education", "learning entry", "learning entries"], ["saved", "saved item"]];
  const parts = names.map(([k, one, many]) => { const n = (d[k] || []).length; return n ? n + " " + (n === 1 ? one : many || one + "s") : ""; }).filter(Boolean);
  if (people) parts.push(people + (people === 1 ? " contact" : " contacts"));
  return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0] || "nothing yet";
}
function guestWork() {
  const raw = readKey(STORAGE_KEY), book = readKey("lyfe.people.1." + STORAGE_KEY);
  const data = raw ? normalize(raw) : defaultData(), people = book && Array.isArray(book.people) ? book.people : [];
  return workCount(data) || people.length ? { data, people } : null;
}
const guestKey = () => "lyfe.guest." + syncUser;
function offerGuestWork() {
  let answered = null;
  try { answered = localStorage.getItem(guestKey()); } catch (e) { return; }
  const guest = answered ? null : guestWork();
  if (!guest || document.querySelector("#modal-root .overlay")) return;
  openModal(`<div class="modal-head"><h3>Bring your guest work with you?</h3></div>
    <p class="confirm-msg">Before you signed in, this browser saved ${esc(workSummary(guest.data, guest.people.length))}. Lyfe can copy it into your account. The guest copy stays here too.</p>
    <div class="modal-actions"><button type="button" class="btn" data-action="guest-skip">Not now</button><button type="button" class="btn btn-primary" data-action="guest-bring">Copy into my account</button></div>`);
}
function answerGuestWork(bring) {
  const guest = bring && guestWork();
  try { localStorage.setItem(guestKey(), "1"); } catch (e) { /* asked again next time */ }
  closeModal();
  if (!guest) return;
  const mine = state.data;
  state.data = LyfeLedger.merge(mine, Object.assign({}, guest.data, { settings: {}, aero: mine.aero, rev: 0, savedAt: 0 }), null);
  if (guest.people.length) changePeople(list => { const have = new Set(list.map(p => p.id)); list.push(...guest.people.filter(p => !have.has(p.id))); });
  save(false, true);
  render();
  toast("Your guest work is now in your account");
}

let gmailMessages = [];
let gmailLoading = false;
let gmailLoaded = false;
let gmailError = "";

function gmailHeader(message, name) {
  const headers = message && message.payload && Array.isArray(message.payload.headers)
    ? message.payload.headers : [];
  const hit = headers.find(header => String(header.name || "").toLowerCase() === name.toLowerCase());
  return hit ? String(hit.value || "") : "";
}

function gmailSender(value) {
  const raw = String(value || "").trim();
  const named = raw.match(/^\s*"?([^"<]+?)"?\s*</);
  return (named ? named[1] : raw.replace(/<[^>]+>/g, "")).trim() || "Unknown sender";
}

function gmailRailHtml() {
  const token = !!(window.LyfeCloud && LyfeCloud.gmailToken);
  let body = "";
  if (!token) {
    body = `<div class="gmail-empty"><span class="gmail-g">G</span><div><strong>Bring your inbox into Today</strong><small>Read only. Nothing is saved to Lyfe unless you choose Save.</small></div><button class="btn btn-primary" type="button" data-action="gmail-connect">Connect Gmail</button></div>`;
  } else if (gmailLoading) {
    body = `<div class="gmail-empty"><span class="gmail-g">G</span><div><strong>Opening your inbox...</strong><small>Fetching the latest messages.</small></div></div>`;
  } else if (gmailError) {
    body = `<div class="gmail-empty"><span class="gmail-g">G</span><div><strong>Gmail needs permission again</strong><small>${esc(gmailError)}</small></div><button class="btn" type="button" data-action="gmail-connect">Reconnect</button></div>`;
  } else if (!gmailMessages.length && gmailLoaded) {
    body = `<div class="gmail-empty"><span class="gmail-g">G</span><div><strong>Your inbox is clear</strong><small>No recent inbox messages to show.</small></div><button class="btn" type="button" data-action="gmail-refresh">Refresh</button></div>`;
  } else {
    body = `<div class="gmail-track" id="gmail-track">${gmailMessages.slice(0, 6).map(message => {
      const alreadySaved = state.data.saved.some(item => item.source === "Gmail" && item.sourceId === message.id);
      return `<article class="gmail-card"><header><span>${esc(message.sender)}</span><time>${esc(message.date)}</time></header><h3>${esc(message.subject || "(no subject)")}</h3><p>${esc(message.snippet)}</p><div class="gmail-card-actions"><button type="button" data-action="gmail-save" data-id="${esc(message.id)}" ${alreadySaved ? "disabled" : ""}>${alreadySaved ? "Saved" : "Save"}</button></div></article>`;
    }).join("")}</div>`;
  }
  return `<section class="home-gmail panel" id="gmail-home"><header><div><h2>Gmail</h2></div><div class="gmail-controls">${token ? `<button type="button" data-action="gmail-refresh" aria-label="Refresh Gmail">Refresh</button>` : ""}<button type="button" data-action="gmail-scroll" data-dir="-1" aria-label="Scroll inbox left">←</button><button type="button" data-action="gmail-scroll" data-dir="1" aria-label="Scroll inbox right">→</button></div></header>${body}</section>`;
}

function refreshGmailRail() {
  const current = document.getElementById("gmail-home");
  if (current) current.outerHTML = gmailRailHtml();
}

async function loadGmailInbox(force) {
  const token = window.LyfeCloud && LyfeCloud.gmailToken;
  if (!token || gmailLoading || (gmailLoaded && !force)) return;
  gmailLoading = true;
  gmailError = "";
  refreshGmailRail();
  try {
    const listResponse = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=10", {
      headers: { Authorization: "Bearer " + token }
    });
    if (!listResponse.ok) throw new Error(listResponse.status === 401 || listResponse.status === 403 ? "Reconnect Gmail to continue." : "Gmail is unavailable right now.");
    const list = await listResponse.json();
    const ids = Array.isArray(list.messages) ? list.messages.slice(0, 10) : [];
    const details = await Promise.all(ids.map(async item => {
      const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(item.id) + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date", {
        headers: { Authorization: "Bearer " + token }
      });
      if (!response.ok) return null;
      const message = await response.json();
      const rawDate = gmailHeader(message, "Date");
      const parsedDate = rawDate ? new Date(rawDate) : null;
      return {
        id: String(message.id || item.id),
        sender: gmailSender(gmailHeader(message, "From")),
        subject: gmailHeader(message, "Subject"),
        snippet: String(message.snippet || "").slice(0, 240),
        date: parsedDate && !isNaN(parsedDate.getTime()) ? parsedDate.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""
      };
    }));
    gmailMessages = details.filter(Boolean);
    gmailLoaded = true;
  } catch (error) {
    gmailError = error && error.message ? error.message : "Gmail is unavailable right now.";
    gmailLoaded = false;
  } finally {
    gmailLoading = false;
    refreshGmailRail();
  }
}

/* light = CRYSTAL, dark = ORBIT, auto = by the clock.
   ("day"/"night" still resolve for any backup written before the rename.) */
function autoThemeMode() {
  const h = new Date().getHours();
  return (h >= 7 && h < 18) ? "light" : "dark";
}
function resolvedTheme() {
  const set = state.data.settings.theme || "system";
  if (set === "light" || set === "day") return "light";
  if (set === "dark" || set === "night") return "dark";
  if (set === "auto") return autoThemeMode();
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function applyTheme() {
  const mode = resolvedTheme();
  document.documentElement.setAttribute("data-theme", mode);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", mode === "light" ? "#f5f5f2" : "#0b0c0d");
}

/* ---------------- generic ui ---------------- */

let modalReturnFocus = null;
let modalReturnMark = null;

function activateDialog(root) {
  const dialog = root && root.querySelector('[role="dialog"]');
  if (!dialog) return;
  const heading = dialog.querySelector("h1, h2, h3");
  if (heading && !dialog.getAttribute("aria-label")) {
    heading.id = "lyfe-modal-title";
    dialog.setAttribute("aria-labelledby", heading.id);
  }
  const app = document.getElementById("app");
  if (app) app.inert = true;
  document.body.classList.add("modal-open");
  setTimeout(() => {
    const el = dialog.querySelector('input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
    const first = dialog.querySelector('input:not([type=hidden]):not([type=checkbox]):not([disabled]), textarea') || el;
    if (first && !(first.closest(".settings-form"))) first.focus();
    else if (el) el.focus();
    else { dialog.setAttribute("tabindex", "-1"); dialog.focus(); }
  }, 0);
}

/* one dialog can open another; go back to where the first one was opened */
function rememberFocus(root) {
  if (root.querySelector(".overlay")) return;
  modalReturnFocus = document.activeElement;
  modalReturnMark = focusMark(document.getElementById("main"));
}

function openModal(inner, dialogClass) {
  const root = document.getElementById("modal-root");
  rememberFocus(root);
  document.getElementById("toast-root").innerHTML = "";     // it would cover the dialog's buttons
  root.innerHTML =
    `<div class="overlay" data-action="overlay-close"><div class="modal${dialogClass ? " " + esc(dialogClass) : ""}" role="dialog" aria-modal="true">${inner}</div></div>`;
  activateDialog(root);
}

function closeModal() {
  const returnTo = modalReturnFocus, mark = modalReturnMark;
  modalReturnFocus = modalReturnMark = null;
  document.getElementById("modal-root").innerHTML = "";
  const app = document.getElementById("app");
  if (app) app.inert = false;
  document.body.classList.remove("modal-open");
  confirmCb = null;
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true }); else focusBack(document.getElementById("main"), mark);
  }, 0);
}

let confirmCb = null;
function confirmDialog(message, cb, yesLabel, title) {
  openModal(
    `<div class="modal-head"><h3>${esc(title || "Are you sure?")}</h3></div>
     <p class="confirm-msg">${esc(message)}</p>
     <div class="modal-actions">
       <button type="button" class="btn" data-action="modal-close">Cancel</button>
       <button type="button" class="btn btn-primary" data-action="confirm-yes">${esc(yesLabel || "Delete")}</button>
     </div>`
  );
  confirmCb = cb;
}

/* ---------------- undo ----------------
   Anything that removes or moves something can be taken back, from the message
   that appears or with Ctrl+Z. Only the items that changed are put back. */

const undoStack = [];
function pushUndo(run) { undoStack.push(run); if (undoStack.length > 30) undoStack.shift(); }

function act(message, lists, change, link) {
  const before = lists.map(k => [k, state.data[k].map(x => [x, Object.assign({}, x)])]);
  change();
  const back = [], added = [];
  for (const [k, old] of before) {
    const now = new Map(state.data[k].map(x => [x.id, x])), had = new Set(old.map(x => x[1].id));
    old.forEach(([, was], at) => {
      const is = now.get(was.id), keys = is ? new Set([...Object.keys(was), ...Object.keys(is)]) : null;
      if (!is || [...keys].some(key => was[key] !== is[key])) back.push([k, was, at]);
    });
    state.data[k].forEach(x => { if (!had.has(x.id)) added.push([k, x.id]); });
  }
  if (back.length || added.length) pushUndo(() => {
    for (const [k, id] of added) state.data[k] = state.data[k].filter(x => x.id !== id);
    for (const [k, was, at] of back) {
      const item = Object.assign({}, was, { updatedAt: Date.now() }), i = state.data[k].findIndex(x => x.id === was.id);
      if (i < 0) state.data[k].splice(Math.min(at, state.data[k].length), 0, item); else state.data[k][i] = item;
    }
    save();
  });
  const saved = save();
  render();
  if (message) toast(saved ? message : "This change is not saved yet", { undo: true, link });
}

function undo() {
  const run = undoStack.pop();
  if (!run) { toast("Nothing to undo"); return; }
  run();
  render();
  toast("Undone");
}

let toastTimer = null;
function toast(msg, options) {
  const o = options || {}, root = document.getElementById("toast-root");
  root.innerHTML = `<div class="toast"><span>${esc(msg)}</span>${o.link ? `<button type="button" data-action="${esc(o.link.action)}" data-id="${esc(o.link.id)}">${esc(o.link.label)}</button>` : ""}${o.undo ? `<button type="button" data-action="undo">Undo</button>` : ""}</div>`;
  const leave = () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => { root.innerHTML = ""; }, o.undo || o.link ? 9000 : 3200); };
  root.onpointerenter = root.onfocusin = () => clearTimeout(toastTimer);
  root.onpointerleave = root.onfocusout = leave;
  leave();
}

/* ---------------- sounds: off unless switched on ---------------- */

let sfxCtx = null;
function ensureSfxCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  sfxCtx = sfxCtx || new AC();
  if (sfxCtx.state === "suspended") { try { sfxCtx.resume(); } catch (e) { /* needs a gesture first */ } }
  return sfxCtx;
}
function tone(notes, volume, length) {
  try {
    const ctx = ensureSfxCtx();
    if (!ctx) return;
    notes.forEach(([freq, at]) => {
      const t = ctx.currentTime + at, g = ctx.createGain(), o = ctx.createOscillator();
      g.connect(ctx.destination);
      g.gain.setValueAtTime(volume, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + length);
      o.type = "sine"; o.frequency.value = freq;
      o.connect(g); o.start(t); o.stop(t + length + .02);
    });
  } catch (e) { /* sound is never needed to use Lyfe */ }
}
function sfxClick(kind) {
  if (state.data.settings.sound !== true) return;
  if (kind === "check") tone([[587, 0], [784, .07]], .07, .3); else tone([[660, 0]], .035, .07);
}

/* ---------------- reminders: ring while Lyfe is open ---------------- */

let alarmTask = null;
let alarmTimer = null;
let alarmReturn = null;

function taskDueMs(t) {
  if (!t.due) return null;
  const p = String(t.due).split("-").map(Number), q = realTime(t.dueTime) ? t.dueTime.split(":").map(Number) : [9, 0];
  return new Date(p[0], (p[1] || 1) - 1, p[2] || 1, q[0], q[1], 0, 0).getTime();
}

function startAlarm(task) {
  if (alarmTask) return;       // one at a time; the next one follows the answer
  alarmTask = task;
  alarmReturn = document.activeElement;
  const fx = document.createElement("div");
  fx.id = "alarm-fx";
  fx.setAttribute("role", "alertdialog");
  fx.setAttribute("aria-modal", "true");
  fx.setAttribute("aria-labelledby", "alarm-title");
  fx.innerHTML = `
    <div class="alarm-box">
      <p class="alarm-flag">${deskIcon("bell")}Reminder${task.due === todayStr() && task.dueTime ? ", " + esc(LyfeWhen.timeLabel(task.dueTime)) : ", " + esc([LyfeWhen.dateLabel(task.due, todayStr()), LyfeWhen.timeLabel(task.dueTime)].filter(Boolean).join(", "))}</p>
      <h2 id="alarm-title">${esc(task.title)}</h2>
      <div class="alarm-actions">
        <button type="button" class="btn btn-primary" data-action="alarm-done" data-id="${esc(task.id)}">Done</button>
        <button type="button" class="btn" data-action="alarm-later" data-id="${esc(task.id)}">In 10 minutes</button>
        <button type="button" class="btn" data-action="alarm-ack" data-id="${esc(task.id)}">Stop</button>
      </div>
    </div>`;
  document.body.appendChild(fx);
  fx.querySelector("button").focus();
  if (state.data.settings.alarmSound === false) return;
  let rings = 0;
  const ring = () => { tone([[880, 0], [660, .22], [880, .44]], .14, .2); if (++rings >= 20) clearInterval(alarmTimer); };
  ring();
  alarmTimer = setInterval(ring, 1600);
}

function stopAlarm() {
  clearInterval(alarmTimer);
  alarmTimer = null;
  alarmTask = null;
  document.getElementById("alarm-fx")?.remove();
  if (alarmReturn && alarmReturn.isConnected) alarmReturn.focus();
}

function checkAlarms() {
  if (alarmTask) return;
  const now = Date.now();
  const t = state.data.tasks.find(x => x.important && x.status !== "done" && !x.alarmAck
    && taskDueMs(x) !== null && Math.max(taskDueMs(x), x.ringAt || 0) <= now);
  if (t) startAlarm(t);
}

/* ---------------- finishing and repeating ---------------- */

const seriesNext = (t, due) => (t.series || t.id) + "@" + due;
function finishTask(t) {
  t.status = "done";
  t.completedAt = t.updatedAt = Date.now();
  t.alarmAck = true;
  if (!t.repeat || !t.due) return null;
  const today = todayStr(), due = LyfeWhen.nextDate(t.repeat, t.repeatFrom || t.due, t.due < today ? today : t.due);
  if (!due || state.data.tasks.some(x => x.id === seriesNext(t, due))) return null;
  const next = Object.assign({}, t, { id: seriesNext(t, due), series: t.series || t.id, due, status: "open", completedAt: null, alarmAck: false, createdAt: Date.now() });
  for (const k of ["repeatFrom", "ringAt", "rank", "rankIn"]) delete next[k];
  state.data.tasks.push(next);
  return next;
}
function reopenTask(t) {
  t.status = "open";
  t.completedAt = null;
  t.updatedAt = Date.now();
  if (!t.repeat || !t.due) return;
  // the follow-on was only made because this one was finished
  const today = todayStr(), due = LyfeWhen.nextDate(t.repeat, t.repeatFrom || t.due, t.due < today ? today : t.due);
  state.data.tasks = state.data.tasks.filter(x => !(due && x.id === seriesNext(t, due) && x.status !== "done" && x.createdAt === x.updatedAt));
}
function finish(t) {
  let next = null;
  act("", ["tasks"], () => { next = finishTask(t); if (next) next.updatedAt = next.createdAt; });
  toast(next ? "Done. Next one " + LyfeWhen.dateLabel(next.due, todayStr()).replace(/^To/, "to") : "Done", { undo: true });
}

/* ---------------- shared fragments ---------------- */

function pageHead(h1, actionsHtml, note) {
  return `<header class="page-head">
    <div><h1>${h1}</h1>${note ? `<p>${esc(note)}</p>` : ""}</div>
    ${actionsHtml ? `<div class="page-actions">${actionsHtml}</div>` : ""}
  </header>`;
}

function emptyState(title, note) {
  return `<div class="empty"><h2>${esc(title)}</h2>${note ? `<p>${esc(note)}</p>` : ""}</div>`;
}

function bar(pct, fillClass) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return `<div class="bar-row"><div class="bar" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100" aria-label="Progress"><i class="${fillClass || ""}" style="width:${p}%"></i></div><span class="bar-pct">${p}%</span></div>`;
}

function taskRow(t, opts) {
  const o = opts || {}, done = t.status === "done", event = t.kind === "event", today = todayStr();
  const project = t.projectId && state.data.projects.find(p => p.id === t.projectId);
  const time = LyfeWhen.timeLabel(t.dueTime), late = !done && t.due && t.due < today;
  const when = done ? "" : [t.due && (!o.hideDue || late) ? LyfeWhen.dateLabel(t.due, today) : "", time ? time + (t.endTime ? " to " + LyfeWhen.timeLabel(t.endTime) : "") : ""].filter(Boolean).join(", ");
  const meta = [
    when ? `<b class="${late ? "late" : ""}">${esc(when)}</b>` : "",
    !done && t.repeat ? `<span>${deskIcon("repeat")}${esc(LyfeWhen.repeatLabel(t.repeat))}</span>` : "",
    !done && t.important ? `<span>${deskIcon("bell")}Reminder</span>` : "",
    project ? `<span>${deskIcon("memory")}${esc(project.name)}</span>` : "",
    !done && t.priority === "High" ? `<span class="high">High priority</span>` : "",
    t.notes ? `<span class="task-note">${esc(snippet(t.notes))}</span>` : "",
  ].join("");
  return `<li class="task${done ? " done" : ""}${event ? " event" : ""}" data-id="${esc(t.id)}">
    ${o.grip ? `<button type="button" class="grip" aria-label="Reorder ${esc(t.title)}. Press the up or down arrow" title="Drag to reorder">${deskIcon("grip")}</button>` : ""}
    ${event && !done ? `<span class="check-space">${deskIcon("calendar")}</span>` : `<button type="button" class="check" data-action="toggle-task" data-id="${esc(t.id)}" aria-pressed="${done}" aria-label="${done ? "Mark as not done" : "Mark as done"}: ${esc(t.title)}"></button>`}
    <button type="button" class="task-main" data-action="edit-task" data-id="${esc(t.id)}"><span class="task-title">${esc(t.title)}</span>${meta ? `<span class="task-meta">${meta}</span>` : ""}</button>
    <span class="row-actions">
      ${done ? "" : `<button type="button" class="icon-btn" data-action="snooze-task" data-id="${esc(t.id)}" aria-haspopup="menu" aria-label="Move ${esc(t.title)} to another day" title="Move to another day">${deskIcon("snooze")}</button>`}
      <button type="button" class="icon-btn" data-action="delete-task" data-id="${esc(t.id)}" aria-label="Delete ${esc(t.title)}" title="Delete">${deskIcon("close")}</button>
    </span>
  </li>`;
}

function weekRange() {
  const d = new Date();
  const dow = (d.getDay() + 6) % 7;
  const mon = new Date(d); mon.setDate(d.getDate() - dow);
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
  return [isoOf(mon), isoOf(sun)];
}
function weekLog() {
  const [a, b] = weekRange();
  return state.data.worklog.filter(e => e.date >= a && e.date <= b);
}
function weekHours() {
  return weekLog().reduce((s, e) => s + (typeof e.hours === "number" ? e.hours : 0), 0);
}

/* ---------------- view: today ---------------- */

function viewToday() { return deskToday(); }

function contactKey() {
  return "lyfe.people.1." + ACTIVE_KEY;
}

function readConnectState() {
  try {
    const book = JSON.parse(localStorage.getItem(contactKey())) || {};
    const people = Array.isArray(book.people) ? book.people : [];
    const today = isoOf(new Date());
    return {
      profile: book.profile || {},
      saved: people.map(p => p.id),
      conversations: people.filter(p => p.note).map(p => ({
        id: p.id, context: p.name, messages: [{text:p.note}]
      })),
      notifications: people.filter(p => p.date && p.date <= today)
        .map(p => ({id:p.id, text:"Follow up with " + p.name, kind:"Follow-up"})),
    };
  } catch { return null; }
}

function aeroActiveObject() {
  const d = state.data;
  if (state.view === "notes" && state.noteId) {
    const note = d.notes.find(item => item.id === state.noteId);
    if (note) return { type: "note", id: note.id, title: note.title, detail: snippet(note.body) };
  }
  if (state.view === "docs" && state.docId) {
    const doc = d.docs.find(item => item.id === state.docId);
    if (doc) return { type: "doc", id: doc.id, title: doc.title, detail: snippet(doc.body) };
  }
  return null;
}

function aeroContextPack(surfaceOverride, query) {
  if (!window.AeroCore) return { id: "context-unavailable", surface: "aero", sources: [], memories: [], provenanceCoverage: 0 };
  const surface = surfaceOverride || (state.view === "sol" ? state.aeroSourceView : topSectionOf(state.view));
  const pack = AeroCore.contextPack({
    lyfe: state.data,
    aero: state.data.aero,
    connect: readConnectState() || {},
    connectSuite: {},
    gmail: gmailMessages,
    knowledge: window.AeroKnowledge ? AeroKnowledge.context(query || "", 6) : [],
    surface,
    activeObject: state.view === "sol" ? state.aeroObject : aeroActiveObject(),
    sourcePolicy: state.data.settings.aeroSources || {},
  });
  state.data.aero.lastContext = pack;
  return pack;
}

function syncProfileToConnect() {
  if (!state.data.settings.connectSync) {
    try {
      const book = JSON.parse(localStorage.getItem(contactKey())) || {};
      delete book.profile;
      localStorage.setItem(contactKey(), JSON.stringify(book));
    } catch {}
    return;
  }
  try {
    const connect = readConnectState() || {};
    const s = state.data.settings;
    connect.profile = Object.assign({}, connect.profile || {}, {
      name: s.name || "",
      username: s.username || "",
      city: s.city || s.country || "",
      headline: s.headline || "",
      bio: s.bio || "",
      website: s.website || "",
      sparks: Array.isArray(s.profileInterests) ? s.profileInterests.slice(0, 8) : [],
      prompt: s.bio || s.headline || "",
    });
    connect.onboarded = connect.onboarded === true || !!s.name;
    const book = JSON.parse(localStorage.getItem(contactKey())) || {};
    book.profile = connect.profile;
    localStorage.setItem(contactKey(), JSON.stringify(book));
  } catch (e) {
    toast("Profile saved in Lyfe, but Connect could not be updated on this device");
  }
}

/* ---------------- sections inside Tasks and Notes ----------------
   Tasks, Projects, Goals and Notes always show. The others appear once they
   hold something, or when switched on in Settings. */

const OPTIONAL_SECTIONS = [["work", "Work log", "worklog", "Hours and what you did each day"], ["education", "Learning", "education", "Courses, books and skills"], ["docs", "Docs", "docs", "Longer writing, kept apart from notes"], ["saved", "Saved", "saved", "Emails you saved from Gmail"]];

function sectionTabs(group, current) {
  const sets = {
    tracking: [["tasks", "Tasks"], ["projects", "Projects"], ["goals", "Goals"], ["work", "Work log"], ["education", "Learning"]],
    library: [["notes", "Notes"], ["docs", "Docs"], ["saved", "Saved"]],
  };
  const shown = id => {
    const extra = OPTIONAL_SECTIONS.find(s => s[0] === id);
    return !extra || id === current || state.data[extra[2]].length > 0 || state.data.settings.sections[id] === true;
  };
  const tabs = (sets[group] || []).filter(t => shown(t[0]));
  if (tabs.length < 2) return "";
  return `<nav class="section-tabs" aria-label="${group === "library" ? "Notes" : "Tasks"} sections">${tabs.map(([id, label]) =>
    `<button type="button" class="section-tab" data-action="nav" data-view="${id}" ${current === id ? `aria-current="page"` : ""}>${esc(label)}</button>`
  ).join("")}</nav>`;
}

/* ---------------- view: about you ---------------- */

function viewProfile() {
  const s = state.data.settings;
  const interests = Array.isArray(s.profileInterests) ? s.profileInterests : [];
  return `<div class="page narrow">${pageHead("About you", "", "All of this is optional. Aero uses it when the Profile source is on, and it shows on your own People page. It is never public.")}
    <form class="plain-form" data-form="profile">
      <div class="fld-row">${fld("Name", `<input name="name" maxlength="60" value="${esc(s.name)}" autocomplete="name">`)}${fld("Username", `<input name="username" maxlength="32" value="${esc(s.username)}" autocomplete="username">`)}</div>
      ${fld("What you are working on", `<input name="headline" maxlength="100" value="${esc(s.headline)}">`)}
      <div class="fld-row">${fld("City or time zone", `<input name="city" maxlength="70" value="${esc(s.city)}">`)}${fld("Country", `<input name="country" maxlength="70" value="${esc(s.country)}" autocomplete="country-name">`)}</div>
      ${fld("Website", `<input name="website" maxlength="200" value="${esc(s.website)}" inputmode="url">`)}
      ${fld("About you", `<textarea name="bio" rows="4" maxlength="500">${esc(s.bio)}</textarea>`)}
      ${fld("Interests, separated by commas", `<input name="interests" maxlength="240" value="${esc(interests.join(", "))}">`)}
      <label class="settings-check"><input type="checkbox" name="connectSync" value="yes" ${s.connectSync ? "checked" : ""}><span><b>Show these on my People page</b><small>Only you can see that page.</small></span></label>
      <div class="desk-actions"><button class="btn btn-primary" type="submit">Save</button></div>
    </form></div>`;
}

/* ---------------- view: tasks ---------------- */

function viewTasks() {
  const today = todayStr(), week = addDaysISO(today, 7), s = state;
  const areas = [...new Set(s.data.tasks.map(x => x.area).filter(Boolean))].sort();
  const projects = s.data.projects.filter(p => s.data.tasks.some(x => x.projectId === p.id));
  const known = s.taskAreaFilter === "all" || areas.includes(s.taskAreaFilter) || projects.some(p => "project:" + p.id === s.taskAreaFilter);
  if (!known) s.taskAreaFilter = "all";
  const fits = x => s.taskAreaFilter === "all" || (s.taskAreaFilter.startsWith("project:") ? x.projectId === s.taskAreaFilter.slice(8) : x.area === s.taskAreaFilter);
  const all = s.data.tasks.filter(fits), open = all.filter(x => x.status !== "done" && !(x.kind === "event" && x.due && x.due < today));
  const done = all.filter(x => x.status === "done").sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));
  const groups = [
    ["Overdue", "overdue", open.filter(x => x.due && x.due < today)],
    ["Today", today, open.filter(x => x.due === today)],
    ["Next 7 days", "next", open.filter(x => x.due > today && x.due <= week)],
    ["Later", "later", open.filter(x => x.due > week)],
    ["No date", "someday", open.filter(x => !x.due)],
  ].map(([label, key, list]) => [label, key, list.sort(byPlan(key))]).filter(g => g[2].length);
  const option = (v, l) => `<option value="${esc(v)}" ${s.taskAreaFilter === v ? "selected" : ""}>${esc(l)}</option>`;
  const showDone = s.taskStatusFilter === "done";
  const filters = !s.data.tasks.length ? "" : `<div class="filter-bar"><div class="seg" role="group" aria-label="Show">
      ${[["open", `To do${open.length ? " " + open.length : ""}`], ["done", `Done${done.length ? " " + done.length : ""}`]].map(([v, l]) => `<button type="button" data-action="task-status" data-v="${v}" aria-pressed="${showDone === (v === "done")}">${l}</button>`).join("")}</div>
      ${areas.length > 1 || projects.length ? `<select id="task-area-filter" aria-label="Filter tasks">${option("all", "Everything")}${projects.length ? `<optgroup label="Project">${projects.map(p => option("project:" + p.id, p.name)).join("")}</optgroup>` : ""}${areas.length > 1 ? `<optgroup label="Area">${areas.map(a => option(a, a)).join("")}</optgroup>` : ""}</select>` : ""}</div>`;
  const body = showDone
    ? done.length ? `<ul class="task-list" aria-label="Done">${done.slice(0, 200).map(x => taskRow(x)).join("")}</ul>${done.length > 200 ? `<p class="desk-hint">Showing the latest 200 of ${done.length}. Search finds the rest.</p>` : ""}` : emptyState("Nothing finished yet")
    : groups.length ? groups.map(([label, key, list]) => `<section class="plan-section"><div class="plan-head"><h2>${label}</h2><span class="g-count">${list.length}</span></div>
        <ul class="task-list" data-group="${key}" aria-label="${label}">${list.map(x => taskRow(x, { hideDue: label === "Today", grip: list.length > 1 && ["Today", "Overdue", "No date"].includes(label) })).join("")}</ul></section>`).join("")
    : s.data.tasks.length ? emptyState("Nothing left to do here") : emptyState("No tasks yet", "Type one in the box above. Add a day or a time and Lyfe will sort it for you.");
  return `<div class="page">${pageHead("Tasks")}${filters}${body}</div>`;
}

/* ---------------- view: projects ---------------- */

function editDelete(kind, id, name) {
  return `<span class="row-actions"><button type="button" class="icon-btn" data-action="edit-${kind}" data-id="${esc(id)}" aria-label="Edit ${esc(name)}" title="Edit">${deskIcon("edit")}</button><button type="button" class="icon-btn" data-action="delete-${kind}" data-id="${esc(id)}" aria-label="Delete ${esc(name)}" title="Delete">${deskIcon("close")}</button></span>`;
}

function viewProjects() {
  const list = state.data.projects.slice().sort((a, b) => (PROJ_ORDER[a.status] || 0) - (PROJ_ORDER[b.status] || 0) || (b.createdAt || 0) - (a.createdAt || 0));
  const cards = list.map(p => {
    const linked = state.data.tasks.filter(x => x.projectId === p.id), done = linked.filter(x => x.status === "done").length;
    const left = linked.length - done;
    return `<article class="card"><div class="card-top"><h2>${esc(p.name)}</h2>${editDelete("project", p.id, p.name)}</div>
      ${p.status !== "active" ? `<span class="tag">${esc(labelOf(PROJECT_STATUSES, p.status))}</span>` : ""}
      ${p.description ? `<p class="card-desc">${esc(p.description)}</p>` : ""}
      ${bar(linked.length && !p.progress ? done / linked.length * 100 : p.progress || 0, p.status === "completed" ? "full" : "")}
      <div class="card-foot">${linked.length ? `<button type="button" class="quiet-btn" data-action="project-tasks" data-id="${esc(p.id)}">${left ? left + (left === 1 ? " task left" : " tasks left") : "All tasks done"}</button>` : "<span>No tasks yet</span>"}${p.targetDate ? `<span>Target ${esc(fmtShort(p.targetDate))}</span>` : ""}</div>
    </article>`;
  }).join("");
  return `<div class="page">${pageHead("Projects", `<button type="button" class="btn btn-primary" data-action="new-project">New project</button>`)}
    ${list.length ? `<div class="cards">${cards}</div>` : emptyState("No projects yet", "A project groups tasks that belong together. Pick the project when you edit a task.")}</div>`;
}

/* ---------------- view: goals ---------------- */

function viewGoals() {
  const list = state.data.goals.slice().sort((a, b) => (a.status === "achieved") - (b.status === "achieved") || (a.horizon || "9999").localeCompare(b.horizon || "9999"));
  const cards = list.map(g => {
    const ms = g.milestones || [], doneCt = ms.filter(m => m.done).length, reached = g.status === "achieved";
    return `<article class="card"><div class="card-top"><h2>${esc(g.title)}</h2>${editDelete("goal", g.id, g.title)}</div>
      ${g.why ? `<p class="card-desc">${esc(g.why)}</p>` : ""}
      ${reached || g.horizon ? `<div class="card-foot">${reached ? `<span class="tag">Achieved</span>` : ""}${g.horizon ? `<span>By ${esc(fmtShort(g.horizon))}</span>` : ""}</div>` : ""}
      ${ms.length ? bar(reached ? 100 : doneCt / ms.length * 100) + `<ul class="ms-list">${ms.map(m => `<li class="${m.done ? "done" : ""}"><button type="button" class="check" data-action="toggle-milestone" data-goal="${esc(g.id)}" data-mid="${esc(m.id)}" aria-pressed="${!!m.done}" aria-label="${m.done ? "Mark as not done" : "Mark as done"}: ${esc(m.text)}"></button><span>${esc(m.text)}</span></li>`).join("")}</ul>` : ""}
    </article>`;
  }).join("");
  return `<div class="page">${pageHead("Goals", `<button type="button" class="btn btn-primary" data-action="new-goal">New goal</button>`)}
    ${list.length ? `<div class="cards">${cards}</div>` : emptyState("No goals yet", "Write down something bigger, why it matters, and the steps on the way.")}</div>`;
}

/* ---------------- view: learning ---------------- */

function viewEducation() {
  const list = state.data.education.filter(e => state.eduFilter === "all" || e.status === state.eduFilter)
    .sort((a, b) => (EDU_ORDER[a.status] ?? 9) - (EDU_ORDER[b.status] ?? 9) || String(a.title).localeCompare(String(b.title)));
  const filterBar = !state.data.education.length ? "" : `<div class="filter-bar"><div class="seg" role="group" aria-label="Show">${[["all", "All"], ...EDU_STATUSES].map(([v, l]) =>
    `<button type="button" data-action="edu-filter" data-v="${v}" aria-pressed="${state.eduFilter === v}">${l}</button>`).join("")}</div></div>`;
  const cards = list.map(e => `<article class="card"><div class="card-top"><h2>${esc(e.title)}</h2>${editDelete("edu", e.id, e.title)}</div>
      <p class="card-desc">${esc([e.provider, e.kind].filter(Boolean).join(", "))}</p>
      ${bar(e.status === "completed" ? 100 : e.progress || 0, e.status === "completed" ? "full" : "")}
      <div class="card-foot"><span>${esc(labelOf(EDU_STATUSES, e.status))}</span><span>${esc([e.startDate ? "Started " + fmtShort(e.startDate) : "", e.targetDate ? "Target " + fmtShort(e.targetDate) : ""].filter(Boolean).join(", "))}</span></div></article>`).join("");
  return `<div class="page">${pageHead("Learning", `<button type="button" class="btn btn-primary" data-action="new-edu">New entry</button>`)}${filterBar}
    ${list.length ? `<div class="cards">${cards}</div>` : state.data.education.length ? emptyState("Nothing here") : emptyState("Nothing yet", "Keep track of a course, a book or a skill.")}</div>`;
}

/* ---------------- view: work log ---------------- */

function viewWork() {
  const byDate = {};
  for (const e of state.data.worklog) (byDate[e.date] = byDate[e.date] || []).push(e);
  const dates = Object.keys(byDate).sort().reverse(), wk = weekLog(), hours = weekHours();
  const days = dates.slice(0, 120).map(date => {
    const total = byDate[date].reduce((s, e) => s + (typeof e.hours === "number" ? e.hours : 0), 0);
    return `<section class="plan-section"><div class="plan-head"><h2>${esc(fmtLongISO(date))}</h2>${total ? `<span class="g-count">${fmtHours(total)} h</span>` : ""}</div><ul class="task-list">${byDate[date].map(e => `<li class="task log-entry"><span class="task-main"><span class="task-title">${esc(e.text)}</span>${typeof e.hours === "number" ? `<span class="task-meta"><b>${fmtHours(e.hours)} h</b></span>` : ""}</span>
      <span class="row-actions"><button type="button" class="icon-btn" data-action="delete-log" data-id="${esc(e.id)}" aria-label="Delete ${esc(e.text.slice(0, 60))}" title="Delete">${deskIcon("close")}</button></span></li>`).join("")}</ul></section>`;
  }).join("");
  return `<div class="page">${pageHead("Work log", "", wk.length ? `This week: ${wk.length} ${wk.length === 1 ? "entry" : "entries"}${hours ? ", " + fmtHours(hours) + " hours" : ""}` : "")}
    <form data-form="log" class="plain-form log-form">
      ${fld("What did you do?", `<textarea name="text" rows="2" required maxlength="4000"></textarea>`)}
      <div class="fld-row">${fld("Date", `<input type="date" name="date" value="${todayStr()}" required>`)}${fld("Hours (optional)", `<input type="number" name="hours" min="0" max="24" step="0.25">`)}<button class="btn btn-primary" type="submit">Add</button></div>
    </form>${days || emptyState("No entries yet")}</div>`;
}

/* ---------------- views: notes & docs (pads) ---------------- */

function sortedPad(kind) {
  const cfg = PADS[kind], q = state[cfg.query].trim().toLowerCase();
  return state.data[cfg.key]
    .filter(n => !q || (n.title || "").toLowerCase().includes(q) || (n.body || "").toLowerCase().includes(q))
    .sort((a, b) => !!a.pinned !== !!b.pinned ? (a.pinned ? -1 : 1) : (b.updatedAt || 0) - (a.updatedAt || 0));
}

function padListHtml(kind) {
  const cfg = PADS[kind], items = sortedPad(kind);
  if (!items.length) return `<li class="desk-hint">${state[cfg.query] ? "Nothing found." : cfg.emptyList}</li>`;
  return items.slice(0, 400).map(n => `<li><button type="button" class="pad-row" ${n.id === state[cfg.sel] ? `aria-current="true"` : ""} data-action="select-pad" data-kind="${kind}" data-id="${esc(n.id)}" data-pad-row="${esc(n.id)}">
      <strong class="pad-row-title">${esc((n.title || "").trim() || "Untitled")}</strong><span class="pad-row-snip">${esc(snippet(n.body))}</span>
      <small>${n.pinned ? "Pinned, " : ""}${esc(timeAgo(n.updatedAt))}${(n.images || []).length ? ", " + n.images.length + (n.images.length === 1 ? " photo" : " photos") : ""}</small></button></li>`).join("");
}

function viewPad(kind) {
  const cfg = PADS[kind], items = state.data[cfg.key], n = items.find(x => x.id === state[cfg.sel]) || null;
  const newBtn = `<button type="button" class="btn btn-primary" data-action="new-pad" data-kind="${kind}">New ${cfg.noun}</button>`;
  if (!items.length) return `<div class="page">${pageHead(kind === "notes" ? "Notes" : "Docs", newBtn)}${emptyState(cfg.emptyList, kind === "notes" ? "Start one here, or type “note:” and your words in the box above." : "")}</div>`;
  const editor = n ? `<button type="button" class="quiet-btn pad-back" data-action="close-pad" data-kind="${kind}">‹ All ${cfg.key}</button>
       <input type="text" id="pad-title" data-kind="${kind}" value="${esc(n.title)}" placeholder="Title" aria-label="Title" maxlength="200" autocomplete="off">
       <textarea id="pad-body" data-kind="${kind}" aria-label="Text" placeholder="Write here. It saves as you type.">${esc(n.body)}</textarea>
       ${(n.images || []).length ? `<div class="pad-thumbs">${n.images.map((im, i) => `<button type="button" class="pad-thumb" data-action="open-img" data-kind="${kind}" data-id="${esc(n.id)}" data-img="${esc(im.id)}" aria-label="Open photo ${i + 1}"><img src="${im.data}" alt=""></button>`).join("")}</div>` : ""}
       <input type="file" id="pad-img-input" data-kind="${kind}" accept="image/*" multiple hidden>
       <div class="pad-foot"><span id="pad-state">Edited ${esc(timeAgo(n.updatedAt))}</span><button type="button" class="quiet-btn" data-action="pad-add-img" data-kind="${kind}">Add photo</button><button type="button" class="quiet-btn" data-action="toggle-pin" data-kind="${kind}" data-id="${esc(n.id)}" aria-pressed="${!!n.pinned}">${n.pinned ? "Unpin" : "Pin"}</button><button type="button" class="quiet-btn" data-action="delete-pad" data-kind="${kind}" data-id="${esc(n.id)}">Delete</button></div>`
    : `<p class="desk-hint">Choose a ${cfg.noun} to read or edit it.</p>`;
  return `<div class="page">${pageHead(kind === "notes" ? "Notes" : "Docs", newBtn)}<div class="pad-wrap${n ? " open" : ""}"><div class="pad-list-col">
      <input type="search" id="pad-search" data-kind="${kind}" placeholder="${esc(cfg.searchPh)}" aria-label="${esc(cfg.searchPh)}" value="${esc(state[cfg.query])}" autocomplete="off">
      <ul class="pad-list" id="pad-list">${padListHtml(kind)}</ul></div>
      <section class="pad-editor" aria-label="${cfg.noun === "note" ? "Note" : "Doc"}">${editor}</section></div></div>`;
}

function refreshPadList(kind) {
  const ul = document.getElementById("pad-list");
  if (ul) ul.innerHTML = padListHtml(kind);
}

let padSaveTimer = null;
let padDirty = false;     // typed but not yet written to storage
function currentPad(kind) { const cfg = PADS[kind || (state.view === "docs" ? "docs" : "notes")]; return state.data[cfg.key].find(x => x.id === state[cfg.sel]) || null; }
function onPadInput(kind) {
  const n = currentPad(kind);
  if (!n) return;
  const t = document.getElementById("pad-title"), b = document.getElementById("pad-body");
  if (t) n.title = t.value;
  if (b) n.body = b.value;
  n.updatedAt = Date.now();
  padDirty = true;
  clearTimeout(padSaveTimer);
  padSaveTimer = setTimeout(save, 350);
  const row = document.querySelector(`[data-pad-row="${CSS.escape(n.id)}"]`);
  if (row) {
    row.querySelector(".pad-row-title").textContent = (n.title || "").trim() || "Untitled";
    row.querySelector(".pad-row-snip").textContent = snippet(n.body);
  }
}
function flushPad() { if (padDirty) { clearTimeout(padSaveTimer); save(); } }

/* ---------------- photos (notes & docs) ---------------- */

function shrinkImage(file, maxDim = 1000, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve({ data: c.toDataURL("image/jpeg", quality), w, h });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

async function addPhotosToPad(kind, fileList) {
  const cfg = PADS[kind];
  const padId = state[cfg.sel], find = () => state.data[cfg.key].find(x => x.id === padId);
  if (!find()) return;
  flushPad();
  const files = Array.from(fileList || []).filter(f => /^image\//.test(f.type)).slice(0, 6);
  if (!files.length) return;
  let added = 0;
  for (const f of files) {
    let im = null;
    try { im = await shrinkImage(f); } catch (e) { toast("That file could not be read as a photo"); continue; }
    const item = find();
    if (!item) return;
    const photo = { id: uid(), data: im.data, w: im.w, h: im.h };
    item.images = (item.images || []).concat(photo);
    item.updatedAt = Date.now();
    if (!save()) {
      item.images = item.images.filter(x => x !== photo);
      save();
      toast("There is no room for that photo. Download a backup, then delete some older photos.");
      break;
    }
    added++;
  }
  if (added) { render(); toast(added === 1 ? "Photo added" : added + " photos added"); }
}

function openLightbox(kind, itemId, imgId) {
  const item = state.data[PADS[kind].key].find(x => x.id === itemId);
  const im = item && (item.images || []).find(i => i.id === imgId);
  if (!im) return;
  const root = document.getElementById("modal-root");
  rememberFocus(root);
  root.innerHTML =
    `<div class="overlay lightbox" data-action="overlay-close">
      <figure class="lightbox-body" role="dialog" aria-modal="true" aria-label="Attached photo">
        <img src="${im.data}" alt="attached photo">
        <figcaption>
          <button class="btn btn-sm" data-action="modal-close">Close</button>
          <button class="btn btn-sm" data-action="delete-img" data-kind="${kind}" data-id="${esc(itemId)}" data-img="${esc(imgId)}">Delete</button>
        </figcaption>
      </figure>
    </div>`;
  activateDialog(root);
}

/* ---------------- view: Aero ----------------
   The conversation itself lives in /aero/ and replaces the next two functions
   when it loads (see loadAero in desk.js). The view id is "sol" so that old
   links and saved data keep working. */

function bubbleHtml(m) { return `<div class="msg ${m.role === "user" ? "user" : "sol"}"><div class="bubble">${esc(m.text)}</div></div>`; }
function handleUserMessage(text) {
  loadAero().then(() => handleUserMessage(text), () => toast("Aero could not load. Check your connection and try again."));
}

function viewSol() { return deskChat(); }

function scrollChat() {
  const log = document.getElementById("chat-log");
  if (log) log.scrollTop = log.scrollHeight;
}

function pushChat(role, text, meta) {
  const m = Object.assign({ id: uid(), role, text, ts: Date.now() }, meta || {});
  state.data.chat.push(m);
  if (state.data.chat.length > 300) state.data.chat = state.data.chat.slice(-300);
  save();
  if (state.view === "sol") {
    const log = document.getElementById("chat-log");
    if (log) {
      log.closest(".desk-chat")?.classList.add("has-chat");
      const emptyEl = log.querySelector(".empty");
      if (emptyEl) emptyEl.remove();
      log.insertAdjacentHTML("beforeend", bubbleHtml(m));
      scrollChat();
    }
  } else if (role === "sol") {
    state.unread++;
    renderNav();
  }
  return m;
}

/* ---------------- modals ---------------- */

function fld(label, inner, note) {
  return `<label class="fld"><span>${esc(label)}</span>${inner}${note ? `<small>${esc(note)}</small>` : ""}</label>`;
}

function selectHtml(name, options, selected) {
  return `<select name="${name}">${options.map(o => {
    const v = Array.isArray(o) ? o[0] : o;
    const l = Array.isArray(o) ? o[1] : o;
    return `<option value="${esc(v)}" ${v === selected ? "selected" : ""}>${esc(l)}</option>`;
  }).join("")}</select>`;
}

function modalHead(title) {
  return `<div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">${deskIcon("close")}</button></div>`;
}

function modalActions(saveLabel, removeKind, id) {
  return `<div class="modal-actions">
    ${removeKind ? `<button type="button" class="quiet-btn danger" data-action="delete-${removeKind}" data-id="${esc(id)}">Delete</button>` : ""}
    <button type="button" class="btn" data-action="modal-close">Cancel</button>
    <button type="submit" class="btn btn-primary">${esc(saveLabel)}</button>
  </div>`;
}

const REPEATS = [["", "Does not repeat"], ["day/1", "Every day"], ["weekday", "Every weekday"], ["week/1", "Every week"], ["week/2", "Every 2 weeks"], ["month/1", "Every month"], ["month/3", "Every 3 months"], ["year/1", "Every year"]];
function repeatFromForm(value, due, old) {
  if (!value || !due) return null;
  if (value === "keep") return old || null;
  if (value === "weekday") return { unit: "week", every: 1, days: [1, 2, 3, 4, 5] };
  const [unit, every] = value.split("/");
  return settleRepeat({ unit, every: Number(every) }, due);
}

function taskModal(task, preset) {
  const t = task || Object.assign({ title: "", area: "Personal", priority: "Medium", due: state.view === "today" ? todayStr() : state.view === "calendar" ? calendarDay() : "", dueTime: "", important: false, notes: "", projectId: "" }, preset);
  const projects = state.data.projects.filter(p => p.status !== "completed" || p.id === t.projectId), event = t.kind === "event";
  const repeats = t.repeat ? [["keep", LyfeWhen.repeatLabel(t.repeat)], ...REPEATS] : REPEATS;
  const extra = t.priority !== "Medium" || t.area !== "Personal" && !!task;
  openModal(
    `${modalHead((task ? "Edit " : "New ") + (event ? "event" : "task"))}
     <form data-form="task">
       <input type="hidden" name="id" value="${task ? esc(task.id) : ""}">
       ${fld("What", `<input type="text" name="title" required maxlength="200" value="${esc(t.title)}" autocomplete="off">`)}
       <div class="fld-row">
         ${fld("Date", `<input type="date" name="due" value="${esc(t.due || "")}">`)}
         ${fld("Time", `<input type="time" name="dueTime" value="${esc(t.dueTime || "")}">`)}
         ${fld("Ends", `<input type="time" name="endTime" value="${esc(t.endTime || "")}">`)}
       </div>
       <div class="fld-row">
         ${fld("Repeat", selectHtml("repeat", repeats, t.repeat ? "keep" : ""))}
         ${fld("Type", selectHtml("kind", [["", "Task, can be ticked off"], ["event", "Event, happens at a time"]], event ? "event" : ""))}
       </div>
       <label class="settings-check"><input type="checkbox" name="important" value="yes" ${t.important ? "checked" : ""}><span><b>Remind me at this time</b><small>Lyfe rings only while it is open in a browser. With no time set, it rings at 9 am.</small></span></label>
       ${projects.length ? fld("Project", selectHtml("projectId", [["", "None"]].concat(projects.map(p => [p.id, p.name])), t.projectId || "")) : `<input type="hidden" name="projectId" value="">`}
       ${fld("Notes", `<textarea name="notes" rows="3">${esc(t.notes || "")}</textarea>`)}
       <details class="more-fields" ${extra ? "open" : ""}><summary>Priority and area</summary><div class="fld-row">
         ${fld("Priority", selectHtml("priority", PRIORITIES, t.priority))}
         ${fld("Area", selectHtml("area", AREAS, t.area))}
       </div></details>
       <p class="form-error" role="alert" hidden></p>
       ${modalActions(task ? "Save" : "Add", task && "task", task && task.id)}
     </form>`
  );
}

function projectModal(p) {
  const v = p || { name: "", area: "Work", status: "active", progress: 0, targetDate: "", description: "" };
  openModal(
    `${modalHead(p ? "Edit project" : "New project")}
     <form data-form="project">
       <input type="hidden" name="id" value="${p ? esc(p.id) : ""}">
       ${fld("Name", `<input type="text" name="name" required maxlength="160" value="${esc(v.name)}" autocomplete="off">`)}
       ${fld("What does finished look like?", `<textarea name="description" rows="2">${esc(v.description || "")}</textarea>`)}
       <div class="fld-row">
         ${fld("Target date", `<input type="date" name="targetDate" value="${esc(v.targetDate || "")}">`)}
         ${fld("Status", selectHtml("status", PROJECT_STATUSES, v.status))}
         ${fld("Area", selectHtml("area", AREAS, v.area))}
       </div>
       ${fld("Progress", `<span class="range-row"><input type="range" name="progress" min="0" max="100" step="5" value="${Number(v.progress) || 0}" data-out="proj-pct-out"><output id="proj-pct-out">${Number(v.progress) || 0}%</output></span>`, "Leave at 0% to count finished tasks instead.")}
       ${modalActions(p ? "Save" : "Add project", p && "project", p && p.id)}
     </form>`
  );
}

function msRowHtml(m) {
  return `<div class="ms-row" data-mid="${esc(m.id || "")}">
    <input type="text" maxlength="200" value="${esc(m.text || "")}" aria-label="Step">
    <button type="button" class="icon-btn" data-action="remove-ms-row" aria-label="Remove step">${deskIcon("close")}</button>
  </div>`;
}

function goalModal(g) {
  const v = g || { title: "", why: "", horizon: "", status: "active", milestones: [] };
  openModal(
    `${modalHead(g ? "Edit goal" : "New goal")}
     <form data-form="goal">
       <input type="hidden" name="id" value="${g ? esc(g.id) : ""}">
       ${fld("Goal", `<input type="text" name="title" required maxlength="200" value="${esc(v.title)}" autocomplete="off">`)}
       ${fld("Why it matters", `<textarea name="why" rows="2">${esc(v.why || "")}</textarea>`)}
       <div class="fld-row">
         ${fld("By", `<input type="date" name="horizon" value="${esc(v.horizon || "")}">`)}
         ${fld("Status", selectHtml("status", GOAL_STATUSES, v.status))}
       </div>
       <div class="fld"><span>Steps</span>
         <div id="milestones">${(v.milestones || []).map(msRowHtml).join("")}</div>
         <button type="button" class="quiet-btn" data-action="add-ms-row">Add a step</button>
       </div>
       ${modalActions(g ? "Save" : "Add goal", g && "goal", g && g.id)}
     </form>`
  );
}

function eduModal(e) {
  const v = e || { title: "", provider: "", kind: "Course", status: "in-progress", progress: 0, startDate: "", targetDate: "", notes: "" };
  openModal(
    `${modalHead(e ? "Edit entry" : "New learning entry")}
     <form data-form="edu">
       <input type="hidden" name="id" value="${e ? esc(e.id) : ""}">
       ${fld("What", `<input type="text" name="title" required maxlength="200" value="${esc(v.title)}" autocomplete="off">`)}
       <div class="fld-row">
         ${fld("School, site or author", `<input type="text" name="provider" maxlength="120" value="${esc(v.provider || "")}">`)}
         ${fld("Kind", selectHtml("kind", EDU_KINDS, v.kind))}
       </div>
       <div class="fld-row">
         ${fld("Status", selectHtml("status", EDU_STATUSES, v.status))}
         ${fld("Started", `<input type="date" name="startDate" value="${esc(v.startDate || "")}">`)}
         ${fld("Target date", `<input type="date" name="targetDate" value="${esc(v.targetDate || "")}">`)}
       </div>
       ${fld("Progress", `<span class="range-row"><input type="range" name="progress" min="0" max="100" step="5" value="${Number(v.progress) || 0}" data-out="edu-pct-out"><output id="edu-pct-out">${Number(v.progress) || 0}%</output></span>`)}
       ${modalActions(e ? "Save" : "Add", e && "edu", e && e.id)}
     </form>`
  );
}

function aeroTeachModal() {
  openModal(
    `${modalHead("Add a memory")}
     <form data-form="aero-teach">
       ${fld("What should Aero remember?", `<textarea name="claim" required maxlength="800" rows="4"></textarea>`)}
       <div class="fld-row">
         ${fld("It is", selectHtml("memoryType", [["semantic", "A fact or preference"], ["procedural", "How I do something"], ["project", "About one project"], ["episodic", "Something that happened"]], "semantic"))}
         ${fld("Applies to", `<input type="text" name="scope" maxlength="100" value="global">`, "“global”, or a project name.")}
       </div>
       ${modalActions("Remember")}
     </form>`
  );
}

/* ---------------- settings ---------------- */

function accountRowHtml() {
  if (CLOUD_MODE) {
    const u = window.LyfeCloud && LyfeCloud.user || { name: "", email: "" };
    return `<div class="set-row"><div><b>${esc(u.name || "Signed in")}</b><small>${esc(u.email ? u.email + ". " : "")}Your tasks and notes are saved in this browser and in your account.</small></div>
      <button type="button" class="btn btn-sm" data-action="sign-out">Sign out</button></div>
      ${syncState === "signed-out" ? `<div class="set-row"><div><b>Your sign-in has expired</b><small>Changes are saved here and will sync after you sign in.</small></div><button type="button" class="btn btn-sm btn-primary" data-action="sign-in">Sign in again</button></div>` : ""}
      ${guestWork() ? `<div class="set-row"><div><b>Guest work in this browser</b><small>${esc(workSummary(guestWork().data, guestWork().people.length))}</small></div><button type="button" class="btn btn-sm" data-action="guest-bring">Copy into my account</button></div>` : ""}`;
  }
  return `<div class="set-row"><div><b>You are using Lyfe as a guest</b><small>Everything is saved in this browser, on this device. It is not sent to us.</small></div>
    ${window.LyfeCloud && LyfeCloud.configured ? `<button type="button" class="btn btn-sm" data-action="sign-in">Sign in to sync</button>` : ""}</div>`;
}

function storageUse() {
  let used = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith("lyfe.")) used += k.length + localStorage.getItem(k).length; } } catch (e) { return ""; }
  // browsers count characters here, and allow about five million for a site
  return "Lyfe is using " + (used < 1e4 ? "less than 1%" : "about " + Math.max(1, Math.round(used / 52428.8)) + "%") + " of the space this browser allows.";
}

function settingsModal(section) {
  const s = state.data.settings, sources = s.aeroSources || {};
  const vault = window.AeroKnowledge ? AeroKnowledge.stats() : { records: 0, sources: {} };
  const cloud = window.LyfeCloud, canGroq = !!(cloud && cloud.configured && cloud.aeroGatewayEnabled && cloud.user);
  const check = (name, on, title, detail) => `<label class="settings-check"><input type="checkbox" name="${name}" ${on ? "checked" : ""}><span><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ""}</span></label>`;
  const memories = AeroCore.normalize(state.data.aero).memories.length;
  const damaged = readDamaged();
  openModal(
    `${modalHead("Settings")}
     <form data-form="settings" class="settings-form">
       <section id="set-account"><h4>Your data</h4>
         ${accountRowHtml()}
         <div class="set-row"><div><b>Backup</b><small>One file with everything Lyfe keeps: tasks, events, notes, projects, goals, people, Aero chats and your Aerodeck drawing.${s.lastBackup ? " Last downloaded " + esc(timeAgo(s.lastBackup)) + "." : ""} ${esc(storageUse())}</small></div>
           <span class="desk-actions"><button type="button" class="btn btn-sm btn-primary" data-action="export">Download backup</button><button type="button" class="btn btn-sm" data-action="import">Restore a backup</button></span></div>
         <div class="set-row"><div><b>Bring in a file</b><small>A text or Markdown note, a saved email, a Slack day file or an Aero export.</small></div><button type="button" class="btn btn-sm" data-desk="import">Choose file</button></div>
         ${damaged ? `<div class="set-row"><div><b>Unreadable copy found</b><small>Lyfe could not read an earlier save, so it was kept aside.</small></div><button type="button" class="btn btn-sm" data-action="damaged-save">Download it</button></div>` : ""}
       </section>
       <section><h4>Lyfe</h4>
         ${fld("Your name", `<input type="text" name="name" maxlength="60" value="${esc(s.name || "")}" autocomplete="given-name">`)}
         <div class="fld-row">
           ${fld("Colours", selectHtml("theme", [["system", "Same as my device"], ["light", "Light"], ["dark", "Dark"], ["auto", "Light by day, dark by night"]], ["system", "auto", "light", "dark"].includes(s.theme) ? s.theme : "system"))}
           ${fld("3/4 means", selectHtml("dateOrder", [["", "Decide from my device (" + (dateOrder() === "mdy" ? "4 March" : "3 April") + ")"], ["dmy", "3 April"], ["mdy", "4 March"]], s.dateOrder || ""))}
         </div>
         ${check("alarmSound", s.alarmSound !== false, "Reminders make a sound")}
         ${check("sound", s.sound === true, "Small sounds when I press things")}
         ${check("keys", s.keys !== false, "Keyboard shortcuts", "N adds something, / searches, ? lists them all.")}
         <p class="fld-note">Extra sections. Each also shows by itself once it holds something.</p>
         ${OPTIONAL_SECTIONS.slice(0, 3).map(([id, label, , detail]) => check("section_" + id, s.sections[id] === true, label, detail)).join("")}
         <div class="desk-actions"><button type="button" class="quiet-btn" data-action="nav" data-view="profile">About you</button><button type="button" class="quiet-btn" data-action="shortcuts">All keyboard shortcuts</button></div>
       </section>
       <section id="set-aero"><h4>Aero</h4>
         <p class="fld-note">Aero is the assistant in Lyfe. It suggests changes and waits for you to accept them. Choose what it may read.</p>
         <div class="check-grid">
           ${check("source_today", sources.today !== false, "Today", "What is due")}
           ${check("source_tracking", sources.tracking !== false, "Tasks", "Tasks, projects, goals and work log")}
           ${check("source_library", sources.library !== false, "Notes", "Notes, docs and saved items")}
           ${check("source_connect", sources.connect !== false, "People", "Contact notes and follow-ups")}
           ${check("source_gmail", sources.gmail !== false, "Gmail", "Sender, subject and preview, only if connected")}
           ${check("source_profile", sources.profile !== false, "Profile", "What you wrote in About you")}
           ${check("source_knowledge", sources.knowledge !== false, "Imported chats", "Files you imported below")}
         </div>
         <div class="set-row"><div><b>Memory</b><small>${memories ? memories + (memories === 1 ? " thing" : " things") + " Aero remembers." : "Nothing remembered yet."}</small></div><span class="desk-actions"><button type="button" class="btn btn-sm" data-desk="memory">Review</button>${memories ? `<button type="button" class="btn btn-sm" data-action="aero-reset">Forget all</button>` : ""}</span></div>
         <div class="set-row"><div><b>Imported chats</b><small>${vault.records ? vault.records + (vault.records === 1 ? " record" : " records") + " on this device." : "ChatGPT conversations.json, Gemini Takeout, text or Markdown."} Imports stay on this device and are not in the backup.</small></div><span class="desk-actions"><button type="button" class="btn btn-sm" data-action="aero-import-knowledge">Import</button>${vault.records ? `<button type="button" class="btn btn-sm" data-action="aero-clear-knowledge">Clear</button>` : ""}</span></div>
         <input id="aero-knowledge-input" type="file" accept=".json,.html,.htm,.txt,.md,application/json,text/html,text/plain" multiple hidden>
         ${cloud && cloud.configured ? `<div class="set-row"><div><b>Gmail</b><small>${cloud.gmailToken ? "Connected for this session." : "Shows recent messages on Today. Read only."}</small></div><button type="button" class="btn btn-sm" data-action="gmail-connect">${cloud.gmailToken ? "Reconnect" : "Connect"}</button></div>` : ""}
         <details class="more-fields" ${s.provider === "ollama" || s.aeroCloudEnabled ? "open" : ""}><summary>Connect a language model</summary>
           <p class="fld-note">Aero plans, adds and looks things up without a model. A model lets it answer open questions.</p>
           ${fld("Use", selectHtml("provider", [["auto", "Built-in planner"], ["ollama", "A model on this computer, through Ollama"], ...(canGroq || s.provider === "groq" ? [["groq", "Cloud model through Groq"]] : [])], s.provider === "offline" ? "auto" : s.provider))}
           <div class="fld-row">
             ${fld("Ollama address", `<input type="text" name="ollamaUrl" value="${esc(s.ollamaUrl || "http://localhost:11434")}" inputmode="url">`)}
             ${fld("Ollama model", `<input type="text" name="ollamaModel" value="${esc(s.ollamaModel || "qwen3:8b")}">`)}
           </div>
           ${canGroq || s.aeroCloudEnabled ? check("aeroCloudEnabled", s.aeroCloudEnabled, "Allow the cloud model", "Sends only the message you type and the date. Your tasks, notes, contacts, memory and earlier messages are never sent.") : ""}
           <div class="desk-actions"><button type="button" class="btn btn-sm" data-action="ollama-test">Test Ollama</button>${canGroq ? `<button type="button" class="btn btn-sm" data-action="groq-test">Test cloud model</button>` : ""}</div>
         </details>
       </section>
       <section><h4>More in Lyfe</h4><div class="desk-actions"><a class="quiet-btn" href="/lyfe/people.html">People</a><a class="quiet-btn" href="/lyfe/connect.html">Connect</a><a class="quiet-btn" href="/aerodeck/">Aerodeck</a><a class="quiet-btn" href="/lyfe/privacy.html">Privacy</a></div></section>
       <div class="modal-actions"><small>Changes are saved as you make them.</small><button type="submit" class="btn btn-primary">Done</button></div>
     </form>`,
    "settings-modal"
  );
  if (section) document.getElementById("set-" + section)?.scrollIntoView();
}

function shortcutsModal() {
  const rows = [["N", "Add something"], ["/ or Ctrl K", "Search"], ["Ctrl Z", "Undo"], ["1 to 4", "Today, Calendar, Tasks, Notes"], ["Up, Down", "Move between items in a list"], ["Enter", "Open the item"], ["X", "Mark it done"], ["S", "Move it to another day"], ["Alt Up, Alt Down", "Change its place in the list"], ["Delete", "Delete it"], ["Arrow keys", "Move between days in the calendar"], ["Esc", "Close"]];
  openModal(`${modalHead("Keyboard shortcuts")}<dl class="keys">${rows.map(([k, what]) => `<div><dt>${k}</dt><dd>${what}</dd></div>`).join("")}</dl>`);
}

function viewSaved() {
  const items = state.data.saved.slice().sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  return `<div class="page">${pageHead("Saved")}${items.length ? `<div class="cards">${items.map(item => `<article class="card"><div class="card-top"><h2>${esc(item.title || "Untitled")}</h2><span class="row-actions"><button type="button" class="icon-btn" data-action="delete-saved" data-id="${esc(item.id)}" aria-label="Delete ${esc(item.title || "saved item")}" title="Delete">${deskIcon("close")}</button></span></div>
      ${item.body ? `<p class="card-desc">${esc(String(item.body).slice(0, 360))}</p>` : ""}<div class="card-foot"><span>${esc(item.source || "Saved")}</span><span>${esc(timeAgo(item.savedAt))}</span></div></article>`).join("")}</div>`
    : emptyState("Nothing saved yet", "Emails you save from Gmail on Today are kept here.")}</div>`;
}

/* ---------------- export / import ---------------- */

function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: type || "application/json" }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

/* Everything Lyfe keeps, follow-ups included. The extra fields are ignored by
   older versions, so the file opens there too. */
const DRAWING_KEY = "sonne.aerodeck.drawing.1";
function backupText() {
  flushPad();
  const drawing = readKey(DRAWING_KEY);
  return JSON.stringify(Object.assign({}, state.data, { app: "Lyfe", exportedAt: new Date().toISOString(), contacts: peopleList() },
    Array.isArray(drawing) && drawing.length ? { aerodeck: drawing } : {}), null, 2);
}
function doExport() {
  download("lyfe-backup-" + todayStr() + ".json", backupText());
  state.data.settings.lastBackup = Date.now();
  save();
  toast("Backup downloaded: " + workSummary(state.data, peopleList().length));
  if (state.view === "today" && !document.querySelector("#modal-root .overlay")) render();
}

function readDamaged() {
  try { return localStorage.getItem(ACTIVE_KEY + ".damaged"); } catch (e) { return null; }
}

/* Read a backup file fully before anything changes. */
function readBackup(text) {
  let obj = null;
  try { obj = JSON.parse(text); } catch (e) { return null; }
  if (!obj || typeof obj !== "object" || !LEDGER_LISTS.some(k => Array.isArray(obj[k]))) return null;
  const data = normalize(obj), people = (Array.isArray(obj.contacts) ? obj.contacts : []).filter(p => p && typeof p.name === "string" && p.name.trim())
    .slice(0, 5000).map(p => ({ id: String(p.id || uid()), name: p.name.slice(0, 120), email: String(p.email || "").slice(0, 200), project: String(p.project || "").slice(0, 140), note: String(p.note || "").slice(0, 4000), date: realDate(p.date) || "" }));
  delete data.app; delete data.exportedAt; delete data.aerodeck;
  return { data, people, hasPeople: Array.isArray(obj.contacts), drawing: Array.isArray(obj.aerodeck) ? obj.aerodeck : null, when: Date.parse(obj.exportedAt) || obj.savedAt || 0 };
}

let pendingImport = null;
async function handleImportFile(input) {
  const file = input.files && input.files[0];
  input.value = "";
  if (!file) return;
  const found = readBackup(await file.text().catch(() => ""));
  if (!found) { toast("That file is not a Lyfe backup. Nothing was changed."); return; }
  pendingImport = found;
  const here = workCount(state.data) + peopleList().length;
  openModal(`${modalHead("Restore a backup")}
    <p class="confirm-msg">This file holds ${esc(workSummary(found.data, found.people.length))}${found.when ? ", saved " + esc(fmtShortFromDate(new Date(found.when))) : ""}.</p>
    ${here ? `<p class="confirm-msg">Lyfe has ${esc(workSummary(state.data, peopleList().length))} now.</p>` : ""}
    <div class="choice-list">
      <button type="button" class="btn btn-primary" data-action="import-add">${here ? "Add to what I have" : "Restore"}</button>
      ${here ? `<button type="button" class="btn" data-action="import-replace">Replace everything</button>` : ""}
      <button type="button" class="btn" data-action="modal-close">Cancel</button>
    </div><p class="fld-note">You can undo either one.</p>`);
}

function applyImport(replace) {
  const found = pendingImport;
  pendingImport = null;
  closeModal();
  if (!found) return;
  const before = JSON.stringify(state.data), peopleBefore = JSON.stringify(peopleList()), rev = state.data.rev, drawingBefore = localStorage.getItem(DRAWING_KEY);
  if (replace) state.data = found.data;
  else {
    const mine = state.data;
    state.data = LyfeLedger.merge(mine, Object.assign({}, found.data, { settings: {}, savedAt: 0 }), null);
    state.data.settings = mine.settings;
  }
  state.data.rev = rev;
  const back = () => {
    const kept = state.data.rev;
    state.data = normalize(JSON.parse(before));
    state.data.rev = kept;
    try {
      changePeople(list => { list.splice(0, list.length, ...JSON.parse(peopleBefore)); });
      if (drawingBefore === null) localStorage.removeItem(DRAWING_KEY); else localStorage.setItem(DRAWING_KEY, drawingBefore);
    } catch (e) { /* reported by the save below */ }
    applyTheme();
    save();
  };
  try {
    if (found.hasPeople) changePeople(list => {
      if (replace) list.splice(0, list.length, ...found.people);
      else { const have = new Set(list.map(p => p.id)); list.push(...found.people.filter(p => !have.has(p.id))); }
    });
    if (found.drawing && (replace || drawingBefore === null)) localStorage.setItem(DRAWING_KEY, JSON.stringify(found.drawing));
  } catch (e) { saveProblem = true; }
  state.noteId = state.docId = null;
  applyTheme();
  if (!save(false, true) || saveProblem) { back(); render(); toast("There is not enough room for that backup, so nothing was changed."); return; }
  pushUndo(back);
  render();
  toast(replace ? "Backup restored" : "Backup added", { undo: true });
}

/* ---------------- render ---------------- */

function renderNav() { deskNav(); }

function viewHtml(view) {
  switch (view) {
    case "sol":       return viewSol();
    case "calendar":  return viewCalendar();
    case "tasks":     return viewTasks();
    case "projects":  return viewProjects();
    case "goals":     return viewGoals();
    case "education": return viewEducation();
    case "work":      return viewWork();
    case "notes":     return viewPad("notes");
    case "docs":      return viewPad("docs");
    case "saved":     return viewSaved();
    case "profile":   return viewProfile();
    default:          return viewToday();
  }
}

/* Redrawing must not move the keyboard: remember what was focused by what it
   does, and find it again in the new markup. */
function focusMark(main) {
  const el = document.activeElement;
  if (!el || el === main || !main.contains(el)) return null;
  const mark = ["data-action", "data-desk", "data-view", "data-id", "data-day", "data-step", "data-v", "data-kind", "data-mid", "name", "id"]
    .filter(a => el.hasAttribute(a)).map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join("");
  const row = el.closest(".task[data-id]"), rows = row ? [...main.querySelectorAll(".task[data-id]")] : [];
  return { mark: el.classList.contains("grip") && row ? `.task[data-id="${CSS.escape(row.dataset.id)}"] .grip` : mark, at: rows.indexOf(row) };
}
function focusBack(main, was) {
  if (!was) return;
  let el = was.mark ? main.querySelector(was.mark) : null;
  if (!el && was.at >= 0) { const rows = main.querySelectorAll(".task[data-id] .task-main"); el = rows[Math.min(was.at, rows.length - 1)]; }
  if (el) el.focus({ preventScroll: true });
}

function render() {
  if (!booted) return;
  renderNav();
  closeMenu();
  const main = document.getElementById("main");
  const draft = document.getElementById("sol-input");
  if (draft) deskDraft = draft.value;
  const was = main.dataset.view === state.view ? focusMark(main) : null;
  main.dataset.view = state.view;
  const group = TRACKING_VIEWS.includes(state.view) ? "tracking" : LIBRARY_VIEWS.includes(state.view) ? "library" : "";
  main.innerHTML = (group ? sectionTabs(group, state.view) : "") + viewHtml(state.view);
  focusBack(main, was);
  showSaveState();
  drawCapture();
  if (state.view === "today") loadGmailInbox(false);
  if (state.view === "sol") {
    scrollChat();
    const input = document.getElementById("sol-input");
    if (input) input.value = deskDraft;
    if (input && matchMedia("(pointer:fine)").matches) input.focus({ preventScroll: true });
  }
}

/* the day changes while Lyfe stays open */
let shownDay = todayStr();
setInterval(() => {
  if (todayStr() !== shownDay) { shownDay = todayStr(); render(); }
  if (state.data.settings.theme === "auto" && document.documentElement.getAttribute("data-theme") !== autoThemeMode()) applyTheme();
}, 30000);

function dropEmptyPad() {
  for (const kind of ["notes", "docs"]) {
    const n = state.data[PADS[kind].key].find(x => x.id === state[PADS[kind].sel]);
    if (n && !n.title.trim() && !n.body.trim() && !(n.images || []).length) {
      state.data[PADS[kind].key] = state.data[PADS[kind].key].filter(x => x !== n);
      state[PADS[kind].sel] = null;
      padDirty = true;
    }
  }
  flushPad();
}

function setView(v) {
  v = resolvedViewId(v);
  if (!(v === state.view && (v === "notes" || v === "docs"))) dropEmptyPad();
  if (v === "sol" && state.view !== "sol") {
    state.aeroSourceView = topSectionOf(state.view);
    state.aeroObject = aeroActiveObject();
  }
  if (TRACKING_VIEWS.includes(v)) state.trackingView = v;
  if (LIBRARY_VIEWS.includes(v)) state.libraryView = v;
  if (document.querySelector("#modal-root .overlay")) closeModal();
  state.view = v;
  if (v === "sol") state.unread = 0;
  const hash = "#/" + (v === "sol" ? "aero" : v);
  if (location.hash !== hash) { try { location.hash = hash; } catch (e) { /* the address is only a convenience */ } }
  render();
  window.scrollTo(0, 0);
}

/* ---------------- event wiring ---------------- */

const REMOVED = { tasks: "Task deleted", projects: "Project deleted", goals: "Goal deleted", education: "Entry deleted", worklog: "Entry deleted", notes: "Note deleted", docs: "Doc deleted", saved: "Saved item deleted" };
function removeItem(list, id) {
  if (document.querySelector("#modal-root .overlay")) closeModal();
  act(REMOVED[list], list === "projects" ? ["projects", "tasks"] : [list], () => {
    state.data[list] = state.data[list].filter(x => x.id !== id);
    if (list === "projects") state.data.tasks.forEach(t => { if (t.projectId === id) { t.projectId = null; t.updatedAt = Date.now(); } });
  });
}

document.addEventListener("click", (e) => {
  if (!e.target.closest("#lyfe-menu")) closeMenu();
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id;
  const d = state.data;
  if (action !== "overlay-close" || e.target === el) sfxClick(action === "toggle-task" || action === "toggle-milestone" ? "check" : "tap");

  switch (action) {
    case "nav": setView(el.dataset.view); break;
    case "undo": undo(); break;
    case "search": openCommandBar(); break;
    case "shortcuts": shortcutsModal(); break;

    case "overlay-close":
      if (e.target === el) closeModal();
      break;
    case "modal-close": closeModal(); break;
    case "confirm-yes": {
      const cb = confirmCb;
      confirmCb = null;
      closeModal();
      if (cb) cb();
      break;
    }

    /* tasks */
    case "edit-task": { const t = d.tasks.find(x => x.id === id); if (t) taskModal(t); break; }
    case "delete-task": removeItem("tasks", id); break;
    case "toggle-task": {
      const t = d.tasks.find(x => x.id === id);
      if (!t) break;
      if (t.status === "done") act("Back on your list", ["tasks"], () => reopenTask(t));
      else finish(t);
      break;
    }
    case "snooze-task": { const t = d.tasks.find(x => x.id === id); if (t) snoozeMenu(el, t); break; }
    case "person-snooze": { const p = peopleList().find(x => x.id === id); if (p) personMenu(el, p); break; }
    case "person-done": {
      const p = peopleList().find(x => x.id === id);
      if (p) keepPeople("Follow-up with " + p.name + " done", list => { const x = list.find(q => q.id === id); if (x) x.date = ""; });
      break;
    }
    case "alarm-ack": case "alarm-later": {
      const t = d.tasks.find(x => x.id === id);
      if (t) { if (action === "alarm-ack") t.alarmAck = true; else t.ringAt = Date.now() + 6e5; t.updatedAt = Date.now(); save(); }
      stopAlarm();
      checkAlarms();     // the next reminder in line, if there is one
      break;
    }
    case "alarm-done": {
      const t = d.tasks.find(x => x.id === id);
      stopAlarm();
      if (t && t.status !== "done") finish(t);
      checkAlarms();
      break;
    }
    case "task-status": state.taskStatusFilter = el.dataset.v; render(); break;

    /* projects */
    case "new-project": projectModal(null); break;
    case "edit-project": projectModal(d.projects.find(x => x.id === id) || null); break;
    case "delete-project": removeItem("projects", id); break;
    case "project-tasks": state.taskAreaFilter = "project:" + id; state.taskStatusFilter = "open"; setView("tasks"); break;

    /* goals */
    case "new-goal": goalModal(null); break;
    case "edit-goal": goalModal(d.goals.find(x => x.id === id) || null); break;
    case "delete-goal": removeItem("goals", id); break;
    case "toggle-milestone": {
      const g = d.goals.find(x => x.id === el.dataset.goal);
      if (g) act("", ["goals"], () => {
        g.milestones = (g.milestones || []).map(m => m.id === el.dataset.mid ? Object.assign({}, m, { done: !m.done }) : m);
        g.updatedAt = Date.now();
      });
      break;
    }
    case "add-ms-row": {
      const box = document.getElementById("milestones");
      if (box) {
        box.insertAdjacentHTML("beforeend", msRowHtml({ id: "", text: "" }));
        box.lastElementChild.querySelector("input").focus();
      }
      break;
    }
    case "remove-ms-row": el.closest(".ms-row")?.remove(); break;

    /* learning */
    case "new-edu": eduModal(null); break;
    case "edit-edu": eduModal(d.education.find(x => x.id === id) || null); break;
    case "delete-edu": removeItem("education", id); break;
    case "edu-filter": state.eduFilter = el.dataset.v; render(); break;

    /* work log */
    case "delete-log": removeItem("worklog", id); break;

    /* pads (notes & docs) */
    case "new-pad": {
      const kind = el.dataset.kind, cfg = PADS[kind], now = Date.now();
      dropEmptyPad();
      const n = { id: uid(), title: "", body: "", pinned: false, createdAt: now, updatedAt: now };
      state.data[cfg.key].unshift(n);
      state[cfg.query] = "";
      state[cfg.sel] = n.id;
      save();
      if (state.view !== kind) setView(kind); else render();
      document.getElementById("pad-title")?.focus();
      break;
    }
    case "select-pad": {
      const cfg = PADS[el.dataset.kind];
      if (state[cfg.sel] !== id) { dropEmptyPad(); state[cfg.sel] = id; render(); }
      if (matchMedia("(max-width:760px)").matches) window.scrollTo(0, 0);
      break;
    }
    case "close-pad": dropEmptyPad(); state[PADS[el.dataset.kind].sel] = null; render(); break;
    case "open-note": flushPad(); state.noteId = id; state.noteQuery = ""; if (state.view === "notes") render(); else setView("notes"); break;
    case "toggle-pin": {
      flushPad();
      const key = PADS[el.dataset.kind].key, n = state.data[key].find(x => x.id === id);
      if (n) act("", [key], () => { n.pinned = !n.pinned; });
      break;
    }
    case "delete-pad": {
      flushPad();
      const cfg = PADS[el.dataset.kind];
      if (state[cfg.sel] === id) state[cfg.sel] = null;
      removeItem(cfg.key, id);
      break;
    }

    /* photos */
    case "pad-add-img": document.getElementById("pad-img-input")?.click(); break;
    case "open-img": openLightbox(el.dataset.kind, id, el.dataset.img); break;
    case "delete-img": {
      const key = PADS[el.dataset.kind].key, item = d[key].find(x => x.id === id), img = el.dataset.img;
      closeModal();
      if (item) act("Photo deleted", [key], () => { item.images = (item.images || []).filter(i => i.id !== img); item.updatedAt = Date.now(); });
      break;
    }

    /* Aero */
    case "sol-chip": {
      const inp = document.getElementById("sol-input");
      const text = el.dataset.t || "";
      if (el.dataset.send === "1") {
        handleUserMessage(text.trim());
      } else if (inp) {
        inp.value = text;
        inp.focus();
        inp.setSelectionRange(inp.value.length, inp.value.length);
      }
      break;
    }
    case "aero-teach": aeroTeachModal(); break;
    case "aero-forget":
      {
        const before = d.aero.memories.slice();
        d.aero = AeroCore.forgetMemory(d.aero, id);
        pushUndo(() => { const have = new Set(state.data.aero.memories.map(m => m.id)); state.data.aero.memories.push(...before.filter(m => !have.has(m.id))); save(); });
        save(); closeModal(); render(); toast("Forgotten", { undo: true });
      }
      break;
    case "aero-reset":
      confirmDialog("Aero forgets everything it remembers and learned. Your tasks, notes, contacts and chats stay.", () => {
        state.data.aero = AeroCore.freshState();
        save(); closeModal(); render(); toast("Aero has forgotten everything");
      }, "Forget all", "Forget everything Aero knows?");
      break;
    case "aero-import-knowledge": {
      const input = document.getElementById("aero-knowledge-input");
      if (input) input.click();
      break;
    }
    case "aero-clear-knowledge":
      confirmDialog("The chats and files you imported for Aero are removed from this device. They are not in your backup.", async () => {
        if (window.AeroKnowledge) await AeroKnowledge.clear();
        settingsModal("aero"); toast("Imported chats cleared");
      }, "Clear", "Clear imported chats?");
      break;
    case "ollama-test": {
      const form = el.closest("form");
      const urlField = form && form.querySelector('[name="ollamaUrl"]');
      const modelField = form && form.querySelector('[name="ollamaModel"]');
      const base = String(urlField && urlField.value || "http://localhost:11434").replace(/\/+$/, "");
      const wanted = String(modelField && modelField.value || "qwen3:8b").trim();
      el.disabled = true; el.textContent = "Testing…";
      fetch(base + "/api/tags").then(response => {
        if (!response.ok) throw new Error("unavailable");
        return response.json();
      }).then(data => {
        const names = (data.models || []).map(model => model.name || model.model);
        toast(names.some(name => name === wanted || String(name).startsWith(wanted + ":")) ? "The model is ready" : "Ollama is running, but it does not have " + wanted + " yet");
      }).catch(() => toast("Ollama did not answer at that address")).finally(() => {
        el.disabled = false; el.textContent = "Test Ollama";
      });
      break;
    }
    case "groq-test": {
      if (!(window.LyfeCloud && LyfeCloud.user && LyfeCloud.aeroGatewayEnabled)) {
        toast("Sign in first");
        break;
      }
      el.disabled = true; el.textContent = "Testing...";
      LyfeCloud.invokeAero({ prompt: "Reply with one short sentence confirming that Aero is ready.", date: todayStr(), kind: "general" })
        .then(() => {
          toast("The cloud model is ready");
        })
        .catch(error => toast(error && error.message ? error.message : "The cloud model did not answer"))
        .finally(() => { el.disabled = false; el.textContent = "Test cloud model"; });
      break;
    }

    case "gmail-connect":
      if (window.LyfeCloud && LyfeCloud.configured) LyfeCloud.connectGmail().catch(() => toast("Gmail could not connect - try again"));
      else toast("Sign-in needs to be configured before Gmail can connect");
      break;
    case "gmail-refresh":
      gmailLoaded = false;
      gmailError = "";
      loadGmailInbox(true);
      break;
    case "gmail-scroll": {
      const track = document.getElementById("gmail-track");
      if (track) track.scrollBy({ left: Number(el.dataset.dir || 1) * Math.min(420, track.clientWidth * .82), behavior: "smooth" });
      break;
    }
    case "gmail-save": {
      const message = gmailMessages.find(item => item.id === id);
      if (!message) break;
      if (!d.saved.some(item => item.source === "Gmail" && item.sourceId === message.id)) {
        d.saved.unshift({ id: uid(), source: "Gmail", sourceId: message.id, kind: "email", title: message.subject || "(no subject)", body: message.sender + "\n\n" + message.snippet, savedAt: Date.now() });
        save();
        refreshGmailRail();
        toast("Email saved. Find it in Notes, under Saved");
      }
      break;
    }
    case "delete-saved": removeItem("saved", id); break;

    /* data & settings */
    case "export": doExport(); break;
    case "import": document.getElementById("importFile").click(); break;
    case "import-add": applyImport(false); break;
    case "import-replace": applyImport(true); break;
    case "damaged-save": { const raw = readDamaged(); if (raw) download("lyfe-unreadable-copy.txt", raw, "text/plain"); break; }
    case "settings": settingsModal(id); break;
    case "cmd-pick": cmdActivate(cmdItems[+el.dataset.i]); break;
    case "guest-bring": answerGuestWork(true); break;
    case "guest-skip": answerGuestWork(false); break;

    /* accounts */
    case "auth-google": {
      if (!(window.LyfeCloud && LyfeCloud.configured)) {
        setAuthError("Sign-in is still loading. Refresh the page once and try again.");
        toast("Sign-in is still loading");
        break;
      }
      const original = el.innerHTML;
      el.disabled = true;
      el.textContent = "Opening Google...";
      setAuthError("");
      LyfeCloud.signInGoogle().catch((error) => {
        el.disabled = false;
        el.innerHTML = original;
        const message = error && error.message ? error.message : "Google sign-in could not start. Try the email code instead.";
        setAuthError(message);
        toast(message);
      });
      break;
    }
    case "auth-change-email": {
      const emailForm = document.querySelector('[data-form="auth-email"]');
      const otpForm = document.querySelector('[data-form="auth-otp"]');
      if (emailForm) emailForm.hidden = false;
      if (otpForm) otpForm.hidden = true;
      setAuthError("");
      const field = emailForm && emailForm.querySelector('input[name="email"]');
      if (field) field.focus();
      break;
    }
    case "auth-guest": enterGuest(); break;
    case "sign-in-gate":
      if (window.LyfeCloud && LyfeCloud.configured) showAuthGate();
      else toast("Signing in is not set up on this site");
      break;
    case "sign-in":
      closeModal();
      if (window.LyfeCloud && LyfeCloud.configured) showAuthGate();
      else toast("Signing in is not set up on this site");
      break;
    case "sign-out": askSignOut(); break;
  }
});

/* add field: understood dates can be removed, changed or opened in full */
document.addEventListener("click", (e) => {
  const kind = e.target.closest("[data-kind]"), form = document.getElementById("capture");
  if (form && kind && form.contains(kind)) {
    capture.kind = kind.dataset.kind;
    drawCapture();
    form.elements.what.focus();
    return;
  }
  const b = e.target.closest("[data-capture]");
  if (!b) return;
  if (b.dataset.capture === "plain") capture.plain = true;
  else if (b.dataset.capture === "read") capture.plain = false;
  else if (b.dataset.capture === "pick") {
    const before = readCapture();
    capture.pick = Number(b.dataset.i);
    // a numeric date read the other way round is a preference worth keeping
    const a = before.choices[0], c = before.choices[capture.pick];
    if (a && c && a.kind === "date" && a.due.slice(5, 7) === c.due.slice(8) && a.due.slice(8) === c.due.slice(5, 7)) {
      state.data.settings.dateOrder = dateOrder() === "dmy" ? "mdy" : "dmy";
      capture.pick = 0;
      save();
    }
  } else if (b.dataset.capture === "more") {
    const r = readCapture();
    clearCapture();
    taskModal(null, captureFields(r));
    return;
  }
  drawCapture();
  document.getElementById("capture-input").focus();
});

document.addEventListener("submit", (e) => {
  const f = e.target;
  const kind = f.dataset && f.dataset.form;
  if (!kind) return;
  e.preventDefault();
  const fd = new FormData(f);
  const val = k => String(fd.get(k) == null ? "" : fd.get(k)).trim();
  /* save an edited item, or put it back if it was removed meanwhile */
  const keep = (list, id, vals, fresh, words) => {
    closeModal();
    act(words[id ? 1 : 0], [list], () => {
      const now = Date.now(), item = id && state.data[list].find(x => x.id === id);
      if (item) Object.assign(item, vals, { updatedAt: now });
      else state.data[list].push(Object.assign({ id: id || uid(), createdAt: now }, fresh, vals));
    });
  };

  switch (kind) {
    case "capture": addCaptured(); break;
    case "auth-email": {
      const email = val("email");
      if (!(window.LyfeCloud && LyfeCloud.configured)) { toast("Email sign-in is not configured yet"); break; }
      const button = f.querySelector("button[type=submit]");
      if (button) { button.disabled = true; button.textContent = "Sending..."; }
      setAuthError("");
      LyfeCloud.signInEmail(email).then(() => {
        const otpForm = document.querySelector('[data-form="auth-otp"]');
        if (otpForm) {
          const emailField = otpForm.querySelector('input[name="email"]');
          if (emailField) emailField.value = email;
          otpForm.hidden = false;
          const tokenField = otpForm.querySelector('input[name="token"]');
          if (tokenField) tokenField.focus();
        }
        f.hidden = true;
        toast("A six-digit sign-in code is on its way");
      }).catch(error => {
        const message = error && error.message ? error.message : "Could not send the sign-in code";
        setAuthError(message);
        toast(message);
        if (button) { button.disabled = false; button.textContent = "Send code"; }
      });
      break;
    }
    case "auth-otp": {
      const email = val("email");
      const token = val("token");
      if (!(window.LyfeCloud && LyfeCloud.configured)) { toast("Email sign-in is not configured yet"); break; }
      const button = f.querySelector("button[type=submit]");
      if (button) { button.disabled = true; button.textContent = "Checking..."; }
      setAuthError("");
      LyfeCloud.verifyEmailOtp(email, token).then(() => { flushPad(); return booted ? location.reload() : enterCloud(); }).catch(error => {
        const message = error && error.message ? error.message : "That code could not be verified";
        setAuthError(message);
        toast(message);
        if (button) { button.disabled = false; button.textContent = "Verify code"; }
      });
      break;
    }

    case "sol": {
      const inp = document.getElementById("sol-input");
      const text = (inp ? inp.value : "").trim();
      if (!text) return;
      if (deskWaiting) { toast("Wait for the current reply."); return; }
      if (inp) { inp.value = ""; inp.focus(); }
      handleUserMessage(text);
      break;
    }

    case "aero-teach": {
      const claim = val("claim");
      if (!claim) return;
      state.data.aero = AeroCore.upsertMemory(state.data.aero, {
        claim,
        type: ["episodic", "semantic", "project", "procedural"].includes(val("memoryType")) ? val("memoryType") : "semantic",
        scope: val("scope") || "global",
        sourceMode: "explicit",
        status: "active",
        confidence: 1,
        evidence: ["Added in Settings"],
      });
      save(); closeModal(); render(); toast("Aero will remember that");
      break;
    }

    case "cmdbar": cmdActivate(cmdItems[cmdSel]); break;

    case "task": {
      const id = val("id"), old = id ? state.data.tasks.find(x => x.id === id) : null;
      const vals = {
        title: val("title"), area: val("area") || "Other", priority: val("priority") || "Medium",
        due: realDate(val("due")), dueTime: realTime(val("dueTime")), important: fd.has("important"),
        projectId: val("projectId") || null, notes: val("notes"),
      };
      const end = realTime(val("endTime")), event = val("kind") === "event", problem = f.querySelector(".form-error");
      const wrong = !vals.due && (vals.dueTime || val("repeat") || vals.important || event) ? "Choose a date first."
        : end && !vals.dueTime ? "Choose a start time first." : end && end <= vals.dueTime ? "The end must be after the start." : "";
      if (!vals.title || wrong) { problem.textContent = wrong || "Say what it is."; problem.hidden = false; (vals.title ? f.elements.due : f.elements.title).focus(); return; }
      vals.endTime = end;
      vals.kind = event ? "event" : "";
      vals.repeat = repeatFromForm(val("repeat"), vals.due, old && old.repeat);
      if (!old || old.due !== vals.due || !vals.repeat) vals.repeatFrom = vals.repeat && old && old.repeat && val("repeat") === "keep" ? old.repeatFrom || old.due : null;
      if (!old || old.due !== vals.due || (old.dueTime || "") !== vals.dueTime || !old.important && vals.important) { vals.alarmAck = false; vals.ringAt = 0; }
      keep("tasks", id, vals, { status: "open", completedAt: null }, ["Added", "Saved"]);
      checkAlarms();
      break;
    }

    case "project":
      if (val("name")) keep("projects", val("id"), {
        name: val("name"), area: val("area") || "Other", status: val("status") || "active",
        progress: Math.max(0, Math.min(100, Number(val("progress")) || 0)), targetDate: realDate(val("targetDate")), description: val("description"),
      }, {}, ["Project added", "Saved"]);
      break;

    case "goal": {
      const old = state.data.goals.find(g => g.id === val("id")), oldMs = old && old.milestones || [];
      const milestones = Array.from(f.querySelectorAll(".ms-row")).map(row => {
        const text = row.querySelector("input").value.trim(), prev = oldMs.find(m => m.id === row.dataset.mid);
        return text ? { id: row.dataset.mid || uid(), text, done: !!(prev && prev.done) } : null;
      }).filter(Boolean);
      if (val("title")) keep("goals", val("id"), { title: val("title"), why: val("why"), horizon: realDate(val("horizon")), status: val("status") || "active", milestones }, {}, ["Goal added", "Saved"]);
      break;
    }

    case "edu":
      if (val("title")) keep("education", val("id"), {
        title: val("title"), provider: val("provider"), kind: val("kind") || "Course", status: val("status") || "in-progress",
        progress: Math.max(0, Math.min(100, Number(val("progress")) || 0)), startDate: realDate(val("startDate")), targetDate: realDate(val("targetDate")),
      }, { notes: "" }, ["Entry added", "Saved"]);
      break;

    case "log": {
      const text = val("text"), hours = val("hours") === "" ? null : Math.max(0, Math.min(24, parseFloat(val("hours"))));
      if (text) act("Entry added", ["worklog"], () => state.data.worklog.push({ id: uid(), date: realDate(val("date")) || todayStr(), text, hours: Number.isFinite(hours) ? hours : null, createdAt: Date.now() }));
      break;
    }

    case "profile": {
      const s = state.data.settings;
      s.name = val("name").slice(0, 60);
      if (s.name) s.nameSet = true;
      s.username = val("username").toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 32);
      s.headline = val("headline").slice(0, 100);
      s.city = val("city").slice(0, 70);
      s.country = val("country").slice(0, 70);
      s.website = val("website").slice(0, 200);
      s.bio = val("bio").slice(0, 500);
      s.profileInterests = val("interests").split(",").map(item => item.trim()).filter(Boolean).slice(0, 12);
      s.connectSync = val("connectSync") === "yes";
      save();
      syncProfileToConnect();
      render();
      toast("Saved");
      break;
    }

    case "settings": applySettings(f); closeModal(); render(); break;
  }
});

/* settings take effect as they are changed */
function applySettings(f) {
  const fd = new FormData(f), s = state.data.settings, val = k => String(fd.get(k) == null ? "" : fd.get(k)).trim();
  const provider = ["auto", "ollama", "groq"].includes(val("provider")) ? val("provider") : "auto";
  const next = {
    name: val("name").slice(0, 60),
    theme: ["system", "auto", "light", "dark"].includes(val("theme")) ? val("theme") : "system",
    dateOrder: ["dmy", "mdy"].includes(val("dateOrder")) ? val("dateOrder") : "",
    sound: fd.has("sound"), alarmSound: fd.has("alarmSound"), keys: fd.has("keys"),
    sections: Object.assign({}, s.sections, Object.fromEntries(OPTIONAL_SECTIONS.slice(0, 3).map(([id]) => [id, fd.has("section_" + id)]))),
    aeroSources: Object.assign({}, s.aeroSources, Object.fromEntries(["today", "tracking", "library", "connect", "gmail", "profile", "knowledge"].map(k => [k, fd.has("source_" + k)]))),
    provider,
    aeroCloudEnabled: fd.has("aeroCloudEnabled") || provider === "groq",
    ollamaUrl: val("ollamaUrl") || "http://localhost:11434",
    ollamaModel: val("ollamaModel") || "qwen3:8b",
  };
  if (next.name) next.nameSet = true;
  if (Object.keys(next).every(k => JSON.stringify(s[k]) === JSON.stringify(next[k]))) return;
  Object.assign(s, next);
  applyTheme();
  save();
}

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.id === "task-area-filter") {
    state.taskAreaFilter = el.value;
    render();
  } else if (el.id === "importFile") {
    handleImportFile(el);
  } else if (el.id === "pad-img-input") {
    addPhotosToPad(el.dataset.kind, [...el.files]);
    el.value = "";
  } else if (el.id === "aero-knowledge-input") {
    const files = [...el.files];
    el.value = "";
    if (!window.AeroKnowledge || !files.length) return;
    toast("Importing on this device");
    AeroKnowledge.importFiles(files).then(result => {
      settingsModal("aero");
      toast(result.imported + " record" + (result.imported === 1 ? "" : "s") + " imported");
    }).catch(error => toast(error && error.message ? error.message : "That file could not be read"));
  } else if (el.form && el.form.dataset.form === "settings") {
    applySettings(el.form);
    render();
  }
});

document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "capture-input") {
    capture.pick = 0;
    drawCapture();
  } else if (el.id === "pad-title" || el.id === "pad-body") {
    onPadInput(el.dataset.kind || (state.view === "docs" ? "docs" : "notes"));
  } else if (el.id === "pad-search") {
    const kind = el.dataset.kind;
    state[PADS[kind].query] = el.value;
    refreshPadList(kind);
  } else if (el.id === "cmd-input") {
    drawSearch(el.value);
  } else if (el.matches && el.matches('input[type="range"][data-out]')) {
    const out = document.getElementById(el.dataset.out);
    if (out) out.textContent = el.value + "%";
  }
});

document.addEventListener("toggle", (e) => {
  const key = e.target.id === "done-details" ? "doneOpen" : e.target.classList && e.target.classList.contains("plan-later") ? "laterOpen" : "";
  if (!key || e.target.open === e.target.querySelectorAll(".task").length > 0) return;
  state[key] = e.target.open;      // the rows are only made while the list is open
  render();
}, true);

/* ---------------- search ---------------- */

let cmdItems = [];
let cmdSel = 0;

function cmdSearch(qRaw) {
  const q = qRaw.trim().toLowerCase(), d = state.data;
  const places = [["today", "Today", "today"], ["calendar", "Calendar", "calendar"], ["tasks", "Tasks", "tasks"], ["projects", "Projects", "memory"], ["goals", "Goals", "tasks"], ["work", "Work log", "clock"], ["education", "Learning", "note"], ["notes", "Notes", "note"], ["docs", "Docs", "note"], ["profile", "About you", "people"]]
    .map(([view, label, ic]) => ({ type: "nav", view, label, sub: "Go to", ic }));
  if (!q) return places.slice(0, 5).concat({ type: "do", run: settingsModal, label: "Settings", sub: "Open", ic: "memory" });
  const words = q.split(/\s+/), hit = (...s) => { const all = s.join(" ").toLowerCase(); return words.every(w => all.includes(w)); };
  const found = [], add = (kind, id, label, sub, ic, at, title) => found.push({ type: "item", kind, id, label, sub, ic, score: (title.toLowerCase().startsWith(q) ? 2 : hit(title) ? 1 : 0), at: at || 0 });
  const today = todayStr();
  d.tasks.forEach(t => { if (hit(t.title, t.notes)) add("task", t.id, t.title, t.status === "done" ? "Done" : [t.kind === "event" ? "Event" : "Task", t.due ? LyfeWhen.describe({ due: t.due, time: t.dueTime }) : ""].filter(Boolean).join(", "), t.kind === "event" ? "calendar" : "tasks", t.status === "done" ? 0 : t.due && t.due >= today ? 3e13 : 2e13, t.title); });
  peopleList().forEach(p => { if (hit(p.name, p.project || "", p.note || "", p.email || "")) add("person", p.id, p.name, "Person" + (p.date ? ", follow up " + LyfeWhen.dateLabel(p.date, today) : ""), "people", 0, p.name); });
  d.projects.forEach(p => { if (hit(p.name, p.description || "")) add("project", p.id, p.name, "Project", "memory", p.createdAt, p.name); });
  d.goals.forEach(g => { if (hit(g.title, g.why || "", ...(g.milestones || []).map(m => m.text))) add("goal", g.id, g.title, "Goal", "tasks", g.createdAt, g.title); });
  d.education.forEach(x => { if (hit(x.title, x.provider || "")) add("edu", x.id, x.title, "Learning", "note", x.createdAt, x.title); });
  for (const [kind, key] of [["note", "notes"], ["doc", "docs"]]) d[key].forEach(n => { if (hit(n.title, n.body)) add(kind, n.id, n.title.trim() || "Untitled", (kind === "note" ? "Note: " : "Doc: ") + near(n.body, words[0]), "note", n.updatedAt, n.title); });
  d.worklog.forEach(w => { if (hit(w.text)) add("work", w.id, w.text.slice(0, 120), "Work log, " + fmtShort(w.date), "clock", w.createdAt, w.text); });
  d.saved.forEach(s => { if (hit(s.title || "", s.body || "")) add("saved", s.id, s.title || "Untitled", "Saved", "note", s.savedAt, s.title || ""); });
  found.sort((a, b) => b.score - a.score || b.at - a.at);
  const out = places.filter(p => p.label.toLowerCase().includes(q)).concat(found.slice(0, 30));
  out.push({ type: "add", query: qRaw.trim(), label: "Add “" + qRaw.trim() + "”", sub: "New task, event or note", ic: "add" });
  out.push({ type: "sol", query: qRaw.trim(), label: "Ask Aero “" + qRaw.trim() + "”", sub: "Opens Aero", ic: "up" });
  return out;
}
/* the part of a note around the word that matched */
function near(body, word) {
  const text = String(body || "").replace(/\s+/g, " ").trim(), at = text.toLowerCase().indexOf(word);
  return at > 50 ? "…" + text.slice(at - 30, at + 60) : text.slice(0, 90);
}

function drawSearch(q) {
  cmdItems = cmdSearch(q);
  cmdSel = 0;
  document.getElementById("cmd-results").innerHTML = cmdItems.map((it, i) => `
    <button type="button" role="option" id="cmd-${i}" tabindex="-1" class="cmd-row" aria-selected="${i === 0}" data-action="cmd-pick" data-i="${i}">
      ${deskIcon(it.ic)}<span><b>${esc(it.label)}</b><small>${esc(it.sub || "")}</small></span></button>`).join("");
  document.getElementById("cmd-input").setAttribute("aria-activedescendant", "cmd-0");
}

function cmdMove(delta) {
  if (!cmdItems.length) return;
  cmdSel = (cmdSel + delta + cmdItems.length) % cmdItems.length;
  document.querySelectorAll(".cmd-row").forEach((r, i) => { r.setAttribute("aria-selected", String(i === cmdSel)); if (i === cmdSel) r.scrollIntoView({ block: "nearest" }); });
  document.getElementById("cmd-input").setAttribute("aria-activedescendant", "cmd-" + cmdSel);
}

function cmdActivate(it) {
  if (!it) return;
  closeModal();
  const d = state.data, open = (view, list, modal) => { setView(view); const x = d[list].find(y => y.id === it.id); if (x) modal(x); };
  if (it.type === "nav") return setView(it.view);
  if (it.type === "do") return it.run();
  if (it.type === "add") return focusCapture(it.query);
  if (it.type === "sol") { setView("sol"); handleUserMessage(it.query); return; }
  switch (it.kind) {
    case "task": { const t = d.tasks.find(x => x.id === it.id); if (t) taskModal(t); break; }
    case "project": open("projects", "projects", projectModal); break;
    case "goal": open("goals", "goals", goalModal); break;
    case "edu": open("education", "education", eduModal); break;
    case "note": state.noteId = it.id; state.noteQuery = ""; setView("notes"); break;
    case "doc": state.docId = it.id; state.docQuery = ""; setView("docs"); break;
    case "person": location.href = "/lyfe/people.html#people"; break;
    case "work": setView("work"); break;
    case "saved": setView("saved"); break;
  }
}

function openCommandBar() {
  openModal(
    `<form data-form="cmdbar" autocomplete="off" class="cmd-form">${deskIcon("search")}
       <input type="text" id="cmd-input" maxlength="300" role="combobox" aria-expanded="true" aria-controls="cmd-results" aria-label="Search everything in Lyfe" placeholder="Search tasks, notes, people" enterkeyhint="go">
       <button type="button" class="icon-btn" data-action="modal-close" aria-label="Close">${deskIcon("close")}</button>
     </form>
     <div id="cmd-results" class="cmd-results" role="listbox" aria-label="Results"></div>`, "cmd"
  );
  drawSearch("");
}

/* ---------------- keyboard ---------------- */

document.addEventListener("keydown", (e) => {
  const t = e.target, field = t.matches && t.matches("input:not([type=checkbox]):not([type=range]), textarea, select, [contenteditable]");
  const overlay = document.querySelector("#alarm-fx") || document.querySelector("#modal-root .overlay");
  const dialog = overlay && (overlay.matches('[role="alertdialog"]') ? overlay : overlay.querySelector('[role="dialog"]')) || [...document.querySelectorAll('[role="dialog"]')].find(el => !el.hidden && el.offsetParent);
  if (e.key === "Tab" && dialog) {
    const all = [...dialog.querySelectorAll('a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary')].filter(el => el.getClientRects().length);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], inside = dialog.contains(document.activeElement);
    if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus(); }
    return;
  }
  const command = e.ctrlKey || e.metaKey, key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (command && !e.shiftKey && !e.altKey && key === "k") {
    e.preventDefault();
    if (document.getElementById("cmd-input")) closeModal(); else if (!document.getElementById("alarm-fx")) openCommandBar();
    return;
  }
  if (command && !e.shiftKey && !e.altKey && key === "z" && !field && !overlay) { e.preventDefault(); undo(); return; }
  if (document.getElementById("cmd-input") && (key === "ArrowDown" || key === "ArrowUp")) { e.preventDefault(); cmdMove(key === "ArrowDown" ? 1 : -1); return; }
  if (key === "Escape") {
    if (document.querySelector("#modal-root .overlay")) { e.preventDefault(); closeModal(); }
    else if (t.id === "capture-input") { if (t.value) clearCapture(); else t.blur(); }
    return;
  }
  if (overlay || field || command || document.body.classList.contains("gated")) return;

  /* inside a list */
  const row = t.closest && t.closest(".task");
  if (row) {
    const step = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (step && (e.altKey || t.closest(".grip"))) { e.preventDefault(); shiftTask(row, step); return; }
    if (step) {
      const rows = [...document.querySelectorAll("#main .task")].filter(r => r.getClientRects().length), next = rows[rows.indexOf(row) + step];
      if (next) { e.preventDefault(); next.querySelector(".task-main").focus(); }
      return;
    }
    if (!e.altKey && !e.shiftKey && state.data.settings.keys !== false) {
      const press = key === "x" ? ".check" : key === "s" ? '[aria-haspopup="menu"]' : key === "Delete" || key === "Backspace" ? '[data-action^="delete-"]' : "";
      const b = press && row.querySelector(press);
      if (b) { e.preventDefault(); b.click(); return; }
    }
  }
  /* calendar */
  const day = t.closest && t.closest(".cal-day");
  if (day && !e.altKey) {
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[key];
    if (move) { e.preventDefault(); showDay(addDaysISO(day.dataset.day, move)); document.querySelector('.cal-day[aria-pressed="true"]')?.focus(); return; }
  }
  if (e.altKey || e.repeat || state.data.settings.keys === false) return;
  if (key === "n") { e.preventDefault(); focusCapture(); }
  else if (key === "/") { e.preventDefault(); openCommandBar(); }
  else if (key === "?") { e.preventDefault(); shortcutsModal(); }
  else if (/^[1-4]$/.test(key)) { e.preventDefault(); setView(["today", "calendar", "tasks", "notes"][key - 1]); }
});

window.addEventListener("hashchange", () => {
  const v = location.hash.replace(/^#\//, "") || (location.pathname.startsWith("/aero/") ? "aero" : "today");
  if (ROUTE_VIEWS.includes(v) && resolvedViewId(v) !== state.view) setView(v);
});

window.addEventListener("beforeunload", (e) => {
  flushPad();
  if (saveProblem) { e.preventDefault(); e.returnValue = ""; }
});
window.addEventListener("pagehide", flushPad);

/* ---------------- multi-tab sync ---------------- */

/* Another tab saved. Typed words that are not written yet go in first, and
   save() folds the other tab's copy into them. */
function absorbStored() {
  let raw = null;
  try { raw = localStorage.getItem(ACTIVE_KEY); } catch (e) { return; }
  if (!raw || raw === lastRaw || !booted) return;
  if (padDirty) { flushPad(); swapIn(state.data, false); return; }
  let data = null;
  try { data = normalize(JSON.parse(raw)); } catch (e) { return; }
  lastRaw = raw;
  swapIn(data, false);
}

window.addEventListener("storage", (e) => {
  if (e.key === ACTIVE_KEY) absorbStored();
  else if (CLOUD_MODE && e.key === syncKey()) { agreed = readAgreed(); showSaveState(); }
  else if (e.key === contactKey() && booted && !["notes", "docs", "sol"].includes(state.view)) render();
});

/* storage events can be missed while a tab is frozen or in the back/forward
   cache - look again whenever it comes back to life */
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { flushPad(); if (CLOUD_MODE && hasUnsynced()) syncNow(false); return; }
  absorbStored();
  if (CLOUD_MODE && Date.now() - lastPull > 20000) syncNow(true);
  if (todayStr() !== shownDay) { shownDay = todayStr(); render(); }
  checkAlarms();
});
window.addEventListener("pageshow", (e) => { if (e.persisted) { absorbStored(); if (booted && !["notes", "docs", "sol"].includes(state.view)) render(); } });

/* ---------------- boot + auth ---------------- */

/* Lyfe starts in one of three ways:
   - guest   : saved in this browser only
   - account : saved in this browser and synced. If a copy is here already it
               opens at once and connects in the background, so it works offline
   - gate    : the sign-in screen, only when someone asks for it */

function maybeOfferConnectPlan() {
  const params = new URLSearchParams(location.search);
  const title = String(params.get("connectPlan") || "").trim().slice(0, 200);
  if (!title) return;
  const note = String(params.get("connectNote") || "").trim().slice(0, 500);
  // Remove it from the address first so a refresh cannot offer it twice.
  try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* only the address */ }
  taskModal(null, { title, notes: note, due: "" });
}

let booted = false;
let gateReturnFocus = null;
function setAuthError(message) {
  const el = document.querySelector("[data-auth-error]");
  if (!el) return;
  el.textContent = String(message || "");
  el.hidden = !message;
}
function bootApp() {
  if (booted) return;   // sign-out reloads the page, so boot runs once per load
  booted = true;
  document.body.classList.remove("gated");
  render();
  if (location.hash === "#/settings") {
    history.replaceState(null, "", location.pathname + "#/today");
    settingsModal();
  } else {
    const params = new URLSearchParams(location.search), ref = params.get("follow");
    const person = ref && peopleList().find(p => p.id === ref);
    if (person) {
      history.replaceState(null, "", location.pathname + "#/today");
      taskModal(null, { title: "Follow up with " + person.name, due: realDate(person.date) || todayStr() });
    } else if (params.has("add")) {
      history.replaceState(null, "", location.pathname + location.hash);
      focusCapture();
    } else maybeOfferConnectPlan();
  }
  if (damagedCopy) openModal(`${modalHead("Lyfe could not read its last save")}<p class="confirm-msg">Nothing was thrown away. The unreadable copy is kept in this browser and you can download it. If you have a backup file, restore it now.</p>
    <div class="modal-actions"><button type="button" class="btn" data-action="damaged-save">Download the copy</button><button type="button" class="btn btn-primary" data-action="import">Restore a backup</button></div>`);
  checkAlarms();
  setInterval(checkAlarms, 15000);
  // browsers block sound until the first press
  document.addEventListener("pointerdown", () => { if (sfxCtx && sfxCtx.state === "suspended") sfxCtx.resume().catch(() => {}); });
  // ask the browser not to clear Lyfe's storage when space runs low; Chrome and Edge decide without a prompt
  if (navigator.userAgentData && navigator.storage && navigator.storage.persist && workCount(state.data)) navigator.storage.persist().catch(() => {});
}

function showAuthGate(message) {
  const el = document.getElementById("auth-gate");
  if (!el) return;
  gateReturnFocus = document.activeElement;
  setAuthError(message || (window.LyfeCloud && LyfeCloud.lastError) || "");
  const guest = el.querySelector('[data-action="auth-guest"]');
  if (guest) guest.textContent = CLOUD_MODE ? "Back to Lyfe" : "Continue as guest";
  el.hidden = false;
  setTimeout(() => { const first = el.querySelector("button:not([disabled])"); if (first) first.focus(); }, 0);
  document.body.classList.add("gated");
}
function hideAuthGate() {
  const returnTo = gateReturnFocus;
  gateReturnFocus = null;
  const el = document.getElementById("auth-gate");
  if (el) el.hidden = true;
  document.body.classList.remove("gated");
  if (booted) setTimeout(() => { if (returnTo && returnTo.isConnected) returnTo.focus(); }, 0);
}

function enterGuest() {
  if (booted) { hideAuthGate(); return; }   // opened the gate mid-session: just close it
  CLOUD_MODE = false;
  ACTIVE_KEY = STORAGE_KEY;
  state.data = loadData();
  applyTheme();
  hideAuthGate();
  bootApp();
  if (window.AeroKnowledge) Promise.resolve(AeroKnowledge.setOwner("guest")).catch(() => {});
}

function useAccount(id) {
  CLOUD_MODE = true;
  syncUser = id;
  ACTIVE_KEY = "lyfe.cloud." + id;
  document.body.classList.add("signed-in");
  state.data = loadData();
  agreed = readAgreed();
  applyTheme();
  if (window.AeroKnowledge) Promise.resolve(AeroKnowledge.setOwner(id)).catch(() => {});
}

/* right after signing in: there may be no copy in this browser yet */
async function enterCloud() {
  const id = LyfeCloud.user.id, had = readKey("lyfe.cloud." + id);
  useAccount(id);
  try { await syncOnce(true); }
  catch (e) {
    if (!had) {
      CLOUD_MODE = false;
      ACTIVE_KEY = STORAGE_KEY;
      document.body.classList.remove("signed-in");
      showAuthGate("Your account could not be loaded. Check your connection and reload, or continue as guest.");
      return;
    }
    syncState = "error";
    queueSync(15000);
  }
  if (!state.data.settings.name && LyfeCloud.user.name) { state.data.settings.name = LyfeCloud.user.name; state.data.settings.onboarded = true; save(); }
  LyfeCloud.subscribe(onCloudRemote);
  hideAuthGate();
  bootApp();
  offerGuestWork();
}

function authStorageKey() {
  try { return "sb-" + new URL(window.LYFE_SUPABASE.url).hostname.split(".")[0] + "-auth-token"; } catch (e) { return ""; }
}

async function askSignOut() {
  await Promise.race([syncNow(false), new Promise(r => setTimeout(r, 4000))]);
  const left = hasUnsynced(), id = syncUser;
  confirmDialog(left ? "Some changes have not reached your account yet. They stay in this browser and sync the next time you sign in here."
    : "Your tasks and notes stay in your account, and the copy in this browser is removed. Contacts are only kept in this browser and stay here.", async () => {
    try { await LyfeCloud.signOut(); } catch (e) { /* the stored session is removed below */ }
    try {
      localStorage.removeItem(authStorageKey());
      if (!left) { localStorage.removeItem("lyfe.cloud." + id); localStorage.removeItem("lyfe.sync." + id); }
    } catch (e) { /* storage is unavailable */ }
    saveProblem = false;
    location.reload();
  }, "Sign out", "Sign out of Lyfe?");
}

async function resolveAuthAndBoot() {
  // /aero/ may load this file without the date reader
  if (!window.LyfeWhen) await new Promise(done => { const s = document.createElement("script"); s.src = "/lyfe/when.js?v=1"; s.onload = s.onerror = done; document.head.append(s); });
  if (!window.LyfeCloud || !LyfeCloud.configured) { enterGuest(); return; }
  const returning = /[?&#](code|access_token|error|signin)(=|&|$)/.test(location.search + location.hash);
  const address = new URL(location.href);
  if (address.searchParams.has("signin")) { address.searchParams.delete("signin"); history.replaceState(null, "", address.href); }
  const session = readKey(authStorageKey()), id = session && session.user && session.user.id;
  if (!returning && !session) { enterGuest(); return; }
  if (!returning && id && readKey("lyfe.cloud." + id)) {
    useAccount(String(id));
    bootApp();
    connectAccount();
    return;
  }
  document.body.classList.add("gated");
  let status = "unconfigured";
  try { status = await LyfeCloud.init(); } catch (e) { /* handled below */ }
  if (status === "cloud") await enterCloud();
  else if (status === "gate") showAuthGate();
  else if (session) showAuthGate("You are offline and this browser has no copy of your account yet. Reconnect and reload, or continue as guest.");
  else enterGuest();
}

(function init() {
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
  const aeroFrom = new URLSearchParams(location.search).get("aeroFrom");
  if (["today", "tracking", "library", "connect", "gmail", "profile"].includes(aeroFrom)) state.aeroSourceView = aeroFrom;
  // other pages link here with ?view=calendar; the address then becomes #/calendar
  const asked = new URLSearchParams(location.search).get("view");
  if (ROUTE_VIEWS.includes(asked)) history.replaceState(null, "", location.pathname + "#/" + asked);
  const h = location.hash.replace(/^#\//, "") || (location.pathname.startsWith("/aero/") ? "aero" : "today");
  if (ROUTE_VIEWS.includes(h)) {
    state.view = resolvedViewId(h);
    if (TRACKING_VIEWS.includes(state.view)) state.trackingView = state.view;
    if (LIBRARY_VIEWS.includes(state.view)) state.libraryView = state.view;
  }
  resolveAuthAndBoot();
})();
