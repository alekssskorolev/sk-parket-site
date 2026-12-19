const {test}=require('node:test'),assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),{resolve}=require('node:path');
const root=resolve(__dirname,'../../..'),read=p=>readFileSync(resolve(root,p),'utf8');

test('public gallery has a single heading and no before/after overlays',()=>{
 const html=read('docs/index.html').replace(/<noscript>[\s\S]*?<\/noscript>/g,'');
 assert.ok(html.includes('<a href="#works">Наши работы</a>'));
 assert.ok(html.includes('<h2>Наши работы</h2>'));
 assert.doesNotMatch(html,/pf-name|pf-count|Примеры работ|class="photo-label"|class="works-comparison"/);
});
test('desktop grid becomes a swipeable strip with horizontal tabs on mobile',()=>{
 const css=read('docs/portfolio.css');
 for(const rule of ['grid-template-columns:repeat(3,minmax(0,1fr))','flex-wrap:wrap','@media(max-width:740px)','flex-wrap:nowrap;overflow-x:auto','touch-action:pan-y pinch-zoom'])assert.ok(css.includes(rule),rule);
 for(const file of ['portfolio.css','portfolio.js'])assert.equal(read('docs/'+file),read('web-cloud/'+file));
});
test('all works and category orders are independent, with no duplicates or hidden references',async()=>{
 const {groupsFor}=await import('../../../web-cloud/portfolio.js');
 const items=[{n:174,cats:['Ёлка','Плетёнка']},{n:1,cats:['Ёлка']},{n:2,cats:['Плетёнка']}];
 const groups=groupsFor({items,orders:{'Ёлка':[1,1,2,9],'Плетёнка':[2,174]}});
 assert.deepEqual([...groups.keys()],['Все','Ёлка','Плетёнка']);
 assert.deepEqual(groups.get('Все'),items);
 assert.deepEqual(groups.get('Ёлка'),[items[1],items[0]]);
 assert.deepEqual(groups.get('Плетёнка'),[items[2],items[0]]);
});
async function fixture(t){
 const {createPortfolio}=await import('../../../web-cloud/portfolio.js');
 class Element {
  children=[];dataset={};classList={toggle(){}};isConnected=true;
  append(...els){this.children.push(...els)}
  prepend(...els){this.children.unshift(...els)}
  replaceChildren(...els){this.children=els}
  addEventListener(){}
  getBoundingClientRect(){return {top:0,bottom:0,left:0,right:0}}
  setAttribute(name,val){this[name]=val}
  getAttribute(name){return this[name]}
  removeAttribute(name){delete this[name]}
  scrollIntoView(){}
  querySelectorAll(){return []}
 }
 const nodes={},get=id=>nodes[id]??=new Element(),selectors=[get('select'),get('zoom-select')];
 get('pf-total').parentElement=new Element();
 const watchers=[];
 class Observer {
  constructor(fn){watchers.push(fn)}
  observe(){} unobserve(){} disconnect(){}
 }
 let stored=JSON.stringify([{n:174,id:'174'},{n:1,id:'old'},{n:500,id:'500'}]),zoom;
 const prefetched=[];
 const globals={Image:class {set src(url){prefetched.push(url)}},IntersectionObserver:Observer,ResizeObserver:Observer,window:new Element(),location:{hash:'#work-174'},
  document:{getElementById:get,createElement:()=>new Element(),querySelectorAll:()=>selectors},
  localStorage:{getItem:()=>stored,setItem:(k,v)=>stored=v}};
 for(const [key,value] of Object.entries(globals)){
  const old=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{value,configurable:true});
  t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]});
 }
 const api=createPortfolio({zoom:(...args)=>zoom=args,consult:()=>get('callback-dialog').open=true,changed(){},busy:()=>false});
 return {api,get,watchers,selectors,prefetched,zoom:()=>zoom,stored:()=>stored};
}
test('deep link, visible-only loading, zoom and consultation share the same selection',async t=>{
 const {api,get,watchers,selectors,zoom,stored,prefetched}=await fixture(t);
 api.mount({portfolio:{items:[1,174,3].map(n=>({n,title:'Title',cats:['Ёлка'],id:String(n)}))}});
 assert.deepEqual(api.numbers(),[174]);
 assert.equal(get('pf-number').textContent,'№ 174');
 const imgs=get('pf-rail').children.map(tile=>tile.children[0]);
 assert.ok(imgs.every(img=>!img.src));assert.equal(get('pf-main').src,undefined);
 watchers[0]([{target:imgs[1],isIntersecting:true}]);
 watchers[1]([{isIntersecting:true}]);
 assert.match(imgs[1].src,/174\?size=thumb$/);assert.equal(imgs[0].src,undefined);
 assert.match(get('pf-main').src,/174\?size=main$/);
 assert.deepEqual(prefetched,[]);
 await new Promise(resolve=>setTimeout(resolve,130));
 assert.deepEqual(prefetched.map(url=>url.split('/').pop()).sort(),['1?size=main','3?size=main']);
 watchers[1]([{isIntersecting:false}]);
 get('pf-open').onclick();assert.equal(zoom()[1],1);assert.match(zoom()[0][1].src,/174\?size=full$/);
 zoom()[2](2);selectors[1].onclick();assert.deepEqual(api.numbers(),[174,3]);
 get('pf-consult').onclick();
 const chips=get('contact-form').children[0].children[1];
 assert.equal(chips.children.length,2);
 chips.children[0].children[1].onclick();
 assert.deepEqual(api.numbers(),[3]);assert.deepEqual(JSON.parse(stored()),[{n:3,id:'3'}]);assert.deepEqual(api.ids(),['3']);
 selectors[1].onclick();selectors[0].onclick();
 assert.equal(get('pf-reset').hidden,false);
 get('pf-reset').onclick();
 assert.deepEqual(api.ids(),[]);assert.deepEqual(JSON.parse(stored()),[]);
 assert.equal(chips.children.length,0);assert.equal(get('pf-reset').hidden,true);
 assert.equal(get('pf-total').textContent,0);assert.equal(selectors[1].textContent,'Выбрать');
});

for(const offline of [false,true])test('legacy filters, selection and unknown photo, offline='+offline,async t=>{
 const {api,get,selectors}=await fixture(t);
 const html=read('docs/index.html');
 for(const id of ['pf-fallback','pf-legacy'])get(id).textContent=html.split('<script id="'+id+'" type="application/json">')[1].split('</script>')[0];
 const lookup=JSON.parse(get('pf-legacy').textContent);
 const items=Object.keys(lookup).map(id=>({title:'Паркет',mode:'single',after:{path:'/api/gallery/images/'+id}}));
 items[0].before=items[0].after;
 items[0].after={path:'/api/gallery/images/00000000-0000-0000-0000-000000000000'};
 items[0].mode='pair';
 api.mount(offline?undefined:{configured:true,items});
 const tabs=get('pf-tabs'),rail=get('pf-rail');
 assert.equal(tabs.hidden,false);
 assert.equal(rail.children.length,offline?4:35);
 assert.equal(tabs.children[0].children[0].textContent,offline?' · 4':' · 35');
 if(offline){
  for(const [index,tile] of rail.children.entries()){
   tile.onclick();
   assert.equal(get('pf-number').textContent,'№ '+(100+index));
  }
  assert.ok(selectors.every(button=>button.hidden));
  selectors[0].onclick();
  assert.deepEqual(api.ids(),[]);
  return;
 }
 const id=items[0].before.path.split('/').pop(),[n,category]=lookup[id];
 selectors[0].onclick();
 assert.deepEqual(api.ids(),[id]);
 assert.deepEqual(api.numbers(),[n]);
 rail.children[1].onclick();
 assert.ok(selectors.every(button=>button.hidden));
 selectors[1].onclick();
 assert.deepEqual(api.ids(),[id]);
 const tab=tabs.children.find(el=>el.dataset.name===category);
 tab.onclick();
 assert.equal(tab.children[0].textContent,' · '+rail.children.length);
 assert.ok(rail.children.length>0&&rail.children.length<35);
 assert.equal(selectors[0]['aria-pressed'],true);
 assert.equal(get('pf-total').textContent,1);
});
