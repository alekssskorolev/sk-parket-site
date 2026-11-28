class InputError extends Error {constructor(message){super(message);this.status=422;}}
/* Shared calculation engine: used by site, admin preview and server. No executable formulas in data. */
export function optimalPacks(needed,bigSize,bigPrice,smallSize,smallPrice){
 if(needed<=1e-8)return {bigCount:0,smallCount:0,cost:0};
 const fullBig=Math.floor(needed/bigSize+1e-8);
 const candidates=new Set([0]);
 const start=Math.max(0,fullBig-Math.ceil(smallSize/bigSize)-2);
 for(let b=start;b<=fullBig+1;b++)candidates.add(b);
 let best=null;
 for(const bigCount of candidates){
  const rem=Math.max(0,needed-bigCount*bigSize);
  const smallCount=rem<=1e-8?0:Math.ceil(rem/smallSize-1e-8);
  const cost=Math.round((bigCount*bigPrice+smallCount*smallPrice)*100)/100;
  if(!best||cost<best.cost-1e-8||(Math.abs(cost-best.cost)<=1e-8&&bigCount+smallCount<best.bigCount+best.smallCount)){
   best={bigCount,smallCount,cost};
  }
 }
 return best;
}
export function isChemical(x,key){return key==='finishes'||key==='items'&&x.kind==='material'&&x.unit==='pack'}
export function estimateGroup(x){return x.group==='base'?(x.kind==='work'?'work':'chem'):x.group}
export function materialData(x,key){const finish=key==='finishes',match=String(x.spec||'').match(/(\d+(?:[.,]\d+)?)\s*(кг|л)(?=\s|[·;,.]|$)/u),size=x.packSize||(match?Number(match[1].replace(',','.')):1),packUnit=finish?'л':x.packUnit||(match?match[2]:'уп.');const usage=finish?size/x.coverage:x.consumption*size;return {size,packUnit,usage,rate:x.pricingMode==='area'?x.areaPrice:finish?x.price/x.coverage:x.price*x.consumption,mode:x.pricingMode||'pack'}}
// Changing a table's price per m² must not switch the purchase method.
export function updateMaterialRate(x,key,rate){
 if(!isChemical(x,key)||!Number.isFinite(rate)||rate<.01||rate>10000000)throw new InputError('Проверьте цену за м²');
 const m=materialData(x,key);
 if(m.mode==='area'){x.areaPrice=rate;return}
 const packPrice=key==='finishes'?rate*x.coverage:rate/x.consumption;
 if(!Number.isFinite(packPrice)||packPrice<.01||packPrice>10000000)throw new InputError('Стоимость упаковки должна быть от 0,01 до 10 000 000 ₽. Проверьте цену и расход.');
 x.price=packPrice;
}
const legacyExclusions='Расчёт предполагает пригодное основание. Доставка, подъём, ремонт основания, демонтаж, плинтусы и вывоз — отдельно.';
export const defaultExclusions='В расчёт входят выбранные материалы и перечисленные работы. Демонтаж старого покрытия, ремонт и выравнивание основания, доставка, подъём, плинтусы и вывоз мусора рассчитываются отдельно — если они нужны.';
export function calculationExclusions(c){return c.exclusions===legacyExclusions?defaultExclusions:c.exclusions}
function defaultPresets(c){
 const pick=(key,id)=>c[key]?.some(x=>x.id===id&&x.active)?id:(c.defaults?.[key]||c[key]?.find(x=>x.active)?.id||null);
 const pickItem=id=>c.items?.some(x=>x.id===id&&x.active&&x.kind==='material')?id:null;
 const glue=pickItem('glue'),putty=pickItem('putty');
 return [
  {id:'econom',name:'Эконом',note:'Базовый комплект для спокойного бюджета',active:true,isDefault:false,wood:pick('woods','rustic'),finish:pick('finishes','eco'),pattern:pick('patterns','straight'),foundation:pick('foundations','plywood'),...(glue?{glue}:{}),...(putty?{putty}:{})},
  {id:'standard',name:'Стандарт',note:'Оптимальный баланс цены и износостойкости',active:true,isDefault:true,wood:pick('woods','natur'),finish:pick('finishes','premium'),pattern:pick('patterns','herringbone'),foundation:pick('foundations','plywood'),...(glue?{glue}:{}),...(putty?{putty}:{})},
  {id:'premium',name:'Премиум',note:'Отборный паркет и 2-компонентный лак',active:true,isDefault:false,wood:pick('woods','radial'),finish:pick('finishes','royalmatt'),pattern:pick('patterns','herringbone'),foundation:pick('foundations','plywood'),...(glue?{glue}:{}),...(putty?{putty}:{})}
 ];
}
function fillPresetMaterials(c){
 const hasGlue=c.items?.some(x=>x.id==='glue'&&x.active&&x.kind==='material');
 const hasPutty=c.items?.some(x=>x.id==='putty'&&x.active&&x.kind==='material');
 for(const p of c.presets){
  if(!['econom','standard','premium'].includes(p?.id))continue;
  if(!('glue' in p)&&hasGlue)p.glue='glue';
  if(!('putty' in p)&&hasPutty)p.putty='putty';
 }
}
export function normalizeConfig(raw){
 if(!raw||typeof raw!=='object')return raw;
 const c=structuredClone(raw);
 if(c.calcModelVersion>=4){
  if(!Array.isArray(c.presets))c.presets=defaultPresets(c);
  else fillPresetMaterials(c);
  return c;
 }
 if(!(c.calcModelVersion>=2)){
  if(!Array.isArray(c.items))c.items=[];
  if(!c.items.some(x=>x.id==='screed-level')){
   c.items.push({id:'screed-level',name:'Выравнивание стяжки',price:0,kind:'work',unit:'m2',consumption:1,group:'work',owner:'none',spec:'Выравнивание равнителем',waste:0,active:true,note:''});
  }
  const activeItemIds=new Set(c.items.filter(x=>x.active).map(x=>x.id));
  const standardBases=[
   {id:'flat-screed',name:'Ровная стяжка (равнитель)',mode:'choose',active:true,note:'Ровное основание под укладку. Пригодность и влажность проверим при осмотре.',recipe:[]},
   {id:'screed',name:'Стяжка (от застройщика)',mode:'choose',active:true,note:'Для невыровненной стяжки в расчёт добавляется выравнивание равнителем. Точный объём подготовки определим при осмотре.',recipe:activeItemIds.has('screed-level')?['screed-level']:[]},
   {id:'ready',name:'Фанера уже уложена',mode:'existing',active:true,note:'Покупку и монтаж новой фанеры не считаем — остаётся только её шлифовка. Состояние и крепление проверим на объекте.',recipe:['ply-sand'].filter(id=>activeItemIds.has(id))},
   {id:'old',name:'Старое покрытие',mode:'choose',active:true,note:'Условный расчёт нового пола. Демонтаж и ремонт основания не включены.',recipe:[]},
   {id:'unknown',name:'Не знаю',mode:'choose',active:true,note:'Считаем как по ровной стяжке с укладкой на фанеру — это самый надёжный способ. Точный состав подготовки определим при осмотре.',recipe:[]}
  ];
  const standardBaseIds=new Set(standardBases.map(x=>x.id));
  const customBases=(Array.isArray(c.bases)?c.bases:[]).filter(x=>!standardBaseIds.has(x.id));
  c.bases=[...standardBases,...customBases];
  if(c.defaults&&c.defaults.bases==='screed')c.defaults.bases='flat-screed';
  if(!Array.isArray(c.foundations))c.foundations=[];
  for(const f of c.foundations){
   if(!Array.isArray(f.recipe))f.recipe=[];
   if(f.id==='plywood')f.recipe=f.recipe.filter(id=>id!=='primer'&&id!=='prime-work');
   if(f.id==='direct'){for(const id of ['prime-work','primer'])if(activeItemIds.has(id)&&!f.recipe.includes(id))f.recipe.push(id);}
  }
  if(!c.foundations.some(x=>x.id==='foundation-unknown')){
   c.foundations.push({id:'foundation-unknown',name:'Не знаю',active:true,note:'Подберём подходящий способ устройства основания после осмотра пола. Стоимость основания рассчитаем отдельно.',individual:true,recipe:[]});
  }
 }
 if(!(c.calcModelVersion>=3)){
  if(Array.isArray(c.woods)){
   for(const w of c.woods){
    if(['rustic','natur','radial'].includes(w.id))w.spec='420 × 70 × 15 мм';
   }
  }
  if(Array.isArray(c.items)){
   const putty=c.items.find(x=>x.id==='putty');
   if(putty&&putty.smallPackSize==null&&putty.smallPackPrice==null&&(putty.packSize||5)>1){
    if(!putty.packSize)putty.packSize=5;
    if(!putty.packUnit)putty.packUnit='л';
    putty.smallPackSize=1;
    putty.smallPackPrice=3250;
   }
   const primer=c.items.find(x=>x.id==='primer');
   if(primer&&!primer.packSize&&primer.consumption===1&&primer.price===270){
    primer.unit='pack';
    primer.packSize=5.5;
    primer.packUnit='кг';
    primer.consumption=0.02;
    primer.price=22650;
    primer.smallPackSize=1.1;
    primer.smallPackPrice=5250;
    primer.spec='5,5 кг · расход 0,11 кг/м²';
   }
  }
 }
 if(!Array.isArray(c.items))c.items=[];
 if(!c.items.some(x=>x.id==='level-mix')){
  c.items.push({id:'level-mix',name:'Самовыравнивающаяся смесь',price:150,kind:'material',unit:'m2',consumption:1,group:'chem',owner:'none',spec:'',waste:0,active:true,note:'Конечная стоимость зависит от перепада высот стяжки'});
 }
 if(!c.items.some(x=>x.id==='level-prime-work')){
  c.items.push({id:'level-prime-work',name:'Грунтование стяжки',price:20,kind:'work',unit:'m2',consumption:1,group:'work',owner:'none',spec:'Перед выравниванием стяжки',waste:0,active:true,note:''});
 }
 const activeIdsV4=new Set(c.items.filter(x=>x.active).map(x=>x.id));
 const screedIds=new Set(['screed-level','level-prime-work','level-mix']);
 if(Array.isArray(c.bases)){
  for(const b of c.bases){
   if(!Array.isArray(b.recipe))b.recipe=[];
   if(b.id==='screed'){
    const rest=b.recipe.filter(id=>!screedIds.has(id));
    b.recipe=[...['level-prime-work','screed-level','level-mix'].filter(id=>activeIdsV4.has(id)),...rest];
   }else if(['flat-screed','ready','old','unknown'].includes(b.id)){
    b.recipe=b.recipe.filter(id=>!screedIds.has(id));
   }
  }
 }
 if(Array.isArray(c.finishes)){
  const eco=c.finishes.find(x=>x.id==='eco');
  if(eco&&eco.name==='Berger Eco Gold · 1-компонентный')eco.name='Berger Aqua-Seal SmartHome · 1-компонентный';
  const prem=c.finishes.find(x=>x.id==='premium');
  if(prem&&prem.name==='Berger · 2-компонентный')prem.name='Berger Aqua-Seal CeramicStar · 2-компонентный';
  if(prem&&prem.spec==='3 слоя; модель уточняется')prem.spec='3 слоя';
  if(!c.finishes.some(x=>x.id==='royalmatt')){
   c.finishes.push({id:'royalmatt',name:'Berger Aqua-Seal 2KPU RoyalMat · 2-компонентный',active:true,note:'',spec:'3 слоя · ультраматовый',price:36400,packSize:5.5,coverage:17.6});
  }
 }
 if(c.defaults&&c.defaults.finishes==='eco'&&c.finishes?.some(x=>x.id==='premium'&&x.active))c.defaults.finishes='premium';
 if(!Array.isArray(c.presets)){
  c.presets=defaultPresets(c);
 }else{
  fillPresetMaterials(c);
  const std=c.presets.find(p=>p?.id==='standard');
  if(std&&std.finish==='eco'&&c.finishes?.some(x=>x.id==='premium'&&x.active))std.finish='premium';
  const prm=c.presets.find(p=>p?.id==='premium');
  if(prm&&prm.finish==='premium'&&c.finishes?.some(x=>x.id==='royalmatt'&&x.active))prm.finish='royalmatt';
 }
 if(Array.isArray(c.woods)){
  const ni=c.woods.findIndex(w=>w.id==='natur'),ri=c.woods.findIndex(w=>w.id==='rustic');
  if(ni>=0&&ri>=0&&ni<ri){const t=c.woods[ni];c.woods[ni]=c.woods[ri];c.woods[ri]=t;}
 }
 c.calcModelVersion=4;
 return c;
}
export function validateConfig(c) {
 const fail=s=>{throw new InputError(s)};
 if(!c||c.schema!==1)fail('Неверная версия данных');
 if(c.calcModelVersion!==undefined&&(!Number.isInteger(c.calcModelVersion)||c.calcModelVersion<1))fail('Неверная версия модели расчёта');
 const text=(v,n=250)=>typeof v==='string'&&v.length<=n&&!/[\u0000-\u0008\u000b-\u001f]/.test(v);
 const num=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
 if(!text(c.note,2000)||!text(c.exclusions,2000)||typeof c.demo!=='boolean')fail('Проверьте пояснения');
 for(const k of ['workLow','workHigh','materialLow','materialHigh'])if(!num(c.margins?.[k],0,60))fail('Разброс должен быть от 0 до 60%');
 const all=new Set();
 for(const key of ['woods','finishes','patterns','bases','foundations','items']){
  if(!Array.isArray(c[key])||!c[key].length||c[key].length>100)fail('Проверьте раздел '+key);
  for(const x of c[key]){
   if(!text(x.id,50)||!/^[-a-z0-9]+$/.test(x.id)||all.has(x.id))fail('Некорректный или повторный код');all.add(x.id);
   if(!text(x.name,150)||!x.name.trim()||!text(x.note||'',1000)||typeof x.active!=='boolean')fail('Проверьте название и описание');
   if(['woods','finishes','patterns','items'].includes(key)){
    const minPrice=key==='items'&&x.kind==='work'?0:0.01;
    if(!num(x.price,minPrice,10000000))fail(minPrice===0?'Цена должна быть не меньше нуля':'Цена должна быть больше нуля');
   }
   if(['woods','finishes'].includes(key)&&!text(x.spec,150))fail('Укажите характеристику материала');
   if(key==='finishes'&&(!num(x.packSize,.01,1000)||!num(x.coverage,.01,100000)))fail('Укажите объём и площадь банки на весь цикл');
   if(isChemical(x,key)){if(x.pricingMode!==undefined&&!['area','pack'].includes(x.pricingMode))fail('Выберите способ расчёта материала');if(x.pricingMode==='area'&&!num(x.areaPrice,.01,10000000))fail('Цена за м² должна быть больше нуля');if(x.packSize!==undefined&&!num(x.packSize,.01,1000))fail('Проверьте объём упаковки');if(x.packUnit!==undefined&&!['л','кг','уп.'].includes(x.packUnit))fail('Проверьте единицу расхода');if(key==='items'){const hasSmallSize=x.smallPackSize!==undefined&&x.smallPackSize!==null,hasSmallPrice=x.smallPackPrice!==undefined&&x.smallPackPrice!==null;if(hasSmallSize!==hasSmallPrice)fail('Укажите и объём, и цену малой упаковки');if(hasSmallSize){const m=materialData(x,'items');if(!num(x.smallPackSize,.01,1000)||!(x.smallPackSize<m.size))fail('Объём малой упаковки должен быть меньше основной');if(!num(x.smallPackPrice,.01,10000000))fail('Цена малой упаковки должна быть больше нуля');}}}
   if(key==='patterns'&&(!num(x.waste,0,100)||!['straight','herringbone','checker','custom','unknown'].includes(x.visual)||typeof x.individual!=='boolean'))fail('Проверьте рисунок и запас');
   if(key==='bases'&&!['choose','existing'].includes(x.mode))fail('Проверьте сценарий основания');
   if(key==='foundations'&&x.individual!==undefined&&typeof x.individual!=='boolean')fail('Проверьте параметр основания');
   if(key==='items'&&(!['work','material'].includes(x.kind)||!['m2','pack','sheet'].includes(x.unit)||!['none','chem'].includes(x.owner)||!num(x.consumption,.00001,100)||!num(x.waste,0,100)||!text(x.spec,150)||!['base','chem','work'].includes(x.group)))fail('Проверьте единицы, расход и тип позиции');
  }
 }
 const ids=new Map(c.items.map(x=>[x.id,x]));
 const recipes=[...c.bases,...c.foundations,{name:'Общий состав',active:true,recipe:c.common}];
 for(const x of recipes){
  if(!Array.isArray(x.recipe)||x.recipe.length>100||new Set(x.recipe).size!==x.recipe.length||x.recipe.some(id=>!ids.has(id)))fail('Состав содержит неизвестную или повторную позицию: '+x.name);
  if(x.active&&x.recipe.some(id=>!ids.get(id).active))fail('В активном составе отключена позиция: '+x.name);
 }
 for(const key of ['woods','finishes','patterns','bases','foundations'])if(!c[key].some(x=>x.active&&x.id===c.defaults?.[key]))fail('Выберите активный базовый вариант: '+key);
 if(c.presets!==undefined){
  if(!Array.isArray(c.presets)||!c.presets.length||c.presets.length>20)fail('Проверьте раздел presets');
  const presetIds=new Set();
  for(const p of c.presets){
   if(!p||typeof p!=='object')fail('Проверьте пресет');
   if(!text(p.id,50)||!/^[-a-z0-9]+$/.test(p.id)||presetIds.has(p.id))fail('Некорректный или повторный код пресета');presetIds.add(p.id);
   if(!text(p.name,150)||!p.name.trim()||!text(p.note||'',1000)||typeof p.active!=='boolean')fail('Проверьте название и описание пресета');
   if(p.isDefault!==undefined&&typeof p.isDefault!=='boolean')fail('Проверьте настройку пресета по умолчанию');
   let hasParam=false;
   for(const [field,sectionKey] of [['wood','woods'],['finish','finishes'],['pattern','patterns'],['foundation','foundations']]){
    const val=p[field];
    if(val!==undefined&&val!==null&&val!==''){
     hasParam=true;
     const target=c[sectionKey].find(x=>x.id===val);
     if(!target)fail('Пресет ссылается на неизвестный вариант: '+p.name);
     if(p.active&&!target.active)fail('В активном пресете выбран отключённый вариант: '+p.name);
    }
   }
   for(const field of ['glue','putty']){
    const val=p[field];
    if(val!==undefined&&val!==null&&val!==''){
     hasParam=true;
     const target=ids.get(val);
     if(!target||target.kind!=='material')fail('Пресет ссылается на неизвестный материал: '+p.name);
     if(p.active&&!target.active)fail('В активном пресете выбран отключённый материал: '+p.name);
    }
   }
   if(p.active&&!hasParam)fail('Выберите хотя бы один параметр для активного пресета: '+p.name);
  }
 }
 // Repeated positions across recipes counted once; they cannot be charged twice.
 return c;
}
const PRIMER_IDS=new Set(['primer','prime-work']);
const SCREED_LEVEL_IDS=new Set(['screed-level','level-prime-work','level-mix']);
const EXISTING_EXCLUDED_IDS=new Set(['ply-sheet','ply-mount','ply-glue','primer','prime-work']);
const FOUNDATION_UNKNOWN_EXCLUDED_IDS=new Set(['ply-sheet','ply-mount','ply-glue','ply-sand','primer','prime-work']);
const EMPTY_SET=new Set();
export function calculate(rawConfig,s) {
 const c=normalizeConfig(rawConfig);
 const find=(key,id)=>{const x=c[key].find(x=>x.id===id&&x.active);if(!x)throw new InputError('Вариант больше недоступен: '+key);return x};
 const area=Number(s.area);if(!Number.isFinite(area)||area<1||area>10000)throw new InputError('Площадь от 1 до 10 000 м²');
 const wood=find('woods',s.wood),finish=find('finishes',s.finish),pattern=find('patterns',s.pattern),base=find('bases',s.base),foundation=find('foundations',s.foundation);
 const selectedGlue=s.glue?c.items.find(x=>x.id===s.glue&&x.active&&x.kind==='material'):null;
 if(s.glue&&!selectedGlue)throw new InputError('Вариант больше недоступен: glue');
 const selectedPutty=s.putty?c.items.find(x=>x.id===s.putty&&x.active&&x.kind==='material'):null;
 if(s.putty&&!selectedPutty)throw new InputError('Вариант больше недоступен: putty');
 const presetObj=s.preset&&Array.isArray(c.presets)?c.presets.find(p=>p.id===s.preset)||null:null;
 const isExisting=base.mode==='existing';
 const isFoundationIndividual=base.mode==='choose'&&!!foundation.individual;
 const isPlywood=base.mode==='choose'&&!isFoundationIndividual&&(foundation.id==='plywood'||(foundation.recipe||[]).some(id=>id==='ply-sheet'||id==='ply-mount'));
 const isDirect=base.mode==='choose'&&!isFoundationIndividual&&foundation.id==='direct';
 const excludedIds=isExisting?EXISTING_EXCLUDED_IDS:isFoundationIndividual?FOUNDATION_UNKNOWN_EXCLUDED_IDS:isPlywood?PRIMER_IDS:EMPTY_SET;
 const q=n=>Math.round(n*100)/100;
 const rows=[];
 const add=(name,detail,price,quantity,kind,group,excluded=false,pending=false,unit='м²')=>{
  const m=c.margins,low=kind==='work'?m.workLow:m.materialLow,high=kind==='work'?m.workHigh:m.materialHigh;
  rows.push({name,detail,unit,kind,quantity:q(quantity),excluded,pending,group,cost:excluded||pending?null:[Math.round(price*quantity*(1-low/100)),Math.round(price*quantity*(1+high/100))]});
 };
 const woodArea=Math.ceil(area*(1+pattern.waste/100)*10-1e-8)/10;
 add(wood.name,wood.spec+' · '+woodArea+' м² · запас '+pattern.waste+'%'+(wood.note?' · '+wood.note:''),wood.price,woodArea,'material','wood',!!s.ownParquet,pattern.individual&&!s.ownParquet);
 const seen=new Set();
 const addItem=id=>{
  if(seen.has(id)||excludedIds.has(id)||(base.id!=='screed'&&SCREED_LEVEL_IDS.has(id)))return;seen.add(id);
  const x=c.items.find(x=>x.id===id&&x.active);if(!x)throw new InputError('Некорректный состав');
  const group=estimateGroup(x);
  if(isChemical(x,'items')&&x.pricingMode==='area'){const m=materialData(x,'items'),quantity=area*(1+x.waste/100);add(x.name,area+' м² · расход '+q(m.usage)+' '+m.packUnit+'/м²'+(x.waste?' · запас '+x.waste+'%':'')+' · '+x.spec,x.areaPrice,quantity,x.kind,group,!!s.ownSupplies&&x.owner==='chem',false,'м²');return}
  if(isChemical(x,'items')&&x.pricingMode!=='area'&&typeof x.smallPackSize==='number'&&x.smallPackSize>0&&typeof x.smallPackPrice==='number'&&x.smallPackPrice>0){
   const m=materialData(x,'items');
   if(x.smallPackSize<m.size){
    const needed=area*m.usage*(1+(x.waste||0)/100);
    const opt=optimalPacks(needed,m.size,x.price,x.smallPackSize,x.smallPackPrice);
    const usageLabel='расход '+q(m.usage)+' '+m.packUnit+'/м²';
    if(opt.bigCount===0){
     add(x.name,[opt.smallCount+' уп. × '+x.smallPackSize+' '+m.packUnit,usageLabel,x.note].filter(Boolean).join(' · '),x.smallPackPrice,opt.smallCount,x.kind,group,!!s.ownSupplies&&x.owner==='chem',false,'уп.');
    }else if(opt.smallCount===0){
     add(x.name,[opt.bigCount+' уп. × '+m.size+' '+m.packUnit,usageLabel,x.note].filter(Boolean).join(' · '),x.price,opt.bigCount,x.kind,group,!!s.ownSupplies&&x.owner==='chem',false,'уп.');
    }else{
     add(x.name,[opt.bigCount+' × '+m.size+' '+m.packUnit+' + '+opt.smallCount+' × '+x.smallPackSize+' '+m.packUnit,usageLabel,x.note].filter(Boolean).join(' · '),opt.cost,1,x.kind,group,!!s.ownSupplies&&x.owner==='chem',false,'компл.');
    }
    return;
   }
  }
  const raw=area*x.consumption*(1+x.waste/100),quantity=x.unit==='m2'?q(raw):Math.ceil(raw-1e-8);
  const unit={m2:'м²',pack:'уп.',sheet:'лист.'}[x.unit];
  const pending=x.kind==='work'&&x.price===0;
  add(x.name,[quantity+' '+unit,x.spec,x.note].filter(Boolean).join(' · '),x.price,quantity,x.kind,group,!!s.ownSupplies&&x.owner==='chem',pending,unit);
 };
 for(const id of base.recipe)addItem(id);
 if(isFoundationIndividual){
  add('Основание под паркет',foundation.note||'Подберём способ устройства основания после осмотра',0,area,'work','work',false,true);
 }else if(base.mode==='choose'){
  for(const id of foundation.recipe)addItem(id);
  if(isDirect){for(const id of ['prime-work','primer'])if(c.items.some(x=>x.id===id&&x.active))addItem(id);}
 }
 add('Укладка · '+pattern.name,area+' м² · '+pattern.note,pattern.price,area,'work','work',false,pattern.individual);
 let glueApplied=false,puttyApplied=false;
 for(const id of c.common){
  if(id==='glue'&&selectedGlue){addItem(selectedGlue.id);glueApplied=true;continue}
  if(id==='putty'&&selectedPutty){addItem(selectedPutty.id);puttyApplied=true;continue}
  addItem(id);
 }
 if(selectedGlue&&!glueApplied)addItem(selectedGlue.id);
 if(selectedPutty&&!puttyApplied)addItem(selectedPutty.id);
 const packs=Math.ceil(area/finish.coverage-1e-8);
 if(finish.pricingMode==='area'){const m=materialData(finish,'finishes');add('Лак · '+finish.name,area+' м² · расход '+q(m.usage)+' л/м² на все 3 слоя · '+finish.spec,finish.areaPrice,area,'material','chem',!!s.ownSupplies,false,'м²')}else add('Лак · '+finish.name,packs+' уп. × '+finish.packSize+' л · '+finish.spec+' · 1 уп. на '+finish.coverage+' м² на весь цикл',finish.price,packs,'material','chem',!!s.ownSupplies,false,'уп.');
 const total=rows.reduce((a,x)=>x.cost?[a[0]+x.cost[0],a[1]+x.cost[1]]:a,[0,0]);
 const titles={wood:'Паркет',chem:'Материалы',work:'Работы'};
 const groups=Object.entries(titles).map(([id,title])=>({title,rows:rows.filter(x=>x.group===id)})).filter(g=>g.rows.length);
 const scope=[base.note,base.mode==='choose'?foundation.note:'',calculationExclusions(c)].filter(Boolean).join(' ');
 const patternIndividual=!!pattern.individual;
 const foundationIndividual=isFoundationIndividual;
 const partial=patternIndividual||foundationIndividual;
 const hasPending=rows.some(x=>x.pending);
 const foundationName=base.mode==='existing'?base.name:foundation.name;
 return {total,groups,scope,partial,patternIndividual,foundationIndividual,hasPending,area,pattern:pattern.name,base:base.name,foundation:foundationName,preset:presetObj?presetObj.name:null,spec:wood.name+' · '+wood.spec+'; '+foundationName+'; '+finish.name,selection:{area,wood:wood.id,finish:finish.id,pattern:pattern.id,base:base.id,foundation:foundation.id,ownParquet:!!s.ownParquet,ownSupplies:!!s.ownSupplies,...(selectedGlue?{glue:selectedGlue.id}:{}),...(selectedPutty?{putty:selectedPutty.id}:{}),...(presetObj?{preset:presetObj.id}:{})}};
}
