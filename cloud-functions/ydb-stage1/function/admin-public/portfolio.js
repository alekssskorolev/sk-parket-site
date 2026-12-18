const base='/api/admin/gallery';
const chunkSize=1200000;
async function checksum(file){
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function encode(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result.split(',')[1]);
  reader.onerror=()=>reject(Error('Не удалось прочитать файл'));
  reader.readAsDataURL(blob);
 });
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function uploadPhoto(file,api,knownHash,{start=0,onPart=()=>{},onError=()=>{},wait=pause}={}){
 if(!file.size||file.size>10*chunkSize)throw Error('Размер фотографии должен быть до 12 МБ.');
 const hash=knownHash||await checksum(file),count=Math.ceil(file.size/chunkSize);
 for(let index=start;index<count;index++){
  let data;
  for(let attempt=0;attempt<3;attempt++){
   onPart(index,count,attempt);
   try{
    data??=await encode(file.slice(index*chunkSize,(index+1)*chunkSize));
    const result=await api(base+'/media','POST',{portfolio:true,hash,index,count,data});
    if(result.id)return result.id;
    if(index===count-1||result.part!==index)throw Error('Нет подтверждения загрузки');
    break;
   }catch(e){
    onError(e.message);
    if(attempt===2)throw e;
    await wait(1500*2**attempt);
   }
  }
  await wait(250);
 }
}
async function uploadRows(rows,api,onProgress,onIssue,wait){
 let done=rows.filter(row=>row.id).length;
 const progress=()=> 'В хранилище '+done+' из '+rows.length;
 const pending=rows.filter(row=>!row.id&&row.file);
 async function send(row){
  let part;
  try{
   row.id=await uploadPhoto(row.file,api,row.hash,{
    start:row.index,wait,
    onPart(index,count,attempt){
     row.index=index;
     part='№ '+row.n+' · часть '+(index+1)+' из '+count;
     onProgress(progress()+' · '+part+(attempt?' · повтор '+attempt:''));
    },
    onError(reason){onIssue(part+' — '+reason)}
   });
   done++;
  }catch(e){row.error=part+' — '+e.message}
  await wait(400);
 }
 for(const row of pending)await send(row);
 const retry=pending.filter(row=>!row.id);
 if(retry.length){
  onProgress(progress()+' · через 6 секунд повторим загрузку оставшихся фото');
  await wait(6000);
  for(const row of retry)await send(row);
 }
 const missing=rows.filter(row=>!row.id);
 if(missing.length){
  const reasons=missing.map(row=>row.error||'№ '+row.n+' — нет подходящего файла');
  throw Error(progress()+'. Повторите импорт, готовые фото сохранятся.\n'+reasons.join('\n'));
 }
}
export async function importArchive({files,api,draft,assemble=false,onProgress=()=>{},onIssue=()=>{},wait=pause}){
 if(assemble&&draft.liveWorksRef)throw Error('Подборка уже опубликована.');
 const {revision,portfolio}=draft;
 const catalog=await api(base+'?view=catalog');
 const known=new Set(catalog.map(row=>row.hash)),selected=new Map();
 if(assemble&&(catalog.length!==103||known.size!==103||new Set(catalog.map(row=>row.n)).size!==103||
  catalog.some(row=>!Number.isInteger(row.n)||row.n<1||row.n>103)))throw Error('Для сборки нужен каталог из 103 работ.');
 let unmatched=0,repeated=0,existing=0;
 const candidates=files.filter(file=>!/(^|\/)Проверка_до_и_после(\/|$)/iu.test(file.webkitRelativePath||'')&&!/(?:_ДО|_ПОСЛЕ)(?:_|\.)/iu.test(file.name));
 for(const [index,file] of candidates.entries()){
  onProgress('Проверка файлов · '+(index+1)+' из '+candidates.length);
  if(!file.size||file.size>10*chunkSize){unmatched++;continue}
  let hash;
  try{hash=await checksum(file)}
  catch(e){if(e.name==='NotReadableError'||e.name==='NotFoundError'){unmatched++;continue}throw e}
  if(!known.has(hash)){unmatched++;continue}
  if(selected.has(hash)){repeated++;continue}
  selected.set(hash,file);
 }
 const numbers=new Set(portfolio.items.map(x=>x.n)),ids=new Set(portfolio.items.map(x=>x.id));
 const rows=[];
 for(const row of catalog){
  if(assemble){
   rows.push({...row,file:selected.get(row.hash)});
   continue;
  }
  if(!selected.has(row.hash))continue;
  if(numbers.has(row.n)||ids.has(row.id)){existing++;continue}
  rows.push({...row,file:selected.get(row.hash)});
 }
 if(!assemble&&portfolio.items.length+rows.length>1500)throw Error('Можно хранить до 1500 работ, включая скрытые. Выберите меньше файлов.');
 await uploadRows(rows,api,onProgress,onIssue,wait);
 if(assemble){
  onProgress('Все 103 фото готовы · собираем черновик');
  const data=await api(base,'PUT',{revision,assemble:true});
  return {data};
 }
 const items=portfolio.items.slice(),orders=structuredClone(portfolio.orders);
 for(const {n,id,title,cat} of rows){
  if(ids.has(id)){existing++;continue}
  ids.add(id);
  items.push({n,id,title,cats:[cat],hidden:false});
  (orders[cat]??=[]).push(n);
 }
 const added=items.length-portfolio.items.length;
 const data=added?await api(base,'PUT',{revision,portfolio:{items,orders}}):null;
 return {data,added,existing,unmatched,repeated};
}
