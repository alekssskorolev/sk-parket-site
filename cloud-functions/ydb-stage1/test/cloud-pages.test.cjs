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
test('single consent statement is unchecked by default with consent and privacy links and cookie notice; legacy admin is protected',()=>{const html=read('docs/index.html'),tag=html.match(/<input\b(?=[^>]*\bid="consent")[^>]*>/)[0];assert.ok(!/\bchecked\b/.test(tag));assert.ok(!html.includes('id="consent-disclosure"'));assert.ok(html.includes('Даю <a href="./consent.html"'));assert.ok(!html.includes('Я даю <a href="./consent.html"'));assert.ok(html.includes('в соответствии с <a class="privacy-link" href="./privacy.html"'));assert.ok(!html.includes('form-privacy'));assert.ok(html.includes('id="cookie-notice"'));assert.ok(html.includes('id="cookie-ok"'));assert.ok(read('docs/admin.html').includes('apigw.yandexcloud.net/admin'))});
test('build sources match delivered cloud client',()=>{for(const f of ['site.js','api.js'])assert.equal(read('docs/'+f),read('web-cloud/'+f))});
test('published contacts, operator details in footer, and warranty consumer-rights note are present',()=>{const s=read('docs/index.html');assert.ok(s.includes('href="tel:+79117982306"'));assert.ok(s.includes('href="mailto:skparket@bk.ru"'));assert.ok(!s.includes('korolev89@mail.ru'));assert.ok(!s.includes('Телефон и реквизиты ИП добавим'));assert.ok(!s.includes('40802810900000396367'));const footer=s.match(/<footer>[\s\S]*?<\/footer>/)[0];assert.ok(footer.includes('ИП Королев Алексей Сергеевич'));assert.ok(footer.includes('ИНН 781699104994'));assert.ok(footer.includes('ОГРНИП 312784731800668'));assert.ok(footer.includes('Межрайонная ИФНС России № 15 по Санкт-Петербургу'));assert.ok(s.includes('Предоставляемая гарантия не ограничивает права заказчика, предусмотренные законодательством Российской Федерации о защите прав потребителей.'))});
test('separate legal documents have operator, processors, and active consent version with working Pages links',()=>{for(const f of ['privacy.html','consent.html']){const s=read('docs/'+f);for(const x of ['skparket-pd-v4','10 декабря 2026 г.','Королев','Алексе','Сергеевич','781699104994','312784731800668','Будапештская','skparket@bk.ru','ООО «Яндекс.Облако»','https://skparket.ru/'])assert.ok(s.includes(x),f+': '+x);assert.ok(!/\[[^\]]+\]/.test(s),f+': unfilled placeholder');assert.ok(!s.includes('корреспондент'));assert.ok(!s.includes('готовится'));assert.ok(!s.includes('Политика конфиденциальности · SK Паркет'));assert.ok(!s.includes('<h1>Политика конфиденциальности</h1>'));assert.ok(!s.includes('href="/privacy"'));assert.ok(!s.includes('href="/consent"'))}const priv=read('docs/privacy.html');assert.ok(priv.includes('href="./consent.html"'));assert.ok(priv.includes('ООО «ЯНДЕКС»'));assert.ok(priv.includes('Реагирование на инциденты с персональными данными'));assert.ok(priv.includes('в течение 24 часов'));assert.ok(priv.includes('В течение 72 часов'));assert.ok(priv.includes('частью 3.1 статьи 21'));assert.ok(priv.includes('https://yandex.ru/legal/metrica_termsofuse/ru/'));assert.ok(priv.includes('https://yandex.ru/legal/confidential/ru/'));assert.ok(read('docs/consent.html').includes('href="./privacy.html"'))});

test('gallery controls overlay photo stage without nesting buttons',()=>{const s=read('docs/index.html');assert.ok(s.includes('class="pf-stage"'));assert.ok(read('docs/portfolio.css').includes('#portfolio .pf-arrow{position:absolute'));assert.ok(s.includes('footer-grid'));assert.ok(s.includes('header-phone .callback-icon{display:none}'))});

test('footer reuses header brand and hours are shown under callable phone',()=>{const s=read('docs/index.html');assert.ok(s.includes('class="brand footer-brand"'));assert.equal((s.match(/class="brand-logo"/g)||[]).length,2);assert.ok(s.includes('Пн–Вс · 10:00–20:00'));assert.ok(s.includes('"top copyright consent"'))});
test('public success acknowledges the lead without showing an internal identifier',()=>{const s=read('docs/site.js');assert.ok(s.includes('Ваша заявка успешно отправлена! Ожидайте звонка мастера в ближайшее рабочее время.'));assert.ok(!s.includes('Заявка сохранена. Номер:'));assert.ok(s.includes("typeof result.id!=='string'"))});

test('header contact blocks align, legal labels are clear and technical public banner is hidden',()=>{const s=read('docs/index.html'),js=read('docs/site.js');assert.ok(s.includes('.header .phone-contact{margin-top:0}'));assert.ok(s.includes('>политикой конфиденциальности</a>'));assert.ok(s.includes('>политике обработки персональных данных</a>'));assert.ok(s.includes('>Политика обработки персональных данных</a>'));assert.ok(s.includes('>Согласие на обработку персональных данных</a>'));assert.ok(s.includes('class="footer-copyright"'));assert.ok(js.includes("$('launch-notice').hidden=true"));assert.ok(!js.includes('Цены загружаются из общей базы'))});
test('admin incoming alert is compact and remains actionable and accessible',()=>{const js=read('cloud-functions/ydb-stage1/function/admin-public/admin.js'),css=read('cloud-functions/ydb-stage1/function/admin-public/admin.css');assert.ok(js.includes('Новые заявки: '));assert.ok(!js.includes('Откройте актуальные заявки. Оповещение останется здесь'));assert.ok(js.includes('Открыть новые заявки'));assert.ok(js.includes('Скрыть оповещение'));assert.ok(css.includes('padding:6px 12px'));assert.ok(css.includes('min-height:44px'))});

test('desktop footer operator and copyright each occupy one aligned line',()=>{const s=read('docs/index.html');assert.ok(s.includes('grid-template-columns:minmax(0,1fr) max-content minmax(0,1fr)'));assert.ok(s.includes('footer .footer-operator>span,footer .footer-copyright>span{display:inline}'));assert.ok(s.includes('min-height:44px;gap:8px;white-space:nowrap'))});
test('portfolio uses one stage, one thumbnail rail and one lightbox',()=>{
 const html=read('docs/index.html').replace(/<noscript>[\s\S]*?<\/noscript>/g,''),js=read('docs/site.js');
 for(const id of ['pf-open','pf-rail','work-dialog','pf-consult'])assert.equal(html.split('id="'+id+'"').length,2);
 for(const id of ['works-track','real-works-grid','works-count','works-dots','work-detail-copy','work-title'])assert.ok(!html.includes('id="'+id+'"'));
 assert.ok(js.includes('replaceChildren(image)'));
 assert.ok(html.includes('justify-items:center;text-align:center;row-gap:8px'));
});
test('admin supports drafts, visibility, bulk uploads and category ordering',()=>{
 const js=read('cloud-functions/ydb-stage1/function/admin-public/gallery-admin.js');
 for(const text of ['Скрытые','Восстановить','Загрузить подборку','Выбрать файлы','Выбрать папку','file.multiple','uploadPhoto(','size=thumb','ondrop','На позицию','Сохранить черновик','Опубликовать'])assert.ok(js.includes(text),text);
 assert.doesNotMatch(js,/Плитка работ|Карусель/);
});

test('no-JS gallery has one heading for all four finished floors',()=>{
 const works=read('docs/index.html').split('id="works"')[1].split('<noscript>')[1].split('</noscript>')[0];
 assert.ok(works.startsWith('<h2>Наши работы</h2>'));
 assert.doesNotMatch(works,/Геометрические рисунки|Реальные работы|до \/ после/i);
 assert.equal((works.match(/class="pair photo-pair photo-single"/g)||[]).length,4);
});

test('approved hero keeps the four original benefits and existing work CTA',()=>{const html=read('docs/index.html'),facts=html.match(/<ul class="facts">([\s\S]*?)<\/ul>/)[1];assert.deepEqual([...facts.matchAll(/<li>(.*?)<\/li>/g)].map(x=>x[1]),['Опыт 25 лет','Работаем по договору','Оплата по этапам','Гарантия 3 года']);assert.ok(html.includes('>Получить консультацию</button>'));assert.ok(!html.includes('>Обсудить укладку</button>'));assert.ok(read('docs/limestone.css').includes('.hero .facts{display:flex;'));assert.ok(read('docs/limestone.css').includes('.hero .facts{grid-template-columns:1fr 1fr;'))});
