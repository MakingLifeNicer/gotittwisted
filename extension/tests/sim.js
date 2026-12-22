// The extension's rule files, run the way declarativeNetRequest runs them, and the test sites
// of tests/pac.js. Shared by unit.js (which checks this against the real PAC file) and the
// browser tests (which check the browsers' own engines against this).
'use strict';
const fs = require('fs'), path = require('path');
const EXT = path.join(__dirname, '..'), REPO = path.join(EXT, '..');

const rules = (n) => JSON.parse(fs.readFileSync(path.join(EXT, 'src', 'rules', n + '.json'), 'utf8'));
const data = (n) => fs.readFileSync(path.join(REPO, 'data', n + '.txt'), 'utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && s[0] !== '#');

// Highest priority wins; at equal priority allow > block > redirect. Returns 'allow', 'block',
// 'redirect' or null for a page load.
const ORDER = { allow: 3, block: 2, redirect: 1 };
function browser(sets) {
  const list = [];
  for (const r of sets.flat()) {
    const c = r.condition;
    if (!c.resourceTypes.includes('main_frame')) continue;
    list.push({ p: r.priority, o: ORDER[r.action.type], t: r.action.type, d: c.requestDomains ? new Set(c.requestDomains) : null,
      sub: r.action.redirect && r.action.redirect.regexSubstitution,
      rx: c.regexFilter ? new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive ? '' : 'i') : null });
  }
  const run = (url0, depth = 0) => {
    // As a browser hands it to the rules: scheme and site name in lower case.
    const m = /^([a-z]+:\/\/)((?:[^/?#@]*@)?)([^/?#]*)([\s\S]*)$/i.exec(url0);
    const url = m[1].toLowerCase() + m[2] + m[3].toLowerCase() + m[4];
    const host = /^[a-z]+:\/\/(?:[^/?#@]*@)?([^/?#:]*)/i.exec(url)[1].toLowerCase();
    const parts = host.split('.'), parents = parts.map((_, i) => parts.slice(i).join('.'));
    let best = null;
    for (const r of list) {
      if (r.d && !parents.some((p) => r.d.has(p))) continue;
      if (r.rx && !r.rx.test(url)) continue;
      if (!best || r.p > best.p || (r.p === best.p && r.o > best.o)) best = r;
    }
    // A rewritten address (the final-dot rule) goes through the rules again.
    if (best && best.sub && depth < 3) return run(url.replace(best.rx, best.sub.replace(/\\(\d)/g, '$$$1')), depth + 1) || 'allow';
    return best ? best.t : null;
  };
  return run;
}
// The rule files background.js turns on (keep in step with sync() there).
function enabled(pred, hostAccess = true) {
  const names = ['gambling', hostAccess ? 'gambling_pages' : 'gambling_pages_plain'];
  names.push(...(pred ? ['predictions', hostAccess ? 'predictions_pages' : 'predictions_pages_plain'] : ['predictions_allow']));
  return names;
}
const SETS = ['gambling', 'gambling_pages', 'gambling_pages_plain', 'predictions', 'predictions_pages', 'predictions_pages_plain', 'predictions_allow'];
const forMode = (pred, hostAccess = true) => browser(enabled(pred, hostAccess).map(rules));

function pacLists(pred) {
  const js = fs.readFileSync(path.join(REPO, 'tests', 'pac.js'), 'utf8');
  const get = (name) => js.match(new RegExp('const ' + name + ' = `([\\s\\S]*?)`'))[1]
    .replace(/\$\{pred \? '([^']*)' : '([^']*)'\}/g, (_, a, b) => (pred ? a : b)).trim().split(/\s+/);
  return { blocked: get('blocked'), open: get('open') };
}

// Every listed site, a subdomain of each, the allow list and the tests/pac.js sites.
function allAddresses(pred) {
  const { blocked, open } = pacLists(pred);
  const hosts = new Set();
  for (const d of [...data('domains'), ...data('allow'), ...data('predictions')]) { hosts.add(d); hosts.add('www.' + d); }
  for (const h of [...blocked, ...open]) hosts.add(h.toLowerCase().replace(/\.$/, ''));
  hosts.delete('localhost');
  return [...hosts].sort().map((h) => 'https://' + h + '/');
}

// For the browsers' own engines: a page script that asks declarativeNetRequest.testMatchOutcome
// about each address, and the check of its answers against the rule above.
function engineScript(api, urls) {
  return `(async (urls) => { const out = [];
    for (const url of urls) { const r = await ${api}.declarativeNetRequest.testMatchOutcome({ url, type: 'main_frame' });
      out.push(r.matchedRules.map((m) => m.rulesetId + ':' + m.ruleId).join(' ')); }
    return JSON.stringify(out); })(${JSON.stringify(urls)})`;
}
function judgeEngine(urls, answers, pred) {
  const byId = {};
  for (const set of SETS) for (const r of rules(set)) byId[set + ':' + r.id] = r;
  const want = forMode(pred), differ = [];
  urls.forEach((url, i) => {
    let best = null;
    for (const key of answers[i].split(' ').filter(Boolean)) {
      const r = byId[key];
      if (!best || r.priority > best.priority || (r.priority === best.priority && ORDER[r.action.type] > ORDER[best.action.type])) best = r;
    }
    const got = best ? best.action.type : null, exp = want(url);
    const blocked = (a) => a === 'block' || a === 'redirect';
    if (blocked(got) !== blocked(exp) || (exp === 'redirect' && got !== 'redirect')) differ.push(url + ' engine=' + got + ' rule=' + exp);
  });
  return differ;
}

module.exports = { EXT, REPO, SETS, rules, data, browser, enabled, forMode, pacLists, allAddresses, engineScript, judgeEngine };
