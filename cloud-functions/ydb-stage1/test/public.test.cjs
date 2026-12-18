const {test}=require('node:test');const assert=require('node:assert/strict');const {createPublicHandler,intakeEnabled}=require('../function/public-app');const seed=require('../function/config.seed.json');
const ORIGIN='https://alekssskorolev.github.io',ID='ee25f43f-5549-4170-8851-9b1ec2bd45b2';
const valid=()=>({requestId:ID,name:'Тестовая заявка',phone:'70000000000',comment:'Вымышленные данные для проверки',consent:true,consentVersion:'fixture-v1',photos:[]});
const ev=(b=valid(),extra={})=>({httpMethod:'POST',path:'/api/leads',headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(b),requestContext:{identity:{sourceIp:'192.0.2.7'}},...extra});
async function fixture(env={},gallery){let version=1;const orders=[],requests=new Map();const engine=await import('../function/engine.mjs');const storage={current:async()=>({version,config:seed}),lookupRequest:async id=>requests.get(id),limit:async()=>true,insertLeadOnce:async(order,id,fingerprint,expires)=>{if(requests.has(id))return {id:requests.get(id).id,created:false};orders.push(order);requests.set(id,{id:order.id,fingerprint,expires});return {id:order.id,created:true}}};const h=createPublicHandler({storage,gallery,env:{LEADS_ENABLED:'true',PRIVACY_OPERATOR_CONFIRMED:'yes',CONSENT_VERSION:'fixture-v1',ADMIN_ORIGIN:'https://admin.example.test',...env},calculate:engine.calculate,normalizeConfig:engine.normalizeConfig,now:()=>new Date('2026-01-01'),makeId:()=> 'fake-order'});return {h,orders,storage,changeVersion:()=>version++}}
const data=r=>JSON.parse(r.body);
for(const origin of [ORIGIN,'https://skparket.ru','https://admin.example.test'])test('public API supports configured site origin '+origin,async()=>{
 const f=await fixture();
 for(const path of ['/api/config','/api/gallery']){
  const r=await f.h(ev(undefined,{path,httpMethod:'GET',headers:{Origin:origin}}));
  assert.equal(r.statusCode,200);assert.equal(r.headers['Access-Control-Allow-Origin'],origin);assert.equal(r.headers.Vary,'Origin');assert.equal(r.headers['Access-Control-Allow-Credentials'],undefined);
 }
 const preflight=await f.h(ev(undefined,{httpMethod:'OPTIONS',headers:{Origin:origin}}));
 assert.equal(preflight.statusCode,204);assert.equal(preflight.headers['Access-Control-Allow-Origin'],origin);
 const submitted=await f.h(ev(valid(),{headers:{Origin:origin,'Content-Type':'application/json'}}));
 assert.equal(submitted.statusCode,201);assert.equal(f.orders.length,1);
});
for(const origin of ['http://skparket.ru','https://skparket.ru.evil.test','https://evil.test'])test('public API rejects untrusted origin '+origin,async()=>{
 const f=await fixture();
 for(const extra of [{path:'/api/config',httpMethod:'GET'},{httpMethod:'OPTIONS'},{}]){
  const r=await f.h(ev(valid(),{...extra,headers:{Origin:origin,'Content-Type':'application/json'}}));
  assert.equal(r.statusCode,403);assert.equal(r.headers['Access-Control-Allow-Origin'],undefined);
 }
 assert.equal(f.orders.length,0);
});
for(const env of [{},{LEADS_ENABLED:'true'},{LEADS_ENABLED:'true',PRIVACY_OPERATOR_CONFIRMED:'yes'},{LEADS_ENABLED:'true',PRIVACY_OPERATOR_CONFIRMED:'yes',CONSENT_VERSION:'x'}])test('intake defaults closed '+JSON.stringify(env),()=>assert.equal(intakeEnabled(env),false));
test('policy gate blocks writes even when enabled flag is true',async()=>{const f=await fixture({PRIVACY_OPERATOR_CONFIRMED:'no'});assert.equal((await f.h(ev())).statusCode,503);assert.equal(f.orders.length,0)});
test('config reads shared published state and declares photos disabled',async()=>{const f=await fixture();f.changeVersion();const r=await f.h(ev(undefined,{path:'/api/config',httpMethod:'GET'}));assert.equal(r.statusCode,200);assert.equal(data(r).version,2);assert.equal(data(r).photosEnabled,false);assert.equal(data(r).consentVersion,'fixture-v1')});
test('submission saved before acknowledgement and original text is preserved',async()=>{const f=await fixture();const b={...valid(),comment:"'; DROP TABLE orders; -- <script>test</script>"};const r=await f.h(ev(b));assert.equal(r.statusCode,201);assert.equal(f.orders.length,1);assert.equal(f.orders[0].comment,b.comment);assert.equal(f.orders[0].consent,true);assert.equal(f.orders[0].consentVersion,'fixture-v1');assert.equal(f.orders[0].consentAt.toISOString(),'2026-01-01T00:00:00.000Z');assert.equal(data(r).id,'fake-order')});
test('network retry acknowledges same committed order even after price change',async()=>{const f=await fixture();assert.equal((await f.h(ev())).statusCode,201);f.changeVersion();const r=await f.h(ev());assert.equal(r.statusCode,200);assert.equal(data(r).duplicate,true);assert.equal(f.orders.length,1)});
test('reused key with different data is rejected',async()=>{const f=await fixture();await f.h(ev());const r=await f.h(ev({...valid(),comment:'different'}));assert.equal(r.statusCode,409);assert.equal(f.orders.length,1)});
test('same payload sent concurrently has one stored order',async()=>{const f=await fixture();const replies=await Promise.all([f.h(ev()),f.h(ev())]);assert.deepEqual(replies.map(x=>x.statusCode).sort(),[200,201]);assert.equal(f.orders.length,1)});
for(const [name,patch] of [['missing consent',{consent:false}],['bad name',{name:[]}],['long name',{name:'a'.repeat(101)}],['bad phone',{phone:'123'}],['long comment',{comment:'a'.repeat(2001)}],['control character',{comment:'x\u0000'}],['photos',{photos:[{data:'abc'}]}],['photo type',{photos:{}}],['bad request id',{requestId:'bad'}],['honeypot',{website:'spam'}],['wrong consent version',{consentVersion:'old-policy'}]])test('rejects '+name,async()=>{const f=await fixture(),r=await f.h(ev({...valid(),...patch}));assert.ok(r.statusCode>=400&&r.statusCode<500,JSON.stringify(r));assert.equal(f.orders.length,0)});
test('unknown selection returns 422 not an internal database error',async()=>{const f=await fixture();const r=await f.h(ev({...valid(),selection:{area:'100'},version:1}));assert.equal(r.statusCode,422)});
const selection=()=>({area:35,wood:seed.defaults.woods,finish:seed.defaults.finishes,pattern:seed.defaults.patterns,base:seed.defaults.bases,foundation:seed.defaults.foundations,ownParquet:false,ownSupplies:false});
test('server ignores forged client total and calculates from published config',async()=>{const f=await fixture();const r=await f.h(ev({...valid(),selection:selection(),version:1,estimate:{total:[1,1]}}));assert.equal(r.statusCode,201);assert.ok(f.orders[0].estimate.total[0]>1);assert.equal(f.orders[0].estimate.priceVersion,1)});
test('stale price version rejected before save',async()=>{const f=await fixture();assert.equal((await f.h(ev({...valid(),selection:selection(),version:0}))).statusCode,409);assert.equal(f.orders.length,0)});
test('spoofed browser origin cannot write',async()=>{const f=await fixture();const r=await f.h(ev(valid(),{headers:{Origin:'https://evil.test','Content-Type':'application/json'}}));assert.equal(r.statusCode,403);assert.equal(r.headers['Access-Control-Allow-Origin'],undefined);assert.equal(f.orders.length,0)});
test('preflight allows content type without admin credentials',async()=>{const f=await fixture();const r=await f.h(ev(undefined,{httpMethod:'OPTIONS'}));assert.equal(r.statusCode,204);assert.equal(r.headers['Access-Control-Allow-Origin'],ORIGIN);assert.equal(r.headers['Access-Control-Allow-Credentials'],undefined)});
test('no origin cannot submit',async()=>{const f=await fixture();assert.equal((await f.h(ev(valid(),{headers:{'Content-Type':'application/json'}}))).statusCode,403)});
test('database-backed rate limit blocks request',async()=>{const f=await fixture();f.storage.limit=async()=>false;assert.equal((await f.h(ev())).statusCode,429);assert.equal(f.orders.length,0)});
test('malformed, oversized and non-JSON requests rejected',async()=>{const f=await fixture();for(const [extra,status]of [[{body:'{'},400],[{body:'x'.repeat(70000)},413],[{headers:{Origin:ORIGIN,'Content-Type':'text/plain'}},415]])assert.equal((await f.h(ev(valid(),extra))).statusCode,status)});
test('base64 integration requests work',async()=>{const f=await fixture();assert.equal((await f.h(ev(valid(),{body:Buffer.from(JSON.stringify(valid())).toString('base64'),isBase64Encoded:true}))).statusCode,201)});
test('commit failure gives no false success and leaks no internal data',async()=>{const f=await fixture();f.storage.insertLeadOnce=async()=>{throw Error('secret-database-error')};const r=await f.h(ev());assert.equal(r.statusCode,503);assert.ok(!r.body.includes('secret-database-error'));assert.equal(data(r).ok,false)});
test('phone normalized consistently',async()=>{const f=await fixture();assert.equal((await f.h(ev({...valid(),phone:'8 (900) 000-00-00'}))).statusCode,201);assert.equal(f.orders[0].phone,'79000000000')});
test('Telegram failure after database commit cannot fail a saved submission',async()=>{const f=await fixture();let notified=false,enqueued=false;const original=f.storage.insertLeadOnce;f.storage.insertLeadOnce=async(...args)=>{enqueued=args[4];return original(...args)};const handler=createPublicHandler({storage:f.storage,env:{LEADS_ENABLED:'true',PRIVACY_OPERATOR_CONFIRMED:'yes',CONSENT_VERSION:'fixture-v1'},telegram:{ready:()=>true,flush:async()=>{assert.equal(f.orders.length,1);notified=true;throw Error('provider failure')}}});const r=await handler(ev());assert.equal(r.statusCode,201);assert.equal(enqueued,true);assert.equal(notified,true);assert.ok(!r.body.includes('provider failure'))});
test('email is queued and flushed in parallel with MAX without failing submission; retry does not enqueue or flush again',async()=>{
 const f=await fixture();let writes=0,emailFlushes=0;
 const original=f.storage.insertLeadOnce;f.storage.insertLeadOnce=async(...args)=>{writes++;assert.equal(args[4],'max');assert.equal(args[5],true);return original(...args)};
 const handler=createPublicHandler({storage:f.storage,env:{LEADS_ENABLED:'true',PRIVACY_OPERATOR_CONFIRMED:'yes',CONSENT_VERSION:'fixture-v1'},email:{ready:()=>true,flush:async()=>{emailFlushes++;throw Error('SMTP transient failure')}},telegram:{ready:()=>'max',flush:async()=>{}},now:()=>new Date('2026-01-01')});
 assert.equal((await handler(ev())).statusCode,201);assert.equal((await handler(ev())).statusCode,200);assert.equal(writes,1);assert.equal(emailFlushes,1);assert.equal(f.orders.length,1);
});
test('gallery manifest is public but drafts and unapproved origins cannot retrieve photos',async()=>{const handler=createPublicHandler({storage:{},gallery:{manifest:async()=>({configured:false,items:[]}),image:async()=>{throw Object.assign(Error('Фотография не найдена'),{status:404,publicError:true})}}});const r=await handler(ev(undefined,{path:'/api/gallery',httpMethod:'GET'}));assert.equal(r.statusCode,200);assert.equal(data(r).configured,false);assert.equal((await handler(ev(undefined,{path:'/api/gallery/images/11111111-1111-4111-8111-111111111111',httpMethod:'GET'}))).statusCode,404);assert.equal((await handler(ev(undefined,{path:'/api/gallery',httpMethod:'GET',headers:{Origin:'https://evil.test'}}))).statusCode,403)});

test('phone display preserves original punctuation and canonical formatting retries stay idempotent',async()=>{const f=await fixture();const b={...valid(),phone:'+7 (911)987-67-55'};assert.equal((await f.h(ev(b))).statusCode,201);assert.equal(f.orders[0].phone,'79119876755');assert.equal(f.orders[0].rawPhone,b.phone);assert.equal((await f.h(ev({...b,phone:'89119876755'}))).statusCode,200);assert.equal(f.orders.length,1);assert.equal(f.orders[0].rawPhone,b.phone)});
test('GET /api/config normalizes legacy published config without mutating stored object',async()=>{const f=await fixture();const legacy=structuredClone(seed);delete legacy.calcModelVersion;delete legacy.presets;legacy.defaults.bases='screed';legacy.items=legacy.items.filter(x=>x.id!=='screed-level');const snap=JSON.stringify(legacy);f.storage.current=async()=>({version:16,config:legacy});const r=await f.h(ev(undefined,{path:'/api/config',httpMethod:'GET'}));assert.equal(r.statusCode,200);const cfg=data(r).config;assert.equal(cfg.calcModelVersion,4);assert.equal(cfg.defaults.bases,'flat-screed');assert.equal(cfg.presets.length,3);assert.ok(cfg.items.some(x=>x.id==='screed-level'));assert.equal(JSON.stringify(legacy),snap)});
test('selection accepts optional glue, putty, and preset fields and rejects malformed values',async()=>{
 const f=await fixture();
 const ok=await f.h(ev({...valid(),selection:{...selection(),glue:'glue',putty:'putty',preset:'standard'},version:1}));
 assert.equal(ok.statusCode,201);
 assert.equal(f.orders[0].estimate.preset,'Стандарт');
 assert.equal(f.orders[0].estimate.foundation,'Новая фанера 12 мм');
 assert.equal(f.orders[0].estimate.selection.glue,'glue');
 assert.equal(f.orders[0].estimate.selection.putty,'putty');
 assert.equal(f.orders[0].estimate.selection.preset,'standard');
 const bad=await f.h(ev({...valid(),requestId:'11111111-1111-4111-8111-111111111111',selection:{...selection(),glue:'BAD!'},version:1}));
 assert.equal(bad.statusCode,422);
});
test('selected works use the published snapshot, survive retries and participate in deduplication',async()=>{
 const works=[{n:174,id:ID,title:'Дуб'}];let calls=0;
 const {orders,h}=await fixture({},{selected:async numbers=>{
  calls++;if(calls>1)throw Object.assign(Error('Hidden'),{status:422});
  assert.deepEqual(numbers,[174]);return works;
 }});
 const submit=workNumbers=>h(ev({...valid(),workNumbers,works:[{title:'Injected'}]}));
 for(const bad of [null,1,'1',[0],[-1],[1000000],[1.5],['1'],[1,1],Array.from({length:51},(_,i)=>i+1)])assert.equal((await submit(bad)).statusCode,422);
 assert.equal(calls,0);
 assert.equal((await submit([174])).statusCode,201);
 assert.deepEqual(orders[0].works,works);assert.equal(orders[0].estimate,null);
 assert.equal((await submit([174])).statusCode,200);assert.equal(calls,1);
 assert.equal((await submit([175])).statusCode,409);
 assert.equal((await h(ev({...valid(),requestId:'ee25f43f-5549-4170-8851-9b1ec2bd45b3',workNumbers:[175]}))).statusCode,422);
 assert.equal(orders.length,1);
});

test('a replaced picture must not silently substitute the selected image',async()=>{
 const {orders,h}=await fixture({},{selected:async()=>[{id:ID,n:174,title:'New'}]});
 const body={...valid(),workNumbers:[174]};
 assert.equal((await h(ev({...body,workIds:['11111111-1111-4111-8111-111111111111']}))).statusCode,422);
 assert.equal(orders.length,0);
 assert.equal((await h(ev({...body,workIds:[ID]}))).statusCode,201);
});
