(()=>{const r=document.querySelector('.page.is-top .pkg-row[data-id="com.stik.stikdebug"]');const b=r.getBoundingClientRect();
r.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:b.x+100,clientY:b.y+20,pointerId:1,pointerType:'touch',isPrimary:true}));return 'down'})()
