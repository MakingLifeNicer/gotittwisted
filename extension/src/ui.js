// Got It Twisted for browsers. GPL-3.0. The parts the panel and the blocked page share:
// the house, the money ideas and the 20-minute timer.
'use strict';
const ext = typeof browser !== 'undefined' ? browser : chrome;
const $ = (id) => document.getElementById(id);

function ask(msg) {
  return ext.runtime.sendMessage(msg).then((r) => {
    if (!r || !r.ok) throw new Error(r ? r.error : 'No answer from the extension.');
    return r.state;
  });
}

// A headline in our own letters: every line is stretched to the full width. The text itself stays
// plain text, so screen readers and searches see "Blocked. Day 1.".
function headline(el, lines) {
  if (el.dataset.lines !== lines.join('|')) {
    el.dataset.lines = lines.join('|');
    el.replaceChildren(...lines.flatMap((line, i) => {
      const s = document.createElement('span');
      s.textContent = line;
      return i ? [' ', s] : [s];
    }));
  }
  const room = el.clientWidth;
  if (!room) return;
  for (const s of el.children) {
    // The width grows evenly with font-stretch, so two measurements give the one that fits.
    s.style.cssText = 'display:inline-block;font-stretch:100%';
    const slim = s.getBoundingClientRect().width;
    s.style.fontStretch = '300%';
    const wide = s.getBoundingClientRect().width;
    const at = wide > slim ? (room - 1 - slim) / (wide - slim) : 0;
    s.style.cssText = at < 0 ? 'font-stretch:100%;font-size:' + (room - 1) / slim + 'em'
      : 'font-stretch:' + (100 + 200 * Math.min(1, at)) + '%';
  }
}
function keepHeadline(el, lines) {
  const fit = () => headline(el, lines());
  document.fonts.load('44px Straight', 'A').then(fit, fit);
  addEventListener('resize', fit);
  fit();
}

// The house: a roof and 30 windows, one lit for each day of the block, up to 30.
function drawHouse(svg, lit) {
  const ns = 'http://www.w3.org/2000/svg';
  if (!svg.firstChild) {
    const roof = document.createElementNS(ns, 'polygon');
    roof.setAttribute('points', '0,44 124,0 248,44');
    roof.setAttribute('fill', '#3A3A42');
    const wall = document.createElementNS(ns, 'rect');
    for (const [k, v] of [['x', 17], ['y', 44], ['width', 214], ['height', 190], ['fill', '#3A3A42']]) wall.setAttribute(k, v);
    svg.append(roof, wall);
    for (let i = 0; i < 30; i++) {
      const w = document.createElementNS(ns, 'rect');
      const x = 17 + 5 + (i % 6) * 34 + 5, y = 44 + 8 + Math.floor(i / 6) * 34 + 4;
      for (const [k, v] of [['x', x], ['y', y], ['width', 24], ['height', 26]]) w.setAttribute(k, v);
      w.setAttribute('class', 'win');
      svg.append(w);
    }
  }
  svg.querySelectorAll('.win').forEach((w, i) => w.setAttribute('fill', i < lit ? '#FFFFFF' : '#17171A'));
}

function drawIdeas(list, amountText) {
  const amount = GIT.number(amountText);
  const what = amount > 0 ? GIT.money(amount) : 'it';
  if (!list.firstChild) {
    for (const [, how] of GIT.IDEAS) {
      const li = document.createElement('li');
      const b = document.createElement('b'), p = document.createElement('span');
      p.textContent = how;
      li.append(b, p);
      list.append(li);
    }
  }
  list.querySelectorAll('li > b').forEach((b, i) => { b.textContent = GIT.IDEAS[i][0].replace('{0}', what); });
}

// The timer keeps running when the page closes: its end time is stored.
function startTimer(button, text, getEnd) {
  let shown = null;
  const tick = () => {
    const end = getEnd();
    const left = end - Date.now();
    let msg;
    // An hour after a finished wait, the timer goes back to how it started.
    if (!end || left < -60 * 60 * 1000) msg = 'Most urges pass if you give them time.';
    else if (left > 0) {
      const s = Math.ceil(left / 1000);
      msg = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') + ' left. Get up, walk, or call someone.';
    } else msg = 'You waited it out. The money is still yours.';
    if (msg !== shown) { text.textContent = msg; shown = msg; }
    button.textContent = end && left > 0 ? 'Start again' : 'Wait 20 minutes';
  };
  tick();
  setInterval(tick, 250);
  return tick;
}
