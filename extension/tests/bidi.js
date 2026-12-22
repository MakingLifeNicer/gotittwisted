// A small WebDriver BiDi client for the Firefox test. Uses Node's own WebSocket: no packages.
'use strict';
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A throw-away Firefox profile. The UUID makes the extension's address known in advance, and the
// two "keep" prefs keep its storage when the temporary add-on is removed at shutdown.
function makeProfile(dir, addonId, uuid, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const prefs = {
    'extensions.webextensions.uuids': JSON.stringify({ [addonId]: uuid }),
    'extensions.webextensions.keepStorageOnUninstall': true,
    'extensions.webextensions.keepUuidOnUninstall': true,
    'browser.shell.checkDefaultBrowser': false,
    'browser.startup.homepage_override.mstone': 'ignore',
    'browser.aboutwelcome.enabled': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
    'browser.safebrowsing.malware.enabled': false,
    'browser.safebrowsing.phishing.enabled': false,
    'browser.safebrowsing.downloads.enabled': false,
    'browser.newtabpage.enabled': false,
    'extensions.update.enabled': false,
    'network.captive-portal-service.enabled': false,
    'network.connectivity-service.enabled': false,
    ...extra,
  };
  fs.writeFileSync(path.join(dir, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n') + '\n');
}

class Firefox {
  constructor(exe, profile, port) { this.exe = exe; this.profile = profile; this.port = port; this.id = 0; this.waiting = new Map(); this.events = []; }

  async start() {
    // -wait-for-browser keeps the Windows launcher process alive, so the test can stop Firefox.
    this.proc = spawn(this.exe, ['-profile', this.profile, '-no-remote', '-wait-for-browser', '-headless', '--remote-debugging-port', String(this.port)],
      // Lets the test look into the extension's own pages (moz-extension://). Only this test browser gets it.
      { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' }) });
    this.log = '';
    this.proc.stdout.on('data', (b) => { this.log += b; }); this.proc.stderr.on('data', (b) => { this.log += b; });
    for (let i = 0; ; i++) {
      if (this.proc.exitCode !== null) throw new Error('Firefox exited ' + this.proc.exitCode + ': ' + this.log.slice(-800));
      if (i > 120) throw new Error('no BiDi connection: ' + this.log.slice(-800));
      await sleep(500);
      try {
        this.ws = new WebSocket(`ws://127.0.0.1:${this.port}/session`);
        await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('no')); });
        break;
      } catch (e) { /* not up yet */ }
    }
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.waiting.has(m.id)) {
        const { resolve, reject } = this.waiting.get(m.id); this.waiting.delete(m.id);
        if (m.type === 'error') reject(Object.assign(new Error(m.error + ': ' + m.message), { bidi: m })); else resolve(m.result);
      } else if (m.type === 'event') this.events.push(m);
    };
    await this.send('session.new', { capabilities: {} });
    const tree = await this.send('browsingContext.getTree', {});
    this.context = tree.contexts[0].context;
  }

  send(method, params) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      setTimeout(() => { if (this.waiting.delete(id)) reject(new Error('timeout: ' + method)); }, 60000);
    });
  }

  // Goes to an address. A failed load (another block on the computer, a dead site) is not an error here:
  // the test looks at where the tab ended up.
  async go(url) {
    let error = null;
    try { await this.send('browsingContext.navigate', { context: this.context, url, wait: 'complete' }); } catch (e) { error = e.message; }
    await sleep(300);
    return { url: await this.url(), error };
  }

  async url() {
    const t = await this.send('browsingContext.getTree', { root: this.context, maxDepth: 0 });
    return t.contexts[0].url;
  }

  async eval(expression) {
    const r = await this.send('script.evaluate', { expression, target: { context: this.context }, awaitPromise: true, resultOwnership: 'none' });
    if (r.type === 'exception') throw new Error('page error: ' + JSON.stringify(r.exceptionDetails.text));
    return unpack(r.result);
  }

  async quit() {
    try { await this.send('browser.close', {}); } catch (e) { /* closing */ }
    await new Promise((r) => { if (this.proc.exitCode !== null) r(); else { this.proc.on('exit', r); setTimeout(r, 20000); } });
    try { this.proc.kill(); } catch (e) { /* gone */ }
    // The next start must not find this one still holding the profile.
    for (let i = 0; i < 60 && fs.existsSync(path.join(this.profile, 'parent.lock')); i++) {
      try { fs.unlinkSync(path.join(this.profile, 'parent.lock')); } catch (e) { /* still held */ }
      await sleep(500);
    }
    await sleep(1000);
  }
}

function unpack(v) {
  if (!v) return v;
  if (v.type === 'array') return v.value.map(unpack);
  if (v.type === 'object') return Object.fromEntries(v.value.map(([k, x]) => [typeof k === 'string' ? k : unpack(k), unpack(x)]));
  if (v.type === 'undefined' || v.type === 'null') return null;
  return v.value;
}

module.exports = { Firefox, makeProfile, sleep };
