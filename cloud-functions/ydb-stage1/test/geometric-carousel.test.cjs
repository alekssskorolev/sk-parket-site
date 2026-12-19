const {test}=require('node:test'),assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),{resolve}=require('node:path'),vm=require('node:vm');
const root=resolve(__dirname,'../../..'),read=p=>readFileSync(resolve(root,p),'utf8'),source=read('web-cloud/site.js');
function fixture(photos){const nodes=Object.fromEntries(['work-detail-photos','work-photo-prev','work-photo-next','work-photo-status','work-photo-caption'].map(x=>[x,{}]));nodes['work-detail-photos'].replaceChildren=image=>nodes.image=image;const c={onZoomChange:null,workPhotos:photos,workPhotoIndex:0,workDialog:{open:true,dataset:{},setAttribute(){}},$:id=>nodes[id],galleryNode:()=>({})};vm.createContext(c);vm.runInContext(source.slice(source.indexOf('function showWorkPhoto('),source.indexOf('function openWorkPhoto(')),c);return{c,nodes}}
test('geometric lightbox cycles in both directions and preserves selected photo alt',()=>{const {c,nodes}=fixture([{src:'a',alt:'First'},{src:'b',alt:'Second'},{src:'c',alt:'Third'}]);c.showWorkPhoto(1);assert.equal(nodes.image.src,'b');assert.equal(nodes.image.alt,'Second');assert.equal(nodes['work-photo-next'].hidden,false);c.moveWorkPhoto(1);assert.equal(nodes.image.src,'c');c.moveWorkPhoto(1);assert.equal(nodes.image.src,'a');c.moveWorkPhoto(-1);assert.equal(nodes.image.src,'c');assert.match(nodes['work-photo-status'].textContent,/3 из 3/)});
test('single images hide carousel controls and closed dialogs ignore navigation',()=>{const {c,nodes}=fixture([{src:'single',alt:'One'}]);c.showWorkPhoto(0);assert.equal(nodes['work-photo-prev'].hidden,true);assert.equal(nodes['work-photo-next'].hidden,true);c.moveWorkPhoto(1);assert.equal(nodes.image.src,'single');c.workDialog.open=false;c.workPhotos.push({src:'other',alt:'Other'});c.moveWorkPhoto(1);assert.equal(nodes.image.src,'single')});
test('active category stays isolated; keyboard, accessible controls and cancellable horizontal touch gestures are wired',()=>{const html=read('docs/index.html');assert.ok(source.includes('workPhotos=photos.map('));assert.ok(read('docs/portfolio.js').includes('zoom(photos,index,show)'));for(const label of ['Предыдущая работа','Следующая работа'])assert.ok(html.includes('aria-label="'+label+'"'));for(const text of ["e.key==='ArrowLeft'","e.key==='ArrowRight'","'pointercancel'",'Math.abs(dx)>=50','Math.abs(dx)>Math.abs(dy)*1.5','visualViewport?.scale>1'])assert.ok(source.includes(text),text);assert.ok(html.includes('touch-action:pan-y pinch-zoom'));assert.ok(html.includes('work-photo-nav[hidden]{display:none}'));assert.ok(html.includes('aria-live="polite"'))});
test('deployed script matches build source and cache version is updated',()=>{assert.equal(read('docs/site.js'),source);assert.ok(source.includes('portfolio.js?v=4'));assert.ok(read('docs/index.html').includes('portfolio.css?v=4'));assert.ok(read('docs/index.html').includes('site.js?v=portfolio-4'));assert.ok(read('scripts/render-public.mjs').includes('portfolio-4'))});

test('active drawing title follows each slide and is safely inserted as plain text',()=>{const {c,nodes}=fixture([{src:'a',alt:'A',title:'Дубовая розетка'},{src:'b',alt:'B',title:'<b>Бордюр</b>'},{src:'c',alt:'C',title:''}]);c.showWorkPhoto(0);assert.equal(nodes['work-photo-caption'].textContent,'Дубовая розетка');assert.equal(nodes['work-photo-caption'].hidden,false);c.moveWorkPhoto(1);assert.equal(nodes['work-photo-caption'].textContent,'<b>Бордюр</b>');c.moveWorkPhoto(1);assert.equal(nodes['work-photo-caption'].hidden,true);assert.equal(c.workDialog.dataset.caption,'false');assert.ok(read('docs/portfolio.js').includes("$('pf-title').textContent=item.title"))});

test("long titles wrap to the photo width without widening the lightbox",()=>{assert.ok(read("docs/index.html").includes(".work-photo-caption{width:0;min-width:100%"))});

test('slow full-size responses cannot overwrite a later slide or a closed viewer',async()=>{
 const {c,nodes}=fixture([]);
 let timer,finish;
 Object.assign(c,{slideVersion:0,detailTimer:null,clearTimeout(){},setTimeout(fn,ms){timer=fn;assert.equal(ms,200)}});
 nodes['pf-rail']={children:[]};
 const medium={naturalWidth:900,cloneNode(){return {decode:()=>new Promise(resolve=>{finish=resolve})}}};
 c.upgradeWorkPhoto({src:'A'},medium);
 const first=timer(),late=finish;
 c.upgradeWorkPhoto({src:'B'},medium);
 const second=timer();
 finish();await second;
 assert.equal(nodes.image.src,'B');
 late();await first;
 assert.equal(nodes.image.src,'B');
 c.upgradeWorkPhoto({src:'C'},medium);
 const last=timer();
 c.workDialog.open=false;
 finish();await last;
 assert.equal(nodes.image.src,'B');
});
