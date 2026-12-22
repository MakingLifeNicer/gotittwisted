// node extension/tests/unit.js [off.pac on.pac]
// Runs the extension's rule files the way a browser does (JavaScript regexes, as Firefox) and
// checks them against tests/pac.js and, when given, the real PAC files that the Windows app
// writes with /pac (see real_pac.ps1). Then checks the dates in block.js.
'use strict';
const fs = require('fs'), path = require('path');
const { EXT, data, forMode, pacLists } = require('./sim.js');
const GIT = require(path.join(EXT, 'src', 'block.js'));
let fails = 0, oks = 0;
function check(name, ok, detail) {
  if (ok) { oks++; console.log('ok    ' + name); } else { fails++; console.log('FAIL  ' + name + (detail ? ': ' + detail : '')); }
}

const domains = data('domains'), allowList = data('allow'), predList = data('predictions');
const pacFiles = process.argv.slice(2);
if (pacFiles.length && pacFiles.length !== 2) { console.error('give two PAC files: predictions off, then on'); process.exit(2); }

for (const pred of [false, true]) {
  const sims = [forMode(pred, true), forMode(pred, false)];
  const blocks = (sim, url) => ['block', 'redirect'].includes(sim(url));
  const { blocked, open } = pacLists(pred);
  const tag = pred ? ' (prediction box ticked)' : ' (prediction box not ticked)';
  check('tests/pac.js sites blocked' + tag, blocked.every((h) => blocks(sims[0], 'https://' + h + '/')), blocked.filter((h) => !blocks(sims[0], 'https://' + h + '/')).join(' '));
  check('tests/pac.js sites open' + tag, open.every((h) => !blocks(sims[0], 'https://' + h + '/')), open.filter((h) => blocks(sims[0], 'https://' + h + '/')).join(' '));
  check('a page is shown the extension\'s own page' + tag, sims[0]('https://stake.com/') === 'redirect');
  check('without host access the page is still blocked, plainly' + tag, sims[1]('https://stake.com/') === 'block' && sims[1]('https://lucky-casino-77.com/') === 'block' && sims[1]('https://draftkings.com/') === 'block');
  if (pacFiles.length) {
    const F = new Function(fs.readFileSync(pacFiles[pred ? 1 : 0], 'utf8') + ';return FindProxyForURL')();
    const hosts = new Set([...domains, ...allowList, ...predList, ...blocked, ...open]);
    for (const d of [...domains, ...allowList, ...predList]) { hosts.add('www.' + d); hosts.add('a-1.b.' + d); }
    let n = 0; const differ = [];
    for (const h0 of hosts) {
      const h = h0.toLowerCase().replace(/\.$/, '');
      if (h === 'localhost') continue;
      const want = F('', h) !== 'DIRECT';
      for (const sim of sims) for (const url of ['https://' + h + '/', 'http://' + h + ':8080/x?y#z']) {
        n++;
        if (blocks(sim, url) !== want) differ.push(url);
      }
    }
    check(`agrees with the real PAC file from the Windows app on ${n} addresses` + tag, !differ.length, differ.slice(0, 10).join(' '));
  }
}

// ---- the dates -------------------------------------------------------------------------
const T0 = Date.UTC(2026, 11, 18, 12), D = GIT.DAY;
let s = GIT.block(null, 30, false, T0);
check('a new block starts now and ends 30 days later', s.started === '2026-12-18T12:00:00Z' && GIT.time(s.until) === T0 + 30 * D);
const end30 = GIT.time(s.until);
s = GIT.block(s, 7, false, T0 + D);
check('adding a week moves the end 7 days later, from the old end', GIT.time(s.until) === end30 + 7 * D);
s = GIT.block(s, 0, false, T0 + 2 * D);
check('adding 0 days never moves the end earlier', GIT.time(s.until) === end30 + 7 * D);
check('the start date stays when time is added', s.started === '2026-12-18T12:00:00Z');
let threw = null; try { GIT.remove(s, T0 + 10 * D); } catch (e) { threw = e.message; }
check('remove is refused before the end', /^You chose to stay blocked until \d+ \w+ 2027\.$/.test(threw || ''), threw);
check('not over before the end', !GIT.over(s, GIT.time(s.until) - 1));
check('over at the end', GIT.over(s, GIT.time(s.until)));
threw = null; try { GIT.remove(s, GIT.time(s.until)); } catch (e) { threw = e.message; }
check('remove allowed once the time is over', threw === null);
const late = GIT.time(s.until) + 3 * D;
const s2 = GIT.block(s, 7, false, late);
check('adding time after the end counts from now', GIT.time(s2.until) === late + 7 * D);
let p = GIT.block(null, 30, true, T0);
p = GIT.block(p, 7, false, T0 + D);
check('the prediction tick stays on until the block ends', p.predictions === true);
check('a new block after removal can leave predictions off', GIT.block(null, 7, false, T0).predictions === false);
let g = GIT.block(GIT.block(null, 30, false, T0), GIT.FOR_GOOD, false, T0 + D);
check('for good has no end', GIT.permanent(g) && g.until.startsWith('9999-12-31'));
g = GIT.block(g, 7, false, T0 + 2 * D);
check('a shorter time does not undo for good', GIT.permanent(g));
threw = null; try { GIT.remove(g, Date.UTC(9999, 11, 31, 1)); } catch (e) { threw = e.message; }
check('for good can never be removed, whatever the clock says', threw === 'You chose to block gambling for good.');
check('for good is never "over"', !GIT.over(g, Date.UTC(9999, 11, 31, 1)));
threw = null; try { GIT.remove(null, T0); } catch (e) { threw = e.message; }
check('remove is refused when nothing is on', threw === 'The block is not on.');
const cap = GIT.block(null, 1830, false, T0);
const capped = GIT.block(cap, 1830, false, T0);
check('the end is capped at 5 years from now, never earlier than before', GIT.time(capped.until) === GIT.time(cap.until) && GIT.time(cap.until) === Date.UTC(2031, 11, 18, 12));
threw = null; try { GIT.block(null, -5, false, T0); } catch (e) { threw = e.message; }
check('a made-up length is refused', threw === 'Pick a length.');
threw = null; try { GIT.block(null, '30', false, T0); } catch (e) { threw = e.message; }
check('a length must be a number of days', threw === 'Pick a length.');
const broken = { started: '2026-12-01T00:00:00Z', until: 'soon' };
check('a block with an unreadable end is never over', !GIT.over(broken, Date.UTC(9000, 0, 1)));
check('day 1 on the first day, day 2 a day later', GIT.day(s, T0) === 1 && GIT.day(s, T0 + D) === 2);
check('one window per day, at most 30', GIT.lit(s, T0 + 4 * D) === 5 && GIT.lit(s, T0 + 90 * D) === 30 && GIT.lit(null, T0) === 0);
check('amounts: 20, 1,000, 20,5, nonsense', GIT.number('20') === 20 && GIT.number('1,000') === 1000 && GIT.number('20,5') === 20.5 && GIT.number('abc') === 0 && GIT.number('-4') === 0);
check('money kept, as on Windows', GIT.kept(null, 0, T0) === 'See what you keep by not gambling'
  && GIT.kept(null, 50, T0) === 'That is 2,600 a year'
  && GIT.kept(GIT.block(null, 30, false, T0), 70, T0 + 14 * D) === 'About 140 not gambled so far');

console.log(fails ? `${fails} failed, ${oks} passed` : `all ${oks} passed`);
process.exit(fails ? 1 : 0);
