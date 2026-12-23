const{test}=require('node:test'),assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),{resolve}=require('node:path'),{createHash}=require('node:crypto');const root=resolve(__dirname,'../../..'),read=p=>readFileSync(resolve(root,p),'utf8');
test('hero photos are external and shared display sources match the delivered build',()=>{
 const html=read('docs/index.html'),css=read('docs/limestone.css');
 assert.ok(html.includes('hero-static'));assert.ok(!html.includes('./hero.js?v=hero-editor-1'));assert.ok(!html.includes('rel="preload" as="image" href="./assets/hero-parquet.svg"'));
 assert.ok(!css.includes('base64'));assert.ok(css.length<25000);assert.equal(css,read('public/limestone.css'));
 for(const file of ['hero.js','hero-display.js'])assert.equal(read('docs/'+file),read('public/'+file));
 assert.equal(read('public/hero-display.js'),read('cloud-functions/ydb-stage1/function/admin-public/hero-display.js'));
});
test('limestone surfaces, white calculator panels and straight section joins use approved settings',()=>{const css=read('docs/limestone.css');for(const x of ['--section-shade:#e8e5dd','--mobile-brightness:.60','padding-top:64px!important;padding-bottom:64px!important','padding-top:40px!important;padding-bottom:40px!important','margin-top:0!important;border-radius:0!important','html .calc-form,html .result{background:#fff!important}'])assert.ok(css.includes(x),x);assert.ok(css.includes('html #works,html #process,html #faq{background:#fff!important'));assert.ok(css.includes('html #cost,html #team,html #terms,html #contact{background:var(--section-shade)!important'))});
test('desktop and mobile keep separate approved hero treatments',()=>{const css=read('docs/limestone.css');assert.ok(css.includes('#hero .hero-service{white-space:nowrap;text-wrap:nowrap}'));assert.ok(css.includes('filter:brightness(.76) saturate(.9) contrast(1.08)'));assert.ok(css.includes('filter:brightness(var(--mobile-brightness)) saturate(.78) contrast(1.04)'));assert.ok(css.includes('#hero .hero-title{font-size:34px;'));assert.ok(css.includes('.hero .actions{display:grid;grid-template-columns:1fr;'))});
test('only production scripts and cloud API are used on the homepage',()=>{
 const html=read('docs/index.html');
 const scripts=[...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(x=>x[1].split('?')[0]);
 assert.deepEqual(scripts,['./preview/gallery.js','./preview/public.js','./preview/calc.js','./preview/main.js','./preview/preferences.js']);
 const js=scripts.map(src=>read('docs/'+src.slice(2))).join('\n');
 const css=['style','preferences','calc'].map(name=>read('docs/preview/'+name+'.css')).join('\n');
 for(const x of ['PROTOTYPE_CONFIG','PROTOTYPE_GALLERY','PROTOTYPE_IMAGES','design-lab','tone-lab','corners-lab','shade-lab','window.fetch=','demo-api']){
  for(const source of [html,js,css])assert.ok(!source.includes(x),x);
 }
 assert.ok(js.includes("import('../engine.js')"));
 assert.ok(js.includes("credentials:'omit'"));
 for(const endpoint of ['config','leads','gallery'])assert.ok(js.includes("request('/api/"+endpoint+"'"),endpoint);
});
