// Шаблон главной страницы находится в docs/preview/index.html. Сборка добавляет SEO-разметку
// и четыре работы для просмотра без JavaScript. Следующая публикация фона в админке
// заменит обе версии фотографии первого слайда из ревизии 7.
import './build-hero-preview.mjs';
import {renderPublic} from './render-public.mjs';
import {productionHome} from './seo.mjs';
import {renderHero} from './render-hero.mjs';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,cpSync} from 'node:fs';
const root=new URL('../',import.meta.url),dir=new URL('docs/',root),pub=new URL('public/',root),src=new URL('web-cloud/',root);mkdirSync(dir,{recursive:true});
if(readFileSync(new URL('CNAME',dir),'utf8').trim()!=='skparket.ru')throw new Error('Production SEO build requires the skparket.ru custom domain');
let html=readFileSync(new URL('index.html',pub),'utf8');
html=html.replaceAll('href="/privacy"','href="./privacy.html"').replaceAll('href="/consent"','href="./consent.html"').replaceAll('src="/site.js"','src="./site.js?v=legal-1"');
writeFileSync(new URL('index.html',dir),productionHome(readFileSync(new URL("preview/index.html",dir),"utf8"),renderHero(renderPublic(html)),JSON.parse(readFileSync(new URL("content/hero.json",pub),"utf8"))));
for(const f of ['favicon.svg','favicon.ico'])copyFileSync(new URL(f,pub),new URL(f,dir));
for(const f of ['robots.txt','sitemap.xml'])copyFileSync(new URL(f,src),new URL(f,dir));
copyFileSync(new URL('limestone.css',pub),new URL('limestone.css',dir));mkdirSync(new URL('assets/',dir),{recursive:true});copyFileSync(new URL('assets/hero-parquet.svg',pub),new URL('assets/hero-parquet.svg',dir));
cpSync(new URL('assets/seo/',pub),new URL('assets/seo/',dir),{recursive:true});
cpSync(new URL('assets/hero/',pub),new URL('assets/hero/',dir),{recursive:true});
for(const f of ['hero-desktop.webp','hero-mobile.webp'])copyFileSync(new URL('assets/'+f,pub),new URL('assets/'+f,dir));
for(const f of ['hero.js','hero-display.js'])copyFileSync(new URL(f,pub),new URL(f,dir));
for(const f of ['portfolio.css','portfolio.js','site.js','api.js','image-manifest.js'])copyFileSync(new URL(f,src),new URL(f,dir));
for(const f of ['engine.js','privacy.html','consent.html']){let s=readFileSync(new URL(f,pub),'utf8').replaceAll('href="/privacy"','href="./privacy.html"').replaceAll('href="/consent"','href="./consent.html"');writeFileSync(new URL(f,dir),s)}
const admin='https://d5dbi82cmvjpt86kth9a.d8epmcec.apigw.yandexcloud.net/admin';
writeFileSync(new URL('admin.html',dir),`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta http-equiv="refresh" content="0;url=${admin}"><title>Защищённая админка SK Паркет</title><p>Админка работает по отдельному защищённому адресу.</p><p><a href="${admin}">Перейти в админку</a></p></html>`);
writeFileSync(new URL('.nojekyll',dir),'');console.log('Cloud-connected Pages site built; intake policy is controlled by server configuration.');

copyFileSync(new URL('hero-display.js',pub),new URL('cloud-functions/ydb-stage1/function/admin-public/hero-display.js',root));
