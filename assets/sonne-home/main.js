(() => {
  const root = document.documentElement;
  const header = document.querySelector('.site-head');
  const menu = header.querySelector('.menu');
  const panel = document.querySelector('#panel');
  const content = panel.querySelector('.panel-content');
  const rows = [...panel.querySelectorAll('[data-preview]')];
  const images = [...panel.querySelectorAll('[data-scene]')];
  const sections = [...document.querySelectorAll('.home main section')];
  const hero = document.querySelector('.home .hero');
  const film = hero?.querySelector('video');
  const watch = document.querySelector('#wearables .focus-frame');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const steady = () => reduced.matches || navigator.connection?.saveData;
  const fixed = document.querySelector('.strip,.product-stage');
  let last = 0, timer, scheduled = false, closeTimer;
  let blocked = false, visible = false;

  function playback() {
    root.toggleAttribute('data-paused', Boolean(steady()));
    if (!film) return;
    if (!visible || blocked || document.hidden || panel.open || steady() || root.classList.contains('arrive')) {
      film.pause();
    } else {
      if (!film.getAttribute('src')) film.src = film.dataset.src;
      film.play().catch(error => { if (error.name !== 'AbortError') blocked = true });
    }
  }
  addEventListener('sonne:arrived', playback);
  function draw() {
    scheduled = false;
    const y = Math.max(0,scrollY), h = innerHeight, end = root.scrollHeight - h;
    if (Math.abs(y-last) > 4) {
      header.classList.toggle('away', !steady() && y > last && y > 160 && y < end-10 && !fixed);
      last = y;
      clearTimeout(timer);
      timer = setTimeout(() => header.classList.remove('away'),460);
    }
    header.classList.toggle('scrolled', y>60);
    for (const section of sections) {
      const r = section.getBoundingClientRect();
      const onScreen = r.bottom > 0 && r.top < h;
      if (section === hero && visible !== onScreen) { visible = onScreen; playback() }
      if (watch && section.id === 'wearables') {
        watch.classList.toggle('open',steady() || r.top < .58*h);
      }
      if (!section.classList.contains('screen')) continue;
      if (onScreen) {
        const scene = section.firstElementChild;
        const t = (h-r.top)/(h+r.height);
        scene.style.setProperty('--lift', (steady()?0:Math.max(0,-r.top)*.21)+'px');
        if (section.id === 'technology') {
          scene.style.setProperty('--reflection', steady()?0:Math.min(1,Math.max(0,(t-.18)*1.62)));
        }
      }
      if (r.top<h*.84 && r.bottom>0) section.classList.add('active');
      if (!onScreen && r.top>=h) section.classList.remove('active');
    }
  }
  function update() {
    if (!scheduled) { scheduled = true; requestAnimationFrame(draw) }
  }
  addEventListener('scroll',update,{passive:true});
  addEventListener('resize',update);
  document.addEventListener('visibilitychange',playback);
  reduced.addEventListener('change',()=>{playback();draw()});
  film?.addEventListener('error',()=>{blocked=true;film.hidden=true});
  hero?.addEventListener('pointermove',e=>{
    if(e.pointerType!=='mouse' || steady()) return;
    hero.style.setProperty('--mx',(e.clientX/innerWidth-.5)*-1.55+'%');
    hero.style.setProperty('--my',(e.clientY/innerHeight-.5)*-1.55+'%');
  });
  hero?.addEventListener('pointerleave',()=>{hero.style.removeProperty('--mx');hero.style.removeProperty('--my')});

  function preview(row) {
    images.forEach(image => image.classList.toggle('selected',image.dataset.scene===row.dataset.preview));
  }
  for (const a of document.querySelectorAll('.site-head a,#panel a')) {
    if (a.pathname === location.pathname && !a.hash) a.setAttribute('aria-current','page');
  }
  rows.forEach((row,i)=>{
    row.style.setProperty('--order',i);
    row.addEventListener('pointerenter',()=>preview(row));
    row.addEventListener('focusin',()=>preview(row));
    row.addEventListener('toggle',()=>{
      if (!row.open) return;
      for (const other of rows) if(other!==row && other.open) other.open=false;
      preview(row);
      if (row.getBoundingClientRect().bottom > innerHeight-24) {
        row.scrollIntoView({block:'nearest',behavior:steady()?'instant':'smooth'});
      }
    });
  });
  function cleanup(){
    clearTimeout(closeTimer);
    panel.classList.remove('out');
    menu.setAttribute('aria-expanded','false');
    playback();
  }
  function close(){
    if(!panel.open || panel.classList.contains('out'))return;
    if(steady()){panel.close();return}
    panel.classList.add('out');
    closeTimer=setTimeout(()=>panel.close(),260);
  }
  menu.addEventListener('click',()=>{
    rows.forEach(row=>{if(row.open)row.open=false});
    preview(panel.querySelector('.sections [aria-current]')?.closest('[data-preview]') || rows[0]);
    panel.showModal();
    content.scrollTop=0;
    menu.setAttribute('aria-expanded','true');
    playback();
  });
  panel.querySelector('.dismiss-menu').addEventListener('click',close);
  panel.addEventListener('cancel',e=>{e.preventDefault();close()});
  panel.addEventListener('close',cleanup);
  panel.addEventListener('click',e=>{
    if(e.target.closest('.panel-images'))close();
    const a=e.target.closest('a');
    if(a && a.pathname===location.pathname && a.search===location.search){
      panel.close();
      if(!a.hash && !location.hash){e.preventDefault();scrollTo({top:0,behavior:steady()?'instant':'smooth'})}
    }
  });
  addEventListener('pageshow',e=>{
    if(e.persisted && panel.open)panel.close();
    draw();playback();
  });
  draw();
  root.classList.add('js');
})();