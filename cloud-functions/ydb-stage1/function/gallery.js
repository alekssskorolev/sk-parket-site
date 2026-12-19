'use strict';
const legacyWorks=require('./admin-public/legacy-works.json');
const importTitles=new Map([
 ['94459aad-80c6-47db-bc0e-c1cae8ab5af0',['1409.06.2009_re3','Плетёнка с тёмными вставками и фигурным фризом']],
 ['8bf7aa47-57d6-4738-b941-faa6a6db4767',['019_IMGP4580','Цветочные розетки на паркете ёлкой']],
 ['71d00e3b-6a02-4748-b624-7cd40f495c70',['001_4801.04.2007','Паркет с контрастными квадратами в гостиной']],
 ['a1dc1b9c-6478-400b-bd2f-d34d8619ac58',['002_3401.04.2007','Звёздный узор паркета в кабинете']],
 ['f3fe81a4-8286-46b5-b532-de42586ec646',['Обрамление камина','Цветочное обрамление лестницы']],
]);
const archive=require('./admin-public/portfolio-catalog.json');
// New uploads follow the contiguous curated set. Numbers never depend on sorting.
const lastReserved=archive.length;
const {randomUUID}=require('node:crypto');
let sharp;function imageEngine(){if(!sharp){sharp=require('sharp');sharp.cache({memory:16,files:0,items:32});sharp.concurrency(1)}return sharp}
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const fail=(status,message)=>{throw Object.assign(Error(message),{status,publicError:true})};
// Authenticate only with the Yandex Cloud service-account token supplied to this
// function in context.token. Official format: https://yandex.cloud/en/docs/functions/lang/nodejs/context
// Never fetch credentials from another provider, return them to clients, or persist them.
function createObjectStore({env=process.env,fetchImpl=fetch}={}){
 let accessToken;
 const ready=()=>/^skparket-gallery-[a-z0-9-]{3,45}$/.test(env.GALLERY_BUCKET||'');
 function credentials(runtimeContext){accessToken=runtimeContext?.token?.access_token}
 async function call(id,method,body,key='',signal){
  if(!/^(?:full|main|thumb|mail|original|catalog|part[0-9])?$/.test(key))fail(404,'Нет изображения');
  const suffix=!key?'.webp':key==='mail'?'/mail.jpg':'/'+key+(['main','thumb','full'].includes(key)?'.webp':'.bin');
  const type=suffix.endsWith('webp')?'image/webp':key==='mail'?'image/jpeg':'application/octet-stream';
  if(!ready())fail(503,'Хранилище фотографий пока не настроено');if(!ID.test(id))fail(404,'Фотография не найдена');
  if(typeof accessToken!=='string'||!accessToken)fail(503,'Нет доступа функции к хранилищу фотографий');
  let r;try{r=await fetchImpl('https://storage.yandexcloud.net/'+env.GALLERY_BUCKET+'/gallery/'+id+suffix,{method,body,headers:{Authorization:'Bearer '+accessToken,...(body?{'Content-Type':type}:{})},signal:signal||AbortSignal.timeout(12000),redirect:'error'})}catch{fail(503,'Хранилище фотографий временно недоступно')}
  if(method==='DELETE'&&r.status===404)return;
  if(!r.ok)fail(r.status===404?404:503,r.status===404?'Фотография не найдена':'Не удалось выполнить операцию с фотографией');
  if(method==='GET'){const data=Buffer.from(await r.arrayBuffer());if(data.length>1800000)fail(503,'Не удалось получить фотографию');return data}
 }
 return {ready,credentials,put:(id,data,key)=>call(id,'PUT',data,key),get:(id,key,signal)=>call(id,'GET',undefined,key,signal),delete:(id,key)=>call(id,'DELETE',undefined,key)};
}
async function convertImage(data,device=null){
 if(typeof data!=='string'||data.length<16||data.length>1900000||data.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))fail(422,'Не удалось прочитать фотографию. Добавьте JPEG, PNG или WebP.');
 const input=Buffer.from(data,'base64');if(input.length>1400000)fail(413,'Фотография слишком большая. Попробуйте уменьшенную копию.');
 try{const image=imageEngine()(input,{limitInputPixels:16000000,failOn:'warning'}),meta=await image.metadata();
  if(!['jpeg','png','webp'].includes(meta.format)||meta.pages>1||meta.width<320||meta.height<240)fail(422,'Нужно статичное фото JPEG, PNG или WebP размером от 320 × 240 пикселей.');
  const {data:bytes,info}=await image.rotate().resize({width:device==='mobile'?960:device==='desktop'?2400:2000,height:device==='mobile'?1600:2000,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).webp({quality:device?80:86,effort:4}).toBuffer({resolveWithObject:true});
  if(bytes.length>(device==='mobile'?250000:device==='desktop'?650000:1800000))fail(413,'Фото слишком сложное для загрузки. Попробуйте уменьшенную копию.');return {bytes,width:info.width,height:info.height};
 }catch(e){if(e.publicError)throw e;fail(422,'Файл повреждён или имеет неподдерживаемый формат. Нужен JPEG, PNG или WebP.');}
}
function createGallery({storage,objects=createObjectStore(),limits,now=()=>Date.now(),makeId=randomUUID}){
 const ready=()=>objects.ready();
  // Portfolio media are immutable. Replacing a picture changes the draft reference only.
 const categories=['Ёлка','Разбежка','Шашка','Плетёнка','Интерьеры','Геометрия','Розетки','Панно','Фризы и детали'];
 // Immutable snapshots live next to the photos. YDB commits only the active
 // references so thumbnail requests and hero updates never read/write a huge row.
 const snapshots=new Map();
 async function snapshot(ref){
  if(!ref)return blank();
  if(!snapshots.has(ref)){
   if(snapshots.size>=3)snapshots.delete(snapshots.keys().next().value);
   const request=objects.get(ref,'catalog').then(b=>{
    const data=JSON.parse(b.toString('utf8'));
    // Normalize only the initial imported captions, preserving later edits.
    for(const item of data.items){
     const correction=importTitles.get(item.id);
     if(correction&&item.title===correction[0])item.title=correction[1];
    }
    const previous='Художественный паркет';
    if(data.orders[previous]){
     for(const item of data.items)item.cats=[...new Set(item.cats.map(c=>c===previous?'Панно':c))];
     data.orders['Панно']=[...new Set([...(data.orders['Панно']||[]),...data.orders[previous]])];
     delete data.orders[previous];
    }
    for(const c of categories)data.orders[c]??=[];
    return data;
   });
   snapshots.set(ref,request);
   request.catch(()=>snapshots.delete(ref));
  }
  return snapshots.get(ref);
 }
 function visibleWorks(p){
  const items=p.items.filter(x=>!x.hidden).map(({n,id,title,cats})=>({n,id,title,cats}));
  const visible=new Set(items.map(x=>x.n));
  const orders=Object.fromEntries(categories.map(c=>[c,p.orders[c].filter(n=>visible.has(n))]));
  return {items,orders};
 }
 let visibility;
 async function imageState(){
  if(!visibility||visibility.expires<=now()){
   const value=storage.state();
   visibility={value,expires:now()+10000};
   value.catch(()=>{if(visibility?.value===value)visibility=null});
  }
  return visibility.value;
 }
 const blank=()=>({items:[],orders:Object.fromEntries(categories.map(c=>[c,[]])),next:lastReserved+1});
 const invalid=()=>fail(422,'Проверьте номера, фотографии, названия и порядок работ');
 const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
 function mediaKey(h){return [h.slice(0,8),h.slice(8,12),'4'+h.slice(13,16),'b'+h.slice(17,20),h.slice(20,32)].join('-')}
 async function uploadWork(payload){
  let stage='проверка файла';
  try{return await processWork(payload,name=>{stage=name})}
  catch(e){
   if(e.publicError)throw e;
   fail(503,'Не удалось завершить этап «'+stage+'». Повторите загрузку.');
  }
 }
 async function processWork({hash,data,index,count},step){
  step('проверка лимита');
  if(!ready())fail(503,'Хранилище недоступно');
  if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)||!Number.isInteger(count)||count<1||count>10||
    !Number.isInteger(index)||index<0||index>=count||typeof data!=='string'||!data.length||data.length>1600000||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data))invalid();
  if(limits&&!await limits.limit('portfolio-parts',2500,3600000,now()))fail(429,'Слишком много загрузок');
  step('проверка сохранённой фотографии');
  const id=mediaKey(hash),existing=await storage.media(id);
  if(existing){
   if(existing.portfolio&&existing.hash===hash&&existing.status==='ready')return {id,duplicate:true};
   fail(409,'Фотография уже обрабатывается');
  }
  step('запись части');
  const bytes=Buffer.from(data,'base64');
  if(index<count-1){
   await objects.put(id,bytes,'part'+index);
   return {part:index};
  }
  step('сборка оригинала');
  const chunks=[];
  for(let i=0;i<index;i++)chunks.push(await objects.get(id,'part'+i));
  const original=index?Buffer.concat([...chunks,bytes]):bytes;
  if(digest(original)!==hash)fail(422,'Не совпадает контрольная сумма файла');
  step('чтение оригинала');
  const input=imageEngine()(original,{limitInputPixels:24000000,failOn:'error'});
  const meta=await input.metadata().catch(invalid);
  if(!['jpeg','webp','png'].includes(meta.format)||meta.pages>1||Math.min(meta.width,meta.height)<200)invalid();
  const variants=[];
  for(const [key,size,q] of [['full',2048,87],['main',1200,84],['thumb',320,79],['mail',540,83]]){
   step('создание копии '+size+' пикселей');
   const image=input.clone().rotate().resize(size,size,{fit:'inside',withoutEnlargement:true}).flatten({background:'white'});
   let result=await (key==='mail'?image.jpeg({quality:q}):image.webp({quality:q,effort:2})).toBuffer({resolveWithObject:true});
   if(result.data.length>1800000)result=await image.webp({quality:72}).toBuffer({resolveWithObject:true});
   if(result.data.length>1800000)fail(413,'Фото слишком сложное');
   variants.push({key,...result});
  }
  step('сохранение фотографий');
  await objects.put(id,original,'original');
  await Promise.all(variants.map(v=>objects.put(id,v.data,v.key)));
  const {width,height}=variants[0].info;
  step('сохранение в каталоге');
  await storage.createMedia({id,status:'ready',portfolio:true,hash,format:meta.format,width,height,bytes:original.length,created:now()});
  await Promise.all(chunks.map((_,i)=>objects.delete(id,'part'+i).catch(()=>{})));
  return {id};
 }
 async function catalog(){
  const rows=archive;
  const known=new Map((await storage.mediaMany(rows.map(([h])=>mediaKey(h)))).filter(m=>m.portfolio&&m.status==='ready').map(m=>[m.hash,m.id]));
  return rows.map(([hash,n,cat,title])=>({hash,n,cat,title,id:known.get(hash)}));
 }
 function check(s,revision){if(s.revision!==revision)fail(409,'Галерея изменена в другой вкладке. Обновите страницу.')}
 function retire(s,ref){
  if(ref&&ref!==s.portfolioRef&&ref!==s.liveWorksRef)(s.retiredCatalogs??=[]).push({ref,after:now()+3600000});
 }
 async function assemble(revision){
  const before=await storage.state();check(before,revision);
  if(before.liveWorksRef)fail(409,'Подборка уже опубликована');
  const rows=await catalog();
  if(rows.some(x=>!x.id))fail(422,'В хранилище ещё нет всех фотографий подборки');
  const items=rows.map(({id,n,title,cat})=>({id,n,title,cats:[cat],hidden:false}));
  const orders=Object.fromEntries(categories.map(c=>[c,items.filter(x=>x.cats.includes(c)).map(x=>x.n)]));
  // Only the predefined complete set may replace the pre-launch draft.
  return commitWorks(revision,{items,orders,next:lastReserved+1},true);
 }
 async function saveWorks(revision,p){
  if(!Array.isArray(p?.items)||p.items.length>1500||!p.orders||Object.keys(p.orders).some(c=>!categories.includes(c)))invalid();
  const prev=await storage.state();check(prev,revision);
  const old=await snapshot(prev.portfolioRef);
  const numbers=new Set(),ids=new Set();
  const items=p.items.map(x=>{
   if(!x||!Number.isSafeInteger(x.n)||x.n<1||x.n>999999||numbers.has(x.n)||typeof x.id!=='string'||!ID.test(x.id)||ids.has(x.id)||
    typeof x.title!=='string'||!x.title.trim()||x.title.length>100||/[\x00-\x1f]/.test(x.title)||typeof x.hidden!=='boolean'||
    !Array.isArray(x.cats)||!x.cats.length||x.cats.length!==new Set(x.cats).size||x.cats.some(c=>!categories.includes(c)))invalid();
   numbers.add(x.n);ids.add(x.id);
   return {n:x.n,id:x.id,title:x.title.trim(),cats:x.cats,hidden:x.hidden};
  });
  if(old.items.some(x=>!numbers.has(x.n)))fail(422,'Скройте работу вместо удаления');
  // Archive numbers stay reserved even when only a handful of files are imported.
  // Existing slots may be edited or replaced, never reused for a different number.
  const previousNumbers=new Set(old.items.map(x=>x.n));
  const reserved=new Map(archive.map(([hash,n])=>[n,mediaKey(hash)]));
  for(const x of items){
   if(x.n<=lastReserved&&!previousNumbers.has(x.n)&&reserved.get(x.n)!==x.id)invalid();
  }
  const firstFree=Math.max(lastReserved+1,old.next);
  const additional=items.filter(x=>!previousNumbers.has(x.n)&&x.n>lastReserved);
  const next=firstFree+additional.length;
  if(additional.some(x=>x.n<firstFree||x.n>=next))invalid();
  const orders={};
  for(const cat of categories){
   const wanted=new Set(items.filter(x=>x.cats.includes(cat)).map(x=>x.n)),order=p.orders[cat]??[];
   if(!Array.isArray(order)||order.length!==wanted.size||order.some(n=>!wanted.delete(n)))invalid();
   orders[cat]=order;
  }
  // Ready portfolio objects cannot be deleted by GC or the legacy DELETE route.
  const unchanged=new Set(old.items.map(x=>x.id));
  const added=[...ids].filter(id=>!unchanged.has(id));
  const media=await storage.mediaMany(added);
  if(media.length!==added.length||media.some(m=>!m.portfolio||m.status!=='ready'))invalid();
  return commitWorks(revision,{items,orders,next});
 }
 async function commitWorks(revision,portfolio,initial=false){
  const ref=makeId(),payload=Buffer.from(JSON.stringify(portfolio));
  await objects.put(ref,payload,'catalog');
  try{
   await storage.mutate(async s=>{
    check(s,revision);
    const previous=s.portfolioRef;
    if(initial&&s.liveWorksRef)fail(409,'Подборка уже опубликована');
    if(initial&&previous&&!s.preLaunchRef)s.preLaunchRef=previous;
    s.portfolioRef=ref;s.revision++;
    if(previous!==s.preLaunchRef)retire(s,previous);
   });
  }catch(e){
   // A transport failure can mean commit succeeded. Only discard a proven conflict.
   if(e.publicError&&e.status===409){
    const current=await storage.state();
    if(ref!==current.portfolioRef&&ref!==current.liveWorksRef)await objects.delete(ref,'catalog').catch(()=>{});
   }
   throw e;
  }
  return state();
 }
 async function publishWorks(revision){
  await storage.mutate(async s=>{
   check(s,revision);if(!s.portfolioRef)invalid();
   const previous=s.liveWorksRef;
   s.liveWorksRef=s.portfolioRef;s.revision++;retire(s,previous);
  });
  visibility=null;
  return state();
 }
 async function selected(numbers){
  const s=await storage.state();
  const list=s.liveWorksRef?visibleWorks(await snapshot(s.liveWorksRef)).items:[];
  if(!s.liveWorksRef){
   for(const item of s.published?.items||[]){
    if(!item.visible)continue;
    for(const side of item.mode==='single'?['after']:['before','after']){
     const id=item[side],entry=legacyWorks[id];
     if(!entry)continue;
     const prefix=item.mode==='single'?'':side==='before'?'До — ':'После — ';
     list.push({n:entry[0],id,title:prefix+item.title});
    }
   }
  }
  return numbers.map(n=>{
   const work=list.find(x=>x.n===n);
   if(!work)fail(422,'Выбранная работа недоступна. Обновите страницу.');
   return {n,id:work.id,title:work.title};
  });
 }

 async function readPreview(id,signal){
  if(!legacyWorks[id])return objects.get(id,'mail',signal);
  const source=await objects.get(id,undefined,signal);
  return imageEngine()(source,{limitInputPixels:16000000}).resize(540,540,{fit:'inside',withoutEnlargement:true}).jpeg({quality:83}).toBuffer();
 }
 async function state(){
  const s=await storage.state(),portfolio=await snapshot(s.portfolioRef);
  return {...s,portfolio:{...portfolio,next:Math.max(lastReserved+1,portfolio.next)},ready:ready()};
 }
 async function validate(items,readMedia,complete=false){
  if(!Array.isArray(items)||items.length>50)fail(422,'В галерее может быть до 50 карточек');const ids=new Set(),clean=[];
  for(const x of items){if(!x||!ID.test(x.id)||ids.has(x.id))fail(422,'Неверный идентификатор карточки');ids.add(x.id);
   for(const [key,max]of [['title',100],['description',600]])if(typeof x[key]!=='string'||x[key].length>max||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(x[key]))fail(422,'Проверьте название и описание');
   if((complete&&x.visible&&!x.title.trim())||!['project','visualization'].includes(x.kind)||typeof x.visible!=='boolean')fail(422,'Укажите название и тип карточки');
   const mode=x.mode??'pair',placement=x.placement??'carousel';if(!['pair','single'].includes(mode)||!['carousel','grid'].includes(placement)||placement==='grid'&&mode!=='single')fail(422,'Проверьте формат и размещение карточки');
   for(const side of ['before','after']){const required=complete&&x.visible&&(mode==='pair'||side==='after');if(!x[side]&&!required)continue;if(!ID.test(x[side]||''))fail(422,mode==='single'?'Добавьте фотографию работы':'Добавьте обе фотографии: «До» и «После»');const m=await readMedia(x[side]);if(!m||m.status!=='ready')fail(422,'Фотография больше недоступна. Загрузите её заново.')}
   clean.push({id:x.id,title:x.title.trim(),description:x.description.trim(),kind:x.kind,visible:x.visible,mode,placement,before:x.before||null,after:x.after||null});
  }return clean;
 }
 async function save(revision,items){await storage.mutate(async(s,read)=>{if(s.revision!==revision)fail(409,'Галерея изменена в другой вкладке. Обновите её перед сохранением.');s.draft=await validate(items,read);s.revision++});return state()}
 async function publish(revision){if(!ready())fail(503,'Хранилище фотографий пока не настроено');await storage.mutate(async(s,read)=>{if(s.revision!==revision)fail(409,'Галерея изменена. Сначала обновите её.');const items=await validate(s.draft,read,true);s.revision++;s.published={revision:s.revision,updated:new Date(now()).toISOString(),items}});visibility=null;return state()}
 async function upload(data,heroDevice=null){if(heroDevice!==null&&!['desktop','mobile'].includes(heroDevice))fail(422,'Неверный тип экрана');if(!ready())fail(503,'Хранилище фотографий пока не настроено');if(limits&&!await limits.limit('gallery-upload',120,3600000,now()))fail(429,'Слишком много загрузок. Повторите позже.');
  const image=await convertImage(data,heroDevice),id=makeId(),m={id,heroDevice,width:image.width,height:image.height,bytes:image.bytes.length,created:now(),status:'uploading'};
  await storage.createMedia(m);try{await objects.put(id,image.bytes);return await storage.readyMedia(id)}catch(e){await remove(id).catch(()=>{});throw e}
 }
 async function remove(id){if(!ID.test(id||''))fail(404,'Фотография не найдена');const m=await storage.claimDelete(id);if(!m)fail(409,'Фотография используется в галерее');await objects.delete(id);await storage.deleteMedia(id);return {ok:true}}
 async function manifest(){const s=await storage.state();if(s.liveWorksRef)return {configured:true,items:[],portfolio:visibleWorks(await snapshot(s.liveWorksRef))};if(!s.published)return {configured:false,items:[]};const items=[],visible=s.published.items.filter(x=>x.visible),ids=[...new Set(visible.flatMap(x=>[x.before,x.after]).filter(Boolean))],all=storage.mediaMany?new Map((await storage.mediaMany(ids)).map(x=>[x.id,x])):null;
  for(const x of visible){const [b,a]=all?[all.get(x.before),all.get(x.after)]:await Promise.all([storage.media(x.before),storage.media(x.after)]);const mode=x.mode||'pair';if(!a||a.status!=='ready'||mode==='pair'&&(!b||b.status!=='ready'))continue;
   const image=m=>({id:m.id,width:m.width,height:m.height,path:'/api/gallery/images/'+m.id});items.push({id:x.id,title:x.title,description:x.description,kind:x.kind,mode,placement:x.placement||'carousel',before:mode==='pair'?image(b):null,after:image(a)});
  }return {configured:true,updated:s.published.updated,items};
 }
 async function image(id,privatePreview=false,size){if(!ID.test(id||''))fail(404,'Фотография не найдена');if(!privatePreview){const s=size?await imageState():await storage.state();const heroImages=[...Object.values(s.hero?.published?.config||{}),...Object.values(s.hero?.previous?.config||{})].map(x=>x.image);if(!heroImages.includes(id)&&s.liveWorksRef&&(await snapshot(s.liveWorksRef)).items.some(x=>x.id===id&&!x.hidden)){
   const key=['thumb','main','full','mail'].includes(size)?size:'main';
   return {data:await objects.get(id,key),type:key==='mail'?'image/jpeg':'image/webp'};
  }
  if(!heroImages.includes(id)&&(s.liveWorksRef||!s.published?.items.some(x=>x.visible&&((x.mode!=='single'&&x.before===id)||x.after===id))))fail(404,'Фотография не найдена')}
  const m=await storage.media(id);if(!m||m.status!=='ready')fail(404,'Фотография не найдена');const key=m.portfolio?(['thumb','main','full','mail'].includes(size)?size:'main'):undefined;
  return {data:await objects.get(id,key),width:m.width,height:m.height,...(key==='mail'?{type:'image/jpeg'}:{})};
 }
 async function cleanup(){
  if(!ready())return;
  const s=await storage.state(),old=await storage.oldMedia(now()-86400000,s.gcCursor);
  for(const m of old)if(!m.portfolio)await remove(m.id).catch(()=>{});
  const ref=s.retiredCatalogs?.find(x=>x.after<=now()&&x.ref!==s.liveWorksRef&&x.ref!==s.portfolioRef)?.ref;
  if(ref)await objects.delete(ref,'catalog');
  await storage.mutate(p=>{
   p.gcCursor=old.length===1?old.at(-1).id:'';
   if(ref)p.retiredCatalogs=p.retiredCatalogs.filter(x=>x.ref!==ref);
  });
 }
 return {ready,state,save,publish,upload,remove,manifest,image,cleanup,selected,readPreview,catalog,assemble,uploadWork,saveWorks,publishWorks};
}
module.exports={createGallery,createObjectStore,convertImage,ID};
