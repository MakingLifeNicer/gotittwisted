/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* Text that is typed while you look at it. The whole sentence is always in the page for screen readers, and its room is
   kept free, so nothing jumps. With reduced motion everything is simply there. Works without a server. */
window.Live = (function () {
 var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
 function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) e.append(arguments[i]); return e; }
 function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
 function dots() { var d = el('span', 'dots', el('i'), el('i'), el('i')); d.setAttribute('aria-hidden', 'true'); return d; }

 /* Types text into p. quick() returning true finishes it at once. */
 function type(p, text, quick) {
  p.textContent = '';
  if (still) { p.textContent = text; return Promise.resolve(); }
  var on = el('span', 'caret'), rest = el('span', 'rest', text), seen = el('span', '', on, rest), n = 0, all = Array.from(text), step = Math.max(1, Math.ceil(all.length / 90));
  seen.setAttribute('aria-hidden', 'true'); p.append(el('span', 'sr', text), seen);
  return new Promise(function (ok) {
   (function next() {
    n = quick && quick() ? all.length : Math.min(all.length, n + step); on.textContent = all.slice(0, n).join(''); rest.textContent = all.slice(n).join('');
    if (n >= all.length) { p.textContent = text; ok(); } else setTimeout(next, /[.?!,]/.test(all[n - 1]) ? 110 : 20);
   })();
  });
 }
 /* One bubble: three dots for a moment, then the words. */
 async function say(box, text, who, quick) {
  var p = el('p', who || 'us'); box.append(p);
  if (who === 'me' || still) { p.textContent = text; return p; }
  p.append(dots(), el('span', 'sr', text)); if (!(quick && quick())) await wait(Math.min(900, 260 + text.length * 7));
  await type(p, text, quick); return p;
 }
 /* A conversation that is already in the page: it plays once, when it comes into view. */
 function play(box) {
  var lines = Array.from(box.children); if (still || !lines.length || !('IntersectionObserver' in window)) return;
  var texts = lines.map(function (p) { return p.textContent; }), hurry = false; lines.forEach(function (p) { p.classList.add('soon'); });
  box.addEventListener('click', function () { hurry = true; });
  var o = new IntersectionObserver(async function (seen) {
   if (!seen[0].isIntersecting) return; o.disconnect();
   for (var i = 0; i < lines.length; i++) {
    lines[i].classList.remove('soon');
    if (lines[i].classList.contains('me')) { if (!hurry) await wait(420); continue; }
    if (!hurry) { lines[i].style.minHeight = lines[i].offsetHeight + 'px'; lines[i].style.width = lines[i].offsetWidth + 1 + 'px'; }
    await type(lines[i], texts[i], function () { return hurry; }); lines[i].style.minHeight = lines[i].style.width = ''; if (!hurry) await wait(320);
   }
  }, {threshold: .35}); o.observe(box);
 }
 /* An answer that is still being written somewhere else. An empty line starts a new bubble. */
 function stream(box, moved) {
  var got = '', shown = 0, over = false, p = null, finish, done = new Promise(function (ok) { finish = ok; }), tick = null;
  var first = el('p', 'us', dots()); first.setAttribute('aria-hidden', 'true'); box.append(first);
  function pump() {
   var left = got.length - shown;
   if (!left) { if (over) { clearInterval(tick); tick = null; if (p) p.classList.remove('caret'); finish(got); } return; }
   if (first) { first.remove(); first = null; }
   var take = still ? left : Math.max(1, Math.ceil(left / 28)), bit = got.slice(shown, shown + take); shown += take;
   bit.split(/(\n\s*\n)/).forEach(function (x) {
    if (/^\n\s*\n$/.test(x)) { if (p) p.classList.remove('caret'); p = null; return; }
    if (!p) { x = x.replace(/^\s+/, ''); if (!x) return; p = el('p', 'us caret'); p.setAttribute('aria-hidden', 'true'); box.append(p); }
    p.append(x);
   });
   if (moved) moved();
  }
  tick = setInterval(pump, 26);
  return {push: function (t) { got += t; }, end: function () { over = true; if (first && !got) { first.remove(); first = null; } return done; }};
 }
 document.querySelectorAll('[data-live]').forEach(play);
 return {still: still, type: type, say: say, play: play, stream: stream, el: el, wait: wait};
})();
