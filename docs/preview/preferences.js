(()=>{
 const banner=document.getElementById('cookie-notice'), key='skparket.analytics.v1';
 const settings=document.getElementById('cookie-settings');
 let enabled=false;
 const read=()=>{try{return localStorage.getItem(key)}catch{return null}};
 function apply(value){
   banner.hidden=value==='yes'||value==='no';
   if(value!=='yes'){
     if(enabled)window.ym(113925373,'destruct');
     enabled=false;
     return;
   }
   if(enabled||location.origin!=='https://skparket.ru'||location.pathname.startsWith('/preview/'))return;
   if(!window.ym){
     const ym=window.ym=function(){(ym.a=ym.a||[]).push(arguments)};
     ym.l=Date.now();
     const script=document.createElement('script');
     script.async=true;script.src='https://mc.yandex.ru/metrika/tag.js?id=113925373';
     document.head.append(script);
   }
   window.ym(113925373,'init',{ssr:true,webvisor:true,clickmap:true,ecommerce:'dataLayer',
     referrer:document.referrer,url:location.href,accurateTrackBounce:true,trackLinks:true});
   enabled=true;
 }
 function choose(value){
   try{localStorage.setItem(key,value)}catch{}
   apply(value);
 }
 window.skGoal=goal=>{
   if(!enabled)return false;
   window.ym(113925373,'reachGoal',goal);
   return true;
 };
 document.getElementById('cookie-ok').onclick=()=>choose('yes');
 document.getElementById('cookie-decline').onclick=()=>choose('no');
 settings.onclick=()=>{banner.hidden=false;document.getElementById('cookie-ok').focus({preventScroll:true})};
 window.addEventListener('storage',e=>{if(e.key===key||e.key===null)apply(read())});
 apply(read());
})();
