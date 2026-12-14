// Public-only presentation. Never serialize a dashboard session or API key.
const paths = {
  search:'M20 20l-4.7-4.7 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0',
  moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  menu:'M3 6h18M3 12h18M3 18h18', close:'M5 5l14 14M5 19 19 5',
  copy:'M9 8h11v13H9ZM15 5V3H4v13h2',
  chat:'M21 11.5a8.6 8.6 0 0 1-9 8.6 10 10 0 0 1-4-.9L3 21l1.5-5A8 8 0 0 1 3 11.5a9 9 0 0 1 18 0Z M8 10h8m-8 4h5',
  up:'M12 20V4m-7 7 7-7 7 7', down:'M6 9l6 6 6-6',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z',
  back:'M5 12h14m-6-6 6 6-6 6'
};
function icon(id) {
  return '<svg class="symbol '+(id==='globe'?'world':id)+'" aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>';
}
export function decorate(page, lang, path, c, text, missing, index) {
  const fr = lang==='fr';
  const t=(en,f)=>fr?f:en;
  const q=s=>page.querySelector(s);
  const home=fr?'/fr':'/';
  const isHome=path===home;
  const close=t('Close','Fermer'),search=t('Search the site','Rechercher sur le site');
  const contact=t('Contact us','Nous contacter'),email='hello@damdam.tel';
  const btn=(id,label,ico,more='')=>'<button type="button" id="'+id+'" class="tool" aria-label="'+label+'" title="'+label+'" '+more+'>'+icon(ico)+'</button>';
  const dialog=(id,label,content)=>'<dialog id="'+id+'" aria-labelledby="'+id+'-title"><div class="dialogtop"><h2 id="'+id+'-title">'+label+'</h2><button type="button" class="tool dismiss" aria-label="'+close+'">'+icon('close')+'</button></div>'+content+'</dialog>';
  const field=(id,label)=>'<div class="find">'+icon('search')+'<input type="search" aria-label="'+label+'" id="'+id+'" autocomplete="off" placeholder="'+label+'" maxlength="80" autofocus></div>';
  const header=q('header');
  const alternate=fr?'EN':'FR';
  const other=(fr?'':'/fr')+(missing||isHome?'':path.replace(/^\/fr/,''));
  header.querySelectorAll('a:not(.brand),nav').forEach(n=>n.remove());
  header.insertAdjacentHTML('beforeend',`
    <nav id="links" aria-label="${t('Main','Principal')}">
      <a href="${home}#how">${text.how}</a><a href="${home}#teams">${text.teams}</a>
      <a href="${home}#faq">${text.faq}</a>
    </nav>
    <div class="tools">
      <a class="lang" href="${other||'/'}" lang="${alternate.toLowerCase()}" hreflang="${alternate.toLowerCase()}" aria-label="${fr?'English':'Français'}">${alternate}</a>
      ${btn('find-site',search,'search','aria-haspopup="dialog"')}
      ${btn('theme',t('Dark mode','Mode sombre'),'moon','aria-pressed="false"')}
      ${btn('menu','Menu','menu','aria-expanded="false" aria-controls="links"')}
    </div>
    <progress aria-hidden="true" id="scroll" max="100" value="0"></progress>`);
  q('#theme').insertAdjacentHTML('beforeend',icon('sun'));
  q('#menu').insertAdjacentHTML('beforeend',icon('close'));
  const copyMail=t('Copy email address','Copier l’adresse e-mail');
  q('main').insertAdjacentHTML('afterend',`<div class="float">
    <a href="#top" class="tool" id="to-top" aria-label="${t('Back to top','Retour en haut')}" hidden>${icon('up')}</a>
    ${btn('talk',contact,'chat','aria-haspopup="dialog"')}
  </div>`);
  page.insertAdjacentHTML('beforeend',dialog('contact-box',contact,`<p>${t('Questions about DamDam or early access? Email our team.','Une question sur DamDam ou l’accès anticipé ? Écrivez-nous.')}</p>
    <div class="address"><a href="mailto:${email}">${email}</a>${btn('copy-email',copyMail,'copy')}</div>`)+
    dialog('search-box',search,field('site-query',t('Search pages and questions','Pages et questions'))+'<div class="results" id="site-list"></div>')+
    '<div id="toast" role="status" class="toast"></div>');
  if (isHome) {
    page.insertAdjacentHTML('beforeend',dialog('preview-box',text.callPreview,
      `<p id="preview-number" dir="ltr"></p><p>${text.noCall}</p><a class="cta" id="preview-access" href="#access">${text.access}${icon('back')}</a>`));
    q('.visual').id='dial';
    q('.actions .cta').innerHTML=text.access+icon('back');
    q('.visual').insertAdjacentHTML('beforeend','<div class="orbit-dot one" aria-hidden="true"></div><div class="orbit-dot two" aria-hidden="true"></div>');
    page.insertAdjacentHTML('beforeend',
      dialog('clear-box',t('Clear this number?','Effacer ce numéro ?'),'<p>'+t('This removes the number and resets the country selector.','Le numéro et le pays sélectionné seront effacés.')+'</p><div class="confirm"><button class="dismiss" autofocus>'+t('Cancel','Annuler')+'</button><button id="reset-number">'+text.clear+'</button></div>'));
    q('#invite').noValidate=true;
    q('#result').setAttribute('aria-live','polite');
    q('#email').setAttribute('aria-describedby','result');
    q('footer .legal').insertAdjacentHTML('beforeend','<small>'+c.date+'</small>');
    q('#faq details:last-of-type').insertAdjacentHTML('afterend','<details><summary>'+t('How do I enter an international number?','Comment saisir un numéro international ?')+'</summary><p>'+t('Select the country you want to call, then enter the local number. You can also paste a full number starting with +. The list shows dialing codes, not confirmed calling availability.','Sélectionnez le pays, puis saisissez le numéro local. Vous pouvez aussi coller un numéro complet commençant par +. La liste indique les indicatifs et ne garantit pas la disponibilité des appels.')+'</p></details>');
  }
  if (!missing) {
    const add=(el,title,body=el.textContent)=>{
      el.id||='section-'+index.length;
      index.push([path+'#'+el.id,title.trim(),body.replace(/\s+/g,' ').trim()]);
    };
    if(isHome){
      add(q('.hero'),q('h1').textContent,q('.intro').textContent+' '+text.dial);
      add(q('#dial'),text.dial,t('Country codes, phone number, keypad','Pays, indicatifs, numéro, clavier'));
      add(q('#how'),text.how);
      add(q('#teams'),text.teams);
      q('#faq').querySelectorAll('details').forEach(d=>add(d,d.querySelector('summary').textContent,d.querySelector('p').textContent));
      add(q('#access'),c.title,c.message+' '+text.contact+' '+email);
    } else {
      const title=q('h1').textContent;
      add(q('main'),title,title);
      q('main').querySelectorAll('h2').forEach(el=>add(el,title+' · '+el.textContent,el.nextElementSibling.textContent));
    }
  }
}
