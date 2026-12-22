// Got It Twisted for browsers. GPL-3.0. The panel: same choices and words as the Windows app.
'use strict';
let state = { block: null, weekly: 0, waitUntil: 0 };
let pending = null; // the change waiting for OK

if (new URLSearchParams(location.search).has('popup')) document.body.classList.add('popup');

function chosen() {
  const r = document.querySelector('input[name=p]:checked');
  const days = r ? parseInt(r.value, 10) : 30;
  const label = r ? r.closest('label').textContent.replace('Recommended', '').trim() : '1 month';
  return { days, label };
}

function statusLines() {
  return GIT.active(state.block) ? ['Blocked.', 'Day ' + GIT.day(state.block, Date.now()) + '.'] : ['Got it twisted?', 'Lock the casinos.'];
}

function refresh() {
  const now = Date.now(), b = state.block, on = GIT.active(b), forGood = GIT.permanent(b), over = GIT.over(b, now);
  headline($('status'), statusLines());
  $('detail').textContent = !on
    ? 'Block gambling sites in this browser. Every day you keep the block, a window in your house lights up.'
    : forGood ? 'Gambling sites are closed for good in this browser.'
    : over ? 'The time you chose is over. You can keep the block on or remove it.'
    : 'Gambling sites stay closed until ' + GIT.longDate(GIT.time(b.until)) + '. You can add time, but not take it away.';
  $('periodLabel').textContent = on ? 'Add to my block' : 'Keep me blocked for';
  $('blockBtn').textContent = !on ? 'Block gambling sites' : forGood ? 'Update the block' : 'Add time';
  $('periods').hidden = $('periodLabel').hidden = forGood;
  $('remove').hidden = !over;
  const pred = $('predictions');
  if (on && b.predictions) { pred.checked = true; pred.disabled = true; } else pred.disabled = false;
  drawHouse($('house'), GIT.lit(b, now));
  drawIdeas($('ideas'), $('amount').value);
  $('kept').textContent = GIT.kept(b, GIT.number($('weekly').value), now);
}

function showConfirm(text, more, yesLabel, action) {
  pending = action;
  $('confirmText').textContent = text;
  $('confirmMore').textContent = more;
  $('yes').textContent = yesLabel;
  $('choose').hidden = true; $('remove').hidden = true;
  $('confirm').hidden = false;
  $('yes').focus();
}

function closeConfirm() {
  pending = null;
  $('confirm').hidden = true; $('choose').hidden = false;
  refresh();
}

async function run(msg, doneText) {
  try {
    state = await ask(msg);
    $('done').textContent = doneText;
  } catch (e) {
    $('done').textContent = e.message;
  }
  closeConfirm();
}

$('choose').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const b = state.block, on = GIT.active(b), renew = GIT.permanent(b);
  const { days, label } = chosen();
  const forGood = days === GIT.FOR_GOOD;
  const msg = { do: 'block', days: renew ? GIT.FOR_GOOD : days, predictions: $('predictions').checked, weekly: $('weekly').value };
  const done = 'Done. Gambling sites are closed in this browser.';
  if (renew) return run(msg, done);
  if (forGood) {
    showConfirm('Block gambling sites in this browser for good?',
      'There is no end date, and this extension will never offer to take the block off. Only do this in a browser that is yours.',
      'Block for good', () => run(msg, done));
  } else {
    showConfirm(on ? 'Add ' + label + ' to your block?' : 'Block gambling sites in this browser for ' + label + '?',
      'This extension will not take the block off early.', 'OK', () => run(msg, done));
  }
});

$('remove').addEventListener('click', () => {
  showConfirm('Remove the block?', 'You can also leave it on, at no cost.', 'Remove the block',
    () => run({ do: 'remove' }, 'The block is off.'));
});
// Taken before it runs, so a double click can't add the time twice.
$('yes').addEventListener('click', () => { const go = pending; pending = null; if (go) go(); });
$('no').addEventListener('click', closeConfirm);

$('predInfo').addEventListener('click', () => {
  const help = $('predHelp');
  help.hidden = !help.hidden;
  $('predInfo').setAttribute('aria-expanded', String(!help.hidden));
});

$('amount').addEventListener('input', refresh);
let saveWeekly = 0;
$('weekly').addEventListener('input', () => {
  refresh();
  clearTimeout(saveWeekly);
  saveWeekly = setTimeout(() => ask({ do: 'weekly', weekly: $('weekly').value }).then((s) => { state = s; }), 300);
});
$('wait').addEventListener('click', () => ask({ do: 'wait' }).then((s) => { state = s; tickTimer(); }));
const tickTimer = startTimer($('wait'), $('waitText'), () => state.waitUntil);

// Honest about what is not covered: private windows, and pages shown without the calm page.
async function checkLimits() {
  const ua = navigator.userAgent;
  const firefox = typeof browser !== 'undefined' && !!ext.runtime.getBrowserInfo;
  const android = /Android/.test(ua);
  const allowed = await ext.extension.isAllowedIncognitoAccess();
  const how = firefox
    ? (android ? 'In Firefox, open Settings, then Extensions, then Got It Twisted, and turn on Allow in private browsing.'
               : 'In Firefox, open the menu, then Add-ons and themes, then Got It Twisted, and set Run in Private Windows to Allow.')
    : /Edg\//.test(ua) ? 'Open edge://extensions, choose Details under Got It Twisted, and turn on Allow in InPrivate.'
    : 'Open chrome://extensions, choose Details under Got It Twisted, and turn on Allow in Incognito.';
  $('private').hidden = allowed;
  $('private').textContent = 'Private windows are not blocked yet. ' + how;
  $('privateLimit').textContent = allowed
    ? 'Private windows are blocked, because the extension is allowed in them. That setting can be switched off again.'
    : 'Private windows are not blocked yet. ' + how;
  const access = await ext.permissions.contains({ origins: ['*://*/*'] });
  $('access').hidden = access;
}
$('grant').addEventListener('click', () => {
  ext.permissions.request({ origins: ['*://*/*'] }).then(checkLimits, checkLimits);
});

ask({ do: 'state' }).then((s) => {
  state = s;
  $('weekly').value = s.weekly ? String(s.weekly) : '';
  refresh();
}, (e) => { $('done').textContent = e.message; });
keepHeadline($('status'), statusLines);
checkLimits();
setInterval(refresh, 60 * 1000);
