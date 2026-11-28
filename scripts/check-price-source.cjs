'use strict';
const {SOURCES,fetchAllSources}=require('../cloud-functions/ydb-stage1/function/price-sources');
fetchAllSources().then(results=>{
 let failed=0;
 for(const def of SOURCES){
  const r=results[def.id];
  if(r&&r.ok){
   const extra=r.smallPrice!=null?` / small: ${r.smallPrice} ₽`:'';
   console.log(`OK   ${def.id.padEnd(16)} ${r.price} ₽${extra}  (${def.storeName})`);
  }else{
   failed++;
   console.error(`FAIL ${def.id.padEnd(16)} ${r?.error||'no result'}  (${def.url})`);
  }
 }
 console.log(JSON.stringify(results,null,2));
 if(failed>0)process.exitCode=1;
}).catch(error=>{console.error(error.message);process.exitCode=1});
