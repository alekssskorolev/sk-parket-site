const BASE='/api/admin/gallery', ALL='Все', HIDDEN='Скрытые';
const categories=['Ёлка','Разбежка','Шашка','Плетёнка','Интерьеры','Геометрия','Розетки','Панно','Фризы и детали'];
const uploads=()=>import('/gallery-admin.js?module=portfolio');
function node(tag,text,cls){
 const el=document.createElement(tag);
 if(text!==undefined)el.textContent=text;
 if(cls)el.className=cls;
 return el;
}
function button(text,fn,cls='quiet'){
 const b=node('button',text,cls);
 b.type='button';
 b.onclick=fn;
 return b;
}

function pickArchive(folder){
 return new Promise((resolve,reject)=>{
  const input=document.createElement('input');
  input.type='file';input.multiple=true;if(folder)input.webkitdirectory=true;
  else input.accept='image/jpeg,image/webp,.jpg,.jpeg,.webp';
  input.oncancel=()=>reject(Error('Импорт отменён'));
  input.onchange=()=>resolve([...input.files]);
  input.click();
 });
}
export function createGalleryAdmin({api,toast}){
 let issues=[],log,summary,report,root,state,items,orders,next,status,active=ALL,dirty=false,busy=false,dragged;
 function load(data){
  const p=data.portfolio;
  items=p.items;
  orders=p.orders;
  next=p.next;
  state=data;
  dirty=false;
 }
 async function run(fn){
  if(busy)return;
  busy=true;
  if(status)status.textContent='Загрузка…';
  root.inert=true;
  try{await fn()}catch(e){toast(e.message,true)}
  finally{busy=false;root.inert=false;draw()}
 }
 async function save(){
  load(await api(BASE,'PUT',{revision:state.revision,portfolio:{items,orders}}));
  toast('Черновик сохранён');
 }
 async function publish(){
  if(dirty||!confirm('Опубликовать сохранённые примеры работ на сайте?'))return;
  load(await api(BASE+'/publish','POST',{revision:state.revision,portfolio:true}));
  toast('Примеры работ опубликованы');
 }
 async function archive(folder,assemble=false){
  const files=await pickArchive(folder);
  report='';
  issues=[];
  log.replaceChildren();
  summary?.remove();
  try{
   const {importArchive}=await uploads();
   const result=await importArchive({files,api,draft:state,assemble,
    onProgress:message=>{status.textContent=message},
    onIssue:message=>{
     issues.push(message);
     log.append(node('p',message));
     log.scrollTop=log.scrollHeight;
    }
   });
   summarize(result,assemble);
  }catch(e){
   report=e.message;
   toast(report.split('\n')[0],true);
  }
 }
 function summarize(result,assemble){
  const {data,added,existing,unmatched,repeated}=result;
  if(data){load(data);active=ALL}
  if(assemble){
   report='В черновике 103 работы. Проверьте их перед публикацией.';
   return;
  }
  report=[
   'Добавлено в черновик: '+added+'.',
   existing&&'Фото или номер уже есть: '+existing+'.',
   repeated&&'Повторов в выборе: '+repeated+'.',
   unmatched&&'Вне подборки или не удалось прочитать: '+unmatched+'. Новые фото загрузите через «+ Добавить фото».',
   added&&'Проверьте черновик перед публикацией.'
  ].filter(Boolean).join(' ');
 }
 function assign(item,cats){
  for(const cat of categories){
   const list=orders[cat]??=[];
   if(!cats.includes(cat))orders[cat]=list.filter(n=>n!==item.n);
   else if(!list.includes(item.n))list.push(item.n);
  }
  item.cats=cats;
 }
 // Hidden works retain their slots even when visible works are reordered.
 function move(rows,from,to){
  if(from===to)return;
  const sorted=rows.slice();
  sorted.splice(to,0,sorted.splice(from,1)[0]);
  let i=0;
  if(active===ALL)items=items.map(x=>x.hidden?x:sorted[i++]);
  else{
   const visible=new Set(rows.map(x=>x.n));
   orders[active]=orders[active].map(n=>visible.has(n)?sorted[i++].n:n);
  }
  dirty=true;
 }
 async function uploadUnique(file,current){
  const {uploadPhoto}=await uploads();
  const id=await uploadPhoto(file,api);
  const duplicate=items.find(x=>x!==current&&x.id===id);
  if(duplicate)throw Error('Это фото уже есть в работе № '+duplicate.n+(duplicate.hidden?' (скрыта)':'')+'.');
  return id;
 }
 function edit(item,rows,index){
  const dialog=node('dialog',undefined,'port-dialog');
  dialog.append(node('h2',item?'Работа № '+item.n:'Добавить фотографии'));
  const title=node('input'),position=node('input'),file=node('input');
  if(item){
   const image=node('img');
   image.src=BASE+'/media/'+item.id+'?size=main';
   image.alt=item.title;
   const name=node('label','Название');
   title.value=item.title;
   title.maxLength=100;
   name.append(title);
   dialog.append(image,name);
   if(!item.hidden){
    const place=node('label','На позицию в разделе «'+active+'» (1–'+rows.length+')');
    Object.assign(position,{type:'number',min:1,max:rows.length,value:index+1,required:true});
    place.append(position);
    dialog.append(place);
   }
  }
  const label=node('label',item?'Заменить фото с сохранением номера':'Выберите одно или несколько фото');
  file.type='file';
  file.accept='image/jpeg,image/png,image/webp';
  file.multiple=!item;
  file.required=!item;
  file.disabled=!state.ready;
  label.append(file);
  const fields=node('fieldset',undefined,'port-cats');
  fields.append(node('legend','Категории'));
  const checks=categories.map(cat=>{
   const l=node('label'),check=node('input');
   check.type='checkbox';
   check.checked=item?item.cats.includes(cat):active===cat;
   check.value=cat;
   l.append(check,node('span',cat));
   fields.append(l);
   return check;
  });
  const error=node('p','','error'),actions=node('div',undefined,'dialog-actions');
  error.setAttribute('role','alert');
  function apply(){
   if(!file.reportValidity()||!position.reportValidity())return;
   const cats=checks.filter(c=>c.checked).map(c=>c.value);
   if(!cats.length){error.textContent='Выберите хотя бы одну категорию.';return}
   const files=[...file.files];
   if(!item&&items.length+files.length>1500){error.textContent='Можно хранить до 1500 работ, включая скрытые.';return}
   dialog.close();
   run(async()=>{
    if(item){
     if(files.length)item.id=await uploadUnique(files[0],item);
     if(!item.hidden)move(rows,index,position.valueAsNumber-1);
     item.title=title.value.replace(/[\x00-\x1f]/g,' ').trim()||'Работа № '+item.n;
     assign(item,cats);
     dirty=true;
     return;
    }
    if(active===HIDDEN)active=ALL;
    for(const [i,f] of files.entries()){
     status.textContent='Загрузка фото '+(i+1)+' из '+files.length;
     let id;
     try{id=await uploadUnique(f)}
     catch(e){throw Error('Добавлено '+i+' из '+files.length+'. '+f.name+': '+e.message)}
     const n=next++,x={n,id,title:f.name.replace(/[\x00-\x1f]/g,' ').replace(/\.[^.]+$/,'').trim().slice(0,100)||'Работа № '+n,hidden:false};
     assign(x,cats);
     items.push(x);
     dirty=true;
    }
    toast('Добавлено фото: '+files.length+'. Сохраните черновик.');
   });
  }
  actions.append(button('Отмена',()=>dialog.close()),button(item?'Применить':'Добавить',apply,''));
  dialog.append(label,fields,error,actions);
  dialog.onclose=()=>dialog.remove();
  root.append(dialog);
  dialog.showModal();
 }
 function draw(){
  if(!root.isConnected)return;
  root.replaceChildren();
  if(!state){
   root.append(button('Повторить загрузку',()=>run(async()=>load(await api(BASE)))));
   return;
  }
  dragged=null;
  const tools=node('div',undefined,'port-tools'),tabs=node('div',undefined,'port-tabs'),grid=node('div',undefined,'port-grid');
  const add=button('+ Добавить фото',()=>edit()),draft=button('Сохранить черновик',()=>run(save)),live=button('Опубликовать',()=>run(publish),'');
  add.disabled=!state.ready;
  draft.disabled=!dirty;
  live.disabled=dirty||!state.ready||!items.length;
  status=node('p',dirty?'Есть несохранённые изменения':'Черновик сохранён','muted');
  status.setAttribute('role','status');
  tools.append(add);
  if(state.ready){
   const panel=node('div',undefined,'port-import');
   const files=button('Выбрать файлы',()=>run(()=>archive(false)));
   const folder=button('Выбрать папку',()=>run(()=>archive(true)));
   files.disabled=folder.disabled=dirty;
   panel.append(node('strong','Загрузить подборку'),files,folder);
   panel.append(node('p',dirty?'Перед импортом сохраните изменения.':'Выберите папку «Для сайта — выжимка 100» или отдельные фотографии из неё. Категории определятся автоматически. Можно загружать частями. Проверочные копии и повторы пропускаются.','muted'));
   if(!state.liveWorksRef&&!dirty){
    panel.append(button('Собрать 103 работы',()=>run(()=>archive(true,true)),''),
     node('p','Выберите подготовленную папку с 99 оригиналами и 4 фото WebP. Сборка заменит весь черновик. Оставьте вкладку открытой. После сбоя выберите папку снова.','muted'));
   }
   log=node('div',undefined,'port-issues');
   for(const issue of issues)log.append(node('p',issue));
   panel.append(log);
   if(report){
    summary=node('p',report);
    summary.setAttribute('role','status');
    panel.append(summary);
   }
   root.append(panel);
  }
  tools.append(status,draft,live);
  root.append(tools);
  if(!state.ready)root.append(node('p','Хранилище недоступно. Загрузка и публикация отключены.','error'));
  const byNumber=new Map(items.map(x=>[x.n,x]));
  let rows;
  for(const cat of [ALL,...categories,HIDDEN]){
   const list=cat===ALL||cat===HIDDEN?items:(orders[cat]||[]).map(n=>byNumber.get(n));
   const subset=list.filter(x=>x&&Boolean(x.hidden)===(cat===HIDDEN));
   const tab=button(cat+' · '+subset.length,()=>{active=cat;draw()});
   tab.setAttribute('aria-pressed',String(cat===active));
   if(cat===active)rows=subset;
   tabs.append(tab);
  }
  root.append(tabs,grid);
  if(!rows.length)grid.append(node('p',active===HIDDEN?'Скрытых работ нет.':'Здесь пока нет работ.','muted'));
  rows.forEach((item,index)=>{
   const card=node('article',undefined,'port-card'),photo=button('',()=>edit(item,rows,index),'port-photo');
   const img=node('img');
   img.loading='lazy';
   img.decoding='async';
   img.alt='';
   img.draggable=false;
   img.src=BASE+'/media/'+item.id+'?size=thumb';
   photo.append(img,node('strong','№ '+item.n),node('span',(item.hidden?'':(index+1)+'. ')+item.title),node('small',item.cats.join(', ')));
   photo.title='Изменить работу № '+item.n+' · '+item.cats.join(', ');
   if(!item.hidden){
    photo.draggable=true;
    photo.ondragstart=e=>{dragged=index;e.dataTransfer.setData('text/plain',String(item.n));e.dataTransfer.effectAllowed='move'};
    photo.ondragend=()=>{dragged=null;grid.querySelector('.port-drop')?.classList.remove('port-drop')};
    card.ondragover=e=>{if(dragged==null)return;e.preventDefault();card.classList.add('port-drop')};
    card.ondragleave=e=>{if(!card.contains(e.relatedTarget))card.classList.remove('port-drop')};
    card.ondrop=e=>{if(dragged==null)return;e.preventDefault();move(rows,dragged,index);draw()};
   }
   card.append(photo,button(item.hidden?'Восстановить':'Скрыть',()=>{
    item.hidden=!item.hidden;
    dirty=true;
    draw();
   }));
   grid.append(card);
  });
 }
 return {
  hasChanges:()=>dirty||busy,isBusy:()=>busy,
  async mount(container){
   root=container;
   if(state){draw();return}
   root.append(node('p','Загружаем примеры работ…'));
   await run(async()=>load(await api(BASE)));
  }
 };
}
