import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const fn=process.argv[2];
const source=readFileSync(fn,'utf8');
const files=JSON.parse(source.slice('const files = '.length,source.indexOf(';\n// Entrypoint')));
const worker=(await import(fn)).default;
const origin='https://damdam.tel';
const pages=['/','/fr','/privacy','/fr/privacy','/terms','/fr/terms'];
const titles=new Set(),descs=new Set(),external=new Set();
let links=0;
function check(href,path){
 const link=new URL(href,origin+path);
 if(link.protocol==='mailto:')return assert.equal(link.pathname,'hello@damdam.tel');
 assert.equal(link.protocol,'https:');
 if(link.origin!==origin){external.add(link.href);return}
 if(link.hash && path===link.pathname && !pages.includes(path))return assert(new JSDOM(files[path.startsWith("/fr/")?"404fr":"404en"]).window.document.getElementById(link.hash.slice(1)));
 assert(Object.hasOwn(files,link.pathname),href);
 if(link.hash)assert(new JSDOM(files[link.pathname]).window.document.getElementById(link.hash.slice(1)),href);
 links++;
}
for(const path of pages.concat(['/absent','/fr/missing'])){
 const r=await worker.fetch(new Request(origin+path),{});
 const doc=new JSDOM(await r.text()).window.document;
 assert(doc.querySelector('#main')&&doc.querySelector('.skip'));
 const ids=Array.from(doc.querySelectorAll('[id]')).map(n=>n.id);assert.equal(new Set(ids).size,ids.length);
 for(const a of doc.querySelectorAll('[href],[src]'))check(a.getAttribute('href')||a.getAttribute('src'),path);
 assert.equal(doc.querySelectorAll('img:not([alt])').length,0);
 assert.equal(doc.querySelectorAll('svg:not([aria-hidden])').length,0);
 if(!pages.includes(path)){assert.equal(r.status,404);assert.equal(r.headers.get('X-Robots-Tag'),'noindex');continue;}
 assert.equal(r.status,200);
 titles.add(doc.title);descs.add(doc.querySelector('meta[name="description"]').content);
 assert.equal(doc.querySelector('link[rel=canonical]').href,origin+path);
 assert(files['/sitemap.xml'].includes('<loc>'+origin+path+'</loc>'));
 for (const name of ['og:image','twitter:image'])check(doc.querySelector('meta[property="'+name+'"],meta[name="'+name+'"]').content,path);
}
for(const lang of ['en','fr'])for(const [url] of JSON.parse(files['/search-'+lang+'.json']))check(url,'/');
assert.equal(titles.size,6);assert.equal(descs.size,6);
for (const [file,body] of Object.entries(files)){
 if(/\.jpg|\.png|\.woff2/.test(file))continue;
 assert(!/-----BEGIN .*PRIVATE|Bearer [a-zA-Z0-9._-]{15}|re_[a-zA-Z0-9_]{24,}|sk_live_|RESEND_API_KEY|TURNSTILE_SECRET|TELNYX_API_KEY|postgresql:|login_token|\/v1\/calls|\/v1\/auth/.test(body),file);
}
console.log('Bundle valid',Object.keys(files).length,'assets',links,'internal references','external', [...external]);
