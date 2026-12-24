import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=process.argv[2]||'https://skparket.ru/',out=process.argv[3]||'seo-evidence/browser';
const baseline=process.argv[4]==='baseline',candidate=process.argv[4]==='candidate';
mkdirSync(out,{recursive:true});
const mocks=[];
async function auditContext(options={}){
 const context=await browser.newContext({...options,serviceWorkers:'block'});
 await routeCandidate(context);
 // Always intercept lead traffic, including query strings and preflights. Fail closed on any other write.
 await context.route('**/*',r=>{
  const req=r.request(),{pathname,hostname}=new URL(req.url());
  if(/^mc\.yandex\.(ru|com)$/.test(hostname)){
   if(req.resourceType()==='script')return r.fulfill({status:200,contentType:'text/javascript',body:'/* audit, no analytics */'});
   return r.abort();
  }
  if(/^\/api\/leads\/?$/.test(pathname)){
   const headers={'access-control-allow-origin':'https://skparket.ru','access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'Content-Type'};
   if(req.method()==='OPTIONS')return r.fulfill({status:204,headers});
   if(req.method()!=='POST')return r.abort();
   mocks.push(req.postDataJSON());
   return r.fulfill({status:200,headers,contentType:'application/json',body:'{"ok":true,"id":"seo-mock-only-no-record"}'});
  }
  return ['GET','HEAD','OPTIONS'].includes(req.method())?r.fallback():r.abort();
 });
 return context;
}
async function routeCandidate(context){
 if(!candidate)return;
 await context.route('https://skparket.ru/**',route=>{
  const path=new URL(route.request().url()).pathname,relative=path==='/'?'index.html':path.slice(1);
  const file=new URL('../docs/'+relative,import.meta.url);
  if(!existsSync(file))return route.continue();
  const ext=relative.split('.').at(-1),types={html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',svg:'image/svg+xml',webp:'image/webp',jpg:'image/jpeg',woff:'font/woff',woff2:'font/woff2',txt:'text/plain',xml:'application/xml'};
  return route.fulfill({status:200,contentType:types[ext]||'application/octet-stream',body:readFileSync(file)});
 });
}
const browser=await chromium.launch({headless:true});
// Measure real responses on the existing pages. Do not refetch images for sizing.
const checkNewGrid=candidate||!process.argv[4];
function monitorGrid(page){
 const sizes=[],bytes=[];
 const variant=value=>{
  const u=new URL(value);
  return u.pathname.startsWith('/api/gallery/images/')?u.searchParams.get('size'):null;
 };
 const request=req=>{
  const size=variant(req.url());
  if(size&&req.method()==='GET')sizes.push(size)
 };
 const response=res=>{
  if(variant(res.url())==='main'&&res.ok())bytes.push(res.body().then(body=>body.length,()=>null))
 };
 page.on('request',request);page.on('response',response);
 return async()=>{
  await page.evaluate(async()=>{
   await document.fonts.ready;
   await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
  });
  const viewport=page.viewportSize();
  assert.equal(await page.evaluate(()=>scrollY),0,'Initial gallery check must precede scrolling');
  assert.deepEqual(sizes,[],'No offscreen photos during hero load');
  const tiles=page.locator('#grid img');
  assert.equal(await tiles.count(),6);
  await tiles.first().scrollIntoViewIfNeeded();
  await tiles.last().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>[...document.querySelectorAll('#grid img')].every(el=>el.complete&&el.naturalWidth>0),null,{timeout:45000});
  const dimensions=await tiles.evaluateAll(images=>images.map(img=>({
   size:new URL(img.currentSrc).searchParams.get('size'),width:img.naturalWidth,height:img.naturalHeight
  })));
  for(const {size,width,height} of dimensions){
   assert.equal(size,'main');
   assert.ok(width>0&&height>0&&Math.max(width,height)<=1200,'Unexpected gallery size');
  }
  assert.ok(dimensions.some(x=>Math.max(x.width,x.height)>320),'Gallery should not contain only thumbnails');
  assert.deepEqual(sizes,Array(6).fill('main'),'One main request per tile, no full photos before opening');
  const lengths=await Promise.all(bytes);
  const totalBytes=lengths.length===6&&lengths.every(n=>n>0)?lengths.reduce((a,b)=>a+b,0):null;
  const report={viewport,dimensions,totalBytes};
  console.log('Gallery transfer',JSON.stringify(report));
  writeFileSync(out+'/gallery-'+viewport.width+'.json',JSON.stringify(report,null,2));
  page.off('request',request);page.off('response',response);
  await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}))
 }
}
async function checkPresets(page){
 const result=await page.evaluate(async()=>{
  const {config}=await window.skPublic.state;
  const {calculate,normalizeConfig}=await import('/engine.js');
  const rates=normalizeConfig(config);
  const presets=rates.presets.filter(p=>p.active);
  const patterns=rates.patterns.filter(p=>p.active&&!p.individual).slice(0,2);
  const get=id=>document.getElementById('sk-'+id);
  const initial=window.estimateSelection(),extras=get('extras').open;
  function check(ok,why){if(!ok)throw Error('Preset check: '+why)}
  function change(id,value){
   const el=get(id);
   if(el.type==='checkbox')el.checked=value;else el.value=value;
   el.dispatchEvent(new Event(id==='area'?'input':'change',{bubbles:true}));
  }
  function current(){
   const s=window.estimateSelection();
   check((s.preset||'manual')===get('preset').value,'wrong selection sent to form');
   const total=calculate(rates,s).total.map(n=>Math.round(n));
   const shown=get('total').textContent.replace(/\s/g,'').match(/\d+/g).map(Number);
   check(shown[0]===total[0]&&shown[shown.length-1]===total[1],'amount differs from engine');
   return s;
  }
  function unchanged(before,after,allowed){
   for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
    check(allowed.includes(k)||before[k]===after[k],'changed '+k);
   }
  }
  const report=[];
  try{
   check(initial.preset===presets.find(p=>p.isDefault)?.id,'published default');
   check(patterns.length===2,'two different patterns needed');
   change('area','37');
   for(const id of ['base','foundation']){
    const alternate=[...get(id).options].find(o=>o.value!==initial[id]&&o.value!=='ready');
    if(alternate)change(id,alternate.value);
   }
   const stable=current();
   for(const p of presets){
    const prices=[];
    for(const pattern of patterns){
     const radio=[...document.querySelectorAll('[name="sk-pattern"]')].find(r=>r.value===pattern.id);
     const before=current();radio.click();
     unchanged(before,current(),['pattern']);
     change('preset',p.id);
     const s=current();
     unchanged(stable,s,['wood','finish','pattern','preset']);
     check(s.preset===p.id&&s.pattern===pattern.id&&s.wood===p.wood&&s.finish===p.finish,'wrong pair or pattern for '+p.id);
     prices.push({pattern:s.pattern,total:get('total').textContent});
    }
    const label=id=>get(id).selectedOptions[0].textContent;
    report.push({preset:p.name,isDefault:!!p.isDefault,woodId:p.wood,wood:label('wood'),finishId:p.finish,finish:label('finish'),prices});
   }
   change('own',true);change('supplies',true);
   const owned=current();
   change('preset',presets[0].id);
   unchanged(owned,current(),['preset','wood','finish']);
   change('own',false);change('supplies',false);
   change('preset','manual');
   const manual=current();
   window.setPattern(patterns[0].id);
   unchanged(manual,current(),['pattern']);
   const other=rates.finishes.find(f=>f.active&&!presets.some(p=>p.wood===manual.wood&&p.finish===f.id));
   if(other){
    change('finish',other.id);
    const pair=current();check(!pair.preset&&pair.finish===other.id,'custom finish');
    window.setPattern(patterns[1].id);
    unchanged(pair,current(),['pattern']);
    change('finish',presets[0].finish);
    check(current().preset===presets[0].id,'matching pair');
   }
  }finally{
   change('own',initial.ownParquet);change('supplies',initial.ownSupplies);
   change('area',String(initial.area));change('base',initial.base);change('foundation',initial.foundation);
   change('preset',initial.preset||'manual');window.setPattern(initial.pattern);get('extras').open=extras;
  }
  unchanged(initial,current(),[]);
  return report;
 });
 console.log('Published presets',JSON.stringify(result));
}
// Reproduce the missing APIs and CSS features seen in older mobile browsers.
async function checkMobileFallbacks(){
 const phone=await auditContext({viewport:{width:390,height:844},deviceScaleFactor:2.4,isMobile:true,hasTouch:true});
 try{
  await phone.addInitScript(()=>{
   delete AbortSignal.timeout;delete window.structuredClone;delete Crypto.prototype.randomUUID;
   delete Object.hasOwn;delete String.prototype.replaceAll;
  });
  const mobile=await phone.newPage(),errors=[],auditGallery=monitorGrid(mobile);
  mobile.on('pageerror',err=>errors.push(err.message));
  // Exercise fallback declarations against candidate stylesheets before release.
  if(candidate)await mobile.route(/\/preview\/(?:style|calc)\.css(?:\?.*)?$/,route=>{
   const file=new URL('../docs'+new URL(route.request().url()).pathname,import.meta.url);
   const body=readFileSync(file,'utf8')
    .replace(/(?:min-|max-)?height:[^;{}]*[ds]vh[^;{}]*;?/g,'')
    .replace(/aspect-ratio:[0-9.\/]+(?=[;}])/g,'')
    .replaceAll('@supports not (aspect-ratio:1/1)','@media all')
    .replaceAll('@supports not (container-type:inline-size)','@media all')
    .replaceAll('@container','@unsupported-container');
   return route.fulfill({contentType:'text/css',body});
  });
  await mobile.goto(url,{waitUntil:'domcontentloaded'});
  await mobile.locator('#cookie-decline').click();
  await mobile.locator('#sk-area').waitFor({timeout:45000});
  await mobile.locator('#grid .tile .photo').first().waitFor({timeout:45000});
  await auditGallery();
  await mobile.setViewportSize({width:360,height:728});
  await mobile.evaluate(()=>document.fonts.ready);
  const bounds=await mobile.evaluate(()=>{
   const el=s=>document.querySelector(s),rect=s=>el(s).getBoundingClientRect();
   return {title:getComputedStyle(el('h1')).color,background:getComputedStyle(el('h1')).backgroundImage,
    header:rect('.mast').width,portraitOffset:rect('.portrait img').top-rect('.portrait').top,
    sceneOffset:rect('.scene.shown img').top-rect('.hero').top,overflow:document.documentElement.scrollWidth-innerWidth,
    cards:el('.sk-patterns').children.length,amount:el('#sk-total').textContent};
  });
  console.log('Mobile compatibility',bounds);
  assert.equal(bounds.header,360);assert.ok(bounds.overflow<=0);assert.ok(Math.abs(bounds.portraitOffset)<1);
  assert.ok(Math.abs(bounds.sceneOffset)<1);assert.equal(bounds.background,'none');assert.doesNotMatch(bounds.title,/transparent|, 0\)$/);
  assert.match(bounds.amount,/₽/);assert.ok(bounds.cards>0);
  await mobile.locator('#sk-area').fill('37');
  assert.notEqual(await mobile.locator('#sk-total').textContent(),bounds.amount);
  await mobile.locator('#sk-area').scrollIntoViewIfNeeded();
  await mobile.waitForSelector('.mast.scrolled');
  assert.deepEqual(errors,[]);
 }finally{await phone.close()}
}
let evidencePage;
try{
 const context=await auditContext({viewport:{width:1440,height:900}}),page=await context.newPage(),errors=[];
 const auditGallery=checkNewGrid?monitorGrid(page):null;
 evidencePage=page;
 page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR: '+e.message)});
 await page.goto(url,{waitUntil:'domcontentloaded'});
 // Published checks also run against the previous release before Pages updates.
 const redesigned=!baseline&&await page.locator('dialog#lightbox').count()===1;
 if(candidate)assert.ok(redesigned,'Built homepage must use the new calculator');
 const price=redesigned?'#sk-total':'#price',area=redesigned?'#sk-area':'#area';
 await page.waitForFunction(s=>document.querySelector(s)?.textContent.includes('₽'),price,{timeout:45000});
 const gallerySelector=redesigned?'#grid .tile .photo':baseline?'#works-track .gallery-has-photos':'#pf-rail button';
 await page.locator(gallerySelector).first().waitFor({state:'attached',timeout:45000});
 if(redesigned){
  if(checkNewGrid){await auditGallery();await checkPresets(page);await checkMobileFallbacks()}
  const lazy=await page.locator('#grid img').evaluateAll(es=>es.map(e=>e.loading));
  assert.equal(lazy.length,6,'Limit first render to six works');
  assert.ok(lazy.every(m=>m==='lazy'),'Gallery images must be lazy');
  assert.equal(await page.locator('#large[src]').count(),0,'No full image before opening a work');
  assert.ok(await page.locator('#cookie-notice').isVisible());
  await page.locator('#cookie-decline').click();
  assert.ok(await page.locator('#cookie-notice').isHidden());
  assert.equal(await page.locator('script[src*="mc.yandex."]').count(),0);
  await page.locator('#cookie-settings').click();
  assert.ok(await page.locator('#cookie-notice').isVisible());
  await page.locator('#cookie-ok').click();
  assert.ok(await page.locator('#cookie-notice').isHidden());
  assert.equal(await page.locator('script[src*="mc.yandex."]').count(),1);
  assert.ok(await page.locator('#master').isVisible());
  assert.ok(await page.locator('#contact').isVisible());
 }else if(!baseline)assert.equal(await page.locator('#pf-rail img[src]').count(),0,'Offscreen previews must remain unloaded');
 assert.equal(await page.locator('h1').count(),1);
 if(!baseline){assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://skparket.ru/');assert.equal(await page.locator('meta[name=robots]').count(),0);}
 writeFileSync(out+'/metadata.json',JSON.stringify({baseline,candidate,redesigned,url,title:await page.title(),meta:await page.locator('head meta,head link[rel=canonical]').evaluateAll(es=>es.map(e=>e.outerHTML))},null,2));
 const checks=[];
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:900});
  await page.locator(area).fill('20');await page.locator(area).dispatchEvent('change');
  const price20=await page.locator(price).textContent();
  await page.locator(area).fill('40');await page.locator(area).dispatchEvent('change');
  const price40=await page.locator(price).textContent();
  assert.match(price20,/₽/);assert.notEqual(price20,price40);assert.match(price40,/₽/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), 'Overflow at '+width);
  if(redesigned){
   if(width>990&&(candidate||!process.argv[4])){
    const rows=await page.evaluate(async()=>{
     await document.fonts.ready;
     const tops=selector=>Array.from(document.querySelectorAll(selector),e=>e.getBoundingClientRect().top);
     return [tops('.foot-bottom .legal > span'),tops('.foot-bottom .documents > *')];
    });
    for(const column of rows)assert.equal(column.length,3,'Footer rows at '+width);
    const [legal,documents]=rows;
    legal.forEach((y,i)=>{
     assert.ok(Math.abs(y-documents[i])<1,'Footer alignment at '+width+', row '+(i+1));
     if(i)assert.ok(y>legal[i-1]&&documents[i]>documents[i-1],'Distinct footer rows at '+width);
    });
   }
   const [left,right]=await page.locator('#grid .photo div').evaluateAll(async es=>{
    await document.fonts.ready;
    return es.slice(0,2).map(e=>{const {width,height,top,left}=e.getBoundingClientRect();return {width,height,top,left}});
   });
   assert.ok(left.width>0&&left.height>0&&right.width>0&&right.height>0);
   assert.ok(right.left>=left.left+left.width,'Non-overlapping gallery columns at '+width);
   assert.ok(Math.abs(left.top-right.top)<1,'Gallery top edges at '+width);
   assert.ok(Math.abs(left.width-right.width)<1,'Gallery columns at '+width);
  }else if(!baseline&&width>740){
   const [stageTop,tileTop]=await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return ['#pf-main','#pf-rail img'].map(selector=>{
     const rect=document.querySelector(selector).getBoundingClientRect();
     if(!rect.width||!rect.height)throw Error('Missing gallery dimensions for '+selector);
     return rect.top;
    });
   });
   assert.ok(Math.abs(stageTop-tileTop)<1,'Gallery top edges at '+width+' (stage '+stageTop+', tile '+tileTop+')');
  }
  checks.push({width,price20,price40,overflow:false});
 }
 await page.setViewportSize({width:390,height:900});
 await page.locator('#menu').click();assert.equal(await page.locator('#menu').getAttribute('aria-expanded'),'true');
 if(redesigned){
  assert.ok(await page.locator('#mobile').isVisible());
  await page.locator('#mobile .close').click();
  await page.waitForFunction(()=>document.querySelector('#menu')?.getAttribute('aria-expanded')==='false');
  await page.locator('.hero .next').click();
  assert.equal(await page.locator('#scene-pattern span').textContent(),'Разбежка');
  await page.locator('#scene-pattern').click();
  assert.equal(await page.locator('input[name="sk-pattern"]:checked').inputValue(),'straight');
  await page.locator('#works').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('#grid img')?.naturalWidth>0);
  assert.equal(await page.locator('#grid img[src]').count(),6,'Only the first six mobile tiles should load');
  const first=page.locator(gallerySelector).first();
  await first.click();
  await page.locator('#lightbox').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#large')?.naturalWidth>0);
  if(checkNewGrid)assert.equal(await page.locator('#large').evaluate(el=>new URL(el.currentSrc).searchParams.get('size')),'full');
  await page.keyboard.press('Escape');
  await page.locator('#lightbox').waitFor({state:'hidden'});
  await first.click();
  const before=await page.locator('#position').textContent();
  assert.ok((await page.locator('#caption').textContent()).trim());
  await page.locator('#lightbox .next').click();
  assert.notEqual(await page.locator('#position').textContent(),before);
  assert.ok((await page.locator('#caption').textContent()).trim());
  await page.keyboard.press('Escape');
  await page.locator('#more').click();
  assert.equal(await page.locator(gallerySelector).count(),12);
  await page.locator('#filters button').nth(1).click();
  const filteredCount=Number(await page.locator('#filters [aria-pressed=true] sup').textContent());
  assert.equal(await page.locator(gallerySelector).count(),Math.min(6,filteredCount));
  await page.locator('#filters button').first().click();
  assert.ok(await page.locator('a[href="tel:+79117982306"]').count());
  assert.ok(await page.locator('a[href="mailto:skparket@bk.ru"]').count());
  assert.equal(await page.locator('#consent').isChecked(),false);
  assert.equal(await page.locator('.agree a').count(),2);
  assert.equal(await page.locator('.form-privacy').count(),0);
  await page.locator('#grid .tile .round').first().click();
  assert.equal(await page.locator('#saved span').textContent(),'1');
  await page.locator('#picks [data-contact]').click();
  await page.locator('#chosen img').waitFor();
  if(checkNewGrid)assert.equal(await page.locator('#chosen img').evaluate(el=>new URL(el.src).searchParams.get('size')),'thumb');
  await page.locator('#chosen button[aria-label^="Убрать"]').click();
  assert.equal(await page.locator('#chosen img').count(),0);
  assert.equal(await page.locator('#saved span').textContent(),'0');
  await page.keyboard.press('Escape');
  await page.locator('#contact [data-contact]').click();
  assert.ok(await page.locator('#inquiry').isVisible());
  assert.equal(await page.locator('#estimate').isHidden(),true);
  await page.keyboard.press('Escape');
  await first.click();
  const workNumber=Number(await page.locator('#grid .round').first().getAttribute('data-id'));
  const kit=()=>page.evaluate(()=>{const {pattern,...rest}=window.estimateSelection();return rest});
  const beforeGallery=checkNewGrid?await kit():null;
  await page.locator('#use').click();
  if(checkNewGrid)assert.deepEqual(await kit(),beforeGallery,'Gallery changes pattern only');
  await page.locator('#sk-discuss').click();
  await page.locator('#chosen img').waitFor();
  assert.match(await page.locator('#estimate').textContent(),/40 м²/);
  assert.equal(await page.locator('#consent').isChecked(),false);
  assert.equal(await page.locator('#consent').evaluate(e=>e.checkValidity()),false);
  await page.locator('#letter [name="phone"]').fill('+7 000 000-00-00');
  await page.locator('#letter [name="client"]').fill('SEO mock');
  await page.locator('#send-request').click();
  assert.equal(mocks.length,0);
  await page.locator('#consent').check();
  await page.locator('#send-request').click();
  await page.locator('#letter[hidden]').waitFor({state:'attached'});
  assert.equal(await page.locator('#inquiry-title').textContent(),'Заявка отправлена');
  assert.equal(mocks.length,1);
  assert.ok(mocks[0].consent&&mocks[0].consentVersion&&mocks[0].requestId);
  assert.equal(mocks[0].selection.area,40);
  assert.equal(mocks[0].phone.replace(/\D/g,''),'70000000000');
  assert.ok(mocks[0].version!=null);
  assert.deepEqual(mocks[0].workNumbers,[workNumber]);
  assert.equal(mocks[0].workIds.length,1);
  assert.equal(await page.locator('#saved span').textContent(),'0');
  await page.keyboard.press('Escape');
 }else{
 await page.locator('#menu').click();
 await page.locator('#works').scrollIntoViewIfNeeded();
 console.log(JSON.stringify({stage:'before-lightbox',checks,errors,galleryCards:await page.locator(gallerySelector).count()}));
 if(!baseline){
  await page.waitForFunction(()=>document.querySelector('#pf-main')?.naturalWidth>0&&document.querySelector('#pf-rail img[src]')?.naturalWidth>0);
  assert.ok(await page.locator('#pf-rail img[src]').count()<=6,'Only visible mobile tiles should load');
 }
 await page.locator(baseline?'#works-track .photo-cell img':'#pf-open').first().click();
 await page.locator('#work-dialog').waitFor({state:'visible',timeout:10000});
 await page.keyboard.press('Escape');
 await page.locator(baseline?'#real-works-grid .photo-cell img':'#pf-open').first().click();
 await page.locator('#work-dialog').waitFor({state:'visible'});
 const drawingTitle=await page.locator('#work-photo-caption').textContent();
 if(await page.locator('#work-photo-next').isVisible()){
  await page.locator('#work-photo-next').click();
  assert.notEqual(await page.locator('#work-photo-caption').textContent(),drawingTitle);
 }
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('a[href="tel:+79117982306"]').count()>0,true);
 assert.equal(await page.locator('a[href="mailto:skparket@bk.ru"]').count()>0,true);
 assert.equal(await page.locator('#consent').isChecked(),false);
 assert.equal(await page.locator('.check a').count(),2);
 assert.equal(await page.locator('.form-privacy').count(),0);
 assert.equal(await page.locator('#cookie-notice').isVisible(),true);
 await page.locator('#cookie-ok').click();
 assert.equal(await page.locator('#cookie-notice').isVisible(),false);
 if(!baseline){
  assert.ok(await page.locator('#portfolio .pf-select').isVisible());
  await page.locator('#portfolio .pf-select').click();
  assert.equal(await page.locator('#pf-total').textContent(),'1');
  await page.locator('#pf-consult').click();
  await page.locator('#pf-picked img').waitFor();
  await page.locator('#pf-picked button[aria-label^="Убрать"]').click();
  assert.ok(await page.locator('#pf-picked').isHidden());
  await page.keyboard.press('Escape');
 }
 await page.locator('.request-call').first().click();
 assert.ok(await page.locator('#callback-dialog').isVisible());
 await page.locator('#consent').uncheck();
 assert.equal(await page.locator('#consent').evaluate(e=>e.checkValidity()),false);
 await page.locator('#phone').fill('+7 000 000-00-00');
 await page.locator('#client-name').fill('SEO mock');
 await page.locator('#contact-form button[type=submit]').click();
 assert.equal(mocks.length,0);
 await page.locator('#consent').check();
 await page.locator('#contact-form button[type=submit]').click();
 await page.locator('#contact-form.submitted').waitFor();
 assert.equal(mocks.length,1);
 await page.keyboard.press('Escape');
 }
 assert.deepEqual(errors,[]);

 if(!baseline){
  if(candidate||!process.argv[4])assert.equal(await page.locator('#published-rates').count(),0);
  await page.waitForFunction(()=>{const images=[...document.images].filter(e=>!e.closest('#pf-rail,#grid')||e.hasAttribute('src'));for(const e of images)if(e.loading!=='eager')e.loading='eager';return images.length>0&&images.every(e=>e.complete&&e.naturalWidth>0);},{},{timeout:60000});
  const choices=[];
  for(const dpr of [1,2,3]){
   const mobile=await auditContext({viewport:{width:390,height:900},javaScriptEnabled:false,deviceScaleFactor:dpr});
   const p=await mobile.newPage();
   p.on('response',r=>{if(r.url().includes('/assets/seo/'))console.log('Static photo',dpr,r.status(),r.url())});
   p.on('requestfailed',r=>{if(r.url().includes('/assets/seo/'))console.log('Photo error',dpr,r.failure(),r.url())});
   const image=p.locator('#real-works-grid .photo-cell img').first();
   await p.goto(url,{waitUntil:'domcontentloaded'});
   await image.waitFor();
   await image.scrollIntoViewIfNeeded();
   // Poll from Node. Page animation callbacks can stall when scripting is disabled.
   const deadline=Date.now()+30000;
   for(;;){
    const state=await image.evaluate(e=>({src:e.currentSrc,width:e.naturalWidth,complete:e.complete}));
    if(state.width>0&&state.complete)break;
    assert.ok(Date.now()<deadline,'Static gallery image unavailable: '+JSON.stringify(state));
    await new Promise(resolve=>setTimeout(resolve,100));
   }
   choices.push(await image.evaluate(e=>({dpr:devicePixelRatio,cssWidth:e.getBoundingClientRect().width,currentSrc:e.currentSrc,srcset:e.srcset})));
   await mobile.close();
  }
  assert.ok(choices.every(x=>x.srcset&&/-(400|800|1200)\.webp/.test(x.currentSrc)));
  const snapshot=await auditContext({javaScriptEnabled:false,viewport:{width:390,height:900}});
  const nojs=await snapshot.newPage();await nojs.goto(url,{waitUntil:'domcontentloaded'});
  assert.equal(await nojs.locator('#works .gallery-has-photos').count(),4);
  assert.equal(await nojs.locator('#works .gallery-has-photos img').count(),4);
  if(redesigned){
   assert.ok(await nojs.locator('#calculator').isVisible());
   assert.ok((await nojs.locator('#calculator').innerText()).trim());
   assert.ok(await nojs.locator('#contact a[href="tel:+79117982306"]').isVisible());
  }
  const staticPriceSection=await nojs.locator('#published-rates').count()>0;
  if(candidate||!process.argv[4])assert.equal(staticPriceSection,false);
  assert.doesNotMatch(await nojs.locator('#works').textContent(),/Здесь будет фото/);
  writeFileSync(out+'/nojs.html',await nojs.content());
  await nojs.screenshot({path:out+'/nojs.png',fullPage:true});await snapshot.close();
  const failed=await auditContext({viewport:{width:390,height:900}});
  await failed.route('**/api/config',r=>r.abort());await failed.route('**/api/gallery',r=>r.abort());
  const offline=await failed.newPage();await offline.goto(url,{waitUntil:'domcontentloaded'});
  if(redesigned){
   await offline.locator('#cookie-decline').click();
   await offline.locator('#calculator a[href="tel:+79117982306"]').waitFor();
   assert.equal(await offline.locator('#sk-discuss,#sk-total').count(),0);
   await offline.locator('#more').waitFor();
   assert.match(await offline.locator('#grid').textContent(),/Не удалось загрузить работы/);
   assert.equal(await offline.locator('#more').textContent(),'Загрузить ещё раз');
   assert.ok(await offline.locator('#saved').isHidden());
   assert.equal(await offline.locator('#grid img').count(),0);
   const retry=offline.waitForRequest('**/api/gallery');
   await offline.locator('#more').click();
   await retry;
   await offline.locator('#more').waitFor();
   assert.ok(await offline.locator('#saved').isHidden());
   assert.equal(await offline.locator('#grid .tile').count(),0);
  }else{
  await offline.waitForFunction(()=>document.querySelector('#price')?.textContent==='Расчёт недоступен');
  await offline.locator('#pf-open').waitFor();
  assert.equal(await offline.locator('#pf-rail button').count(),4);
  assert.equal(await offline.locator('#pf-number').textContent(),'№ 100');
  assert.ok(await offline.locator('#portfolio .pf-select').isHidden());
  assert.equal(await offline.locator('#pf-tabs button').first().textContent(),'Все · 4');
  assert.deepEqual(await offline.locator('#pf-tabs button').allTextContents(),['Все · 4','Ёлка · 2','Разбежка · 1','Шашка · 1']);
  const filter=offline.locator('#pf-tabs button').nth(1);
  await filter.click();
  assert.equal(await offline.locator('#pf-rail button').count(),Number((await filter.textContent()).split(' · ')[1]));
  assert.ok(await offline.locator('#pf-total').isHidden());
  assert.ok(await offline.locator('#discuss').isDisabled());
  assert.ok((await offline.locator('#price-sub').textContent()).includes('+7 911 798-23-06'));
  }
  writeFileSync(out+'/api-failure.html',await offline.content());await offline.screenshot({path:out+'/api-failure.png',fullPage:true});await failed.close();
  writeFileSync(out+'/image-choices.json',JSON.stringify(choices,null,2));
  console.log(JSON.stringify({noJavaScript:{cards:4,images:4,staticPriceSection},apiFailure:{tiles:redesigned?0:4,retry:redesigned,estimateDisabled:true},responsiveChoices:choices}));
 }

 assert.equal(mocks.length,1);
 assert.deepEqual(errors,[]);
 writeFileSync(out+'/dom.html',await page.content());
 writeFileSync(out+'/checks.json',JSON.stringify({url,checks,errors,galleryImages:await page.locator('#works img').count()},null,2));
 await page.screenshot({path:out+'/mobile.png',fullPage:true});
 console.log(JSON.stringify({url,checks,errors,menu:true,lightbox:true,contacts:true,consent:true,noRealLeadsSubmitted:true,mockedLeadSubmissions:mocks.length},null,2));
}finally{
 if(evidencePage){writeFileSync(out+'/final-dom.html',await evidencePage.content());await evidencePage.screenshot({path:out+'/final-screen.png',fullPage:true});console.log(JSON.stringify({stage:'finally',dialogs:await evidencePage.locator('dialog').evaluateAll(es=>es.map(e=>({id:e.id,open:e.open}))),metadata:await evidencePage.locator('head meta,head link[rel=canonical]').evaluateAll(es=>es.map(e=>e.outerHTML))}));}
 await browser.close()
}
