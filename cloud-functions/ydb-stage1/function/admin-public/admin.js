import {itemSection,itemSections,newItem} from '/gallery-admin.js?module=item-sections';
import {createPriceSyncAdmin} from '/gallery-admin.js?module=price-sync';
import {createGalleryAdmin} from '/gallery-admin.js';
import {exportLead,exportLeadCsv} from '/lead-export.js';
import {validateConfig,calculate,normalizeConfig,isChemical,materialData,updateMaterialRate,calculationExclusions,estimateGroup} from '/engine.js';
const $=id=>document.getElementById(id), clone=x=>structuredClone(x),fmt=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽',range=r=>Math.round(r[0])===Math.round(r[1])?'≈ '+fmt(r[0]):r.map(fmt).join(' — ');
const labels={leads:'Заявки','price-sync':'Обновление цен',woods:'Паркет',finishes:'Лак',bases:'Что сейчас на полу',foundations:'Основание под паркет',patterns:'Укладка паркета',glues:'Клей',putties:'Шпаклёвка',primers:'Грунтовка',work:'Работы',items:'Фанера и расходники',presets:'Пресеты',rules:'Правила расчёта',history:'История цен',gallery:'Примеры работ',settings:'Настройки'};
let csrf='',state=null,c=null,dirty=false,section='leads',editing=null,leadPage=null;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
let toastTimer;function toast(message,error=false){$('toast').textContent=message;$('toast').className=error?'error':'';$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,7000)}
async function api(url,method='GET',data){const r=await fetch(url,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(csrf?{'X-CSRF-Token':csrf}:{})},body:data?JSON.stringify(data):undefined});const b=await r.json();if(!r.ok){if(r.status===401&&url!=='/api/login'){$('login').hidden=false;$('app').hidden=true;csrf='';$('password').value=''}throw Error(b.error||'Ошибка соединения')}return b}
const galleryAdmin=createGalleryAdmin({api,toast});
const priceSyncAdmin=createPriceSyncAdmin({api,toast,canChange:()=>!dirty,onChanged:async()=>{if(!dirty)await load()},onManual:async(item)=>{await load();const collection=item?.collection||'items',itemId=item?.itemId||'glue',found=c[collection]?.find(x=>x.id===itemId);section=collection==='items'?(found?itemSection(found):'glues'):collection;render();if(found){if(collection==='woods'){const row=document.querySelector('#content tr[data-item-id="'+found.id+'"]');const input=row?.querySelector('input[type=number]');if(row)row.scrollIntoView({block:'center'});if(input){input.focus();input.select()}}else edit(collection,found)}}});
const syncedKeys=new Set(['woods/rustic','woods/natur','woods/radial','items/glue','finishes/eco','finishes/premium','finishes/royalmatt','items/putty','items/primer']);
function guarded(fn){return async(...args)=>{try{await fn(...args)}catch(e){toast(e.message,true)}}}
function mark(){dirty=true;$('dirty').textContent='Есть изменения';$('dirty').classList.remove('published');$('dirty').classList.add('changed');$('save-status').textContent='Изменения ещё не сохранены. Сайт пока не меняется.'}
function accept(s){state=s;c=clone(normalizeConfig(s.draft));dirty=false;const isPublished=JSON.stringify(s.draft)===JSON.stringify(s.published?.config);$('dirty').textContent=isPublished?'Опубликовано':'Черновик сохранён';$('dirty').classList.remove('changed');$('dirty').classList.toggle('published',isPublished);$('save-status').textContent=isPublished?'Все изменения опубликованы на сайте.':'Сохранено в черновике. Для сайта нажмите «Опубликовать изменения».';render()}
async function load(){accept(await api('/api/admin/config'))}
async function save(){validateConfig(c);const s=await api('/api/admin/config','PUT',{config:c,revision:state.revision});accept(s);return s}
async function start(){await load();$('login').hidden=true;$('app').hidden=false;await refreshCount()}
$('login-form').addEventListener('submit',async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const s=await api('/api/login','POST',{password:$('password').value});$('password').value='';csrf=s.csrf;$('login-error').textContent='';await start()}catch(e){$('login-error').textContent=e.message}finally{b.disabled=false}});
$('admin-brand').onclick=e=>{e.preventDefault();location.reload()};
$('logout').onclick=guarded(async()=>{if((dirty||galleryAdmin.hasChanges())&&!confirm('Несохранённые изменения будут потеряны. Выйти?'))return;await api('/api/logout','POST',{});location.reload()});
const sections=[
 ['Заявки',['leads']],
 ['Паркет',['woods']],
 ['Материалы',['items','glues','primers','putties','finishes']],
 ['Работы',['work','patterns']],
 ['Калькулятор',['presets','bases','foundations','rules']],
 ['Обновление цен',['price-sync']],
 ['История цен',['history']],
 ['Примеры работ',['gallery']],
 ['Настройки',['settings']]
];
function menu(open){
 $('app').classList.toggle('menu-open',open);
 $('menu-toggle').setAttribute('aria-expanded',String(open));
}
$('menu-toggle').onclick=()=>menu(!$('app').classList.contains('menu-open'));
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('app').classList.contains('menu-open')){menu(false);$('menu-toggle').focus()}});
function navigate(id){
 if(galleryAdmin.isBusy()||priceSyncAdmin.isBusy()){toast('Дождитесь завершения загрузки',true);return}
 menu(false);
 section=id;
 if(id==='leads'){leadFilter='active';leadSearch=''}
 render();
 window.scrollTo(0,0);
}
for(const [name,[id]] of sections){
 if(id==='woods'||id==='gallery')$('navigation').append(el('h2',id==='woods'?'Каталог':'Сайт','nav-group-title'));
 const b=el('button',name);
 b.dataset.section=id;
 b.onclick=()=>navigate(id);
 $('navigation').append(b);
}
function renderNavigation(){
 const [name,ids]=sections.find(([,keys])=>keys.includes(section));
 for(const b of $('navigation').querySelectorAll('button')){
  const active=b.dataset.section===ids[0];
  b.classList.toggle('active',active);
  if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
 }
 $('title').textContent=name;
 const tabs=$('section-tabs');
 tabs.replaceChildren();
 tabs.hidden=ids.length===1;
 if(!tabs.hidden)for(const id of ids){
  const b=el('button',id==='presets'?'Комплектации':labels[id],id===section?'active':'');
  b.dataset.section=id;
  if(id===section)b.setAttribute('aria-current','page');
  b.onclick=()=>navigate(id);
  tabs.append(b);
 }
 if(!tabs.hidden)tabs.scrollLeft=tabs.querySelector('.active').offsetLeft-12;
}
window.addEventListener('beforeunload',e=>{if(dirty||galleryAdmin.hasChanges()){e.preventDefault();e.returnValue=''}});
function field(parent,label,value,type='text',hint=''){const l=el('label',label),i=el(type==='textarea'?'textarea':'input');if(type!=='textarea')i.type=type;i.value=value??'';if(type==='number'){i.min='0';i.step='any'}l.append(i);if(hint)l.append(el('small',hint));parent.append(l);return i}
function select(parent,label,value,options){const l=el('label',label),s=el('select');for(const [v,n] of options){const o=el('option',n);o.value=v;s.append(o)}s.value=value;l.append(s);parent.append(l);return s}
function check(parent,label,value){const l=el('label',undefined,'check'),i=el('input');i.type='checkbox';i.checked=!!value;l.append(i,el('span',label));parent.append(l);return i}
function recipes(parent,selected){parent.append(el('h3','Что включать в расчёт'));parent.append(el('p','Отметьте нужные работы и материалы. Повторяющиеся позиции считаются один раз.','muted'));const d=el('div',undefined,'recipe'),map=new Map();c.items.forEach(x=>{const i=check(d,x.name+(x.active?'':' (отключено)'),selected.includes(x.id));i.disabled=!x.active;map.set(x.id,i)});parent.append(d);return ()=>[...map].filter(([,i])=>i.checked).map(([id])=>id)}
function render(){if(!c)return;renderNavigation();$('intro').hidden=section==='leads';$('dirty').hidden=['leads','price-sync','gallery','settings'].includes(section);$('save-bar').hidden=['leads','price-sync','history','gallery','settings'].includes(section);$('content').replaceChildren();
 if(section==='price-sync'){$('intro').textContent='Проверка и автоматическое обновление цен материалов из магазинов.';priceSyncAdmin.mount($('content')).catch(e=>toast(e.message,true));return}
 if(section==='settings'){$('intro').textContent='Выберите, куда получать новые заявки.';renderSettings();return}
 if(section==='gallery'){$('intro').textContent='У каждой категории свой порядок. Перетащите фото на нужное место или нажмите на него и укажите позицию. Сайт изменится только после публикации.';galleryAdmin.mount($('content')).catch(e=>toast(e.message,true));return}
 if(section==='leads'){$('intro').textContent='';showLeads();return}
 if(section==='history'){$('intro').textContent='Предыдущую версию можно вернуть в черновик, проверить и снова опубликовать.';history();return}
 if(section==='rules'){$('intro').textContent='Задайте отклонения от основной цены и обязательный состав сметы. Изменения действуют после публикации.';rules();return}
 if(section==='presets'){$('intro').textContent='Быстрые кнопки комплектации в калькуляторе. Измените нужные параметры и нажмите «Опубликовать изменения».';renderPresets();return}
 const key=itemSections.includes(section)?'items':section;
 $('intro').textContent='Слева — цена на сайте, справа — цена черновика. Измените нужные значения и нажмите «Опубликовать изменения».';
 const toolbar=el('div',undefined,'toolbar');
 if(c.defaults[key]){const s=select(toolbar,'Базовый вариант',c.defaults[key],c[key].filter(x=>x.active).map(x=>[x.id,x.name]));s.onchange=()=>{c.defaults[key]=s.value;mark()}}
 const add=el('button',key==='items'?(section==='work'?'+ Добавить работу':'+ Добавить материал'):'+ Добавить вариант','quiet');add.onclick=()=>{const x=key==='items'?newItem(section,c.items):clone(c[key][0]);x.id=key+'-'+crypto.randomUUID().slice(0,8);if(key!=='items')x.name='Новый вариант';x.active=true;c[key].push(x);mark();render();edit(key,x)};if(section!=='work')toolbar.append(add);$('content').append(toolbar);
 const simple=['bases','foundations'].includes(key);if(simple)$('intro').textContent='Настройте варианты выбора, их названия и состав. Цены работ и материалов меняются в соответствующих разделах.';const wrap=el('div',undefined,'table-wrap'),table=el('table'),thead=el('thead'),tr=el('tr');const headings=simple?['Вариант','Настройки']:['Позиция','Единица','Текущая цена','Новая цена','Настройки'];table.className=simple?'options-table':'prices-table';headings.forEach(t=>tr.append(el('th',t)));thead.append(tr);table.append(thead);const tb=el('tbody');
 for(const x of c[key].filter(x=>key!=='items'||itemSection(x)===section)){const row=el('tr',undefined,x.active?'':'inactive'),name=el('td'),isWork=key==='items'&&x.kind==='work';row.dataset.itemId=x.id;name.append(el('strong',x.name,'cell-primary'),el('small',description(x,key)+(x.active?'':' · скрыт на сайте')));if(syncedKeys.has(key+'/'+x.id))name.append(el('small',state.priceSync?.enabled?'Автообновление включено. Ручная правка отключит его.':'Ручная цена · автообновление выключено'));const old=state.published.config[key]?.find(o=>o.id===x.id),oldPrice=old&&'price'in old?displayPrice(old,key):null,price=el('td',oldPrice!==null?(isWork&&oldPrice===0?'Отдельно':fmt(oldPrice)):old?'—':'Новый');const priceText=price.textContent;price.replaceChildren(el('div',priceText,'cell-primary'));const next=el('td');
 if('price'in x){const input=el('input'),val=Number(displayPrice(x,key).toFixed(2));input.type='number';input.min=isWork?'0':'.01';input.max='10000000';input.step='.01';input.placeholder=isWork&&val===0?'0 — отдельно':String(val);input.setAttribute('aria-label','Новая цена: '+x.name);input.value=val;input.onchange=()=>{if(input.value===''){input.value=Number(displayPrice(x,key).toFixed(2));return}if(input.value!==''){const n=Number(input.value);if(!input.checkValidity()||(isWork?n<0:n<0.01))return toast(isWork?'Цена не может быть меньше нуля':'Цена должна быть больше нуля',true);try{if(isChemical(x,key))updateMaterialRate(x,key,n);else x.price=n;mark()}catch(e){input.value=Number(displayPrice(x,key).toFixed(2));toast(e.message,true)}}};next.append(input)}else next.textContent='Состав и название →';
 const actions=el('td'),buttons=el('div',undefined,'actions');const editButton=el('button','Изменить','quiet');editButton.onclick=()=>edit(key,x);const copy=el('button','Копия','quiet');copy.onclick=()=>{const copy=clone(x);copy.id=key+'-'+crypto.randomUUID().slice(0,8);copy.name+=' · копия';if(key==='items'&&copy.kind==='material')copy.adminCategory=itemSection(x);c[key].push(copy);mark();render();edit(key,copy)};if(key==='items'&&x.kind==='work')copy.disabled=true;
 const del=el('button','Удалить','quiet danger');del.onclick=()=>{const references=key==='items'?[...c.bases,...c.foundations,{name:'Общий состав',recipe:c.common}].filter(r=>r.recipe.includes(x.id)):[];const presetKey={woods:'wood',finishes:'finish',patterns:'pattern',foundations:'foundation'}[key],presetRefs=key==='items'?(c.presets||[]).filter(p=>p.glue===x.id||p.putty===x.id):presetKey?(c.presets||[]).filter(p=>p[presetKey]===x.id):[];if(c.defaults[key]===x.id)return toast('Сначала выберите другой базовый вариант.',true);if(references.length)return toast('Сначала уберите позицию из составов: '+references.map(r=>r.name).join(', '),true);if(presetRefs.length)return toast('Сначала уберите вариант из пресетов: '+presetRefs.map(p=>p.name).join(', '),true);if(confirm('Удалить «'+x.name+'» из черновика? Старые заявки сохранят прежний расчёт.')){c[key]=c[key].filter(o=>o.id!==x.id);mark();render()}};buttons.append(editButton,copy,del);actions.append(buttons);if(simple)row.append(name,actions);else {const unit=el('td',undefined,'unit-cell');unit.append(el('div',priceUnit(x,key),'cell-primary'));row.append(name,unit,price,next,actions);}[...row.children].forEach((cell,i)=>cell.dataset.label=headings[i]);tb.append(row)}table.append(tb);wrap.append(table);$('content').append(wrap);
 if(key==='finishes'||key==='items'&&section!=='work')$('content').append(el('p','Цена за м² меняется без переключения способа расчёта. При закупке упаковками их стоимость пересчитывается по прежнему расходу; округление до целых упаковок сохраняется. Способ расчёта и расход — в «Изменить».','muted table-note'));
 if(key==='items')$('content').append(el('p','Новую позицию нужно включить в состав основания или в «Правила расчёта → Общий состав». Само добавление строки не начисляет её клиенту.','warning table-note'));
}
function renderPresets(){
 c.presets=Array.isArray(c.presets)?c.presets:[];
 const defaultMat=(id,sec)=>c.items.find(x=>x.id===id&&x.active&&x.kind==='material')?.id||c.items.find(x=>x.active&&x.kind==='material'&&itemSection(x)===sec&&x.id!=='ply-glue')?.id||null;
 const toolbar=el('div',undefined,'toolbar'),add=el('button','+ Добавить пресет','quiet');
 add.onclick=()=>{if(c.presets.length>=20)return toast('Можно создать не более 20 пресетов.',true);c.presets.push({id:'preset-'+crypto.randomUUID().slice(0,8),name:'Новый пресет',note:'',active:true,isDefault:!c.presets.some(x=>x.isDefault),wood:c.defaults.woods,finish:c.defaults.finishes,pattern:c.defaults.patterns,foundation:c.defaults.foundations,glue:defaultMat('glue','glues'),putty:defaultMat('putty','putties')});mark();render()};
 toolbar.append(add);$('content').append(toolbar);
 const paramDefs=[
  {fk:'wood',title:'Паркет',all:()=>c.woods,options:val=>c.woods.filter(x=>x.active||x.id===val),pick:()=>c.defaults.woods||c.woods.find(x=>x.active)?.id||null},
  {fk:'pattern',title:'Укладка паркета',all:()=>c.patterns,options:val=>c.patterns.filter(x=>x.active||x.id===val),pick:()=>c.defaults.patterns||c.patterns.find(x=>x.active)?.id||null},
  {fk:'finish',title:'Лак',all:()=>c.finishes,options:val=>c.finishes.filter(x=>x.active||x.id===val),pick:()=>c.defaults.finishes||c.finishes.find(x=>x.active)?.id||null},
  {fk:'foundation',title:'Основание под паркет',all:()=>c.foundations,options:val=>c.foundations.filter(x=>x.active||x.id===val),pick:()=>c.defaults.foundations||c.foundations.find(x=>x.active)?.id||null},
  {fk:'glue',title:'Клей',all:()=>c.items,options:val=>c.items.filter(x=>x.kind==='material'&&((x.active&&itemSection(x)==='glues'&&x.id!=='ply-glue')||x.id===val)),pick:()=>defaultMat('glue','glues')},
  {fk:'putty',title:'Шпаклёвочный состав',all:()=>c.items,options:val=>c.items.filter(x=>x.kind==='material'&&((x.active&&itemSection(x)==='putties')||x.id===val)),pick:()=>defaultMat('putty','putties')}
 ];
 for(const p of c.presets){
  const card=el('section',undefined,'preset-card'+(p.active?'':' inactive'));
  const head=el('div',undefined,'preset-card-head'),heading=el('h3',p.name||'Без названия');
  const del=el('button','Удалить','quiet danger');
  del.disabled=c.presets.length<=1||!!p.isDefault;
  del.onclick=()=>{if(c.presets.length<=1)return toast('Должен остаться хотя бы один пресет.',true);if(p.isDefault)return toast('Сначала выберите другой пресет по умолчанию.',true);if(confirm('Удалить пресет «'+p.name+'»?')){c.presets=c.presets.filter(x=>x.id!==p.id);mark();render()}};
  head.append(heading,del);card.append(head);
  const fields=el('div',undefined,'form-grid');
  const nameInput=field(fields,'Название',p.name),noteInput=field(fields,'Краткое пояснение',p.note||'');
  nameInput.oninput=()=>{p.name=nameInput.value.trim();heading.textContent=p.name||'Без названия';mark()};
  noteInput.oninput=()=>{p.note=noteInput.value;mark()};
  card.append(fields);
  const toggles=el('div',undefined,'preset-card-toggles');
  const activeCheck=check(toggles,'Показывать в калькуляторе',p.active);
  const defaultCheck=check(toggles,'По умолчанию на сайте',p.isDefault);
  defaultCheck.disabled=!p.active;
  activeCheck.onchange=()=>{p.active=activeCheck.checked;if(!p.active&&p.isDefault){p.isDefault=false;const next=c.presets.find(x=>x.active);if(next)next.isDefault=true}mark();render()};
  defaultCheck.onchange=()=>{if(defaultCheck.checked){for(const other of c.presets)other.isDefault=false;p.isDefault=true;p.active=true}else p.isDefault=false;mark();render()};
  card.append(toggles);
  const params=el('div',undefined,'preset-params');
  const summaryBox=el('div',undefined,'preset-summary');
  const updateSummary=()=>{
   const parts=paramDefs.map(d=>{const val=p[d.fk];const item=val?d.all().find(x=>x.id===val):null;return d.title+': '+(item?item.name:'не меняется')});
   let estText='Ориентир для 20 м²: недоступен';
   try{
    const r=calculate(c,{area:20,wood:p.wood||c.defaults.woods,finish:p.finish||c.defaults.finishes,pattern:p.pattern||c.defaults.patterns,base:c.defaults.bases,foundation:p.foundation||c.defaults.foundations,...(p.glue?{glue:p.glue}:{}),...(p.putty?{putty:p.putty}:{}),ownParquet:false,ownSupplies:false});
    estText='Ориентир для 20 м²: '+range(r.total)+(r.partial?' (известная часть)':'');
   }catch{}
   summaryBox.replaceChildren(el('span',parts.join(' · ')),el('strong',estText));
  };
  for(const d of paramDefs){
   const fk=d.fk,block=el('div',undefined,'preset-param'),bhead=el('div',undefined,'preset-param-head');
   bhead.append(el('strong',d.title));
   const enabled=check(bhead,'Задавать в пресете',!!p[fk]);
   block.append(bhead);
   const list=el('div',undefined,'preset-param-list'),inputs=[];
   for(const opt of d.options(p[fk])){
    const cb=check(list,opt.name+(opt.active?'':' (отключено)'),p[fk]===opt.id);
    cb.disabled=!opt.active&&p[fk]!==opt.id;
    cb.onchange=()=>{
     if(cb.checked){p[fk]=opt.id;inputs.forEach(([id,i])=>{i.checked=id===opt.id});enabled.checked=true}
     else{p[fk]=null;enabled.checked=false}
     mark();updateSummary();
    };
    inputs.push([opt.id,cb]);
   }
   enabled.onchange=()=>{
    if(enabled.checked){
     const pick=d.pick();
     p[fk]=pick;inputs.forEach(([id,i])=>{i.checked=id===pick});
    }else{
     p[fk]=null;inputs.forEach(([,i])=>{i.checked=false});
    }
    mark();updateSummary();
   };
   block.append(list);params.append(block);
  }
  card.append(params,summaryBox);
  updateSummary();
  $('content').append(card);
 }
}
function displayPrice(x,k){return isChemical(x,k)?materialData(x,k).rate:x.price}
function priceUnit(x,k){if(isChemical(x,k))return 'м²';if(k==='woods'||k==='patterns')return 'м²';if(k==='finishes')return 'упаковка';if(k==='items')return {m2:'м²',pack:'упаковка',sheet:'лист'}[x.unit];return 'Состав работ'}
function description(x,k){if(isChemical(x,k)){const m=materialData(x,k);const hasSmall=k==='items'&&typeof x.smallPackSize==='number'&&typeof x.smallPackPrice==='number';const packsInfo=hasSmall?Number(m.size.toFixed(4))+' '+m.packUnit+' ('+fmt(x.price)+') · '+Number(x.smallPackSize.toFixed(4))+' '+m.packUnit+' ('+fmt(x.smallPackPrice)+')':x.spec;return [packsInfo,Number(m.usage.toFixed(4))+' '+m.packUnit+'/м²'+(k==='finishes'?' на все 3 слоя':''),m.mode==='area'?'расчёт за м²':'расчёт по упаковкам'].filter(Boolean).join(' · ');}if(k==='woods')return x.spec;if(k==='finishes')return x.packSize+' л · '+x.spec;if(k==='patterns')return x.individual?'Индивидуальная оценка':'Запас паркета '+x.waste+'%';if(k==='items')return x.kind==='work'&&x.price===0?[x.spec,'цена не указана (в смете «Отдельно»)'].filter(Boolean).join(' · '):x.spec;if(k==='foundations'&&x.individual)return [x.note,'Отдельно от суммы'].filter(Boolean).join(' · ');return x.note}
function unit(x,k){if(k==='woods')return '₽ / м² · '+x.spec;if(k==='finishes')return '₽ / упаковка '+x.packSize+' л · '+x.spec;if(k==='patterns')return x.individual?'Индивидуально · не входит в итог':'₽ / м² · запас паркета '+x.waste+'%';if(k==='items')return '₽ / '+{m2:'м²',pack:'упаковка',sheet:'лист'}[x.unit]+' · '+x.spec;return x.note}
function edit(key,x){editing={key,x};const p=$('editor-fields');p.replaceChildren();const name=field(p,'Название на сайте',x.name),active=check(p,'Показывать / использовать',x.active),note=field(p,'Краткое пояснение',x.note,'textarea');const get={name:()=>name.value.trim(),active:()=>active.checked,note:()=>note.value};
 if(key==='items'&&x.kind==='material'){const category=select(p,'Раздел в админке',itemSection(x),[['glues','Клей'],['putties','Шпаклёвка'],['primers','Грунтовка'],['items','Фанера и расходники']]);get.adminCategory=()=>category.value;}
 if('spec'in x){const i=field(p,'Характеристика / упаковка',x.spec);get.spec=()=>i.value}
 if(isChemical(x,key))Object.assign(get,chemicalEditor(p,key,x));
 if(key==='patterns'){const a=field(p,'Запас паркета на подрезку, %',x.waste,'number'),b=select(p,'Иллюстрация',x.visual,[['straight','Разбежка'],['herringbone','Ёлка'],['checker','Шашка'],['custom','Индивидуальный рисунок'],['unknown','Знак вопроса — пока не выбрал']]),d=check(p,'Только индивидуальная смета (паркет и укладка не включены)',x.individual);get.waste=()=>Number(a.value);get.visual=()=>b.value;get.individual=()=>d.checked}
 if(key==='bases'){const a=select(p,'Как выбирать основание под паркет',x.mode,[['choose','Клиент выбирает вариант основания'],['existing','Основание уже готово — только состав ниже']]);get.mode=()=>a.value}
 if(key==='foundations'){const ind=check(p,'Рассчитывать отдельно (не включать основание в итоговую сумму)',!!x.individual);get.individual=()=>ind.checked}
 if(['bases','foundations'].includes(key)){const f=recipes(p,x.recipe);get.recipe=f}
 if(key==='items'&&!isChemical(x,key)){
  p.append(el('p','Цена вводится в таблице. Расход — количество единиц на 1 м² пола. Для банки на 25 м² укажите 0,04 упаковки/м². Для работы обычно 1.','warning'));
  const u=select(p,'За что указана цена',x.unit,[['m2','За м²'],['pack','За упаковку (округление вверх)'],['sheet','За лист (округление вверх)']]),co=field(p,'Расход единиц на 1 м² пола',x.consumption,'number'),w=field(p,'Дополнительный запас, %',x.waste,'number'),g=select(p,'Группа в смете',estimateGroup(x),[['chem','Материалы'],['work','Работы']]),o=check(p,'Исключать, если у клиента свои расходные материалы',x.owner==='chem');
  get.unit=()=>u.value;get.consumption=()=>Number(co.value);get.waste=()=>Number(w.value);get.group=()=>g.value;get.owner=()=>o.checked?'chem':'none';
 }
 if(key==='items'&&isChemical(x,key)){const w=field(p,'Дополнительный запас, %',x.waste,'number'),g=select(p,'Группа в смете',estimateGroup(x),[['chem','Материалы'],['work','Работы']]),o=check(p,'Материал может предоставить клиент',x.owner==='chem');get.waste=()=>Number(w.value);get.group=()=>g.value;get.owner=()=>o.checked?'chem':'none';}
 $('editor-form').onsubmit=e=>{e.preventDefault();const next={...x,...Object.fromEntries(Object.entries(get).map(([k,f])=>[k,f()]))};for(const k of ['smallPackSize','smallPackPrice'])if(next[k]===undefined)delete next[k];const trial=clone(c),i=trial[key].findIndex(o=>o.id===x.id);trial[key][i]=next;try{validateConfig(trial);Object.assign(x,next);for(const k of ['smallPackSize','smallPackPrice'])if(!(k in next))delete x[k];mark();render();$('editor').close()}catch(e){toast(e.message,true)}};$('editor').showModal();}
function chemicalEditor(parent,key,x){const m=materialData(x,key),box=el('section',undefined,'material-editor');box.append(el('h3','Цена и расход'));const mode=select(box,'Как рассчитывать стоимость',m.mode,[['area','Цена за м²'],['pack','Стоимость упаковки и расход']]),rate=field(box,'Цена за м², ₽',Number(m.rate.toFixed(2)),'number'),unit=key==='finishes'?null:select(box,'Единица расхода',m.packUnit,[['л','Литры'],['кг','Килограммы'],['уп.','Упаковки']]),usage=field(box,'Расход на 1 м²',Number(m.usage.toFixed(6)),'number',key==='finishes'?'Литров на м² на ВСЕ ТРИ слоя, не на один слой.':'Количество материала на 1 м² пола.'),size=field(box,'Количество в упаковке',m.size,'number'),pack=field(box,'Стоимость упаковки, ₽',x.price,'number');let smallSize=null,smallPack=null;if(key==='items'){smallSize=field(box,'Объём малой упаковки',x.smallPackSize??'','number');smallSize.placeholder='Например: 1';smallSize.min='.01';smallPack=field(box,'Цена малой упаковки, ₽',x.smallPackPrice??'','number','Если указаны оба поля, калькулятор автоматически подбирает выгодное сочетание малых и больших упаковок под площадь клиента.');smallPack.placeholder='Например: 3250';smallPack.min='.01';}const hint=el('p',undefined,'muted');for(const i of [rate,usage,size,pack]){i.min='.000001';i.required=true}rate.min='.01';pack.min='.01';box.append(hint);parent.append(box);function sync(){const u=unit?unit.value:'л';usage.parentElement.firstChild.textContent='Расход на 1 м², '+u+(key==='finishes'?' — все 3 слоя':'');size.parentElement.firstChild.textContent='Количество в упаковке, '+u;if(smallSize){smallSize.parentElement.firstChild.textContent='Объём малой упаковки, '+u;smallSize.disabled=mode.value==='area';smallPack.disabled=mode.value==='area';}rate.disabled=mode.value==='pack';pack.disabled=mode.value==='area';if(mode.value==='pack'){const v=Number(pack.value)/Number(size.value)*Number(usage.value);rate.value=Number.isFinite(v)?Number(v.toFixed(4)):''}hint.textContent=mode.value==='pack'?'Цена за м² = стоимость упаковки ÷ количество в упаковке × расход на м². В смете закупка округляется до целых упаковок.':'Стоимость = площадь × цена за м². Расход нужен для спецификации; упаковки отдельно к этой цене не прибавляются.'}for(const i of [mode,unit,usage,size,pack])if(i)i.addEventListener('input',sync);sync();const get={pricingMode:()=>mode.value,areaPrice:()=>Number(rate.value),price:()=>Number(pack.value),packSize:()=>Number(size.value),packUnit:()=>unit?unit.value:'л'};if(key==='finishes')get.coverage=()=>Number(size.value)/Number(usage.value);else{get.consumption=()=>Number(usage.value)/Number(size.value);get.smallPackSize=()=>smallSize.value.trim()===''?undefined:Number(smallSize.value);get.smallPackPrice=()=>smallPack.value.trim()===''?undefined:Number(smallPack.value);}return get}
function rules(){const p=el('div',undefined,'panel'),grid=el('div',undefined,'form-grid');for(const [key,label] of Object.entries({workLow:'Работы: ниже основной цены, %',workHigh:'Работы: выше основной цены, %',materialLow:'Материалы: ниже основной цены, %',materialHigh:'Материалы: выше основной цены, %'})){const i=field(grid,label,c.margins[key],'number');i.max=60;i.onchange=()=>{c.margins[key]=Number(i.value);mark()}}p.append(grid);const ex=field(p,'Что не включено в расчёт',calculationExclusions(c),'textarea');ex.oninput=()=>{c.exclusions=ex.value;mark()};const rr=recipes(p,c.common);p.append(el('p','Эти галочки задают общий обязательный набор для каждого расчёта. Поставили галочку — работа или материал автоматически добавится в смету по своей цене и расходу. Сняли — позиция перестанет добавляться из общего набора. Но если она включена в состав выбранного пола или основания, она останется в смете. Одна позиция никогда не начисляется дважды. Изменения начнут действовать только после публикации; ранее сохранённые заявки не изменятся.','warning recipe-explanation'));p.addEventListener('change',()=>{c.common=rr();mark()});$('content').append(p)}
$('save-draft').onclick=guarded(async()=>{await save();toast('Черновик сохранён. Цены на сайте не изменились.')});
$('preview').textContent='Опубликовать изменения';
$('preview').onclick=guarded(async()=>{if(dirty)await save();validateConfig(c);$('publish-confirm').checked=false;$('preview-dialog').showModal()});
$('publish').onclick=guarded(async()=>{if(!$('publish-confirm').checked)return toast('Подтвердите проверку цен и состава.',true);$('publish').disabled=true;try{accept(await api('/api/admin/publish','POST',{revision:state.revision}));$('preview-dialog').close();toast('Опубликовано. Калькулятор использует новые данные; открытые страницы обновятся в течение минуты.')}finally{$('publish').disabled=false}});
function history(){const p=$('content');for(const v of state.history){const d=el('div',undefined,'lead-card');d.append(el('span','Версия '+v.id+' · '+new Date(v.created).toLocaleString('ru-RU')));const b=el('button','Вернуть в черновик','quiet');b.onclick=guarded(async()=>{if(confirm('Заменить черновик версией '+v.id+'? Сайт пока не изменится.')){accept(await api('/api/admin/restore','POST',{version:v.id,revision:state.revision}));toast('Версия восстановлена в черновик. Проверьте и опубликуйте.')}});d.append(b);p.append(d)}}
const statusLabel={new:'Новая',progress:'В работе',completed:'Выполнено',closed:'Закрыта'};
let observedLeadId=null;
async function refreshCount(){if(!csrf)return;const r=await api('/api/admin/leads');await detectNewLeads(r.leads);document.querySelector('[data-section=leads]').textContent='Заявки'+(r.newCount?' · '+r.newCount:'');return r}
const notificationKey='sk-parket-last-alert-id:'+new URL('./',import.meta.url).pathname;
let notificationRegistration=null;
async function getNotificationRegistration(){
 if(!('serviceWorker'in navigator)||!isSecureContext)return null;
 if(!notificationRegistration)notificationRegistration=(async()=>{
  const reg=await navigator.serviceWorker.register(new URL('./notifications-sw.js',import.meta.url));
  if(!reg.active){const worker=reg.installing||reg.waiting;if(worker)await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Не удалось запустить уведомления')),8000);const changed=()=>{if(worker.state==='activated'){clearTimeout(timer);worker.removeEventListener('statechange',changed);resolve()}else if(worker.state==='redundant'){clearTimeout(timer);worker.removeEventListener('statechange',changed);reject(Error('Уведомления недоступны'))}};worker.addEventListener('statechange',changed);changed()})}
  return reg;
 })().catch(()=>{notificationRegistration=null;return null});
 return notificationRegistration;
}
function openNotificationLeads(){window.focus();section='leads';leadFilter='active';leadSearch='';render()}
const baseAdminTitle=document.title;let incomingAlertCount=0;
function showIncomingAlert(count=0,test=false){
 let box=$('incoming-alert');if(!box){box=el('section',undefined,'incoming-alert');box.id='incoming-alert';box.setAttribute('role','status');box.setAttribute('aria-live','polite');$('app').querySelector('.shell').prepend(box)}
 box.replaceChildren();box.hidden=false;
 if(!test){incomingAlertCount+=count;document.title='('+incomingAlertCount+') Новые заявки · '+baseAdminTitle}
 const text=el('div',undefined,'incoming-alert-text'),dot=el('span','●','incoming-alert-dot');dot.setAttribute('aria-hidden','true');text.append(dot,el('strong',test?'Оповещения работают':'Новые заявки: '+incomingAlertCount));
 const actions=el('div',undefined,'incoming-alert-actions');
 if(!test){const open=el('button','Открыть');open.setAttribute('aria-label','Открыть новые заявки');open.onclick=()=>{openNotificationLeads();clearIncomingAlert()};actions.append(open)}
 const close=el('button','×','quiet incoming-alert-close');close.setAttribute('aria-label','Скрыть оповещение');close.title='Скрыть оповещение';close.onclick=clearIncomingAlert;actions.append(close);box.append(text,actions);
}
function clearIncomingAlert(){if($('incoming-alert'))$('incoming-alert').hidden=true;incomingAlertCount=0;document.title=baseAdminTitle}

if('serviceWorker'in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='sk-open-leads')openNotificationLeads()});
async function showBrowserNotification(title,body,tag){
 const options={body,tag,renotify:true,requireInteraction:true,data:{url:location.origin+location.pathname}};
 const reg=await getNotificationRegistration();
 if(reg?.showNotification){try{await reg.showNotification(title,options);return}catch{/* Older desktop browsers can still use the window constructor. */}}
 const n=new Notification(title,options);n.onclick=()=>{n.close();openNotificationLeads()};
}
function notificationTools(){
 const box=el('div',undefined,'notification-tools'),button=el('button',undefined,'quiet');button.id='enable-notifications';
 const available='Notification'in window&&isSecureContext,permission=available?Notification.permission:'unsupported';
 button.textContent=permission==='granted'?'Уведомления разрешены':permission==='denied'?'Уведомления заблокированы':permission==='unsupported'?'Уведомления недоступны':'Включить уведомления';button.disabled=permission!=='default';
 button.onclick=guarded(async()=>{const allowed=await Notification.requestPermission();if(allowed==='granted')await getNotificationRegistration();if(section==='settings')renderSettings();if(allowed==='denied')toast('Уведомления заблокированы в настройках браузера.');});
 const test=el('button','Проверить уведомление','quiet notification-test');test.id='test-notifications';test.disabled=permission!=='granted';test.onclick=guarded(async()=>{try{await showBrowserNotification('SK паркет — проверка уведомлений','Это проверка. Новая заявка не создавалась.','sk-parket-notification-test');toast('Запрос на показ принят браузером. Видимость окна не подтверждена: проверьте центр уведомлений устройства, разрешение уведомлений для самого браузера и режим «Не беспокоить».')}catch{toast('Браузер не смог показать уведомление. Проверьте разрешения сайта. На iPhone может потребоваться установка сайта на экран «Домой».',true)}});
 const localTest=el('button','Проверить оповещение в админке','quiet');localTest.id='test-in-app-alert';localTest.onclick=()=>showIncomingAlert(0,true);box.append(button,test,localTest,el('span','Оповещения о новых заявках работают, пока админка открыта. Разрешение браузера не отменяет ограничения уведомлений в настройках устройства.','muted'));return box;
}
async function detectNewLeads(rows){
 const ids=new Set(rows.map(x=>x.id));
 if(observedLeadId===null){observedLeadId=ids;return}
 const fresh=rows.filter(x=>!observedLeadId.has(x.id)&&x.status==='new');
 for(const id of ids)observedLeadId.add(id);
 if(!fresh.length)return;showIncomingAlert(fresh.length);toast('Новых заявок: '+fresh.length);
 if('Notification'in window&&Notification.permission==='granted')await showBrowserNotification('SK Паркет — новая заявка','Откройте защищённую админку, чтобы посмотреть детали.','sk-parket-new-lead');
}
let leadFilter='active',leadSearch='',leadRows=[],leadLoading=false;
let leadRefreshAgain=false;
async function showLeads(){if(leadLoading){leadRefreshAgain=true;return}leadLoading=true;try{const rows=[];let before=0;do{const data=await api('/api/admin/leads'+(before?'?before='+encodeURIComponent(before):''));rows.push(...data.leads);before=data.next;}while(before);const changed=JSON.stringify(rows)!==JSON.stringify(leadRows);leadRows=rows;leadPage={next:null};document.querySelector('[data-section=leads]').textContent='Заявки'+(rows.filter(x=>x.status==='new').length?' · '+rows.filter(x=>x.status==='new').length:'');if(section==='leads'){if(!$('lead-grid'))renderLeadBoard();else if(changed)updateLeadBoard()}await detectNewLeads(rows)}catch(e){toast(e.message,true)}finally{leadLoading=false;if(leadRefreshAgain){leadRefreshAgain=false;queueMicrotask(guarded(showLeads))}}}
function leadCounts(){const counts={all:leadRows.length,new:0,progress:0,completed:0,closed:0};for(const x of leadRows)counts[x.status]++;counts.active=counts.new+counts.progress;return counts}
function updateLeadBoard(){const counts=leadCounts();if($('lead-income'))$('lead-income').textContent=incomeLabel();for(const b of document.querySelectorAll('[data-lead-count]'))b.querySelector('strong').textContent=String(counts[b.dataset.leadCount]);for(const b of document.querySelectorAll('[data-lead-filter]'))b.textContent=b.dataset.filterLabel+' · '+counts[b.dataset.leadFilter];renderLeadCards()}

function renderLeadBoard(){const p=$('content');p.replaceChildren();const counts=leadCounts();
 const summary=el('div',undefined,'lead-summary');for(const [key,label] of [['all','Все'],['new','Новые'],['progress','В работе'],['completed','Выполнено'],['closed','Закрытые']]){const b=el('button',undefined,'summary-tile '+key+(leadFilter===key?' selected':''));b.dataset.leadCount=key;b.append(el('strong',String(counts[key])),el('span',label));b.onclick=()=>{leadFilter=key;renderLeadBoard()};summary.append(b)}p.append(summary);
 const toolbar=el('div',undefined,'leads-toolbar'),income=el('button',incomeLabel(),'quiet');income.id='lead-income';income.onclick=guarded(openIncome);
 const search=el('input');search.type='search';search.placeholder='Имя, телефон или текст заявки';search.setAttribute('aria-label','Поиск заявок');search.value=leadSearch;search.oninput=()=>{leadSearch=search.value;renderLeadCards()};const runSearch=()=>{leadSearch=search.value;renderLeadCards()};search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();runSearch()}};toolbar.append(search,income);p.append(toolbar);
 const headings=el('div',undefined,'lead-columns');
 headings.setAttribute('aria-hidden','true');
 for(const title of ['Заявка','Клиент','Укладка','Смета','Статус'])headings.append(el('span',title));
 p.append(headings);
 const grid=el('div',undefined,'lead-grid');grid.id='lead-grid';p.append(grid);renderLeadCards();}
function renderLeadCards(){const grid=$('lead-grid');if(!grid)return;grid.replaceChildren();const rank={new:0,progress:1,completed:2,closed:3};const q=leadSearch.trim().toLowerCase();const rows=leadRows.filter(x=>(leadFilter==='all'||leadFilter==='active'&&['new','progress'].includes(x.status)||x.status===leadFilter)&&(!q||(x.id+' '+(x.name||'')+' '+x.phone+' '+x.comment+' '+(x.note||'')).toLowerCase().includes(q))).sort((a,b)=>rank[a.status]-rank[b.status]||new Date(b.created)-new Date(a.created)||String(b.id).localeCompare(String(a.id)));
 if(!rows.length){grid.append(el('div',leadRows.length?'Нет заявок по выбранному фильтру.':'Заявок пока нет. Здесь появятся обращения с сайта.','panel empty-leads'));return}
 for(const x of rows){const card=el('article',undefined,'lead-tile '+x.status),body=el('div',undefined,'lead-body');card.tabIndex=0;card.setAttribute('aria-label','Заявка №'+x.id);const top=el('div',undefined,'lead-top');const date=el('time',new Date(x.created).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}));date.dateTime=x.created;top.append(el('span','№ '+x.id),date);const summary=x.estimateSummary;body.append(top,phoneLink(leadPhone(x)),el('p',summary?(summary.partial?'Известная часть: ':'')+range(summary.total):'Расчёт не приложен','lead-estimate'));if(x.name)body.insertBefore(el('p',x.name,'lead-client-name'),body.querySelector('.lead-phone'));for(const [selector,kind] of [['.lead-client-name','person'],['.lead-phone','phone'],['.lead-estimate','wallet']]){const row=body.querySelector(selector);if(row){const text=el('span',row.textContent,'lead-value-text');row.replaceChildren(leadValueIcon(kind),text);row.classList.add('lead-value')}}if(x.comment?.trim())body.append(el('p',x.comment,'lead-description'));if(summary)body.append(el('p',summary.area+' м² · '+summary.pattern,'muted'));if(x.note){const note=el('div',undefined,'lead-master-note');note.append(el('span','Заметка мастера'),el('p',x.note));body.append(note)}card.append(body);const status=select(card,'',x.status,Object.entries(statusLabel));status.setAttribute('aria-label','Статус заявки №'+x.id);status.onchange=guarded(async()=>{status.disabled=true;try{if(status.value==='completed'){status.value=x.status;await editRevenue(x,x.note||'');return}await api('/api/admin/leads/'+x.id,'PATCH',{status:status.value,note:x.note||'',expectedRevision:x.revision??0,expectedUpdated:x.updated});await showLeads();await refreshCount();toast('Статус заявки обновлён')}catch(e){status.value=x.status;throw e}finally{status.disabled=false}});card.onclick=e=>{if(!e.target.closest('a,select,label,button,input'))guarded(()=>openLead(x.id))()};card.onkeydown=e=>{if(e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();guarded(()=>openLead(x.id))()}};grid.append(card)}}
function leadValueIcon(kind){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('class','lead-value-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.7');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 const paths={person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2',phone:'M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a15 15 0 0 1-7-7l2-2-2-5Z',wallet:'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7M20 12h-5v4h5'};
 const path=document.createElementNS(ns,'path');path.setAttribute('d',paths[kind]);svg.append(path);return svg;
}
function leadPhone(x){if(x.rawPhone)return x.rawPhone;let n=String(x.phone||'').replace(/\D/g,'');if(n.length===10)n='7'+n;if(n.length===11&&n[0]==='8')n='7'+n.slice(1);return /^7\d{10}$/.test(n)?'+7 ('+n.slice(1,4)+') '+n.slice(4,7)+'-'+n.slice(7,9)+'-'+n.slice(9):x.phone}
function parseRevenue(value){const text=String(value).trim();if(!/^\d+(?:[.,]\d{1,2})?$/.test(text))throw Error('Укажите сумму в рублях: не более двух знаков после запятой.');const [whole,fraction='']=text.replace(',','.').split('.'),amount=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));if(amount>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Сумма слишком большая.');return Number(amount)}
function moneyKopecks(value){const n=BigInt(value);return (n/100n).toLocaleString('ru-RU')+','+String(n%100n).padStart(2,'0')+' ₽'}
function incomeTotal(){return leadRows.filter(x=>x.status==='completed').reduce((total,x)=>total+BigInt(x.revenueKopecks??0),0n)}
function incomeLabel(){return 'Общий доход · '+moneyKopecks(incomeTotal())}
async function editRevenue(x,note){return new Promise(resolve=>{const dialog=el('dialog'),heading=el('h2','Фактически полученная сумма'),input=field(dialog,'Сумма в рублях',x.revenueKopecks==null?'':String(Math.floor(x.revenueKopecks/100))+'.'+String(x.revenueKopecks%100).padStart(2,'0')),error=el('p'),actions=el('div',undefined,'dialog-actions'),cancel=el('button','Отмена','quiet'),save=el('button','Сохранить');input.inputMode='decimal';error.setAttribute('role','alert');dialog.prepend(heading,el('p','Заявка №'+x.id));actions.append(cancel,save);dialog.append(error,actions);let saved=false,busy=false;cancel.onclick=()=>dialog.close();dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});dialog.addEventListener('close',()=>{dialog.remove();resolve(saved)},{once:true});save.onclick=async()=>{if(busy)return;try{const revenueKopecks=parseRevenue(input.value);busy=true;save.disabled=cancel.disabled=true;await api('/api/admin/leads/'+x.id,'PATCH',{status:'completed',note,revenueKopecks,expectedRevision:x.revision??0,expectedUpdated:x.updated});saved=true;await showLeads();await refreshCount().catch(e=>toast(e.message,true));dialog.close();toast('Полученная сумма сохранена')}catch(e){error.textContent=e.message}finally{busy=false;save.disabled=cancel.disabled=false}};document.body.append(dialog);dialog.showModal();input.focus()})}
async function openIncome(){const dialog=el('dialog'),heading=el('h2','Общий доход'),total=el('p',moneyKopecks(incomeTotal())),list=el('div'),close=el('button','Закрыть','quiet');close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});function render(){list.replaceChildren();total.textContent=moneyKopecks(incomeTotal());const rows=leadRows.filter(x=>x.status==='completed');if(!rows.length)list.append(el('p','Выполненных заказов пока нет.'));for(const x of rows){const row=el('div',undefined,'lead-card'),edit=el('button','Изменить сумму','quiet');row.append(el('span',(x.name||'Заявка №'+x.id)+' · '+leadPhone(x)+' · '+moneyKopecks(x.revenueKopecks??0)),edit);edit.onclick=guarded(async()=>{await editRevenue(x,x.note||'');await showLeads();render()});list.append(row)}}dialog.append(heading,total,list,close);document.body.append(dialog);render();dialog.showModal()}
function phoneLink(value){const a=el('a',value,'lead-phone'),n=String(value).replace(/\D/g,'');a.href='tel:+'+(n.length===10?'7'+n:n.length===11&&n.startsWith('8')?'7'+n.slice(1):n);a.setAttribute('aria-label','Позвонить: '+value);return a}
async function openLead(id){const x=await api('/api/admin/leads/'+id),p=$('lead-content');p.replaceChildren();$('lead-dialog').querySelector('h2').textContent='Заявка №'+x.id;const overview=el('section',undefined,'lead-overview'),facts=el('dl',undefined,'lead-facts');function fact(label,value,cls=''){const box=el('div',undefined,cls);box.append(el('dt',label));const dd=el('dd');if(typeof value==='string')dd.textContent=value;else dd.append(value);box.append(dd);facts.append(box)}fact('Имя',x.name||'Не указано');fact('Телефон',phoneLink(leadPhone(x)),'lead-fact-phone');fact('Дата и время заявки',new Date(x.created).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}));if(x.estimate){const r=x.estimate;fact(r.partial?'Предварительная стоимость · известная часть':'Предварительная стоимость',range(r.total),'lead-fact-cost');fact('Площадь',r.area+' м²');fact('Рисунок укладки',r.pattern);fact('Что сейчас на полу',r.base);fact('Выбранные материалы',r.spec,'lead-fact-wide')}else fact('Расчёт','Обратный звонок без приложенной сметы','lead-fact-wide');overview.append(facts);const comment=el('div',undefined,'lead-client-comment');comment.append(el('h3','Комментарий клиента'),el('p',x.comment||'Без комментария'));overview.append(comment);p.append(overview);
 if(x.works?.length){
  const grid=el('div',undefined,'lead-works');
  for(const {n,id,title} of x.works){
   const link=el('a'),img=el('img');
   link.href='https://skparket.ru/#work-'+n;link.target='_blank';link.rel='noopener noreferrer';
   img.loading='lazy';img.alt='';img.onerror=()=>img.remove();img.src='/api/admin/gallery/media/'+encodeURIComponent(id)+'?size=thumb';
   link.append(img,el('span','№'+n+(title?' · '+title:'')));grid.append(link);
  }
  p.append(el('h3','Выбранные работы'),grid);
 }
 const exports=el('div',undefined,'lead-export-actions'),excel=el('button','Скачать Excel','quiet'),csv=el('button','Скачать CSV','quiet');excel.onclick=()=>exportLead({...x,note:document.querySelector('#lead-content textarea')?.value??x.note});csv.onclick=()=>exportLeadCsv({...x,note:document.querySelector('#lead-content textarea')?.value??x.note});exports.append(excel,csv);p.append(exports,el('p','Excel-файл можно редактировать или загрузить в Google Таблицы. Количество и цены выделены жёлтым; суммы пересчитываются формулами.','muted'));if(x.estimate){const r=x.estimate;p.append(el('h3','Смета заявки'),el('p',r.scope,'muted'));for(const g of r.groups){p.append(el('h4',g.title));for(const row of g.rows){const d=el('div',undefined,'preview-row');d.append(el('span',row.name),el('span',row.cost?range(row.cost):row.excluded?'Материал клиента':'Отдельно'));p.append(d)}}}
 if(x.photos.length){const photos=el('div',undefined,'lead-photos');for(const ph of x.photos){const a=el('a');a.href='/api/admin/photos/'+ph.id;a.target='_blank';a.rel='noopener';const i=el('img');i.src=a.href;i.alt='Фото пола из заявки';a.append(i);photos.append(a)}p.append(el('h3','Фотографии'),photos)}
 const status=select(p,'Статус',x.status,Object.entries(statusLabel)),note=field(p,'Заметка мастера (видна только в админке)',x.note,'textarea');note.maxLength=2000;status.onchange=guarded(async()=>{if(status.value==='completed'){status.value=x.status;const saved=await editRevenue(x,note.value);if(saved)$('lead-dialog').close()}});if(x.status==='completed'){const edit=el('button','Изменить полученную сумму','quiet');edit.onclick=guarded(async()=>{if(await editRevenue(x,note.value))$('lead-dialog').close()});p.append(el('p','Получено: '+moneyKopecks(x.revenueKopecks??0)),edit)}const actions=el('div',undefined,'dialog-actions'),saveButton=el('button','Сохранить'),del=el('button','Удалить заявку','quiet danger');saveButton.onclick=guarded(async()=>{if(status.value==='completed'&&x.status!=='completed'){if(await editRevenue(x,note.value))$('lead-dialog').close();return}await api('/api/admin/leads/'+id,'PATCH',{status:status.value,note:note.value,expectedRevision:x.revision??0,expectedUpdated:x.updated});$('lead-dialog').close();await showLeads();await refreshCount();toast('Заявка обновлена')});del.onclick=guarded(async()=>{if(confirm('Удалить заявку, контакты и фотографии без возможности восстановления?')){await api('/api/admin/leads/'+id,'DELETE',{});$('lead-dialog').close();await showLeads();await refreshCount()}});actions.append(del,saveButton);p.append(actions);$('lead-dialog').showModal();}
for(const d of document.querySelectorAll('dialog'))for(const b of d.querySelectorAll('.close'))b.onclick=()=>d.close();
async function syncIncomingLeads(){if(!csrf)return;if(section==='leads')await showLeads();else await refreshCount()}
setInterval(guarded(syncIncomingLeads),30000);
let leadEventTimer;function scheduleLeadSync(){clearTimeout(leadEventTimer);leadEventTimer=setTimeout(guarded(syncIncomingLeads),100)}
addEventListener('storage',e=>{if(e.key==='sk-parket-pages-demo-v1')scheduleLeadSync()});
addEventListener('sk-demo-update',scheduleLeadSync);
addEventListener('focus',scheduleLeadSync);
addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')scheduleLeadSync()});
try{const s=await api('/api/session');csrf=s.csrf;await start()}catch{/* Login screen; no data accessible without session. */}

function renderSettings(){
 $('content').replaceChildren(el('h2','Уведомления о заявках'),emailTools(),maxTools(),telegramTools(),notificationTools());
}
function emailTools(){
 const box=el('section',undefined,'telegram-tools email-tools');box.setAttribute('aria-label','Уведомления по почте');
 const text=el('p','Почта: проверяем подключение…'),errBox=el('p',undefined,'email-error'),list=el('ul',undefined,'email-list');
 errBox.hidden=true;errBox.setAttribute('role','status');
 const form=el('form',undefined,'email-add-form'),input=el('input');
 input.type='email';input.placeholder='name@example.ru';input.setAttribute('aria-label','Новый адрес почты');input.maxLength=254;
 const addBtn=el('button','Добавить почту','quiet');addBtn.type='submit';
 form.append(input,addBtn);
 const actions=el('div',undefined,'actions'),test=el('button','Отправить проверочное письмо','quiet'),flushBtn=el('button','','quiet');
 test.disabled=true;flushBtn.hidden=true;actions.append(test,flushBtn);
 box.append(text,errBox,list,form,actions);
 const post=(action,extra={})=>api('/api/admin/telegram','POST',{provider:'email',action,...extra});
 function draw(s){
  if(!box.isConnected)return;
  const recipients=Array.isArray(s.recipients)?s.recipients:(s.recipient?[s.recipient]:[]);
  text.textContent=s.ready?'Почта подключена ('+(s.sender||'SMTP')+'). Получателей: '+recipients.length+'. Ожидают отправки: '+s.pending+'.'+(s.lastSentAt?' Последняя отправка: '+new Date(s.lastSentAt).toLocaleString('ru-RU')+'.':''):'Почта: подключение не завершено'+(recipients.length?'':' — добавьте адрес получателя')+'.';
  errBox.hidden=!s.lastError;if(s.lastError)errBox.textContent='Последняя ошибка доставки: '+s.lastError;
  list.replaceChildren();
  if(!recipients.length){const li=el('li','Нет получателей — добавьте хотя бы один адрес.','muted');list.append(li)}
  for(const addr of recipients){
   const li=el('li'),span=el('span',addr),rm=el('button','Удалить','quiet danger');
   rm.type='button';
   rm.onclick=guarded(async()=>{rm.disabled=true;try{draw(await post('remove',{email:addr}));toast('Адрес '+addr+' удалён.')}finally{rm.disabled=false}});
   li.append(span,rm);list.append(li);
  }
  test.disabled=!s.ready;
  flushBtn.hidden=!(s.pending>0&&s.ready);
  flushBtn.textContent='Отправить ожидающие ('+s.pending+')';
 }
 form.onsubmit=guarded(async e=>{
  e.preventDefault();const email=input.value.trim();if(!email)return toast('Введите адрес почты.',true);
  addBtn.disabled=true;try{draw(await post('add',{email}));input.value='';toast('Адрес добавлен.')}finally{addBtn.disabled=false}
 });
 test.onclick=guarded(async()=>{test.disabled=true;try{const r=await post('test');draw(r);toast('Почтовый сервер принял письмо. Проверьте входящие и папку «Спам».')}catch(e){await api('/api/admin/telegram?provider=email').then(draw).catch(()=>{});throw e}finally{test.disabled=false}});
 flushBtn.onclick=guarded(async()=>{flushBtn.disabled=true;try{const r=await post('flush');draw(r);toast(r.pending?'Часть писем осталась в очереди ('+r.pending+').':'Ожидающие письма отправлены.')}finally{flushBtn.disabled=false}});
 queueMicrotask(()=>api('/api/admin/telegram?provider=email').then(draw).catch(()=>{text.textContent='Не удалось проверить подключение почты. Обновите страницу.'}));
 return box;
}
function maxTools(){
 const box=el('section',undefined,'telegram-tools');box.setAttribute('aria-label','Уведомления MAX');
 const text=el('p','MAX: проверяем подключение…'),actions=el('div',undefined,'actions'),result=el('p');result.setAttribute('role','status');result.style.whiteSpace='pre-line';result.hidden=true;box.append(text,actions,result);
 const post=action=>api('/api/admin/telegram','POST',{provider:'max',action});
 const report=message=>{result.hidden=false;result.textContent=message};
 function button(label,fn){const b=el('button',label,'quiet');b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){report(e.message)}finally{b.disabled=false}};actions.append(b);return b}
 async function refresh(){const s=await api('/api/admin/telegram?provider=max');if(!box.isConnected)return;
  text.textContent=s.connected?'MAX подключён. Уведомления содержат ссылку на админку без контактов клиентов. В очереди: '+s.pending+'.':s.ready?'MAX: подключите свой личный чат для уведомлений о заявках.':'MAX: требуется подключить MAX_BOT_TOKEN из Lockbox к функции.';
  actions.replaceChildren();
  button('Проверить соединение MAX',async()=>{report('Проверяем соединение…');const r=await post('diagnose');report(r.correctBot?'Соединение с MAX установлено. Токен бота подтверждён.':'MAX доступен, но токен принадлежит другому боту.');});
  const pair=button(s.connected?'Изменить получателя MAX':'Подключить личный чат MAX',async()=>{
   report('Создаём ссылку подключения…');const r=await post('pair');actions.replaceChildren();
   const link=el('a','Открыть бота MAX','telegram-open');link.href=r.url;link.target='_blank';link.rel='noopener noreferrer';actions.append(link);
   report('Откройте бота по ссылке и нажмите «Начать». Если диалог уже открыт, отправьте ему команду:\n/start '+r.code+'\nЗатем нажмите «Подтвердить подключение MAX». Ссылка действует 10 минут.');
   button('Подтвердить подключение MAX',async()=>{const confirmed=await post('confirm');if(confirmed.connected){await refresh();report(confirmed.testSent?'Чат MAX подключён. Проверочное сообщение отправлено.':'Чат MAX подключён, но проверочное сообщение не отправлено. Нажмите «Проверить уведомление MAX».')}else report(confirmed.message)});
  });pair.disabled=!s.ready;
  if(s.connected)button('Проверить уведомление MAX',async()=>{await post('test');report('MAX принял проверочное сообщение. Проверьте личный чат с ботом.')});
 }
 queueMicrotask(()=>refresh().catch(e=>report('Не удалось проверить MAX: '+e.message)));return box;
}
function telegramTools(){
 const box=el('section',undefined,'telegram-tools');box.setAttribute('aria-label','Уведомления Telegram');
 const text=el('p','Telegram: проверяем подключение…'),actions=el('div',undefined,'actions');box.append(text,actions);
 const diagnostics=el('p',undefined,'muted');diagnostics.hidden=true;diagnostics.setAttribute('role','status');diagnostics.style.whiteSpace='pre-line';box.append(diagnostics);
 const post=action=>api('/api/admin/telegram','POST',{action});
 const diagnose=el('button','Диагностика соединения','quiet');diagnose.id='telegram-diagnose';
 diagnose.onclick=async()=>{diagnose.disabled=true;diagnostics.hidden=false;diagnostics.textContent='Проверяем доступ из облачной функции. Это может занять около 10 секунд…';try{const r=await post('diagnose');const describe=(label,x)=>label+': '+(x?.reachable?'соединение установлено (HTTP '+x.status+').':'соединение не установлено; этап: '+(x?.phase||'неизвестен')+', код: '+(x?.code||'неизвестен')+'.');diagnostics.textContent=[describe('Telegram',r.telegram),describe('Другой внешний сайт',r.external),r.telegram?.reachable?'Telegram доступен. Повторите подключение личного чата.':r.external?.reachable?'Другой сайт доступен, но соединение с Telegram не установлено. Нужно проверить доступ сервера к api.telegram.org:443.':'Обе проверки не прошли. Нужно проверить исходящий доступ облачной функции в интернет.'].join('\n')}catch(e){diagnostics.textContent='Не удалось выполнить диагностику: '+e.message}finally{diagnose.disabled=false}};
 actions.append(diagnose);
 async function refresh(){const s=await api('/api/admin/telegram');if(!box.isConnected)return;
  text.textContent=s.connected?'Telegram @skparket_bot подключён к личному чату. В сообщениях нет контактов клиентов. В очереди: '+s.pending+'.':s.ready?'Telegram @skparket_bot: подключите личный чат. Бот должен использоваться только для уведомлений этого сайта.':'Telegram: требуется настройка токена в Lockbox.';
  actions.replaceChildren(diagnose);const pair=el('button',s.connected?'Изменить получателя':'Подключить личный чат','quiet');pair.disabled=!s.ready;
  pair.onclick=guarded(async()=>{pair.disabled=true;try{const result=await post('pair');text.textContent='Откройте бота по ссылке и нажмите «Старт». Затем подтвердите подключение здесь. Ссылка действует 10 минут.';actions.replaceChildren();const link=el('a','Открыть @skparket_bot','telegram-open');link.href=result.url;link.target='_blank';link.rel='noopener noreferrer';const confirm=el('button','Я нажал «Старт» — проверить');confirm.id='telegram-confirm';confirm.onclick=guarded(async()=>{confirm.disabled=true;try{const r=await post('confirm');if(r.connected){await refresh();toast(r.testSent?'Чат подключён. Проверочное сообщение отправлено.':'Чат подключён. Telegram временно не принял проверочное сообщение.')}else toast(r.message)}finally{confirm.disabled=false}});actions.append(link,confirm)}finally{pair.disabled=false}});actions.append(pair);
  if(s.connected){const test=el('button','Проверить Telegram','quiet');test.onclick=guarded(async()=>{test.disabled=true;try{await post('test');toast('Telegram принял проверочное сообщение. Проверьте личный чат с ботом.')}finally{test.disabled=false}});actions.append(test)}
 }
 queueMicrotask(()=>refresh().catch(()=>{text.textContent='Не удалось проверить Telegram. Обновите страницу.'}));return box;
}
