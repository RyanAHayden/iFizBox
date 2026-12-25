// B727: scrolls the page's real package list steadily; __scroll2() -> per frame "rows with an icon url / rows on screen".
window.__scroll2=async()=>{
  const sc=[...document.querySelectorAll('.pkg-row')][0]?.closest('.page-body,.body,.scroller,[style*="overflow"]');
  let el=document.querySelector('.pkg-row'); while(el&&!(el.scrollHeight>el.clientHeight+50&&/auto|scroll/.test(getComputedStyle(el).overflowY)))el=el.parentElement;
  if(!el)return 'no scroller';
  const frame=()=>new Promise((r)=>requestAnimationFrame(r));const out=[];
  for(let s=1;s<=60;s++){el.scrollTop=s*120;await frame();
    if(s>40){const vis=[...document.querySelectorAll('.pkg-row')].filter((r)=>{const q=r.getBoundingClientRect();return q.bottom>0&&q.top<innerHeight});
      out.push(vis.filter((r)=>r.querySelector('img[data-url]')).length+'/'+vis.length);}}
  return out.join(' ');
};'ok'
