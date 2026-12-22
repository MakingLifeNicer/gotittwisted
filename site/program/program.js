/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* Shows the twelve weeks from assets/steps.js, in the order the questions gave if they were answered. */
(function () {
 function $(id) { return document.getElementById(id); }
 var box = $('weeks');
 function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; e.append(x || ''); return e; }
 function weeks(order) {
  box.textContent = '';
  order.forEach(function (which, at) {
   var i = which - 1, w = STEPS[i], d = el('details', 'week'), s = el('summary'), ol = el('ol'); s.append(el('span', 'wk', 'Week ' + (at + 1)), el('b', '', w.title));
   ol.start = at * 7 + 1; w.steps.forEach(function (x) { var li = el('li'); li.append(el('b', '', x.t), el('p', '', x.p)); ol.append(li); });
   d.append(s, el('p', 'whyw', w.why), ol); box.append(d);
  });
 }
 weeks(Route.PLAIN);
 $('ask-go').addEventListener('click', function () {
  Ask($('ask-box'), {done: async function (a, ui) {
   try { sessionStorage.setItem('gotit-first', JSON.stringify(a)); } catch (e) {}
   await ui.say('Done. This is your order. The black ones moved because of what you told me.');
   ui.log.append(Ask.list(a.route, a.why)); weeks(a.route); box.firstChild.open = true; $('ask-after').hidden = false;
  }});
 });
})();
