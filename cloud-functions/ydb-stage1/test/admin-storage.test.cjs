const {test}=require('node:test');const assert=require('node:assert/strict');
const {createAdminStorage}=require('../function/admin-storage');const {SchemeError,Aborted}=require('../function/node_modules/ydb-sdk/build/cjs/src/errors');
const seed=require('../function/config.seed.json');
test('initial migration handles SDK static statuses, creates only missing tables and seeds in transaction',async()=>{
 const tables=new Set(),calls=[];
 const s={describeTable:async n=>{if(!tables.has(n))throw new SchemeError('missing')},createTable:async(n,t)=>{assert.ok(t.columns.length>=2);tables.add(n)},beginTransaction:async()=>({id:'tx-1'}),executeQuery:async(q,p,tx)=>{calls.push(q);assert.equal(tx.txId,'tx-1');return {resultSets:[]}},commitTransaction:async x=>assert.equal(x.txId,'tx-1'),rollbackTransaction:async()=>{}};
 const d={tableClient:{withSession:async fn=>fn(s)}};const storage=createAdminStorage(async()=>d,seed);await storage.ensure();await storage.ensure();assert.equal(tables.size,7);assert.equal(calls.filter(x=>x.includes('UPSERT')).length,1);
});
test('migration does not hide permission failures as missing table',async()=>{const d={tableClient:{withSession:fn=>fn({describeTable:async()=>{throw Error('forbidden')}})}};await assert.rejects(createAdminStorage(async()=>d,seed).ensure(),/forbidden/)});
test('email job commits with the order and MAX job, and any email write failure rolls everything back',async()=>{
 const queries=[];let broken=false,committed=0,rolled=0;
 const s={describeTable:async()=>{},beginTransaction:async()=>({id:'atomic-email'}),executeQuery:async(q,p,tx)=>{assert.equal(tx.txId,'atomic-email');queries.push(q);if(broken&&q.includes('UPSERT INTO sk_email_outbox'))throw Error('email queue failure');return {resultSets:[]}},commitTransaction:async()=>committed++,rollbackTransaction:async()=>rolled++};
 const storage=createAdminStorage(async()=>({tableClient:{withSession:fn=>fn(s)}}),seed);await storage.ensure();queries.length=0;committed=0;
 const order={id:'fixture-email',created:new Date(),name:'Test',phone:'70000000000',comment:'',estimate:null,consentVersion:'fixture'};
 await storage.insertLeadOnce(order,'email-request','hash',Date.now()+86400000,'max',true);assert.equal(committed,1);assert(queries.some(q=>q.includes('INSERT INTO orders')));assert(queries.some(q=>q.includes('UPSERT INTO sk_max_outbox')));assert(queries.some(q=>q.includes('UPSERT INTO sk_email_outbox')));
 broken=true;await assert.rejects(storage.insertLeadOnce(order,'email-request-2','hash',Date.now()+86400000,'max',true),/email queue failure/);assert.equal(rolled,1);assert.equal(committed,1);
});
test('public request and order commit in the same transaction; no partial acknowledgement',async()=>{
 const queries=[],commits=[],rolled=[];let migrate=true;
 const s={describeTable:async()=>{},beginTransaction:async()=>({id:'atomic-tx'}),executeQuery:async(q,p,tx)=>{assert.equal(tx.txId,'atomic-tx');queries.push(q);return {resultSets:[]}},commitTransaction:async x=>commits.push(x.txId),rollbackTransaction:async x=>rolled.push(x.txId)};
 const d={tableClient:{withSession:async fn=>fn(s)}};const storage=createAdminStorage(async()=>d,seed);await storage.ensure();queries.length=0;commits.length=0;
 const saved=await storage.insertLeadOnce({id:'fake-id',created:new Date(),name:'Тестовая заявка',phone:'70000000000',comment:'test',estimate:null,consentVersion:'fixture'},'request-id','fingerprint',Date.now()+100000);
 assert.equal(saved.created,true);assert.equal(queries.filter(q=>q.includes('INSERT INTO orders')).length,1);assert.equal(queries.filter(q=>q.includes('UPSERT INTO sk_public_requests')).length,1);assert.equal(commits.length,1);assert.equal(rolled.length,0);
});
test('failure storing deduplication key rolls back the order transaction',async()=>{
 const s={describeTable:async()=>{},beginTransaction:async()=>({id:'rollback-tx'}),executeQuery:async()=>({resultSets:[]}),commitTransaction:async()=>{},rollbackTransaction:async()=>{}};
 const d={tableClient:{withSession:async fn=>fn(s)}};const storage=createAdminStorage(async()=>d,seed);await storage.ensure();let rolled=0,committed=0;
 s.executeQuery=async q=>{if(q.includes('UPSERT INTO sk_public_requests'))throw Error('write failure');return {resultSets:[]}};s.rollbackTransaction=async()=>rolled++;s.commitTransaction=async()=>committed++;
 await assert.rejects(storage.insertLeadOnce({id:'fake',created:new Date(),name:'Тестовая заявка',phone:'70000000000',comment:'',estimate:null,consentVersion:'fixture'},'key','hash',Date.now()+10000),/write failure/);assert.equal(rolled,1);assert.equal(committed,0);
});
test('Telegram outbox is inserted in the order transaction and rolls back on failure',async()=>{
 const calls=[];let rolled=0,committed=0,broken=false;
 const s={describeTable:async()=>{},beginTransaction:async()=>({id:'atomic'}),executeQuery:async(q,p,tx)=>{assert.equal(tx.txId,'atomic');calls.push(q);if(broken&&q.includes('UPSERT INTO sk_telegram_outbox'))throw Error('outbox failure');return {resultSets:[]}},commitTransaction:async()=>committed++,rollbackTransaction:async()=>rolled++};
 const storage=createAdminStorage(async()=>({tableClient:{withSession:fn=>fn(s)}}),seed);await storage.ensure();calls.length=0;committed=0;
 const order={id:'fake',created:new Date(),name:'Test',phone:'70000000000',comment:'',estimate:null,consentVersion:'fixture'};
 await storage.insertLeadOnce(order,'k','h',Date.now()+86400000,true);assert.equal(calls.filter(x=>x.includes('UPSERT INTO sk_telegram_outbox')).length,1);assert.equal(committed,1);
 broken=true;await assert.rejects(storage.insertLeadOnce(order,'k2','h',Date.now()+86400000,true),/outbox failure/);assert.equal(rolled,1);assert.equal(committed,1);
});
test('MAX uses its own outbox in the lead transaction and rolls back if that write fails',async()=>{
 const queries=[];let broken=false,committed=0,rolled=0;
 const s={describeTable:async()=>{},beginTransaction:async()=>({id:'atomic-max'}),executeQuery:async(q,p,tx)=>{assert.equal(tx.txId,'atomic-max');queries.push(q);if(broken&&q.includes('UPSERT INTO sk_max_outbox'))throw Error('max queue failure');return {resultSets:[]}},commitTransaction:async()=>committed++,rollbackTransaction:async()=>rolled++};
 const storage=createAdminStorage(async()=>({tableClient:{withSession:fn=>fn(s)}}),seed);await storage.ensure();queries.length=0;committed=0;
 const order={id:'fixture-max',created:new Date(),name:'Test',phone:'70000000000',comment:'',estimate:null,consentVersion:'fixture'};
 await storage.insertLeadOnce(order,'max-request','hash',Date.now()+86400000,'max');assert.equal(committed,1);assert(queries.some(q=>q.includes('UPSERT INTO sk_max_outbox')));assert(!queries.some(q=>q.includes('UPSERT INTO sk_telegram_outbox')));
 broken=true;await assert.rejects(storage.insertLeadOnce(order,'max-request-2','hash',Date.now()+86400000,'max'),/max queue failure/);assert.equal(rolled,1);assert.equal(committed,1);
});

test('raw telephone and consent metadata commits in the same transaction as canonical order and idempotency key',async()=>{let metadata,orders=0;const consentAt=new Date('2026-12-10T11:00:00.000Z');const s={describeTable:async()=>{},beginTransaction:async()=>({id:'raw-phone'}),executeQuery:async(q,p,tx)=>{assert.equal(tx.txId,'raw-phone');if(q.includes('INSERT INTO orders')){orders++;assert.equal(p.$phone.value.textValue,'79119876755')}if(q.includes('UPSERT INTO sk_admin_state')&&p.$id.value.textValue==='fixture-phone')metadata=JSON.parse(p.$payload.value.textValue);return {resultSets:[]}},commitTransaction:async()=>{},rollbackTransaction:async()=>{}};const storage=createAdminStorage(async()=>({tableClient:{withSession:fn=>fn(s)}}),seed);await storage.insertLeadOnce({id:'fixture-phone',created:consentAt,name:'Fixture',phone:'79119876755',rawPhone:'+7 (911)987-67-55',comment:'',estimate:null,consent:true,consentAt,consentVersion:'skparket-pd-v4'},'phone-request','canonical-hash',Date.now()+86400000);assert.equal(orders,1);assert.equal(metadata.rawPhone,'+7 (911)987-67-55');assert.equal(metadata.revision,0);assert.equal(metadata.consent,true);assert.equal(metadata.consentAt,'2026-12-10T11:00:00.000Z');assert.equal(metadata.consentVersion,'skparket-pd-v4')});
test('gallery snapshot stays with order metadata, messenger job only needs numbers',async()=>{
 let metadata,job;
 const works=[{n:174,id:'ee25f43f-5549-4170-8851-9b1ec2bd45b2',title:'Дуб'}];
 const session={describeTable:async()=>{},beginTransaction:async()=>({id:'selected'}),commitTransaction:async()=>{},rollbackTransaction:async()=>{},
  executeQuery:async(q,p,tx)=>{
   assert.equal(tx.txId,'selected');
   if(q.includes('UPSERT INTO sk_admin_state')&&p.$id.value.textValue==='fixture-works')metadata=JSON.parse(p.$payload.value.textValue);
   if(q.includes('UPSERT INTO sk_max_outbox'))job=JSON.parse(p.$payload.value.textValue);
   return {resultSets:[]};
  }};
 const storage=createAdminStorage(async()=>({tableClient:{withSession:fn=>fn(session)}}),seed);
 await storage.insertLeadOnce({id:'fixture-works',created:new Date(),name:'Fixture',phone:'70000000000',comment:'',estimate:null,consentVersion:'fixture',works},'fixture-request','hash',Date.now()+86400000,'max',true);
 assert.deepEqual(metadata.works,works);assert.deepEqual(job.workNumbers,[174]);assert.equal(job.works,undefined);
});
