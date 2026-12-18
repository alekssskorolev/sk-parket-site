'use strict';
const {randomBytes,createHash}=require('node:crypto');
const nodemailer=require('nodemailer');
const address=x=>typeof x==='string'&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(x)&&x.length<=254;
const normalizeEmail=x=>typeof x==='string'?x.trim().toLowerCase():'';
const fail=(status,message)=>{throw Object.assign(Error(message),{status,publicError:true})};
const money=range=>Math.round(range[0])===Math.round(range[1])?'≈ '+Number(range[0]).toLocaleString('ru-RU')+' ₽':range.map(x=>Number(x).toLocaleString('ru-RU')).join(' — ')+' ₽';
const escapeHTML=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function safeError(err){
 if(err?.message==='Not accepted')return 'Почтовый сервер не принял адрес получателя';
 const cmd=typeof err?.command==='string'&&/^[A-Z0-9 _-]{1,24}$/i.test(err.command)?err.command:'';
 const respCode=Number.isInteger(err?.responseCode)?String(err.responseCode):'';
 const code=typeof err?.code==='string'&&/^[A-Z0-9_-]{1,32}$/i.test(err.code)?err.code:'';
 const parts=[cmd?'этап '+cmd:'',respCode?'код '+respCode:'',code&&code!==respCode?code:''].filter(Boolean);
 return parts.length?'Ошибка SMTP ('+parts.join(', ')+')':'Ошибка соединения с почтовым сервером';
}
function leadText(lead,origin){
 const lines=['Новая заявка на сайте SK Паркет.','','Имя: '+(lead.name||'Не указано'),'Телефон: +'+lead.phone,'Комментарий: '+(lead.comment||'Не указан')];
 if(lead.works?.length)lines.push('','Выбранные работы:',...lead.works.map(({n})=>'№'+n+' '+workUrl(n)));
 if(lead.estimate){
  const e=lead.estimate;lines.push('','Предварительный расчёт:');
  if(e.area!==undefined)lines.push('Площадь: '+e.area+' м²');
  if(e.preset)lines.push('Комплектация: '+e.preset);
  if(e.pattern)lines.push('Рисунок: '+e.pattern);
  if(e.base)lines.push('Текущий пол: '+e.base);
  if(e.foundation)lines.push('Основание: '+e.foundation);
  if(e.spec)lines.push('Материалы и основание: '+e.spec);
  if(e.selection){lines.push('Паркет клиента: '+(e.selection.ownParquet?'да':'нет'),'Расходники клиента: '+(e.selection.ownSupplies?'да':'нет'));}
  for(const group of e.groups||[]){
   lines.push('',group.title+':');
   for(const item of group.rows||[]){
    const details=[item.detail,item.quantity!==undefined?'Количество: '+item.quantity+(item.unit?' '+item.unit:''):'',item.excluded?'Материал клиента — не включён':item.pending?'Требуется индивидуальная оценка':Array.isArray(item.cost)?money(item.cost):'Стоимость не указана'].filter(Boolean);
    lines.push('• '+item.name+' — '+details.join(' · '));
   }
  }
  if(Array.isArray(e.total))lines.push('','Стоимость'+(e.partial?' (известная часть)':'')+': '+money(e.total));
  if(e.partial)lines.push('Часть работ требует индивидуальной оценки.');
  if(e.scope?.length)lines.push('',...(Array.isArray(e.scope)?e.scope:[e.scope]));
  lines.push('','Подробная смета Excel приложена к письму.');
 }
 lines.push('','Открыть заявки: '+origin+'/admin','','Номер заявки: '+lead.id);return lines.join('\n');
}
const workUrl=n=>'https://skparket.ru/#work-'+n;
const workCid=n=>'work-'+n+'@skparket.ru';
async function workAttachments(works,readPreview){
 if(!works?.length)return [];
 // Share a single deadline across the gallery. A failed preview must never block delivery.
 const signal=AbortSignal.timeout(4000),files=[];
 let next=0,total=0;
 async function worker(){
  while(next<works.length&&!signal.aborted){
   const {n,id}=works[next++];
   try{
    const content=await readPreview(id,signal),size=content.length;
    if(size>512*1024)continue;
    if(content.readUInt16BE(0)!==0xffd8||content.readUInt16BE(size-2)!==0xffd9||total+size>8*1024*1024)continue;
    total+=size;
    files.push({filename:'work-'+n+'.jpg',content,contentType:'image/jpeg',contentDisposition:'inline',cid:workCid(n)});
   }catch{/* The link and number remain available in both email formats. */}
  }
 }
 await Promise.all(Array.from({length:Math.min(5,works.length)},worker));
 return files;
}
function leadHtml(lead,origin,images=[]){
 const phone=String(lead.phone).replace(/\D/g,'');
 const content=escapeHTML(leadText({...lead,works:[]},origin)).replace('Телефон: +'+phone,'Телефон: <a href="tel:+'+phone+'">+'+phone+'</a>');
 const cards=(lead.works||[]).map(({n,title})=>{
  const label=escapeHTML('№'+n+(title?' · '+title:''));
  const img=images.some(file=>file.cid===workCid(n))?'<img src="cid:'+workCid(n)+'" width="480" alt="Работа №'+n+'" style="display:block;width:100%;max-width:480px;height:auto;margin-bottom:6px">':'';
  return '<p style="margin:0 0 24px"><a href="'+workUrl(n)+'">'+img+'<strong>'+label+'</strong></a></p>';
 }).join('');
 const gallery=cards?'<h2>Выбранные работы</h2>'+cards:'';
 return '<!doctype html><html lang="ru"><meta charset="utf-8"><body style="font-family:Arial,sans-serif;line-height:1.5"><div style="white-space:pre-wrap">'+content+'</div>'+gallery+'</body></html>';
}
async function leadAttachment(lead){
 const {leadWorkbook}=await import('./lead-export.mjs');
 const workbook=leadWorkbook(lead);
 return {filename:'Заявка-'+String(lead.id).replace(/[^a-zA-Z0-9_-]/g,'')+'-смета.xlsx',content:Buffer.from(await workbook.arrayBuffer()),contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
}
function createEmail({storage,readPreview,env=process.env,createTransport=nodemailer.createTransport,now=()=>Date.now()}){
 const smtpReady=()=>env.EMAIL_ENABLED==='true'&&address(env.SMTP_USER)&&/@(?:mail|bk|list|inbox|internet)\.ru$/i.test(env.SMTP_USER)&&typeof env.SMTP_PASSWORD==='string'&&env.SMTP_PASSWORD.length>0&&/^https:\/\/[a-z0-9.-]+$/.test(env.ADMIN_ORIGIN||'');
 const fallbackRecipients=()=>address(env.EMAIL_TO)?[env.EMAIL_TO]:[];
 const ready=()=>smtpReady()&&address(env.EMAIL_TO);
 function uniqueValid(list){
  const seen=new Set(),out=[];
  for(const item of list){
   if(!address(item))continue;
   const key=item.toLowerCase();
   if(seen.has(key))continue;
   seen.add(key);out.push(item);
   if(out.length>=10)break;
  }
  return out;
 }
 async function loadState(){
  const stored=storage.emailSettings?await storage.emailSettings():null;
  const recipients=Array.isArray(stored?.recipients)?uniqueValid(stored.recipients):fallbackRecipients();
  return {
   recipients,
   lastError:typeof stored?.lastError==='string'&&stored.lastError?stored.lastError:null,
   lastSentAt:typeof stored?.lastSentAt==='string'&&stored.lastSentAt?stored.lastSentAt:null,
  };
 }
 async function hasRecipients(){if(!smtpReady())return false;return (await loadState()).recipients.length>0}
 async function saveDiagnostic(patch){
  if(!storage.emailChange)return;
  try{await storage.emailChange(p=>({value:{...(p||{}),...patch},result:true}))}catch{}
 }
 async function send(lead){
  if(!smtpReady())fail(503,'Почта не подключена. Настройте пароль приложения в Lockbox.');
  const state=await loadState();
  const recipients=state.recipients;
  if(!recipients.length)fail(503,'Добавьте хотя бы один адрес получателя почты.');
  const transport=createTransport({host:'smtp.mail.ru',port:465,secure:true,family:4,auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD},connectionTimeout:5000,greetingTimeout:5000,socketTimeout:15000,dnsTimeout:4000,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true});
  try{
   const id=lead?createHash('sha256').update(lead.id).digest('hex'):randomBytes(16).toString('hex');
   const extra={};
   if(lead){
    const attachments=await workAttachments(lead.works,readPreview);
    extra.html=leadHtml(lead,env.ADMIN_ORIGIN,attachments);
    if(lead.estimate)attachments.unshift(await leadAttachment(lead));
    if(attachments.length)extra.attachments=attachments;
   }
   const to=recipients.length===1?recipients[0]:recipients;
   const result=await transport.sendMail({...extra,from:{name:'SK Паркет',address:env.SMTP_USER},to,subject:lead?'Новая заявка — SK Паркет':'Проверка почты — SK Паркет',messageId:'<skparket-'+id+'@'+env.SMTP_USER.split('@')[1]+'>',text:lead?leadText(lead,env.ADMIN_ORIGIN):'SK Паркет: проверка уведомлений. Новая заявка не создавалась.\n\nОткрыть заявки: '+env.ADMIN_ORIGIN+'/admin'});
   const accepted=new Set((result.accepted||[]).map(x=>String(x).toLowerCase()));
   const matched=recipients.filter(r=>accepted.has(r.toLowerCase()));
   if(!matched.length)throw Error('Not accepted');
   const partialError=matched.length<recipients.length?'Часть адресов не принята почтовым сервером':null;
   await saveDiagnostic({lastError:partialError,lastSentAt:new Date(now()).toISOString()});
  }catch(err){
   await saveDiagnostic({lastError:safeError(err)});
   fail(503,'Почтовый сервер не принял письмо. Проверьте пароль приложения и повторите позже.');
  }
  finally{transport.close();}
 }
 async function status(){
  const state=await loadState();
  return {
   ready:smtpReady()&&state.recipients.length>0,
   recipient:state.recipients[0]||null,
   recipients:state.recipients,
   sender:env.SMTP_USER||null,
   pending:(await storage.emailPending()).length,
   lastError:state.lastError,
   lastSentAt:state.lastSentAt,
  };
 }
 async function action(action,data={}){
  if(action==='test'){
   if(!await storage.limit('email-test',12,3600000,now()))fail(429,'Повторите проверку почты позже');
   await send(null);return {ok:true,...(await status())};
  }
  if(action==='add'){
   if(!storage.emailChange)fail(503,'Управление списком почт недоступно');
   const nextEmail=normalizeEmail(data?.email);
   if(!address(nextEmail))fail(422,'Укажите корректный адрес почты');
   await storage.emailChange(p=>{
    const cur=Array.isArray(p?.recipients)?uniqueValid(p.recipients):fallbackRecipients();
    if(cur.some(x=>x.toLowerCase()===nextEmail))fail(409,'Этот адрес уже добавлен');
    if(cur.length>=10)fail(422,'Можно добавить не более 10 адресов');
    return {value:{...(p||{}),recipients:[...cur,nextEmail]},result:true};
   });
   return await status();
  }
  if(action==='remove'){
   if(!storage.emailChange)fail(503,'Управление списком почт недоступно');
   const target=normalizeEmail(data?.email);
   if(!target)fail(422,'Укажите адрес почты');
   await storage.emailChange(p=>{
    const cur=Array.isArray(p?.recipients)?uniqueValid(p.recipients):fallbackRecipients();
    const next=cur.filter(x=>x.toLowerCase()!==target);
    if(next.length===cur.length)fail(404,'Адрес не найден');
    return {value:{...(p||{}),recipients:next},result:true};
   });
   return await status();
  }
  if(action==='flush'){
   if(!await storage.limit('email-flush',12,3600000,now()))fail(429,'Повторите отправку ожидающих писем позже');
   for(const job of await storage.emailPending()){
    if(job.expires<=now()||job.leaseUntil>now())continue;
    await storage.emailJob(job.id,p=>{
     if(!p||p.expires<=now()||p.leaseUntil>now())return {result:false};
     return {value:{...p,next:0},result:true};
    });
   }
   await flush(5);
   return await status();
  }
  fail(400,'Неизвестное действие почты');
 }
 async function flush(max=1){
  if(!smtpReady())return;
  const state=await loadState();
  if(!state.recipients.length)return;
  let processed=0;
  for(const job of await storage.emailPending()){
   if(processed>=max)break;if(job.next>now()||job.leaseUntil>now()||job.expires<=now())continue;
   const lease=randomBytes(16).toString('hex');
   const claimed=await storage.emailJob(job.id,p=>{
    if(!p||p.expires<=now()||p.next>now()||p.leaseUntil>now())return {result:false};
    return {value:{...p,lease,leaseUntil:now()+60000,attempts:p.attempts+1},result:true};
   });if(!claimed)continue;processed++;
   try{
    const lead=await storage.getLead(job.id);if(lead)await send(lead);
    await storage.emailJob(job.id,p=>p?.lease===lease?{value:null,result:true}:{result:false});
   }catch{
    await storage.emailJob(job.id,p=>p?.lease===lease?{value:{...p,leaseUntil:0,next:now()+Math.min(3600,30*2**Math.min(p.attempts,7))*1000},result:true}:{result:false});
   }
  }
 }
 return {ready,hasRecipients,status,action,flush};
}
module.exports={createEmail,leadText,leadHtml};
