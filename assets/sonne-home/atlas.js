(() => {
  'use strict';
  const one = s => document.querySelector(s);
  const all = s => [...document.querySelectorAll(s)];
  const chapters=all('.strip a');
  if(chapters.length>4){
    const dropdown=document.createElement('select');
    dropdown.className='chapter-picker';
    dropdown.setAttribute('aria-label','Jump to section');
    for(const a of chapters)dropdown.add(new Option(a.textContent,a.hash));
    one('.strip').append(dropdown);
    dropdown.insertBefore(new Option('Jump to a section','',true,true),dropdown.firstChild);
    dropdown.onchange=()=>{if(dropdown.value)location.hash=dropdown.value};
    new MutationObserver(()=>{
      const active=one('.strip a[aria-current]');
      if(active)dropdown.value=active.hash;
    }).observe(one('.strip'),{subtree:true,attributes:true,attributeFilter:['aria-current']});
  }
  if('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    const observer=new IntersectionObserver(entries=>entries.forEach(({isIntersecting,target})=>{
      if(!isIntersecting)return;
      observer.unobserve(target);
      target.animate?.([{opacity:.1,transform:'translateY(24px)'},{opacity:1,transform:'none'}],{duration:680,easing:'cubic-bezier(.21,.71,.23,1)'});
    }),{rootMargin:'0px 0px 40px'});

    all('.row,.product,.fullbleed .story,.feature,.paper-entry,.hardware,.concept,.poster,.headline h1').forEach(el=>observer.observe(el));
  }
  all('.switches').forEach(bar=>{
    const target=bar.closest('.concept');
    const parts=[...bar.querySelectorAll('button')];
    parts.forEach((button,i)=>button.onclick=()=>{
      parts.forEach(b=>b.setAttribute('aria-pressed',String(button===b)));
      target.classList.toggle('apart',!!i);
      target.querySelector('output').textContent=button.dataset.note;
    });
  });

})();
