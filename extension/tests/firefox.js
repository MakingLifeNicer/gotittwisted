// node extension/tests/firefox.js [path to firefox.exe]
// Installs the built Firefox zip into a throw-away Firefox profile (as a temporary add-on, over
// WebDriver BiDi) and checks the block in a real browser. Never touches a real profile.
//
// A computer can have its own gambling block (a proxy rule, a hosts file, browser policies), so
// a page that fails to open proves nothing. Every "blocked" check here therefore asks for the
// extension's own page: the tab must end up on moz-extension://<this extension>/blocked.html.
// The first pass, before the extension is installed, records what the computer does by itself.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const { Firefox, makeProfile, sleep } = require('./bidi.js');
const { data, allAddresses, engineScript, judgeEngine } = require('./sim.js');

const EXT = path.join(__dirname, '..');
// Windows' own tar reads zip files; another tar earlier on the PATH may not.
const TAR = path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'src', 'manifest.json'), 'utf8'));
const ZIP = path.join(EXT, '..', 'dist', `gotittwisted-extension-${manifest.version}-firefox.zip`);
const EXE = process.argv[2] || 'C:/Program Files/Mozilla Firefox/firefox.exe';
const ID = manifest.browser_specific_settings.gecko.id;
const UUID = '8a1c4f2e-6b3d-4e9a-9c71-2f5e0d4b7a13';
const BASE = `moz-extension://${UUID}/`;
const PANEL = BASE + 'panel.html', BLOCKED = BASE + 'blocked.html';
const SHOTS = process.env.GIT_SHOTS || '';

let fails = 0, oks = 0;
function check(name, ok, detail) {
  if (ok) { oks++; console.log('ok    ' + name); } else { fails++; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); }
}

// Sites only on the site list (no name rule matches them). A browser policy on the test computer
// stops some of them before any extension sees the request, so the test picks the first one
// that the policy leaves to the browser.
const nameRule = new RegExp(data('names').join('|'));
const listedOnly = data('domains').filter((d) => !nameRule.test(d));
const CANDIDATES = ['draftkings.com', ...listedOnly.filter((_, i) => i % 250 === 125)].map((d) => 'https://' + d + '/');
let LISTED = null, SUB = null;
const MADE_UP = 'https://lucky-casino-77.com/';     // on no list: the name rules catch it
const MADE_UP2 = 'https://newbrand-casino77.xyz/';
const HELP = 'https://www.gamblingtherapy.org/';    // allowed, though "gambling" is in the name
const ORDINARY = 'https://example.com/';
const TRICK = 'https://example.com/casino?go=stake.com';
const PRED = 'https://polymarket.com/', PRED2 = 'https://kalshi.com/';
const OTHERS = [MADE_UP, MADE_UP2, HELP, ORDINARY, TRICK, PRED, PRED2];
// Every gambling name the test opens resolves to this computer (127.0.0.1), so even if a check
// fails, nothing is fetched from a real gambling site.
const LOCAL = [...CANDIDATES.map((u) => new URL(u).hostname).flatMap((h) => [h, 'www.' + h, 'sub.' + h]),
  ...[MADE_UP, MADE_UP2, PRED, PRED2].map((u) => new URL(u).hostname)];
const host = (u) => new URL(u).hostname;

async function shot(ff, name) {
  if (!SHOTS) return;
  const r = await ff.send('browsingContext.captureScreenshot', { context: ff.context, origin: 'document' });
  fs.writeFileSync(path.join(SHOTS, 'firefox-' + name + '.png'), Buffer.from(r.data, 'base64'));
}

async function panel(ff) {
  for (let tries = 0; tries < 2; tries++) {
    await ff.go(PANEL);
    for (let i = 0; i < 50; i++) {
      const t = await ff.eval(`(document.getElementById('status') || {}).textContent || ''`).catch(() => '');
      if (t && t !== 'Close every casino at once.') return;
      await sleep(100);
    }
  }
  throw new Error('the panel did not open: ' + (await ff.url()));
}
const text = (ff, id) => ff.eval(`document.getElementById(${JSON.stringify(id)}).textContent`);
const hidden = (ff, id) => ff.eval(`document.getElementById(${JSON.stringify(id)}).hidden || !!document.getElementById(${JSON.stringify(id)}).closest('[hidden]')`);
const stored = (ff) => ff.eval(`browser.storage.local.get('block').then((v) => JSON.stringify(v.block || null))`).then(JSON.parse);
const rulesets = (ff) => ff.eval(`browser.declarativeNetRequest.getEnabledRulesets().then((r) => r.sort().join(','))`);
const ask = (ff, msg) => ff.eval(`browser.runtime.sendMessage(${JSON.stringify(msg)}).then((r) => JSON.stringify(r))`).then(JSON.parse);
const lit = (ff) => ff.eval(`[...document.querySelectorAll('#house .win')].filter((w) => w.getAttribute('fill') === '#FFFFFF').length`);

// Clicks the way a person would: pick a length, tick or not, press the button, then OK.
async function choose(ff, days, predictions) {
  await ff.eval(`(() => {
    const r = document.querySelector('input[name=p][value="${days}"]'); if (r) r.click();
    const p = document.getElementById('predictions'); if (!p.disabled && p.checked !== ${!!predictions}) p.click();
    document.getElementById('blockBtn').click(); return true; })()`);
  await sleep(200);
  return text(ff, 'confirmText');
}
async function ok(ff) { await ff.eval(`document.getElementById('yes').click(), true`); await sleep(700); }

async function opens(ff, url) {
  const r = await ff.go(url);
  return r;
}
const ours = (r) => r.url === BLOCKED;

(async () => {
  if (!fs.existsSync(ZIP)) throw new Error('build first: ' + ZIP);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'git-firefox-'));
  // dnr.feedback lets the test ask Firefox's rule engine directly (testMatchOutcome).
  makeProfile(profile, ID, UUID, { 'network.dns.localDomains': LOCAL.join(','), 'extensions.dnr.feedback': true });
  const ff = new Firefox(EXE, profile, 9300 + Math.floor(Math.random() * 500));
  let current = ff;
  await ff.start();
  console.log('Firefox started with a throw-away profile');
  try {
    // ---- 1. the browser by itself, without the extension
    console.log('-- without the extension (what the browser does here by itself):');
    const before = {};
    const short = (r) => (r.error ? r.error.replace(/^unknown error: Error: /, '') : 'opens');
    for (const u of [...CANDIDATES, ...OTHERS]) {
      before[u] = await opens(ff, u);
      if (!LISTED && CANDIDATES.includes(u) && !/BLOCKED_BY_POLICY/.test(before[u].error || '')) LISTED = u;
    }
    for (const u of OTHERS) console.log('      ' + u + ' -> ' + short(before[u]));
    const pol = CANDIDATES.filter((u) => /BLOCKED_BY_POLICY/.test(before[u].error || ''));
    console.log(`      ${pol.length} of ${CANDIDATES.length} listed sites tried are stopped by a browser policy on this computer before an extension can act`);
    if (!LISTED) throw new Error('every listed site tried is stopped by something else on this computer first: the listed-site checks cannot be proven here');
    SUB = 'https://sub.' + host(LISTED) + '/';
    before[SUB] = await opens(ff, SUB);
    console.log('      using listed site ' + LISTED + ' (' + short(before[LISTED]) + ') and ' + SUB + ' (' + short(before[SUB]) + ')');
    const ALL = [LISTED, SUB, ...OTHERS];
    check('nothing shows the extension page before it is installed', Object.values(before).every((r) => !ours(r)));

    // ---- 2. installed, not blocking yet
    const inst = await ff.send('webExtension.install', { extensionData: { type: 'archivePath', path: ZIP } });
    check('the zip installs (temporary add-on) as ' + ID, inst.extension === ID);
    await panel(ff);
    check('panel: "Got it twisted? Lock the casinos."', (await text(ff, 'status')) === 'Got it twisted? Lock the casinos.');
    check('panel: says it covers this browser only and can be switched off',
      /covers this browser only\. It can be switched off or removed in the browser's add-on settings/.test(await ff.eval(`document.body.innerText`)));
    check('panel: points Windows users to the full app', await ff.eval(`!!document.querySelector('a[href="https://gotittwisted.com/"]')`));
    check('panel: private windows not allowed, and says how', !(await hidden(ff, 'private')) && /Run in Private Windows to Allow/.test(await text(ff, 'private')));
    check('panel: host access granted at install (no warning shown)', await hidden(ff, 'access'));
    check('panel: 1 month is picked, For good marked Recommended', await ff.eval(`document.querySelector('input[name=p]:checked').value === '30' && /Recommended/.test(document.querySelector('.pill.good').textContent)`));
    check('panel: no "Remove the block" while nothing is on', await hidden(ff, 'remove'));
    check('no rules on before the person chooses to block', (await rulesets(ff)) === '');
    check('before blocking, a listed site does not get the extension page', !ours(await opens(ff, LISTED)));
    await shot(ff, 'blocked-page-not-yet');

    // ---- 3. block for a week, through the panel
    await panel(ff);
    await ff.eval(`(document.getElementById('weekly').value = '70', document.getElementById('weekly').dispatchEvent(new Event('input')), true)`);
    const q1 = await choose(ff, 7, false);
    check('confirm: "Block gambling sites in this browser for 1 week?"', q1 === 'Block gambling sites in this browser for 1 week?', q1);
    check('confirm: "This extension will not take the block off early."', (await text(ff, 'confirmMore')) === 'This extension will not take the block off early.');
    await ok(ff);
    const s1 = await stored(ff);
    check('panel: "Blocked. Day 1."', (await text(ff, 'status')) === 'Blocked. Day 1.');
    check('panel: "...stay closed until <date>. You can add time, but not take it away."', /^Gambling sites stay closed until \d+ \w+ \d{4}\. You can add time, but not take it away\.$/.test(await text(ff, 'detail')), await text(ff, 'detail'));
    check('panel: button now says "Add time", label "Add to my block"', (await text(ff, 'blockBtn')) === 'Add time' && (await text(ff, 'periodLabel')) === 'Add to my block');
    check('panel: one window lit on day 1', (await lit(ff)) === 1);
    check('panel: no "Remove the block" before the end', await hidden(ff, 'remove'));
    check('stored: ends 7 days after it started', Date.parse(s1.until) - Date.parse(s1.started) === 7 * 864e5);
    check('rules on: gambling + prediction markets allowed', (await rulesets(ff)) === 'gambling,gambling_pages,predictions_allow', await rulesets(ff));
    await shot(ff, 'panel-blocked');

    // ---- 4. the block, in real page loads
    const r = {};
    for (const u of ALL) r[u] = await opens(ff, u);
    check('listed site ' + LISTED + ' -> the extension page', ours(r[LISTED]), r[LISTED].url);
    check('subdomain ' + SUB + ' -> the extension page', ours(r[SUB]), r[SUB].url);
    check('made-up name ' + MADE_UP + ' (name rule) -> the extension page', ours(r[MADE_UP]), r[MADE_UP].url);
    check('made-up name ' + MADE_UP2 + ' (name rule) -> the extension page', ours(r[MADE_UP2]), r[MADE_UP2].url);
    check('help site ' + HELP + ' stays open', !ours(r[HELP]) && !r[HELP].error && /(^|\.)gamblingtherapy\.org$/.test(host(r[HELP].url)), JSON.stringify(r[HELP]));
    check('ordinary site ' + ORDINARY + ' opens', !ours(r[ORDINARY]) && !r[ORDINARY].error && (await ff.go(ORDINARY), await ff.eval('document.title')) === 'Example Domain');
    check('a gambling word in the path of an ordinary site is not blocked', !ours(r[TRICK]));
    check('prediction market, box not ticked: not blocked by the extension', !ours(r[PRED]) && !ours(r[PRED2]));
    const L = host(LISTED);
    for (const [u, name] of [['https://' + L.toUpperCase() + '/', 'capital letters'], ['https://' + L + ':443/x?y=1#z', 'port, path and query'], ['http://' + L + '/', 'plain http'], ['https://' + L + './', 'a final dot'], ['https://www.' + L + '/', 'www.']]) {
      const x = await opens(ff, u);
      check(`listed site with ${name} -> the extension page`, ours(x), x.url + ' ' + (x.error || ''));
    }
    await opens(ff, MADE_UP);
    const page = await ff.eval(`document.body.innerText`);
    check('blocked page: calm title and the money ideas', (await ff.eval('document.title')) === 'Closed by Got It Twisted' && /Put the bet somewhere better/.test(page) && /Pay 20 off what you owe/.test(page));
    check('blocked page: Gambling Therapy link', await ff.eval(`!!document.querySelector('a[href="https://www.gamblingtherapy.org/"]')`));
    check('blocked page: shows nowhere the address that was stopped', !/casino-77|lucky/i.test(await ff.eval('document.documentElement.outerHTML')) && (await ff.eval('document.referrer')) === '');
    check('blocked page: day of the block and the house', /^Day 1 of your block/.test(await text(ff, 'dayLine')) && (await lit(ff)) === 1);
    await ff.eval(`document.getElementById('wait').click(), true`); await sleep(600);
    check('blocked page: "Wait 20 minutes" starts the timer', /^(20:00|19:5\d) left\. Get up, walk, or call someone\.$/.test(await text(ff, 'waitText')) && (await text(ff, 'wait')) === 'Start again', await text(ff, 'waitText'));
    await shot(ff, 'blocked-page');

    // ---- 5. add time with the prediction box ticked
    await panel(ff);
    check('panel: the timer kept running after the page closed', /left\. Get up, walk, or call someone\.$/.test(await text(ff, 'waitText')));
    check('panel: the weekly amount was kept, "About 0 not gambled so far"', (await ff.eval(`document.getElementById('weekly').value`)) === '70' && (await text(ff, 'kept')) === 'About 0 not gambled so far', await text(ff, 'kept'));
    const q2 = await choose(ff, 7, true);
    check('confirm: "Add 1 week to your block?"', q2 === 'Add 1 week to your block?', q2);
    await ok(ff);
    const s2 = await stored(ff);
    check('adding a week moves the end exactly 7 days later', Date.parse(s2.until) - Date.parse(s1.until) === 7 * 864e5);
    check('the start date stays', s2.started === s1.started);
    check('panel: prediction box ticked and locked', await ff.eval(`document.getElementById('predictions').checked && document.getElementById('predictions').disabled`));
    check('rules on: gambling + prediction markets blocked', (await rulesets(ff)) === 'gambling,gambling_pages,predictions,predictions_pages');
    check('prediction market, box ticked -> the extension page', ours(await opens(ff, PRED)) && ours(await opens(ff, PRED2)));
    await panel(ff);
    const early = await ask(ff, { do: 'remove' });
    check('no early way out: remove is refused before the end', !early.ok && /^You chose to stay blocked until /.test(early.error), JSON.stringify(early));
    const untick = await ask(ff, { do: 'block', days: 0, predictions: false });
    check('the prediction tick cannot be taken off while the block runs', untick.ok && untick.state.block.predictions === true);
    const shorter = await ask(ff, { do: 'block', days: 0, predictions: true });
    check('the end never moves earlier', Date.parse(shorter.state.block.until) === Date.parse(s2.until));

    // ---- 6. a browser restart
    await ff.quit();
    const ff2 = new Firefox(EXE, profile, 9300 + Math.floor(Math.random() * 500));
    current = ff2;
    await ff2.start();
    // A temporary add-on is removed when Firefox closes; a signed one stays. Its storage is kept,
    // so this checks that the block comes back from what was stored.
    await ff2.send('webExtension.install', { extensionData: { type: 'archivePath', path: ZIP } });
    await panel(ff2);
    const s3 = await stored(ff2);
    check('after restart: same dates stored', s3.until === s2.until && s3.started === s2.started && s3.predictions === true);
    check('after restart: panel "Blocked. Day 1.", prediction box locked', (await text(ff2, 'status')) === 'Blocked. Day 1.' && await ff2.eval(`document.getElementById('predictions').disabled`));
    check('after restart: rules back on', (await rulesets(ff2)) === 'gambling,gambling_pages,predictions,predictions_pages');
    check('after restart: listed site and prediction market -> the extension page', ours(await opens(ff2, LISTED)) && ours(await opens(ff2, PRED)));

    // ---- 7. the time is over (the stored end is moved into the past, as the Windows test does
    // with its scratch key; the computer's clock is not touched)
    await panel(ff2);
    await ff2.eval(`browser.storage.local.get('block').then((v) => browser.storage.local.set({ block: Object.assign(v.block, { until: '2020-01-01T00:00:00Z' }) })).then(() => true)`);
    await panel(ff2);
    check('panel: "The time you chose is over. You can keep the block on or remove it."', (await text(ff2, 'detail')) === 'The time you chose is over. You can keep the block on or remove it.');
    check('panel: "Remove the block" appears once the time is over', !(await hidden(ff2, 'remove')));
    check('once over, the block stays on until removed', ours(await opens(ff2, LISTED)));
    await panel(ff2);
    await ff2.eval(`document.getElementById('remove').click(), true`); await sleep(200);
    check('confirm: "Remove the block?" "You can also leave it on, at no cost."', (await text(ff2, 'confirmText')) === 'Remove the block?' && (await text(ff2, 'confirmMore')) === 'You can also leave it on, at no cost.');
    await shot(ff2, 'panel-remove');
    await ok(ff2);
    check('removed: panel back to the start, rules off', (await text(ff2, 'status')) === 'Got it twisted? Lock the casinos.' && (await rulesets(ff2)) === '');
    check('removed: listed site no longer gets the extension page', !ours(await opens(ff2, LISTED)));

    // ---- 8. for good
    await panel(ff2);
    const q3 = await choose(ff2, -1, false);
    check('confirm: "Block gambling sites in this browser for good?"', q3 === 'Block gambling sites in this browser for good?');
    await ok(ff2);
    check('panel: "Gambling sites are closed for good in this browser."', (await text(ff2, 'detail')) === 'Gambling sites are closed for good in this browser.');
    check('panel: lengths hidden, "Update the block", no remove', (await hidden(ff2, 'periods')) && (await text(ff2, 'blockBtn')) === 'Update the block' && (await hidden(ff2, 'remove')));
    const g = await ask(ff2, { do: 'remove' });
    check('for good: remove refused', !g.ok && g.error === 'You chose to block gambling for good.');
    const g2 = await ask(ff2, { do: 'block', days: 7, predictions: false });
    check('for good: a shorter time does not undo it', g2.state.block.until.startsWith('9999-12-31'));
    check('for good: listed site -> the extension page', ours(await opens(ff2, LISTED)));
    await shot(ff2, 'panel-for-good');

    // ---- 9. host access taken away: the page is still blocked, by the browser's own error
    await panel(ff2);
    await ff2.eval(`browser.permissions.remove({ origins: ['*://*/*'] })`);
    await panel(ff2);
    check('panel: says the calm page needs access to all sites', !(await hidden(ff2, 'access')));
    const plain = (await rulesets(ff2)).split(',');
    check('without host access: the plain-block rules are on instead of the page rules', plain.includes('gambling_pages_plain') && !plain.includes('gambling_pages'), plain.join(','));
    const noAccess = await opens(ff2, LISTED);
    const madeNo = await opens(ff2, MADE_UP);
    console.log('      without host access: ' + LISTED + ' -> ' + noAccess.error + '; ' + MADE_UP + ' -> ' + madeNo.error);
    check('without host access a listed site is still stopped (browser error, not the extension page)', !ours(noAccess) && !!noAccess.error, JSON.stringify(noAccess));
    check('... and it is the extension that stops it: its error differs from what the browser gives here without the extension (' + before[LISTED].error + ')', noAccess.error !== before[LISTED].error);
    check('... the same for a made-up name caught by the name rules (without the extension: ' + before[MADE_UP].error + ')', !!madeNo.error && !ours(madeNo) && madeNo.error !== before[MADE_UP].error);
    // ---- 10. Firefox's own rule engine on every listed site, with the box off and on. This needs
    // the declarativeNetRequestFeedback permission, which the shipped zip does not ask for, so a
    // copy with that one permission added is installed for this step only.
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'git-copy-'));
    spawnSync(TAR, ['-xf', ZIP, '-C', copy]);
    const m = JSON.parse(fs.readFileSync(path.join(copy, 'manifest.json'), 'utf8'));
    m.permissions.push('declarativeNetRequestFeedback');
    fs.writeFileSync(path.join(copy, 'manifest.json'), JSON.stringify(m));
    await ff2.go('about:blank');
    await ff2.send('webExtension.uninstall', { extension: ID });   // storage is kept (see bidi.js)
    await sleep(500);
    await ff2.send('webExtension.install', { extensionData: { type: 'path', path: copy } });
    for (const pred of [false, true]) {
      await panel(ff2);
      if (pred) await ask(ff2, { do: 'block', days: -1, predictions: true });
      check('engine run with the box ' + (pred ? 'ticked' : 'not ticked'), (await rulesets(ff2)) === (pred ? 'gambling,gambling_pages,predictions,predictions_pages' : 'gambling,gambling_pages,predictions_allow'));
      const urls = allAddresses(pred);
      const t = Date.now();
      const answers = JSON.parse(await ff2.eval(engineScript('browser', urls)));
      const differ = judgeEngine(urls, answers, pred);
      check(`Firefox's own engine agrees with the real rule on ${urls.length} addresses (box ${pred ? 'ticked' : 'not ticked'}, ${Math.round((Date.now() - t) / 1000)} s)`, !differ.length, differ.slice(0, 8).join('; '));
    }
    const bad = await ff2.eval(`(async () => { const out = []; const rs = await (await fetch('rules/gambling.json')).json();
      for (const r of rs) if (r.condition.regexFilter) { const ok = await browser.declarativeNetRequest.isRegexSupported({ regex: r.condition.regexFilter, isCaseSensitive: true });
        if (!ok.isSupported) out.push(r.id + ':' + ok.reason); } return out.join(' '); })()`);
    check('Firefox accepts every regex rule', bad === '', bad);
    fs.rmSync(copy, { recursive: true, force: true });

    await ff2.quit();
  } catch (e) {
    fails++; console.log('FAIL  ' + e.stack);
    try { await current.quit(); } catch (x) { /* */ }
  }
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(fails ? `${fails} failed, ${oks} passed` : `all ${oks} passed`);
  process.exit(fails ? 1 : 0);
})();
