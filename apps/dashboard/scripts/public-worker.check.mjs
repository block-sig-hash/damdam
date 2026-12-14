// Run with: node --test scripts/public-worker.check.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import worker from './public-worker.mjs';

const origin = 'https://damdam.tel';
const post = (path,body,headers={}) => new Request(origin+path,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},
  body:body && JSON.stringify(body)
});
const sample = {email:'test@example.com',kind:'team',locale:'fr',website:'',token:'test'};
const allow = {limit:async()=>({success:true})};
function setup(){
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./public-schema.sql',import.meta.url),'utf8'));
  const binding = {prepare(sql){return {bind:(...p)=>({run:()=>db.prepare(sql).run(...p)})}},exec:s=>db.exec(s)};
  return {db, env:{STATS:binding, SIGNUPS:binding, LIMITER:allow,TURNSTILE_SECRET:'fixture'}};
}

test('only bounded, verified signups can write. Replays cannot reveal or modify a signup',async t=>{
  const {env,db}=setup();
  let result={success:true,hostname:'damdam.tel',action:'early_access'};
  const verify=t.mock.method(globalThis,'fetch',async()=>Response.json(result));
  const submit=(v={},h={})=>worker.fetch(post('/early-access',{...sample,...v},h),env).then(r=>r.status);
  for(const email of ['','a@b','a b@example.com','a..b@example.com','a@-example.com','a@b.co\nBcc:test']){
    assert.equal(await submit({email}),400);
  }
  assert.equal(await submit({kind:'other'}),400);
  assert.equal(await submit({website:'spam'}),400);
  assert.equal(await submit({token:'x'.repeat(4500)}),413);
  assert.equal(await submit({},{Origin:'https://elsewhere.example'}),403);
  assert.equal(verify.mock.callCount(),0);
  for(const bad of [{success:false},{hostname:'bad.example'},{action:'wrong'}]){
    result={success:true,hostname:'damdam.tel',action:'early_access',...bad};
    assert.equal(await submit(),403);
  }
  assert.equal(db.prepare('select count(*) n from early_access').get().n,0);
  result={success:true,hostname:'damdam.tel',action:'early_access'};
  assert.equal(await submit(),204);
  assert.equal(await submit({email:'TEST@example.com',kind:'personal'}),204);
  assert.deepEqual(db.prepare('select kind from early_access').all().map(r=>r.kind),['team']);
  env.LIMITER={limit:async()=>({success:false})};
  assert.equal(await submit(),429);
  db.exec("update early_access set requested_at=datetime('now','-181 days')");
  await worker.scheduled({},env);
  assert.equal(db.prepare('select count(*) n from early_access').get().n,0);
});
test('metrics accept fixed values only, with no body or query, and honour GPC',async()=>{
  const {env,db}=setup();
  const metric=(v,body,headers={},suffix='')=>worker.fetch(post('/metrics'+suffix,body,{'X-DamDam-Event':v,...headers}),env).then(r=>r.status);
  // The edge can represent a zero-length POST as a non-null stream.
  const stream=new ReadableStream({start(controller){controller.close();}});
  const req=new Request(origin+'/metrics',{method:'POST',body:stream,duplex:'half',headers:{Origin:origin,'X-DamDam-Event':'en.view'}});
  assert.equal((await worker.fetch(req,env)).status,204);
  assert.equal(await metric('en.view'),204);
  assert.equal(await metric('en.view',null,{'Sec-GPC':'1'}),204);
  assert.equal(await metric('en.view',{email:sample.email}),400);
  assert.equal(await metric('en.view',null,{},'?x=1'),400);
  assert.equal(await metric('en.12345'),400);
  assert.equal(db.prepare('select total from site_counts').get().total,2);
  db.exec("update site_counts set day=date('now','-90 days')");
  await worker.scheduled({},env);
  assert.equal(db.prepare('select count(*) n from site_counts').get().n,0);
});
test('campaign counts only accept approved labels for consented views',async()=>{
  const {db,env}=setup();
  const hit=(value,extra={})=>worker.fetch(post('/metrics',null,{'X-DamDam-Event':'fr.view','X-DamDam-Campaign':value,...extra}),env).then(r=>r.status);
  assert.equal(await hit('name@example.org.email.launch'),400);
  assert.equal(await hit('google.cpc.launch',{'Sec-GPC':'1'}),204);
  assert.equal(await hit('google.cpc.launch',{'X-DamDam-Event':'fr.pilot'}),400);
  assert.equal(await hit('google.cpc.launch'),204);
  assert.equal(await hit('google.cpc.launch'),204);
  assert.equal(db.prepare('SELECT total FROM campaign_counts').get().total,2);
  db.exec("UPDATE campaign_counts SET day=date('now','-90 days')");
  await worker.scheduled({},env);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM campaign_counts').get().n,0);
});
