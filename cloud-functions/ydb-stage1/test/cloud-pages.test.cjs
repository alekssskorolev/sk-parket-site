const {test}=require('node:test');const assert=require('node:assert/strict');const {readFileSync}=require('node:fs');const {resolve}=require('node:path');const root=resolve(__dirname,'../../..');const read=p=>readFileSync(resolve(root,p),'utf8');
test('live site does not import demo interception or local lead store',()=>{
 const s=read('docs/site.js');assert.ok(!s.includes('demo-api'));
 // Analytics may store only source labels and delivery markers, never contacts.
 assert.deepEqual([...s.matchAll(/localStorage\.setItem\(([^)]+)\)/g)].map(x=>x[1]),['sourceKey,savedSource',"key,'1'","key,'1'"]);
 assert.ok(s.includes("const sourceKey='skparket:metrika:lead_source:'+result.id"));
 assert.ok(s.includes("const key='skparket:metrika:'+goal+':'+result.id"));
 assert.ok(s.includes("import {request,API_ORIGIN} from './api.js'"));
 assert.ok(s.includes('pendingRequestId||=crypto.randomUUID()'));assert.ok(!s.includes('сохранена в этом браузере'));
});
test('public requests omit admin cookies and target isolated gateway',()=>{const s=read('docs/api.js');assert.ok(s.includes("credentials:'omit'"));assert.ok(s.includes('d5dbi82cmvjpt86kth9a.d8epmcec.apigw.yandexcloud.net'))});
test('single consent statement is unchecked by default with consent and privacy links and cookie notice; legacy admin is protected',()=>{const html=read('docs/index.html'),tag=html.match(/<input\b(?=[^>]*\bid="consent")[^>]*>/)[0];assert.ok(!/\bchecked\b/.test(tag));assert.ok(!html.includes('id="consent-disclosure"'));assert.ok(html.includes('Даю <a href="./consent.html"'));assert.ok(!html.includes('Я даю <a href="./consent.html"'));assert.ok(html.includes('в соответствии с <a href="./privacy.html"'));assert.ok(!html.includes('form-privacy'));assert.ok(html.includes('id="cookie-notice"'));assert.ok(html.includes('id="cookie-ok"'));assert.ok(html.includes('id="cookie-decline"'));assert.ok(read('docs/admin.html').includes('apigw.yandexcloud.net/admin'))});
test('build sources match delivered cloud client',()=>{for(const f of ['site.js','api.js'])assert.equal(read('docs/'+f),read('web-cloud/'+f))});
test('published contacts, operator details in footer, and warranty consumer-rights note are present',()=>{const s=read('docs/index.html');assert.ok(s.includes('href="tel:+79117982306"'));assert.ok(s.includes('href="mailto:skparket@bk.ru"'));assert.ok(!s.includes('korolev89@mail.ru'));assert.ok(!s.includes('Телефон и реквизиты ИП добавим'));assert.ok(!s.includes('40802810900000396367'));const footer=s.match(/<footer[^>]*>[\s\S]*?<\/footer>/)[0];assert.ok(footer.includes('ИП Королев Алексей Сергеевич'));assert.ok(footer.includes('ИНН 781699104994'));assert.ok(footer.includes('ОГРНИП 312784731800668'));assert.ok(footer.includes('Межрайонная ИФНС России № 15 по Санкт-Петербургу'));assert.ok(s.includes('Предоставляемая гарантия не ограничивает права заказчика, предусмотренные законодательством Российской Федерации о защите прав потребителей.'))});
test('separate legal documents have operator, processors, and active consent version with working Pages links',()=>{for(const f of ['privacy.html','consent.html']){const s=read('docs/'+f);for(const x of ['skparket-pd-v4','10 декабря 2026 г.','Королев','Алексе','Сергеевич','781699104994','312784731800668','Будапештская','skparket@bk.ru','ООО «Яндекс.Облако»','https://skparket.ru/'])assert.ok(s.includes(x),f+': '+x);assert.ok(!/\[[^\]]+\]/.test(s),f+': unfilled placeholder');assert.ok(!s.includes('корреспондент'));assert.ok(!s.includes('готовится'));assert.ok(!s.includes('Политика конфиденциальности · SK Паркет'));assert.ok(!s.includes('<h1>Политика конфиденциальности</h1>'));assert.ok(!s.includes('href="/privacy"'));assert.ok(!s.includes('href="/consent"'))}const priv=read('docs/privacy.html');assert.ok(priv.includes('href="./consent.html"'));assert.ok(priv.includes('ООО «ЯНДЕКС»'));assert.ok(priv.includes('Реагирование на инциденты с персональными данными'));assert.ok(priv.includes('в течение 24 часов'));assert.ok(priv.includes('В течение 72 часов'));assert.ok(priv.includes('частью 3.1 статьи 21'));assert.ok(priv.includes('https://yandex.ru/legal/metrica_termsofuse/ru/'));assert.ok(priv.includes('https://yandex.ru/legal/confidential/ru/'));assert.ok(read('docs/consent.html').includes('href="./privacy.html"'))});

test('gallery controls overlay the photo stage without nesting buttons',()=>{
 const s=read('docs/index.html'),css=read('docs/preview/style.css');
 assert.match(s,/<div class="stage"><button class="round prev"/);
 assert.ok(css.includes('.stage .round,#lightbox .close{position:absolute'));
 assert.ok(s.includes('class="foot-bottom"'));
});

test('footer reuses the header brand and displays opening hours',()=>{
 const s=read('docs/index.html');assert.equal((s.match(/class="logo"/g)||[]).length,3);
 assert.match(s,/<footer[^>]*>[\s\S]*?class="direct">[\s\S]*?tel:\+79117982306[\s\S]*?Ежедневно с 10:00 до 20:00[\s\S]*?class="logo"/);
});
test('public success acknowledges the lead without showing an internal identifier',()=>{const s=read('docs/site.js');assert.ok(s.includes('Ваша заявка успешно отправлена! Ожидайте звонка мастера в ближайшее рабочее время.'));assert.ok(!s.includes('Заявка сохранена. Номер:'));assert.ok(s.includes("typeof result.id!=='string'"))});

test('new header stays fixed and both legal documents remain accessible',()=>{
 const s=read('docs/index.html');
 assert.ok(read('docs/preview/style.css').includes('.mast{position:fixed'));
 for(const t of ['Политика конфиденциальности','Согласие на обработку персональных данных','политикой конфиденциальности','Политике конфиденциальности'])assert.ok(s.includes('>'+t+'</a>'));
 assert.ok(!s.includes('Цены загружаются из общей базы'));
});
test('admin incoming alert is compact and remains actionable and accessible',()=>{const js=read('cloud-functions/ydb-stage1/function/admin-public/admin.js'),css=read('cloud-functions/ydb-stage1/function/admin-public/admin.css');assert.ok(js.includes('Новые заявки: '));assert.ok(!js.includes('Откройте актуальные заявки. Оповещение останется здесь'));assert.ok(js.includes('Открыть новые заявки'));assert.ok(js.includes('Скрыть оповещение'));assert.ok(css.includes('padding:6px 12px'));assert.ok(css.includes('min-height:44px'))});

test('footer shows operator and registration numbers together',()=>{
 const s=read('docs/index.html');assert.match(s,/ИП Королев Алексей Сергеевич<br><span>ИНН 781699104994<\/span> <span>ОГРНИП 312784731800668/);
});
test('one portfolio grid, selection and lightbox',()=>{
 const html=read('docs/index.html').replace(/<noscript>[\s\S]*?<\/noscript>/g,''),js=read('docs/preview/main.js');
 for(const id of ['grid','lightbox','saved','picks','filters'])assert.equal(html.split('id="'+id+'"').length,2);
 for(const id of ['works-track','real-works-grid','works-count','works-dots','work-detail-copy','work-title'])assert.ok(!html.includes('id="'+id+'"'));
 assert.ok(js.includes('grid.replaceChildren()'));
 assert.ok(js.includes('payload.workNumbers')&&js.includes('payload.workIds'));
});
test('admin supports drafts, visibility, bulk uploads and category ordering',()=>{
 const js=read('cloud-functions/ydb-stage1/function/admin-public/gallery-admin.js');
 for(const text of ['Скрытые','Восстановить','Загрузить подборку','Выбрать файлы','Выбрать папку','file.multiple','uploadPhoto(','size=thumb','ondrop','На позицию','Сохранить черновик','Опубликовать'])assert.ok(js.includes(text),text);
 assert.doesNotMatch(js,/Плитка работ|Карусель/);
});

test('no-JS gallery has one heading for all four finished floors',()=>{
 const works=read('docs/index.html').split('id="works"')[1].split('<noscript>')[1].split('</noscript>')[0];
 assert.equal(read('docs/index.html').split('<h2>Наши работы</h2>').length,2);
 assert.doesNotMatch(works,/Геометрические рисунки|Реальные работы|до \/ после/i);
 assert.equal((works.match(/class="pair photo-pair photo-single"/g)||[]).length,4);
});

test('hero keeps the four benefits and estimate CTA',()=>{
 const html=read('docs/index.html'),facts=html.split('class="wrap benefits">')[1].split('id="works"')[0].replace(/<[^>]*>/g,'');
 for(const term of ['25 лет опыта','Работа по договору','Оплата по этапам','Гарантия 3 года'])assert.ok(facts.includes(term),term);
 assert.ok(html.includes('href="#cost"'));assert.equal(html.split('class="perk"').length,5);
});
