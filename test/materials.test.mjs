import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {materialData,calculate,validateConfig,updateMaterialRate,calculationExclusions,defaultExclusions,estimateGroup} from '../public/engine.js';
import {leadWorkbook} from '../public/lead-export.js';
const seed=()=>JSON.parse(fs.readFileSync(new URL('../config.seed.json',import.meta.url)));
const select=c=>({area:20,...Object.fromEntries(Object.entries(c.defaults).map(([k,v])=>[{woods:'wood',finishes:'finish',patterns:'pattern',bases:'base',foundations:'foundation'}[k],v]))});
test('chemical prices: legacy, m2, pack, exclusions, validation',()=>{
 const c=seed();validateConfig(c);const glue=c.items.find(x=>x.id==='glue');assert.equal(materialData(glue,'items').usage,1.2);assert.ok(Math.abs(materialData(glue,'items').rate-10000*1.2/7)<.001);
 const finish=c.finishes.find(x=>x.id===c.defaults.finishes),m=materialData(finish,'finishes');assert.equal(m.usage,finish.packSize/finish.coverage);assert.equal(m.rate,finish.price/finish.coverage);
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};finish.pricingMode='area';finish.areaPrice=123;glue.pricingMode='area';glue.areaPrice=100;validateConfig(c);
 let r=calculate(c,select(c));let lacquer=r.groups.flatMap(x=>x.rows).find(x=>x.name.startsWith('Лак ·'));assert.deepEqual(lacquer.cost,[2460,2460]);assert.equal(lacquer.unit,'м²');let g=r.groups.flatMap(x=>x.rows).find(x=>x.name===glue.name);assert.deepEqual(g.cost,[2000,2000]);
 r=calculate(c,{...select(c),ownSupplies:true});assert.equal(r.groups.flatMap(x=>x.rows).find(x=>x.name===glue.name).cost,null);
 finish.pricingMode='pack';finish.price=1000;finish.packSize=5;finish.coverage=50;assert.equal(materialData(finish,'finishes').rate,20);r=calculate(c,select(c));assert.deepEqual(r.groups.flatMap(x=>x.rows).find(x=>x.name.startsWith('Лак ·')).cost,[1000,1000]);
 glue.areaPrice=0;assert.throws(()=>validateConfig(c));glue.areaPrice=100;glue.consumption=0;assert.throws(()=>validateConfig(c));
});

test('quick rate edits preserve package purchasing and consumption',()=>{
 const c=seed(),finish=c.finishes[0],glue=c.items.find(x=>x.id==='glue');
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};
 const coverage=finish.coverage,consumption=glue.consumption;
 updateMaterialRate(finish,'finishes',1500);assert.equal(finish.pricingMode,undefined);assert.equal(finish.coverage,coverage);assert.equal(finish.price,1500*coverage);assert.equal(materialData(finish,'finishes').rate,1500);
 updateMaterialRate(glue,'items',2000);assert.equal(glue.pricingMode,undefined);assert.equal(glue.consumption,consumption);assert.equal(glue.price,2000/consumption);assert.equal(materialData(glue,'items').rate,2000);validateConfig(c);
 let r=calculate(c,{...select(c),area:17});let row=r.groups.flatMap(g=>g.rows).find(x=>x.name.startsWith('Лак ·'));assert.equal(row.quantity,2);assert.equal(row.unit,'уп.');assert.deepEqual(row.cost,[48000,48000]);
 finish.pricingMode='pack';updateMaterialRate(finish,'finishes',1000);assert.equal(finish.pricingMode,'pack');assert.equal(finish.price,16000);
 finish.pricingMode='area';finish.areaPrice=100;const packPrice=finish.price;updateMaterialRate(finish,'finishes',123);assert.equal(finish.pricingMode,'area');assert.equal(finish.price,packPrice);assert.equal(finish.areaPrice,123);
 const before=JSON.stringify(glue);assert.throws(()=>updateMaterialRate(glue,'items',10000000));assert.equal(JSON.stringify(glue),before);assert.throws(()=>updateMaterialRate(glue,'items',NaN));
});
test('legacy exclusion copy is clarified without replacing custom text',()=>{
 const legacy={exclusions:'Расчёт предполагает пригодное основание. Доставка, подъём, ремонт основания, демонтаж, плинтусы и вывоз — отдельно.'};assert.equal(calculationExclusions(legacy),defaultExclusions);assert.equal(calculationExclusions({exclusions:'Мои условия'}),'Мои условия');
});
test('estimate has 3 groups (Паркет, Материалы, Работы) and supports legacy group=base',()=>{
 const c=seed();validateConfig(c);
 const ply=c.items.find(x=>x.id==='ply-sheet');assert.equal(ply.group,'chem');assert.equal(ply.price,2173);assert.equal(ply.spec,'1 525 × 1 525 мм');
 const r=calculate(c,select(c));
 assert.deepEqual(r.groups.map(g=>g.title),['Паркет','Материалы','Работы']);
 const materials=r.groups[1].rows.map(x=>x.name),works=r.groups[2].rows.map(x=>x.name);
 assert.ok(materials.includes('Фанера ФК · 12 мм'));assert.ok(materials.includes('Крепёж'));assert.ok(materials.includes('Шлифматериалы'));assert.ok(materials.some(n=>n.startsWith('Лак · ')));
 assert.ok(r.groups[1].rows.find(x=>x.name==='Крепёж').detail.includes('Саморезы, дюбели, финишные гвозди'));
 assert.ok(r.groups[1].rows.find(x=>x.name==='Шлифматериалы').detail.includes('Шкурка, валики'));
 const layIndex=works.findIndex(n=>n.startsWith('Укладка · '));
 assert.ok(layIndex>0);
 for(const prep of ['Грунтование стяжки','Монтаж фанеры','Шлифовка фанеры'])assert.ok(works.indexOf(prep)>=0&&works.indexOf(prep)<layIndex);
 for(const fin of ['Шлифовка нового паркета','Шпаклевание паркета','Покрытие лаком · 3 слоя'])assert.ok(works.indexOf(fin)>layIndex);
 const legacy=structuredClone(c);
 for(const id of ['ply-sheet','prime-work','ply-mount','ply-sand'])legacy.items.find(x=>x.id===id).group='base';
 validateConfig(legacy);
 assert.equal(estimateGroup(legacy.items.find(x=>x.id==='ply-sheet')),'chem');
 assert.equal(estimateGroup(legacy.items.find(x=>x.id==='ply-mount')),'work');
 assert.deepEqual(calculate(legacy,select(legacy)),r);
});
test('lead-export classifies new and legacy group titles without kind',async()=>{
 const blob=leadWorkbook({id:'test-1',created:'2026-11-28T10:00:00Z',name:'Иван',phone:'79990000000',estimate:{partial:false,groups:[
  {title:'Паркет',rows:[{name:'Дуб · натур',quantity:20,unit:'м²',cost:[50000,60000]}]},
  {title:'Материалы',rows:[{name:'Расходник А',quantity:20,unit:'м²',cost:[1000,1200]}]},
  {title:'Клей, химия и расходники',rows:[{name:'Расходник Б',quantity:20,unit:'м²',cost:[1000,1200]}]},
  {title:'Работы',rows:[{name:'Этап А',quantity:20,unit:'м²',cost:[2000,2400]}]},
  {title:'Работы по паркету',rows:[{name:'Этап Б',quantity:20,unit:'м²',cost:[2000,2400]}]}
 ]}});
 const text=Buffer.from(await blob.arrayBuffer()).toString('utf8');
 assert.ok(!text.includes('Прочие позиции'));
 const matIdx=text.indexOf('>Материалы<'),workIdx=text.indexOf('>Работы<');
 assert.ok(matIdx>0&&workIdx>matIdx);
 for(const name of ['Паркет · Дуб · натур','Расходник А','Расходник Б']){const i=text.indexOf(name);assert.ok(i>matIdx&&i<workIdx,name);}
 for(const name of ['Этап А','Этап Б']){const i=text.indexOf(name);assert.ok(i>workIdx,name);}
});
