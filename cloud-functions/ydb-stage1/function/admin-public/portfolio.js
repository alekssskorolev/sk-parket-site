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
export async function uploadPhoto(file,api,knownHash){
 if(!file.size||file.size>10*chunkSize)throw Error('Размер фотографии должен быть до 12 МБ.');
 const hash=knownHash||await checksum(file),count=Math.ceil(file.size/chunkSize);
 for(let index=0;index<count;index++){
  const data=await encode(file.slice(index*chunkSize,(index+1)*chunkSize));
  const result=await api(base+'/media','POST',{portfolio:true,hash,index,count,data});
  if(result.id)return result.id;
 }
 throw Error('Нет подтверждения загрузки');
}
export async function importArchive({files,api,draft,onProgress=()=>{}}){
 const {revision,portfolio}=draft;
 const catalog=await api(base+'?view=catalog');
 const known=new Set(catalog.map(row=>row.hash)),selected=new Map();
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
  if(!selected.has(row.hash))continue;
  if(numbers.has(row.n)||ids.has(row.id)){existing++;continue}
  rows.push({...row,file:selected.get(row.hash)});
 }
 if(portfolio.items.length+rows.length>1500)throw Error('Можно хранить до 1500 работ, включая скрытые. Выберите меньше файлов.');
 let done=rows.filter(x=>x.id).length,cursor=0,stopped=false;
 async function worker(){
  while(!stopped&&cursor<rows.length){
   const row=rows[cursor++];
   if(row.id)continue;
   for(let attempt=0;attempt<3;attempt++){
    try{row.id=await uploadPhoto(row.file,api,row.hash);break}
    catch(e){
     if(attempt===2){
      stopped=true;
      throw Error('№ '+row.n+'. '+e.message+' Повторите импорт, готовые фото сохранятся.');
     }
     await new Promise(resolve=>setTimeout(resolve,2000*(attempt+1)));
    }
   }
   onProgress('В хранилище '+(++done)+' из '+rows.length+' · оставьте вкладку открытой');
  }
 }
 const results=await Promise.allSettled([worker(),worker(),worker()]);
 const failed=results.find(r=>r.status==='rejected');
 if(failed)throw failed.reason;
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
