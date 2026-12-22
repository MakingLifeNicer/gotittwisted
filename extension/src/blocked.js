// Got It Twisted for browsers. GPL-3.0. The page shown in place of a gambling site.
// It never learns or shows the address that was stopped, so there is nothing to click to retry.
'use strict';
let state = { block: null, waitUntil: 0 };

function refresh() {
  const now = Date.now();
  drawHouse($('house'), GIT.lit(state.block, now));
  $('dayLine').textContent = GIT.active(state.block) ? 'Day ' + GIT.day(state.block, now) + ' of your block. One window lights up for each day.' : '';
  drawIdeas($('ideas'), $('amount').value);
}

$('amount').addEventListener('input', refresh);
$('wait').addEventListener('click', () => ask({ do: 'wait' }).then((s) => { state = s; tickTimer(); }));
const tickTimer = startTimer($('wait'), $('waitText'), () => state.waitUntil);
ask({ do: 'state' }).then((s) => { state = s; refresh(); }, refresh);
refresh();
keepHeadline($('blockedTitle'), () => ['This gambling', 'site is closed.']);
