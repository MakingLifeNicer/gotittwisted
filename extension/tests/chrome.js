// node extension/tests/chrome.js [path to chrome.exe or msedge.exe]
// Loads the built Chrome zip, unpacked, into a throw-away profile (--user-data-dir in the temp
// folder) and checks the core of the block over the DevTools protocol. Never touches a real
// profile. As in firefox.js, "blocked" means the tab ends on the extension's own page, because
// a computer can have its own block that stops pages by itself.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawn, spawnSync } = require('child_process');
const { data, allAddresses, engineScript, judgeEngine } = require('./sim.js');

const EXT = path.join(__dirname, '..');
// Windows' own tar reads zip files; another tar earlier on the PATH may not.
const TAR = path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');
const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'src', 'manifest.json'), 'utf8'));
const ZIP = path.join(EXT, '..', 'dist', `gotittwisted-extension-${manifest.version}-chrome.zip`);
const EXE = (require.main === module && process.argv[2]) || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const NAME = /msedge/i.test(EXE) ? 'Edge' : 'Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, oks = 0;
function check(name, ok, detail) {
  if (ok) { oks++; console.log('ok    ' + name); } else { fails++; console.log('FAIL  ' + name + (detail ? '  [' + detail + ']' : '')); }
}

const nameRule = new RegExp(data('names').join('|'));
const CANDIDATES = ['draftkings.com', ...data('domains').filter((d) => !nameRule.test(d)).filter((_, i) => i % 250 === 125)].map((d) => 'https://' + d + '/');
const MADE_UP = 'https://lucky-casino-77.com/', HELP = 'https://www.gamblingtherapy.org/', ORDINARY = 'https://example.com/';
const PRED = 'https://polymarket.com/';
// Every gambling name the test opens resolves to this computer, so nothing is fetched from a real gambling site.
const LOCAL = [...CANDIDATES.map((u) => new URL(u).hostname).flatMap((h) => [h, 'sub.' + h]), 'lucky-casino-77.com', 'polymarket.com'];

class Browser {
  constructor(dir, extDir) { this.dir = dir; this.extDir = extDir; this.id = 0; this.waiting = new Map(); this.events = []; }
  async start() {
    const port = 9800 + Math.floor(Math.random() * 300);
    const args = ['--headless=new', `--user-data-dir=${this.dir}`, `--remote-debugging-port=${port}`, '--no-first-run', '--no-default-browser-check',
      '--disable-sync', '--disable-component-update', '--disable-background-networking', '--metrics-recording-only',
      `--host-resolver-rules=${LOCAL.map((h) => 'MAP ' + h + ' 127.0.0.1').join(', ')}`];
    if (this.extDir) args.push(`--load-extension=${this.extDir}`, `--disable-extensions-except=${this.extDir}`,
      // Chrome 137 dropped --load-extension unless this feature is switched back off.
      '--disable-features=DisableLoadExtensionCommandLineSwitch');
    args.push('about:blank');
    this.proc = spawn(EXE, args, { stdio: 'ignore' });
    let ver = null;
    for (let i = 0; i < 60 && !ver; i++) { await sleep(500); ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => null); }
    if (!ver) throw new Error(NAME + ' did not start');
    this.version = ver.Browser;
    this.ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('no DevTools connection')); });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.waiting.has(m.id)) {
        const { resolve, reject } = this.waiting.get(m.id); this.waiting.delete(m.id);
        if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
      } else if (m.method) this.events.push(m);
    };
    const { targetId } = await this.send('Target.createTarget', { url: 'about:blank' });
    this.session = (await this.send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    await this.send('Page.enable', {}, this.session);
  }
  send(method, params, sessionId) {
    const id = ++this.id;
    this.ws.send(JSON.stringify(Object.assign({ id, method, params }, sessionId ? { sessionId } : {})));
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      setTimeout(() => { if (this.waiting.delete(id)) reject(new Error('timeout: ' + method)); }, 120000);
    });
  }
  // The browser's own built-in extensions run service workers too: ask each for its name.
  async extensionId() {
    for (let i = 0; i < 40; i++) {
      const { targetInfos } = await this.send('Target.getTargets', {});
      for (const t of targetInfos.filter((x) => x.type === 'service_worker' && x.url.startsWith('chrome-extension://'))) {
        const { sessionId } = await this.send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
        const r = await this.send('Runtime.evaluate', { expression: 'chrome.runtime.getManifest().name', returnByValue: true }, sessionId).catch(() => null);
        await this.send('Target.detachFromTarget', { sessionId }).catch(() => {});
        if (r && r.result && r.result.value === manifest.name) return new URL(t.url).hostname;
      }
      await sleep(250);
    }
    return null;
  }
  async go(url) {
    this.events = [];
    const r = await this.send('Page.navigate', { url }, this.session);
    for (let i = 0; i < 100 && !this.events.some((e) => e.method === 'Page.loadEventFired' || e.method === 'Page.frameStoppedLoading'); i++) await sleep(100);
    await sleep(300);
    const h = await this.send('Page.getNavigationHistory', {}, this.session);
    return { url: h.entries[h.currentIndex].url, error: r.errorText || null };
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, this.session);
    if (r.exceptionDetails) throw new Error('page error: ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description));
    return r.result.value;
  }
  async quit() {
    try { await this.send('Browser.close', {}); } catch (e) { /* closing */ }
    await new Promise((r) => { if (this.proc.exitCode !== null) r(); else { this.proc.on('exit', r); setTimeout(r, 15000); } });
    try { this.proc.kill(); } catch (e) { /* gone */ }
    await sleep(1500);
  }
}

function unzip(zip, extra) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-ext-'));
  const r = spawnSync(TAR, ['-xf', zip, '-C', dir]);
  if (r.status) throw new Error('could not unpack ' + zip);
  if (extra) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    m.permissions.push(...extra);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
  }
  return dir;
}

module.exports = { Browser, unzip };
if (require.main === module) (async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'git-chrome-'));
  const extDir = unzip(ZIP);
  const temps = [profile, extDir];
  let b = null;
  try {
    // ---- 1. the browser by itself, without the extension
    b = new Browser(fs.mkdtempSync(path.join(os.tmpdir(), 'git-chrome-base-')), null);
    temps.push(b.dir);
    await b.start();
    console.log(b.version + ', throw-away profile');
    const before = {};
    let LISTED = null;
    for (const u of [...CANDIDATES, MADE_UP, HELP, ORDINARY, PRED]) {
      before[u] = await b.go(u);
      if (!LISTED && CANDIDATES.includes(u) && !/ERR_BLOCKED_BY_ADMINISTRATOR/.test(before[u].error || '')) LISTED = u;
    }
    const pol = CANDIDATES.filter((u) => /ERR_BLOCKED_BY_ADMINISTRATOR/.test(before[u].error || ''));
    console.log(`-- without the extension: ${pol.length} of ${CANDIDATES.length} listed sites tried are stopped by a browser policy on this computer first`);
    for (const u of [MADE_UP, HELP, ORDINARY, PRED]) console.log('      ' + u + ' -> ' + (before[u].error || 'opens'));
    await b.quit();
    if (!LISTED) throw new Error('every listed site tried is stopped by something else on this computer first');
    const SUB = 'https://sub.' + new URL(LISTED).hostname + '/';
    console.log('      using listed site ' + LISTED + ' (' + (before[LISTED].error || 'opens') + ')');

    // ---- 2. load the unpacked build
    b = new Browser(profile, extDir);
    await b.start();
    const id = await b.extensionId();
    check(NAME + ' loads the unpacked build', !!id, 'no service worker: ' + NAME + ' may refuse --load-extension');
    if (!id) throw new Error('stop');
    const BLOCKED = `chrome-extension://${id}/blocked.html`, PANEL = `chrome-extension://${id}/panel.html`;
    const ours = (r) => r.url === BLOCKED;
    const panel = async () => {
      const g = await b.go(PANEL);
      if (g.url !== PANEL) throw new Error('panel did not open: ' + JSON.stringify(g));
      for (let k = 0; k < 50; k++) {
        const t = await b.eval(`(document.getElementById('status') || {}).textContent || ''`);
        if (t && t !== 'Close every casino at once.') return;
        await sleep(100);
      }
      throw new Error('panel did not fill in: ' + (await b.eval('location.href + " " + document.readyState + " " + document.body.innerText.slice(0, 300)')) + ' ' + JSON.stringify(g));
    };
    const text = (k) => b.eval(`document.getElementById(${JSON.stringify(k)}).textContent`);
    const hidden = (k) => b.eval(`document.getElementById(${JSON.stringify(k)}).hidden`);
    const rulesets = () => b.eval(`chrome.declarativeNetRequest.getEnabledRulesets().then((r) => r.sort().join(','))`);
    const ask = (msg) => b.eval(`chrome.runtime.sendMessage(${JSON.stringify(msg)})`);
    await panel();
    check('panel: "Got it twisted? Lock the casinos."', (await text('status')) === 'Got it twisted? Lock the casinos.');
    check('panel: says how to allow it in ' + (NAME === 'Edge' ? 'InPrivate' : 'Incognito'), !(await hidden('private')) && (NAME === 'Edge' ? /edge:\/\/extensions.*InPrivate/ : /chrome:\/\/extensions.*Incognito/).test(await text('private')), await text('private'));
    check('no rules on before the person chooses to block', (await rulesets()) === '');
    check('before blocking, a listed site does not get the extension page', !ours(await b.go(LISTED)));

    // ---- 3. block for a week through the panel
    await panel();
    await b.eval(`(document.querySelector('input[name=p][value="7"]').click(), document.getElementById('blockBtn').click(), true)`);
    await sleep(200);
    check('confirm: "Block gambling sites in this browser for 1 week?"', (await text('confirmText')) === 'Block gambling sites in this browser for 1 week?');
    await b.eval(`(document.getElementById('yes').click(), true)`); await sleep(700);
    check('panel: "Blocked. Day 1."', (await text('status')) === 'Blocked. Day 1.');
    check('rules on: gambling + prediction markets allowed', (await rulesets()) === 'gambling,gambling_pages,predictions_allow', await rulesets());
    const r = {};
    for (const u of [LISTED, SUB, MADE_UP, HELP, ORDINARY, PRED]) r[u] = await b.go(u);
    check('listed site ' + LISTED + ' -> the extension page', ours(r[LISTED]), JSON.stringify(r[LISTED]));
    check('subdomain ' + SUB + ' -> the extension page', ours(r[SUB]), JSON.stringify(r[SUB]));
    check('made-up name ' + MADE_UP + ' -> the extension page', ours(r[MADE_UP]), JSON.stringify(r[MADE_UP]));
    check('help site stays open', !ours(r[HELP]) && !r[HELP].error, JSON.stringify(r[HELP]));
    check('ordinary site opens', !ours(r[ORDINARY]) && !r[ORDINARY].error);
    check('prediction market, box not ticked: not blocked by the extension', !ours(r[PRED]));
    const L = new URL(LISTED).hostname;
    for (const [u, name] of [['https://' + L + './', 'a final dot'], ['HTTPS://' + L.toUpperCase() + '/', 'capital letters'], ['http://' + L + ':80/x?y#z', 'plain http, port, path']]) {
      const x = await b.go(u);
      check(`listed site with ${name} -> the extension page`, ours(x), JSON.stringify(x));
    }
    await b.go(MADE_UP);
    check('blocked page: title, money ideas, Gambling Therapy link', (await b.eval('document.title')) === 'Closed by Got It Twisted'
      && (await b.eval(`!!document.querySelector('a[href="https://www.gamblingtherapy.org/"]') && /Put the bet somewhere better/.test(document.body.innerText)`)));

    // ---- 4. tick prediction markets, early removal refused
    await panel();
    await b.eval(`(document.querySelector('input[name=p][value="7"]').click(), document.getElementById('predictions').click(), document.getElementById('blockBtn').click(), true)`);
    await sleep(200);
    check('confirm: "Add 1 week to your block?"', (await text('confirmText')) === 'Add 1 week to your block?');
    await b.eval(`(document.getElementById('yes').click(), true)`); await sleep(700);
    check('prediction market, box ticked -> the extension page', ours(await b.go(PRED)));
    await panel();
    const early = await ask({ do: 'remove' });
    check('no early way out: remove refused', !early.ok && /^You chose to stay blocked until /.test(early.error));
    await b.quit();

    // ---- 5. restart with the same profile
    b = new Browser(profile, extDir);
    await b.start();
    check('after restart: same extension', (await b.extensionId()) === id);
    await panel();
    check('after restart: still blocked, box locked', (await text('status')) === 'Blocked. Day 1.' && (await b.eval(`document.getElementById('predictions').disabled`)));
    check('after restart: listed site -> the extension page', ours(await b.go(LISTED)));

    // ---- 6. the time is over (stored end moved into the past; the clock is not touched)
    await panel();
    await b.eval(`chrome.storage.local.get('block').then((v) => chrome.storage.local.set({ block: Object.assign(v.block, { until: '2020-01-01T00:00:00Z' }) })).then(() => true)`);
    await panel();
    check('"Remove the block" appears once the time is over', !(await hidden('remove')));
    await b.eval(`(document.getElementById('remove').click(), true)`); await sleep(200);
    await b.eval(`(document.getElementById('yes').click(), true)`); await sleep(700);
    check('removed: rules off, listed site no longer gets the extension page', (await rulesets()) === '' && !ours(await b.go(LISTED)));
    await b.quit();

    // ---- 7. Chrome's own rule engine on every listed site (a copy with declarativeNetRequestFeedback)
    const copy = unzip(ZIP, ['declarativeNetRequestFeedback']);
    temps.push(copy);
    b = new Browser(fs.mkdtempSync(path.join(os.tmpdir(), 'git-chrome-engine-')), copy);
    temps.push(b.dir);
    await b.start();
    const id2 = await b.extensionId();
    await b.go(`chrome-extension://${id2}/panel.html`); await sleep(500);
    for (const pred of [false, true]) {
      await b.eval(`chrome.runtime.sendMessage({ do: 'block', days: -1, predictions: ${pred} })`);
      const urls = allAddresses(pred);
      const t = Date.now();
      const answers = JSON.parse(await b.eval(engineScript('chrome', urls)));
      const differ = judgeEngine(urls, answers, pred);
      check(`${NAME}'s own engine agrees with the real rule on ${urls.length} addresses (box ${pred ? 'ticked' : 'not ticked'}, ${Math.round((Date.now() - t) / 1000)} s)`, !differ.length, differ.slice(0, 8).join('; '));
    }
    const bad = await b.eval(`(async () => { const out = []; for (const f of ['gambling']) { const rs = await (await fetch('rules/' + f + '.json')).json();
      for (const r of rs) if (r.condition.regexFilter) { const ok = await chrome.declarativeNetRequest.isRegexSupported({ regex: r.condition.regexFilter, isCaseSensitive: false });
        if (!ok.isSupported) out.push(r.id + ':' + ok.reason); } } return out.join(' '); })()`);
    check(NAME + ' (RE2) accepts every regex rule', bad === '', bad);
    await b.quit();
  } catch (e) {
    fails++; console.log('FAIL  ' + e.message);
    if (b) await b.quit().catch(() => {});
  }
  for (const d of temps) fs.rmSync(d, { recursive: true, force: true });
  console.log(fails ? `${fails} failed, ${oks} passed` : `all ${oks} passed`);
  process.exit(fails ? 1 : 0);
})();
