// node tests/pac.js <pac file> [predictions]
const fs = require('fs');
eval(fs.readFileSync(process.argv[2], 'utf8') + ';globalThis.F=FindProxyForURL');
const pred = process.argv[3] === 'predictions';
const blocked = `betpandacasino.io www.betpandacasino.io BETPANDA.IO stake.com www.stake.com shuffle.com bet365.com roobet.com
 bc.game draftkings.com newbrand-casino77.xyz foo.bet pokerstars.com bet365.com. ${pred ? 'polymarket.com kalshi.com' : ''}`.trim().split(/\s+/);
const open = `www.google.com github.com youtube.com reddit.com alphabet.com tibet.net mistake.com between.com unsloth.ai innersloth.com
 givenotgamble.com www.givenotgamble.com gamblingtherapy.org www.gamblersanonymous.org 1800gambler.net ncpgambling.org gamban.com betblocker.org
 gamstop.co.uk gordonmoody.org.uk responsiblegambling.org stopgambling.org givedirectly.org againstmalaria.com localhost
 ${pred ? '' : 'polymarket.com clob.polymarket.com kalshi.com'}`.trim().split(/\s+/);
const bad = [...blocked.filter(h => F('', h) === 'DIRECT').map(h => 'should be blocked: ' + h), ...open.filter(h => F('', h) !== 'DIRECT').map(h => 'should be open: ' + h)];
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log(`ok: ${blocked.length} blocked, ${open.length} open`);
