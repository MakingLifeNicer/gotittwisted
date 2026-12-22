/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* The first questions, asked like a conversation. Written by us, not by an AI, and they work without an account:
   nothing leaves the page here. done(answers) gets what the person said. Needs live.js and route.js. */
window.Ask = function (box, opts) {
 var L = window.App && App.L, el = Live.el, a = {where: [], when: []}, at = 0, stopped = false, touched = false; /* touched: never move the page before they've answered something */
 var T = window.App ? App.T : function (s, v) { return v ? s.replace(/\{(\w+)\}/g, function (_, k) { return v[k]; }) : s; };
 var digits = window.App ? App.digits : function (s) { return s; };
 var log = el('div', 'talk'), bar = el('div', 'askbar', el('i')); log.setAttribute('role', 'log'); bar.setAttribute('aria-hidden', 'true');
 box.textContent = ''; box.append(bar, log);
 function iso(back) { var d = new Date(); d.setDate(d.getDate() - back); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
 function link(href, text) { var x = el('a', '', text); x.href = href; return x; }
 async function us() { for (var i = 0; i < arguments.length; i++) if (arguments[i]) { var p = await Live.say(log, arguments[i], 'us'); near(p); await Live.wait(Live.still ? 0 : 160); } }
 function near(x) { if (touched && x.getBoundingClientRect().bottom > innerHeight - 20) x.scrollIntoView({block: 'end', behavior: Live.still ? 'auto' : 'smooth'}); }
 /* Shows the answers to pick from and waits. many: several, then Done. */
 function pick(list, many) {
  return new Promise(function (ok) {
   var row = el('div', 'chips'), on = [], go; row.setAttribute('role', 'group');
   list.forEach(function (o) {
    var b = el('button', 'chip pop', o[1]); b.type = 'button'; row.append(b); if (many) b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () {
     if (!many) return end([o]);
     var i = on.indexOf(o); if (i < 0) on.push(o); else on.splice(i, 1); b.setAttribute('aria-pressed', i < 0 ? 'true' : 'false'); go.disabled = !on.length;
    });
   });
   if (many) { go = el('button', 'chip go', T('That\'s it')); go.type = 'button'; go.disabled = true; go.addEventListener('click', function () { end(on); }); row.append(go); }
   log.append(row); near(row);
   function end(l) { row.remove(); mine(l.map(function (o) { return o[1]; }).join(', ')); ok(many ? l.map(function (o) { return o[0]; }) : l[0][0]); }
  });
 }
 function mine(text) { touched = true; var p = el('p', 'me', text); log.append(p); near(p); p.tabIndex = -1; p.focus({preventScroll: true}); p.style.outline = 'none'; }
 /* A field to type in. read() gives [value, what to show], or throws a sentence. */
 function write(fields, label, read, skip) {
  return new Promise(function (ok) {
   var f = el('form', 'asktext'), msg = el('p', 'small'); msg.setAttribute('role', 'status'); fields.forEach(function (x) { f.append(x); });
   var b = el('button', 'chip go', label); f.append(b); if (skip) { var s = el('button', 'chip', skip); s.type = 'button'; s.addEventListener('click', function () { f.remove(); mine(skip); ok(null); }); f.append(s); }
   f.append(msg); log.append(f); near(f);
   f.addEventListener('submit', function (e) { e.preventDefault(); try { var v = read(); f.remove(); mine(v[1]); ok(v[0]); } catch (x) { msg.textContent = x.text || String(x); } });
  });
 }
 function input(type, name, max) { var i = el('input'); i.type = type; i.setAttribute('aria-label', name); i.placeholder = name; i.autocomplete = 'off'; if (max) i.maxLength = max; return i; }

 var QS = [
  async function () {
   await us(T('Hey. Good that you\'re here.'), T('A few quick questions, about two minutes. Then you get your own twelve weeks.'), T('What do you mostly play? Pick all that fit.'));
   a.where = await pick([['casino', T('Online casino, slots')], ['sports', T('Sports betting')], ['shop', T('Betting shops or a real casino')], ['trading', T('Trading or crypto')], ['cards', T('Poker or cards')], ['lottery', T('Lottery, scratch cards')]], true);
   await us(a.where.indexOf('casino') >= 0 ? T('Those are built to keep you pressing. It\'s not a weakness in you, it\'s the design.') : a.where.indexOf('trading') >= 0 ? T('That one hides well. It looks like work.') : a.where.indexOf('sports') >= 0 ? T('That one feels like knowing something. That\'s the hook.') : T('Okay.'));
  },
  async function () {
   await us(T('When does it pull the hardest?'));
   a.when = await pick([['night', T('Late at night')], ['payday', T('When money comes in')], ['bored', T('When I\'m bored or alone')], ['stress', T('After a bad day')], ['chase', T('After losing, to win it back')], ['friends', T('Around friends or matches')]], true);
   await us(T('Good. Knowing the hour is half of getting past it.'));
  },
  async function () {
   await us(T('When was your last bet?'));
   var v = await pick([[0, T('Today')], [1, T('Yesterday')], ['day', T('Another day')]]);
   if (v === 'day') { var i = input('date', T('The day of your last bet')); i.max = iso(0); i.min = '2000-01-01'; a.house = await write([i], T('That day'), function () { if (!i.value || i.value > iso(0) || i.value < i.min) throw T('Pick today or a day before it.'); return [i.value, new Date(i.value + 'T12:00').toLocaleDateString(window.App ? App.locale : 'en-GB', {day: 'numeric', month: 'long', year: 'numeric'})]; }); }
   else a.house = iso(v);
   await us(v === 0 ? T('Then today is the last one so far. We count from here.') : v === 1 ? T('Then you\'re already on day one.') : T('Those days count. You keep them.'));
  },
  async function () {
   await us(T('What does a usual week cost you? A guess is fine. It\'s only to show you what you keep.'));
   var n = input('text', T('Amount'), 12), c = input('text', T('Currency, like EUR'), 8); n.inputMode = 'decimal'; c.className = 'cur';
   var v = await write([n, c], T('About that'), function () {
    var typed = digits(n.value).trim(), x = typed.replace(',', '.'); if (!/^\d+(\.\d+)?$/.test(x) || /[.,]\d{3}$/.test(typed)) throw T('Type the amount with digits only, like 1250 or 12.50.');
    return [{weekly: Math.min(1e7, Number(x)), money: c.value.trim()}, typed + ' ' + c.value.trim()];
   }, T('I\'d rather not say'));
   if (v) { a.weekly = v.weekly; a.money = v.money; await us(v.weekly ? T('That\'s about {x} a year. It has better places to be.', {x: Math.round(v.weekly * 52).toLocaleString(window.App ? App.locale : 'en-GB') + (v.money ? ' ' + v.money : '')}) : T('Okay.')); } else await us(T('Fine. You can add it later, or never.'));
  },
  async function () {
   await us(T('Any debts from it?'));
   a.debt = await pick([['no', T('No')], ['some', T('Some')], ['heavy', T('More than I can handle')]]);
   await us(a.debt === 'heavy' ? T('Thanks for saying it. The money week moves up. There is free debt help in many countries, and they have seen worse.') : a.debt === 'some' ? T('Then we\'ll put them on paper early. They\'re smaller on paper than at night.') : T('Good. Let\'s keep it that way.'));
  },
  async function () {
   await us(T('Who knows about it?'));
   a.told = await pick([['nobody', T('Nobody')], ['one', T('One person')], ['most', T('The people close to me')]]);
   await us(a.told === 'nobody' ? T('Now it\'s a little less nobody.') : T('That\'s worth more than any app.'));
  },
  async function () {
   await us(T('Have you stopped before?'));
   a.before = await pick([['no', T('This is the first time')], ['yes', T('Yes, and went back')]]);
   await us(a.before === 'yes' ? T('Then you already know what pulls you back. We\'ll use that.') : T('Okay. First time, one day at a time.'));
  },
  async function () {
   await us(T('This one isn\'t saved. Does it ever get so dark that you think about hurting yourself?'));
   var v = await pick([['no', T('No')], ['some', T('Sometimes')], ['now', T('Right now')]]);
   if (v === 'no') { await us(T('Good. If that ever changes, there\'s a free line in every part of the world.')); return; }
   await us(v === 'now' ? T('Then this can wait. Please call your emergency number, or a crisis line, now. If someone is near, tell them.') : T('Thank you for telling me straight. Please keep this number close, and tell one person who is good to you.'));
   var row = el('div', 'chips l', link('https://findahelpline.com/' + (L && L.helpline ? L.helpline : ''), T('Find a free crisis line'))); row.firstChild.className = 'chip hot'; log.append(row); near(row);
   if (v === 'now') await pick([[1, T('I\'m okay to go on')]]);
  },
  async function () {
   await us(T('Last one. Why do you want this to stop? One true sentence is enough.'));
   var t = input('text', T('I want to sleep at night'), 200); t.setAttribute('aria-label', T('Why I want it to stop'));
   a.reason = await write([t], T('That\'s why'), function () { if (!t.value.trim()) throw T('Write a few words, or skip it.'); return [t.value.trim(), t.value.trim()]; }, T('Skip'));
   await us(a.reason ? T('Keep that one. We\'ll show it to you when it gets loud.') : T('Fine. It can come later.'));
  }];
 (async function () {
  for (at = 0; at < QS.length; at++) { bar.firstChild.style.width = at / QS.length * 100 + '%'; await QS[at](); if (stopped) return; }
  bar.firstChild.style.width = '100%';
  var r = Route.make(a); a.route = r.route; a.on = iso(0); a.why = r.why;
  await opts.done(a, {say: us, log: log, pick: pick});
 })();
 return {stop: function () { stopped = true; box.textContent = ''; }};
};
/* The twelve weeks in this person's order, as a list. */
window.Ask.list = function (route, why) {
 var ol = Live.el('ol', 'route');
 route.forEach(function (w) { var li = Live.el('li', why && why[w] ? 'mine' : '', Live.el('b', '', STEPS[w - 1].title)); if (why && why[w]) li.append(Live.el('small', '', why[w])); ol.append(li); });
 return ol;
};
