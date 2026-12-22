/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
(function () {
 function $(id) { return document.getElementById(id); }
 function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; e.append(text); return e; }
 var end = 0, tick = 0, rounds = 0, said = 0;
 /* Written by us. One line at a time, by seconds into the ten minutes. */
 var LINES = [[1, 'Okay. Ten minutes. I\'ll keep the time, you just stay here.'], [25, 'You don\'t have to stop wanting it. Wanting isn\'t betting.'], [70, 'Is the card far away? If not, do that now. I\'ll wait.'],
  [130, 'It might be getting louder. That\'s usually what it does before it drops.'], [200, 'Name five things you can see from where you are. Out loud, if nobody\'s around.'], [280, 'Almost halfway. Did you text someone yet? One word is enough.'],
  [370, 'Think about tomorrow morning. Coffee, light, and nothing to hide.'], [460, 'Unclench your jaw. Drop your shoulders. Longer breath out.'], [545, 'One more minute. You did nearly all of this already.']];
 function coach(gone) {
  if (said >= LINES.length || gone < LINES[said][0]) return; while (said + 1 < LINES.length && gone >= LINES[said + 1][0]) said++;
  var box = $('coach'); while (box.children.length > 2) box.firstChild.remove(); Live.say(box, LINES[said++][1], 'us', function () { return document.hidden; });
 }
 function draw() {
  var left = Math.max(0, Math.round((end - Date.now()) / 1000)), t = (600 - left) % 10;
  $('clock').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  $('inout').textContent = t < 4 ? 'In' : 'Out'; $('breath').className = 'breath ' + (t < 4 ? 'in' : 'out');
  if (left) { coach(600 - left); return; }
  clearInterval(tick); tick = 0; rounds++; $('breath').className = 'breath'; $('inout').textContent = '';
  $('go').hidden = false; $('go').textContent = 'Ten more';
  $('after').textContent = 'That was ' + rounds * 10 + ' minutes without a bet. How strong is it now? If it\'s still loud, take ten more and call someone.';
 }
 $('go').addEventListener('click', function () { end = Date.now() + 600000; $('go').hidden = true; $('after').textContent = $('coach').textContent = ''; said = 0; draw(); tick = setInterval(draw, 500); });
 /* Signed in: their own words. Anyone else sees the page as it is. */
 if (window.App) App.api('me/guide').then(function (g) { $('guide').hidden = !g.on; }, function () {});
 if (window.App) App.api('me/book').then(function (b) {
  var p = b.plan;
  (p.reasons || []).forEach(function (r) { $('reasons').append(el('li', '', r)); }); $('mine').hidden = !(p.reasons || []).length;
  (p.instead || []).forEach(function (r) { $('instead').append(el('li', '', r)); }); $('instead').hidden = !(p.instead || []).length;
  if (!$('instead').hidden) $('else-say').textContent = 'You wrote these on a calmer day:';
  (p.people || []).forEach(function (x) { if (x.tel) { var a = el('a', 'btn', 'Call ' + (x.name || x.tel)); a.href = 'tel:' + x.tel.replace(/[^+0-9]/g, ''); $('calls').append(a); } });
 }, function () {});
})();
