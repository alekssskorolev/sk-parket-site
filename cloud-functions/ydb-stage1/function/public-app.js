'use strict';
const {randomUUID,createHash}=require('node:crypto');
const {checkedSelection}=require('./app');
const PUBLIC_ORIGINS=new Set(['https://alekssskorolev.github.io','https://skparket.ru']);
const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=(status,message)=>{throw Object.assign(Error(message),{status,publicError:true})};
function intakeEnabled(env){return env.LEADS_ENABLED==='true'&&env.PRIVACY_OPERATOR_CONFIRMED==='yes'&&/^[a-zA-Z0-9_-]{3,80}$/.test(env.CONSENT_VERSION||'')}
function readJson(event,headers){
 if(!/^application\/json(?:\s*;|$)/i.test(headers['content-type']||''))fail(415,'Нужен JSON');
 if(typeof event.body!=='string'||event.body.length>65536)fail(413,'Слишком большой запрос');
 const bytes=Buffer.from(event.body,event.isBase64Encoded?'base64':'utf8');if(bytes.length>32768)fail(413,'Слишком большой запрос');
 let b;try{b=JSON.parse(bytes.toString())}catch{fail(400,'Неверный JSON')}
 if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'Нужен JSON-объект');return b;
}
function createPublicHandler({storage,telegram,email,gallery,hero,env=process.env,calculate,normalizeConfig=x=>x,now=()=>new Date(),makeId=()=>randomUUID()}){
 return async(event={})=>{
  const route=event.queryStringParameters?.route||event.path||event.rawPath||'/health';if(!['/api/config','/api/leads','/api/gallery'].includes(route)&&!route.startsWith('/api/gallery/images/'))return null;
  const method=String(event.httpMethod||'GET').toUpperCase(),headers=Object.fromEntries(Object.entries(event.headers||{}).map(([k,v])=>[k.toLowerCase(),String(v)]));
  const origin=headers.origin,out={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  const allowed=PUBLIC_ORIGINS.has(origin)||origin===env.ADMIN_ORIGIN;if(allowed)out['Access-Control-Allow-Origin']=origin;
  const reply=(statusCode,result)=>({statusCode,headers:out,body:statusCode===204?'':JSON.stringify(result)});
  try{
   if(origin&&!allowed)fail(403,'Запрос с другого сайта запрещён');
   if(method==='OPTIONS'){
    if(!allowed)fail(403,'Источник не разрешён');
    out['Access-Control-Allow-Methods']='GET, POST, OPTIONS';out['Access-Control-Allow-Headers']='Content-Type';out['Access-Control-Max-Age']='600';return reply(204,null);
   }
   if(route==='/api/gallery'&&method==='GET'&&event.queryStringParameters?.view==='hero'){out['Cache-Control']='public, max-age=60, stale-while-revalidate=30';return reply(200,hero?await hero.manifest():null)}
   if(route==='/api/gallery'&&method==='GET')return reply(200,gallery?await gallery.manifest():{configured:false,items:[]});
   if(route.startsWith('/api/gallery/images/')&&method==='GET'){
    if(!gallery)fail(404,'Фотография не найдена');const image=await gallery.image(route.slice('/api/gallery/images/'.length),false,event.queryStringParameters?.size);return {statusCode:200,headers:{...out,'Content-Type':image.type||'image/webp','Cache-Control':'public, max-age=300'},body:image.data.toString('base64'),isBase64Encoded:true};
   }
   const enabled=intakeEnabled(env);
   if(route==='/api/config'&&method==='GET'){const current=await storage.current();return reply(200,{...current,config:normalizeConfig(current.config),leadsEnabled:enabled,photosEnabled:false,consentVersion:enabled?env.CONSENT_VERSION:null});}
   if(route!=='/api/leads'||method!=='POST')fail(405,'Метод не поддерживается');
   if(!allowed)fail(403,'Источник не разрешён');
   if(!enabled)fail(503,'Приём заявок временно выключен. Позвоните: +7 911 798-23-06 или напишите на skparket@bk.ru.');
   const b=readJson(event,headers);if(b.website)fail(400,'Не удалось принять заявку');
   if(typeof b.name!=='string'||b.name.length>100||/[\u0000-\u001f\u007f]/.test(b.name))fail(422,'Имя — до 100 символов');
   if(typeof b.phone!=='string'||!/^\+?[\d ()-]{10,25}$/.test(b.phone))fail(422,'Проверьте телефон');
   let phone=b.phone.replace(/\D/g,'');if(phone.length===10)phone='7'+phone;if(phone.length===11&&phone[0]==='8')phone='7'+phone.slice(1);if(!/^7\d{10}$/.test(phone))fail(422,'Проверьте телефон');
   if(typeof b.comment!=='string'||b.comment.length>2000||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(b.comment))fail(422,'Комментарий — до 2000 символов');
   if(b.consent!==true||typeof b.consentVersion!=='string')fail(422,'Нужно согласие на обработку данных');
   if(b.photos!==undefined&&(!Array.isArray(b.photos)||b.photos.length))fail(422,'Фотографии пока не подключены. Уберите вложения и отправьте заявку заново.');
   if(typeof b.requestId!=='string'||!(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i).test(b.requestId))fail(422,'Обновите страницу и повторите отправку');
   const selection=b.selection===undefined?null:checkedSelection(b.selection);
   const {workNumbers=[]}=b;
   if(!Array.isArray(workNumbers)||workNumbers.length>50||workNumbers.some(n=>!Number.isInteger(n)||n<1||n>999999)||new Set(workNumbers).size!==workNumbers.length)fail(422,'Выберите до 50 разных работ из галереи');
   const normalized={name:b.name.trim(),phone,comment:b.comment,consentVersion:b.consentVersion,selection,version:selection?b.version:null};
   // Keep pre-gallery request fingerprints compatible with retries during rollout.
   if(workNumbers.length)normalized.workNumbers=workNumbers;
   if(b.workIds!==undefined){
    if(!Array.isArray(b.workIds)||b.workIds.length!==workNumbers.length||b.workIds.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)))fail(422,'Проверьте выбранные работы');
    normalized.workIds=b.workIds;
   }
   const requestId=b.requestId.toLowerCase(),fingerprint=hash(JSON.stringify(normalized));
   // Recover an already committed submission even if prices changed since the lost response.
   const existing=await storage.lookupRequest(requestId);
   if(existing&&existing.expires>+now()){
    if(existing.fingerprint!==fingerprint)fail(409,'Данные заявки изменились. Начните новую отправку.');return reply(200,{ok:true,id:existing.id,duplicate:true});
   }
   if(b.consentVersion!==env.CONSENT_VERSION)fail(409,'Текст согласия обновился. Обновите страницу и подтвердите его заново.');
   const date=now(),ip=String(event.requestContext?.identity?.sourceIp||'unknown');
   if(!await storage.limit('leads-ip:'+hash(ip)+':'+Math.floor(+date/3600000),8,3600000,+date)||!await storage.limit('leads-global:'+Math.floor(+date/3600000),150,3600000,+date))fail(429,'Слишком много обращений. Попробуйте позже.');
   const current=await storage.current();let estimate=null;
   if(selection){if(b.version!==current.version)fail(409,'Цены обновились. Пересчитайте стоимость перед отправкой.');estimate={...calculate(current.config,selection),priceVersion:current.version}}
   const works=workNumbers.length?await gallery.selected(workNumbers):[];
   if(b.workIds&&works.some((w,i)=>w.id!==b.workIds[i]))fail(422,'Фотография изменилась. Обновите страницу и выберите работу заново.');
   const order={works,id:makeId(),created:date,name:normalized.name,phone,rawPhone:b.phone,comment:normalized.comment,estimate,consent:true,consentAt:date,consentVersion:env.CONSENT_VERSION};
   const emailQueued=email?(typeof email.hasRecipients==='function'?await email.hasRecipients():!!email.ready()):false;
   const saved=await storage.insertLeadOnce(order,requestId,fingerprint,+date+7*86400000,telegram?.ready()||false,emailQueued);
   // Notification failure or SMTP latency must never turn a committed application into a failed submission.
   if(saved.created&&(telegram||emailQueued)){
    let timer;
    await Promise.race([
     Promise.allSettled([telegram?telegram.flush(1):null,emailQueued?email.flush(1):null]),
     new Promise(r=>{timer=setTimeout(r,6000);timer.unref?.()})
    ]).finally(()=>clearTimeout(timer));
   }
   return reply(saved.created?201:200,{ok:true,id:saved.id,duplicate:!saved.created});
  }catch(e){const clientError=Number.isInteger(e.status)&&e.status>=400&&e.status<500;const status=e.publicError||clientError?e.status:503;return reply(status,{ok:false,error:e.publicError||clientError?e.message:'Не удалось подтвердить сохранение. Повторите отправку — повторная заявка не создастся.'})}
 };
}
module.exports={createPublicHandler,intakeEnabled};
