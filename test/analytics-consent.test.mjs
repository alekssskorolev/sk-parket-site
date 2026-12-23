import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../docs/preview/preferences.js',import.meta.url),'utf8');
function page(storage=new Map(),pathname='/'){
 const nodes={},scripts=[],events={};
 const window={addEventListener:(name,f)=>events[name]=f};
 const document={getElementById:id=>nodes[id]??={focus(){}},createElement:()=>({}),head:{append:x=>scripts.push(x.src)}};
 vm.runInNewContext(code,{document,window,location:{origin:'https://skparket.ru',pathname},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
 return {scripts,window,nodes,events,choose:id=>nodes['cookie-'+id].onclick()};
}
test('analytics is opt-in, persists either choice, and stops on withdrawal',()=>{
 const storage=new Map([['skparket_cookie_notice_ok','1']]);
 const a=page(storage);
 assert.equal(a.nodes['cookie-notice'].hidden,false);
 assert.equal(a.window.skGoal('phone_click'),false);
 a.choose('decline');
 assert.equal(a.scripts.length,0);
 const b=page(storage);
 assert.equal(b.nodes['cookie-notice'].hidden,true);
 assert.equal(b.scripts.length,0);
 b.choose('settings');b.choose('ok');
 assert.deepEqual(b.scripts,['https://mc.yandex.ru/metrika/tag.js?id=113925373']);
 assert.equal(b.window.skGoal('phone_click'),true);
 assert.deepEqual(Array.from(b.window.ym.a[1]),[113925373,'reachGoal','phone_click']);
 assert.equal(page(storage,'/preview/').scripts.length,0);
 const c=page(storage);assert.equal(c.scripts.length,1);
 c.choose('settings');c.choose('decline');
 assert.equal(c.window.ym.a.at(-1)[1],'destruct');
 assert.equal(c.window.skGoal('phone_click'),false);
 assert.equal(page(storage).scripts.length,0);
});
