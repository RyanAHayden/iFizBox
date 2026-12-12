// T160: draws a package list whose one row's icon comes from /fxicon/ (open.mjs: /iconsoff, /iconson), as __draw(); __st() reports the icon.
//   node tools/smoke/open.mjs '#/search' --mode sideload --eval-file tools/smoke/icons-retry.js --eval "fetch('/iconsoff')" --eval '__draw()' --wait 1500 --eval '__st()' --eval "fetch('/iconson')" --eval "window.dispatchEvent(new Event('online'))" --eval '__draw()' --wait 1500 --eval '__st()'
(async()=>{
const b=await import('./screens/browse.js');
const host=document.createElement('div');host.id='t160';host.style.cssText='position:fixed;inset:60px 0 0 0;background:#fff;z-index:99999;overflow:auto';
document.body.append(host);
const rows=[{id:'com.neo.zebrafish',name:'Zebrafish',version:'1.0',desc:'x',icon:location.origin+'/fxicon/zebrafish.png',kind:'ipa'}];
window.__draw=()=>{host.textContent='';const body=document.createElement('div');body.style.cssText='height:600px;position:relative';host.append(body);const l=b.packageList(body,{tab:'search',path:[]},rows,{letters:false});if(!l.el.isConnected)body.append(l.el);window.__l=l;};
window.__st=()=>{const i=document.querySelector('#t160 .pkg-row img.pkg-icon,#t160 .pkg-row .pkg-art img');return JSON.stringify({rows:document.querySelectorAll('#t160 .pkg-row').length,img:i?{src:!!i.getAttribute('src'),w:i.naturalWidth}:null,own:!!document.querySelector('#t160 .art.own, #t160 .own')})};
return 'ok'})()
