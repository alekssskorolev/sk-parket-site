(()=>{
'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const dialogs=$$('dialog'), mobile=$('#mobile'), box=$('#lightbox'), form=$('#inquiry');
const mast=$('.mast');
// Hysteresis prevents the header pulsing when the page bounces at the top.
let pinned=false;
function pin(){
 const next=window.scrollY>(pinned?4:20);
 if(next===pinned)return;
 pinned=next;
 mast.classList.toggle('scrolled',pinned)
}
pin();
let waiting=false;
window.addEventListener('scroll',()=>{if(!waiting){waiting=true;requestAnimationFrame(()=>{pin();waiting=false})}},{passive:true});
window.addEventListener('pageshow',pin);
function show(d){dialogs.forEach(other=>{if(other.open)other.close()});d.showModal();d.scrollTop=0}
dialogs.forEach(d=>{d.querySelector('.close').onclick=()=>d.close();d.onclick=e=>{if(e.target!==d||(d===form&&pending))return;const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}});
$('#menu').onclick=()=>{$('#menu').setAttribute('aria-expanded',true);show(mobile)};
mobile.onclose=()=>$('#menu').setAttribute('aria-expanded',false);
mobile.querySelectorAll('a').forEach(a=>a.onclick=()=>mobile.close());
function swipe(el,fn){
 let x,y;
 el.addEventListener('touchstart',e=>{
  if(e.touches.length!==1){x=null;return}
  x=e.touches[0].clientX;y=e.touches[0].clientY
 },{passive:true});
 el.addEventListener('touchcancel',()=>{x=null},{passive:true});
 el.addEventListener('touchend',e=>{
  if(x==null||!e.changedTouches.length)return;
  const dx=e.changedTouches[0].clientX-x,dy=e.changedTouches[0].clientY-y;
  x=null;
  if(!e.touches.length&&Math.abs(dx)>42&&Math.abs(dx)>1.6*Math.abs(dy))fn(dx>0?-1:1)
 },{passive:true})
}
function controls(el,fn){
 $(el+' .prev').onclick=()=>fn(-1);$(el+' .next').onclick=()=>fn(1);
 $(el).addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();fn(e.key==='ArrowLeft'?-1:1)}});swipe($(el),fn)
}
const names=['Ёлка','Разбежка','Шашка'];
const patterns=['M0 9 12 0m0 0 24 18M0 18 18 4.5M0 27 18 13.5 36 27M0 36 18 22.5 36 36M24 0l12 9M12 36l6-4.5 6 4.5','M0 9h36M0 18h36M0 27h36M12 0v9m12 0v9m-12 0v9m12 0v9','M18 0v36M0 18h36M6 0v18m6 0V0m6 6h18m0 6H18M0 24h18m0 6H0m24-12v18m6 0V18'];
let scene=0;
function change(n){
 scene=(scene+n+3)%3;
 $$('.scene').forEach((s,i)=>s.classList.toggle('shown',i===scene));
 $('#number').textContent='0'+(scene+1);$('.track i').style.transform='translateX('+scene*100+'%)';
 $('#scene-pattern span').textContent=names[scene];$('#motif').innerHTML='<path d="M0 0h36v36H0z '+patterns[scene]+'"/>';
 $('#scene-pattern').setAttribute('aria-label','Рассчитать стоимость · '+names[scene]);
}
change(0);controls('.hero',change);
function estimate(pattern){window.setPattern(pattern);location.hash='cost';$('#cost').scrollIntoView()}
$('#scene-pattern').onclick=()=>estimate(names[scene]);
let mode='Все',limit=6,current;
const chosen=new Set(),storageKey='skparket:preview:chosen-works';
let groups=new Map(),byNumber=new Map(),filters=[],ready=false;
function filter(m){
 return m==='Выбрано'?[...chosen].map(n=>byNumber.get(n)):groups.get(m)||[]
}
function persist(){
 try{localStorage.setItem(storageKey,JSON.stringify([...chosen].map(n=>({n,id:byNumber.get(n).id}))))}catch{}
}
function restore(){
 try{
  const selected=JSON.parse(localStorage.getItem(storageKey)||'[]');
  for(const x of selected){
   if(chosen.size>=50)break;
   if(x&&byNumber.has(x.n)&&byNumber.get(x.n).id===x.id)chosen.add(x.n)
  }
 }catch{}
}
function categoryFor(item){return item.cats.includes(mode)?mode:item.cats[0]}
const grid=$('#grid');
const heart='<svg aria-hidden="true"><use href="#heart"/></svg>';
function chooseMode(m){
 mode=m;limit=6;render();const a=$('#filters [aria-pressed=true]');if(a)$('#filters').scrollLeft=Math.max(0,a.offsetLeft-$('#filters').offsetLeft-8)
}
function update(){
 $('#saved span').textContent=chosen.size;$('#saved').setAttribute('aria-pressed',mode==='Выбрано');
 $('#picks').hidden=!chosen.size;
 $$('.tile .round').forEach(b=>{let yes=chosen.has(+b.dataset.id);b.disabled=!yes&&chosen.size>=50;b.setAttribute('aria-pressed',yes);b.setAttribute('aria-label',(yes?'Убрать из выбранных':'Выбрать')+' фото № '+b.dataset.id)});
 if(current){let on=chosen.has(current.n);$('#like').setAttribute('aria-pressed',on);$('#like').disabled=$('#use').disabled=!on&&chosen.size>=50;$('#like span').textContent=on?'Выбрано':chosen.size>=50?'Лимит 50':'Выбрать'}
}
function toggle(n){
 if(!chosen.delete(n)&&chosen.size<50)chosen.add(n);
 persist();
 if(mode==='Выбрано'&&!box.open)render();else update()
}
function deepLink(){
 const item=byNumber.get(Number(location.hash.match(/^#work-(\d+)$/)?.[1]));
 if(!item||form.open||mobile.open||box.open)return;
 chooseMode('Все');current=item;slide(0);$('#works').scrollIntoView();show(box)
}
window.addEventListener('hashchange',deepLink);
async function loadGallery(){
 $('#saved').hidden=true;$('#more-row').hidden=true;
 $('#count').textContent='';
 grid.setAttribute('aria-live','polite');
 grid.innerHTML='<p style="grid-column:1/-1">Загружаем работы…</p>';
 let catalog;
 try{catalog=await window.readPublishedGallery()}catch{
  grid.innerHTML='<p style="grid-column:1/-1">Не удалось загрузить работы.</p>';
  $('#more-row').hidden=false;$('#more').textContent='Загрузить ещё раз';return
 }
 if(!catalog.items.length){
  grid.innerHTML='<p style="grid-column:1/-1">Пока нет опубликованных работ.</p>';return
 }
 ({groups,byNumber}=catalog);
 if(!form.open&&!pending)restore();
 ready=true;$('#saved').hidden=false;grid.removeAttribute('aria-live');
 filters=[...groups.keys()];
 for(const m of filters){
  const b=document.createElement('button'),count=document.createElement('sup');
  b.textContent=m;count.textContent=filter(m).length;b.append(count);
  b.onclick=()=>chooseMode(m);$('#filters').append(b)
 }
 render();deepLink()
}
// Keep the first screen free of offscreen downloads. After the first scroll
// request nearby rows in advance, without preloading the entire catalog.
const waitingPhotos=new Map();
let tileObserver=null,hasScrolled=window.scrollY>0;
function loadTile(pic){
 const item=waitingPhotos.get(pic);
 if(!item)return;
 waitingPhotos.delete(pic);
 if(tileObserver)tileObserver.unobserve(pic);
 pic.onerror=()=>{
  pic.onerror=null;
  if(pic.isConnected)pic.src=item.thumb
 };
 pic.src=item.main
}
function observePhotos(margin){
 if(tileObserver)tileObserver.disconnect();
 tileObserver=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting)loadTile(entry.target)
 },{rootMargin:margin+'px 0px'});
 for(const pic of waitingPhotos.keys())tileObserver.observe(pic)
}
function startAhead(){
 if(!(window.scrollY>0))return;
 hasScrolled=true;
 window.removeEventListener('scroll',startAhead);
 if(tileObserver)observePhotos(440);
 else for(const pic of waitingPhotos.keys())loadTile(pic)
}
if(typeof IntersectionObserver==='function')observePhotos(hasScrolled?440:0);
if(!hasScrolled)window.addEventListener('scroll',startAhead,{passive:true});
function render(append=false){
 $$('#filters button').forEach((b,i)=>b.setAttribute('aria-pressed',mode===filters[i]));
 let list=filter(mode);
 if(!append){
  if(tileObserver)tileObserver.disconnect();
  waitingPhotos.clear();
  if(typeof grid.replaceChildren==='function')grid.replaceChildren();
  else grid.textContent='';
 }
 for(const item of list.slice(grid.children.length,limit)){
  const tile=document.createElement('article');tile.className='tile';
  tile.innerHTML='<button class="photo"><div><img loading="lazy" decoding="async" alt=""></div><span></span></button><button class="round" data-id="'+item.n+'">'+heart+'</button>';
  const pic=tile.querySelector('img');
  waitingPhotos.set(pic,item);
  tile.querySelector('span').textContent=item.title;
  tile.firstChild.onclick=()=>{current=item;slide(0);show(box)};
  tile.lastChild.onclick=()=>toggle(item.n);grid.append(tile);
  if(tileObserver)tileObserver.observe(pic);
  else if(hasScrolled||pic.getBoundingClientRect().top<window.innerHeight)loadTile(pic)
 }
 if(!list.length){grid.innerHTML='<p style="grid-column:1/-1">Нажмите на сердце на фотографии, чтобы собрать подборку для мастера.</p>';$('#more').textContent='Все работы'}
 else $('#more').textContent='Показать ещё';
 $('#count').textContent=list.length?Math.min(limit,list.length)+' из '+list.length:'';
 $('#more-row').hidden=!!list.length&&list.length<=limit;update()
}
$('#saved').onclick=()=>chooseMode(mode==='Выбрано'?'Все':'Выбрано');
$('#more').onclick=()=>{if(!ready){loadGallery();return}if(!filter(mode).length){chooseMode('Все');return}limit+=6;render(true)};
$('#reset').onclick=()=>{chosen.clear();persist();if(mode==='Выбрано')chooseMode('Все');else update()};
let browse=[];
function slide(n){
 if(!n)browse=filter(mode);
 let index=(browse.indexOf(current)+n+browse.length)%browse.length;current=browse[index];let img=$('#large');
 const active=current;img.onerror=()=>{img.onerror=null;img.src=active.main};img.src=current.full;img.alt=current.title;
 $('#position').textContent=categoryFor(current)+' · № '+current.n+' · '+(index+1)+' из '+browse.length;
 $('#caption').textContent=current.title;
 $$('.stage .round').forEach(b=>b.hidden=browse.length<2);
 const network=window.navigator?.connection;
 if(browse.length>1&&!network?.saveData&&!['slow-2g','2g','3g'].includes(network?.effectiveType)){
  for(const j of browse.length===2?[1]:[-1,1]){
   const next=new Image();next.fetchPriority='low';
   next.src=browse[(index+j+browse.length)%browse.length].full
  }
 }
 update()
}
controls('#lightbox',slide);$('#like').onclick=()=>toggle(current.n);
box.addEventListener('close',()=>{if(mode==='Выбрано')render()});
$('#use').onclick=()=>{if(!chosen.has(current.n))toggle(current.n);box.close();estimate(categoryFor(current))};
loadGallery();
function thumbs(){
 $('#chosen').textContent='';for(let n of chosen){
  const b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Убрать фото № '+n);
  const image=document.createElement('img');image.src=byNumber.get(n).thumb;image.alt='№ '+n;b.append(image);
  b.onclick=()=>{toggle(n);thumbs();if(!summary&&!chosen.size)$('#inquiry-title').textContent=send.textContent='Заказать звонок'};$('#chosen').append(b)
 }
}
const letter=$('#letter'),phone=letter.elements.phone,consent=$('#consent');
const send=$('#send-request'),message=$('#form-message');
let summary='',selection=null,request=null,pending=false;
function notice(text,link){
 message.textContent=text;message.hidden=false;
 if(link){
  const a=document.createElement('a');a.href='https://skparket.ru/#contact';a.textContent='Открыть форму на skparket.ru';a.target='_blank';a.rel='noopener';
  message.append(document.createElement('br'),a)
 }
 message.focus();
}
window.contact=(estimate='')=>{
 if(pending)return;
 summary=estimate;selection=summary?window.estimateSelection():null;
 $('#inquiry-title').textContent=summary?'Обсудить смету':chosen.size?'Обсудить подборку':'Заказать звонок';
 $('#estimate').hidden=!summary;$('#estimate').textContent=summary;
 send.textContent=summary||chosen.size?'Отправить заявку':'Заказать звонок';
 letter.hidden=false;consent.checked=false;message.hidden=true;thumbs();show(form)
};
$$('[data-contact]').forEach(b=>b.onclick=()=>window.contact());
// Phone numbers can be cleared completely and re-entered with +7, 8 or a local code.
function maskedNumber(raw){
 const text=raw.trim(),digits=text.replace(/\D/g,'');
 if(!digits)return '';
 const international=text.startsWith('+');
 if(international&&!text.startsWith('+7'))return raw;
 let local=digits;
 if(international||(/^[78]/.test(digits)&&digits.length===11)||(/^[78]$/.test(digits)))local=digits.slice(1);
 if(international&&local.length===11&&/^[78]/.test(local))local=local.slice(1);
 if(local.length>10||(!international&&digits.length===11&&!/^[78]/.test(digits)))return raw;
 return '+7'+(local?' ('+local.slice(0,3):'')+(local.length>3?') '+local.slice(3,6):'')+
  (local.length>6?'-'+local.slice(6,8):'')+(local.length>8?'-'+local.slice(8):'')
}
function formatNumber(){
 const raw=phone.value,pos=phone.selectionStart??raw.length;
 const value=maskedNumber(raw);
 if(raw===value)return;
 const right=raw.slice(pos).replace(/\D/g,'').length;
 phone.value=value;
 let caret=value.length;
 for(let n=right;n>0&&caret>2;)if(/\d/.test(value[--caret]))n--;
 phone.setSelectionRange(caret,caret)
}
phone.addEventListener('input',event=>{
 phone.setCustomValidity('');
 if(!event.isComposing)formatNumber()
});
phone.addEventListener('change',formatNumber);
phone.addEventListener('paste',event=>{
 const text=event.clipboardData?.getData('text');
 if(!text||!/^([78]?\d{10})$/.test(text.replace(/\D/g,'')))return;
 event.preventDefault();
 phone.value=maskedNumber(text);
 phone.dispatchEvent(new Event('input',{bubbles:true}))
});
// Backspace and Delete should skip punctuation, including on touch keyboards.
phone.addEventListener('beforeinput',event=>{
 const pos=phone.selectionStart;
 if(pos!==phone.selectionEnd||pos==null||!event.cancelable)return;
 const back=event.inputType==='deleteContentBackward';
 if(!back&&event.inputType!=='deleteContentForward')return;
 let i=back?pos-1:pos;
 if(!/[ ()-]/.test(phone.value[i]||''))return;
 while(i>=2&&i<phone.value.length&&!/\d/.test(phone.value[i]))i+=back?-1:1;
 if(i<2||i>=phone.value.length)return;
 event.preventDefault();
 phone.setRangeText('',i,i+1,'start');
 phone.dispatchEvent(new Event('input',{bubbles:true}))
});
letter.addEventListener('reset',()=>phone.setCustomValidity(''));

function goal(name){
 try{return window.skGoal?.(name)===true}catch{return false}
}
$$('a[href^="tel:"]').forEach(link=>link.addEventListener('click',()=>goal('phone_click')));
const sentGoals=new Set(),leadSources=new Map();
async function trackConfirmed(id,source){
 function send(){
  const sourceKey='skparket:metrika:lead_source:'+id;
  let saved=leadSources.get(id);
  try{if(!saved)saved=localStorage.getItem(sourceKey)}catch{}
  if(saved!=='calculator'&&saved!=='callback')saved=source;
  for(const name of [saved+'_lead_saved','lead_saved']){
   const key='skparket:metrika:'+name+':'+id;
   if(sentGoals.has(key))continue;
   try{if(localStorage.getItem(key)==='1')continue}catch{}
   if(!goal(name))continue;
   sentGoals.add(key);leadSources.set(id,saved);
   try{localStorage.setItem(sourceKey,saved);localStorage.setItem(key,'1')}catch{}
  }
 }
 try{
  if(globalThis.navigator?.locks?.request)await navigator.locks.request('skparket:metrika:lead_saved',send);
  else send()
 }catch{}
}
letter.addEventListener('input',()=>message.hidden=true);
function newRequestId(){
 if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
 const bytes=crypto.getRandomValues(new Uint8Array(16));
 bytes[6]=(bytes[6]&15)|64;
 bytes[8]=(bytes[8]&63)|128;
 const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')
}
letter.onsubmit=async e=>{
 e.preventDefault();if(pending)return;
 formatNumber();
 const d=new FormData(letter),num=phone.value.replace(/\D/g,'');
 if(!/^7\d{10}$/.test(num)||!phone.value.startsWith('+7')){
  phone.setCustomValidity('Введите номер с десятью цифрами после +7.');phone.reportValidity();return
 }
 if(!consent.checked){consent.reportValidity();return}
 if(!window.skPublic?.live){
  notice('Это предпросмотр. Данные остались на вашем устройстве, заявка не отправлена.',true);return
 }
 if(chosen.size>50){notice('К одной заявке можно приложить до 50 работ. Уберите лишние фотографии.');return}
 const state=await window.skPublic.state;
 if(!form.open||!consent.checked)return;
 if(!state?.leadsEnabled||!state.consentVersion){notice('Сейчас приём заявок недоступен. Позвоните мастеру по номеру +7 911 798-23-06.');return}
 if(pending)return;
 const payload={name:d.get('client').trim(),phone:phone.value.trim(),comment:d.get('memo').trim(),consent:true,consentVersion:state.consentVersion,website:'',photos:[]};
 if(selection){
  payload.selection={...selection};payload.version=state.version;
  if(selection.pattern==='weave'&&!state.config.patterns.some(p=>p.id==='weave'&&p.active)){
   payload.selection.pattern='custom';payload.comment=['Рисунок укладки — плетёнка.',payload.comment].filter(Boolean).join('\n')
  }
 }
 if(chosen.size){
  payload.workNumbers=[...chosen];payload.workIds=payload.workNumbers.map(n=>byNumber.get(n).id)
 }
 const body=JSON.stringify(payload);
 if(request?.body!==body)request={body,id:newRequestId()};
 payload.requestId=request.id;
 const previous=send.textContent;
 pending=true;send.textContent='Отправляем…';message.hidden=true;
 const controls=[...form.querySelectorAll('button,input,textarea')];
 controls.forEach(el=>el.disabled=true);
 try{
  const res=await window.skPublic.request('/api/leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const data=await res.json();
  if(!res.ok){
   if(res.status===409){request=null;consent.checked=false}
   notice(data.error||'Заявку не удалось отправить. Попробуйте ещё раз.');return
  }
  if(data.ok!==true||typeof data.id!=='string'||!data.id.trim())throw Error('unconfirmed');
  void trackConfirmed(data.id,payload.selection?'calculator':'callback');
  if(chosen.size)$('#reset').onclick();
  request=null;letter.reset();letter.hidden=true;
  $('#inquiry-title').textContent='Заявка отправлена';
  notice('Мастер перезвонит вам в рабочее время, с 10:00 до 20:00.');form.scrollTop=0
 }catch{
  notice('Не удалось подтвердить получение заявки. Повторите отправку или позвоните по номеру +7 911 798-23-06.')
 }finally{
  pending=false;send.textContent=previous;controls.forEach(el=>el.disabled=false)
 }
};
form.addEventListener('cancel',e=>{if(pending)e.preventDefault()});
if(location.hash==='#warranty')$('#warranty').open=true;
// Optional effects run only after the gallery, slider and form are ready.
if(typeof IntersectionObserver==='function'&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
 const io=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('revealed');io.unobserve(e.target)}}),{rootMargin:'0px 0px 24px'});
 $$('.reveal').forEach(el=>io.observe(el));

}
})();
