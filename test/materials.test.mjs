import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {materialData,calculate,validateConfig,normalizeConfig,updateMaterialRate,calculationExclusions,defaultExclusions,estimateGroup,optimalPacks} from '../public/engine.js';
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
 let r=calculate(c,{...select(c),finish:finish.id,area:17});let row=r.groups.flatMap(g=>g.rows).find(x=>x.name.startsWith('Лак ·'));assert.equal(row.quantity,2);assert.equal(row.unit,'уп.');assert.deepEqual(row.cost,[48000,48000]);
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
 raw.woods[0].spec='280 × 70 мм';
 raw.woods[1].spec='210 × 70 мм';
 raw.woods[2].spec='420 × 70 мм';
 const rawPutty=raw.items.find(x=>x.id==='putty');
 rawPutty.price=15200;delete rawPutty.smallPackSize;delete rawPutty.smallPackPrice;
 const rawPrimer=raw.items.find(x=>x.id==='primer');
 rawPrimer.unit='m2';rawPrimer.consumption=1;rawPrimer.price=270;delete rawPrimer.packSize;delete rawPrimer.packUnit;delete rawPrimer.smallPackSize;delete rawPrimer.smallPackPrice;rawPrimer.spec='Марку и расход уточним';
 const snapshot=JSON.stringify(raw);
 const norm=normalizeConfig(raw);
 assert.equal(JSON.stringify(raw),snapshot,'normalizeConfig must not mutate input');
 validateConfig(norm);
 assert.equal(norm.calcModelVersion,4);
 for(const id of ['natur','rustic','radial'])assert.equal(norm.woods.find(w=>w.id===id).spec,'420 × 70 × 15 мм');
 assert.deepEqual(norm.woods.map(w=>w.id),['rustic','natur','radial']);
 const normPutty=norm.items.find(x=>x.id==='putty');
 assert.equal(normPutty.price,15200);assert.equal(normPutty.smallPackSize,1);assert.equal(normPutty.smallPackPrice,3250);
 const normPrimer=norm.items.find(x=>x.id==='primer');
 assert.equal(normPrimer.unit,'pack');assert.equal(normPrimer.packSize,5.5);assert.equal(normPrimer.packUnit,'кг');assert.equal(normPrimer.consumption,0.02);assert.equal(normPrimer.price,22650);assert.equal(normPrimer.smallPackSize,1.1);assert.equal(normPrimer.smallPackPrice,5250);
 assert.equal(norm.woods[0].price,3150);
 assert.equal(norm.finishes[0].price,22900);
 assert.equal(norm.patterns[0].price,1150);
 assert.equal(norm.items.find(x=>x.id==='glue').price,10800);
 assert.equal(norm.items.find(x=>x.id==='ply-sheet').price,2400);
 const screedLevel=norm.items.find(x=>x.id==='screed-level');
 assert.ok(screedLevel&&screedLevel.price===0&&screedLevel.kind==='work'&&screedLevel.active===true);
 assert.deepEqual(norm.bases.map(x=>x.id),['flat-screed','screed','ready','old','unknown','custom-base']);
 assert.equal(norm.defaults.bases,'flat-screed');
 assert.deepEqual(norm.bases.find(x=>x.id==='screed').recipe,['level-prime-work','screed-level','level-mix']);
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
 const nullPreset=structuredClone(c);nullPreset.presets[0].wood=null;nullPreset.presets[0].foundation='';nullPreset.presets[0].glue=null;nullPreset.presets[0].putty=null;validateConfig(nullPreset);
 nullPreset.presets[0].finish=null;nullPreset.presets[0].pattern=null;
 assert.throws(()=>validateConfig(nullPreset),/Выберите хотя бы один параметр для активного пресета/);
 nullPreset.presets[0].glue='glue';validateConfig(nullPreset);
 nullPreset.presets[0].glue=null;nullPreset.presets[0].active=false;validateConfig(nullPreset);
 // Duplicate preset id
 const dupPreset=structuredClone(c);dupPreset.presets.push({...dupPreset.presets[0]});assert.throws(()=>validateConfig(dupPreset));
 // Unknown reference
 const unkPreset=structuredClone(c);unkPreset.presets[0].wood='missing';assert.throws(()=>validateConfig(unkPreset));
 // Glue / putty validation in presets (must be material item, active if preset is active)
 const badGlue=structuredClone(c);badGlue.presets[0].glue='missing-glue';assert.throws(()=>validateConfig(badGlue),/материал/);
 const workGlue=structuredClone(c);workGlue.presets[0].glue='sand-work';assert.throws(()=>validateConfig(workGlue),/материал/);
 const inactiveGlue=structuredClone(c);inactiveGlue.items.push({...c.items.find(x=>x.id==='glue'),id:'glue-old',name:'Старый клей',active:false});inactiveGlue.presets[0].glue='glue-old';
 assert.throws(()=>validateConfig(inactiveGlue),/отключённый материал/);
 inactiveGlue.presets[0].active=false;validateConfig(inactiveGlue);
 // Inactive reference in active preset vs inactive preset
 const inactiveRef=structuredClone(c);inactiveRef.woods.find(x=>x.id==='rustic').active=false;
 assert.throws(()=>validateConfig(inactiveRef));
 inactiveRef.presets.find(p=>p.id==='econom').active=false;validateConfig(inactiveRef);
 // Empty presets array rejected
 const emptyPresets=structuredClone(c);emptyPresets.presets=[];assert.throws(()=>validateConfig(emptyPresets));
});
test('presets glue/putty substitution, estimate.preset and estimate.foundation, and v2 normalization',()=>{
 const c=seed();
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};
 const altGlue={...c.items.find(x=>x.id==='glue'),id:'glue-alt',name:'Клей альтернативный',price:12000};
 const altPutty={...c.items.find(x=>x.id==='putty'),id:'putty-alt',name:'Шпаклёвка альтернативная',price:16000};
 c.items.push(altGlue,altPutty);
 c.presets.find(p=>p.id==='premium').glue='glue-alt';
 c.presets.find(p=>p.id==='premium').putty='putty-alt';
 validateConfig(c);
 const r=calculate(c,{...select(c),glue:'glue-alt',putty:'putty-alt',preset:'premium'});
 assert.equal(r.preset,'Премиум');
 assert.equal(r.foundation,'Новая фанера 12 мм');
 assert.equal(r.selection.glue,'glue-alt');
 assert.equal(r.selection.putty,'putty-alt');
 assert.equal(r.selection.preset,'premium');
 const matNames=r.groups.find(g=>g.title==='Материалы').rows.map(x=>x.name);
 assert.ok(matNames.includes('Клей альтернативный'));
 assert.ok(matNames.includes('Шпаклёвка альтернативная'));
 assert.ok(!matNames.includes('Клей для паркета · Berger M1X'));
 assert.ok(!matNames.includes('Шпаклёвочный состав · Berger'));
 // When glue/putty not in c.common, selected glue/putty are still added
 const noCommon=structuredClone(c);noCommon.common=noCommon.common.filter(id=>id!=='glue'&&id!=='putty');
 const rNoCommon=calculate(noCommon,{...select(noCommon),glue:'glue-alt',putty:'putty-alt'});
 const ncMats=rNoCommon.groups.find(g=>g.title==='Материалы').rows.map(x=>x.name);
 assert.ok(ncMats.includes('Клей альтернативный')&&ncMats.includes('Шпаклёвка альтернативная'));
 // Existing base reports base.name as foundation; unknown preset yields null without throwing
 const rReady=calculate(c,{...select(c),base:'ready',preset:'unknown-preset'});
 assert.equal(rReady.foundation,'Фанера уже уложена');
 assert.equal(rReady.preset,null);
 assert.equal(rReady.selection.preset,undefined);
 // Invalid glue/putty rejected
 assert.throws(()=>calculate(c,{...select(c),glue:'sand-work'}),/Вариант больше недоступен: glue/);
 assert.throws(()=>calculate(c,{...select(c),putty:'missing'}),/Вариант больше недоступен: putty/);
 // normalizeConfig adds glue/putty to v2 default presets lacking keys, without overwriting explicit null
 const v2Old=seed();
 delete v2Old.presets[0].glue;delete v2Old.presets[0].putty;
 v2Old.presets[1].glue=null;v2Old.presets[1].putty='putty-alt';
 v2Old.items.push(altPutty);
 const v2Norm=normalizeConfig(v2Old);
 assert.equal(v2Norm.presets[0].glue,'glue');assert.equal(v2Norm.presets[0].putty,'putty');
 assert.equal(v2Norm.presets[1].glue,null);assert.equal(v2Norm.presets[1].putty,'putty-alt');
 assert.deepEqual(normalizeConfig(v2Norm),v2Norm);
});
test('lead-export builds 3-row header with PNG logo, 3 sections, unified subtotals, and auto width',async()=>{
 const c=seed();
 const est=calculate(c,{...select(c),glue:'glue',putty:'putty',preset:'standard'});
 const blob=leadWorkbook({id:'test-2',created:'2026-11-28T10:00:00Z',name:'Иван',phone:'+7 (999) 000-00-00',estimate:est});
 const buf=Buffer.from(await blob.arrayBuffer());
 const text=buf.toString('utf8');
 assert.ok(text.includes('xl/media/image1.png'));
 assert.ok(text.includes('xl/drawings/drawing1.xml'));
 assert.ok(text.includes('twoCellAnchor'));
 assert.ok(buf.includes(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])));
 for(const marker of ['Площадь: 20 м²','Комплектация: Стандарт','На полу: Ровная стяжка (равнитель)','Основание: Новая фанера 12 мм','Рисунок: Ёлка','Формат: Под ключ']){
  assert.ok(text.includes(marker),'missing header marker: '+marker);
 }
 // 3 sections in order
 const pIdx=text.indexOf('>Паркет<'),mIdx=text.indexOf('>Материалы<'),wIdx=text.indexOf('>Работы<');
 assert.ok(pIdx>0&&mIdx>pIdx&&wIdx>mIdx);
 // Unified subtotal styles (s="4" for A..E, s="5" for F) across all Итого: rows, and s="7"/"8" for ИТОГО
 const subtotalRows=[...text.matchAll(/<row[^>]*><c r="A\d+" s="(\d+)"[^>]*><is><t[^>]*>Итого: [^<]+<\/t><\/is><\/c>[\s\S]*?<c r="F\d+" s="(\d+)"/g)];
 assert.equal(subtotalRows.length,3);
 for(const m of subtotalRows){assert.equal(m[1],'4');assert.equal(m[2],'5')}
 const grand=text.match(/<row[^>]*><c r="A\d+" s="(\d+)"[^>]*><is><t[^>]*>ИТОГО[^<]*<\/t><\/is><\/c>[\s\S]*?<c r="F\d+" s="(\d+)"/);
 assert.ok(grand&&grand[1]==='7'&&grand[2]==='8');
 // Auto width of column B is bounded < 50 (18..46)
 const colB=text.match(/<col min="2" max="2" width="(\d+)"/);
 assert.ok(colB&&Number(colB[1])>=18&&Number(colB[1])<=46,'unexpected col B width: '+colB?.[1]);
 // Legacy snapshot classification without kind and without separate Паркет group
 const legacyBlob=leadWorkbook({id:'test-1',created:'2026-11-28T10:00:00Z',name:'Иван',phone:'79990000000',estimate:{partial:false,spec:'Дуб; Фанера 12 мм; Лак',groups:[
  {title:'Материалы',rows:[{name:'Расходник А',quantity:20,unit:'м²',cost:[1000,1200]}]},
  {title:'Клей, химия и расходники',rows:[{name:'Расходник Б',quantity:20,unit:'м²',cost:[1000,1200]}]},
  {title:'Работы',rows:[{name:'Этап А',quantity:20,unit:'м²',cost:[2000,2400]}]},
  {title:'Работы по паркету',rows:[{name:'Этап Б',quantity:20,unit:'м²',cost:[2000,2400]}]}
 ]}});
 const legacyText=Buffer.from(await legacyBlob.arrayBuffer()).toString('utf8');
 assert.ok(!legacyText.includes('Прочие позиции'));
 assert.ok(legacyText.includes('Основание: Фанера 12 мм'));
 const lMat=legacyText.indexOf('>Материалы<'),lWork=legacyText.indexOf('>Работы<');
 assert.ok(lMat>0&&lWork>lMat);
 for(const name of ['Расходник А','Расходник Б']){const i=legacyText.indexOf(name);assert.ok(i>lMat&&i<lWork,name);}
 for(const name of ['Этап А','Этап Б']){const i=legacyText.indexOf(name);assert.ok(i>lWork,name);}
});
test('optimalPacks picks cheapest big/small combination for Pafuki edge cases and calculate formats rows',()=>{
 const cases=[
  [10,1,{bigCount:0,smallCount:1,cost:3250}],
  [20,2,{bigCount:0,smallCount:2,cost:6500}],
  [40,4,{bigCount:0,smallCount:4,cost:13000}],
  [45,4.5,{bigCount:1,smallCount:0,cost:14400}],
  [50,5,{bigCount:1,smallCount:0,cost:14400}],
  [60,6,{bigCount:1,smallCount:1,cost:17650}],
  [90,9,{bigCount:1,smallCount:4,cost:27400}],
  [95,9.5,{bigCount:2,smallCount:0,cost:28800}]
 ];
 for(const [area,needed,expected] of cases){
  assert.deepEqual(optimalPacks(needed,5,14400,1,3250),expected,'Pafuki '+area+' m2');
 }
 // Tie-breaker prefers big pack (fewer cans)
 assert.deepEqual(optimalPacks(4,4,10000,1,2500),{bigCount:1,smallCount:0,cost:10000});
 assert.deepEqual(optimalPacks(3.5,4,10000,1,2500),{bigCount:1,smallCount:0,cost:10000});
 // Zero/non-positive needed returns clean zeroes without -0
 const z0=optimalPacks(0,5,14400,1,3250),zNeg=optimalPacks(-2,5,14400,1,3250);
 assert.deepEqual(z0,{bigCount:0,smallCount:0,cost:0});assert.ok(!Object.is(z0.cost,-0));
 assert.deepEqual(zNeg,{bigCount:0,smallCount:0,cost:0});
 // Non-divisible packs and cheaper-per-unit small pack find true global optimum
 assert.deepEqual(optimalPacks(6,5,10000,3,6500),{bigCount:0,smallCount:2,cost:13000});
 assert.deepEqual(optimalPacks(11,5,10000,3,6500),{bigCount:1,smallCount:2,cost:23000});
 assert.deepEqual(optimalPacks(5,5,15000,1,2900),{bigCount:0,smallCount:5,cost:14500});
 // Calculate with small-only, big-only, and combined pack rows
 const c=seed();
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};
 const findPutty=r=>r.groups.flatMap(g=>g.rows).find(x=>x.name.startsWith('Шпаклёвочный состав'));
 const r20=findPutty(calculate(c,{...select(c),area:20}));
 assert.equal(r20.unit,'уп.');assert.equal(r20.quantity,2);assert.deepEqual(r20.cost,[6500,6500]);assert.match(r20.detail,/2 уп\. × 1 л/);
 const r45=findPutty(calculate(c,{...select(c),area:45}));
 assert.equal(r45.unit,'уп.');assert.equal(r45.quantity,1);assert.deepEqual(r45.cost,[14400,14400]);assert.match(r45.detail,/1 уп\. × 5 л/);
 const r60=findPutty(calculate(c,{...select(c),area:60}));
 assert.equal(r60.unit,'компл.');assert.equal(r60.quantity,1);assert.deepEqual(r60.cost,[17650,17650]);assert.match(r60.detail,/1 × 5 л \+ 1 × 1 л/);
 const rOwn=findPutty(calculate(c,{...select(c),area:60,ownSupplies:true}));
 assert.equal(rOwn.cost,null);assert.equal(rOwn.excluded,true);
 // Area pricing mode ignores small pack logic
 const areaCfg=structuredClone(c);
 const putty=areaCfg.items.find(x=>x.id==='putty');putty.pricingMode='area';putty.areaPrice=300;
 const rArea=findPutty(calculate(areaCfg,{...select(areaCfg),area:20}));
 assert.equal(rArea.unit,'м²');assert.deepEqual(rArea.cost,[6000,6000]);
});
test('normalizeConfig v2->v3 preserves custom primer and user prices, and validateConfig enforces small pack rules',()=>{
 const v2=seed();
 v2.calcModelVersion=2;
 v2.woods[0].spec='280 × 70 мм';v2.woods[0].price=3333;
 const customPrimer=v2.items.find(x=>x.id==='primer');
 customPrimer.price=9999;customPrimer.packSize=10;customPrimer.smallPackSize=2;customPrimer.smallPackPrice=2500;
 const up=normalizeConfig(v2);
 assert.equal(up.calcModelVersion,4);
 assert.equal(up.woods[0].spec,'420 × 70 × 15 мм');
 assert.equal(up.woods[0].price,3333);
 assert.equal(up.items.find(x=>x.id==='primer').price,9999);
 assert.equal(up.items.find(x=>x.id==='primer').packSize,10);
 // putty with packSize <= 1 does not get invalid smallPackSize = 1
 const smallPuttyV2=seed();smallPuttyV2.calcModelVersion=2;
 const sp=smallPuttyV2.items.find(x=>x.id==='putty');sp.packSize=1;delete sp.smallPackSize;delete sp.smallPackPrice;
 const upSmall=normalizeConfig(smallPuttyV2);
 assert.equal(upSmall.items.find(x=>x.id==='putty').smallPackSize,undefined);
 validateConfig(upSmall);
 // Validation rejects incomplete or invalid small pack fields
 const c=seed();
 const onlySize=structuredClone(c);delete onlySize.items.find(x=>x.id==='putty').smallPackPrice;
 assert.throws(()=>validateConfig(onlySize),/Укажите и объём, и цену малой упаковки/);
 const onlyPrice=structuredClone(c);delete onlyPrice.items.find(x=>x.id==='putty').smallPackSize;
 assert.throws(()=>validateConfig(onlyPrice),/Укажите и объём, и цену малой упаковки/);
 const tooBig=structuredClone(c);tooBig.items.find(x=>x.id==='putty').smallPackSize=5;
 assert.throws(()=>validateConfig(tooBig),/меньше основной/);
 const zeroPrice=structuredClone(c);zeroPrice.items.find(x=>x.id==='putty').smallPackPrice=0;
 assert.throws(()=>validateConfig(zeroPrice),/больше нуля/);
 const noSmall=structuredClone(c);delete noSmall.items.find(x=>x.id==='putty').smallPackSize;delete noSmall.items.find(x=>x.id==='putty').smallPackPrice;
 validateConfig(noSmall);
});
test('v4 model: screed leveling stage (only for screed), 3 finishes + royalmatt, woods order, and v3->v4 upgrade',()=>{
 const c=seed();
 c.margins={workLow:0,workHigh:0,materialLow:0,materialHigh:0};
 validateConfig(c);
 assert.equal(c.calcModelVersion,4);
 assert.deepEqual(c.woods.map(w=>w.id),['rustic','natur','radial']);
 assert.deepEqual(c.finishes.map(f=>f.id),['eco','premium','royalmatt']);
 assert.equal(c.defaults.finishes,'premium');
 assert.equal(c.presets.find(p=>p.id==='econom').finish,'eco');
 assert.equal(c.presets.find(p=>p.id==='standard').finish,'premium');
 assert.equal(c.presets.find(p=>p.id==='premium').finish,'royalmatt');
 // Screed includes level-prime-work (20) before screed-level in Works, and level-mix (150) with note in Materials
 const rScreed=calculate(c,{...select(c),base:'screed',foundation:'plywood',area:20});
 const works=rScreed.groups.find(g=>g.title==='Работы').rows;
 const mats=rScreed.groups.find(g=>g.title==='Материалы').rows;
 const lpIdx=works.findIndex(x=>x.name==='Грунтование стяжки'&&x.detail.includes('Перед выравниванием стяжки'));
 const slIdx=works.findIndex(x=>x.name==='Выравнивание стяжки');
 assert.ok(lpIdx>=0&&slIdx>lpIdx,'level-prime-work must appear before screed-level');
 assert.deepEqual(works[lpIdx].cost,[400,400]);
 const mixRow=mats.find(x=>x.name==='Самовыравнивающаяся смесь');
 assert.ok(mixRow&&mixRow.detail.includes('Конечная стоимость зависит от перепада высот стяжки'));
 assert.deepEqual(mixRow.cost,[3000,3000]);
 // Non-screed bases strictly exclude all 3 leveling items even if polluted into recipes/common
 const polluted=structuredClone(c);
 for(const b of polluted.bases)if(b.id!=='screed')b.recipe.push('level-prime-work','screed-level','level-mix');
 polluted.common.push('level-prime-work','screed-level','level-mix');
 for(const baseId of ['flat-screed','ready','old','unknown']){
  const r=calculate(polluted,{...select(c),base:baseId,foundation:'plywood',area:20});
  const allRows=r.groups.flatMap(g=>g.rows);
  assert.ok(!allRows.some(x=>x.name==='Выравнивание стяжки'||x.name==='Самовыравнивающаяся смесь'||(x.name==='Грунтование стяжки'&&x.detail.includes('Перед выравниванием стяжки'))),baseId+' must exclude screed leveling');
 }
 // v3 -> v4 upgrade swaps [natur, rustic, radial] -> [rustic, natur, radial], adds royalmatt & leveling items, preserves user prices
 const v3=seed();
 v3.calcModelVersion=3;
 v3.items=v3.items.filter(x=>x.id!=='level-mix'&&x.id!=='level-prime-work');
 v3.bases.find(b=>b.id==='screed').recipe=['screed-level'];
 v3.woods=[
  {id:'natur',name:'Дуб · натур',active:true,note:'',spec:'420 × 70 × 15 мм',price:2999},
  {id:'rustic',name:'Дуб · рустик',active:true,note:'',spec:'420 × 70 × 15 мм',price:2444},
  {id:'radial',name:'Дуб · селект',active:true,note:'',spec:'420 × 70 × 15 мм',price:6111}
 ];
 v3.finishes=[
  {id:'eco',name:'Berger Eco Gold · 1-компонентный',active:true,note:'',spec:'3 слоя',price:15100,packSize:5,coverage:16},
  {id:'premium',name:'Berger · 2-компонентный',active:true,note:'',spec:'3 слоя; модель уточняется',price:28100,packSize:5.5,coverage:17.6}
 ];
 v3.defaults.finishes='eco';
 v3.presets.find(p=>p.id==='standard').finish='eco';
 v3.presets.find(p=>p.id==='premium').finish='premium';
 const up=normalizeConfig(v3);
 validateConfig(up);
 assert.equal(up.calcModelVersion,4);
 assert.deepEqual(up.woods.map(w=>[w.id,w.price]),[['rustic',2444],['natur',2999],['radial',6111]]);
 assert.equal(up.finishes.find(f=>f.id==='eco').price,15100);
 assert.equal(up.finishes.find(f=>f.id==='eco').name,'Berger Aqua-Seal SmartHome · 1-компонентный');
 assert.equal(up.finishes.find(f=>f.id==='premium').price,28100);
 assert.equal(up.finishes.find(f=>f.id==='premium').name,'Berger Aqua-Seal CeramicStar · 2-компонентный');
 assert.equal(up.finishes.find(f=>f.id==='royalmatt').price,36400);
 assert.equal(up.defaults.finishes,'premium');
 assert.equal(up.presets.find(p=>p.id==='standard').finish,'premium');
 assert.equal(up.presets.find(p=>p.id==='premium').finish,'royalmatt');
 assert.deepEqual(up.bases.find(b=>b.id==='screed').recipe,['level-prime-work','screed-level','level-mix']);
});
test('zero margin renders single approximate price with ≈ in site, admin, and email formatters',()=>{
 const siteSrc=fs.readFileSync(new URL('../web-cloud/site.js',import.meta.url),'utf8');
 const pubSiteSrc=fs.readFileSync(new URL('../public/site.js',import.meta.url),'utf8');
 const adminSrc=fs.readFileSync(new URL('../cloud-functions/ydb-stage1/function/admin-public/admin.js',import.meta.url),'utf8');
 const pubAdminSrc=fs.readFileSync(new URL('../public/admin.js',import.meta.url),'utf8');
 const emailSrc=fs.readFileSync(new URL('../cloud-functions/ydb-stage1/function/email.js',import.meta.url),'utf8');
 for(const src of [siteSrc,pubSiteSrc]){
  const money=n=>new Intl.NumberFormat('ru-RU').format(Math.round(n))+' ₽';
  const rangeFn=new Function('money','r',src.match(/function rangeText\(r\)\{([\s\S]*?)\}/)[1]);
  assert.equal(rangeFn(money,[12000,12000]),'≈ '+money(12000));
  assert.equal(rangeFn(money,[10000,12000]),money(10000)+'–'+money(12000));
 }
 for(const src of [adminSrc,pubAdminSrc]){
  assert.match(src,/Math\.round\(r\[0\]\)===Math\.round\(r\[1\]\)\?'≈ '\+fmt\(r\[0\]\)/);
 }
 assert.match(emailSrc,/Math\.round\(range\[0\]\)===Math\.round\(range\[1\]\)\?'≈ '\+Number\(range\[0\]\)\.toLocaleString\('ru-RU'\)\+' ₽'/);
});
