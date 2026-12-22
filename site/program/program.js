/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* Shows the twelve weeks from assets/steps.js. */
(function () {
 var box = document.getElementById('weeks');
 function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; e.append(x || ''); return e; }
 STEPS.forEach(function (w, i) {
  var d = el('details', 'week'), s = el('summary'), ol = el('ol'); s.append(el('span', 'wk', 'Week ' + (i + 1)), el('b', '', w.title));
  ol.start = i * 7 + 1; w.steps.forEach(function (x) { var li = el('li'); li.append(el('b', '', x.t), el('p', '', x.p)); ol.append(li); });
  d.append(s, el('p', 'whyw', w.why), ol); box.append(d);
 });
})();
