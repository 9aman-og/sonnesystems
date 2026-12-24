(() => {
  'use strict';
  const el = s => document.querySelector(s);
  const dialog = el('dialog');
  const form = el('form');
  const people = el('#people');
  const search = el('#query');
  const notice = el('#notice');
  let key, editing, snapshot, signedIn=false;
  const read = () => {
    const data=JSON.parse(localStorage.getItem(key)) || {};
    data.people=(Array.isArray(data.people)?data.people:[]).filter(p=>p&&typeof p.name==='string'&&p.name.trim());
    return data;
  };
  const node=(type,text,parent)=>{
    const item=document.createElement(type);
    item.textContent=text;
    parent.append(item);
    return item;
  };
  const pad=n=>String(n).padStart(2,'0');
  const dayOf=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  function render(){
    if(!key)return;
    const {people:list, profile}=read(),iso=dayOf(new Date());
    const urgent=location.hash==='#due',due=urgent||location.hash==='#notifications';
    const pending=list.filter(p=>p.date&&p.date<=iso).length;
    el('#summary').textContent=list.length?list.length+(list.length===1?' person':' people')+(pending?', '+pending+' to follow up now':''):'';
    el('#due').setAttribute('aria-current',String(urgent));
    const query=search.value.trim().toLowerCase();
    el('#profile').hidden=location.hash!=='#profile';
    el('#bio').textContent=[profile?.name,profile?.headline,profile?.city,profile?.bio].filter(Boolean).join(', ') || 'Nothing here yet.';
    el('#everyone').setAttribute('aria-current',String(!due));
    el('#notifications').setAttribute('aria-current',String(due&&!urgent));
    el('#export').hidden=!list.length;
    const results=list.filter(p=>(!due||p.date&&(!urgent||p.date<=iso))&&[p.name,p.project,p.note,p.email].join(' ').toLowerCase().includes(query));
    results.sort((a,b)=>due?a.date.localeCompare(b.date):a.name.localeCompare(b.name));
    people.replaceChildren();
    if(!results.length){
      const empty=node('li','',people);
      empty.className='empty';
      node('h2',query?'No matches':urgent?'Nobody to follow up now':due?'No follow-ups planned':'Nobody here yet',empty);
      node('p',query?'Try another name or word.':due?'Open a person and choose a date to follow up.':'Add someone you want to keep in touch with, a note about them, and a date to follow up.',empty);
    }
    for(const person of results){
      const line=node('li','',people);
      line.className='task';
      const initials=node('span',person.name.trim().split(/\s+/).slice(0,2).map(t=>t[0]||'').join('').toUpperCase(),line);
      initials.className='initials';
      initials.setAttribute('aria-hidden','true');
      const main=node('div','',line);
      main.className='task-main';
      node('h2',person.name,main).className='task-title';
      const meta=node('div','',main);
      meta.className='task-meta';
      if(person.date){
        const date=node('time',person.date===iso?'Follow up today':'Follow up '+new Date(person.date+'T00:00:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'}),meta);
        date.dateTime=person.date;
        if(person.date<=iso)date.className='late';
      }
      if(person.project)node('span',person.project,meta);
      if(person.email)node('a',person.email,meta).href='mailto:'+encodeURIComponent(person.email);
      if(person.note)node('p',person.note,main).className='task-note';
      const actions=node('div','',line);
      actions.className='row-actions';
      const act=(text,run)=>{const b=node('button',text,actions);b.type='button';b.className='quiet-btn';b.setAttribute('aria-label',text+': '+person.name);b.onclick=run};
      if(person.date)act('Done',()=>change('Follow-up with '+person.name+' done.',list=>{const p=list.find(c=>c.id===person.id);if(p)p.date=''}));
      const task=node('a','Make a task',actions);
      task.className='quiet-btn';
      task.href='/lyfe/?follow='+encodeURIComponent(person.id);
      act('Edit',()=>open(person));
    }
  }
  /* every change can be taken back */
  function change(message,run){
    try{
      const book=read(),before=JSON.stringify(book.people);
      run(book.people);
      save(book);
      say(message,()=>{const now=read();now.people=JSON.parse(before);save(now);say('Undone.')});
    }catch{say('Could not save. This browser may be out of space.')}
  }
  function say(message,undo){
    notice.textContent=message;
    if(!undo)return;
    const b=node('button','Undo',notice);
    b.type='button';b.className='quiet-btn';b.onclick=undo;
  }
  function open(person){
    editing=person?.id;
    snapshot=JSON.stringify(person);
    el('#editor-title').textContent=editing?'Edit person':'Add person';
    el('#delete').hidden=!editing;
    el('#error').textContent=notice.textContent='';
    form.reset();
    if(person)for(const field of form.querySelectorAll('[name]'))field.value=person[field.name]||'';
    dialog.showModal();
    form.elements.namedItem('name').focus();
  }
  function save(book){
    localStorage.setItem(key,JSON.stringify(book));
    render();
  }
  function commit(remove=false){
    try{
      const book=read();
      const current=book.people.find(p=>p.id===editing);
      if(editing&&JSON.stringify(current)!==snapshot){
        el('#error').textContent='This person was changed in another tab. Close this and open it again.';
        return;
      }
      const contact=Object.fromEntries(new FormData(form));
      contact.name=contact.name.trim();
      if(!remove&&!contact.name){el('#error').textContent='Enter a name.';return}
      search.value='';
      if(!contact.date&&location.hash==='#notifications')history.replaceState(null,'','#people');
      const id=editing;
      change(remove?current.name+' deleted.':'Saved.',list=>{
        const i=list.findIndex(p=>p.id===id);
        if(remove)list.splice(i,1);
        else if(i>=0)Object.assign(list[i],contact);
        else list.push({...contact,id:crypto.randomUUID()});
      });
      dialog.close();
    }catch{el('#error').textContent='Could not save. Check the storage available in this browser.'}
  }
  function download(name,data){
    const file=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);
    link.download=name+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  el('#export').onclick=()=>download('lyfe-people-'+dayOf(new Date()),read().people);
  el('#restore').onclick=()=>el('#restore-file').click();
  el('#restore-file').onchange=async e=>{
    const file=e.target.files[0];
    e.target.value='';
    if(!file||!key)return;
    try{
      if(file.size>2000000)throw Error();
      let rows=JSON.parse(await file.text());
      if(!Array.isArray(rows)&&Array.isArray(rows?.contacts))rows=rows.contacts; // a full Lyfe backup
      if(!Array.isArray(rows)||!rows.length||rows.length>1000)throw Error();
      const book=read(),seen=new Set(book.people.map(p=>JSON.stringify([p.name,p.email||'',p.project||'',p.note||'',p.date||''])));
      const fresh=[];
      for(const p of rows){
        const fields=['name','email','project','note','date'].map(k=>p[k]??'');
        if(!fields.every(f=>typeof f==='string'&&f.length<=4000)||!fields[0].trim()||fields[0].length>120||fields[4]&&!/^\d{4}-\d{2}-\d{2}$/.test(fields[4]))throw Error();
        const signature=JSON.stringify(fields);
        if(seen.has(signature))continue;
        seen.add(signature);
        const [name,email,project,note,date]=fields;
        fresh.push({name,email,project,note,date,id:crypto.randomUUID()});
      }
      if(!fresh.length){say('Everyone in that file is already here.');return}
      change(fresh.length+(fresh.length===1?' person':' people')+' added.',list=>list.push(...fresh));
    }catch{say('That file could not be read. Choose a people export or a Lyfe backup under 2 MB with up to 1,000 people. Nothing was changed.')}
  };
  el('#archive').onclick=async()=>{
    try{
      if(signedIn)await LyfeCloud.init();
      const data=signedIn?(await LyfeCloud.pullConnect())?.data:{
        core:JSON.parse(localStorage.getItem('lyfe.connect.preview.v1')),
        suite:JSON.parse(localStorage.getItem('lyfe.connect.suite.v1'))
      };
      if(!data){say('There is no old workspace here.');return}
      download('lyfe-old-connect-workspace',data);
    }catch{say('The old workspace could not be read. Check your connection.')}
  };
  el('#close').onclick=el('#cancel').onclick=()=>dialog.close();
  el('#delete').onclick=()=>commit(true);
  form.onsubmit=e=>{e.preventDefault();commit()};
  el('#new').onclick=()=>open();
  search.oninput=render;
  addEventListener('hashchange',render);
  addEventListener('storage',e=>{if(e.key===key)render()});
  addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  (async()=>{
    try {
      const host=window.LYFE_SUPABASE?.url;
      // the stored session names the account, so the right list opens offline too
      let session=null;
      try{session=JSON.parse(localStorage.getItem('sb-'+new URL(host).hostname.split('.')[0]+'-auth-token'))}catch{}
      const user=session?.user?.id;
      signedIn=!!user;
      key='lyfe.people.1.'+(user?'lyfe.cloud.'+user:'lyfe.v1');
      el('#archive').hidden=!signedIn&&!localStorage.getItem('lyfe.connect.preview.v1')&&!localStorage.getItem('lyfe.connect.suite.v1');
      render();
      el('#new').disabled=false;
    }catch{say('This browser could not open its storage. Check that site data is allowed.')}
  })();
})();
