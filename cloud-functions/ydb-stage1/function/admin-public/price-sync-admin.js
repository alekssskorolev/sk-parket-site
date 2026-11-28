const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const fmt=n=>typeof n==='number'?n.toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽':'—';
const fmtSize=n=>typeof n==='number'?n.toLocaleString('ru-RU',{maximumFractionDigits:2}):'';
const date=t=>t?new Date(t).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})+' МСК':'Ещё не выполнялась';
const INTERVAL_OPTIONS=[[1,'Каждый день'],[2,'Раз в 2 дня'],[3,'Раз в 3 дня (по умолчанию)'],[5,'Раз в 5 дней'],[7,'Раз в 7 дней'],[14,'Раз в 14 дней'],[30,'Раз в 30 дней']];

function priceCell(td,item,mainVal,smallVal,emptyText){
 if(mainVal==null){td.append(node('span',emptyText,'muted'));return}
 if(item.smallPackSize!=null){
  const u=item.packUnit||'';
  td.append(
   node('div',fmtSize(item.packSize)+' '+u+': '+fmt(mainVal),'price-sync-line'),
   node('div',fmtSize(item.smallPackSize)+' '+u+': '+fmt(smallVal),'price-sync-line')
  );
 }else{
  td.append(node('div',fmt(mainVal),'cell-primary'));
 }
}

export function createPriceSyncAdmin({api,toast,canChange,onChanged,onManual}){
 let root=null,state=null,busy=false,busyLabel='';
 const BASE='/api/admin/config?view=price-sync';
 async function run(fn,label='Выполняем…'){
  if(busy)return;
  if(!canChange())return toast('Сначала сохраните или отмените изменения цен.',true);
  busy=true;busyLabel=label;render();
  try{await fn()}catch(e){toast(e.message,true)}finally{busy=false;busyLabel='';render()}
 }
 async function refresh(){state=await api(BASE);render()}
 function button(label,fn,cls='quiet',statusText='Выполняем…'){
  const b=node('button',label,cls);
  b.disabled=busy;b.type='button';b.onclick=()=>run(fn,statusText);
  return b;
 }
 function render(){
  if(!root?.isConnected||!state)return;
  root.replaceChildren();
  const box=node('section',undefined,'panel price-sync-panel');
  box.append(
   node('h2','Обновление цен из магазинов'),
   node('p','Автоматическая проверка '+(state.items?.length||9)+' позиций: паркет (piterparket.ru) и паркетная химия (parquetsale.ru).','muted')
  );

  const controls=node('div',undefined,'price-sync-controls');
  const toggleLabel=node('label',undefined,'check'),checkbox=node('input');
  checkbox.type='checkbox';checkbox.checked=!!state.enabled;checkbox.disabled=busy;
  checkbox.onchange=()=>{
   const enabled=checkbox.checked;checkbox.checked=!!state.enabled;
   run(async()=>{
    state=await api(BASE,'PUT',{revision:state.revision,enabled,intervalDays:state.intervalDays});
    await onChanged();
    toast(enabled?'Автообновление включено. Следующая проверка — по расписанию.':'Автообновление отключено. Цены редактируются вручную.');
   },'Сохраняем настройки…');
  };
  toggleLabel.append(checkbox,node('span','Автоматически обновлять цены в калькуляторе'));

  const periodLabel=node('label','Период обновления','price-sync-period');
  const periodSelect=node('select');
  periodSelect.disabled=busy;
  const opts=[...INTERVAL_OPTIONS];
  if(Number.isInteger(state.intervalDays)&&!opts.some(([v])=>v===state.intervalDays)){
   opts.push([state.intervalDays,'Раз в '+state.intervalDays+' дн.']);
   opts.sort((a,b)=>a[0]-b[0]);
  }
  for(const [val,label] of opts){
   const o=node('option',label);o.value=String(val);periodSelect.append(o);
  }
  periodSelect.value=String(state.intervalDays||3);
  periodSelect.onchange=()=>{
   const intervalDays=Number(periodSelect.value);
   periodSelect.value=String(state.intervalDays||3);
   run(async()=>{
    state=await api(BASE,'PUT',{revision:state.revision,enabled:!!state.enabled,intervalDays});
    await onChanged();
    toast('Период обновления сохранён: '+state.schedule+'.');
   },'Сохраняем настройки…');
  };
  periodLabel.append(periodSelect);
  controls.append(toggleLabel,periodLabel);
  box.append(controls);

  const dl=node('dl',undefined,'lead-facts price-sync-facts');
  const facts=[
   ['Режим',state.enabled?'Автоматически · '+state.schedule:'Ручной · автопроверка выключена'],
   ...(state.enabled?[['Следующая проверка',date(state.nextAt)]]:[]),
   ['Последняя проверка',date(state.lastCheckedAt)],
   ...(state.lastAppliedAt?[['Последнее применение цен',date(state.lastAppliedAt)]]:[])
  ];
  for(const [title,value] of facts){
   const d=node('div');d.append(node('dt',title),node('dd',value));dl.append(d);
  }
  box.append(dl);

  const status=node('p',busy?(busyLabel||'Проверяем цены в магазинах…'):state.lastError||'',state.lastError&&!busy?'price-sync-err':'muted');
  status.setAttribute('role','status');
  box.append(status);

  const actions=node('div',undefined,'actions');
  actions.append(
   button(state.enabled?'Проверить и обновить все сейчас':'Проверить цены в магазинах',async()=>{
    state=await api('/api/admin/publish?view=price-sync','POST',{action:'check'});
    await onChanged();
    toast(state.lastError||(!state.enabled?'Цены в магазинах проверены. Ручные цены не менялись.':'Проверка всех позиций завершена.'),!!state.lastError);
   },'','Проверяем цены в магазинах…'),
   button('Обновить статус',refresh,'quiet','Обновляем статус…')
  );
  box.append(actions);

  const headings=['Товар','В калькуляторе','В магазине','Статус','Действия'];
  const wrap=node('div',undefined,'table-wrap price-sync-table-wrap');
  const table=node('table',undefined,'price-sync-table');
  const thead=node('thead'),trHead=node('tr');
  for(const h of headings)trHead.append(node('th',h));
  thead.append(trHead);table.append(thead);
  const tbody=node('tbody');

  for(const item of state.items||[]){
   const tr=node('tr');

   const tdName=node('td');
   tdName.append(node('strong',item.name,'cell-primary'));
   const meta=node('small');
   if(typeof item.source==='string'&&/^https:\/\//.test(item.source)){
    const link=node('a',item.storeName);
    link.href=item.source;link.target='_blank';link.rel='noopener noreferrer';
    meta.append(link,document.createTextNode(' · '+item.unitLabel));
   }else{
    meta.textContent=(item.storeName||'')+' · '+item.unitLabel;
   }
   tdName.append(meta);

   const tdCurrent=node('td');
   priceCell(tdCurrent,item,item.currentPrice,item.currentSmallPrice,'Нет цены');
   if(item.hasDraftDiff)tdCurrent.append(node('small','Есть ручной черновик','price-sync-warn'));

   const tdShop=node('td');
   priceCell(tdShop,item,item.lastPrice,item.lastSmallPrice,'Ещё не проверена');

   const tdStatus=node('td');
   if(item.lastError){
    tdStatus.append(node('span',item.lastError,'price-sync-err'));
   }else if(item.lastCheckedAt){
    const diff=(item.lastPrice!=null&&item.currentPrice!=null&&Math.abs(item.lastPrice-item.currentPrice)>0.01)||(item.smallPackSize!=null&&item.lastSmallPrice!=null&&item.currentSmallPrice!=null&&Math.abs(item.lastSmallPrice-item.currentSmallPrice)>0.01);
    tdStatus.append(node('div',diff?'Цена отличается':'Совпадает',diff?'price-sync-warn':'price-sync-ok'));
    tdStatus.append(node('small',date(item.lastCheckedAt)));
   }else{
    tdStatus.append(node('span','Не проверялась','muted'));
   }

   const tdActions=node('td');
   const rowActions=node('div',undefined,'actions');
   rowActions.append(
    button('Проверить',async()=>{
     state=await api('/api/admin/publish?view=price-sync','POST',{action:'check',itemId:item.id});
     await onChanged();
     const updated=(state.items||[]).find(x=>x.id===item.id);
     const msg=updated?.lastError||(!state.enabled?item.name+': цена проверена. Ручная цена не менялась.':item.name+': проверка завершена.');
     toast(msg,!!updated?.lastError);
    },'quiet','Проверяем «'+item.name+'»…'),
    button('Вручную',async()=>{
     await onManual({collection:item.collection,itemId:item.itemId});
    },'quiet','Открываем позицию…')
   );
   tdActions.append(rowActions);

   tr.append(tdName,tdCurrent,tdShop,tdStatus,tdActions);
   [...tr.children].forEach((cell,i)=>{cell.dataset.label=headings[i]});
   tbody.append(tr);
  }
  table.append(tbody);wrap.append(table);
  box.append(wrap);

  box.append(
   node('p','Фанера ФК 12 мм и клей под фанеру (Петрович) обновляются вручную в разделе «Материалы».','muted price-sync-note'),
   node('p','При включённом автообновлении корректные цены применяются сразу к соответствующим товарам. Ошибки магазина, ручной черновик и скачки цены более 30% оставляют прежнюю цену. Ручная правка любой отслеживаемой позиции автоматически выключает автообновление после сохранения черновика.','muted price-sync-note')
  );
  root.append(box);
 }
 return {
  isBusy:()=>busy,
  async mount(container){root=container;root.textContent='Загружаем настройки обновления цен…';await refresh()}
 };
}
