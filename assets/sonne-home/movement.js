// Loaded in the head so the incoming document is covered before first paint.
(() => {
  const root=document.documentElement;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const key='sonne-transition';
  let timer;
  function reset(){
    clearTimeout(timer);
    root.classList.remove('arrive','depart');
  }
  try {
    const mark=JSON.parse(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    if(!motion.matches && mark?.path===location.pathname && Date.now()-mark.time<10000){
      root.classList.add('arrive');
      timer=setTimeout(reset,1600);
    }
  } catch {}
  addEventListener('animationend',e=>{if(e.animationName==='openScene')reset()});
  addEventListener('pageshow',e=>{if(e.persisted)reset()});
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href]');
    if(!a || e.defaultPrevented || e.button!==0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ||
       a.hasAttribute('download') || (a.target && a.target!=='_self') || a.origin!==location.origin ||
       motion.matches || a.pathname===location.pathname || !/(?:\.html|\/)$/.test(a.pathname))return;
    const target=a.href;
    if(!document.getElementById('sweep'))return;
    e.preventDefault();
    if(root.classList.contains('depart'))return;
    reset();
    document.querySelector('#panel[open]')?.close();
    root.classList.add('depart');
    timer=setTimeout(()=>{
      try{sessionStorage.setItem(key,JSON.stringify({path:new URL(target).pathname,time:Date.now()}))}catch{}
      location.assign(target);
      timer=setTimeout(reset,3500);
    },310);
  });
})();