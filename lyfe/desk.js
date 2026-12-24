'use strict';
/* Lyfe's shell: the add field, Today, the calendar and Aero's chat surface.
   Loaded before app.js on both /lyfe/ and /aero/. */
const deskZone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
let deskDraft='', deskWaiting=0;
const aeroStarts=new Map([['plan','Plan my day'],['task','Add a task to '],['remind','Remind me in 20 minutes to ']]);
const aeroStart=aeroStarts.get(new URLSearchParams(location.search).get('start'));
if(location.pathname.startsWith('/aero/') && aeroStart) {
  const draftObserver=new MutationObserver(()=>{
    const input=document.getElementById('sol-input');
    if(!input)return;
    draftObserver.disconnect();
    if(!input.value&&!deskDraft){
      input.value=aeroStart;
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }
    const url=new URL(location.href);
    url.searchParams.delete('start');
    history.replaceState(history.state,'',url.pathname+url.search+url.hash);
  });
  draftObserver.observe(document.body,{childList:true,subtree:true});
}
const deskMark='<img src="/assets/lyfe-aero.svg?v=14" width="26" height="26" alt="">';
const deskIcon=(name)=>{
  const paths={
    today:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
    tasks:'M4 5l2 2 4-4m3 3h7M4 12l2 2 4-4m3 3h7M4 19l2 2 4-4m3 3h7',
    library:'M3 4h4v16H3zm7 0h3v16h-3zm6 1 3-1 3 15-3 1z',
    people:'M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a8 7 0 0 1 16 0M16 4a4 4 0 0 1 0 7m3 3q3 1 3 6',
    profile:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21a7 6 0 0 1 14 0',
    add:'M12 4v16M4 12h16',up:'M12 20V4M5 11l7-7 7 7',
    mic:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0m-7 7v4',
    note:'M4 3h16v13l-5 5H4zM8 8h8m-8 4h6m1 9v-5h5',
    clock:'M12 21a9 9 0 1 0 0-18 9 9 0 1 0 0 18M12 7v5l4 2',
    import:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
    search:'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14m5-2 6 6',
    edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',close:'M6 6l12 12M18 6 6 18',
    calendar:'M4 5h16v16H4zM8 2v5m8-5v5M4 10h16',
    snooze:'M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16M12 9v4l3 2M5 3 2 6m17-3 3 3',
    grip:'M9 5v.01M15 5v.01M9 12v.01M15 12v.01M9 19v.01M15 19v.01',
    repeat:'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3',
    bell:'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 22h4',
    memory:'M12 2 2 8l10 6 10-6zM2 13l10 6 10-6M2 17l10 6 10-6'
  };
  return '<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[name]||'')+'"/></svg>';
};
/* ---- navigation ---- */
const deskTabs=[['today','Today','today'],['calendar','Calendar','calendar'],['tracking','Tasks','tasks'],['library','Notes','note'],['people','People','people'],['sol','Aero','']];
function deskNav(){
  const nav=document.getElementById('nav'),current=topSectionOf(state.view);
  // built once, so the button a person just pressed keeps its focus
  if(!nav.querySelector('.desk-tabs'))nav.innerHTML='<a class="desk-brand" href="/lyfe/"><img src="/lyfe/lyfe.svg?v=18" alt="" width="30" height="30">Lyfe</a><div class="desk-tabs">'+
    deskTabs.map(([id,label,glyph])=>id==='people'?`<a href="/lyfe/people.html" data-tab="people">${deskIcon(glyph)}<span>${label}</span></a>`
      :`<button type="button" data-action="nav" data-view="${id}" data-tab="${id}">${glyph?deskIcon(glyph):deskMark}<span>${label}</span></button>`).join('')+'</div>';
  nav.querySelectorAll('[data-tab]').forEach(b=>{if(b.dataset.tab===current)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  document.title=(deskTabs.find(t=>t[0]===current)?.[1]||'Today')+' | '+(current==='sol'?'Lyfe':'Lyfe by Sonne Systems');
  document.body.classList.toggle('in-chat',current==='sol');
}

/* ---- the add field: one line for tasks, events, notes and follow-ups ---- */
const capture={kind:'',plain:false,pick:0};
function dateOrder(){
  const set=state.data.settings.dateOrder;
  if(set==='dmy'||set==='mdy')return set;
  return /^en-US/i.test(navigator.language||'')&&/^America\/|Honolulu$/.test(deskZone)?'mdy':'dmy';
}
/* the day a new item belongs to when the words name none */
function captureDay(){return state.view==='today'?todayStr():state.view==='calendar'?calendarDay():null}
function readCapture(){
  let text=(document.getElementById('capture-input')?.value||'').trim();
  let kind=capture.kind;
  const note=/^note\s*:\s*/i.exec(text),follow=/^(?:follow[- ]?up|check in|catch up)\s+with\s+/i.exec(text);
  if(!kind)kind=note?'note':follow?'person':'';
  if(kind==='note')return {kind,title:note?text.slice(note[0].length):text,due:null,time:'',end:'',repeat:null,choices:[],text};
  const said=follow&&kind==='person'?text.slice(follow[0].length):text;
  const r=capture.plain?{title:said,due:null,time:'',end:'',repeat:null,choices:[],understood:false}:LyfeWhen.parse(said,{order:dateOrder()});
  const choice=r.choices[capture.pick];
  if(choice&&capture.pick){r.due=choice.due;if(choice.kind==='time')r.time=choice.time;r.past=r.due<todayStr()}
  if(r.remind&&!r.time){r.due=r.due||todayStr();const h=new Date().getHours()+1;r.time=r.due>todayStr()||h<9?'09:00':h<24?String(h).padStart(2,'0')+':00':'23:59'}
  r.usual=!r.due&&!capture.plain&&!r.bad;
  if(r.usual)r.due=captureDay()||(kind==='person'?addDaysISO(todayStr(),1):kind==='event'?todayStr():null);
  if(kind==='person'){
    const m=/^(.+?)(?:\s+(?:about|regarding|re)\s+|\s*:\s*)(.+)$/i.exec(r.title);
    r.name=(m?m[1]:r.title).slice(0,120);r.about=m?m[2]:'';
    if(!r.due)r.due=addDaysISO(todayStr(),1);
  }
  return Object.assign(r,{kind:kind||(r.end?'event':'task'),text});
}
function drawCapture(){
  const form=document.getElementById('capture');
  if(!form)return;
  const typed=form.elements.what.value.trim(),out=document.getElementById('capture-read');
  if(!typed){capture.plain=false;capture.pick=0}
  const r=typed?readCapture():null,kind=r?r.kind:capture.kind||'task';
  form.classList.toggle('has-text',!!typed);
  form.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===kind)));
  if(!r||kind==='note'){out.innerHTML='';return}
  const when=LyfeWhen.describe(r),bits=[];
  if(when)bits.push(`<button type="button" class="chip${r.past?' warn':''}" data-capture="plain" aria-label="Remove ${esc(when)}">${r.repeat?deskIcon('repeat'):r.remind?deskIcon('bell'):deskIcon('calendar')}${esc(when)}<i aria-hidden="true">✕</i></button>`);
  else if(capture.plain)bits.push('<button type="button" class="chip quiet" data-capture="read">Read the date again</button>');
  r.choices.forEach((c,i)=>{if(i!==capture.pick)bits.push(`<button type="button" class="chip quiet" data-capture="pick" data-i="${i}">or ${esc(c.kind==='time'?LyfeWhen.timeLabel(c.time):LyfeWhen.dateLabel(c.due,todayStr()))}</button>`)});
  if(r.past)bits.push('<span class="cap-note">That has already passed</span>');
  if(r.bad)bits.push(`<span class="cap-note">${esc(r.bad)} is not a real date, so no date is set</span>`);
  if(kind!=='person')bits.push('<button type="button" class="chip quiet" data-capture="more">More options</button>');
  out.innerHTML=bits.join('');
}
function clearCapture(){
  const input=document.getElementById('capture-input');
  if(input)input.value='';
  Object.assign(capture,{kind:'',plain:false,pick:0});
  drawCapture();
}
function captureFields(r){
  const t={title:(r.title||'').slice(0,200),due:r.due||null,dueTime:r.time||'',area:'Personal',priority:'Medium',important:!!(r.remind&&r.time&&!r.past),projectId:null,notes:''};
  if(r.kind==='event'){t.kind='event';if(r.end)t.endTime=r.end}
  else if(r.end)t.endTime=r.end;
  if(r.repeat&&r.due)t.repeat=settleRepeat(r.repeat,r.due);
  return t;
}
/* "monthly" from the 24th means the 24th, even after the task has been moved */
function settleRepeat(rule,due){
  const out=Object.assign({},rule),day=Number(due.slice(8));
  if(out.unit==='week'&&!(out.days&&out.days.length))out.days=[LyfeWhen.weekday(due)];
  if((out.unit==='month'&&!out.nth||out.unit==='year')&&!out.date)out.date=day;
  return out;
}
function addCaptured(){
  const r=readCapture(),input=document.getElementById('capture-input');
  if(!r.text)return input.focus();
  if(r.kind==='person'?!r.name:!r.title.trim()&&r.kind!=='note'||r.kind==='note'&&!r.title){
    document.getElementById('capture-read').insertAdjacentHTML('afterbegin',`<span class="cap-note" role="alert">Add ${r.kind==='person'?'a name':'a few words about what it is'}</span>`);
    return input.focus();
  }
  const when=LyfeWhen.describe({due:r.due,time:r.time,repeat:r.repeat}).replace(/^(?:To|Ev|Ye)/,s=>s.toLowerCase());
  const tail=!r.due?'':(/^(?:every|from|today|tomorrow|yesterday)/.test(when)?', ':' for ')+when;
  if(r.kind==='note'){
    const long=r.title.length>120,now=Date.now(),n={id:uid(),title:long?r.title.slice(0,60).trim():r.title,body:long?r.title:'',pinned:false,createdAt:now,updatedAt:now};
    act('Note saved',['notes'],()=>state.data.notes.unshift(n),{action:'open-note',id:n.id,label:'Open'});
  }else if(r.kind==='person'){
    keepPeople('Follow up with '+r.name+tail,list=>{
      const known=list.find(p=>p.name.trim().toLowerCase()===r.name.trim().toLowerCase());
      if(known){known.date=r.due;if(r.about)known.note=[known.note,r.about].filter(Boolean).join('\n').slice(0,4000)}
      else list.push({name:r.name,email:'',project:'',note:r.about||'',date:r.due,id:uid()});
    });
  }else{
    const t=Object.assign(captureFields(r),{id:uid(),status:'open',createdAt:Date.now(),completedAt:null,alarmAck:false});
    act((r.kind==='event'?'Event added':'Added')+tail,['tasks'],()=>{state.data.tasks.push(t);if(t.due===todayStr()&&dayPlan().now.length>12)state.showAll='now'},{action:'edit-task',id:t.id,label:'Edit'});
    checkAlarms();
  }
  clearCapture();
  input.focus();
}
function focusCapture(text){
  const input=document.getElementById('capture-input');
  if(!input)return taskModal(null);
  if(text!=null)input.value=text;
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  drawCapture();
}

document.addEventListener('mousedown',e=>{if(e.target.closest?.('.cap-panel'))e.preventDefault()});
/* ---- people and follow-ups (kept by people.html in the same browser) ---- */
function peopleList(){const book=readKey(contactKey());return book&&Array.isArray(book.people)?book.people.filter(p=>p&&typeof p.name==='string'):[]}
function changePeople(change){
  const book=readKey(contactKey())||{};
  if(!Array.isArray(book.people))book.people=[];
  change(book.people);
  localStorage.setItem(contactKey(),JSON.stringify(book));
}
function keepPeople(message,change){
  const before=JSON.stringify(peopleList());
  try{changePeople(change)}catch(e){toast('Could not save. This browser may be out of space.');return}
  const after=JSON.stringify(peopleList());
  pushUndo(()=>{
    const was=new Map(JSON.parse(before).map(p=>[p.id,p])),now=new Map(JSON.parse(after).map(p=>[p.id,p]));
    changePeople(list=>{
      for(let i=list.length-1;i>=0;i--)if(now.has(list[i].id)&&!was.has(list[i].id))list.splice(i,1);
      was.forEach((p,id)=>{if(JSON.stringify(p)===JSON.stringify(now.get(id)))return;const i=list.findIndex(x=>x.id===id);if(i<0)list.push(p);else list[i]=p});
    });
  });
  render();toast(message,{undo:true});
}

/* ---- the plan: overdue, now, next, later ---- */
const isEvent=t=>t.kind==='event';
function byPlan(group){
  return (a,b)=>{
    const x=a.rankIn===group?a.rank:null,y=b.rankIn===group?b.rank:null;
    if(x!=null||y!=null)return x==null?1:y==null?-1:x-y;
    return (a.due||'9').localeCompare(b.due||'9')||(a.dueTime||'99').localeCompare(b.dueTime||'99')||(PRIO_W[a.priority]??1)-(PRIO_W[b.priority]??1)||(a.createdAt||0)-(b.createdAt||0);
  };
}
function clockNow(){const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')}
function dayPlan(){
  const today=todayStr(),week=addDaysISO(today,7),clockText=clockNow(),p={overdue:[],now:[],next:[],later:[],someday:[],done:[],people:peopleList().filter(x=>realDate(x.date))};
  for(const t of state.data.tasks){
    if(t.status==='done'){if(t.completedAt&&isoOf(new Date(t.completedAt))===today)p.done.push(t);continue}
    if(isEvent(t)&&(!t.due||t.due<today||t.due===today&&(t.endTime||t.dueTime)&&(t.endTime||t.dueTime)<clockText))continue;
    (!t.due?p.someday:t.due<today?p.overdue:t.due===today?p.now:t.due<=week?p.next:p.later).push(t);
  }
  p.overdue.sort(byPlan('overdue'));p.now.sort(byPlan(today));p.next.sort(byPlan('next'));p.later.sort(byPlan('later'));p.someday.sort(byPlan('someday'));
  p.done.sort((a,b)=>b.completedAt-a.completedAt);
  p.people.sort((a,b)=>a.date.localeCompare(b.date)||a.name.localeCompare(b.name));
  return p;
}
function personRow(p,showDate){
  const today=todayStr();
  return `<li class="task person" data-person="${esc(p.id)}"><button class="check" type="button" data-action="person-done" data-id="${esc(p.id)}" aria-label="Mark follow-up with ${esc(p.name)} as done"></button>
    <a class="task-main" href="/lyfe/people.html#notifications"><span class="task-title">Follow up with ${esc(p.name)}</span>
    <span class="task-meta">${showDate||p.date<today?`<b class="${p.date<today?'late':''}">${esc(LyfeWhen.dateLabel(p.date,today))}</b>`:''}<span>${deskIcon('people')}${esc(p.project||'Follow-up')}</span>${p.note?`<span class="task-note">${esc(snippet(p.note))}</span>`:''}</span></a>
    <span class="row-actions"><button class="icon-btn" type="button" data-action="person-snooze" data-id="${esc(p.id)}" aria-haspopup="menu" aria-label="Move follow-up with ${esc(p.name)}" title="Move">${deskIcon('snooze')}</button></span></li>`;
}
function planSection(id,title,rows,extra){
  return `<section class="plan-section" id="plan-${id}" aria-labelledby="plan-${id}-h"><div class="plan-head"><h2 id="plan-${id}-h">${title}</h2>${extra||''}</div>${rows}</section>`;
}
function deskWeek(){
  const today=todayStr(),monday=addDaysISO(today,-((parseISO(today).getDay()+6)%7)),marks=daysWithWork(monday,addDaysISO(monday,6));
  return `<div class="desk-dates" role="group" aria-label="This week">${Array.from({length:7},(_,i)=>{
    const key=addDaysISO(monday,i),d=parseISO(key),n=(marks.get(key)||[]).length;
    return `<button type="button" data-desk="day" data-day="${key}" class="${key===today?'is-today':''}" aria-label="${esc(fmtLongISO(key))}, ${n?n+' planned':'nothing planned'}"><small>${WDAYS[d.getDay()].slice(0,3)}</small><span>${d.getDate()}</span>${n?'<i></i>':''}</button>`;
  }).join('')}</div>`;
}
function deskToday(){
  const p=dayPlan(),today=todayStr(),d=state.data,hour=new Date().getHours(),name=(d.settings.name||'').trim().split(/\s+/)[0];
  const late=p.people.filter(x=>x.date<today),due=p.people.filter(x=>x.date===today),soon=p.people.filter(x=>x.date>today&&x.date<=addDaysISO(today,7));
  const fresh=!workCount(d)&&!p.people.length;
  // long lists are cut short until asked for, so Today stays quick with years of work in it
  const cut=(id,items,row)=>{const all=state.showAll===id,shown=all?items:items.slice(0,12);return {rows:shown.map(row).join(''),more:shown.length<items.length?`<button type="button" class="quiet-btn" data-desk="show-all" data-id="${id}">Show ${items.length-shown.length} more</button>`:''}};
  const list=(rows,group,label)=>`<ul class="task-list" data-group="${group}" aria-label="${label}">${rows}</ul>`;
  const pLate=cut('overdue',[...p.overdue.map(t=>()=>taskRow(t,{grip:p.overdue.length>1&&p.overdue.length<=12})),...late.map(x=>()=>personRow(x,true))],f=>f());
  const pNow=cut('now',[...p.now.map(t=>()=>taskRow(t,{hideDue:true,grip:p.now.length>1&&p.now.length<=60})),...due.map(x=>()=>personRow(x))],f=>f());
  const pNext=cut('next',[...p.next.map(t=>[t.due,t.dueTime||'99',()=>taskRow(t)]),...soon.map(x=>[x.date,'99',()=>personRow(x,true)])].sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1])),x=>x[2]());
  const nNow=p.now.length+due.length,nLate=p.overdue.length+late.length,later=p.later.length+p.someday.length;
  const sum=fresh?'':nLate||nNow?[nNow?nNow+' for today':'',nLate?nLate+' overdue':''].filter(Boolean).join(', '):p.done.length?'Everything for today is done':'Nothing is due today';
  const head=`<header class="day-art"><div><p>${esc(fmtLongISO(today).replace(/ \d{4}$/,''))}</p><h1>${hour<12?'Good morning':hour<18?'Good afternoon':'Good evening'}${name?', '+esc(name):''}</h1>${sum?`<p class="day-sum">${sum}</p>`:''}</div></header>`;
  if(fresh)return `<div class="desk-day">${head}<section class="welcome" aria-labelledby="welcome-h"><h2 id="welcome-h">Write down one thing you need to do</h2>
    <p>Type it in the box above and press Enter. Say when in your own words and Lyfe sets the date. Tasks, events, notes and follow-ups all go in the same box.</p>
    <p class="try">Try one:</p><div class="try-list">${['Call mum tomorrow 6pm','Team meeting every Monday 9am','Follow up with Priya on Friday'].map(t=>`<button type="button" class="chip" data-desk="try" data-text="${t}">${t}</button>`).join('')}</div>
    <p class="desk-hint">No account needed. Your work is saved in this browser, on this device. You can sign in later to use it on your other devices.</p></section></div>`;
  const notes=[...d.notes].sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.updatedAt-a.updatedAt).slice(0,3);
  const laterOpen=state.laterOpen==null?later<=5:state.laterOpen;
  return `<div class="desk-day">${head}<div class="desk-columns"><div>
  ${nLate?planSection('overdue','Overdue',list(pLate.rows,'overdue','Overdue')+pLate.more,p.overdue.length>1?'<button type="button" class="quiet-btn" data-desk="all-today">Move all to today</button>':''):''}
  ${planSection('now','Today',nNow?list(pNow.rows,today,'Today')+pNow.more:`<p class="desk-hint">${p.done.length?'Done for today.':'Nothing is due today.'}</p>`)}
  ${p.next.length||soon.length?planSection('next','Next 7 days',list(pNext.rows,'next','Next 7 days')+pNext.more):''}
  ${later?`<section class="plan-section" id="plan-later"><details class="plan-later" ${laterOpen?'open':''}><summary><h2>Later</h2><span class="g-count">${later}</span></summary>
    ${laterOpen&&p.later.length?list(p.later.slice(0,20).map(t=>taskRow(t)).join(''),'later','Later'):''}
    ${laterOpen&&p.someday.length?`<h3 class="group-h">No date</h3>${list(p.someday.slice(0,20).map(t=>taskRow(t,{grip:p.someday.length>1})).join(''),'someday','No date')}`:''}
    ${p.later.length>20||p.someday.length>20?'<button type="button" class="quiet-btn" data-action="nav" data-view="tasks">See all in Tasks</button>':''}</details></section>`:''}
  ${p.done.length?`<details class="done-details" id="done-details" ${state.doneOpen?'open':''}><summary>Done today, ${p.done.length}</summary><ul class="task-list">${state.doneOpen?p.done.slice(0,30).map(t=>taskRow(t)).join(''):''}</ul></details>`:''}
  </div><aside aria-label="This week and notes"><section><div class="desk-row"><h2>${MONTHS[parseISO(today).getMonth()]}</h2><button type="button" data-action="nav" data-view="calendar">Calendar</button></div>${deskWeek()}</section>
  ${notes.length?`<section><div class="desk-row"><h2>Recent notes</h2><button type="button" data-action="nav" data-view="notes">All notes</button></div>${notes.map(n=>`<button type="button" class="desk-entry" data-action="open-note" data-id="${esc(n.id)}"><strong>${esc(n.title||snippet(n.body)||'Untitled')}</strong><small>${esc(timeAgo(n.updatedAt||n.createdAt))}</small></button>`).join('')}</section>`:''}
  ${window.LyfeCloud?.gmailToken?gmailRailHtml():''}${backupNote()}</aside></div></div>`;
}
/* one quiet line for guests whose only copy is this browser */
function backupNote(){
  const s=state.data.settings,n=workCount(state.data);
  if(CLOUD_MODE||n<10||Date.now()-Math.max(s.lastBackup||0,s.backupLater||0)<30*864e5)return '';
  return `<section class="keep-safe"><h2>Keep a copy</h2><p class="desk-hint">These ${n} items are only in this browser. If its site data is cleared, they are gone.</p><div class="desk-actions"><button type="button" class="btn btn-sm" data-action="export">Download a backup</button><button type="button" class="quiet-btn" data-desk="backup-later">Not now</button></div></section>`;
}

/* ---- calendar ---- */
function calendarDay(){return state.calDay||todayStr()}
/* everything with a date between two days, repeats included */
function daysWithWork(from,to){
  const map=new Map(),put=(day,item)=>{if(day>=from&&day<=to){if(!map.has(day))map.set(day,[]);map.get(day).push(item)}};
  for(const t of state.data.tasks){
    if(!t.due)continue;
    if(t.status!=='done'||t.due>=from)put(t.due,{task:t});
    if(t.repeat&&t.status!=='done'){
      const start=t.repeatFrom||t.due;let next=LyfeWhen.nextDate(t.repeat,start,t.due>from?t.due:addDaysISO(from,-1));
      for(let i=0;next&&next<=to&&i<62;i++){if(next>t.due)put(next,{task:t,ahead:true});next=LyfeWhen.nextDate(t.repeat,start,next)}
    }
  }
  for(const p of peopleList())if(realDate(p.date))put(p.date,{person:p});
  for(const p of state.data.projects)if(p.targetDate&&p.status!=='completed')put(p.targetDate,{mark:p.name,view:'projects',label:'Project target'});
  for(const g of state.data.goals)if(g.horizon&&g.status!=='achieved')put(g.horizon,{mark:g.title,view:'goals',label:'Goal date'});
  const order=x=>x.task?(x.task.status==='done'?'2':'1')+(x.task.dueTime||'99'):x.person?'3':'4';
  map.forEach(list=>list.sort((a,b)=>order(a).localeCompare(order(b))));
  return map;
}
function showDay(day){
  state.calDay=day;state.calMonth=day.slice(0,7);
  if(state.view==='calendar')render();else setView('calendar');
}
function viewCalendar(){
  const day=calendarDay(),today=todayStr(),month=state.calMonth||day.slice(0,7),first=month+'-01';
  const start=addDaysISO(first,-((parseISO(first).getDay()+6)%7)),last=LyfeWhen.plusDays(LyfeWhen.plusMonths(first,1),-1);
  const weeks=Math.ceil((LyfeWhen.gap(start,last)+1)/7),map=daysWithWork(start,addDaysISO(start,weeks*7-1));
  const cells=Array.from({length:weeks*7},(_,i)=>{
    const key=addDaysISO(start,i),items=map.get(key)||[],open=items.filter(x=>!(x.task&&x.task.status==='done'));
    return `<button type="button" class="cal-day${key.slice(0,7)!==month?' other':''}${key===today?' is-today':''}" data-desk="day" data-day="${key}" aria-pressed="${key===day}" tabindex="${key===day||!day.startsWith(month)&&key===first?0:-1}" aria-label="${esc(fmtLongISO(key))}, ${open.length?open.length+' planned':'nothing planned'}">
      <b>${+key.slice(8)}</b>${items.slice(0,3).map(x=>`<span class="cal-item${x.task&&x.task.status==='done'?' done':''}${x.task&&isEvent(x.task)?' event':''}${x.person?' person':''}">${x.task&&x.task.dueTime?`<em>${esc(LyfeWhen.timeLabel(x.task.dueTime).replace(' ',''))}</em> `:''}${esc(x.task?x.task.title:x.person?x.person.name:x.mark)}</span>`).join('')}${items.length>3?`<span class="cal-more">${items.length-3} more</span>`:''}${open.length?`<i class="cal-dot" aria-hidden="true"></i>`:''}</button>`;
  }).join('');
  const items=map.get(day)||(day>=start&&day<addDaysISO(start,weeks*7)?[]:daysWithWork(day,day).get(day)||[]);
  return `<div class="page calendar"><header class="page-head"><div><h1>${MONTHS[+month.slice(5)-1]} ${month.slice(0,4)}</h1></div><div class="page-actions"><button type="button" class="btn btn-sm" data-desk="month" data-step="-1" aria-label="Previous month">‹</button><button type="button" class="btn btn-sm" data-desk="day" data-day="${today}">Today</button><button type="button" class="btn btn-sm" data-desk="month" data-step="1" aria-label="Next month">›</button></div></header>
  <div class="cal-wrap"><div class="cal"><div class="cal-week" aria-hidden="true">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>`<span>${x}</span>`).join('')}</div><div class="cal-grid" role="group" aria-label="Days">${cells}</div></div>
  <section class="cal-agenda" aria-live="polite"><h2>${esc(day===today?'Today':fmtLongISO(day).replace(/ \d{4}$/,''))}</h2>
  ${items.length?`<ul class="task-list">${items.map(x=>x.task?x.ahead?`<li class="task ahead"><span class="check-space">${deskIcon('repeat')}</span><button type="button" class="task-main" data-action="edit-task" data-id="${esc(x.task.id)}"><span class="task-title">${esc(x.task.title)}</span><span class="task-meta"><span>${esc([LyfeWhen.timeLabel(x.task.dueTime),LyfeWhen.repeatLabel(x.task.repeat)].filter(Boolean).join(' · '))}</span></span></button></li>`:taskRow(x.task,{hideDue:true}):x.person?personRow(x.person):`<li class="task ahead"><span class="check-space">${deskIcon('memory')}</span><button type="button" class="task-main" data-action="nav" data-view="${x.view}"><span class="task-title">${esc(x.mark)}</span><span class="task-meta"><span>${x.label}</span></span></button></li>`).join('')}</ul>`:'<p class="desk-hint">Nothing planned.</p>'}
  <button type="button" class="quiet-btn" data-desk="add-here">Add something for this day</button></section></div></div>`;
}

/* ---- moving things: a small menu, and reordering ---- */
let menuReturn=null;
function closeMenu(focusBack){
  const menu=document.getElementById('lyfe-menu');
  if(!menu)return;
  menu.remove();
  if(focusBack&&menuReturn&&menuReturn.isConnected)menuReturn.focus();
  menuReturn=null;
}
function openMenu(anchor,label,items){
  closeMenu();
  menuReturn=anchor;
  const menu=document.createElement('div');
  menu.id='lyfe-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label',label);
  items.forEach(([text,note,run])=>{
    const b=document.createElement('button');
    b.type='button';b.setAttribute('role','menuitem');b.tabIndex=-1;
    b.innerHTML=`<span>${esc(text)}</span>${note?`<small>${esc(note)}</small>`:''}`;
    b.onclick=()=>{closeMenu(true);run()};
    menu.append(b);
  });
  document.body.append(menu);
  const r=anchor.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';
  menu.style.top=(r.bottom+h+12<innerHeight?r.bottom+4:Math.max(8,r.top-h-4))+'px';
  menu.firstChild.focus();
  menu.onkeydown=e=>{
    const all=[...menu.children],i=all.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();all[(i+(e.key==='ArrowDown'?1:-1)+all.length)%all.length].focus()}
    else if(e.key==='Home'||e.key==='End'){e.preventDefault();all[e.key==='Home'?0:all.length-1].focus()}
    else if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();e.stopPropagation();closeMenu(true)}
  };
}
function moveOptions(due,time){
  const today=todayStr(),wd=parseISO(today).getDay(),out=[],day=iso=>LyfeWhen.dateLabel(iso,today);
  if(due!==today)out.push(['Today','',{due:today}]);
  if(new Date().getHours()<17&&!(due===today&&time==='18:00'))out.push(['This evening','6 pm',{due:today,dueTime:'18:00'}]);
  out.push(['Tomorrow',day(addDaysISO(today,1))==='Tomorrow'?WDAYS[(wd+1)%7]:'',{due:addDaysISO(today,1)}]);
  if(wd>0&&wd<5)out.push(['This weekend',day(addDaysISO(today,6-wd)),{due:addDaysISO(today,6-wd)}]);
  const monday=addDaysISO(today,7-(wd+6)%7);
  if(monday!==addDaysISO(today,1))out.push(['Next week',day(monday),{due:monday}]);
  return out;
}
function moveTask(t,change,label){
  act(label,['tasks'],()=>{
    if(t.repeat&&!t.repeatFrom)t.repeatFrom=t.due;
    Object.assign(t,change,{alarmAck:false,updatedAt:Date.now()});
    if(!t.due){t.dueTime='';delete t.repeat;delete t.repeatFrom}
    delete t.rank;delete t.rankIn;
  });
}
function snoozeMenu(anchor,t){
  const items=moveOptions(t.due,t.dueTime).map(([text,note,change])=>[text,note,()=>moveTask(t,change,'Moved to '+(text==='Next week'?note:text.toLowerCase()))]);
  if(t.due&&!t.repeat)items.push(['No date','',()=>moveTask(t,{due:null},'Date removed')]);
  items.push(['Pick a date','',()=>{taskModal(t);setTimeout(()=>document.querySelector('[data-form=task] [name=due]')?.focus(),30)}]);
  openMenu(anchor,'Move '+t.title,items);
}
function personMenu(anchor,p){
  openMenu(anchor,'Move follow-up with '+p.name,moveOptions(p.date).filter(o=>!o[2].dueTime).map(([text,note,change])=>[text,note,()=>keepPeople('Moved to '+(text==='Next week'?note:text.toLowerCase()),list=>{const x=list.find(q=>q.id===p.id);if(x)x.date=change.due})]));
}
/* put the items of one list in the given order */
function saveOrder(group,ids){
  const tasks=new Map(state.data.tasks.map(t=>[t.id,t]));
  ids.forEach((id,i)=>{const t=tasks.get(id);if(t&&(t.rank!==i||t.rankIn!==group)){t.rank=i;t.rankIn=group;t.updatedAt=Date.now()}});
}
function shiftTask(row,step){
  const list=row.closest('[data-group]');
  if(!list||!row.querySelector('.grip'))return;
  const ids=[...list.querySelectorAll('.task[data-id]')].map(r=>r.dataset.id),from=ids.indexOf(row.dataset.id),to=from+step;
  if(from<0||to<0||to>=ids.length)return;
  ids.splice(to,0,ids.splice(from,1)[0]);
  const id=row.dataset.id,part=document.activeElement?.closest('.grip')?'.grip':'.task-main';
  act('',['tasks'],()=>saveOrder(list.dataset.group,ids));
  document.querySelector(`[data-group] .task[data-id="${CSS.escape(id)}"] ${part}`)?.focus();
  say('Moved to place '+(to+1)+' of '+ids.length);
}
document.addEventListener('pointerdown',e=>{
  const grip=e.target.closest?.('.grip');
  if(!grip||e.button)return;
  const row=grip.closest('.task'),list=row.closest('[data-group]');
  e.preventDefault();
  row.classList.add('dragging');
  let moved=false;
  // moving the row drops pointer capture, so listen on the whole page
  const move=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    const rows=[...list.querySelectorAll('.task[data-id]')].filter(r=>r!==row);
    const before=rows.find(r=>{const b=r.getBoundingClientRect();return ev.clientY<b.top+b.height/2});
    if(before){if(row.nextElementSibling!==before){before.before(row);moved=true}}
    else if(rows.length&&row.previousElementSibling!==rows[rows.length-1]){rows[rows.length-1].after(row);moved=true}
  };
  const end=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerup',end);document.removeEventListener('pointercancel',end);
    row.classList.remove('dragging');
    if(moved&&ev.type==='pointerup'){const ids=[...list.querySelectorAll('.task[data-id]')].map(r=>r.dataset.id);act('Order saved',['tasks'],()=>saveOrder(list.dataset.group,ids))}
    else if(moved)render();
  };
  document.addEventListener('pointermove',move);document.addEventListener('pointerup',end);document.addEventListener('pointercancel',end);
});
/* spoken by screen readers, not shown */
function say(text){
  let el=document.getElementById('lyfe-say');
  if(!el){el=document.createElement('div');el.id='lyfe-say';el.setAttribute('role','status');el.className='sr-only';document.body.append(el)}
  el.textContent='';setTimeout(()=>{el.textContent=text},30);
}

function deskArt(){
  return '<div class="air-orbit"><img src="/assets/lyfe-aero.svg?v=14" alt=""><svg class="air" viewBox="0 0 320 134" fill="none" aria-hidden="true">'+Array.from({length:42},(_,i)=>{
    const a=i/41,offset=32*Math.sin(a*Math.PI),y=16+100*a;
    return `<path stroke="currentColor" stroke-width=".95" stroke-opacity="${.32+.65*Math.sin(a*Math.PI)}" d="M 24 74 C 30 ${146-y} 96 ${y-offset} 160 ${67-offset} S 273 ${y+13} 296 60 C 260 ${151-y} 231 ${133-y} 160 ${67+offset} S 52 ${y} 24 74 Z"/>`;
  }) .join('')+'</svg></div>';
}
/* Aero's files are fetched the first time it is opened, so Lyfe itself starts
   fast. /aero/ already has them in its page. Keep the ?v= numbers in step with
   aero/index.html and sw.js (tests/shell.test.js checks this). */
const aeroFiles=['aero.css?v=1','planner.js?v=1','promises.js?v=1','changes.js?v=1','engine.js?v=1','review.js?v=1'];
let aeroLoading=null;
function loadAero(){
  if(window.AeroReview||document.querySelector('script[src*="/aero/review.js"]:not([data-late])'))return Promise.resolve();
  return aeroLoading||=aeroFiles.reduce((before,file)=>before.then(()=>new Promise((done,fail)=>{
    const css=file.includes('.css'),el=document.createElement(css?'link':'script');
    if(css){el.rel='stylesheet';el.href='/aero/'+file}else{el.dataset.late='';el.src='/aero/'+file}
    el.onload=done;el.onerror=()=>{el.remove();fail(Error(file))};
    document.head.append(el);
  })),Promise.resolve()).catch(e=>{aeroLoading=null;throw e});
}
function deskChat(){
  loadAero().catch(()=>{const p=document.getElementById('aero-wait');if(p)p.innerHTML='Aero could not load. Check your connection. <button type="button" class="quiet-btn" data-action="nav" data-view="sol">Try again</button>'});
  return '<div class="desk-chat"><p id="aero-wait" class="desk-hint" role="status">Opening Aero</p></div>';
}
function deskPanel(title,body){
  openModal(modalHead(title)+body,'desk-panel');
}
function deskHistory(){
  const threads=state.data.threads||[];
  deskPanel('Chat history',threads.length?`<input aria-label="Search conversations" placeholder="Search conversations" id="chat-search" type="search">
    <div id="desk-results">${threads.map((chat,i)=>`<div class="desk-entry"><button data-desk="restore" data-index="${i}">${esc(chat.find(m=>m.role==='user')?.text?.slice(0,90)||'Conversation')}</button><button data-desk="forget" data-index="${i}" aria-label="Delete conversation">✕</button></div>`).join('')}</div>`:'<p>Start a new chat to save this conversation here.</p>');
  const input=document.getElementById('chat-search');
  if(input)input.oninput=()=>Array.from(document.getElementById('desk-results').children).forEach((row,i)=>{
    row.hidden=!threads[i].some(m=>String(m.text).toLowerCase().includes(input.value.toLowerCase().trim()));
  });
}
async function deskImport(file){
  if(!file)return;
  if(file.size>1500000)throw Error('Please choose a file under 1.5 MB.');
  const owner=ACTIVE_KEY;
  let records,choices=[];
  if(/\.json$/i.test(file.name)&&!Array.isArray(JSON.parse(await file.text()))){
    records=RexAero.prepareImport(await file.text(),file.name,uid).records;
  }else{
    const note=await RexAero.importAppFile(file);
    records=[{id:uid(),type:'note',title:note.title,body:note.text}];
    choices=RexAero.scheduleCandidates(note.text).filter(x=>realDate(x.date));
  }
  if(ACTIVE_KEY!==owner||!document.getElementById('desk-file'))return;
  deskPanel('Review import',`<p>Add ${records.length} item${records.length===1?'':'s'} to ${CLOUD_MODE?'your account':'this browser'}. Tasks and projects keep their links. Everything else becomes a note.</p>
    ${records.map(r=>`<div class="desk-entry">${esc(r.title)}<small>${r.type==='task'?'Task':r.type==='project'?'Project':'Note'}</small></div>`).join('')}
    ${choices.length?'<h3>Also create tasks</h3>'+choices.map((c,i)=>`<label class="desk-entry"><input type="checkbox" data-deadline="${i}">${esc(c.title)} · ${esc(c.date)}</label>`).join(''):''}
    <div class="modal-actions"><button type="button" class="btn" data-action="modal-close">Cancel</button><button id="desk-accept" type="button" class="btn btn-primary">Add to Lyfe</button></div>`);
  document.getElementById('desk-accept').onclick=()=>{
    if(ACTIVE_KEY!==owner)return closeModal();
    document.querySelectorAll('[data-deadline]:checked').forEach(el=>{
      const c=choices[el.dataset.deadline];
      records.push({id:uid(),type:'task',title:c.title,due:c.date});
    });
    const now=Date.now();
    act('',['tasks','projects','notes'],()=>{
    for(const r of records){
      const common={id:r.id,createdAt:now,updatedAt:now},done=r.status==='done';
      if(r.type==='task'){
        const timed=typeof r.due==='string'&&r.due.includes('T')&&Number.isFinite(Date.parse(r.due))?new Date(r.due):null;
        state.data.tasks.push({...common,title:r.title,due:timed?isoOf(timed):realDate(r.due),dueTime:timed?timed.toTimeString().slice(0,5):'',important:false,projectId:r.projectId||null,notes:r.body||'',status:done?'done':'open',area:'Personal',priority:'Medium',completedAt:done?now:null});
      }else if(r.type==='project')state.data.projects.push({...common,name:r.title,description:r.body,area:'Work',status:done?'completed':'active',progress:done?100:0,targetDate:null});
      else state.data.notes.unshift({...common,title:r.title,body:r.body||'',tags:r.tags||[],pinned:false});
    }
    });
    closeModal();render();toast(records.length===1?'Added to Lyfe':records.length+' items added to Lyfe',{undo:true});
  };
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-desk]');
  if(!b)return;
  const d=state.data,index=Number(b.dataset.index);
  switch(b.dataset.desk){
    case 'day':showDay(b.dataset.day);break;
    case 'show-all':state.showAll=b.dataset.id;render();break;
    case 'month':{const m=(state.calMonth||calendarDay().slice(0,7))+'-01';state.calMonth=LyfeWhen.plusMonths(m,Number(b.dataset.step)).slice(0,7);render();break}
    case 'add-here':focusCapture();break;
    case 'try':focusCapture(b.dataset.text);break;
    case 'backup-later':d.settings.backupLater=Date.now();save();render();break;
    case 'all-today':{const today=todayStr(),late=dayPlan().overdue;act(late.length+' tasks moved to today',['tasks'],()=>late.forEach(t=>{if(t.repeat&&!t.repeatFrom)t.repeatFrom=t.due;t.due=today;t.alarmAck=true;t.updatedAt=Date.now();delete t.rank;delete t.rankIn}));break}
    case 'threads':deskHistory();break;
    case 'fresh':case 'restore':{
      if(deskWaiting)return toast('Wait for the current reply.');
      const input=document.getElementById('sol-input');
      if(input?.value.trim())return toast('Send or clear the draft before switching chats.');
      const threads=d.threads||=[];
      const next=Number.isInteger(index)?threads.splice(index,1)[0]:[];
      if(d.chat.length)threads.unshift(d.chat);
      d.chat=next||[];
      if(!save(false,true))toast('This change is not saved yet');
      closeModal();render();break;
    }
    case 'forget':
      confirmDialog('The conversation is removed for good.',()=>{state.data.threads.splice(index,1);save(false,true);deskHistory()},'Delete','Delete this conversation?');break;
    case 'memory':{
      const memories=AeroCore.normalize(d.aero).memories;
      deskPanel('Memory',`<p>What Aero remembers. Remove anything you do not want it to use.</p><button type="button" class="btn btn-sm" data-action="aero-teach">Add a memory</button>${memories.map(m=>`<div class="desk-entry">${esc(m.claim)}<button type="button" class="quiet-btn" data-action="aero-forget" data-id="${esc(m.id)}" aria-label="Forget: ${esc(m.claim.slice(0,60))}">Forget</button></div>`).join('')||'<p>Nothing yet.</p>'}`);break;
    }
    case 'options':settingsModal('aero');break;
    case 'import':
      deskPanel('Bring in a file','<p>Choose a text or Markdown note, a saved email, a Slack day file or an Aero export. You will see what is in it before anything is added.</p><input id="desk-file" aria-label="Choose file" type="file" accept=".json,.md,.eml,.txt">');
      document.getElementById('desk-file').onchange=e=>deskImport(e.target.files[0]).catch(err=>toast(err.message));break;
    case 'dictate':{
      const input=document.getElementById('sol-input');
      if(b.recorder){b.recorder.stop();b.recorder=null;break}
      RexAero.startDictation({active:()=>input.isConnected,onState:msg=>{toast(msg);if(!msg.startsWith('Listening'))b.recorder=null},onText:words=>{input.value=(input.value+' '+words).trim().slice(0,2000);input.focus()}}).then(r=>b.recorder=r).catch(()=>toast('Dictation unavailable on this device.'));break;
    }
  }
});
document.addEventListener('keydown',e=>{
  if(e.target.id==='sol-input'&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&matchMedia('(pointer:fine)').matches){
    e.preventDefault();e.target.form.requestSubmit();
  }
});
