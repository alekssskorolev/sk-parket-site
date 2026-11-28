'use strict';
const {randomBytes}=require('node:crypto');
const {SOURCES,SOURCE_BY_ID,fetchAllSources}=require('./price-sources');

const DAY=86400000;
const DEFAULT_INTERVAL_DAYS=3;
const MIN_INTERVAL_DAYS=1;
const MAX_INTERVAL_DAYS=30;

const initialSync=()=>({
 enabled:false,
 intervalDays:DEFAULT_INTERVAL_DAYS,
 generation:0,
 nextAt:0,
 lastAttemptAt:0,
 lastCheckedAt:0,
 lastAppliedAt:0,
 lastPrice:null,
 lastError:'',
 lease:null,
 leaseUntil:0,
 items:{}
});

const findItem=(c,def)=>c?.[def.collection]?.find(x=>x.id===def.itemId)||null;

function itemSignature(c,def){
 const x=findItem(c,def);
 if(!x)return 'null';
 const keys=def.collection==='woods'
  ? ['name','spec','active','price']
  : def.collection==='finishes'
   ? ['name','spec','active','price','pricingMode','areaPrice','packSize','coverage']
   : ['name','spec','active','kind','unit','price','pricingMode','areaPrice','consumption','packSize','packUnit','smallPackSize','smallPackPrice'];
 return JSON.stringify(Object.fromEntries(keys.map(k=>[k,x[k]])));
}

const targetSignature=c=>itemSignature(c,SOURCE_BY_ID.get('items/glue'));

function pauseForManual(p){
 p.priceSync={
  ...initialSync(),
  ...p.priceSync,
  enabled:false,
  generation:(p.priceSync?.generation||0)+1,
  lease:null,
  leaseUntil:0,
  lastError:'Синхронизация отключена: материал изменён вручную.'
 };
}

function applyPriceEdit(p,fn,normalizeConfig=x=>x){
 const beforeCfg=normalizeConfig(p.draft);
 const before=SOURCES.map(def=>itemSignature(beforeCfg,def));
 const enabled=(p.priceSync||initialSync()).enabled;
 const v=fn(p);
 if(enabled){
  const afterCfg=normalizeConfig(v.draft);
  if(SOURCES.some((def,i)=>before[i]!==itemSignature(afterCfg,def)))pauseForManual(v);
 }
 return v;
}

function validIntervalDays(v){
 return Number.isInteger(v)&&v>=MIN_INTERVAL_DAYS&&v<=MAX_INTERVAL_DAYS;
}

function nextSchedule(t,intervalDays=1){
 const days=validIntervalDays(intervalDays)?intervalDays:1;
 const d=new Date(t);
 const base=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),3,0);
 const first=base>t?base:base+DAY;
 return first+(days-1)*DAY;
}

function scheduleLabel(days){
 if(days===1)return 'Ежедневно в 06:00 по Москве';
 const mod100=days%100,mod10=days%10;
 const word=mod100>=11&&mod100<=14?'дней':mod10===1?'день':mod10>=2&&mod10<=4?'дня':'дней';
 return 'Раз в '+days+' '+word+' в 06:00 по Москве';
}

const fail=(status,message)=>{throw Object.assign(Error(message),{status,publicError:true})};

function effectivePack(x,def){
 if(def.collection==='woods')return x.price;
 if(def.collection==='finishes')return x.pricingMode==='area'?x.areaPrice*x.coverage:x.price;
 return x.pricingMode==='area'?x.areaPrice/x.consumption:x.price;
}

function validateItemTarget(c,def){
 const x=findItem(c,def);
 if(!x||!x.active)return {ok:false,error:'Позиция отключена или не найдена в прайсе.'};
 if(def.collection==='woods'){
  if(!Number.isFinite(x.price)||x.price<=0)return {ok:false,error:'Некорректная текущая цена паркета.'};
  return {ok:true,item:x};
 }
 if(def.collection==='finishes'){
  if(!Number.isFinite(x.coverage)||x.coverage<=0||!Number.isFinite(x.packSize)||x.packSize<=0)return {ok:false,error:'Проверьте упаковку и расход лака.'};
  if(def.packSize!=null&&Math.abs(x.packSize-def.packSize)>=1e-6)return {ok:false,error:'Объём упаковки лака не совпадает с магазином.'};
  if(def.packUnit&&x.packUnit!==undefined&&x.packUnit!==def.packUnit)return {ok:false,error:'Единица упаковки лака не совпадает с магазином.'};
  return {ok:true,item:x};
 }
 if(x.kind!=='material'||x.unit!=='pack'||!Number.isFinite(x.consumption)||x.consumption<=0){
  return {ok:false,error:'Материал должен быть активен и считаться по упаковкам.'};
 }
 if(def.packSize!=null&&(!Number.isFinite(x.packSize)||Math.abs(x.packSize-def.packSize)>=1e-6)){
  return {ok:false,error:'Объём упаковки материала не совпадает с магазином.'};
 }
 if(def.packUnit&&x.packUnit!==def.packUnit){
  return {ok:false,error:'Единица упаковки материала не совпадает с магазином.'};
 }
 return {ok:true,item:x};
}

function createPriceSync({storage,fetchImpl=fetchAllSources,validateConfig,normalizeConfig=x=>x,now=()=>Date.now()}){
 let skipUntil=0;

 function summary(p){
  const s={...initialSync(),...p.priceSync};
  const days=validIntervalDays(s.intervalDays)?s.intervalDays:DEFAULT_INTERVAL_DAYS;
  const publishedCfg=normalizeConfig(p.published.config);
  const draftCfg=normalizeConfig(p.draft);
  const glueDef=SOURCE_BY_ID.get('items/glue');
  const glue=findItem(publishedCfg,glueDef);
  const itemsMap=s.items&&typeof s.items==='object'?s.items:{};
  const items=SOURCES.map(def=>{
   const pub=findItem(publishedCfg,def);
   const st=itemsMap[def.id]||{};
   return {
    id:def.id,
    collection:def.collection,
    itemId:def.itemId,
    name:pub?.name||def.label,
    label:def.label,
    store:def.store,
    storeName:def.storeName,
    source:def.url,
    unitLabel:def.unitLabel,
    packSize:def.packSize||null,
    packUnit:def.packUnit||null,
    smallPackSize:def.smallPackSize||null,
    currentPrice:pub?effectivePack(pub,def):null,
    currentSmallPrice:def.smallPackSize&&pub&&typeof pub.smallPackPrice==='number'?pub.smallPackPrice:null,
    lastPrice:st.lastPrice??null,
    lastSmallPrice:st.lastSmallPrice??null,
    lastCheckedAt:st.lastCheckedAt||null,
    lastAppliedAt:st.lastAppliedAt||null,
    lastError:st.lastError||'',
    hasDraftDiff:itemSignature(draftCfg,def)!==itemSignature(publishedCfg,def)
   };
  });
  return {
   enabled:s.enabled,
   intervalDays:days,
   schedule:scheduleLabel(days),
   revision:p.revision,
   nextAt:s.enabled?(s.nextAt||nextSchedule(now(),days)):null,
   lastCheckedAt:s.lastCheckedAt||null,
   lastAppliedAt:s.lastAppliedAt||null,
   lastError:s.lastError||'',
   checking:s.leaseUntil>now(),
   items,
   source:glueDef.url,
   lastPrice:itemsMap['items/glue']?.lastPrice??s.lastPrice??null,
   packPrice:glue?effectivePack(glue,glueDef):null,
   rate:glue?(glue.pricingMode==='area'?glue.areaPrice:glue.price*glue.consumption):null
  };
 }

 const status=async()=>summary(await storage.syncRead());

 async function configure(revision,enabled,intervalDays){
  if(typeof enabled!=='boolean')fail(422,'Укажите режим обновления цены');
  if(intervalDays!==undefined&&!validIntervalDays(intervalDays))fail(422,'Период обновления должен быть от 1 до 30 дней.');
  await storage.syncMutate(p=>{
   if(p.revision!==revision)fail(409,'Цены изменились. Обновите настройки.');
   const old={...initialSync(),...p.priceSync};
   const days=intervalDays!==undefined?intervalDays:(validIntervalDays(old.intervalDays)?old.intervalDays:DEFAULT_INTERVAL_DAYS);
   if(enabled){
    const pub=normalizeConfig(p.published.config),dr=normalizeConfig(p.draft);
    const anyValid=SOURCES.some(def=>validateItemTarget(pub,def).ok&&validateItemTarget(dr,def).ok);
    if(!anyValid)fail(409,'Нет активных позиций для автоматического обновления цен.');
   }
   p.priceSync={
    ...old,
    enabled,
    intervalDays:days,
    generation:old.generation+1,
    nextAt:enabled?nextSchedule(now(),days):0,
    lease:null,
    leaseUntil:0,
    lastError:''
   };
   p.revision++;
   return {value:p,result:true};
  });
  skipUntil=0;
  return status();
 }

 async function check(manual=true,onlyId=null){
  if(onlyId!==null&&onlyId!==undefined&&(typeof onlyId!=='string'||!SOURCE_BY_ID.has(onlyId))){
   fail(400,'Неизвестный товар для проверки.');
  }
  const targetDefs=onlyId?[SOURCE_BY_ID.get(onlyId)]:SOURCES;
  const started=now(),lease=randomBytes(16).toString('hex');
  const claim=await storage.syncMutate(p=>{
   const s={...initialSync(),...p.priceSync};
   const days=validIntervalDays(s.intervalDays)?s.intervalDays:DEFAULT_INTERVAL_DAYS;
   if(s.leaseUntil>started){if(manual)fail(409,'Проверка уже выполняется');return {result:null}}
   if(!manual&&(!s.enabled||s.nextAt>started))return {result:null};
   if(manual&&s.lastAttemptAt&&started-s.lastAttemptAt<60000)fail(429,'Повторите проверку через минуту');
   const nextAt=s.enabled?(manual&&onlyId&&s.nextAt>0?s.nextAt:nextSchedule(started,days)):0;
   p.priceSync={...s,intervalDays:days,lastAttemptAt:started,lease,leaseUntil:started+60000,nextAt};
   return {value:p,result:{revision:p.revision,generation:s.generation,enabled:s.enabled}};
  });
  if(!claim)return status();

  let fetched={};
  try{
   const res=await fetchImpl(targetDefs.map(d=>d.id));
   fetched=res&&typeof res==='object'?res:{};
  }catch(e){
   const msg=e?.message||'Не удалось получить цену.';
   for(const def of targetDefs)fetched[def.id]={ok:false,error:msg,source:def.url};
  }

  await storage.syncMutate(p=>{
   const s=p.priceSync;
   if(!s||s.lease!==lease||s.generation!==claim.generation)return {result:false};
   const checkedAt=now();
   const itemsState={...(s.items&&typeof s.items==='object'?s.items:{})};

   const finish=(topError,applied=false)=>{
    p.priceSync={
     ...s,
     lease:null,
     leaseUntil:0,
     lastError:topError,
     lastCheckedAt:checkedAt,
     ...(applied?{lastAppliedAt:checkedAt}:{}),
     lastPrice:itemsState['items/glue']?.lastPrice??s.lastPrice??null,
     items:itemsState
    };
    return {value:p,result:true};
   };

   const validateFetched=(def,res)=>{
    if(!res||res.ok!==true)return res?.error||'Не удалось получить цену.';
    if(!Number.isFinite(res.price)||res.price<def.min||res.price>def.max)return 'Магазин вернул неподходящую цену.';
    if(def.smallPackSize!=null&&(!Number.isFinite(res.smallPrice)||res.smallPrice<def.smallMin||res.smallPrice>def.smallMax)){
     return 'Магазин вернул неподходящую цену малой фасовки.';
    }
    return '';
   };

   if(!s.enabled||!claim.enabled){
    const errors=[];
    for(const def of targetDefs){
     const res=fetched[def.id],err=validateFetched(def,res);
     if(err){
      itemsState[def.id]={...itemsState[def.id],lastCheckedAt:checkedAt,lastError:err};
      errors.push([def,err]);
     }else{
      itemsState[def.id]={
       ...itemsState[def.id],
       lastPrice:res.price,
       ...(def.smallPackSize!=null?{lastSmallPrice:res.smallPrice}:{}),
       lastCheckedAt:checkedAt,
       lastError:''
      };
     }
    }
    const topError=!errors.length?'':errors.length===1?(onlyId?errors[0][1]:errors[0][0].label+': '+errors[0][1]):'Ошибки проверки ('+errors.length+' из '+targetDefs.length+'): подробности в таблице.';
    return finish(topError,false);
   }

   if(p.revision!==claim.revision){
    return finish('Цены изменились во время проверки. Автообновление пропущено.',false);
   }

   let draft=normalizeConfig(p.draft),published=normalizeConfig(p.published.config);
   let anyChanged=false;
   const errors=[];

   for(const def of targetDefs){
    const res=fetched[def.id],err=validateFetched(def,res);
    if(err){
     itemsState[def.id]={...itemsState[def.id],lastCheckedAt:checkedAt,lastError:err};
     errors.push([def,err]);
     continue;
    }
    const nextItemState={
     ...itemsState[def.id],
     lastPrice:res.price,
     ...(def.smallPackSize!=null?{lastSmallPrice:res.smallPrice}:{}),
     lastCheckedAt:checkedAt,
     lastError:''
    };
    const pubCheck=validateItemTarget(published,def),draftCheck=validateItemTarget(draft,def);
    if(!pubCheck.ok||!draftCheck.ok){
     nextItemState.lastError=pubCheck.error||draftCheck.error;
     itemsState[def.id]=nextItemState;
     errors.push([def,nextItemState.lastError]);
     continue;
    }
    if(itemSignature(draft,def)!==itemSignature(published,def)){
     nextItemState.lastError='У материала есть ручной черновик. Автообновление пропущено.';
     itemsState[def.id]=nextItemState;
     errors.push([def,nextItemState.lastError]);
     continue;
    }
    const oldPub=pubCheck.item;
    const oldPrice=effectivePack(oldPub,def);
    const ratio=res.price/oldPrice;
    if(!Number.isFinite(ratio)||ratio<0.7||ratio>1.3){
     nextItemState.lastError='Цена изменилась более чем на 30%. Проверьте магазин и при необходимости задайте цену вручную.';
     itemsState[def.id]=nextItemState;
     errors.push([def,nextItemState.lastError]);
     continue;
    }
    const hasMatchingSmall=def.smallPackSize!=null&&typeof oldPub.smallPackSize==='number'&&Math.abs(oldPub.smallPackSize-def.smallPackSize)<1e-6;
    if(hasMatchingSmall&&typeof oldPub.smallPackPrice==='number'&&oldPub.smallPackPrice>0){
     const smallRatio=res.smallPrice/oldPub.smallPackPrice;
     if(!Number.isFinite(smallRatio)||smallRatio<0.7||smallRatio>1.3){
      nextItemState.lastError='Цена малой упаковки изменилась более чем на 30%. Проверьте магазин и при необходимости задайте цену вручную.';
      itemsState[def.id]=nextItemState;
      errors.push([def,nextItemState.lastError]);
      continue;
     }
    }
    try{
     const beforeSig=itemSignature(published,def);
     const trialDraft=structuredClone(draft),trialPub=structuredClone(published);
     for(const cfg of [trialDraft,trialPub]){
      const item=findItem(cfg,def);
      item.price=res.price;
      if(def.collection==='items'&&item.pricingMode==='area')item.areaPrice=res.price*item.consumption;
      if(def.collection==='finishes'&&item.pricingMode==='area')item.areaPrice=res.price/item.coverage;
      if(hasMatchingSmall)item.smallPackPrice=res.smallPrice;
     }
     validateConfig(trialDraft);
     validateConfig(trialPub);
     draft=trialDraft;
     published=trialPub;
     if(itemSignature(published,def)!==beforeSig){
      anyChanged=true;
      nextItemState.lastAppliedAt=checkedAt;
     }
     itemsState[def.id]=nextItemState;
    }catch(e){
     nextItemState.lastError=e.publicError?e.message:'Материал изменён или имеет некорректные настройки. Цена не обновлена.';
     itemsState[def.id]=nextItemState;
     errors.push([def,nextItemState.lastError]);
    }
   }

   if(anyChanged){
    const version=p.published.version+1,created=new Date(checkedAt).toISOString();
    p.draft=draft;
    p.published={version,updated:created,config:published};
    p.history=[{id:version,created,config:published},...p.history].slice(0,20);
    p.revision++;
   }

   const topError=!errors.length?'':errors.length===1?(onlyId?errors[0][1]:errors[0][0].label+': '+errors[0][1]):'Ошибки обновления ('+errors.length+' из '+targetDefs.length+'): подробности в таблице.';
   return finish(topError,anyChanged);
  });

  return status();
 }

 async function scheduled(){
  const t=now(),d=new Date(t);
  if(t<skipUntil||d.getUTCHours()!==3||d.getUTCMinutes()>10)return;
  await check(false);
  skipUntil=nextSchedule(t,1);
 }

 return {
  status,
  configure,
  check:(manual=true,onlyId=null)=>typeof manual==='string'?check(true,manual):check(manual,onlyId),
  scheduled
 };
}

module.exports={createPriceSync,initialSync,itemSignature,targetSignature,pauseForManual,applyPriceEdit,nextSchedule,DEFAULT_INTERVAL_DAYS};
