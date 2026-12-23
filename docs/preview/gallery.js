// The published catalog is authoritative. Never fall back to hidden or deleted photos.
window.readPublishedGallery=async function(){
 const {request,origin}=window.skPublic;
 const response=await request('/api/gallery');
 if(!response.ok)throw Error('gallery');
 const {portfolio}=await response.json();
 if(!Array.isArray(portfolio?.items))throw Error('portfolio');
 const byNumber=new Map(),ids=new Set();
 const items=portfolio.items.filter(x=>!x.hidden).map(({n,id,title,cats})=>{
  if(!Number.isSafeInteger(n)||n<1||n>999999||byNumber.has(n)||typeof id!=='string'||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)||ids.has(id)||
    typeof title!=='string'||!Array.isArray(cats)||!cats.length||cats.some(c=>typeof c!=='string'))throw Error('work');
  const url=origin+'/api/gallery/images/'+id+'?size=';
  const item={n,id,title,cats,thumb:url+'thumb',main:url+'main',full:url+'full'};
  byNumber.set(n,item);ids.add(id);return item;
 });
 const groups=new Map([['Все',items]]);
 for(const category of ['Ёлка','Разбежка','Шашка','Плетёнка','Геометрия','Розетки','Панно','Фризы и детали','Интерьеры']){
  const remaining=new Map(items.filter(x=>x.cats.includes(category)).map(x=>[x.n,x]));
  if(!remaining.size)continue;
  const ordered=[];
  for(const n of portfolio.orders?.[category]||[]){
   if(remaining.has(n)){ordered.push(remaining.get(n));remaining.delete(n)}
  }
  groups.set(category,[...ordered,...remaining.values()]);
 }
 return {items,groups,byNumber}
};
