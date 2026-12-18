const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const source=readFileSync(require.resolve('../function/admin-public/portfolio.js'),'utf8');
const importer=import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const base='/api/admin/gallery';
const hash=n=>createHash('sha256').update(String(n)).digest('hex');
const photo=n=>new File([String(n)],'renamed.jpg');
const item=n=>({n,title:'Правка '+n,id:'id'+n,cats:['Ёлка'],hidden:false});
function fixture(numbers,stored=[]){
 const draft={revision:12,portfolio:{items:numbers.map(item),orders:{'Ёлка':numbers.slice()},next:623}};
 const catalog=[184,210,1,621,2,3].map(n=>({n,title:'Фото '+n,cat:'Ёлка',hash:hash(n),id:stored.includes(n)?'id'+n:undefined}));
 const uploads=[],saves=[];
 async function api(url,method,payload){
  if(url===base+'?view=catalog')return catalog;
  if(url===base+'/media'&&method==='POST'){
   const row=catalog.find(r=>r.hash===payload.hash);
   uploads.push(row.n);
   return {id:'id'+row.n};
  }
  assert.equal(url,base);
  assert.equal(method,'PUT');
  saves.push(payload);
  return {...payload,revision:payload.revision+1};
 }
 return {api,draft,uploads,saves};
}

test('partial selection uploads known hashes only, reuses selected media and retains catalog order',async t=>{
 const {importArchive}=await importer;
 globalThis.FileReader=class {readAsDataURL(){this.result='data:image/jpeg;base64,WA==';this.onload()}}; t.after(()=>delete globalThis.FileReader);
 const f=fixture([],[1,210]);
 const result=await importArchive({...f,files:[621,210,621,999,184].map(photo)});
 assert.deepEqual(f.uploads,[184,621]);
 assert.deepEqual(f.saves[0].portfolio.orders,{'Ёлка':[184,210,621]});
 assert.deepEqual(result.data.portfolio.items.map(x=>x.n),[184,210,621]);
 assert.equal(result.added,3);
 assert.equal(result.unmatched,1);
 assert.equal(result.repeated,1);
});

test('one file extends edited draft, preserving replacement, hidden slots, manual uploads and per-category order',async()=>{
 const {importArchive}=await importer;
 const f=fixture([210,184,622],[1,184,210,2,3]);
 const {items,orders}=f.draft.portfolio;
 Object.assign(items[0],{hidden:true,id:'replacement',cats:['Ёлка','Шашка']});
 items[2].id='id2';
 orders['Ёлка']=[622,210,184];
 orders['Шашка']=[210];
 const before=structuredClone(f.draft);
 const first=await importArchive({...f,files:[photo(1)]});
 assert.deepEqual(first.data.portfolio.orders,{'Ёлка':[622,210,184,1],'Шашка':[210]});
 assert.deepEqual(first.data.portfolio.items.slice(0,3),before.portfolio.items);
 assert.equal(f.saves[0].revision,12);
 assert.deepEqual(f.draft,before);
 const again=await importArchive({...f,draft:first.data,files:[1,2,184,210].map(photo)});
 assert.equal(again.existing,4);
 assert.equal(again.added,0);
 assert.equal(f.saves.length,1);
 assert.deepEqual(f.uploads,[]);
});

test('revision conflict leaves the open draft intact and never retries a stale write',async()=>{
 const {importArchive}=await importer;
 const f=fixture([184],[1]);
 const before=structuredClone(f.draft);
 async function api(...args){
  const result=await f.api(...args);
  if(args[1]==='PUT')throw Error('409');
  return result;
 }
 await assert.rejects(importArchive({...f,api,files:[photo(1)]}),/409/);
 assert.equal(f.saves.length,1);
 assert.equal(f.saves[0].revision,12);
 assert.deepEqual(f.draft,before);
});
test('folder import excludes comparison copies even if their bytes match a final photo',async()=>{
 const {importArchive}=await importer;
 const f=fixture([],[1,2,3]);
 const check=photo(1),before=new File(['2'],'001_ДО_оригинал.jpg');
 Object.defineProperty(check,'webkitRelativePath',{value:'Подборка/Проверка_до_и_после/retouch/test.jpg'});
 const result=await importArchive({...f,files:[check,before,photo(3)]});
 assert.deepEqual(result.data.portfolio.items.map(x=>x.n),[3]);
});
