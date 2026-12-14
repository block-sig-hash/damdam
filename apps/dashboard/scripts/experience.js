(() => {
  const $=s=>document.querySelector(s),root=document.documentElement;
  const fr=root.lang==='fr', t=(a,b)=>fr?b:a;
  document.querySelectorAll('a.brand[href="#top"]').forEach(a=>a.addEventListener('click',()=>{$('.page').scrollTop=0}));
  const menu=$('#menu'),nav=$('#links'),scroller=$('.page');
  function expand(open) {
    menu.setAttribute('aria-expanded',String(open));
    nav.classList.toggle('open',open);
  }
  menu.onclick=()=>expand(!nav.classList.contains('open'));
  document.addEventListener('click',e=>{if(!menu.contains(e.target))expand(false)});
  document.addEventListener('focusin',e=>{if(!menu.contains(e.target)&&!nav.contains(e.target))expand(false)});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&nav.classList.contains('open')){expand(false);menu.focus()}
  });
  menu.addEventListener('click',()=>{if(nav.classList.contains('open'))nav.querySelector('a').focus()});
  const theme=$('#theme');
  function mode() {theme.setAttribute('aria-pressed',String(root.dataset.theme==='dark'))}
  mode();
  theme.onclick=()=>{
    root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
    mode();
    try{localStorage.setItem('damdam.theme',root.dataset.theme)}catch{/* Session only */}
  };
  const progress=$('#scroll'),top=$('#to-top');
  const obstacles=document.querySelectorAll('.pad, #invite');
  const floating=$('.float');
  function update(){
    progress.value=100*scroller.scrollTop/Math.max(1,scroller.scrollHeight-scroller.clientHeight);
    top.hidden=scroller.scrollTop<420;
    const bottom=scroller.getBoundingClientRect().bottom;
    floating.classList.toggle('obstructed',Array.from(obstacles).some(node=>{
      const r=node.getBoundingClientRect();
      return r.right>innerWidth-56 && r.bottom>bottom-(top.hidden?56:105) && r.top<bottom;
    }));
  }
  scroller.addEventListener('scroll',update,{passive:true});
  const observer=new ResizeObserver(update);
  observer.observe(scroller);observer.observe($('main'));
  top.onclick=e=>{e.preventDefault();scroller.scrollTop=0;$('.brand').focus({preventScroll:true})};
  document.querySelectorAll('dialog').forEach(dialog=>{
    dialog.onclick=e=>{
      if(e.target.closest('.dismiss'))dialog.close();
      else if(e.target===dialog){
        const r=dialog.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
      }
    };
    dialog.onkeydown=e=>{
      const rows=[...dialog.querySelectorAll('.results > :is(button,a)')];
      if(!rows.length)return;
      const idx=rows.indexOf(document.activeElement);
      if(e.key==='Enter'&&e.target.type==='search'){e.preventDefault();rows[0].click()}
      if(e.key==='ArrowUp'||e.key==='ArrowDown'){
        e.preventDefault();
        const next=idx+(e.key==='ArrowUp'?-1:1);
        (next<0?dialog.querySelector('input'):rows[Math.min(next,rows.length-1)])?.focus();
      }
    };
  });
  $('#talk').onclick=()=>$('#contact-box').showModal();
  let timer;
  async function copy(value,button){
    const toast=$('#toast');
    (button.closest('dialog')||scroller).append(toast);
    clearTimeout(timer);
    try{await navigator.clipboard.writeText(value);toast.textContent=t('Copied','Copié')}
    catch{toast.textContent=t('Select the text to copy it manually.','Sélectionnez le texte pour le copier.')}
    timer=setTimeout(()=>{toast.textContent=''},2000);
  }
  $('#copy-email').onclick=e=>copy('hello@damdam.tel',e.currentTarget);
  const search=$('#search-box'),field=$('#site-query'),list=$('#site-list');
  const norm=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim();
  let index;
  function results(){
    if(!index)return;
    const words=norm(field.value).split(' ');
    list.replaceChildren();
    for (const [href,title,body] of index) {
      const terms=norm(title+' '+body);
      if(!words.every(w=>terms.includes(w)))continue;
      const a=document.createElement('a'),desc=document.createElement('small');
      a.href=href;a.textContent=title;
      desc.textContent=body.length>105?body.slice(0,103)+'…':body;
      if(body!==title)a.append(desc);
      a.onclick=()=>{search.close();if(a.href===location.href)reveal()};list.append(a);
    }
    list.scrollTop=0;
    if(!list.childElementCount)list.textContent=t('No results. Try another word.','Aucun résultat. Essayez un autre mot.');
  }
  function reveal(){
    const node=document.getElementById(location.hash.slice(1));
    if(node?.tagName==='DETAILS')node.open=true;
    if(node&&node!==scroller)requestAnimationFrame(()=>node.scrollIntoView({block:'start'}));
    if(node===scroller)scroller.scrollTop=0;
  }
  window.addEventListener('hashchange',reveal);
  if(location.hash)reveal();
  field.oninput=results;
  $('#find-site').onclick=async()=>{
    field.value='';list.textContent=t('Loading…','Chargement…');search.showModal();field.focus();
    try{
      if(!index) {
        const res=await fetch('/search-'+root.lang+'.json',{credentials:'omit'});
        if(!res.ok)throw Error('index');
        index=await res.json();
      }
      results();
    }catch{list.textContent=t('Search unavailable. Try again.','Recherche indisponible. Réessayez.')}
  };
})();
