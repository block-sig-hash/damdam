// Entrypoint for the isolated static site. files is embedded by build-public.mjs.
// Both sides use this fixed vocabulary. Raw attribution strings are never stored.
const CAMPAIGNS=[['google','bing','facebook','instagram','linkedin','whatsapp','x','tiktok','youtube','reddit','newsletter','partner','direct','other','none'],['cpc','ppc','organic','paid','social','paid_social','email','referral','qr','display','other','none'],['launch','early_access','early-access','pilot','teams','enterprise','diaspora','brand','summer','winter','other','none']];
const origin = 'https://damdam.tel';
const types = {woff2:'font/woff2',json:'application/json',css:'text/css', js:'text/javascript', svg:'image/svg+xml', txt:'text/plain', xml:'application/xml', jpg:'image/jpeg', png:'image/png'};
const safeHeaders = {
  'Strict-Transport-Security':'max-age=31536000',
  'X-Content-Type-Options':'nosniff',
  'X-Frame-Options':'DENY',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()',
  'Content-Security-Policy':"default-src 'none'; font-src 'self'; style-src 'self'; img-src 'self' data:; script-src 'self' https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
};
const empty = (status,extra={})=>new Response(null,{status,headers:{...safeHeaders,'Cache-Control':'no-store',...extra}});

async function readJson(request) {
  if (!request.body || !/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||'')) return null;
  const bytes = new Uint8Array(4096);
  let size = 0;
  for await (const chunk of request.body) {
    if (size + chunk.length > bytes.length) return 'oversize';
    bytes.set(chunk,size);
    size += chunk.length;
  }
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size))); }
  catch { return null; }
}

function validEmail(value) {
  if (typeof value!=='string' || value.length>254 || /[\s\x00-\x1f\x7f]/.test(value)) return false;
  const [user,host,...rest] = value.split('@');
  return rest.length===0 && user.length<=64 && /^[a-z0-9.!#$%&'*+/=?^_{}|~^-]+$/i.test(user)
    && !user.startsWith('.') && !user.endsWith('.') && !user.includes('..')
    && host?.includes('.') && /^[a-z]{2,63}$/i.test(host.split('.').at(-1))
    && host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

async function signup(request,env) {
  const data=await readJson(request);
  if (data==='oversize') return empty(413);
  if (!data || Object.keys(data).sort().join(',')!=='email,kind,locale,token,website'
    || !validEmail(data.email) || !['personal','team'].includes(data.kind)
    || !['en','fr'].includes(data.locale) || data.website!==''
    || typeof data.token!=='string' || !data.token.length || data.token.length>2048) return empty(400);
  if (!env.TURNSTILE_SECRET) return empty(503);
  const check=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
    method:'POST', body:new URLSearchParams({secret:env.TURNSTILE_SECRET,response:data.token}),
    signal:AbortSignal.timeout(8000)
  });
  if (!check.ok) return empty(503);
  const result=await check.json();
  if (result.success!==true || result.hostname!=='damdam.tel' || result.action!=='early_access') return empty(403);
  await env.SIGNUPS.prepare("INSERT INTO early_access(email,kind,locale,notice) VALUES(?,?,?,'2026-12-13') ON CONFLICT(email) DO NOTHING")
    .bind(data.email.toLowerCase(),data.kind,data.locale).run();
  return empty(204);
}

async function metric(request,env) {
  const event=request.headers.get('X-DamDam-Event')||'';
  // Workers may expose an empty ReadableStream even with Content-Length 0.
  if (request.body) {
    for await (const bytes of request.body) if (bytes.byteLength) return empty(400);
  }
  if (!/^(en|fr)\.(view|access|pilot|contact)$/.test(event)) return empty(400);
  if (request.headers.get('Sec-GPC')==='1' || request.headers.get('DNT')==='1') return empty(204);
  const bucket=request.headers.get('X-DamDam-Campaign');
  if(bucket!==null){
    const values=bucket.split('.');
    if(!event.endsWith('.view')||values.length!==3||!values.every((v,i)=>CAMPAIGNS[i].includes(v)))return empty(400);
    await env.STATS.prepare('INSERT INTO campaign_counts(locale,source,medium,campaign) VALUES(?,?,?,?) ON CONFLICT(day,locale,source,medium,campaign) DO UPDATE SET total=total+1')
      .bind(event.split('.')[0],...values).run();
  }
  await env.STATS.prepare('INSERT INTO site_counts(locale,event) VALUES(?,?) ON CONFLICT(day,locale,event) DO UPDATE SET total=total+1')
    .bind(...event.split('.')).run();
  return empty(204);
}

const publicSite = {
  async scheduled(_event,env) {
    await Promise.all([
      env.SIGNUPS.exec("DELETE FROM early_access WHERE requested_at < datetime('now','-180 days')"),
      env.STATS.exec("DELETE FROM campaign_counts WHERE day < date('now','-89 days')"),
      env.STATS.exec("DELETE FROM site_counts WHERE day < date('now','-89 days')")
    ]);
  },
  async fetch(request,env) {
    const url=new URL(request.url);
    const path=url.pathname;
    const read=['GET','HEAD'].includes(request.method);
    if (url.origin!==origin) {
      if (!read) return empty(403);
      return empty(308,{Location:origin+path+url.search});
    }
    if (path==='/metrics' || path==='/early-access') {
      if (request.method!=='POST') return empty(405,{Allow:'POST'});
      if (request.headers.get('Origin')!==origin) return empty(403);
      if (url.search) return empty(400);
      try {
        const key=path+':'+(request.headers.get('CF-Connecting-IP')||'unknown');
        if (!(await env.LIMITER.limit({key})).success) return empty(429,{'Retry-After':'60'});
        return path==='/metrics'?await metric(request,env):await signup(request,env);
      } catch { return empty(503); }
    }
    if (!read) return empty(405,{Allow:'GET, HEAD'});
    if (/^\/(?:fr|(?:fr\/)?(?:terms|privacy))\/$/.test(path)) return empty(308,{Location:origin+path.slice(0,-1)+url.search});
    if (path==='/favicon.ico') return empty(308,{Location:origin+'/icon.png'});
    const found=Object.hasOwn(files,path);
    const fr=path==='/fr'||path.startsWith('/fr/');
    const ext=path.split('.').at(-1);
    const type=found && Object.hasOwn(types,ext) ? types[ext] : 'text/html';
    const binary=type==='font/woff2'||type==='image/jpeg'||type==='image/png';
    const headers={...safeHeaders,'Content-Type':type+(binary?'':'; charset=utf-8'),
      'Cache-Control':found?(type==='text/html'?'public, max-age=120, no-transform':'public, max-age=120'):'no-store, no-transform'};
    if (type==='text/html') headers['Content-Language']=fr?'fr':'en';
    if (!found) headers['X-Robots-Tag']='noindex';
    const data=found?files[path]:files[fr?'404fr':'404en'];
    const body=request.method==='HEAD'?null:binary?Uint8Array.from(atob(data),c=>c.charCodeAt(0)):data;
    return new Response(body,{status:found?200:404,headers});
  }
};

export default publicSite;
