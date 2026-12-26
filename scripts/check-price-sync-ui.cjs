// Offline browser test. All API/storage/supplier responses are local fixtures.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),fn=root+'/cloud-functions/ydb-stage1/function';
const {createAdminHandler,digest}=require(fn+'/admin-app'),{createPriceSync,applyPriceEdit}=require(fn+'/price-sync');
const {SOURCES}=require(fn+'/price-sources');
(async()=>{
 const seed=JSON.parse(fs.readFileSync(root+'/config.seed.json'));
 let p={revision:1,draft:structuredClone(seed),published:{version:1,config:structuredClone(seed)},history:[{id:1,config:structuredClone(seed),created:'2026-11-01'}]},t=Date.parse('2026-11-06T02:00:00Z'),fetches=0;
 const {validateConfig,normalizeConfig}=await import(fn+'/engine.mjs');
 const storage={
  syncRead:async()=>structuredClone(p),
  syncMutate:async f=>{const copy=structuredClone(p),r=f(copy);if(r.value!==undefined)p=r.value;return r.result},
  getSession:async()=>({csrf:'fixture',credential:digest('fixture-password-long'),expires:Date.now()+1000000}),
  state:async()=>structuredClone(p),
  list:async()=>({leads:[],newCount:0,next:null}),
  changeState:async(revision,f)=>{assert.equal(p.revision,revision);p=applyPriceEdit(p,f,normalizeConfig);p.revision++}
 };
 const fixturePrices={
  'woods/rustic':{ok:true,price:2400},
  'woods/natur':{ok:true,price:2850},
  'woods/radial':{ok:true,price:6100},
  'items/glue':{ok:true,price:10800},
  'finishes/eco':{ok:true,price:15400},
  'finishes/premium':{ok:true,price:28500},
  'finishes/royalmatt':{ok:true,price:37000},
  'items/putty':{ok:true,price:14400,smallPrice:3250},
  'items/primer':{ok:true,price:22650,smallPrice:5250}
 };
 const sync=createPriceSync({
  storage,validateConfig,normalizeConfig,now:()=>t,
  fetchImpl:async ids=>{
   fetches++;
   const list=ids&&ids.length?ids:SOURCES.map(s=>s.id);
   return Object.fromEntries(list.map(id=>[id,{...fixturePrices[id],source:SOURCES.find(s=>s.id===id).url}]));
  }
 });
 const handler=createAdminHandler({storage,priceSync:sync,validateConfig,normalizeConfig,env:{ADMIN_ORIGIN:'https://admin.example',ADMIN_PASSWORD:'fixture-password-long'}});
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1300,height:1100}});
 const errors=[];context.on('page',x=>x.on('pageerror',e=>errors.push(e.message)));
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  const r=await handler({path:u.pathname,httpMethod:req.method(),queryStringParameters:Object.fromEntries(u.searchParams),headers:{...req.headers(),host:'admin.example',cookie:'__Secure-sk_admin='+'a'.repeat(64)},body:req.postData()});
  if(r)return route.fulfill({status:r.statusCode,headers:r.headers,body:r.body});
  return route.abort();
 });
 const page=await context.newPage();await page.goto('https://admin.example/admin');await page.waitForSelector('#lead-grid');
 const nav=await page.locator('#navigation button').allTextContents();
 assert.deepEqual(nav.slice(1),['Паркет','Материалы','Работы','Калькулятор','Обновление цен','История цен','Примеры работ','Настройки']);
 const openSection=async id=>{
  if(await page.locator('#menu-toggle').isVisible())await page.locator('#menu-toggle').click();
  const root=['glues','putties','primers','finishes'].includes(id)?'items':id;
  await page.locator('#navigation [data-section='+root+']').click();
  if(root!==id)await page.locator('#section-tabs [data-section='+id+']').click();
 };
 await openSection('items');
 assert.deepEqual(await page.locator('#section-tabs button').allTextContents(),['Фанера и расходники','Клей','Грунтовка','Шпаклёвка','Лак']);
 await openSection('presets');
 assert.deepEqual(await page.locator('#section-tabs button').allTextContents(),['Комплектации','Что сейчас на полу','Основание под паркет','Правила расчёта']);
 for(const [section,ids]of [['glues',['glue','ply-glue']],['putties',['putty']],['primers',['primer']],['work',seed.items.filter(x=>x.kind==='work').map(x=>x.id)],['items',['ply-sheet','hardware','abrasives','level-mix']]]){
  await openSection(section);const actual=await page.locator('#content tbody td:first-child strong').allTextContents();assert.deepEqual(actual,seed.items.filter(x=>ids.includes(x.id)).map(x=>x.name));
 }
 await openSection('glues');await page.screenshot({path:(process.env.PRICE_SYNC_EVIDENCE_DIR||'/tmp')+'/sk-admin-glues-desktop.png'});
 await page.locator('#content tbody tr').filter({hasText:'Клей для паркета · Berger M1X'}).getByRole('button',{name:'Копия',exact:true}).click();
 await page.getByLabel('Название на сайте',{exact:true}).fill('Другой материал');
 await page.locator('#editor-form button[type=submit]').click();
 assert.equal(await page.locator('#content tbody tr').count(),3);assert.equal(p.draft.items.length,seed.items.length);
 await page.locator('#save-draft').click();await page.waitForTimeout(100);
 assert.equal(p.draft.items.find(x=>x.name==='Другой материал').adminCategory,'glues');assert.equal(p.published.config.items.length,seed.items.length);
 await openSection('work');assert.equal(await page.getByRole('button',{name:'+ Добавить работу',exact:true}).count(),0);assert.equal(await page.locator('#content tbody button').filter({hasText:'Копия'}).first().isDisabled(),true);
 await openSection('primers');await page.getByRole('button',{name:'+ Добавить материал',exact:true}).click();await page.getByLabel('Название на сайте',{exact:true}).fill('Новый тестовый состав');await page.locator('#editor-form button[type=submit]').click();await page.locator('#save-draft').click();await page.waitForTimeout(100);
 assert.equal(p.draft.items.find(x=>x.name==='Новый тестовый состав').adminCategory,'primers');
 await openSection('price-sync');
 await page.getByRole('button',{name:'Проверить цены в магазинах',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#content').textContent.includes('10\u00a0800'));
 assert.equal(fetches,1);assert.equal(p.published.version,1);assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10000);
 await page.getByRole('checkbox',{name:'Автоматически обновлять цены в калькуляторе'}).check();
 await page.getByRole('button',{name:'Проверить и обновить все сейчас',exact:true}).waitFor();
 t+=61000;
 await page.getByRole('button',{name:'Проверить и обновить все сейчас',exact:true}).click();
 await page.waitForTimeout(100);
 assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10800);assert.equal(p.published.version,2);
 await page.screenshot({path:(process.env.PRICE_SYNC_EVIDENCE_DIR||'/tmp')+'/sk-price-sync-enabled.png'});
 await page.locator('.price-sync-table tbody tr').filter({hasText:'Клей для паркета · Berger M1X'}).getByRole('button',{name:'Вручную',exact:true}).click();
 await page.getByLabel('Стоимость упаковки, ₽',{exact:true}).fill('11200');
 await page.locator('#editor-form button[type=submit]').click();await page.locator('#save-draft').click();await page.waitForTimeout(100);
 assert.equal(p.priceSync.enabled,false);assert.equal(p.draft.items.find(x=>x.id==='glue').price,11200);assert.equal(p.published.config.items.find(x=>x.id==='glue').price,10800);
 await page.locator('#preview').click();await page.locator('#publish-confirm').check();await page.locator('#publish').click();await page.waitForTimeout(100);
 assert.equal(p.published.config.items.find(x=>x.id==='glue').price,11200);
 await openSection('price-sync');
 await page.getByRole('checkbox',{name:'Автоматически обновлять цены в калькуляторе'}).check();
 await page.getByRole('button',{name:'Проверить и обновить все сейчас',exact:true}).waitFor();
 await openSection('glues');
 const row=page.locator('tr').filter({hasText:'Клей для паркета · Berger M1X'});
 await row.getByRole('button',{name:'Изменить',exact:true}).click();
 await page.getByLabel('Стоимость упаковки, ₽',{exact:true}).fill('11500');
 await page.locator('#editor-form button[type=submit]').click();await page.locator('#save-draft').click();await page.waitForTimeout(100);
 assert.equal(p.priceSync.enabled,false,'ordinary material edit must pause sync');
 await page.setViewportSize({width:390,height:1000});
 await openSection('price-sync');
 await page.getByRole('button',{name:'Проверить цены в магазинах',exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:(process.env.PRICE_SYNC_EVIDENCE_DIR||'/tmp')+'/sk-price-sync-manual-mobile.png'});
 assert.deepEqual(errors,[]);
 console.log('PASS real UI/service flow: manual preview, enable/update, manual price edit/publish, automatic pause, responsive layout; supplier requests='+fetches);
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
