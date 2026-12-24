/* The only file in the Aero workspace that talks to a planning engine or a model.
   To swap the engine, keep AeroEngine.reply, readNotes, importFile, connection,
   findLocal and stop, and replace what they call. The interface never calls an engine itself.

   Calls made from here:
     AeroPlanner.propose            built-in planner (aero/planner.js), which asks AeroReader.interpret
     AeroPromises.find              finds promises in pasted notes (aero/promises.js) with AeroReader.findPromises
     loadReader                     fetches aero/reader.js the first time it is needed
     AeroChanges.check              drops anything that is not a valid change
     AeroCore.routePlan             decides whether text looks private
     AeroCore.summarizeForPrompt    writes the allowed sources for a local model
     AeroCore.responseSchema        answer format for a local model
     AeroCore.validateAction        checks each action a model returns
     aeroContextPack (lyfe/app.js)  gathers only the sources that are switched on
     LyfeCloud.invokeAero           cloud model, approved accounts only
     RexAero.prepareImport, importAppFile, scheduleCandidates   file import */
(function () {
'use strict';
if (window.AeroEngine) return;

const id = () => 'chg_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
let running = null;

/* reader.js is large, so it comes when the page is idle or at the first request. If it
   cannot be fetched, the smaller rules in planner.js and promises.js work alone. */
let readerLoad = null;
function loadReader() {
  if (window.AeroReader) return Promise.resolve(true);
  return readerLoad = readerLoad || new Promise(done => {
    const tag = document.createElement('script');
    const end = ok => { if (!ok) { readerLoad = null; tag.remove(); } done(ok); };
    tag.src = '/aero/reader.js?v=1';
    tag.onload = () => end(!!window.AeroReader);
    tag.onerror = () => end(false);
    document.head.append(tag);
    setTimeout(() => done(false), 6000);
  });
}
const idle = window.requestIdleCallback || (run => setTimeout(run, 1500));
idle(() => loadReader().then(ok => ok && idle(() => AeroReader.interpret({request: 'remind me to rest tomorrow at 5pm', timezone: 'UTC'}))));

function finish(result, data, engine) {
  const wanted = result.changes || [];
  const changes = wanted.map(c => AeroChanges.check(c, data, id)).filter(Boolean);
  const left = wanted.length - changes.length;
  const text = [result.text, left ? `${left} suggestion${left === 1 ? ' was' : 's were'} not valid, so I left ${left === 1 ? 'it' : 'them'} out.` : ''].filter(Boolean).join('\n\n');
  return {text, changes, question: result.question || null, action: result.action || null, warnings: result.warnings && result.warnings.length ? result.warnings : null, engine};
}

const BUILT_IN = {kind: 'built-in', label: 'Built-in planner', where: 'in this browser'};

function connection(settings) {
  const cloud = window.LyfeCloud;
  if (settings.provider === 'ollama') return {kind: 'local', label: settings.ollamaModel || 'Local model', where: 'through Ollama'};
  if (settings.aeroCloudEnabled && ['auto', 'groq'].includes(settings.provider) && cloud && cloud.user && cloud.aeroGatewayEnabled) return {kind: 'cloud', label: 'Cloud model', where: 'through Groq'};
  return BUILT_IN;
}

/* A model may only suggest actions from a fixed list. Each becomes a change to review. */
function fromActions(actions, data, sources) {
  const changes = [], notes = [];
  let question = null;
  for (const raw of (actions || []).slice(0, 12)) {
    const a = AeroCore.validateAction(raw);
    if (!a) continue;
    const text = a.title || a.name || a.claim || a.text || a.body || '';
    const create = (type, after) => changes.push({op: 'create', type, after});
    if (a.type === 'add_task') create('task', {title: text, due: AeroPlanner.isDate(a.due) ? a.due : '', dueTime: AeroPlanner.isDate(a.due) ? a.dueTime || '' : '', important: !!a.alarm, ...(a.priority ? {priority: a.priority} : {}), ...(a.area ? {area: a.area} : {})});
    else if (a.type === 'add_note') create('note', {title: a.title || text.slice(0, 60), body: a.body || ''});
    else if (a.type === 'add_doc') create('doc', {title: a.title || text.slice(0, 60), body: a.body || ''});
    else if (a.type === 'add_goal') create('goal', {title: text, why: a.why || '', horizon: a.horizon || ''});
    else if (a.type === 'add_project') create('project', {title: text, description: a.description || ''});
    else if (a.type === 'add_education') create('learning', {title: text, provider: a.provider || '', kind: a.kind || ''});
    else if (a.type === 'log_work') create('log', {title: text, hours: a.hours, date: AeroPlanner.isDate(a.date) ? a.date : AeroPlanner.iso(new Date())});
    else if (a.type === 'memory_upsert') create('memory', {title: a.claim, memoryType: a.memoryType, scope: a.scope});
    else {
      const intent = a.type === 'complete_task' ? {type: 'done', query: text} : {type: 'forget', query: a.query || a.claim};
      const found = AeroPlanner.propose({choice: intent, data, sources});
      changes.push(...found.changes);
      if (found.question && !question) { question = found.question; notes.push(found.text); }
      else if (!found.changes.length) notes.push(found.text);
    }
  }
  return {changes, question, notes};
}

const SYSTEM = `You are Aero, the assistant in a planner called Lyfe. Answer the person's question directly, in plain and short sentences.
You may suggest changes to their planner. You cannot make changes yourself: the person sees every suggestion first and accepts, edits or skips it. Never say that something is saved, sent or done.
Suggest a change only when the person asked for one or it is clearly needed. If a detail that matters is missing, ask one short question and suggest nothing.
Dates are YYYY-MM-DD. Times are HH:MM. You cannot browse, send messages, buy anything or see anything that is not written below.
Return only a JSON object with "bubbles" (up to 3 short paragraphs) and "actions" (often empty).`;

async function askLocal(text, settings, data) {
  const base = String(settings.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const pack = aeroContextPack(null, text);
  const now = new Date();
  const history = (data.chat || []).slice(-9, -1).filter(m => m && m.text).map(m => ({role: m.role === 'user' ? 'user' : 'assistant', content: String(m.text).slice(0, 2000)}));
  while (history.length && history[0].role !== 'user') history.shift();
  const control = new AbortController();
  running = control;
  const timer = setTimeout(() => control.abort('timeout'), 180000);
  try {
    const response = await fetch(base + '/api/chat', {method: 'POST', signal: control.signal, headers: {'content-type': 'application/json'},
      body: JSON.stringify({model: settings.ollamaModel, stream: false, think: false, format: AeroCore.responseSchema, options: {temperature: 0.2, num_predict: 900},
        messages: [{role: 'system', content: `${SYSTEM}\n\nToday is ${now.toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})} (${AeroPlanner.iso(now)}).\n\n${AeroCore.summarizeForPrompt(pack)}`},
          ...history, {role: 'user', content: text}]})});
    if (!response.ok) throw Object.assign(Error('local'), {status: response.status});
    const raw = String(((await response.json()).message || {}).content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    try { return JSON.parse(raw); } catch { return {bubbles: [raw || 'The model returned an empty answer.'], actions: []}; }
  } finally { clearTimeout(timer); running = null; }
}

const NO_MODEL = 'I can’t answer open questions yet, because only the built-in planner is on. It can plan your day, add and move tasks, set reminders, and find your notes. To ask anything else, connect a model that runs on your own computer.';

/* input: {text, choice, waiting, focus, data, settings} */
async function reply(input) {
  const {data, settings} = input;
  const sources = settings.aeroSources || {};
  await loadReader();
  const order = typeof dateOrder === 'function' ? dateOrder() : 'dmy';
  const built = AeroPlanner.propose({...input, sources, order, now: Date.now()});
  if (built.handled) return finish(built, data, BUILT_IN);

  const link = connection(settings);
  if (link.kind === 'built-in') return built.unclear ? finish(built.unclear, data, BUILT_IN) : finish({text: NO_MODEL, action: 'connect'}, data, BUILT_IN);

  if (link.kind === 'cloud') {
    const route = AeroCore.routePlan({signal: input.text, engines: {groq: true}, cloudAllowed: true});
    if (route.privacy === 'private') return finish(built.unclear || {text: 'That looks personal, so I did not send it to the cloud model. The built-in planner has no answer for it. A local model can use your notes and tasks without sending them away.', action: 'connect'}, data, BUILT_IN);
  }
  try {
    let answer;
    if (link.kind === 'cloud') answer = (await LyfeCloud.invokeAero({prompt: String(input.text).slice(0, 4000), date: AeroPlanner.iso(new Date()), kind: AeroCore.classifyIntent(input.text)})).result;
    else answer = await askLocal(input.text, settings, data);
    const found = fromActions(answer.actions, data, sources);
    const said = (Array.isArray(answer.bubbles) ? answer.bubbles : []).map(b => String(b).replace(/\s*[\u2014\u2013]\s*/g, ', ').trim()).filter(Boolean).slice(0, 4);
    if (answer.assumption) said.unshift('I am assuming this: ' + String(answer.assumption).trim());
    return finish({text: said.concat(found.notes).join('\n\n') || (found.changes.length ? 'Here is what I suggest.' : 'The model returned an empty answer.'), changes: found.changes, question: found.question}, data, link);
  } catch (error) {
    if (link.kind === 'cloud') return finish({text: `The cloud model did not answer. ${error && error.message || ''}`.trim(), action: 'connect'}, data, BUILT_IN);
    if (error === 'timeout') return finish({text: 'Your local model took longer than three minutes, so I stopped waiting.', action: 'connect'}, data, BUILT_IN);
    if (error && error.name === 'AbortError' || error === 'stopped') return finish({text: 'Stopped. Nothing was changed.'}, data, BUILT_IN);
    if (error && error.status === 404) return finish({text: `Ollama is running, but it does not have “${settings.ollamaModel}”. Choose another model.`, action: 'connect'}, data, BUILT_IN);
    return finish({text: 'Your local model did not answer. Check that Ollama is running and allows this site.', action: 'connect'}, data, BUILT_IN);
  }
}

/* Runs only when the person presses Check, so the page never probes their computer by itself. */
async function findLocal(address) {
  const base = String(address || 'http://localhost:11434').trim().replace(/\/+$/, '');
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(base)) return {state: 'address', models: []};
  try {
    const response = await fetch(base + '/api/tags', {signal: AbortSignal.timeout(8000)});
    if (!response.ok) return {state: 'refused', models: []};
    const models = ((await response.json()).models || []).map(m => m.name || m.model).filter(Boolean);
    return {state: models.length ? 'ready' : 'empty', models, base};
  } catch { return {state: 'unreachable', models: []}; }
}

/* Pasted notes become a list of promises to check. The text itself is not kept: only the
   sentence behind each promise, so the person can compare. */
async function readNotes(text, options, data, settings) {
  await loadReader();
  const today = AeroPlanner.iso(new Date());
  const found = AeroPromises.find(text, {today, date: options.date || '', my: settings.name || ''}), n = found.items.length;
  if (!n) return finish({text: 'I found no promises in these notes. I look for sentences such as “Sam will send the file by Friday” and for lists of actions. I can miss things, so read your notes too.'}, data, BUILT_IN);
  const mine = found.items.filter(p => p.owner.me).length, theirs = found.items.filter(p => p.owner.name).length, none = n - mine - theirs;
  const changes = found.items.map(p => {
    const source = {alone: p.readers === 1, quote: p.quote, who: p.owner.me ? 'me' : p.owner.name || '', whoNote: p.owner.note || '', dateNote: p.dateNote || '', whatNote: p.whatNote || '', condition: !!p.condition};
    const twin = !p.owner.name && (data.tasks || []).some(t => t.status !== 'done' && String(t.title).toLowerCase() === p.what.toLowerCase());
    const why = twin ? 'You already have an open task with this name' : '';
    if (p.owner.name) return {op: 'create', type: 'followup', after: {title: p.what, person: p.owner.name, due: p.date || ''}, source, why};
    return {op: 'create', type: 'task', after: {title: p.what, due: p.date || '', dueTime: p.date ? p.time || '' : '', notes: `From notes of ${AeroPlanner.dayLabel(found.base, '').replace(/^No date$/, '')}: “${p.quote.slice(0, 600)}”`}, source, why};
  });
  const split = [mine && `${mine} from you`, theirs && `${theirs} from other people`, none && `${none} with no clear name`].filter(Boolean).join(', ');
  const base = found.base === today ? '' : ` Dates are read as if the notes are from ${AeroPlanner.dayLabel(found.base, today)}.`;
  return finish({text: `I found ${n} promise${n === 1 ? '' : 's'}: ${split}.${base}\n\nCompare each one with its sentence. I can miss things or read them wrongly, so check your notes too.`, changes}, data, BUILT_IN);
}

/* A file becomes a set of proposed changes, so it goes through the same review. */
async function importFile(file, data) {
  if (!file) throw Error('Choose a file first.');
  if (file.size > 1500000) throw Error('Choose a file under 1.5 MB.');
  const raw = await file.text();
  let records, dates = [], list = false;
  if (/\.json$/i.test(file.name)) {
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw Error('This file is not valid JSON.'); }
    list = Array.isArray(parsed);
  }
  if (/\.json$/i.test(file.name) && !list) records = RexAero.prepareImport(raw, file.name, id).records;
  else {
    const note = await RexAero.importAppFile(file);
    records = [{id: id(), type: 'note', title: note.title, body: note.text}];
    dates = RexAero.scheduleCandidates(note.text).filter(x => AeroPlanner.isDate(x.date));
  }
  const order = {project: 0, task: 1};
  const changes = records.sort((a, b) => (order[a.type] ?? 2) - (order[b.type] ?? 2)).map(r => {
    const timed = typeof r.due === 'string' && r.due.includes('T') && Number.isFinite(Date.parse(r.due)) ? new Date(r.due) : null;
    const due = timed ? AeroPlanner.iso(timed) : AeroPlanner.isDate(r.due) ? r.due : '';
    if (r.type === 'task') return {op: 'create', type: 'task', itemId: r.id, after: {title: r.title, due, dueTime: timed ? timed.toTimeString().slice(0, 5) : '', notes: r.body, projectId: r.projectId, ...(r.status === 'done' ? {status: 'done'} : {})}};
    if (r.type === 'project') return {op: 'create', type: 'project', itemId: r.id, after: {title: r.title, description: r.body}};
    return {op: 'create', type: 'note', itemId: r.id, after: {title: r.title, body: r.body || r.title, tags: r.tags}};
  });
  for (const c of dates) changes.push({op: 'create', type: 'task', after: {title: c.title, due: c.date}, why: 'This line in the file has a date'});
  const text = `I read “${file.name}” in this browser. ${changes.length === 1 ? 'It becomes one item.' : `It becomes ${changes.length} items.`}${dates.length ? ' Check the dated lines: some may not be tasks.' : ''}`;
  return finish({text, changes}, data, BUILT_IN);
}

window.AeroEngine = {reply, readNotes, importFile, connection, findLocal, fromActions, stop: () => { if (running) running.abort('stopped'); }, busy: () => !!running};
})();
