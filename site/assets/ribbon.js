/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* The ribbon: a strip with a lie printed on one side (pink) and the truth on the other (black).
   Any element with data-lie gets one. The words stay real text in the page; the drawing sits on top.
   It ends straight and still. Run a pointer or a finger over it and that spot turns back to the lie.
   data-pull="scroll" ties the pull to scrolling; anything else pulls once, when it comes into view. */
(function(){
 var L=window.LETTERS,els=[].slice.call(document.querySelectorAll('[data-lie]'));
 if(!L||!els.length||!window.Path2D||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 var PINK='#ff6fae',INK='#0b0b0d',PI=Math.PI,all=[],raf=0;
 /* Set a line of words to fill the strip: the letters get wider, not taller, until they fit. */
 function print(c,W,H,D,words,bg,fg){
  c.width=Math.max(1,Math.round(W*D));c.height=Math.max(1,Math.round(H*D));
  var x=c.getContext('2d'),t=words.toUpperCase().replace(/[’]/g,"'"),slim=0,wide=0,sc=H*.76/L.cap,pad=Math.max(10,H*.13),k,w,px,i;
  x.fillStyle=bg;x.fillRect(0,0,c.width,c.height);
  function each(f){for(i=0;i<t.length;i++){var g=t[i]===' '?[L.space[0],L.space[1],[]]:L.g[t[i]];if(g)f(g)}}
  each(function(g){slim+=g[0];wide+=g[1]});
  k=((W-2*pad)/sc-slim)/(wide-slim);if(k<0){sc=(W-2*pad)/slim;k=0}k=Math.min(k,1.5);
  w=(slim+(wide-slim)*k)*sc;px=(W-w)/2;var base=(H+L.cap*sc)/2,p=new Path2D();
  each(function(g){g[2].forEach(function(o){var q=[],n,m=o.length/5;
    function at(j){j=(j%m)*5;return[px+(o[j]+(o[j+2]-o[j])*k)*sc,base-(o[j+1]+(o[j+3]-o[j+1])*k)*sc,o[j+4]]}
    var a=at(0);p.moveTo(a[0],a[1]);
    for(n=1;n<=m;n++){a=at(n);if(!a[2]){q.push(a);continue}
     if(q.length===2){p.quadraticCurveTo(q[0][0],q[0][1],(q[0][0]+q[1][0])/2,(q[0][1]+q[1][1])/2);p.quadraticCurveTo(q[1][0],q[1][1],a[0],a[1])}else p.lineTo(a[0],a[1]);q=[]}
    p.closePath()});px+=(g[0]+(g[1]-g[0])*k)*sc});
  x.setTransform(D,0,0,D,0,0);x.fillStyle=fg;x.fill(p);
 }
 function ease(u){u=u<0?0:u>1?1:u;return u*u*(3-2*u)}
 function Ribbon(el,i){
  var r=this;r.el=el;r.i=i;r.lie=el.getAttribute('data-lie');r.truth=el.getAttribute('data-truth')||el.textContent.trim();
  r.scroll=el.getAttribute('data-pull')==='scroll';r.turns=+el.getAttribute('data-turns')||3;r.back=el.hasAttribute('data-back');
  r.p=0;r.t0=0;r.amp=0;r.want=0;r.x=0;r.tx=0;r.seen=false;r.dirty=true;
  r.a=document.createElement('canvas');r.b=document.createElement('canvas');r.c=el.appendChild(document.createElement('canvas'));
  r.c.setAttribute('aria-hidden','true');el.classList.add('on');
  function move(e){var b=el.getBoundingClientRect();r.tx=e.clientX-b.left;if(!r.want&&r.amp<.05)r.x=r.tx;r.want=1;wake()}
  function leave(){r.want=0;wake()}
  el.addEventListener('pointermove',move);el.addEventListener('pointerdown',move);
  el.addEventListener('pointerleave',leave);el.addEventListener('pointercancel',leave);
  el.addEventListener('pointerup',function(e){if(e.pointerType!=='mouse')setTimeout(leave,900)});
 }
 Ribbon.prototype.size=function(){
  var r=this,b=r.el.getBoundingClientRect(),D=Math.min(2,window.devicePixelRatio||1);
  if(r.W===b.width&&r.H===b.height&&r.D===D)return;
  r.W=b.width;r.H=b.height;r.D=D;r.c.width=Math.round(r.W*D);r.c.height=Math.round(r.H*D);
  print(r.a,r.W,r.H,D,r.truth,INK,'#fff');print(r.b,r.W,r.H,D,r.lie,PINK,INK);r.dirty=true;
 };
 Ribbon.prototype.draw=function(){
  var r=this,W=r.c.width,H=r.c.height,x=r.c.getContext('2d'),D=r.D,zone=Math.min(W*.62,1150*D),far=W+zone,f=ease(r.p)*far-zone,step=Math.max(2,Math.round(2.6*D)),s=Math.min(W*.13,150*D),h=r.x*D;
  x.clearRect(0,0,W,H);
  if(r.p>=1&&r.amp<.004){x.drawImage(r.a,0,0);return}
  if(r.p<=0&&r.amp<.004){x.drawImage(r.b,0,0);return}
  for(var i=0;i<W;i+=step){
   var u=r.back?W-i:i,a=PI*r.turns*ease((u-f)/zone),d=(i-h)/s;
   a+=r.amp*PI*Math.exp(-d*d*d*d);
   var c=Math.cos(a),k=Math.abs(c),hh=H*k,w=Math.min(step,W-i);if(hh<1)hh=1;
   var y=(H-hh)/2+Math.sin(a)*H*.05*k;
   x.drawImage(c>0?r.a:r.b,i,0,w,H,i,y,w,hh);
   if(k<.985){x.fillStyle=c>0?'rgba(255,255,255,'+(.3*(1-k)*(Math.sin(a)>0?1:.35)).toFixed(3)+')':'rgba(120,0,60,'+(.5*(1-k)*(Math.sin(a)>0?.5:1)).toFixed(3)+')';x.fillRect(i,y,w,hh)}
  }
 };
 Ribbon.prototype.tick=function(t){
  var r=this,b=r.el.getBoundingClientRect(),V=innerHeight,on=b.bottom>-60&&b.top<V+60,busy=false,q;
  if(!on)return false;
  if(r.scroll){q=(V*.93-b.top)/(V*.5);q=q<0?0:q>1?1:q;if(Math.abs(q-r.p)>.0008){r.p+=(q-r.p)*.22;if(Math.abs(q-r.p)<.002)r.p=q;r.dirty=true;busy=true}}
  else if(r.p<1){if(!r.t0)r.t0=t+650+r.i*170;q=Math.max(0,(t-r.t0)/2300);r.p=q>1?1:q;r.dirty=true;busy=true}
  if(Math.abs(r.want-r.amp)>.004||(r.want&&Math.abs(r.tx-r.x)>.5)){r.amp+=(r.want-r.amp)*.13;r.x+=(r.tx-r.x)*.2;if(!r.want&&r.amp<.004)r.amp=0;r.dirty=true;busy=true}
  if(r.dirty){r.draw();r.dirty=false}
  return busy;
 };
 function loop(t){raf=0;var busy=false;all.forEach(function(r){if(r.tick(t))busy=true});if(busy)wake()}
 function wake(){if(!raf)raf=requestAnimationFrame(loop)}
 function fit(){all.forEach(function(r){r.size()});wake()}
 els.forEach(function(e,i){all.push(new Ribbon(e,i))});
 addEventListener('scroll',wake,{passive:true});addEventListener('resize',fit);
 document.addEventListener('visibilitychange',function(){if(!document.hidden)wake()});
 fit();
 window.RIBBON={strips:all};
})();
