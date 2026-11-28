'use strict';
const https=require('node:https');

const MAX_BYTES=2200000;
const GLOBAL_TIMEOUT_MS=20000;
const MAX_CONCURRENCY=4;

const ALLOWED_HOSTS={
 piterparket:['piterparket.ru','www.piterparket.ru'],
 parquetsale:['www.parquetsale.ru','parquetsale.ru']
};

const SOURCES=Object.freeze([
 Object.freeze({
  id:'woods/rustic',
  collection:'woods',
  itemId:'rustic',
  label:'Дуб · рустик (420×70×15)',
  store:'piterparket',
  storeName:'piterparket.ru',
  url:'https://piterparket.ru/shop/product/parket-dub-rustik-420-70-15-1',
  h1Re:/дуб\s+рустик.*420[*×xх]70[*×xх]15/iu,
  min:500,
  max:30000,
  unitLabel:'м²'
 }),
 Object.freeze({
  id:'woods/natur',
  collection:'woods',
  itemId:'natur',
  label:'Дуб · натур (420×70×15)',
  store:'piterparket',
  storeName:'piterparket.ru',
  url:'https://piterparket.ru/shop/product/parket-dub-natur-420-70-15-1',
  h1Re:/дуб\s+натур.*420[*×xх]70[*×xх]15/iu,
  min:500,
  max:30000,
  unitLabel:'м²'
 }),
 Object.freeze({
  id:'woods/radial',
  collection:'woods',
  itemId:'radial',
  label:'Дуб · селект (420×70×15)',
  store:'piterparket',
  storeName:'piterparket.ru',
  url:'https://piterparket.ru/shop/product/parket-dub-selekt-420-70-15-1',
  h1Re:/дуб\s+селект.*420[*×xх]70[*×xх]15/iu,
  min:500,
  max:30000,
  unitLabel:'м²'
 }),
 Object.freeze({
  id:'items/glue',
  collection:'items',
  itemId:'glue',
  label:'Клей Berger Bond M1X',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/klei/kleya-dlya-parketa/odnokomponentnyj-elastichnyj-poliuretanovyj-klej',
  h1Re:/Berger\s+Bond\s+M1X/iu,
  packSize:7,
  packUnit:'кг',
  min:1000,
  max:100000,
  unitLabel:'7 кг'
 }),
 Object.freeze({
  id:'finishes/eco',
  collection:'finishes',
  itemId:'eco',
  label:'Лак Berger SmartHome',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/laki/lak-parket/odnokomponentnyj-lak-na-vodnoj-osnove-berger-aqua-seal-smarthome-germaniya',
  h1Re:/SmartHome/iu,
  packSize:5,
  packUnit:'л',
  min:1000,
  max:100000,
  unitLabel:'5 л'
 }),
 Object.freeze({
  id:'finishes/premium',
  collection:'finishes',
  itemId:'premium',
  label:'Лак Berger CeramicStar',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/laki/lak-parket/dvukhkomponentnyj-poliuretanovyj-lak-na-vodnoj-osnove-berger-aqua-seal-ceramicstar',
  h1Re:/CeramicStar/iu,
  packSize:5.5,
  packUnit:'л',
  min:1000,
  max:100000,
  unitLabel:'5,5 л'
 }),
 Object.freeze({
  id:'finishes/royalmatt',
  collection:'finishes',
  itemId:'royalmatt',
  label:'Лак Berger 2KPU RoyalMat',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/laki/lak-parket/2-kh-komponentnyj-poliuretanovyj-lak-berger-aqua-seal-2kpu-royalmatt',
  h1Re:/Berger\s+Aqua-Seal\s+2KPU\s+(?:RoyalMat|NaturalWhite)/iu,
  packSize:5.5,
  packUnit:'л',
  min:1000,
  max:100000,
  unitLabel:'5,5 л'
 }),
 Object.freeze({
  id:'items/putty',
  collection:'items',
  itemId:'putty',
  label:'Шпаклёвка Berger Pafuki',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/shpatlevki/rastvor-dlya-prigotovleniya-shpatlevki-na-vodnoj-osnove-berger-aqua-seal-pafuki-germaniya',
  h1Re:/Pafuki/iu,
  packSize:5,
  packUnit:'л',
  smallPackSize:1,
  min:1000,
  max:100000,
  smallMin:500,
  smallMax:30000,
  unitLabel:'5 л / 1 л'
 }),
 Object.freeze({
  id:'items/primer',
  collection:'items',
  itemId:'primer',
  label:'Грунтовка Berger Primer P',
  store:'parquetsale',
  storeName:'parquetsale.ru',
  url:'https://www.parquetsale.ru/parketnya-himiya/klei/grunty-pod-klej/odnokomponentnaya-poliuretanovaya-gruntovka-primer-p',
  h1Re:/Primer\s+P/iu,
  packSize:5.5,
  packUnit:'кг',
  smallPackSize:1.1,
  min:1000,
  max:100000,
  smallMin:500,
  smallMax:30000,
  unitLabel:'5,5 кг / 1,1 кг'
 })
]);

const SOURCE_BY_ID=new Map(SOURCES.map(s=>[s.id,s]));

function stripCode(html){
 return html.replace(/<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi,' ');
}

function plain(html){
 return stripCode(html)
  .replace(/<[^>]*>/g,' ')
  .replace(/&#(x[0-9a-f]+|\d+);/gi,(_,s)=>{
   const n=s[0].toLowerCase()==='x'?parseInt(s.slice(1),16):Number(s);
   return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';
  })
  .replace(/&(nbsp|thinsp|ensp|emsp|quot|amp|lt|gt);/gi,(_,s)=>({nbsp:' ',thinsp:' ',ensp:' ',emsp:' ',quot:'"',amp:'&',lt:'<',gt:'>'}[s.toLowerCase()]))
  .replace(/[\u00a0\u2000-\u200b\u202f\s]+/g,' ')
  .trim();
}

function round2(n){return Math.round(n*100)/100}

function extractNumber(text){
 const matches=[...text.matchAll(/(?<!\d)(\d{1,3}(?:\s\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)/g)];
 if(matches.length!==1)return null;
 const n=Number(matches[0][1].replace(/\s/g,'').replace(',','.'));
 return Number.isFinite(n)?round2(n):null;
}

function parsePiterparket(html,def){
 if(typeof html!=='string'||html.length>MAX_BYTES)throw Error('Некорректная страница магазина.');
 const clean=stripCode(html);
 const h1=plain(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');
 if(!def.h1Re.test(h1))throw Error('Название товара или размер изменились. Цена не обновлена.');
 const noOld=clean.replace(/<(?:div|span|s|del)\b[^>]*class=(?:"[^"]*\bprice-old\b[^"]*"|'[^']*\bprice-old\b[^']*')[^>]*>[\s\S]*?<\/(?:div|span|s|del)>/gi,' ');
 const prices=[];
 for(const div of noOld.matchAll(/<div\b[^>]*class=(?:"[^"]*\bprice-current\b[^"]*"|'[^']*\bprice-current\b[^']*')[^>]*>([\s\S]*?)<\/div>/gi)){
  for(const strong of div[1].matchAll(/<strong\b[^>]*>([\s\S]*?)<\/strong>/gi)){
   const n=extractNumber(plain(strong[1]));
   if(n!==null)prices.push(n);
  }
 }
 const unique=[...new Set(prices)];
 if(unique.length!==1||unique[0]<def.min||unique[0]>def.max)throw Error('Цена товара не распознана однозначно.');
 return {ok:true,price:unique[0],source:def.url};
}

function parseParquetsale(html,def){
 if(typeof html!=='string'||html.length>MAX_BYTES)throw Error('Некорректная страница магазина.');
 const clean=stripCode(html);
 const h1=plain(clean.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||'');
 if(!def.h1Re.test(h1))throw Error('Название товара изменилось. Цена не обновлена.');
 const volMatches=[...clean.matchAll(/<div\b[^>]*class=(?:"[^"]*\bvolume__text\b[^"]*"|'[^']*\bvolume__text\b[^']*')[^>]*>([\s\S]*?)<\/div>/gi)];
 const mainPrices=[],smallPrices=[];
 for(let i=0;i<volMatches.length;i++){
  const m=volMatches[i];
  const start=m.index+m[0].length;
  const end=Math.min(start+2500,volMatches[i+1]?volMatches[i+1].index:clean.length);
  const seg=clean.slice(start,end);
  const priceMatch=seg.match(/<span\b[^>]*class=(?:"[^"]*\bvolume__price\b[^"]*"|'[^']*\bvolume__price\b[^']*')[^>]*>([\s\S]*?)<\/span>/i);
  if(!priceMatch)continue;
  const volText=plain(m[1]+' '+seg.slice(0,priceMatch.index));
  const vm=volText.match(/Объ[её]м\s*:\s*(\d+(?:[.,]\d+)?)\s*(кг|л)(?=\s|[^а-яёa-z]|$)/iu)||volText.match(/(\d+(?:[.,]\d+)?)\s*(кг|л)(?=\s|[^а-яёa-z]|$)/iu);
  if(!vm)continue;
  const vol=Number(vm[1].replace(',','.'));
  const unit=vm[2].toLowerCase();
  const price=extractNumber(plain(priceMatch[1]));
  if(price===null||unit!==def.packUnit)continue;
  if(Math.abs(vol-def.packSize)<1e-6)mainPrices.push(price);
  if(def.smallPackSize!=null&&Math.abs(vol-def.smallPackSize)<1e-6)smallPrices.push(price);
 }
 const uniqueMain=[...new Set(mainPrices)];
 if(uniqueMain.length!==1||uniqueMain[0]<def.min||uniqueMain[0]>def.max)throw Error('Цена основной фасовки не распознана однозначно.');
 const result={ok:true,price:uniqueMain[0],source:def.url};
 if(def.smallPackSize!=null){
  const uniqueSmall=[...new Set(smallPrices)];
  if(uniqueSmall.length!==1||uniqueSmall[0]<def.smallMin||uniqueSmall[0]>def.smallMax)throw Error('Цена малой фасовки не распознана однозначно.');
  result.smallPrice=uniqueSmall[0];
 }
 return result;
}

async function fetchSource(def,deadline=Date.now()+GLOBAL_TIMEOUT_MS){
 const fixed=new URL(def.url);
 const hosts=ALLOWED_HOSTS[def.store];
 if(!hosts)throw Error('Неизвестный магазин.');
 async function read(url,redirects=0){
  const u=new URL(url);
  if(u.protocol!=='https:'||!hosts.includes(u.hostname)||u.pathname!==fixed.pathname||u.port||u.username||u.password||redirects>2){
   throw Error('Магазин перенаправил на другую страницу.');
  }
  const remaining=deadline-Date.now();
  if(remaining<=0)throw Error('Превышено время ожидания магазина.');
  return new Promise((resolve,reject)=>{
   const req=https.get(u,{
    family:4,
    rejectUnauthorized:true,
    headers:{'User-Agent':'SKParket-PriceCheck/1.0 (+https://skparket.ru)','Accept':'text/html'},
    signal:AbortSignal.timeout(Math.max(1,remaining))
   },res=>{
    if([301,302,303,307,308].includes(res.statusCode)){
     res.resume();
     if(!res.headers.location)return reject(Error('Некорректный ответ магазина.'));
     let nextUrl;
     try{nextUrl=new URL(res.headers.location,u).href}catch{return reject(Error('Некорректный ответ магазина.'))}
     read(nextUrl,redirects+1).then(resolve,reject);
     return;
    }
    if(res.statusCode!==200){res.resume();reject(Error('Магазин недоступен (HTTP '+res.statusCode+').'));return}
    if(!String(res.headers['content-type']||'').toLowerCase().includes('text/html')){res.resume();reject(Error('Магазин вернул неожиданный формат.'));return}
    const chunks=[];let size=0;
    res.on('data',b=>{
     size+=b.length;
     if(size>MAX_BYTES){req.destroy();reject(Error('Страница магазина слишком большая.'));return}
     chunks.push(b);
    });
    res.on('error',()=>reject(Error('Не удалось загрузить страницу магазина.')));
    res.on('end',()=>{
     try{
      const charset=String(res.headers['content-type']||'').match(/charset=["']?([\w-]+)/i)?.[1]||'utf-8';
      resolve(new TextDecoder(charset).decode(Buffer.concat(chunks)));
     }catch{
      reject(Error('Не удалось прочитать ответ магазина.'));
     }
    });
   });
   req.on('error',()=>reject(Error('Не удалось соединиться с магазином. Повторите позже.')));
  });
 }
 const html=await read(def.url);
 return def.store==='piterparket'?parsePiterparket(html,def):parseParquetsale(html,def);
}

async function fetchAllSources(ids){
 const list=Array.isArray(ids)&&ids.length?ids.map(id=>SOURCE_BY_ID.get(id)).filter(Boolean):[...SOURCES];
 const deadline=Date.now()+GLOBAL_TIMEOUT_MS;
 const results={};
 let cursor=0;
 async function worker(){
  while(cursor<list.length){
   const def=list[cursor++];
   try{
    results[def.id]=await fetchSource(def,deadline);
   }catch(e){
    results[def.id]={ok:false,error:e.message||'Не удалось получить цену.',source:def.url};
   }
  }
 }
 const workers=Array.from({length:Math.min(MAX_CONCURRENCY,list.length)},()=>worker());
 await Promise.all(workers);
 return results;
}

module.exports={SOURCES,SOURCE_BY_ID,parsePiterparket,parseParquetsale,fetchSource,fetchAllSources};
