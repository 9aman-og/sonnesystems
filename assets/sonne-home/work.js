(() => {
  const one = (s, p=document) => p.querySelector(s);
  const all = (s, p=document) => [...p.querySelectorAll(s)];
  const html = document.documentElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const mark = (items, target) => items.forEach(b => b.setAttribute('aria-pressed', String(b === target)));
  const replay = el => {
    el.classList.remove('reveal');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('reveal')));
  };
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry=>{
      if(entry.isIntersecting) {
        entry.target.classList.add('seen');
        observer.unobserve(entry.target);
      }
    }), {rootMargin:'0px 0px 5% 0px'});
    html.classList.add('observe');
    all('.lift').forEach(item=>{
      observer.observe(item);
      item.addEventListener('focusin',()=>item.classList.add('seen'));
    });
  }
  const chapters=all('.strip a[href^="#"]').map(a=>[a,document.getElementById(a.hash.slice(1))]).filter(([,el])=>el);
  const scenes=all('.lyfeHero,.product-line,.hardware,.spotlight,.banner,.screen');
  const rail=one('.strip');
  const progress=document.createElement('div');
  progress.className='read-line';
  document.body.append(progress);
  const scrollFrame=()=>{
    const h=innerHeight;
    progress.style.transform='scaleX('+Math.min(1,Math.max(0,scrollY/Math.max(1,html.scrollHeight-h)))+')';
    let active;
    for(const [link,section] of chapters){
      if(section.getBoundingClientRect().top<=h*.5)active=link;
    }
    if(rail && rail.querySelector('[aria-current]')!==active){
      for(const [a] of chapters)a.removeAttribute('aria-current');
      if(active){
        active.setAttribute('aria-current','location');
        if(active.offsetWidth && rail.scrollWidth>rail.clientWidth)rail.scrollLeft=active.offsetLeft-24;
      }
    }
    if(reducedMotion.matches||html.hasAttribute('data-paused'))return;
    for(const scene of scenes){
      const bounds=scene.getBoundingClientRect();
      if(bounds.top>h||bounds.bottom<0)continue;
      const position=Math.max(-1,Math.min(1,(bounds.top+bounds.height/2-h/2)*2/(h+bounds.height)));
      scene.style.setProperty('--offset',position.toFixed(4));
      scene.style.setProperty('--away',Math.abs(position).toFixed(4));
    }
  };
  let pending=false;
  function scrollRequest(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{pending=false;scrollFrame()});
  }
  addEventListener('scroll',scrollRequest,{passive:true});
  addEventListener('resize',scrollRequest);
  addEventListener('pageshow',scrollRequest);
  document.addEventListener('toggle',scrollRequest,true);
  scrollFrame();

  all('.hardware figure').forEach(el=>{
    const photo=one('.photo',el), buttons=all('[data-pic]',el);
    const zoom=one('[data-detail]',el);
    const magnify=on=>{
      zoom.setAttribute('aria-pressed',String(on));
      zoom.textContent=on?'Zoom out':'Zoom in';
      photo.classList.toggle('zoomed',on);
    };
    const switchPhoto=i=>{
      mark(buttons,buttons[i]);
      all('img',photo).forEach((img,j)=>{
        img.classList.toggle('shown',i===j);
        img.setAttribute('aria-hidden',String(i!==j));
      });
      magnify(false);
    };
    buttons.forEach((b,i)=>b.onclick=()=>switchPhoto(i));
    zoom.onclick=()=>magnify(!photo.classList.contains('zoomed'));
    const position=e=>{
      const r=photo.getBoundingClientRect();
      photo.style.setProperty('--point',((e.clientX-r.left)*100/r.width)+'% '+((e.clientY-r.top)*100/r.height)+'%');
    };
    photo.addEventListener('pointermove',e=>{
      if(photo.classList.contains('zoomed')&&e.pointerType==='mouse')position(e);
    });
    let start;
    photo.onpointerdown=e=>{if(e.target.tagName==='IMG')start=e.clientX};
    photo.onclick=e=>{
      if(e.target.tagName!=='IMG')return;
      if(buttons.length && Math.abs(e.clientX-start)>42){const current=buttons.findIndex(b=>b.getAttribute("aria-pressed")==="true");switchPhoto((current+(e.clientX<start?1:-1)+buttons.length)%buttons.length);return}
      position(e);
      zoom.click();
    };
    switchPhoto(0);
    const mounts=all('[data-mount]',el);
    mounts.forEach(b=>b.onclick=()=>{
      mark(mounts,b);
      all('img',photo).forEach((img,j)=>{
        img.src='/assets/devices/zen-'+b.dataset.mount+'-'+buttons[j].dataset.pic+'.webp';
        img.alt='Aero Zen / '+b.textContent+' / '+buttons[j].textContent;
      });
      magnify(false);
      replay(photo);
    });
  });
  const filters=all('[data-filter]');
  filters.forEach(button=>button.onclick=()=>{
    mark(filters,button);
    all('[data-category]').forEach(el=>{
      el.hidden=button.dataset.filter!=='All' && el.dataset.category!==button.dataset.filter;
      if(!el.hidden)replay(el);
    });
  });
  const query=one('#find-paper');
  if(query){
    const papers=all('.paper-entry');
    const find=()=>{
      const key=query.value.toLowerCase().trim();
      papers.forEach(item=>item.hidden=!item.textContent.toLowerCase().includes(key));
      const count=papers.filter(el=>!el.hidden).length;
      one('#paper-count').textContent=count?count+' of '+papers.length+' papers':'No matching papers. Try another keyword.';
      all('.vault-selection-note').forEach(note=>note.hidden=Boolean(key));
    };
    query.oninput=find;find();
  }
  const pad=one('#pad');
  if(pad){
    const ctx=pad.getContext('2d'), pens=all('[data-tool]'),undo=one('#undo'),clear=one('#clear');
    let lines=[],stroke=null,pen='ink',pointer=null;
    const redo=one('#redo'), status=one('#draw-state'), key='sonne.aerodeck.drawing.1';
    const future=[];
    const store=()=>{
      try{
        localStorage.setItem(key,JSON.stringify(lines));
        status.textContent='Saved in this browser';
      }catch{status.textContent='Storage unavailable. Export a PNG to keep this drawing.'}
    };
    try{
      const saved=JSON.parse(localStorage.getItem(key));
      if(Array.isArray(saved)&&saved.every(l=>l&&Array.isArray(l.points)&&l.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))))lines=saved;
      if(lines.length)status.textContent='Restored from this browser';
    }catch{}
    const paint=(line,i)=>{
      const a=line.points[Math.max(0,i-1)],b=line.points[i];
      ctx.lineWidth=line.pen==='erase'?50:5;
      ctx.lineCap='round';ctx.strokeStyle={ink:'#18212d',blue:'#2054cd',erase:'#fff'}[line.pen];
      ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(b[0]+.001,b[1]);ctx.stroke();
    };
    function render(){
      ctx.fillStyle='white';ctx.fillRect(0,0,pad.width,pad.height);
      lines.forEach(line=>line.points.forEach((p,i)=>paint(line,i)));
      undo.disabled=clear.disabled=!lines.length;
      redo.disabled=!future.length;
    }
    pens.forEach(b=>b.onclick=()=>{pen=b.dataset.tool;mark(pens,b)});
    function draw(e){
      if(!stroke||pointer!==e.pointerId)return;
      const r=pad.getBoundingClientRect();
      stroke.points.push([(e.clientX-r.left)*pad.width/r.width,(e.clientY-r.top)*pad.height/r.height]);
      paint(stroke,stroke.points.length-1);
    }
    pad.onpointerdown=e=>{
      if(pointer!==null || e.button!==0)return;
      pointer=e.pointerId;pad.setPointerCapture(pointer);
      future.length=0;redo.disabled=true;
      stroke={pen,points:[]};lines.push(stroke);draw(e);
      undo.disabled=clear.disabled=false;
    };
    pad.onpointermove=draw;
    pad.onlostpointercapture=()=>{pointer=null;stroke=null;store()};
    undo.onclick=()=>{if(!pointer&&lines.length){future.push(lines.pop());render();store()}};
    redo.onclick=()=>{if(!pointer&&future.length){lines.push(future.pop());render();store()}};
    clear.onclick=()=>{
      if(pointer || !confirm('Clear this drawing from this browser?'))return;
      lines=[];future.length=0;render();store();
    };
    one('#save').onclick=()=>{
      const a=document.createElement('a');a.href=pad.toDataURL('image/png');a.download='Aerodeck.png';a.click();
    };
    render();
  }
})();
