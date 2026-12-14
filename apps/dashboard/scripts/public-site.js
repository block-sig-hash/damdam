// Only known campaign categories cross the analytics boundary, after opt-in.
(() => {
  const $ = selector => document.querySelector(selector);
  const locale = document.documentElement.lang;
  const panel = $('#consent'), settings = $('#settings'), form = $('#invite');
  const key = 'damdam.analytics.v2';
  const blocked = navigator.globalPrivacyControl === true || navigator.doNotTrack === '1';
  let viewed = false, sessionChoice, returnFocus;
  function choice() {
    if (blocked) return false;
    let data = sessionChoice;
    try { data ??= JSON.parse(localStorage.getItem(key)); } catch { /* storage blocked */ }
    return data && data.until > Date.now() && typeof data.ok === 'boolean' ? data.ok : undefined;
  }
  function count(event) {
    if (choice() !== true || !form) return;
    if (event === 'view') {
      if (viewed) return;
      viewed = true;
    }
    const headers={'X-DamDam-Event':locale+'.'+event};
    if(event==='view'){
      const params=new URLSearchParams(location.search);
      const categories=['source','medium','campaign'].map((key,i)=>{
        const value=(params.get('utm_'+key)||'').toLowerCase();
        return CAMPAIGNS[i].includes(value)?value:(value?'other':'none');
      });
      if(categories.some(x=>x!=='none'))headers['X-DamDam-Campaign']=categories.join('.');
    }
    fetch('/metrics',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      keepalive:true,headers}).catch(()=>{});
  }
  function sync() {
    panel.hidden = choice() !== undefined;
    settings.setAttribute('aria-expanded',String(!panel.hidden));
    count('view');
  }
  function decide(ok) {
    if (!blocked) {
      const value = {ok, until:Date.now()+180*86400000};
      try { localStorage.setItem(key,JSON.stringify(value)); sessionChoice=undefined; }
      catch { sessionChoice=value; }
    }
    sync();
    returnFocus?.focus({preventScroll:true});
    returnFocus=undefined;
  }
  settings.hidden=false;
  settings.setAttribute('aria-controls','consent');
  if (blocked) {
    const note=panel.querySelector('span');
    note.textContent=note.dataset.privacy;
    $('#accept').hidden=true;
    $('#reject').textContent='OK';
  }
  settings.onclick=()=>{
    returnFocus=settings;
    panel.hidden=false;
    settings.setAttribute('aria-expanded','true');
    $('#reject').focus({preventScroll:true});
  };
  $('#accept').onclick=()=>decide(true);
  $('#reject').onclick=()=>decide(false);
  window.addEventListener('storage',e=>{if(!e.key || e.key===key)sync();});
  window.addEventListener('pageshow',sync);
  sync();
  // Keep keyboard focus above the non-modal footer, including at high zoom.
  document.addEventListener('focusin',e=>{
    if (!panel.hidden && !panel.contains(e.target) && e.target.getBoundingClientRect().bottom>panel.getBoundingClientRect().top)
      e.target.scrollIntoView({block:'center'});
  });
  if (!form) return;
  const email=$('#email'),kind=$('#kind'),button=form.querySelector('button'),status=$('#result');
  form.hidden=false;
  for(const a of document.querySelectorAll('a[data-kind]')) {
    a.onclick=()=>{
      kind.value=a.dataset.kind;
      count(kind.value==='team'?'pilot':'access');
    };
  }
  for(const a of document.querySelectorAll('a[href^="mailto:"]')) a.onclick=()=>count('contact');
  let scriptReady,widget;
  function challenge() {
    if (!scriptReady) scriptReady=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.onload=()=>{
        if (window.turnstile?.render) resolve();
        else {scriptReady=undefined;reject(new Error('Check unavailable'));}
      };
      script.onerror=()=>{scriptReady=undefined;reject(new Error('Unavailable'));};
      document.head.append(script);
    });
    return scriptReady.then(()=>new Promise((resolve,reject)=>{
      widget=window.turnstile.render('#check',{
        sitekey:form.dataset.sitekey, action:'early_access',language:locale,
        size:'flexible',appearance:'interaction-only',retry:'never',
        callback:resolve,'error-callback':()=>{reject(new Error('Check failed'));return true;},
        'expired-callback':()=>reject(new Error('Expired')),
        'timeout-callback':()=>reject(new Error('Timeout'))
      });
    }));
  }
  email.oninput=()=>{
    email.removeAttribute('aria-invalid');
    status.textContent='';
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(button.disabled)return;
    const address=email.value.trim();
    if(!email.validity.valid || !/^[^@\s]+@[^@\s]+\.[a-z]{2,63}$/i.test(address) || address.includes('..') || /^\.|\.@/.test(address) || address.split('@')[0].length>64){
      email.setAttribute('aria-invalid','true');
      status.dataset.state='error';
      status.textContent=form.dataset.invalid;
      email.focus();return;
    }
    status.dataset.state='working';
    form.setAttribute('aria-busy','true');
    status.textContent=form.dataset.wait;
    button.disabled=email.disabled=kind.disabled=true;
    let saved=false,timer;
    try{
      const token=await Promise.race([challenge(),new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new Error('Timeout')),90000);
      })]);
      const response=await fetch('/early-access',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
        body:JSON.stringify({email:address,kind:kind.value,locale,website:$('#website').value,token})});
      saved=response.status===204;
      status.textContent=saved?form.dataset.success:response.status===429?form.dataset.limit:response.status===400?form.dataset.invalid:form.dataset.error;
      if(saved){form.reset();button.hidden=true;}
    }catch{status.textContent=form.dataset.error;}
    finally{
      clearTimeout(timer);
      form.removeAttribute('aria-busy');
      status.dataset.state=saved?'success':'error';
      if(!saved)button.disabled=email.disabled=kind.disabled=false;
      status.focus();
      if(widget!=null){window.turnstile.remove(widget);widget=undefined;}
    }
  };
})();
