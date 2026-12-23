// Only the custom-domain production build calls this transform.
// public/ and build:demo retain their noindex policy.
export const canonical = 'https://skparket.ru/';
export const title = 'Укладка штучного паркета в СПб под ключ | SK паркет';
export const description = 'Укладка штучного паркета под ключ в Санкт-Петербурге: подбор, закупка, доставка и финишная обработка. Калькулятор стоимости и бесплатный выезд в пределах КАД.';
export const businessSchema = {
  '@context':'https://schema.org',
  '@graph':[
    {'@type':'Organization','@id':canonical+'#business',name:'SK паркет',url:canonical,telephone:'+79117982306',email:'skparket@bk.ru'},
    {'@type':'Service','@id':canonical+'#service',name:'Укладка штучного паркета под ключ',serviceType:'Укладка штучного паркета',provider:{'@id':canonical+'#business'},areaServed:{'@type':'City',name:'Санкт-Петербург'},url:canonical}
  ]
};
export function productionSeo(html) {
  const head = html.match(/<head>[\s\S]*?<\/head>/i)?.[0];
  if (!head) throw new Error('Missing document head');
  let next = head.replace(/<script\b(?=[^>]*\bid=["']business-schema["'])[^>]*>[\s\S]*?<\/script>\s*/gi, '').replace(/<title>[\s\S]*?<\/title>/i, '<title>'+title+'</title>')
    .replace(/<meta\b(?=[^>]*\bname=["'](?:description|robots|googlebot|yandex)["'])[^>]*>\s*/gi, '')
    .replace(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>\s*/gi, '');
  next = next.replace('</title>', '</title>\n<meta name="description" content="'+description+'">\n<link rel="canonical" href="'+canonical+'">');
  next = next.replace('</head>', '<script id="business-schema" type="application/ld+json">'+JSON.stringify(businessSchema)+'</script>\n</head>');
  return html.replace(head, next);
}

// The approved preview is the source template. Preserve indexable static work
// samples for visitors without JS. Interactive cards always use the live API.
export function productionHome(template,rendered,snapshot){
 const works=rendered.split('id="works"')[1].split('</section>')[0];
 const fallback=works.slice(works.indexOf('<noscript>'),works.lastIndexOf('</script>')+9)
   .replace('<h2>Наши работы</h2>','').replaceAll('<button type="button" class="work-photo-trigger"','<div class="work-photo-trigger"').replaceAll('</button>','</div>');
 if((fallback.match(/data-gallery-id=/g)||[]).length!==4)throw Error('Missing public portfolio samples');
 const rev=snapshot.published.revision;
 const {desktop,mobile}=snapshot.images;
 // Revision 7 predates the redesign. Later publications replace the first pair.
 const wide=rev===7?'./assets/sk-preview/cover.webp':desktop.src;
 const narrow=rev===7?'./assets/sk-preview/phone.webp':mobile.src;
 const home=template.replace(/<!-- \/preview\/ .*?-->\s*/,'')
   .replaceAll('../assets/','./assets/')
   .replace(/(src|href)="([a-z]+\.(?:js|css)(?:\?v=\d+)?)"/g,'$1="./preview/$2"')
   .replaceAll('https://skparket.ru/privacy.html','./privacy.html')
   .replaceAll('https://skparket.ru/consent.html','./consent.html')
   .replace('class="hero"', 'class="hero hero-static" data-hero-revision="'+rev+'" data-desktop="'+desktop.src+'" data-mobile="'+mobile.src+'"')
   .replaceAll('./assets/sk-preview/cover.webp',wide).replaceAll('./assets/sk-preview/phone.webp',narrow)
   .replace('fetchpriority="high"', 'loading="eager" fetchpriority="high"')
   .replace('</head>', '<link rel="preload" as="image" media="(max-width:680px)" href="'+narrow+'">\n<link rel="preload" as="image" media="(width > 680px)" href="'+wide+'">\n</head>')
   .replace('<div id="grid"></div>',()=>'<div id="grid"></div>'+fallback)
   .replace('<div id="calculator"></div>','<div id="calculator"><noscript>Для расчёта включите JavaScript или позвоните <a href="tel:+79117982306">+7 911 798-23-06</a>.</noscript></div>');
 return productionSeo(home);
}
