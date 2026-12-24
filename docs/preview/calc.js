(function startCalculator () {
  'use strict';
  const root = document.getElementById('calculator');
  if (!root) return;
  let choice;
  {
    root.setAttribute('aria-busy','true');
    root.innerHTML='<p>Загружаем стоимость работ и материалов…</p>';
    window.setPattern=name=>{choice=name};
    Promise.all([window.skPublic?.state,import('../engine.js')]).catch(()=>[null]).then(([data,engine])=>{
      try{
        if(!data)throw Error('Нет данных');
        mount(data.config,engine);
        if(choice)window.setPattern(choice);
      }catch{
        root.innerHTML='<p>Сейчас не удалось получить цены. <a class="plain" href="tel:+79117982306">Позвоните мастеру</a> или обновите страницу.</p>';
      }finally{root.removeAttribute('aria-busy')}
    })
  }
  function mount(config,engine){
  const {normalizeConfig, calculate} = engine;
  const rates = normalizeConfig(config);
  // A custom estimate is the fallback only if weave has never had its own rate.
  const active = rates.patterns.filter(p=>p.active);
  const custom = active.find(p=>p.id==='custom');
  if(custom && !rates.patterns.some(p=>p.id==='weave'||/плет[её]нк/i.test(p.name))){
    const weave={...custom,id:'weave',name:'Плетёнка',visual:'weave'};
    rates.patterns.push(weave);active.push(weave);
  }
  const order=['herringbone','straight','checker','weave','custom','pattern-undecided'];
  const captions={'Индивидуальный рисунок':'Свой узор','Пока не определился':'Не знаю','Английская ёлка':'Ёлка'};
  const patterns=active.sort((a,b)=>(order.indexOf(a.id)+7)%7-(order.indexOf(b.id)+7)%7)
    .map(p=>[p.id,Object.prototype.hasOwnProperty.call(captions,p.name)?captions[p.name]:p.name]);
  const fmt = n => Math.round(n).toLocaleString('ru-RU').replace(/\u00a0/g,' ');
  const amount = ([min,max]) => min === max ? fmt(min)+' ₽' : fmt(min)+' – '+fmt(max)+' ₽';
  const presets = rates.presets.filter(p=>p.active);
  const defaults = presets.find(p=>p.isDefault) || presets[0] || {id:'manual'};
  const get = id => root.querySelector('#sk-'+id);
  const safe = text => String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const options = (items, val) => items.filter(x => x.active).map(x =>
    '<option value="'+safe(x.id)+'"'+(val===x.id?' selected':'')+'>'+safe(x.name)+'</option>'
  ).join('');
  const select = (name, title, values, initial) =>
    '<label class="sk-field"><span>'+title+'</span><select id="sk-'+name+'">'+options(values,initial)+'</select></label>';

  function sample(id) {
    const p=active.find(x=>x.id===id);
    const visual=/плет[её]нк/i.test(p.name)?'weave':order.includes(id)?id:p.visual;
    if(!order.slice(0,5).includes(visual)) return '<svg viewBox="0 0 100 72" aria-hidden="true"><path d="M41 28a9 9 0 1 1 14 7.5Q50 39 50 44M50 52v.5" stroke="currentColor" stroke-linecap="round" stroke-width="3" fill="none"/></svg>';
    const key='../assets/sk-preview/tile'+visual+'.webp';
    return '<img alt="" src="'+(window.localMedia?.[key]||key)+'">';
  }
  root.innerHTML = `
    <div class="sk-controls">
      <div class="sk-spread">
        <label for="sk-area">Площадь пола</label>
        <div class="sk-value"><input id="sk-area" aria-describedby="sk-error" type="text" maxlength="8" inputmode="decimal" value="20"> м²</div>
      </div>
      <input type="range" min="1" max="200" step="1" value="20" id="sk-range" aria-label="Площадь в квадратных метрах">
      <p id="sk-error" role="alert" hidden>Введите площадь от 1 до 10 000 м².</p>
      <fieldset>
        <legend>Рисунок укладки</legend>
        <div class="sk-patterns">${patterns.map(([id,title])=>`
          <label><input type="radio" name="sk-pattern" value="${safe(id)}" ${id===(defaults.pattern||rates.defaults.patterns)?'checked':''}>
          ${sample(id)}<span>${safe(title)}</span></label>`).join('')}
        </div>
      </fieldset>
      <div class="sk-fields">
        ${select('base','Что сейчас на полу',rates.bases,rates.defaults.bases)}
        ${select('preset','Комплектация',[...presets,{active:true,id:'manual',name:'Свой вариант'}],defaults.id)}
      </div>
      <details id="sk-extras">
        <summary>Основание и материалы</summary>
        <div class="sk-fields">
          ${select('foundation','Основание под паркет',rates.foundations,defaults.foundation||rates.defaults.foundations)}
          ${select('wood','Сорт паркета',rates.woods,defaults.wood||rates.defaults.woods)}
          ${select('finish','Лак',rates.finishes,defaults.finish||rates.defaults.finishes)}
        </div>
        <label class="sk-check"><input type="checkbox" id="sk-own"> Паркет уже куплен</label>
        <label class="sk-check"><input type="checkbox" id="sk-supplies"> Свои клей, лак и расходные материалы</label>
      </details>
    </div>
    <div class="sk-estimate">
      <div aria-live="polite" aria-atomic="true">
        <div id="sk-caption"></div><div id="sk-total"></div><div id="sk-meter"></div>
      </div>
      <div id="sk-groups"></div>
      <p id="sk-notes" hidden></p>
      <p class="sk-foot">Окончательную смету согласуем после осмотра объекта и выбора материалов. <strong>Выезд в пределах КАД бесплатный.</strong></p>
      <button type="button" id="sk-discuss">Обсудить смету</button>
    </div>`;
  const area = get('area'), range = get('range'), groups = get('groups');
  const pattern = () => root.querySelector('input[name="sk-pattern"]:checked').value;
  const setRadio = id => { root.querySelector('input[name="sk-pattern"][value="'+id+'"]').checked = true; };
  // Only the initial published defaults seed the materials. Switching kits
  // changes just the wood and finish, never the installation choices.
  const presetKeys = ['wood','finish'];
  const materials={};
  const available=id=>rates.items.some(t=>t.active && t.kind==='material' && t.id===id);
  for(const key of ['glue','putty']){
    if(available(defaults[key]))materials[key]=defaults[key];
    else if(available(key))materials[key]=key;
  }
  let summary = '', lastSelection = null;
  function update() {
    const raw = area.value.trim().replace(',','.');
    const value = Number(raw);
    const valid = /^\d+(\.\d*)?$/.test(raw) && value >= 1 && value <= 10000;
    area.setAttribute('aria-invalid', String(!valid));
    get('error').hidden = valid;
    get('discuss').disabled = !valid;
    get('foundation').parentElement.hidden = get('base').value === 'ready';
    get('finish').disabled = get('supplies').checked;
    get('wood').disabled = get('own').checked;
    const preset = presets.find(p=>p.id===get('preset').value);
    summary = '';
    if (!valid) {
      groups.textContent='';
      get('caption').textContent='Площадь не указана';
      get('total').textContent='—';
      get('meter').textContent='';
      get('notes').hidden = true;
      return;
    }
    if(area === document.activeElement || value > Number(range.max)) range.max = Math.max(200,100*Math.ceil(value/100));
    range.value = value;
    const fraction = (value - 1) / (Number(range.max) - 1);
    range.style.setProperty('--fill', 'calc(' + (100 * fraction) + '% + ' + (9 - fraction * 18) + 'px)');
    range.setAttribute('aria-valuetext', value.toLocaleString('ru-RU')+' м²');
    const selection = {area:value, base:get('base').value, wood:get('wood').value, finish:get('finish').value,
      foundation:get('foundation').value, pattern:pattern(), ownParquet:get('own').checked, ownSupplies:get('supplies').checked,
      ...materials, ...(preset?{preset:preset.id}:{})};
    const r = calculate(rates, selection);
    lastSelection = {...selection};
    const partial = r.partial || r.hasPending;
    get('caption').textContent = partial ? 'Известная часть сметы' : 'Предварительная смета';
    get('total').textContent = amount(r.total);
    get('meter').textContent = amount(r.total.map(n=>n/value))+' за м²';
    const open = [...groups.querySelectorAll('details[open]')].map(el=>el.dataset.name);
    groups.innerHTML = r.groups.map(({title,rows}) => {
      const priced = rows.filter(x=>x.cost);
      const total = priced.length ? amount(priced.reduce(([a,b],x)=>[a+x.cost[0],b+x.cost[1]],[0,0])) : rows.every(x=>x.excluded) ? 'Ваш материал' : 'По запросу';
      return `<details data-name="${safe(title)}" ${open.includes(title)?'open':''}>
        <summary><span>${safe(title)}</span><span>${total}</span></summary>
        ${rows.map(x=>`<div class="sk-item"><div><strong>${safe(x.name)}</strong>
          ${x.cost?'<small>'+safe(x.detail)+'</small>':''}</div><span class="sk-amount">${x.cost?amount(x.cost):x.excluded?'Ваш материал':'Рассчитаем отдельно'}</span></div>`).join('')}
      </details>`;
    }).join('');
    const notes = [
      r.patternIndividual && (selection.ownParquet?'Укладку оценим отдельно.':'Паркет и укладку оценим отдельно.'),
      r.foundationIndividual && 'Подготовка основания не включена.',
      selection.base==='screed' && 'Стоимость работ по выравниванию уточним после замера.',
      selection.base==='old' && 'Демонтаж старого пола не включён.',
      selection.base==='unknown' && 'Для расчёта взяли ровную стяжку.'
    ].filter(Boolean).join(' ');
    get('notes').hidden = !notes;
    get('notes').textContent = notes;
    summary = [value.toLocaleString('ru-RU')+' м²', r.pattern, r.base,
      r.base!==r.foundation && r.foundation,
      selection.ownParquet?'Свой паркет':rates.woods.find(w=>w.id===selection.wood).name,
      selection.ownSupplies?'Свои расходные материалы':rates.finishes.find(f=>f.id===selection.finish).name,
      (partial?'Частичная смета ':'Предварительная смета ')+amount(r.total), notes].filter(Boolean).join(' · ');
  }
  range.addEventListener('input',()=>{ area.value=range.value; update(); });
  area.addEventListener('input',update);
  root.addEventListener('change', e => {
    if(e.target===get('preset')) {
      const preset=presets.find(p=>p.id===e.target.value);
      if(preset){
        for(const key of presetKeys)if(preset[key])get(key).value=preset[key];
      }else get('extras').open=true;
    }else if(presetKeys.some(key=>e.target===get(key))){
      const match=presets.find(p=>presetKeys.every(key=>p[key]===get(key).value));
      get('preset').value=match?match.id:'manual';
    }
    if (e.target!==area && e.target!==range) update();
  });
  get('discuss').addEventListener('click',()=>{if(summary) window.contact(summary);});
  window.estimateSelection = () => summary && lastSelection ? {...lastSelection} : null;
  window.estimateText = () => summary;
  window.setPattern = name => {
    const value = String(name).toLowerCase().replace(/ё/g,'е');
    const id = patterns.find(([key,text])=>key===value||value.includes(text.toLowerCase().replace(/ё/g,'е')))?.[0];
    if(!id&&!patterns.some(([k])=>k==='custom'))return;
    setRadio(id||'custom');
    update();
  };
  update();
  }
})();
