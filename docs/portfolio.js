import {galleryImages} from './image-manifest.js';
import {API_ORIGIN} from './api.js';

const categories=['Все','Ёлка','Разбежка','Шашка','Плетёнка','Интерьеры','Геометрия','Розетки','Панно','Фризы и детали'];
const storageKey='skparket:chosen-works';
const $=id=>document.getElementById(id);
function node(tag,text){
 const el=document.createElement(tag);
 if(text!=null)el.textContent=text;
 return el;
}
function button(text,action,label){
 const el=node('button',text);
 el.type='button';
 el.onclick=action;
 if(label)el.setAttribute('aria-label',label);
 return el;
}

export function groupsFor({items,orders={}}){
 const groups=new Map([['Все',items]]);
 for(const category of categories.slice(1)){
  const members=new Map(items.filter(x=>x.cats.includes(category)).map(x=>[x.n??x.id,x]));
  const ordered=[];
  for(const n of orders[category]||[]){
   if(members.has(n)){ordered.push(members.get(n));members.delete(n)}
  }
  ordered.push(...members.values());
  if(ordered.length)groups.set(category,ordered);
 }
 return groups;
}

function legacy(items,selectable=true){
 const lookup=JSON.parse($('pf-legacy')?.textContent||'{}');
 const photos=[];
 for(const item of items){
  for(const key of ['before','after']){
   const path=item[key]?.path||item[key];
   if(!/^\/api\/gallery\/images\/[a-f0-9-]{36}$/i.test(path))continue;
   const id=path.split('/').pop(),[n,...cats]=lookup[id]||[];
   const variant=galleryImages[path],url=API_ORIGIN+path;
   const title=(item.mode==='single'?'':key==='before'?'До — ':'После — ')+item.title;
   const note=item.kind==='visualization'?'Визуализация варианта укладки':'';
   const number=selectable?n:item.n;
   const label=[number?'№ '+number:'',note].filter(Boolean).join(' · ');
   photos.push({id,n:selectable?n:undefined,cats,label,title,alt:label?label+' · '+title:title,
    thumb:variant?.webp.split(' ')[0]||url,main:variant?.src||url,src:variant?.full||url});
  }
 }
 return groupsFor({items:photos});
}

function reveal(row,box){
 const a=row.getBoundingClientRect(),b=box.getBoundingClientRect();
 if(a.top<b.top+3||a.bottom>b.bottom-3)box.scrollTop+=(a.top+a.bottom-b.top-b.bottom)/2;
 if(a.left<b.left+3||a.right>b.right-3)box.scrollLeft+=(a.left+a.right-b.left-b.right)/2;
}

export function createPortfolio({zoom,consult,changed,busy}){
 const tabs=$('pf-tabs'),rail=$('pf-rail'),dialog=$('callback-dialog');
 const selectors=document.querySelectorAll('.pf-select');
 const picked=node('div'),chips=node('div'),heading=node('strong');
 picked.id='pf-picked';picked.hidden=true;picked.append(heading,chips);
 $('contact-form').prepend(picked);
 const originalTitle=$('callback-title').textContent;
 dialog.addEventListener('close',()=>{picked.hidden=true;clearChips();$('callback-title').textContent=originalTitle});
 const observer=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
   if(isIntersecting&&target.isConnected){
    target.src=target.dataset.url;
    observer.unobserve(target);
   }
  }
 });
 function preview(url){
  const img=node('img');img.alt='';img.decoding='async';img.dataset.url=url;
  observer.observe(img);
  return img;
 }
 let groups,byNumber,photos,index=0,chosen=new Set();
 const numbers=()=>[...chosen],ids=()=>numbers().map(n=>byNumber.get(n).id);
 function update(refreshTiles=true){
  const yes=chosen.has(photos[index].n);
  for(const el of selectors){
   el.hidden=!photos[index].n;
   el.textContent=yes?'Выбрано':chosen.size>=50?'Лимит 50':'Выбрать';
   el.disabled=!yes&&chosen.size>=50;
   el.setAttribute('aria-pressed',yes);
  }
  $('pf-total').textContent=chosen.size;
  $('pf-reset').hidden=!chosen.size;
  if(refreshTiles)Array.from(rail.children).forEach((el,i)=>el.classList.toggle('chosen',chosen.has(photos[i].n)));
 }
 function clearChips(){
  for(const img of chips.querySelectorAll('img'))observer.unobserve(img);
  chips.replaceChildren();
 }
 function review(){
  heading.textContent='Выбранные работы · '+chosen.size;
  picked.hidden=!chosen.size;
  clearChips();
  for(const n of chosen){
   const item=byNumber.get(n),chip=node('span');
   const jump=button('№ '+n,()=>{
    if(busy())return;
    dialog.close();
    category('Все',item);
    $('pf-open').focus({preventScroll:true});
    $('pf-open').scrollIntoView({block:'center'});
   },'Посмотреть № '+n);
   jump.prepend(preview(item.thumb));
   chip.append(jump,button('×',()=>toggle(n),'Убрать № '+n));
   chips.append(chip);
  }
 }
 function toggle(n){
  if(!n||busy())return;
  if(!chosen.delete(n)&&chosen.size<50)chosen.add(n);
  saveChoice();
 }
 $('pf-reset').onclick=()=>{
  if(busy()||!chosen.size)return;
  chosen.clear();
  clearChips();
  saveChoice();
 };
 function saveChoice(){
  try{localStorage.setItem(storageKey,JSON.stringify(numbers().map(n=>({n,id:byNumber.get(n).id}))))}catch{}
  changed();update();
  if(dialog.open)review();
 }
 for(const el of selectors)el.onclick=()=>toggle(photos[index].n);
 $('pf-consult').onclick=()=>{
  if(busy())return;
  review();$('callback-title').textContent='Получить консультацию';
  consult();dialog.scrollTop=0;
 };
 const main=$('pf-main');
 let visible=false,warmTimer;
 const warm=new Map();
 function displayMain(){
  clearTimeout(warmTimer);
  if(!visible||!photos?.length)return;
  const url=photos[index].main;
  if(main.getAttribute('src')!==url)main.src=url;
  if(photos.length<2||navigator.connection?.saveData||/2g/.test(navigator.connection?.effectiveType||''))return;
  // Wait out rapid swipes. Never queue the whole collection.
  warmTimer=setTimeout(()=>{
   const urls=new Set([url,photos[(index+1)%photos.length].main,photos[(index+photos.length-1)%photos.length].main]);
   for(const key of warm.keys())if(!urls.has(key))warm.delete(key);
   for(const key of urls){
    if(key===url||warm.has(key))continue;
    const img=new Image();
    warm.set(key,img);
    img.fetchPriority='low';img.decoding='async';
    img.onerror=()=>{if(warm.get(key)===img)warm.delete(key)};
    img.src=key;
   }
  },100);
 }
 new IntersectionObserver(([entry])=>{
  visible=entry.isIntersecting;
  displayMain();
 }).observe(main);
 function show(i){
  rail.children[index]?.removeAttribute('aria-current');
  index=(i+photos.length)%photos.length;
  const item=photos[index];
  main.alt=item.alt;
  displayMain();
  $('pf-title').textContent=item.title;
  $('pf-number').textContent=item.label??('№ '+item.n);
  const tile=rail.children[index];
  tile.setAttribute('aria-current','true');
  reveal(tile,rail);update(false);
 }
 function category(name,item){
  photos=groups.get(name);
  for(const tab of tabs.children){
   const active=tab.dataset.name===name;
   tab.setAttribute('aria-pressed',active);
   if(active)reveal(tab,tabs);
  }
  $('pf-prev').hidden=$('pf-next').hidden=photos.length<2;
  observer.disconnect();
  rail.replaceChildren(...photos.map((photo,i)=>{
   const tile=button(null,()=>show(i),photo.alt);
   tile.classList.toggle('chosen',chosen.has(photo.n));
   tile.append(preview(photo.thumb));
   if(photo.n)tile.append(node('span','№ '+photo.n));
   return tile;
  }));
  rail.scrollTop=rail.scrollLeft=0;
  show(item?photos.indexOf(item):0);
 }
 function linkedItem(){return byNumber?.get(Number(location.hash.match(/^#work-(\d+)$/)?.[1]))}
 function deepLink(){
  const item=linkedItem();
  if(!item||$('work-dialog').open||dialog.open)return;
  category('Все',item);
  $('portfolio').scrollIntoView({block:'start'});
 }
 window.addEventListener('hashchange',deepLink);
 const step=direction=>show(index+direction);
 $('pf-prev').onclick=()=>step(-1);
 $('pf-next').onclick=()=>step(1);
 $('pf-open').onclick=()=>zoom(photos,index,show);
 $('portfolio').addEventListener('keydown',e=>{
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
   e.preventDefault();step(e.key==='ArrowRight'?1:-1);
   if(rail.contains(e.target))rail.children[index].focus({preventScroll:true});
  }
 });
 new ResizeObserver(()=>{if(photos?.length)reveal(rail.children[index],rail)}).observe(rail);
 function mount(g){
  const portfolio=g?.portfolio;
  const fallback=()=>legacy(JSON.parse($('pf-fallback').textContent),false);
  if(portfolio?.items?.length){
   const items=portfolio.items.map(x=>{
    const url=API_ORIGIN+'/api/gallery/images/'+encodeURIComponent(x.id)+'?size=';
    const title='№ '+x.n+' · '+x.title;
    return {...x,thumb:url+'thumb',main:url+'main',src:url+'full',alt:title};
   });
   groups=groupsFor({...portfolio,items});
  }else groups=g?.configured?legacy(g.items):fallback();
  byNumber=new Map(groups.get('Все').filter(item=>item.n).map(item=>[item.n,item]));
  try{chosen=new Set(JSON.parse(localStorage.getItem(storageKey)).filter(x=>x&&byNumber.has(x.n)&&byNumber.get(x.n).id===x.id).map(x=>x.n).slice(0,50))}catch{}
  if(!groups.get('Все').length){
   $('works').hidden=true;
   document.querySelectorAll('a[href="#works"]').forEach(a=>a.hidden=true);
   return;
  }
  $('portfolio').hidden=false;
  $('pf-total').parentElement.hidden=!byNumber.size;
  tabs.hidden=groups.size<2;
  for(const [name,list] of groups){
   const tab=button(name,()=>category(name));
   tab.dataset.name=name;tab.append(node('small',' · '+list.length));tabs.append(tab);
  }
  category('Все',linkedItem());
  if(linkedItem())$('portfolio').scrollIntoView({block:'start'});
 }
 return {mount,numbers,ids,step};
}
