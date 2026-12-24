/* Use the original public SK Parket gateway only on the production domain.
   Standalone design previews have no network access to the backend. */
(()=>{
 const origin='https://d5dbi82cmvjpt86kth9a.d8epmcec.apigw.yandexcloud.net';
 const live=location.origin==='https://skparket.ru'&&!window.localMedia;
 // engine.js only clones the JSON config returned by the gateway.
 if(typeof window.structuredClone!=='function'){
  window.structuredClone=value=>JSON.parse(JSON.stringify(value));
 }
 const request=async(path,options={})=>{
  if(!live||!['/api/leads','/api/config','/api/gallery'].includes(path))throw Error('Недоступный адрес');
  const ms=path==='/api/leads'?45000:12000;
  const init={...options,credentials:'omit',cache:'no-store'};
  if(window.AbortSignal&&typeof window.AbortSignal.timeout==='function'){
   return fetch(origin+path,{...init,signal:window.AbortSignal.timeout(ms)})
  }
  // Chromium 84 supports AbortController, but not AbortSignal.timeout.
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),ms);
  try{return await fetch(origin+path,{...init,signal:controller.signal})}
  finally{clearTimeout(timer)}
 };
 const state=live?request('/api/config').then(async res=>{
  if(!res.ok)throw Error('Не удалось получить цены');
  const data=await res.json();
  if(!data?.config||data.version==null)throw Error('Неполный ответ сервера');
  return data
 }).catch(()=>null):Promise.resolve(null);
 window.skPublic={live,request,state,origin};
})();
