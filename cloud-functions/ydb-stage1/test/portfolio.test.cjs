const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,createHash}=require('node:crypto');
const sharp=require('../function/node_modules/sharp');
const {createGallery}=require('../function/gallery');
function fixture(){
 let state={revision:1,draft:[],published:null};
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
 const item={id,n:1,title:'Плетёнка',cats:['Плетёнка'],hidden:false};
 await g.saveWorks(1,{items:[item],orders:{'Плетёнка':[1]}});
 await assert.rejects(g.image(id),{status:404});
 await assert.rejects(g.publishWorks(1),{status:409});
 await g.publishWorks(2);
 for(const [key,format,width] of [['mail','jpeg',540],['thumb','webp',320],['original','webp',700]]){
  const m=await sharp((await g.image(id,false,key)).data).metadata();assert.equal(m.format,format);assert.equal(m.width,width);
 }
 assert.equal((await g.selected([1]))[0].id,id);
 item.hidden=true;
 await g.saveWorks(3,{items:[item],orders:{'Плетёнка':[1]}});
 assert.equal((await g.manifest()).portfolio.items.length,1);
 await g.publishWorks(4);
 await assert.rejects(g.selected([1]),{status:422});
 await assert.rejects(g.image(id),{status:404});
 assert.deepEqual((await g.image(id,true,'thumb')).data,files.get(id+'thumb'));
 await assert.rejects(g.saveWorks(5,{items:[],orders:{}}),{status:422});
});
test('621 unique numbers, independent orders, incomplete and conflicting saves',async()=>{
 const {gallery:g,db}=fixture(),rows=await g.catalog();
 assert.equal(rows.length,621);assert.equal(new Set(rows.map(r=>r.hash)).size,621);
 assert.equal(rows.find(r=>r.n===174).cat,'Плетёнка');
 const orders={},items=rows.map(({title,n,cat})=>{
  const id=randomUUID();db.set(id,{id,status:'ready',portfolio:true});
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
 assert.deepEqual(live.orders,orders);assert.equal(live.items[0].n,184);
});
