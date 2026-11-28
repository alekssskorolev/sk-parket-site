import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {materialData,calculate,validateConfig,normalizeConfig,updateMaterialRate,calculationExclusions,defaultExclusions,estimateGroup} from '../public/engine.js';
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
 for(const prep of ['Монтаж фанеры','Шлифовка фанеры'])assert.ok(works.indexOf(prep)>=0&&works.indexOf(prep)<layIndex);
 assert.ok(!works.includes('Грунтование стяжки'));
 for(const fin of ['Шлифовка нового паркета','Шпаклевание паркета','Покрытие лаком · 3 слоя'])assert.ok(works.indexOf(fin)>layIndex);
 const legacy=structuredClone(c);
 for(const id of ['ply-sheet','prime-work','ply-mount','ply-sand'])legacy.items.find(x=>x.id===id).group='base';
 validateConfig(legacy);
 assert.equal(estimateGroup(legacy.items.find(x=>x.id==='ply-sheet')),'chem');
 assert.equal(estimateGroup(legacy.items.find(x=>x.id==='ply-mount')),'work');
 assert.deepEqual(calculate(legacy,select(legacy)),r);
});
test('normalizeConfig safely upgrades legacy YDB v16 config without losing prices and is idempotent',()=>{
 const raw=seed();
 delete raw.calcModelVersion;
 delete raw.presets;
 raw.items=raw.items.filter(x=>x.id!=='screed-level');
 raw.woods[0].price=3150;
 raw.finishes[0].price=22900;
 raw.patterns[0].price=1150;
 raw.items.find(x=>x.id==='glue').price=10800;
 raw.items.find(x=>x.id==='ply-sheet').price=2400;
 raw.defaults.bases='screed';
 raw.bases=[
  {id:'screed',name:'Стяжка или бетон',active:true,note:'Старая заметка',mode:'choose',recipe:['prime-work','primer']},
  {id:'ready',name:'Фанера уже уложена',active:true,note:'Старая',mode:'existing',recipe:['ply-sand','hardware']},
  {id:'old',name:'Старое покрытие',active:true,note:'Старая',mode:'choose',recipe:['prime-work','primer']},
  {id:'unknown',name:'Не знаю',active:true,note:'Старая',mode:'choose',recipe:['prime-work','primer']},
  {id:'custom-base',name:'Особый пол',active:true,note:'Пользовательский',mode:'choose',recipe:[]}
 ];
 raw.foundations=[
  {id:'plywood',name:'Новая фанера 12 мм',active:true,note:'Фанера',recipe:['prime-work','primer','ply-sheet','ply-mount','ply-sand','ply-glue','hardware']},
  {id:'direct',name:'На стяжку без фанеры',active:true,note:'Прямая',recipe:[]}
 ];
 const snapshot=JSON.stringify(raw);
 const norm=normalizeConfig(raw);
 assert.equal(JSON.stringify(raw),snapshot,'normalizeConfig must not mutate input');
 validateConfig(norm);
 assert.equal(norm.calcModelVersion,2);
 assert.equal(norm.woods[0].price,3150);
 assert.equal(norm.finishes[0].price,22900);
 assert.equal(norm.patterns[0].price,1150);
 assert.equal(norm.items.find(x=>x.id==='glue').price,10800);
 assert.equal(norm.items.find(x=>x.id==='ply-sheet').price,2400);
 const screedLevel=norm.items.find(x=>x.id==='screed-level');
 assert.ok(screedLevel&&screedLevel.price===0&&screedLevel.kind==='work'&&screedLevel.active===true);
 assert.deepEqual(norm.bases.map(x=>x.id),['flat-screed','screed','ready','old','unknown','custom-base']);
 assert.equal(norm.defaults.bases,'flat-screed');
 assert.deepEqual(norm.bases.find(x=>x.id==='screed').recipe,['screed-level']);
 assert.deepEqual(norm.bases.find(x=>x.id==='ready').recipe,['ply-sand']);
 assert.ok(!norm.foundations.find(x=>x.id==='plywood').recipe.includes('primer'));
 assert.ok(!norm.foundations.find(x=>x.id==='plywood').recipe.includes('prime-work'));
 assert.deepEqual(norm.foundations.find(x=>x.id==='direct').recipe,['prime-work','primer']);
 const fUnk=norm.foundations.find(x=>x.id==='foundation-unknown');
 assert.ok(fUnk&&fUnk.individual===true&&fUnk.active===true);
 assert.deepEqual(norm.presets.map(p=>p.id),['econom','standard','premium']);
 assert.equal(norm.presets.find(p=>p.isDefault).id,'standard');
 assert.deepEqual(normalizeConfig(norm),norm,'normalizeConfig must be idempotent');
 const customV2=structuredClone(norm);
 customV2.bases[0].name='Переименованный пол';
 customV2.presets[0].name='Мой пресет';
 const again=normalizeConfig(customV2);
 assert.equal(again.bases[0].name,'Переименованный пол');
 assert.equal(again.presets[0].name,'Мой пресет');
 delete customV2.presets;
 assert.equal(normalizeConfig(customV2).presets.length,3);
});
test('hard primer coupling, screed leveling, ready plywood, and unknown foundation rules',()=>{
 const c=seed();
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};
 const rowsOf=r=>r.groups.flatMap(g=>g.rows);
 // Plywood strictly excludes primer and prime-work even if present in recipes/common.
 const polluted=structuredClone(c);
 polluted.bases.find(x=>x.id==='flat-screed').recipe=['prime-work','primer'];
 polluted.foundations.find(x=>x.id==='plywood').recipe.push('prime-work','primer');
 polluted.common.push('prime-work','primer');
 const rPly=calculate(polluted,{...select(c),base:'flat-screed',foundation:'plywood'});
 assert.ok(!rowsOf(rPly).some(x=>x.name==='Грунтование стяжки'||x.name.startsWith('Грунт основания')));
 // Direct strictly includes prime-work and primer before laying even if removed from recipe.
 const stripped=structuredClone(c);
 stripped.foundations.find(x=>x.id==='direct').recipe=[];
 const rDir=calculate(stripped,{...select(c),base:'flat-screed',foundation:'direct'});
 const dirWorks=rDir.groups.find(g=>g.title==='Работы').rows.map(x=>x.name);
 const dirMats=rDir.groups.find(g=>g.title==='Материалы').rows.map(x=>x.name);
 assert.ok(dirWorks.indexOf('Грунтование стяжки')>=0&&dirWorks.indexOf('Грунтование стяжки')<dirWorks.findIndex(n=>n.startsWith('Укладка · ')));
 assert.ok(dirMats.some(n=>n.startsWith('Грунт основания')));
 // Screed adds Выравнивание стяжки (pending at price 0, priced at 500); flat-screed & unknown do not.
 const rScreed0=calculate(c,{...select(c),base:'screed',foundation:'plywood'});
 const levelRow0=rowsOf(rScreed0).find(x=>x.name==='Выравнивание стяжки');
 assert.ok(levelRow0&&levelRow0.pending===true&&levelRow0.cost===null);
 assert.equal(rScreed0.hasPending,true);assert.equal(rScreed0.partial,false);
 const priced=structuredClone(c);priced.items.find(x=>x.id==='screed-level').price=500;
 const rScreed500=calculate(priced,{...select(priced),base:'screed',foundation:'plywood'});
 const levelRow500=rowsOf(rScreed500).find(x=>x.name==='Выравнивание стяжки');
 assert.ok(levelRow500&&levelRow500.pending===false);assert.deepEqual(levelRow500.cost,[10000,10000]);
 for(const b of ['flat-screed','unknown'])assert.ok(!rowsOf(calculate(c,{...select(c),base:b,foundation:'plywood'})).some(x=>x.name==='Выравнивание стяжки'));
 // Ready plywood removes ply-sheet, ply-mount, ply-glue, hardware, primer, prime-work; keeps ply-sand.
 const rReady=calculate(polluted,{...select(c),base:'ready',foundation:'plywood'});
 const readyNames=rowsOf(rReady).map(x=>x.name);
 assert.ok(readyNames.includes('Шлифовка фанеры'));
 for(const forbidden of ['Фанера ФК · 12 мм','Монтаж фанеры','Клей под фанеру · Kesta','Крепёж','Грунтование стяжки'])assert.ok(!readyNames.includes(forbidden),forbidden);
 assert.ok(!readyNames.some(n=>n.startsWith('Грунт основания')));
 // Foundation unknown removes plywood & primer and adds pending 'Основание под паркет'.
 const rFUnk=calculate(c,{...select(c),base:'flat-screed',foundation:'foundation-unknown'});
 const fUnkNames=rowsOf(rFUnk).map(x=>x.name);
 for(const forbidden of ['Фанера ФК · 12 мм','Монтаж фанеры','Шлифовка фанеры','Клей под фанеру · Kesta','Крепёж','Грунтование стяжки'])assert.ok(!fUnkNames.includes(forbidden),forbidden);
 const fRow=rFUnk.groups.find(g=>g.title==='Работы').rows.find(x=>x.name==='Основание под паркет');
 assert.ok(fRow&&fRow.pending===true&&fRow.cost===null);
 assert.equal(rFUnk.partial,true);assert.equal(rFUnk.foundationIndividual,true);assert.equal(rFUnk.patternIndividual,false);assert.equal(rFUnk.hasPending,true);
});
test('validateConfig allows price=0 only for work items and validates presets and foundation.individual',()=>{
 const c=seed();
 c.items.find(x=>x.id==='screed-level').price=0;validateConfig(c);
 const negWork=structuredClone(c);negWork.items.find(x=>x.id==='screed-level').price=-1;assert.throws(()=>validateConfig(negWork));
 const zeroMat=structuredClone(c);zeroMat.items.find(x=>x.id==='hardware').price=0;assert.throws(()=>validateConfig(zeroMat));
 const zeroWood=structuredClone(c);zeroWood.woods[0].price=0;assert.throws(()=>validateConfig(zeroWood));
 const badInd=structuredClone(c);badInd.foundations[0].individual='yes';assert.throws(()=>validateConfig(badInd));
 const badVer=structuredClone(c);badVer.calcModelVersion=0;assert.throws(()=>validateConfig(badVer));
 // Valid preset with partial nulls, but active preset with zero params rejected (inactive allowed)
 const nullPreset=structuredClone(c);nullPreset.presets[0].wood=null;nullPreset.presets[0].foundation='';validateConfig(nullPreset);
 nullPreset.presets[0].finish=null;nullPreset.presets[0].pattern=null;
 assert.throws(()=>validateConfig(nullPreset),/Выберите хотя бы один параметр для активного пресета/);
 nullPreset.presets[0].active=false;validateConfig(nullPreset);
 // Duplicate preset id
 const dupPreset=structuredClone(c);dupPreset.presets.push({...dupPreset.presets[0]});assert.throws(()=>validateConfig(dupPreset));
 // Unknown reference
 const unkPreset=structuredClone(c);unkPreset.presets[0].wood='missing';assert.throws(()=>validateConfig(unkPreset));
 // Inactive reference in active preset vs inactive preset
 const inactiveRef=structuredClone(c);inactiveRef.woods.find(x=>x.id==='rustic').active=false;
 assert.throws(()=>validateConfig(inactiveRef));
 inactiveRef.presets.find(p=>p.id==='econom').active=false;validateConfig(inactiveRef);
 // Empty presets array rejected
 const emptyPresets=structuredClone(c);emptyPresets.presets=[];assert.throws(()=>validateConfig(emptyPresets));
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
