(async function(){
 'use strict'
 const q=s=>document.querySelector(s), list=q('#timeline'), writer=q('#writer'),editor=q('#editor'),message=q('#message')
 if(['#due','#notifications','#plans','#people'].includes(location.hash)){location.replace('people.html'+location.hash);return}
 const stock=[
 ['orbit','Sonne Systems','The view from orbit','Watch the sunrise from our opening film. The first light picks out the coastlines as Earth turns.','video','/assets/sonne-home/rise.mp4','/about.html#credits','Film credits'],
 ['glasses','Aero','A closer look at the R02 frame','A design study of a glasses frame with a removable door on each temple. It has not been built or tested.','image','/assets/devices/glasses.webp','/devices/#glasses','See the design studies'],
 ['world','Sonne Research','When does a repair expire?','A cached repair passed fresh checks in 191 of 192 trials. A separate stress test asked what happens when the environment changes just after a check.','note','','/research/world-model/','Read the study'],
 ['ocean','Sonne Systems','Ocean','A study of light on open water.','video','/assets/sonne-home/sea.mp4','/','Explore the site'],
 ['knit','Aero','Beneath the knit','A design study that separates a beanie’s outer shell from the contact liner. It has not been built or tested.','image','/assets/devices/beanie.webp','/devices/#beanie','See the design studies']
 ].map(([id,name,title,body,kind,media,url,label])=>({id,name,title,body,kind,media,url,label,author:'@'+name.toLowerCase().replaceAll(' ','-'),headline:'Sonne Systems channel',official:true}))
 const enc=new TextEncoder(),bytes=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 const pack=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 const tag=async key=>'@'+pack(await crypto.subtle.digest('SHA-256',key)).slice(0,18)
 const alg={name:'ECDSA',namedCurve:'P-256'},signing={name:'ECDSA',hash:'SHA-256'}
 const base=location.origin+location.pathname
 let key,who='',me={},cloud=false,online=false,remote=[],incoming,signer
 let data={posts:[],saved:[],following:[],library:[]}
 function node(type,s,parent,cls){const el=document.createElement(type);if(s)el.textContent=s;if(cls)el.className=cls;parent.append(el);return el}
 function action(parent,label,handler,pressed){
   const b=node('button',label,parent);b.type='button'
   if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed))
   b.onclick=async()=>{b.disabled=true;try{await handler()}catch{message.textContent='Could not complete this action. Check your connection and available storage.'}finally{b.disabled=false}}
   return b
 }
 function storage(){
   const tx=indexedDB.open('lyfe-connect-keys',1)
   return new Promise((res,rej)=>{
     tx.onupgradeneeded=()=>tx.result.createObjectStore('signers')
     tx.onsuccess=()=>res(tx.result);tx.onerror=()=>rej(tx.error)
   })
 }
 async function getSigner(){
   const db=await storage(),next=await crypto.subtle.generateKey(alg,false,['sign','verify'])
   return new Promise((res,rej)=>{
     const tx=db.transaction('signers','readwrite'),table=tx.objectStore('signers'),read=table.get(key)
     read.onsuccess=()=>{if(!read.result)table.add(next,key)}
     tx.oncomplete=()=>{res(read.result||next);db.close()};tx.onabort=()=>rej(tx.error)
   })
 }
 function validUrl(s){
   try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&s.length<=360&&!/[\s\\]/.test(s)}catch{return false}
 }
 async function verify(wire){
   if(typeof wire!=='string'||wire.length>7200||!/^[\w-]+\.[\w-]+$/.test(wire))throw Error('Invalid link')
   const [s,sig]=wire.split('.'),raw=bytes(s),input=JSON.parse(new TextDecoder().decode(raw))
   const {pk,name,headline,title,body,kind,media,date}=input
   if(![pk,name,headline,title,body,kind,media].every(x=>typeof x==='string')||name.length>44||!name.trim()||headline.length>92||title.length>90||!title.trim()||!body.trim()||body.length>500||!['note','video','image','project'].includes(kind)||!Number.isSafeInteger(date)||date<1||date>8640000000000000||!/^B[\w-]{86}$/.test(pk)||(kind==='note'?media!=='':!validUrl(media)))throw Error('Invalid fields')
   const pub=bytes(pk),verifier=await crypto.subtle.importKey('raw',pub,alg,false,['verify'])
   if(!await crypto.subtle.verify(signing,verifier,bytes(sig),raw))throw Error('Invalid signature')
   return {name,headline,title,body,kind,media,date,wire,id:pack(await crypto.subtle.digest('SHA-256',raw)),author:await tag(pub)}
 }
 const persist=()=>{localStorage.setItem(key,JSON.stringify({...data,me}));render()}
 const feed=()=>[...new Map([incoming,...data.posts,...remote,...data.library,...stock].filter(Boolean).map(p=>[p.id,p])).values()]
 function toggle(group,value,p){
   if(data[group].includes(value))data[group]=data[group].filter(v=>v!==value)
   else data[group].push(value)
   if(p?.wire&&!data.posts.some(t=>t.id===p.id)){
     data.library=data.library.filter(t=>t.id!==p.id)
     if(data[group].includes(value)||data.saved.includes(p.id)||data.following.includes(p.author))data.library.unshift(p)
   }
   persist()
 }
 function share(p){
   q('#share textarea').value=base+(p.wire?'#read='+p.wire:'#post='+p.id)
   q('#share').showModal()
 }
 function render(){
   const mode=location.hash.slice(1)||'explore',term=q('[type=search]').value.trim().toLowerCase()

   const titles={explore:'Explore',films:'Films',following:'Following',profile:'My profile',saved:'Saved'}
   const author=mode.startsWith('id=')?mode.slice(3):mode==='profile'?who:''
   const h=q('#author');h.replaceChildren();list.replaceChildren()
   q('h1').textContent=titles[mode]||(author?'Profile':'Post')
   document.querySelectorAll('nav a').forEach(a=>{if(a.hash==='#'+mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})
   const all=feed()
   if(author){
     const person=author===who?me:all.find(t=>t.author===author)
     if(person){
       node('h2',person.name||'Create your profile',h)
       node('p',[author,person.headline].filter(Boolean).join(' · '),h)
       if(author===who)action(h,'Edit profile',edit)
     }
   }
   let shown=all.filter(p=>(!author||p.author===author)&&(mode!=='films'||p.kind==='video')&&(mode!=='following'||data.following.includes(p.author))&&(mode!=='saved'||data.saved.includes(p.id))&&(!mode.startsWith('post=')||p.id===mode.slice(5))&&(!mode.startsWith('read=')||p.id===incoming?.id)&&[p.author,p.name,p.headline,p.title,p.body].join(' ').toLowerCase().includes(term))
   if(!shown.length)node('p',term?'No matches. Try a different search.':mode==='following'?'Follow a profile from Explore to see its work here.':mode==='saved'?'Save a post from Explore to return to it later.':mode==='profile'?'Create your first post to start your profile.':'This post is unavailable.',list)
   for(const p of shown){
     const article=node('article','',list),by=node('div','',article,'byline')
     if(p.official){const im=node('img','',by);im.alt='';im.src=p.name==='Aero'?'/assets/lyfe-aero.svg?v=14':'/assets/SonneSystemsCompanyLogo.svg'}
     else node('strong',p.name[0].toUpperCase(),by,'avatar')
     const user=node('div','',by)
     node('a',p.name,user).href='#id='+p.author
     node('span',p.author+(p.official?' · Official':' · Signed'),user)
     if(p.author!==who&&key){const follows=data.following.includes(p.author);action(by,follows?'Following':'Follow',()=>toggle('following',p.author,p),follows)}
     node('h3',p.title,article);node('p',p.body,article)
     if(p.official&&p.kind==='video'){const v=node('video','',article);v.src=p.media;v.controls=true;v.preload='none';v.playsInline=true;v.poster=p.media.replace(/(rise|sea)\.mp4$/,p.id==='orbit'?'orbit.webp':'sea.webp');v.setAttribute('aria-label',p.title)}
     if(p.official&&p.kind==='image'){const img=node('img','',article);img.alt=p.title;img.loading='lazy';img.src=p.media}
     if(p.official)node('a',p.label+' ↗',article,'attachment').href=p.url
     else if(p.media){const a=node('a','Open '+p.kind+' on '+new URL(p.media).hostname+' ↗',article,'attachment');a.href=p.media;a.target='_blank';a.rel='noreferrer noopener nofollow ugc'}
     const own=data.posts.some(t=>t.id===p.id),published=remote.find(t=>t.id===p.id)
     if(!p.official)node('p',new Date(p.date).toLocaleDateString()+' · '+(published?'Public post':own?'On this device':'Shared copy'),article)
     const bar=node('div','',article,'actions'),saved=data.saved.includes(p.id)
     if(key)action(bar,saved?'Saved':'Save',()=>toggle('saved',p.id,p),saved)
     action(bar,'Share',()=>share(p))
     if(own&&!published&&online&&cloud)action(bar,'Publish',async()=>{
       if(!confirm('Publish this signed post, name, ID and headline to the public feed?'))return
       const r=await LyfeCloud.postPublic(p.wire);if(r.error)throw r.error;await sync()
     })
     if(published?.mine)action(bar,'Unpublish',async()=>{
       if(!confirm('Remove this post from the public feed? Shared copies will remain.'))return
       const r=await LyfeCloud.takeDown(published.row);if(r.error)throw r.error;await sync()
     })
     if(own)action(bar,'Remove local copy',()=>{
       if(!confirm('Remove this local copy? Public and shared copies remain available.'))return
       data.posts=data.posts.filter(t=>t.id!==p.id);data.saved=data.saved.filter(id=>id!==p.id);data.library=data.library.filter(t=>t.id!==p.id);persist()
     })
   }
   const info=q('#identity');info.replaceChildren()
   node('strong',me.name||'Set up your profile',info)
   node('p',who||'Read-only mode',info)
 }
 async function sync(){
   const response=await LyfeCloud.publicPosts()
   if(response.error)throw response.error
   const results=await Promise.allSettled(response.data.map(async row=>({...await verify(row.wire),row:row.id,mine:row.mine})))
   remote=results.filter(t=>t.status==='fulfilled').map(t=>t.value)
   online=true;render()
   q('#scope').textContent='Public feed enabled. Your follows and saves stay on this device.'
 }
 async function route(){
   message.textContent='';incoming=null;q('[type=search]').value=''
   if(location.hash.startsWith('#read=')){
     const v=location.hash
     try{const post=await verify(v.slice(6));if(location.hash!==v)return;incoming=post;message.textContent='Signature checked. A Lyfe ID identifies a key, not a verified person.'}
     catch{message.textContent='Invalid or altered post. Nothing was imported.'}
   }
   render()
 }
 function edit(){
   editor.querySelector('[name=display]').value=me.name||''
   editor.querySelector('[name=headline]').value=me.headline||''
   editor.showModal()
 }
 for(const el of document.querySelectorAll('[data-cancel]'))el.onclick=()=>el.closest('dialog').close()
 q('#copy').onclick=async()=>{const field=q('#share textarea');field.select();try{await navigator.clipboard.writeText(field.value);q('#share').close();message.textContent='Share link copied.'}catch{field.focus();field.select()}}
 q('#edit').onclick=()=>{creating=false;edit()}
 let creating=false
 q('#compose').onclick=()=>{if(me.name)writer.showModal();else{creating=true;edit()}}
 editor.onclose=()=>{creating=false}
 editor.querySelector('form').onsubmit=e=>{
   e.preventDefault()
   const form=new FormData(e.target),name=form.get('display').trim()
   if(!name)return
   me={name,headline:form.get('headline').trim()}
   try{persist();editor.close();if(creating)writer.showModal()}catch{alert('Profile could not be saved. Check browser storage.')}
 }
 const media=writer.querySelector('[name=url]'),kind=writer.querySelector('select')
 kind.onchange=()=>{media.parentElement.hidden=media.disabled=kind.value==='note';media.required=!media.disabled};kind.onchange()
 writer.querySelector('form').onsubmit=async e=>{
   e.preventDefault();const form=e.target,values=new FormData(form),b=form.querySelector('.primary');b.disabled=true
   try{
     const record={pk:pack(await crypto.subtle.exportKey('raw',signer.publicKey)),...me,title:values.get('subject').trim(),body:values.get('body').trim(),kind:kind.value,media:values.get('url')?.trim()||'',date:Date.now()}
     const raw=enc.encode(JSON.stringify(record))
     const wire=pack(raw)+'.'+pack(await crypto.subtle.sign(signing,signer.privateKey,raw))
     const item=await verify(wire)
     data.posts.unshift(item)
     try{persist()}catch(e){data.posts.shift();throw e}
     form.reset();kind.onchange();writer.close();location.hash='profile';render()
   }catch{alert('Check your title, text and HTTPS address, and make sure storage is available.')}finally{b.disabled=false}
 }
 q('[type=search]').oninput=render
 addEventListener('hashchange',route)
 addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
 render()
 try{
   const host=window.LYFE_SUPABASE?.url,token=host?'sb-'+new URL(host).hostname.split('.')[0]+'-auth-token':''
   cloud=!!(token&&localStorage.getItem(token)&&await LyfeCloud.init()==='cloud')
   window.addEventListener('lyfe:authchange',event=>{
     if(!key)return
     const expected='lyfe.network.1.'+(event.detail.user?.id||'guest')
     if(expected!==key)location.reload()
   })
   key='lyfe.network.1.'+(cloud?LyfeCloud.user.id:'guest')
   addEventListener('storage',e=>{if(e.key===key||e.key===token||e.key===null)location.reload()})
   signer=await getSigner();who=await tag(await crypto.subtle.exportKey('raw',signer.publicKey))
   const saved=JSON.parse(localStorage.getItem(key)||'{}')
   if(typeof saved.me?.name==='string')me={name:saved.me.name,headline:String(saved.me.headline||'')}
   for(const k of ['following','saved'])if(Array.isArray(saved[k]))data[k]=saved[k].filter(v=>typeof v==='string')
   for(const k of ['posts','library'])if(Array.isArray(saved[k])){
     for(const p of saved[k])try{const item=await verify(p.wire);if(k==='library'||item.author===who)data[k].push(item)}catch{}
   }
   q('#edit').disabled=q('#compose').disabled=false
 }catch{key=null;q('#scope').textContent='Device storage or signing is unavailable. You can still explore.'}
 await route()
 if(window.LYFE_SUPABASE?.publicFeedEnabled)sync().catch(()=>{message.textContent='Network unavailable. Showing posts on this device.'})
 if('serviceWorker' in navigator)navigator.serviceWorker.register('/lyfe/sw.js?v=lyfe-12').catch(()=>{})
})();
