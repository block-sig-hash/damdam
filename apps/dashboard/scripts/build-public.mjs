// Run with a local production dashboard on 127.0.0.1:3197.
// Only the public homepage subtree and its styles may cross the deployment boundary.
import {decorate} from './public-shell.mjs';
import ts from 'typescript';
import {copy} from './public-copy.mjs';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const globals = read('../app/globals.css');
const rules = ['button', 'a', 'summary', 'button:disabled'].map(name => {
  const start = globals.indexOf('\n' + name + ' {');
  assert(start >= 0);
  return globals.slice(start, globals.indexOf('}', start) + 1);
});
const codes=JSON.parse(read('../lib/dial-codes.json'));
const dialPad=ts.transpileModule(read('../lib/dialpad.ts').replace('export function mountDialPad','function mountDialPad'),
  {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const css = [
  read('../app/tokens.css'),
  '*{box-sizing:border-box}body{margin:0;font-family:var(--font-family)}',
  ...rules, read('../app/page.module.css'), read('public.css'),read('experience.css'), read('../app/dial-flags.css'), read('../app/dialpad.css'),
  ':focus-visible{outline:3px solid var(--color-accent-500);outline-offset:3px}',
  'footer [role=group] a{padding:12px;color:var(--teal);border-radius:var(--radius-button)}',
  'footer a[aria-current]{background:var(--mint)}'
].join('\n').replace(/\/\*[\s\S]*?\*\//g,'');
assert(!/@import|url\(/i.test(css.replace('url(/manrope.woff2)','').replace('url(/dial-flags.png)','')));
const files = {'/site.css':css, '/dial.js':'const codes='+JSON.stringify(codes)+';\n'+dialPad+read('public-dial.js'), '/site.js':read('public-worker.mjs').split('\n').find(line=>line.startsWith('const CAMPAIGNS='))+'\n'+read('experience.js')+'\n'+read('public-site.js'), '/theme.js':read('theme.js')};
files['/dial-flags.png']=readFileSync(new URL('../public/dial-flags.png',import.meta.url)).toString('base64');
files['/flag-license.txt']=read('../public/flag-license.txt');
files['/manrope.woff2']=readFileSync(new URL('../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',import.meta.url)).toString('base64');
files['/font-license.txt']=read('../node_modules/@fontsource-variable/manrope/LICENSE');
const origin = 'https://damdam.tel';
const sitekey = '0x4AAAAAAGtVI2R0jzJZXcs5'; // Public Turnstile widget identifier only
const routes = [];
for (const file of ['share-en.jpg','share-fr.jpg','icon.png']) {
  files['/'+file]=readFileSync(new URL(file,import.meta.url)).toString('base64');
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
const url=(locale,suffix)=> (locale==='fr'?'/fr':'')+suffix || '/';
for (const lang of ['en','fr']) {
  const index=[];
  const port=Number(process.env.DAMDAM_EXPORT_PORT||3197);
  const response = await fetch('http://127.0.0.1:'+port+'/',{
    headers:{'accept-language':lang}, redirect:'error'
  });
  assert(response.ok);
  const doc = new JSDOM(await response.text()).window.document;
  const text = JSON.parse(read('../messages/'+lang+'.json')).website;
  assert.equal(doc.documentElement.lang,lang);
  const root = doc.querySelector('div#top');
  assert(root && root.querySelector('h1').textContent.includes(text.heading));
  assert(!root.querySelector('form,iframe,script,object,embed,img,link,style,[src]'));
  for (const node of [root,...root.querySelectorAll('*')]){
    for (const attr of node.getAttributeNames()) assert(!/^on|^style$/i.test(attr));
    if (node.hasAttribute('class')){
      node.setAttribute('class',Array.from(node.classList,n=>n.split('__').at(-1)).join(' '));
    }
  }
  assert(root.matches('.page'));
  assert.equal(root.querySelectorAll('.dd-keys button').length,12);
  assert.equal(root.querySelectorAll('details').length,4);
  for (const a of root.querySelectorAll('a')) assert(/^(#\w+|mailto:hello@damdam\.tel(\?|$))/.test(a.getAttribute('href')));
  const switcher = root.querySelectorAll('footer [role=group] button');
  assert.equal(switcher.length,2);
  switcher.forEach((node,i)=>{
    const a = doc.createElement('a');
    a.lang = a.hreflang = i ? 'fr' : 'en';
    a.href = i ? '/fr' : '/';
    if (a.lang===lang) a.setAttribute('aria-current','page');
    a.textContent=node.textContent;
    node.replaceWith(a);
  });
  const c=copy[lang], home=url(lang,''), privacy=url(lang,'/privacy'), terms=url(lang,'/terms');
  const email='<a href="mailto:hello@damdam.tel">hello@damdam.tel</a>';
  const legal='<a href="'+privacy+'">'+c.privacy+'</a> · <a href="'+terms+'">'+esc(c.terms)+'</a>';
  const footer=root.querySelector('footer');
  footer.querySelector('[role=group]').insertAdjacentHTML('beforebegin',
    '<div class="legal">'+legal+' <button type="button" hidden id="settings">'+c.choices+'</button></div>');
  root.querySelector('main').id='main';
  // Both audiences use the same form. Only the preselected interest changes.
  const alternate=doc.createElement('a');
  alternate.lang=alternate.hreflang=lang==='fr'?'en':'fr';
  alternate.href=url(alternate.lang,'');
  alternate.className='language';
  alternate.textContent=lang==='fr'?'English':'Français';
  root.querySelector('header .contact').replaceWith(alternate);
  root.querySelectorAll('a.cta').forEach((a,i)=>{
    a.href='#access';
    a.dataset.kind=i?'team':'personal';
    a.textContent=text.access+' ↓';
  });
  root.querySelector('.actions a[href="#how"]').remove();
  root.querySelector('#faq details p').textContent=lang==='fr'
    ? 'Pas encore. Essayez le clavier sans transmettre de numéro ni activer votre micro. Demandez une invitation avec le formulaire.'
    : 'Not yet. Try the keypad without sharing a number or using your microphone. Use the form to request an invitation.';
  root.querySelectorAll('#faq details p')[1].textContent=lang==='fr'
    ? 'Nous publierons les destinations et les tarifs dès leur confirmation.'
    : 'We’ll publish destinations and rates as we confirm them.';
  root.querySelector('main').insertAdjacentHTML('beforeend', `
    <section class="signup" id="access" aria-labelledby="signup-title">
      <div class="split">
        <div><h2 id="signup-title">${c.title}</h2><p>${c.message}</p><p>${email}</p></div>
        <form id="invite" method="post" action="/early-access" data-sitekey="${sitekey}"
          data-error="${c.error}" data-wait="${c.wait}" data-invalid="${c.invalid}" data-limit="${c.limit}" data-success="${c.success}" hidden>
          <label for="email">${c.email}</label>
          <input type="email" id="email" maxlength="254" autocomplete="email" required>
          <label for="kind">${c.kind}</label>
          <select id="kind"><option value="personal">${c.personal}</option><option value="team">${c.team}</option></select>
          <div hidden><label>Website<input id="website" name="website" tabindex="-1" autocomplete="off"></label></div>
          <p class="fine">${c.secure} ${legal}</p>
          <div id="check"></div>
          <button type="submit">${text.access}</button>
          <p id="result" role="status" tabindex="-1"></p>
        </form>
      </div>
    </section>`);
  const banner=`<aside id="consent" aria-labelledby="choice-title" hidden>
    <div class="choices">
      <div><strong id="choice-title">${c.cookies}</strong>
      <p><span data-privacy="${c.disabled}">${c.notice}</span> <a href="${privacy}">${c.privacy}</a></p></div>
      <div class="options"><button type="button" id="reject">${c.no}</button><button type="button" id="accept">${c.yes}</button></div>
    </div></aside>`;
  for(const suffix of ['','/privacy','/terms','404']){
    const path=url(lang,suffix), page=root.cloneNode(true), missing=suffix==='404';
    const rows=suffix==='/privacy'?c.policy:c.rules;
    const heading=missing?c.lost:suffix==='/privacy'?c.privacy:c.terms;
    const title=suffix?heading+' | DamDam':text.title;
    const desc=missing?c.missing:!suffix?text.description:rows[0][1].split('. ')[0]+'.';
    if(suffix){
      page.querySelector('nav').remove();
      page.querySelector('.language').remove();
      page.querySelectorAll('.brand').forEach(a=>a.href=home);
      page.querySelector('header').insertAdjacentHTML('beforeend','<a href="'+home+'">'+c.home+'</a>');
      page.querySelectorAll('footer [hreflang]').forEach(a=>a.href=url(a.lang,missing?'':suffix));
      const main=page.querySelector('main');
      main.className='document';
      main.innerHTML='<p class="status">'+(missing?'404':c.date)+'</p><h1>'+esc(heading)+'</h1>'+
        (missing?'<p>'+c.missing+'</p>':rows.map(([h,p])=>'<h2>'+esc(h)+'</h2><p>'+esc(p).replace('hello@damdam.tel',email)+'</p>').join(''))+
        (suffix==='/privacy'?'<p><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a> · <a href="https://policies.google.com/privacy">Google</a></p>':'')+
        '<a class="cta" href="'+home+'">← '+c.home+'</a>';
    }
    decorate(page,lang,path,c,text,missing,index);
    const share=origin+'/share-'+lang+'.jpg';
    const discover=missing?'<meta name="robots" content="noindex">':
      '<link rel="canonical" href="'+origin+path+'">'+['en','fr','x-default'].map(l=>'<link rel="alternate" hreflang="'+l+'" href="'+origin+url(l,suffix)+'">').join('')+
      Object.entries({'og:title':title,'og:description':desc,'og:type':'website','og:site_name':'DamDam','og:url':origin+path,'og:locale':lang==='fr'?'fr_FR':'en_GB','og:image':share,'og:image:alt':c.alt,'og:image:width':'1200','og:image:height':'630','twitter:card':'summary_large_image','twitter:title':title,'twitter:description':desc,'twitter:image':share,'twitter:image:alt':c.alt})
        .map(([k,v])=>'<meta '+(k.startsWith('og:')?'property':'name')+'="'+k+'" content="'+esc(v)+'">').join('');
    if(!missing)routes.push(path);
    files[missing?'404'+lang:path]=`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(title)}</title><meta name="description" content="${esc(desc)}">${discover}
      <link rel="preload" href="/manrope.woff2" as="font" type="font/woff2" crossorigin><script src="/theme.js"></script><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon.png"><link rel="stylesheet" href="/site.css">
      <script defer src="/site.js"></script>${suffix?'':'<script defer src="/dial.js"></script>'}</head>
      <body><a class="skip" href="#main">${c.skip}</a>${page.outerHTML}${banner}</body></html>`;
  }
  files['/search-'+lang+'.json']=JSON.stringify(index);
}
files['/icon.svg']='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 44"><rect width="44" height="44" rx="12" fill="#0b6b66"/><path d="M6 21v6m8-14v20M22 8v19m8-13v17m8-12v6" stroke="white" stroke-linecap="round" stroke-width="4"/></svg>';
files['/robots.txt']='User-agent: *\nAllow: /\nSitemap: '+origin+'/sitemap.xml\n';
files['/sitemap.xml']='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+routes.map(path=>'<url><loc>'+origin+path+'</loc></url>').join('')+'</urlset>';
process.stdout.write('const files = '+JSON.stringify(files)+';\n'+read('public-worker.mjs'));
