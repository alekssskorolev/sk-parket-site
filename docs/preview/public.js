/* Use the original public SK Parket gateway only on the production domain.
   Standalone design previews have no network access to the backend. */
(()=>{
 const origin='https://d5dbi82cmvjpt86kth9a.d8epmcec.apigw.yandexcloud.net';
 const live=location.origin==='https://skparket.ru'&&!window.localMedia;
 const request=(path,options={})=>{
  if(!live||!['/api/leads','/api/config','/api/gallery'].includes(path))throw Error('Недоступный адрес');
  return fetch(origin+path,{...options,credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(path==='/api/leads'?45000:12000)})
 };
 const state=live?request('/api/config').then(async res=>{
  if(!res.ok)throw Error('Не удалось получить цены');
  const data=await res.json();
  if(!data?.config||data.version==null)throw Error('Неполный ответ сервера');
  return data
 }).catch(()=>null):Promise.resolve(null);
 window.skPublic={live,request,state,origin};
})();
