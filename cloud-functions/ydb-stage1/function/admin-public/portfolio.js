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
export async function importArchive({files,api,onProgress}){
 const {revision,portfolio}=await api(base);
 if(portfolio.items.length)throw Error('Галерея уже заполнена. Обновите страницу.');
 const rows=await api(base+'?view=catalog');
 const pending=new Map(rows.filter(r=>!r.id).map(r=>[r.hash,r]));
 for(const file of files){
  if(!pending.size)break;
  if(!/\.jpe?g$/i.test(file.name)||file.size>10*chunkSize)continue;
  const hash=await checksum(file),row=pending.get(hash);
  if(row){row.file=file;pending.delete(hash)}
  onProgress('Проверка папки · осталось найти '+pending.size+' из '+rows.length);
 }
 if(pending.size)throw Error('Не найдено '+pending.size+' фото. Выберите всю папку «Фото паркета» с оригиналами.');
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
      throw Error('№ '+row.n+'. '+e.message+' Повторите импорт папки, готовые фото сохранятся.');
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
 const items=rows.map(({n,id,title,cat})=>({n,id,title,cats:[cat],hidden:false}));
 const orders={};
 for(const {n,cat} of rows)(orders[cat]??=[]).push(n);
 return api(base,'PUT',{revision,portfolio:{items,orders}});
}
