'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {SOURCES,SOURCE_BY_ID,parsePiterparket,parseParquetsale}=require('../function/price-sources');
const {createPriceSync,initialSync,applyPriceEdit,nextSchedule,DEFAULT_INTERVAL_DAYS}=require('../function/price-sync');
const seed=require('../function/config.seed.json');
const {createAdminHandler,digest}=require('../function/admin-app');

const piterHtml=(title,price='2 850',oldPrice='3 900')=>`<html><h1>${title}</h1><div class="product-price"><div class="price-old"><s>${oldPrice}</s></div><div class="price-current"><strong>${price}</strong> <span>₽/м²</span></div></div><script>const p = 9999;</script></html>`;

const parquetHtml=(title,variants)=>`<html><h1>${title}</h1><div class="volumes">${variants.map(([vol,price,attr])=>`<div class="volume__item"><div class="volume__text">${vol}</div><span class="volume__price"${attr?` content="${attr}"`:''}>${price}</span></div>`).join('')}</div><script>const stub = 15150;</script></html>`;

const defaultResults=()=>({
 'woods/rustic':{ok:true,price:2400,source:SOURCE_BY_ID.get('woods/rustic').url},
 'woods/natur':{ok:true,price:2850,source:SOURCE_BY_ID.get('woods/natur').url},
 'woods/radial':{ok:true,price:6100,source:SOURCE_BY_ID.get('woods/radial').url},
 'items/glue':{ok:true,price:10800,source:SOURCE_BY_ID.get('items/glue').url},
 'finishes/eco':{ok:true,price:15400,source:SOURCE_BY_ID.get('finishes/eco').url},
 'finishes/premium':{ok:true,price:28500,source:SOURCE_BY_ID.get('finishes/premium').url},
 'finishes/royalmatt':{ok:true,price:37000,source:SOURCE_BY_ID.get('finishes/royalmatt').url},
 'items/putty':{ok:true,price:14800,smallPrice:3300,source:SOURCE_BY_ID.get('items/putty').url},
 'items/primer':{ok:true,price:23000,smallPrice:5300,source:SOURCE_BY_ID.get('items/primer').url}
});

async function fixture({fetchImpl,area=false,mutateConfig}={}){
 let t=Date.parse('2026-11-06T02:00:00Z'),calls=0,lastIds=null,queue=Promise.resolve();
 const config=structuredClone(seed);
 if(area){
  const g=config.items.find(x=>x.id==='glue');g.pricingMode='area';g.areaPrice=g.price*g.consumption;
  const f=config.finishes.find(x=>x.id==='eco');f.pricingMode='area';f.areaPrice=f.price/f.coverage;
 }
 if(mutateConfig)mutateConfig(config);
 let p={revision:1,draft:structuredClone(config),published:{version:1,config:structuredClone(config),updated:'2026-11-01T00:00:00Z'},history:[{id:1,config:structuredClone(config),created:'2026-11-01T00:00:00Z'}]};
 const storage={
  syncRead:async()=>structuredClone(p),
  syncMutate:fn=>{const op=queue.then(()=>{const next=structuredClone(p),r=fn(next);if(r.value!==undefined)p=r.value;return r.result});queue=op.catch(()=>{});return op}
 };
 const {validateConfig,normalizeConfig}=await import('../function/engine.mjs');
 const make=()=>createPriceSync({
  storage,validateConfig,normalizeConfig,now:()=>t,
  fetchImpl:async ids=>{
   calls++;lastIds=ids;
   if(fetchImpl)return fetchImpl(ids);
   const all=defaultResults();
   return Object.fromEntries((ids||SOURCES.map(s=>s.id)).map(id=>[id,all[id]]));
  }
 });
 const sync=make();
 return {
  sync,make,storage,now:()=>t,at:value=>t=Date.parse(value),advance:ms=>t+=ms,
  calls:()=>calls,lastIds:()=>lastIds,raw:()=>structuredClone(p),
  edit:fn=>storage.syncMutate(x=>{const value=applyPriceEdit(x,fn,normalizeConfig);value.revision++;return {value,result:true}})
 };
}

test('parsePiterparket parses rustic/natur/select 420x70x15 and ignores price-old and scripts',()=>{
 const rustic=SOURCE_BY_ID.get('woods/rustic');
 const natur=SOURCE_BY_ID.get('woods/natur');
 const select=SOURCE_BY_ID.get('woods/radial');
 assert.equal(parsePiterparket(piterHtml('Штучный паркет Дуб Рустик 420*70*15','2 450','4 900'),rustic).price,2450);
 assert.equal(parsePiterparket(piterHtml('Паркет Дуб Натур 420×70×15','2&nbsp;950,50','5 100'),natur).price,2950.5);
 assert.equal(parsePiterparket(piterHtml('Паркет Дуб Селект 420x70x15','5 900','7 200'),select).price,5900);
 // Cyrillic х in dimensions + price-old appearing before price-current
 assert.equal(parsePiterparket(piterHtml('Паркет Дуб Натур 420х70х15','2 890','3 500'),natur).price,2890);
 // Fails closed on price-old only, wrong H1, ambiguous prices, script-only price, out of range
 assert.throws(()=>parsePiterparket('<html><h1>Паркет Дуб Рустик 420*70*15</h1><div class="price-old"><strong>2400</strong></div></html>',rustic));
 assert.throws(()=>parsePiterparket(piterHtml('Паркет Ясень Рустик 420*70*15','2 450'),rustic));
 assert.throws(()=>parsePiterparket(piterHtml('Паркет Дуб Рустик 210*70*15','2 450'),rustic));
 assert.throws(()=>parsePiterparket('<html><h1>Паркет Дуб Рустик 420*70*15</h1><div class="price-current"><strong>2400</strong></div><div class="price-current"><strong>2600</strong></div></html>',rustic));
 assert.throws(()=>parsePiterparket('<html><h1>Паркет Дуб Рустик 420*70*15</h1><script><div class="price-current"><strong>2400</strong></div></script></html>',rustic));
 assert.throws(()=>parsePiterparket(piterHtml('Паркет Дуб Рустик 420*70*15','99'),rustic));
});

test('parseParquetsale parses single and dual packs and ignores stub content="15150" attribute',()=>{
 const glue=SOURCE_BY_ID.get('items/glue');
 const eco=SOURCE_BY_ID.get('finishes/eco');
 const premium=SOURCE_BY_ID.get('finishes/premium');
 const royalmatt=SOURCE_BY_ID.get('finishes/royalmatt');
 const putty=SOURCE_BY_ID.get('items/putty');
 const primer=SOURCE_BY_ID.get('items/primer');

 assert.equal(parseParquetsale(parquetHtml('Клей Berger Bond M1X',[['Объем: 7 кг','11 200 ₽','15150'],['Объем: 14 кг','21 500 ₽','15150']]),glue).price,11200);
 assert.equal(parseParquetsale(parquetHtml('Лак Berger Aqua-Seal SmartHome',[['Объем: 5 л','18 900','15150'],['Объем: 1 л','4 200','15150']]),eco).price,18900);
 assert.equal(parseParquetsale(parquetHtml('Лак Berger Aqua-Seal CeramicStar',[['Объем: 5,5 л','31 400','15150']]),premium).price,31400);
 assert.equal(parseParquetsale(parquetHtml('Лак Berger Aqua-Seal 2KPU RoyalMat',[['Объем: 5,5 л','36 400','15150']]),royalmatt).price,36400);
 assert.equal(parseParquetsale(parquetHtml('2-х компонентный полиуретановый лак Berger Aqua-Seal 2KPU NaturalWhite',[['Объем: 5,5 л','36 400 ₽','15150']]),royalmatt).price,36400);

 const pafukiRes=parseParquetsale(parquetHtml('Berger Aqua-Seal Pafuki',[['Объем: 5 л','14&nbsp;400 ₽','15150'],['Объем: 1 л','3 250 ₽','15150']]),putty);
 assert.equal(pafukiRes.price,14400);
 assert.equal(pafukiRes.smallPrice,3250);

 const primerRes=parseParquetsale(parquetHtml('Грунтовка Berger Bond Primer P',[['Объем: 5,5 кг','22 650','15150'],['Объем: 1,1 кг','5 250','15150']]),primer);
 assert.equal(primerRes.price,22650);
 assert.equal(primerRes.smallPrice,5250);

 // Nested <div> inside .volume__text (as on live parquetsale.ru pages)
 const nestedHtml=`<html><h1>Лак Berger Aqua-Seal SmartHome</h1>
  <div class="volume__item">
   <div class="volume__text"><div class="volume__title">SmartHome полуматовый</div><div class="volume__size">Объем : 5.000 л</div></div>
   <span class="volume__price" content="15150">19 450 ₽</span>
  </div>
  <div class="volume__item">
   <div class="volume__text"><div class="volume__title">SmartHome полуматовый</div><div class="volume__size">Объем : 1.000 л</div></div>
   <span class="volume__price" content="15150">4 300 ₽</span>
  </div></html>`;
 assert.equal(parseParquetsale(nestedHtml,eco).price,19450);

 const nestedPutty=`<html><h1>Шпаклёвка Berger Aqua-Seal Pafuki</h1>
  <div class="volume__item"><div class="volume__text"><div class="v-name">Pafuki</div><div class="v-vol">Объем : 5.000 л</div></div><span class="volume__price" content="15150">14 400</span></div>
  <div class="volume__item"><div class="volume__text"><div class="v-name">Pafuki</div><div class="v-vol">Объем : 1.000 л</div></div><span class="volume__price" content="15150">3 250</span></div></html>`;
 assert.deepEqual(parseParquetsale(nestedPutty,putty),{ok:true,price:14400,smallPrice:3250,source:putty.url});

 // Fails closed on missing small pack, wrong H1, conflicting prices, or price only in content attribute
 assert.throws(()=>parseParquetsale(parquetHtml('Berger Aqua-Seal Pafuki',[['Объем: 5 л','14 400','15150']]),putty));
 assert.throws(()=>parseParquetsale(parquetHtml('Другой товар',[['Объем: 5 л','14 400','15150'],['Объем: 1 л','3 250','15150']]),putty));
 assert.throws(()=>parseParquetsale(parquetHtml('Berger Aqua-Seal Pafuki',[['Объем: 5 л','14 400'],['Объем: 5 л','15 000'],['Объем: 1 л','3 250']]),putty));
 assert.throws(()=>parseParquetsale(parquetHtml('Клей Berger Bond M1X',[['Объем: 7 кг','','15150']]),glue));
});

test('default intervalDays is 3, configurable 1..30, validated and used in nextSchedule',async()=>{
 assert.equal(initialSync().intervalDays,3);
 assert.equal(DEFAULT_INTERVAL_DAYS,3);
 assert.equal(new Date(nextSchedule(Date.parse('2026-11-30T04:00:00Z'))).toISOString(),'2026-12-01T03:00:00.000Z');
 assert.equal(new Date(nextSchedule(Date.parse('2026-11-06T03:00:00Z'),3)).toISOString(),'2026-11-09T03:00:00.000Z');
 assert.equal(new Date(nextSchedule(Date.parse('2026-11-06T02:00:00Z'),1)).toISOString(),'2026-11-06T03:00:00.000Z');

 const f=await fixture();
 assert.equal((await f.sync.status()).intervalDays,3);
 for(const bad of [0,-1,31,2.5,'3',NaN]){
  await assert.rejects(f.sync.configure(1,true,bad),e=>e.status===422);
 }
 const st=await f.sync.configure(1,false,7);
 assert.equal(st.enabled,false);assert.equal(st.intervalDays,7);
 const st2=await f.sync.configure(st.revision,true,5);
 assert.equal(st2.enabled,true);assert.equal(st2.intervalDays,5);
});

test('manual mode previews all 9 items or single item without changing draft/published',async()=>{
 const f=await fixture(),before=f.raw();
 assert.equal((await f.sync.status()).enabled,false);
 const st=await f.sync.check();
 assert.equal(f.calls(),1);assert.equal(f.lastIds().length,9);
 assert.deepEqual(f.raw().draft,before.draft);assert.deepEqual(f.raw().published,before.published);
 assert.equal(st.lastPrice,10800);
 assert.equal(st.items.find(x=>x.id==='items/putty').lastSmallPrice,3300);
 assert.equal(st.items.find(x=>x.id==='items/primer').lastSmallPrice,5300);
 // Single item check & invalid itemId check
 f.advance(61000);
 await f.sync.check(true,'woods/natur');
 assert.deepEqual(f.lastIds(),['woods/natur']);
 await assert.rejects(f.sync.check(true,'unknown/item'),e=>e.status===400);
});

for(const area of [false,true])test('automatic check updates all 9 items in one version, preserving area mode and unrelated draft edits; area='+area,async()=>{
 const f=await fixture({area});
 await f.sync.configure(1,true,3);
 // Edit unrelated item (ply-sheet) — must NOT disable sync and must stay in draft only
 await f.edit(p=>{p.draft.items.find(x=>x.id==='ply-sheet').price=2450;return p});
 assert.equal((await f.sync.status()).enabled,true);
 const before=f.raw();
 await f.sync.check();
 const p=f.raw();
 assert.equal(p.published.version,2);
 assert.equal(p.published.config.woods.find(x=>x.id==='natur').price,2850);
 assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10800);
 assert.equal(p.published.config.finishes.find(x=>x.id==='royalmatt').price,37000);
 assert.equal(p.published.config.items.find(x=>x.id==='putty').price,14800);
 assert.equal(p.published.config.items.find(x=>x.id==='putty').smallPackPrice,3300);
 assert.equal(p.published.config.items.find(x=>x.id==='primer').price,23000);
 assert.equal(p.published.config.items.find(x=>x.id==='primer').smallPackPrice,5300);
 if(area){
  const g=p.published.config.items.find(x=>x.id==='glue');assert.equal(g.areaPrice,10800*g.consumption);
  const eco=p.published.config.finishes.find(x=>x.id==='eco');assert.equal(eco.areaPrice,15400/eco.coverage);
 }
 assert.equal(p.draft.items.find(x=>x.id==='ply-sheet').price,2450);
 assert.equal(p.published.config.items.find(x=>x.id==='ply-sheet').price,before.published.config.items.find(x=>x.id==='ply-sheet').price);
 // Repeat check with same prices creates no new version
 f.advance(61000);
 await f.sync.check();
 assert.equal(f.raw().published.version,2,'unchanged prices create no new version');
});

test('partial errors (store failure, >30% jump on main or small pack, or manual draft on 1 item) skip only failing items and update the rest',async()=>{
 const f=await fixture({
  fetchImpl:async()=>{
   const all=defaultResults();
   all['woods/rustic']={ok:false,error:'Магазин недоступен (HTTP 503).',source:all['woods/rustic'].source};
   all['items/glue'].price=50000; // >30% jump
   all['items/putty'].smallPrice=9000; // >30% small pack jump
   return all;
  }
 });
 // Add manual draft on finishes/eco BEFORE enabling — enabling is allowed, eco is skipped on check
 await f.edit(p=>{p.draft.finishes.find(x=>x.id==='eco').price=15900;return p});
 await f.sync.configure(f.raw().revision,true,3);
 const st=await f.sync.check();
 const p=f.raw();
 assert.equal(p.published.version,2);
 // Failing/guarded/draft items keep old published prices and report per-item errors
 assert.equal(p.published.config.woods.find(x=>x.id==='rustic').price,2300);
 assert.match(st.items.find(x=>x.id==='woods/rustic').lastError,/503/);
 assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10000);
 assert.match(st.items.find(x=>x.id==='items/glue').lastError,/30%/);
 assert.equal(p.published.config.items.find(x=>x.id==='putty').price,14400);
 assert.equal(p.published.config.items.find(x=>x.id==='putty').smallPackPrice,3250);
 assert.match(st.items.find(x=>x.id==='items/putty').lastError,/30%/);
 assert.equal(p.published.config.finishes.find(x=>x.id==='eco').price,14950);
 assert.match(st.items.find(x=>x.id==='finishes/eco').lastError,/ручной черновик/);
 // Healthy items updated normally!
 assert.equal(p.published.config.woods.find(x=>x.id==='natur').price,2850);
 assert.equal(p.published.config.woods.find(x=>x.id==='radial').price,6100);
 assert.equal(p.published.config.finishes.find(x=>x.id==='premium').price,28500);
 assert.equal(p.published.config.finishes.find(x=>x.id==='royalmatt').price,37000);
 assert.equal(p.published.config.items.find(x=>x.id==='primer').price,23000);
 assert.equal(p.published.config.items.find(x=>x.id==='primer').smallPackPrice,5300);
 assert.ok(st.lastError);
});

test('manual edit to any tracked item pauses sync and invalidates in-flight fetch',async()=>{
 let resolve,started;
 const began=new Promise(r=>started=r);
 const f=await fixture({fetchImpl:()=>new Promise(r=>{resolve=r;started()})});
 await f.sync.configure(1,true,3);
 const pending=f.sync.check();
 await began;
 await f.edit(p=>{p.draft.woods.find(x=>x.id==='natur').price=2999;return p});
 resolve(defaultResults());
 await pending;
 assert.equal((await f.sync.status()).enabled,false);
 assert.equal(f.raw().draft.woods.find(x=>x.id==='natur').price,2999);
 assert.equal(f.raw().published.config.woods.find(x=>x.id==='natur').price,2750);
});

test('switching off or unrelated edit during in-flight fetch blocks stale automatic application',async()=>{
 let resolve,started;
 const began=new Promise(r=>started=r);
 const f=await fixture({fetchImpl:()=>new Promise(r=>{resolve=r;started()})});
 await f.sync.configure(1,true,3);
 const pending=f.sync.check();
 await began;
 await f.sync.configure(f.raw().revision,false);
 resolve(defaultResults());
 await pending;
 assert.equal((await f.sync.status()).enabled,false);
 assert.equal(f.raw().published.version,1);

 let resolve2,started2;
 const began2=new Promise(r=>started2=r);
 const f2=await fixture({fetchImpl:()=>new Promise(r=>{resolve2=r;started2()})});
 await f2.sync.configure(1,true,3);
 const pending2=f2.sync.check();
 await began2;
 await f2.edit(p=>{p.draft.items.find(x=>x.id==='ply-sheet').price++;return p});
 resolve2(defaultResults());
 await pending2;
 assert.equal(f2.raw().published.version,1);
 assert.match((await f2.sync.status()).lastError,/изменились/);
});

test('scheduled check obeys intervalDays (3 days), coordinates lease across instances, and stops when disabled',async()=>{
 const f=await fixture();
 await f.sync.configure(1,true,3);
 // Configured at 2026-11-06T02:00Z with intervalDays=3 -> nextAt = 2026-11-08T03:00Z
 await f.sync.scheduled();assert.equal(f.calls(),0);
 f.at('2026-11-06T03:00:00Z');await f.make().scheduled();assert.equal(f.calls(),0);
 f.at('2026-11-08T03:00:00Z');
 await Promise.all([f.sync.scheduled(),f.make().scheduled()]);
 assert.equal(f.calls(),1);
 // Next run must wait 3 days (until 2026-11-11T03:00Z)
 f.at('2026-11-09T03:00:00Z');await f.make().scheduled();assert.equal(f.calls(),1);
 f.at('2026-11-10T03:00:00Z');await f.make().scheduled();assert.equal(f.calls(),1);
 f.at('2026-11-11T03:00:00Z');await f.make().scheduled();assert.equal(f.calls(),2);
 // Disabled mode makes no scheduled requests
 await f.sync.configure(f.raw().revision,false);
 f.at('2026-11-14T03:00:00Z');await f.make().scheduled();assert.equal(f.calls(),2);
});

test('manual check rate limit and admin API auth, CSRF, intervalDays, and single-item check',async()=>{
 const f=await fixture(),pass='fixture-password-long',csrf='fixture';
 const h=createAdminHandler({storage:{getSession:async()=>({credential:digest(pass),csrf,expires:Date.now()+100000})},priceSync:f.sync,env:{ADMIN_ORIGIN:'https://admin.example',ADMIN_PASSWORD:pass}});
 const ev=(path,method,body,auth=true,token=true)=>({path,httpMethod:method,queryStringParameters:{view:'price-sync'},headers:{host:'admin.example',origin:'https://admin.example','content-type':'application/json',...(auth?{cookie:'__Secure-sk_admin='+'a'.repeat(64)}:{}),...(token?{'x-csrf-token':csrf}:{})},body:JSON.stringify(body)});
 assert.equal((await h(ev('/api/admin/config','GET',null,false))).statusCode,401);
 assert.equal((await h(ev('/api/admin/config','PUT',{enabled:true,revision:1,intervalDays:5},true,false))).statusCode,403);
 assert.equal((await h(ev('/api/admin/publish','POST',{action:'check'},true,false))).statusCode,403);
 const putBad=await h(ev('/api/admin/config','PUT',{enabled:true,revision:1,intervalDays:99}));
 assert.equal(putBad.statusCode,422);
 const putOk=await h(ev('/api/admin/config','PUT',{enabled:true,revision:1,intervalDays:7}));
 assert.equal(putOk.statusCode,200);
 assert.equal(JSON.parse(putOk.body).intervalDays,7);
 const postItem=await h(ev('/api/admin/publish','POST',{action:'check',itemId:'items/glue'}));
 assert.equal(postItem.statusCode,200);
 assert.deepEqual(f.lastIds(),['items/glue']);
 assert.equal(f.raw().published.version,2);
 assert.equal(f.raw().published.config.items.find(x=>x.id==='glue').price,10800);
 assert.equal(f.raw().published.config.woods.find(x=>x.id==='natur').price,2750,'single-item check updates only that item');
 // Rate limited within 60s
 const tooSoon=await h(ev('/api/admin/publish','POST',{action:'check'}));
 assert.equal(tooSoon.statusCode,429);
});

test('editing unrelated ply-sheet on legacy v16 config does not falsely disable sync',async()=>{
 const f=await fixture({
  mutateConfig:c=>{
   delete c.calcModelVersion;
   delete c.presets;
   c.woods[0].spec='280 × 70 мм';
   const putty=c.items.find(x=>x.id==='putty');delete putty.smallPackSize;delete putty.smallPackPrice;
   const primer=c.items.find(x=>x.id==='primer');primer.unit='m2';primer.consumption=1;primer.price=270;delete primer.packSize;delete primer.packUnit;delete primer.smallPackSize;delete primer.smallPackPrice;
  }
 });
 await f.sync.configure(1,true,3);
 const {normalizeConfig}=await import('../function/engine.mjs');
 // Simulate admin UI saving normalized v3 draft with only ply-sheet price changed
 await f.edit(p=>{
  const normDraft=normalizeConfig(p.draft);
  normDraft.items.find(x=>x.id==='ply-sheet').price=2500;
  return {...p,draft:normDraft};
 });
 assert.equal((await f.sync.status()).enabled,true,'unrelated edit over v16 must not disable sync');
});

test('putty without smallPackSize updates main pack cleanly without failing validateConfig; mismatched packSize is rejected',async()=>{
 const f=await fixture({
  mutateConfig:c=>{
   const putty=c.items.find(x=>x.id==='putty');
   delete putty.smallPackSize;
   delete putty.smallPackPrice;
   // Change glue packSize to mismatch 7 кг
   c.items.find(x=>x.id==='glue').packSize=14;
  }
 });
 await f.sync.configure(1,true,3);
 const st=await f.sync.check();
 const p=f.raw();
 const putty=p.published.config.items.find(x=>x.id==='putty');
 assert.equal(putty.price,14800);
 assert.equal(putty.smallPackSize,undefined);
 assert.equal(putty.smallPackPrice,undefined);
 assert.equal(st.items.find(x=>x.id==='items/putty').lastError,'');
 // Mismatched glue packSize is skipped with clear error
 assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10000);
 assert.match(st.items.find(x=>x.id==='items/glue').lastError,/не совпадает с магазином/);
});

test('single-item manual check preserves existing scheduled nextAt',async()=>{
 const f=await fixture();
 const configured=await f.sync.configure(1,true,3);
 const originalNextAt=configured.nextAt;
 assert.ok(originalNextAt>0);
 // Advance time by 1 day and manually check one item — nextAt must NOT shift
 f.advance(86400000);
 const afterSingle=await f.sync.check(true,'items/glue');
 assert.equal(afterSingle.nextAt,originalNextAt,'single-item manual check must preserve nextAt');
 // Full manual check updates nextAt
 f.advance(61000);
 const afterAll=await f.sync.check(true,null);
 assert.notEqual(afterAll.nextAt,originalNextAt);
});
