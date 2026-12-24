// Loaded in the head, so the new page is covered before its first paint.
// data-arrive-only: finish the change on this page, but leave its own links
// instant. Lyfe and Aero use it.
(() => {
  const root=document.documentElement;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const key='sonne-transition';
  const arriveOnly=document.currentScript.hasAttribute('data-arrive-only');
  const COVER=385;     // the panel fully covers the page by now
  const GIVE_UP=6000;  // the next page never came, so show this one again
  let timer,settled;

  const spokes=Array.from({length:20},(_,i)=>`<path d="M256 26V182" transform="rotate(${i*18} 256 256)"/>`).join('');
  const sweep=document.createElement('div');
  sweep.id='sweep';
  sweep.setAttribute('aria-hidden','true');
  sweep.innerHTML='<div class="blade"></div><div class="panel"><div class="upright"><svg viewBox="0 0 512 512">'+
    '<circle cx="256" cy="256" r="230"/><circle cx="256" cy="256" r="132"/><circle cx="256" cy="256" r="74"/>'+spokes+'</svg></div></div>';
  root.append(sweep);

  const menu=()=>document.querySelector('#panel[open]');
  function reset(){
    clearTimeout(timer);
    const arrived=root.classList.contains('arrive');
    root.classList.remove('arrive','depart','hold');
    if(arrived)dispatchEvent(new Event('sonne:arrived'));  // the homepage film starts now
    if(sweep.hasAttribute('popover')){
      sweep.removeAttribute('popover');
      menu()?.close();
    }
  }
  function open(){
    clearTimeout(timer);
    root.classList.remove('depart');
    root.classList.add('arrive');
    timer=setTimeout(reset,1600);
  }
  // Stay covered until the first screen is ready, so the panel never opens on a
  // half-loaded page or stutters while pictures are being unpacked.
  function lift(){
    if(!root.classList.contains('hold'))return;
    root.classList.remove('hold');
    if(!arriveOnly){
      root.classList.add('settle');
      settled=setTimeout(()=>root.classList.remove('settle'),1500);
    }
    open();
  }
  function whenReady(){
    const seen=[...document.querySelectorAll('main img')].filter(i=>{
      const box=i.getBoundingClientRect();
      return box.width && box.top<innerHeight && box.bottom>0;
    });
    Promise.race([
      Promise.allSettled(seen.map(i=>i.decode())),
      new Promise(done=>setTimeout(done,600))
    ]).then(()=>{
      // Four quick frames in a row mean the page has finished drawing.
      let last=performance.now(),calm=0;
      requestAnimationFrame(function look(now){
        calm=now-last<30?calm+1:0;
        last=now;
        calm>3?lift():requestAnimationFrame(look);
      });
    });
  }
  try {
    const mark=JSON.parse(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    if(!motion.matches && mark?.path===location.pathname && Date.now()-mark.time<10000){
      root.classList.add('arrive','hold');
      document.addEventListener('DOMContentLoaded',whenReady);
      timer=setTimeout(lift,1200);
    }
  } catch {}
  // The blade leaves last.
  sweep.addEventListener('animationend',e=>{
    if(e.animationName==='openScene' && e.target.className==='blade')reset();
  });
  addEventListener('pageshow',e=>{
    if(!e.persisted)return;
    clearTimeout(settled);
    root.classList.remove('settle');
    reset();
    menu()?.close();
  });
  if(arriveOnly)return;

  const goesToPage=a=>a && !a.hasAttribute('download') && (!a.target || a.target==='_self') &&
    a.origin===location.origin && a.pathname!==location.pathname && /(?:\.html|\/)$/.test(a.pathname);

  // Fetch a page when someone reaches for its link, so it is ready behind the panel.
  const ready=new Set();
  function prepare(e){
    const a=e.target.closest?.('a[href]');
    if(!goesToPage(a) || ready.has(a.pathname) || navigator.connection?.saveData)return;
    ready.add(a.pathname);
    const link=document.createElement('link');
    link.rel='prefetch';
    link.href=a.pathname+a.search;
    document.head.append(link);
  }
  for(const type of ['pointerover','touchstart','focusin'])document.addEventListener(type,prepare,{passive:true});

  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href]');
    if(e.defaultPrevented || e.button!==0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ||
       motion.matches || !goesToPage(a))return;
    const target=a.href;
    e.preventDefault();
    if(root.classList.contains('depart'))return;
    reset();
    if(menu()){
      // The open menu is above everything, so lift the panel over it.
      try{sweep.setAttribute('popover','manual');sweep.showPopover()}
      catch{sweep.removeAttribute('popover');menu().close()}
    }
    root.classList.add('depart');
    timer=setTimeout(()=>{
      try{sessionStorage.setItem(key,JSON.stringify({path:new URL(target).pathname,time:Date.now()}))}catch{}
      location.assign(target);
      timer=setTimeout(open,GIVE_UP);
    },COVER);
  });
})();
