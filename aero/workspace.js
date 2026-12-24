/* Aero workspace modules, adapted from the original Aero release c344b3155d79.
   Uses Lyfe's storage, account, model and approval flows. */
window.RexAero = (() => {
'use strict';

// assistant/planning.js
const dayFormatters=new Map();
function dayInZone(value=Date.now(),timezone='Asia/Kolkata'){
  let formatter=dayFormatters.get(timezone);if(!formatter){formatter=new Intl.DateTimeFormat('en',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});dayFormatters.set(timezone,formatter);}
  const parts=Object.fromEntries(formatter.formatToParts(new Date(value)).map(p=>[p.type,p.value]));return `${parts.year}-${parts.month}-${parts.day}`;
}
function isDateOnly(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
function dueRank(value,timezone){
  if(isDateOnly(value))return{day:value,precision:1,time:0};
  const time=typeof value==='string'&&value.includes('T')?Date.parse(value):NaN;
  return Number.isFinite(time)?{day:dayInZone(time,timezone),precision:0,time}:null;
}
function compareDue(a,b,timezone='Asia/Kolkata'){
  const x=dueRank(a,timezone),y=dueRank(b,timezone);if(!x||!y)return x?-1:y?1:0;
  return x.day.localeCompare(y.day)||x.precision-y.precision||x.time-y.time;
}
function orderedTasks(tasks,timezone='Asia/Kolkata'){
  return tasks.filter(t=>!t.archived&&!['done','archived'].includes(t.status)).slice().sort((a,b)=>compareDue(a.due,b.due,timezone)||String(a.title).localeCompare(String(b.title))||String(a.id).localeCompare(String(b.id)));
}
function taskIsOverdue(task,now=Date.now(),timezone='Asia/Kolkata'){
  const rank=dueRank(task.due,timezone);return !!rank&&(rank.precision===1?rank.day<dayInZone(now,timezone):rank.time<now);
}
function eventOrderValue(event,now=Date.now(),timezone='Asia/Kolkata'){
  if(!event.allDay)return event.start;
  const today=dayInZone(now,timezone);return event.startDate<today?today:event.startDate;
}
function upcomingEvents(events,now=Date.now(),timezone='Asia/Kolkata'){
  const today=dayInZone(now,timezone);return events.filter(e=>!e.archived&&!['archived','cancelled'].includes(e.status)&&(e.allDay?isDateOnly(e.startDate)&&isDateOnly(e.endDate)&&e.endDate>today:Number.isFinite(Date.parse(e.start))&&Date.parse(e.end)>now)).slice().sort((a,b)=>compareDue(eventOrderValue(a,now,timezone),eventOrderValue(b,now,timezone),timezone)||String(a.title).localeCompare(String(b.title)));
}
function nextSpaceItem(tasks,events,now=Date.now(),timezone='Asia/Kolkata'){
  const task=tasks.find(t=>dueRank(t.due,timezone)),event=events[0];
  if(event&&(!task||compareDue(eventOrderValue(event,now,timezone),task.due,timezone)<0))return{kind:'event',value:event};
  return task||tasks[0]?{kind:'task',value:task||tasks[0]}:null;
}
function taskEditorFields(value){
  if(isDateOnly(value))return{date:value,time:''};const d=new Date(value||NaN);if(!Number.isFinite(d.getTime()))return{date:'',time:''};
  const pad=n=>String(n).padStart(2,'0');return{date:`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`,time:`${pad(d.getHours())}:${pad(d.getMinutes())}`};
}
function taskDueFromFields({date='',time='',original=''}){
  if(!date){if(time)throw Error('Choose a date before adding a time.');return null;}
  if(!isDateOnly(date))throw Error('Choose a valid due date.');if(!time)return date;
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('Choose a valid time.');
  const previous=taskEditorFields(original);if(typeof original==='string'&&original.includes('T')&&previous.date===date&&previous.time===time)return original;
  const due=new Date(date+'T'+time),roundtrip=taskEditorFields(due.toISOString());
  if(roundtrip.date!==date||roundtrip.time!==time)throw Error('That time does not exist in your device’s time zone. Choose another time.');
  return due.toISOString();
}

// A count from saved schedule data, not an inference about feelings or attendance.
function workloadToday(tasks,events,now=Date.now(),timezone='Asia/Kolkata'){
  const day=dayInZone(now,timezone);
  const due=orderedTasks(tasks,timezone).filter(t=>{const rank=dueRank(t.due,timezone);return rank&&rank.day<=day;}).length;
  const meetings=upcomingEvents(events,now,timezone).filter(e=>!e.allDay&&dayInZone(e.start,timezone)===day).length;
  const score=due+meetings*2;
  return {due,meetings,level:score>=9?'Packed':score>=4?'Busy':score?'Some plans':'Open'};
}
function checkInNudge({last=0,now=Date.now(),timezone='Asia/Kolkata',quietStart=22,quietEnd=8,checkIn,workload,enabled=false}={}){
  if(!enabled||checkIn?.date===dayInZone(now,timezone)||now-last<3*86400000)return null;
  const hour=Number(new Intl.DateTimeFormat('en',{timeZone:timezone,hour:'numeric',hourCycle:'h23'}).format(now));
  if(quietStart!==quietEnd&&(quietStart<quietEnd?hour>=quietStart&&hour<quietEnd:hour>=quietStart||hour<quietEnd))return null;
  return {title:'Hello. How’s today going?',body:workload?.level==='Busy'||workload?.level==='Packed'
    ?'There’s a lot on your schedule. Tell Aero how much room you have today.'
    :'You can share how you’re feeling and how much you’d like to take on today.'};
}

const taskRequest=/^(?:\/task\s+|add (?:a )?task (?:to\s+)?)([^\r\n]+)$/i;
const reminderRequest=/^remind me in (\d{1,4}) (minutes?|hours?) to ([^\r\n]+)$/i;
const agendaRequest=/^(?:\/plan(?:\s+tomorrow)?|(?:help me )?plan (?:my day|today|tomorrow)|what(?:’s|'s| is) (?:next|on my (?:agenda|calendar))(?: (?:today|tomorrow))?)[.?!]?$/i;
const memoryRequest=/^what do you remember about (.+?)[?.]?$/i;

function acceptsPlannerRequest(text){
  const request=text.trim();
  // This planner has no due date on new tasks, so dated ones go to the app, which reads the date.
  if(taskRequest.test(request)&&/\b(?:today|tonight|tomorrow|tmrw|tmr|next week|in \d{1,2} days?|(?:by|on|this|next) (?:sun|mon|tue|wed|thu|fri|sat)[a-z]*)[.!]*$/i.test(request))return false;
  return [taskRequest,reminderRequest,agendaRequest,memoryRequest].some(pattern=>pattern.test(request));
}



// assistant/meetings.js
const MINUTE=60000;

function safeMeetingUrl(value){
  if(typeof value!=='string'||value.length>2048)return '';
  try{
    const u=new URL(value.trim()),host=u.hostname;
    if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
    if(!(host==='meet.google.com'||host==='teams.microsoft.com'||host==='teams.live.com'||host==='zoom.us'||host.endsWith('.zoom.us')||host==='webex.com'||host.endsWith('.webex.com')))return '';
    return u.href;
  }catch{return '';}
}

function findMeetingUrl(event){
  for(const candidate of [event.hangoutLink,...(event.conferenceData?.entryPoints||[]).filter(p=>p.entryPointType==='video').map(p=>p.uri)]){
    const url=safeMeetingUrl(candidate);if(url)return url;
  }
  const text=[event.location,event.description].filter(v=>typeof v==='string').join('\n').slice(0,24000).replace(/&amp;|&#0*38;|&#x0*26;/gi,'&');
  for(const candidate of (text.match(/https:\/\/[^\s<>"']+/gi)||[]).slice(0,40)){
    const url=safeMeetingUrl(candidate.replace(/[),.;!?\]}]+$/g,''));if(url)return url;
  }
  return '';
}

function meetingPrompt(event,now=Date.now(),leadMinutes=5){
  const start=Date.parse(event.start),end=Date.parse(event.end);
  if(event.allDay||event.archived||!['scheduled','link_opened'].includes(event.status)||!Number.isFinite(start)||!Number.isFinite(end)||end<=now||start-now>leadMinutes*MINUTE)return null;
  if(['joined','skipped'].includes(event.joinResponse)||Date.parse(event.joinSnoozedUntil)>now)return null;
  const opened=Date.parse(event.linkOpenedAt);
  if(event.status==='link_opened'&&(!Number.isFinite(opened)||now<Math.max(start,opened+2*MINUTE)))return null;
  return {phase:event.status==='link_opened'?'check-in':start<=now?'started':'upcoming',key:[event.id,event.start,event.status,event.joinSnoozedUntil||''].join(':'),minutes:Math.max(0,Math.ceil(Math.abs(start-now)/MINUTE))};
}

function readyMeetings(events,now=Date.now(),leadMinutes=30){
  return events.filter(e=>meetingPrompt(e,now,leadMinutes)).slice().sort((a,b)=>(a.importance==='important'?-1:0)-(b.importance==='important'?-1:0)||Date.parse(a.start)-Date.parse(b.start)||String(a.id).localeCompare(String(b.id)));
}

function meetingConflicts(event,events){
  if(event.allDay)return [];
  const start=Date.parse(event.start),end=Date.parse(event.end);
  return events.filter(e=>e.id!==event.id&&!e.allDay&&!e.archived&&!['archived','cancelled'].includes(e.status)&&Date.parse(e.start)<end&&Date.parse(e.end)>start);
}


// assistant/calendar.js

const DAY=86400000;
const localDay=date=>`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;

function calendarMatchesDate(event,date){
  if(event.archived||['archived','cancelled'].includes(event.status))return false;
  if(event.allDay){const day=localDay(date);return day>=event.startDate&&day<event.endDate;}
  return new Date(event.start).toDateString()===date.toDateString();
}

function calendarIsUpcoming(event,now=Date.now()){
  if(event.archived||['archived','cancelled'].includes(event.status))return false;
  return event.allDay?event.endDate>localDay(new Date(now)):Date.parse(event.end)>now;
}

function eventTimeLabel(event,formatTimed){
  if(!event.allDay)return formatTimed(event.start);
  const format=new Intl.DateTimeFormat('en',{timeZone:'UTC',month:'short',day:'numeric'});
  const first=format.format(new Date(event.startDate+'T00:00:00Z'));
  const last=format.format(new Date(Date.parse(event.endDate+'T00:00:00Z')-DAY));
  return `${first}${first===last?'':' - '+last} · All day`;
}

function meetingAlertDue(event,now){
  return !!meetingPrompt(event,now);
}


// assistant/local-tools.js
async function speechAvailability(language = "en-US", Speech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition) {
  if (!Speech?.available || !("processLocally" in Speech.prototype)) {
    return { Speech: null, state: "unsupported" };
  }
  return { Speech, state: await Speech.available({ langs: [language], processLocally: true }) };
}

async function startDictation({ language = "en-US", onText, onState, active }) {
  const { Speech, state } = await speechAvailability(language);
  if (!active()) return;
  if (state !== "available") {
    onState(state === "downloadable" || state === "downloading"
      ? "An offline English pack is required. Use your device’s dictation keyboard or install the pack in your browser."
      : "This browser does not offer local dictation. You can still use your device’s dictation keyboard.");
    return;
  }
  const recognizer = new Speech();
  recognizer.lang = language;
  recognizer.processLocally = true;
  recognizer.continuous = false;
  recognizer.interimResults = false;
  recognizer.onstart = () => { if (active()) onState("Listening on this device…"); };
  recognizer.onresult = event => {
    if (active()) onText([...event.results].map(result => result[0].transcript).join(" ").trim());
  };
  recognizer.onerror = () => { if (active()) onState("Dictation could not finish. Check microphone access and try again."); };
  recognizer.onend = () => { if (active()) onState("Dictation ended. Review the draft before sending."); };
  recognizer.start();
  return recognizer;
}

async function importAppFile(file) {
  if (!file || file.size > 160000 || !/\.(txt|md|eml|json)$/i.test(file.name)) {
    throw new Error("Choose a text, Markdown, email, or Slack daily file under 160 KB.");
  }
  const raw = await file.text();
  let text = raw, source = "Selected file";
  if (/\.json$/i.test(file.name)) {
    let messages;
    try { messages = JSON.parse(raw); } catch { throw new Error("This file is not valid JSON."); }
    if (!Array.isArray(messages) || !messages.every(item => item && typeof item === "object" && typeof item.type === "string")) {
      throw new Error("Choose one channel’s daily Slack JSON file.");
    }
    text = messages.filter(item => item.type === "message" && typeof item.text === "string")
      .map(item => item.text.trim()).filter(Boolean).join("\n\n");
    source = "Slack export";
  }
  if (!text.trim() || text.length > 40000) throw new Error(text.trim() ? "This file is longer than 40,000 characters. Choose a shorter one." : "This file has no text in it.");
  return { title: file.name.replace(/\.[^.]+$/, "").slice(0, 160), text, source };
}


// aero/aero-data.js
const kinds = new Set(['note', 'project', 'task', 'goal', 'log', 'personal']);
const relations = new Set(['supports', 'depends_on', 'part_of', 'related']);

/** Give the built-in Groq option the same name on current and saved records. */
function aeroModelLabel(name, provider, model = name) {
  const builtin = /^(?:qwen 3\.8|qwen3\.8-27b|qwen\/qwen3\.8-27b)$/i;
  return provider === 'groq' && (builtin.test(name) || builtin.test(model)) ? 'Aero' : name;
}

/** Validate the complete graph before creating any imported records. */
function validateImportGraph(records, edges) {
  const byId = new Map(records.map(record => [record.id, record]));
  if (byId.size !== records.length) throw new Error('Each imported record needs a different ID.');
  for (const record of records) {
    const seen = new Set([record.id]);
    let parentId = record.projectId;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent || parent.type !== 'project') throw new Error('An imported parent must be a project in this file.');
      if (seen.has(parentId) || seen.size > 32) throw new Error('The file contains a project cycle or too many nested projects.');
      seen.add(parentId);
      parentId = parent.projectId;
    }
  }
  const edgeIds = new Set();
  const links = new Set();
  for (const edge of edges) {
    const key = JSON.stringify([edge.fromId, edge.toId, edge.relation]);
    if (!byId.has(edge.fromId) || !byId.has(edge.toId) || edge.fromId === edge.toId || !relations.has(edge.relation)) {
      throw new Error('An imported relationship needs two different records from this file.');
    }
    if (edgeIds.has(edge.id) || links.has(key)) throw new Error('The file contains a repeated relationship.');
    edgeIds.add(edge.id); links.add(key);
  }
  for (const relation of ['depends_on', 'part_of']) {
    const graph = new Map();
    for (const edge of edges.filter(edge => edge.relation === relation)) {
      if (!graph.has(edge.fromId)) graph.set(edge.fromId, []);
      graph.get(edge.fromId).push(edge.toId);
    }
    const visiting = new Set(), visited = new Set();
    const visit = id => {
      if (visiting.has(id)) throw new Error('The file contains a circular dependency or part-of relationship.');
      if (visited.has(id)) return;
      visiting.add(id);
      for (const target of graph.get(id) || []) visit(target);
      visiting.delete(id); visited.add(id);
    };
    records.forEach(record => visit(record.id));
  }
}

/** Make fresh, stable IDs once; the exact batch can then be retried safely. */
function prepareImport(text, filename, newId = () => crypto.randomUUID()) {
  let sources, originalEdges = [];
  if (filename.toLowerCase().endsWith('.json')) {
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
    if (data && !data.records && ['tasks', 'notes', 'settings'].some(key => data[key])) throw new Error('This looks like a Lyfe backup. Open Settings and choose Restore a backup.');
    if (!data || !Array.isArray(data.records)) throw new Error('This is not an Aero export. Choose a text note, a saved email or a Slack day file.');
    if (data.records.some(record => !record || typeof record !== 'object')) throw new Error('The file contains an invalid record.');
    sources = data.records.filter(record => !record.archived);
    originalEdges = Array.isArray(data.edges) ? data.edges : [];
    if (sources.some(record => typeof record.id !== 'string' || !record.id)) throw new Error('A record in this export has no ID.');
    if (new Set(sources.map(record => record.id)).size !== sources.length) throw new Error('The file contains repeated record IDs.');
  } else {
    sources = [{id:'text-note', type:'note', title:filename.replace(/\.[^.]+$/, ''), body:text, tags:[]}];
  }
  if (!sources.length || sources.length > 100) throw new Error('Import between 1 and 100 active records at a time.');
  const ids = new Map(sources.map(record => [record.id, newId()]));
  const records = sources.map(record => {
    if (!kinds.has(record.type) || typeof record.title !== 'string' || !record.title.trim() || record.title.length > 160 ||
        (record.body != null && typeof record.body !== 'string') || (record.body || '').length > 16000) {
      throw new Error('A record is invalid or exceeds the editor limits.');
    }
    if (record.projectId && !ids.has(record.projectId)) throw new Error('An imported record refers to a missing or archived project.');
    return {id:ids.get(record.id), type:record.type, title:record.title.trim(), body:record.body || '',
      status:['open', 'active', 'done'].includes(record.status) ? record.status : 'open',
      tags:Array.isArray(record.tags) ? [...new Set(record.tags.filter(tag => typeof tag === 'string' && tag.trim() && tag.trim().length <= 40).map(tag => tag.trim()))].slice(0, 12) : [],
      due:record.due || null, projectId:record.projectId ? ids.get(record.projectId) : null, cloudAllowed:false};
  });
  const seen = new Set();
  const edges = [];
  for (const edge of originalEdges) {
    if (!edge || !ids.has(edge.fromId) || !ids.has(edge.toId)) continue;
    if (!relations.has(edge.relation)) throw new Error('The file contains an unsupported relationship.');
    const key = JSON.stringify([edge.fromId, edge.toId, edge.relation]);
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({id:newId(), fromId:ids.get(edge.fromId), toId:ids.get(edge.toId), relation:edge.relation});
  }
  if (edges.length > 3000) throw new Error('Import no more than 3,000 relationships at a time.');
  validateImportGraph(records, edges);
  return {records, edges};
}

const esc = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function inline(text){return esc(text).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`\n]+)`/g,'<code>$1</code>');}
function markdown(text){let code=false,list=false,out='';for(const line of String(text).split('\n')){if(/^```/.test(line)){if(list){out+='</ul>';list=false;}out+=code?'</code></pre>':'<pre><code>';code=!code;continue;}if(code){out+=esc(line)+'\n';continue;}const li=line.match(/^\s*(?:[-*]|\d+\.)\s+(.+)$/);if(li){if(!list){out+='<ul>';list=true;}out+='<li>'+inline(li[1])+'</li>';continue;}if(list){out+='</ul>';list=false;}out+=/^#{1,4}\s/.test(line)?'<h3>'+inline(line.replace(/^#{1,4}\s/,''))+'</h3>':line?'<p>'+inline(line)+'</p>':'';}return out+(code?'</code></pre>':'')+(list?'</ul>':'');}


// assistant/spaces-core.js
const months={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
function validDay(y,m,d){const date=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?date:null;}
function zonedTime(date,suffix){
  const match=suffix.match(/^[\s,]+(?:at\s+)?(\d{1,2})(?::([0-5]\d)(?::([0-5]\d))?)?\s*(am|pm)?\s*(India Standard Time|(?:UTC|GMT)\s*[+-]\d{2}:?\d{2}|[+-]\d{2}:?\d{2}|(?:UTC|GMT)(?!\s*[+-]))\b/i);
  if(!match||!match[2]&&!match[4])return null;
  let hour=Number(match[1]);
  if(match[4]){if(hour<1||hour>12)return null;hour=hour%12+(match[4].toLowerCase()==='pm'?12:0);}
  if(hour>23)return null;
  const zone=match[5].replace(/\s+/g,'').replace(/^(UTC|GMT)(?=[+-])/i,''),offset=/^(UTC|GMT)$/i.test(zone)?'Z':/^IndiaStandardTime$/i.test(zone)?'+05:30':zone;
  const stamp=Date.parse(`${date}T${String(hour).padStart(2,'0')}:${match[2]||'00'}:${match[3]||'00'}${offset}`);
  return Number.isFinite(stamp)?new Date(stamp).toISOString():null;
}

function explicitSourceDates(line){
  const results=[];
  function add(match,date,exact){
    const stamp=exact?Date.parse(match[0]):NaN;
    results.push({date,timestamp:date?(Number.isFinite(stamp)?new Date(stamp).toISOString():zonedTime(date,line.slice(match.index+match[0].length))):null});
  }
  for(const match of line.matchAll(/\b(\d{4}-\d{2}-\d{2})(T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2}))?\b/g))add(match,validDay(...match[1].split('-').map(Number)),!!match[2]);
  for(const match of line.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[,\s]+(20\d{2})\b/gi))add(match,validDay(+match[3],months[match[2].slice(0,3).toLowerCase()],+match[1]),false);
  for(const match of line.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]+(20\d{2})\b/gi))add(match,validDay(+match[3],months[match[1].slice(0,3).toLowerCase()],+match[2]),false);
  for(const match of line.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g)){
    const a=+match[1],b=+match[2],year=+match[3];
    add(match,a>12&&b<=12||a===b?validDay(year,b,a):b>12&&a<=12?validDay(year,a,b):null,false);
  }
  return results;
}

function scheduleCandidates(text,sourceId='') {
  const lines=String(text).replace(/\r/g,'').split(/\n|(?<=[.!?])\s+(?=[A-Z])/).map(x=>x.trim()).filter(Boolean),out=[];
  for(let index=0;index<lines.length&&out.length<24;index++){
    const line=lines[index];
    if(/^(?:progress:|this is a planning target|reviewed .*snapshot)/i.test(line)||/\b(?:congratulations (?:on|for) (?:completing|finishing)|already complete|no action required|quiz results|quiz scores)\b/i.test(line))continue;
    if(!/\b(assignment|assessment|deadline|due|submit|submission|class|lecture|masterclass|session|meeting|workshop|exam|module|coursework|quiz)\b/i.test(line))continue;
    const quote=line.slice(0,700),context=line;
    const {date=null,timestamp=null}=explicitSourceDates(context).find(item=>item.date)||{};
    const timeMatch=context.match(/\b([01]?\d|2[0-3]):([0-5]\d)\s*(?:Hrs?\b|hours?\b|IST\b|UTC\b|GMT\b|$)/i),suggestedTime=timeMatch?timeMatch[1].padStart(2,'0')+':'+timeMatch[2]:null;
    const kind=/\b(class|lecture|masterclass|session|meeting|workshop)\b/i.test(line)?'event':'task';
    const title=line.replace(/https?:\/\/\S+/g,'').slice(0,150)||'Review schedule item';
    if(!out.some(x=>x.title===title&&x.date===date))out.push({key:sourceId+':'+index,sourceId,title,kind,date,timestamp,quote,suggestedTime,needsReview:true,ambiguous:!date});
  }
  return out;
}


// ../backend/assistant-core.mjs
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const words=s=>String(s).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[];
function rankMemory(query,memories,edges=[],now=Date.now()){
  const live=memories.filter(m=>m.enabled&&!m.archived&&(!m.expiresAt||Date.parse(m.expiresAt)>now)),q=new Set(words(query));
  const counts=new Map();for(const m of live)for(const w of new Set(words(m.title+' '+m.body+' '+m.tags.join(' '))))counts.set(w,(counts.get(w)||0)+1);
  const ranked=live.map(m=>{const terms=new Set(words(m.title+' '+m.body+' '+m.tags.join(' ')));let matched=0,total=0;for(const w of q){const idf=Math.log(1+live.length/(1+(counts.get(w)||0)));total+=idf;if(terms.has(w))matched+=idf;}
    const lexical=total?matched/total:0,recency=Math.exp(-Math.max(0,now-Date.parse(m.updatedAt))/86400000/90),base=0.55*lexical+0.18*m.importance+0.15*m.confidence+0.07*recency+(m.pinned?0.15:0);
    return{...m,score:base,graphRelevance:0,reasons:[...(lexical?[`${Math.round(lexical*100)}% topic match`]:[]),...(m.pinned?['Pinned']:[]),`${Math.round(m.confidence*100)}% confidence`],lexical};});
  const by=new Map(ranked.map(m=>[m.id,m]));
  // One bounded hop only. Disabled/expired nodes cannot transmit relevance.
  for(const e of edges){const a=by.get(e.fromId),b=by.get(e.toId);if(a&&b){const w=clamp(Number(e.weight)||0,0,1);a.graphRelevance+=0.12*w*b.lexical;b.graphRelevance+=0.12*w*a.lexical;if(a.lexical)b.reasons.push('Linked to matching memory');if(b.lexical)a.reasons.push('Linked to matching memory');}}
  return ranked.filter(m=>m.lexical>0||m.graphRelevance>0||m.pinned||m.kind==='preference').map(m=>({...m,score:m.score+m.graphRelevance})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
}


// ../backend/planner.mjs



function agenda(context,now,timezone,tomorrow,lowCapacity){
  const today=dayInZone(now,timezone),target=tomorrow?new Date(Date.parse(today+'T12:00:00Z')+86400000).toISOString().slice(0,10):today;
  const date=value=>isDateOnly(value)?value:Number.isFinite(Date.parse(value))?dayInZone(Date.parse(value),timezone):'';
  const time=new Intl.DateTimeFormat('en',{timeZone:timezone,hour:'numeric',minute:'2-digit'});
  const tasks=orderedTasks(context.records.filter(r=>r.type==='task'),timezone)
    .filter(t=>t.due&&(date(t.due)===target||!tomorrow&&taskIsOverdue(t,now,timezone))).slice(0,lowCapacity?1:4);
  const events=upcomingEvents(context.calendar,now,timezone)
    .filter(e=>e.allDay?e.startDate<=target&&e.endDate>target:date(e.start)===target).slice(0,lowCapacity?2:4);
  const rows=[...events.map(e=>`- ${e.title} · ${e.allDay?'all day':time.format(Date.parse(e.start))}`),
    ...tasks.map(t=>`- ${t.title} · ${taskIsOverdue(t,now,timezone)?'overdue':isDateOnly(t.due)?'due '+target:'due '+time.format(Date.parse(t.due))}`)];
  return {
    text:rows.length?`**${tomorrow?'Tomorrow':'Today'}**\n\n${rows.join('\n')}${lowCapacity?'\n\nStart with one next step.':''}`:'No deadlines or meetings for that day in the sources you enabled.',
    citations:[...events,...tasks].map(item=>item.id),actions:[]
  };
}

function plannerReply(input,executionTime){
  const {question,now,timezone,context,dailyCheckIn}=input;
  const text=question.trim(),time=Date.parse(now);
  const reply=(text,actions=[])=>({text,actions,citations:[]});
  const task=text.match(taskRequest);
  if(task){
    const title=task[1].trim();
    if(!title||title.length>160)return reply('Give the task a title of up to 160 characters.');
    return reply('I drafted this task. Review it below before saving.',[{type:'create_task',title}]);
  }
  const alarm=text.match(reminderRequest);
  if(alarm){
    const title=alarm[3].trim(),due=time+Number(alarm[1])*(alarm[2].toLowerCase().startsWith('hour')?3600000:60000);
    if(!title||title.length>160)return reply('Give the reminder a title of up to 160 characters.');
    if(due<=executionTime||due>executionTime+366*86400000)return reply('Choose a future reminder time within one year.');
    return reply('Check the reminder time before saving. Keep Lyfe or Aero open for the alarm.',[{type:'reminder',title,due:new Date(due).toISOString()}]);
  }
  if(/^remind me\b/i.test(text))return reply('Try “Remind me in 20 minutes to take a break”, or open Today to choose an exact date and time.');
  if(agendaRequest.test(text)){
    const low=dailyCheckIn?.mood==='low'||dailyCheckIn?.mood==='overwhelmed'||dailyCheckIn?.capacity==='light';
    return agenda(context,time,timezone,/\btomorrow\b/i.test(text),low);
  }
  const memory=text.match(memoryRequest);
  if(memory){
    const matches=context.memories.filter(m=>m.reasons.some(reason=>reason.endsWith('topic match'))).slice(0,3);
    if(matches.length)return{text:matches.map(m=>`- **${m.title}**${m.kind==='inference'?' (tentative)':''}${m.body?' · '+m.body:''}`).join('\n'),citations:matches.map(m=>m.id),actions:[]};
    return reply('I did not find a matching memory in the selected context. Open Memory to review your entries.');
  }
  return reply('Aero Planner can help with your schedule, draft tasks and reminders, and look up saved memories. Try “Plan my day”, “Add a task to review my notes”, or “Remind me in 20 minutes to take a break”. Choose a connected model for a broader question.');
}

return {speechAvailability,acceptsPlannerRequest,plannerReply,dayInZone,rankMemory,prepareImport,importAppFile,startDictation,scheduleCandidates,calendarMatchesDate,meetingConflicts,markdown,orderedTasks,isDateOnly};
})();
