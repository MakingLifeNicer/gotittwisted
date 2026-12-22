/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* The order of the twelve weeks for one person, from their first answers and the day their money comes back.
   No server and no AI in here: the same answers always give the same order. Weeks are 1 to 12, as in steps.js. */
window.Route = (function () {
 var T = window.App ? App.T : function (s) { return s; };
 var PLAIN = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], EARLY = 14, LATE = -7;
 /* Blocking comes first, then the plan for an urge. Making it last and the day of the money close it. The rest moves. */
 var RULES = [
  [4, function (a) { return a.debt === 'heavy' ? 8 : a.debt === 'some' ? 4 : 0; }, T('Because of the debts.')],
  [4, function (a) { return has(a.when, 'payday') ? 4 : 0; }, T('Because it pulls hardest when money comes in.')],
  [3, function (a) { return has(a.when, 'chase') ? 5 : 0; }, T('Because you know the "win it back" thought.')],
  [3, function (a) { return has(a.where, 'sports') || has(a.where, 'trading') || has(a.where, 'cards') ? 2 : 0; }, T('Because your game feels like skill.')],
  [5, function (a) { return has(a.when, 'bored') ? 5 : 0; }, T('Because the empty hours are the hard ones.')],
  [6, function (a) { return a.told === 'nobody' ? 4 : 0; }, T('Because you\'re carrying this alone.')],
  [7, function (a) { return has(a.when, 'night') ? 5 : 0; }, T('Because the nights are the hard part.')],
  [8, function (a) { return has(a.when, 'stress') ? 5 : 0; }, T('Because it starts after a bad day.')],
  [9, function (a) { return a.before === 'yes' ? 4 : 0; }, T('Because you\'ve stopped before and it came back.')]];
 function has(l, x) { return !!l && l.indexOf(x) >= 0; }
 function make(a) {
  var score = {}, why = {}, best = {};
  PLAIN.forEach(function (w) { score[w] = 5 - w * .5; });
  RULES.forEach(function (r) { var s = r[1](a); score[r[0]] += s; if (s > (best[r[0]] || 0)) { best[r[0]] = s; why[r[0]] = r[2]; } });
  var middle = PLAIN.slice(2, 10).sort(function (x, y) { return score[y] - score[x] || x - y; });
  return {route: [1, 2].concat(middle, [11, 12]), why: why};
 }
 /* left: days until the money comes back, or null. Two weeks before it, the week about the money goes first. */
 function order(route, left) {
  route = (route || PLAIN).slice(); if (left === null || left > EARLY || left < LATE) return route;
  return [12].concat(route.filter(function (w) { return w !== 12; }));
 }
 /* The next step not done: its number, or 0. waits: only the money week is left, and it's too early for it. */
 function next(steps, route, left) {
  var o = order(route, left);
  for (var i = 0; i < 12; i++) for (var k = 1; k <= 7; k++) { var n = (o[i] - 1) * 7 + k; if (!steps[n]) return o[i] === 12 && left !== null && left > EARLY ? {n: 0, waits: true, then: n} : {n: n, waits: false}; }
  return {n: 0, waits: false};
 }
 return {make: make, order: order, next: next, PLAIN: PLAIN, EARLY: EARLY};
})();
