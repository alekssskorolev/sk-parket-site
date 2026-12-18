const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const sharp=require('../function/node_modules/sharp');
const {createGallery}=require('../function/gallery');
function fixture(published=null){
 let state={revision:1,draft:[],published};
 const db=new Map(),files=new Map();
 const storage={
  state:async()=>structuredClone(state),
  media:async id=>db.get(id),
  mediaMany:async ids=>ids.map(id=>db.get(id)).filter(Boolean),
  createMedia:async m=>db.set(m.id,m),
  mutate:async fn=>{const s=structuredClone(state);await fn(s);state=s}
 };
 const objects={ready:()=>true,put:async(id,b,key)=>files.set(id+key,b),get:async(id,key)=>files.get(id+key),delete:async(id,key)=>files.delete(id+key)};
 return {gallery:createGallery({storage,objects}),db,files};
}
test('archive checksum, resume and private originals; public delivery serves only derivatives',async()=>{
 const {gallery:g,files}=fixture();
 const photo=await sharp({create:{width:700,height:350,channels:3,background:'red'}}).jpeg().toBuffer();
 const hash=createHash('sha256').update(photo).digest('hex');
 const part=index=>({hash,index,count:2,data:(index?photo.subarray(16):photo.subarray(0,16)).toString('base64')});
 await g.uploadWork(part(0));
 await assert.rejects(g.uploadWork({...part(1),data:'AAAA'}),{status:422});
 const {id}=await g.uploadWork(part(1));
 assert.equal((await g.uploadWork(part(0))).duplicate,true);
 assert.deepEqual(files.get(id+'original'),photo);assert.equal(files.size,5);
 const item={id,n:104,title:'Плетёнка',cats:['Плетёнка'],hidden:false};
 await g.saveWorks(1,{items:[item],orders:{'Плетёнка':[104]}});
 await assert.rejects(g.image(id),{status:404});
 await assert.rejects(g.publishWorks(1),{status:409});
 await g.publishWorks(2);
 for(const [key,format,width] of [['mail','jpeg',540],['thumb','webp',320],['original','webp',700]]){
  const m=await sharp((await g.image(id,false,key)).data).metadata();assert.equal(m.format,format);assert.equal(m.width,width);
 }
 assert.equal((await g.selected([104]))[0].id,id);
 item.hidden=true;
 await g.saveWorks(3,{items:[item],orders:{'Плетёнка':[104]}});
 assert.equal((await g.manifest()).portfolio.items.length,1);
 await g.publishWorks(4);
 await assert.rejects(g.selected([104]),{status:422});
 await assert.rejects(g.image(id),{status:404});
 assert.deepEqual((await g.image(id,true,'thumb')).data,files.get(id+'thumb'));
 await assert.rejects(g.saveWorks(5,{items:[],orders:{}}),{status:422});
});
test('103 curated photos with unique numbers, independent orders, incomplete and conflicting saves',async()=>{
 const {gallery:g,db}=fixture();
 for(const [hash] of require('../function/admin-public/portfolio-catalog.json')){
  const id=hash.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,'$1-$2-4$3-b$4-$5');
  db.set(id,{id,hash,status:'ready',portfolio:true});
 }
 const rows=await g.catalog();
 assert.equal(rows.length,103);assert.equal(new Set(rows.map(r=>r.hash)).size,103);
 assert.equal(rows.find(r=>r.n===44).cat,'Плетёнка');
 const orders={},items=rows.map(({title,n,cat,id})=>{
  (orders[cat]??=[]).unshift(n);
  return {n,title,cats:[cat],id,hidden:false};
 });
 const p={items,orders};
 await assert.rejects(g.saveWorks(1,{items,orders:{}}),{status:422});
 await assert.rejects(g.saveWorks(1,{items:[{...items[0],id:randomUUID()},...items.slice(1)],orders}),{status:422});
 await g.saveWorks(1,p);
 await assert.rejects(g.saveWorks(1,p),{status:409});
 await g.publishWorks(2);
 const live=(await g.manifest()).portfolio;
 assert.deepEqual(live.orders,orders);assert.equal(live.items[0].n,1);
});
test('partial archive leaves reserved slots free, including after a manual upload',async()=>{
 const {gallery:g,db}=fixture();
 assert.equal((await g.state()).portfolio.next,104);
 const manual={n:104,id:randomUUID(),title:'Новая',cats:['Ёлка'],hidden:false};
 db.set(manual.id,{...manual,portfolio:true,status:'ready'});
 const save=(revision,items)=>g.saveWorks(revision,{items,orders:{'Ёлка':items.map(i=>i.n)}});
 await assert.rejects(save(1,[{...manual,n:44}]),{status:422});
 await save(1,[manual]);
 const {hash}= (await g.catalog()).find(x=>x.n===44);
 const id=hash.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,'$1-$2-4$3-b$4-$5');
 db.set(id,{id,hash,status:'ready',portfolio:true});
 const part={...manual,n:44,id};
 const draft=await save(2,[manual,part]);
 assert.equal(draft.portfolio.next,105);
 await g.publishWorks(3);
 assert.deepEqual((await g.manifest()).portfolio.items.map(x=>x.n),[104,44]);
 await assert.rejects(save(4,[manual,part,{...manual,id:randomUUID(),n:9001}]),{status:422});
});
test('old photos support selection and JPEG preview only from the published set until the new portfolio goes live',async()=>{
 const entries=Object.entries(require('../function/admin-public/legacy-works.json'));
 assert.equal(new Set(entries.map(([,row])=>row[0])).size,34);
 const [[before,[a]],[after,[b]],[hidden,[c]]]=entries;
 const {gallery:g,files}=fixture({items:[{before,after,title:'Дуб',visible:true},{after:hidden,visible:false}]});
 assert.deepEqual(await g.selected([b,a]),[{id:after,n:b,title:'После — Дуб'},{id:before,n:a,title:'До — Дуб'}]);
 await assert.rejects(g.selected([c]),{status:422});
 const source=await sharp({create:{width:800,height:600,channels:3,background:'red'}}).webp().toBuffer();
 files.set(after+'undefined',source);
 const metadata=await sharp(await g.readPreview(after)).metadata();
 assert.equal(metadata.format,'jpeg');assert.equal(metadata.width,540);
 await g.saveWorks(1,{items:[],orders:{}});
 await g.publishWorks(2);
 await assert.rejects(g.selected([a]),{status:422});
});
test('a draft from the previous category set can be reopened and saved',async()=>{
 const {gallery:g,files}=fixture();
 await g.saveWorks(1,{items:[],orders:{}});
 const {portfolioRef}=await g.state();
 const previous={items:[{id:randomUUID(),n:1,title:'Панно',cats:['Художественный паркет'],hidden:false}],orders:{'Художественный паркет':[1]},next:104};
 // A fresh instance reads the old snapshot without changing the source object.
 const instance=createGallery({storage:{state:async()=>({revision:2,portfolioRef,liveWorksRef:portfolioRef}),mediaMany:async()=>[],mutate:async fn=>fn({revision:2,portfolioRef})},objects:{ready:()=>true,get:async()=>Buffer.from(JSON.stringify(previous)),put:async()=>{}}});
 const draft=(await instance.state()).portfolio;
 assert.deepEqual(draft.orders['Интерьеры'],[]);
 assert.deepEqual((await instance.manifest()).portfolio.orders['Панно'],[1]);
 await instance.saveWorks(2,draft);
});
test('complete collection replaces only the draft with revision check and preserves old images',async()=>{
 const {gallery:g,db,files}=fixture();
 await g.saveWorks(1,{items:[],orders:{}});
 const original=(await g.state()).portfolioRef;
 await assert.rejects(g.assemble(2),{status:422});
 assert.equal((await g.state()).portfolioRef,original);
 for(const [hash] of require('../function/admin-public/portfolio-catalog.json')){
  const id=hash.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/,'$1-$2-4$3-b$4-$5');
  db.set(id,{id,hash,status:'ready',portfolio:true});
 }
 await assert.rejects(g.assemble(1),{status:409});
 const draft=await g.assemble(2);
 assert.equal(draft.preLaunchRef,original);
 assert.ok(files.has(original+'catalog'));
 assert.equal(draft.liveWorksRef,undefined);
 assert.equal(draft.portfolio.next,104);
 assert.deepEqual(draft.portfolio.items.map(x=>x.n),Array.from({length:103},(_,i)=>i+1));
 assert.equal(draft.portfolio.items.some(x=>/^(До|После)\b|\.jpe?g/i.test(x.title)),false);
 assert.deepEqual(draft.portfolio.items.slice(-4).map(x=>x.cats[0]),['Ёлка','Ёлка','Разбежка','Шашка']);
 await g.publishWorks(3);
 await assert.rejects(g.assemble(4),{status:409});
 assert.deepEqual((await g.selected([100,103])).map(x=>x.n),[100,103]);
});
