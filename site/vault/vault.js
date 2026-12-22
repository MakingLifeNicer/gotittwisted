/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* The money lock page. Plain JavaScript, no libraries, no server, no tracking.
   It talks only to the wallet in this browser (EIP-1193 / EIP-6963). Nothing is stored. */
(function () {
 'use strict';
 var M = window.MAKER, CHAINS = window.CHAINS, OPEN = window.OPEN; /* OPEN: networks where the lock is */
 var DAY = 86400, LONGEST = 366 * DAY; /* the contract allows five years; this page stops at one while the lock is new */
 var SEL = {make: '3b2f8b1e', where: 'd8b99a65', look: 'f826c035', madeBy: '47354281', paying: '63f1bd25', counts: '0568e65e',
  release: '19165587', delay: '39997d57', transfer: 'a9059cbb', balanceOf: '70a08231'};
 var ERRORS = {
  'e4656236': 'It isn\'t due yet. Nothing can take it out before its date.',
  'f9820cc1': 'There is nothing in the lock to pay out.',
  '4a636d30': 'Only the person the lock pays can move its date.',
  '8dc59921': 'The lock doesn\'t allow that date or schedule.',
  '8ac5ff0b': 'The payment was refused, by the coin\'s issuer or by the address it goes to. Nothing changed.'
 };

 var $ = function (id) { return document.getElementById(id); };
 var providers = [], heard = [], wallet = null, account = null, chainId = null, cfg = null, plan = null, seen = 0;

 /* ---------- small helpers ---------- */
 function strip(h) { return String(h).replace(/^0x/, ''); }
 function word(n) { return BigInt(n).toString(16).padStart(64, '0'); }
 function addrWord(a) { return strip(a || '0').toLowerCase().padStart(64, '0'); }
 function readWord(d, i) { return BigInt('0x' + (strip(d).slice(64 * i, 64 * i + 64) || '0')); }
 function readAddr(d, i) { return '0x' + strip(d).slice(64 * i + 24, 64 * i + 64); }
 function short(a) { return a.slice(0, 6) + '…' + a.slice(-4); }
 function same(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }
 function zero(a) { return /^0x0{40}$/i.test(a); }
 function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
 function say(text) { var e = new Error(text); e.ours = true; return e; }
 /* 1250.5 is shown as "1 250.5": a comma or a dot between thousands means different things in different countries. */
 function plain(v, dec) { var s = v.toString().padStart(dec + 1, '0'), f = s.slice(s.length - dec).replace(/0+$/, ''); return s.slice(0, s.length - dec) + (f ? '.' + f : ''); }
 function fmt(v, dec) { var p = plain(v, dec).split('.'); return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f') + (p[1] ? '.' + p[1] : ''); }
 function parseAmount(str, dec) {
  var s = String(str).trim();
  if (!s) throw say('Type an amount, like 25 or 12.50.');
  if (!/^\d+([.,]\d+)?$/.test(s)) throw say('Write the amount with digits only and one dot for the cents, like 1250 or 12.50.');
  var p = s.split(/[.,]/), f = p[1] || '';
  if (f.length === 3 && !/^0+$/.test(p[0]) && p[0].length <= 3) throw say('Is that ' + p[0] + f + ', or ' + p[0] + ' and a bit? For the big one write ' + p[0] + f + '. For the small one add a zero: ' + p[0] + '.' + f + '0.');
  if (f.replace(/0+$/, '').length > dec) throw say('That has too many digits after the dot for this coin.');
  var v = BigInt(p[0]) * 10n ** BigInt(dec) + BigInt((f + '0'.repeat(dec)).slice(0, dec) || '0');
  if (v <= 0n) throw say('Type an amount, like 25 or 12.50.');
  return v;
 }
 function local(ts) { return new Date(Number(ts) * 1000).toLocaleString(undefined, {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'}); }
 function utc(ts) { return new Date(Number(ts) * 1000).toLocaleString('en-GB', {timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'}) + ' UTC'; }
 function isoDay(ts) { var d = new Date(Number(ts) * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

 /* Keccak-256, used only for the spelling check built into addresses (EIP-55). */
 function keccak(text) {
  var L = (1n << 64n) - 1n, rot = function (x, n) { n = BigInt(n); return n ? ((x << n) | (x >> (64n - n))) & L : x; };
  var s = Array(25).fill(0n), b = new Uint8Array(136), i, r, x, y, t, lfsr = 1;
  for (i = 0; i < text.length; i++) b[i] = text.charCodeAt(i); /* short text only: always one block */
  b[text.length] ^= 1; b[135] ^= 128;
  for (i = 0; i < 136; i++) s[i >> 3] ^= BigInt(b[i]) << BigInt(8 * (i % 8));
  for (r = 0; r < 24; r++) {
   var c = [0, 1, 2, 3, 4].map(function (k) { return s[k] ^ s[k + 5] ^ s[k + 10] ^ s[k + 15] ^ s[k + 20]; });
   for (x = 0; x < 5; x++) { var d = c[(x + 4) % 5] ^ rot(c[(x + 1) % 5], 1); for (y = 0; y < 25; y += 5) s[x + y] ^= d; }
   x = 1; y = 0; var cur = s[1];
   for (t = 0; t < 24; t++) { var ny = (2 * x + 3 * y) % 5; x = y; y = ny; var keep = s[x + 5 * y]; s[x + 5 * y] = rot(cur, ((t + 1) * (t + 2) / 2) % 64); cur = keep; }
   for (y = 0; y < 25; y += 5) { var row = s.slice(y, y + 5); for (x = 0; x < 5; x++) s[x + y] = row[x] ^ (~row[(x + 1) % 5] & L & row[(x + 2) % 5]); }
   for (i = 0; i < 7; i++) { if (lfsr & 1) s[0] ^= 1n << BigInt((1 << i) - 1); lfsr = (lfsr << 1) ^ (lfsr & 128 ? 0x171 : 0); }
  }
  for (var out = '', k = 0; k < 32; k++) out += Number((s[k >> 3] >> BigInt(8 * (k % 8))) & 255n).toString(16).padStart(2, '0');
  return out;
 }
 /* 'bad', 'plain' (no capitals, so nothing to check the spelling with) or 'good' */
 function spelling(a) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return 'bad';
  var h = a.slice(2), low = h.toLowerCase();
  if (h === low || h === h.toUpperCase()) return /[a-f]/i.test(h) ? 'plain' : 'good';
  var k = keccak(low);
  for (var i = 0; i < 40; i++) if (/[a-f]/.test(low[i]) && (parseInt(k[i], 16) > 7) !== (h[i] !== low[i])) return 'bad';
  return 'good';
 }

 /* ---------- talking to the wallet ---------- */
 function rpc(method, params) { return wallet.request({method: method, params: params || []}); }
 function read(to, data) { return rpc('eth_call', [{to: to, data: '0x' + data}, 'latest']); }
 function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
 async function hasCode(a) { return !/^0x0?$/.test(String(await rpc('eth_getCode', [a, 'latest']))); }
 async function held(asset, who) { return asset ? readWord(await read(asset, SEL.balanceOf + addrWord(who)), 0) : BigInt(await rpc('eth_getBalance', [who, 'latest'])); }
 async function chainNow() { return Number(BigInt((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp)); }
 function errorText(e) {
  if (!e) return 'Something went wrong.';
  if (e.ours) return e.message;
  if (e.code === 4001) return 'You said no in your wallet. Nothing was sent.';
  var blob = ''; try { blob = JSON.stringify(e, Object.getOwnPropertyNames(e)); } catch (x) {}
  var m = blob.match(/0x[0-9a-f]{8}/gi) || [];
  for (var i = 0; i < m.length; i++) { var k = m[i].slice(2).toLowerCase(); if (ERRORS[k]) return ERRORS[k]; }
  if (/insufficient funds/i.test(blob)) return 'There isn\'t enough ' + (cfg ? cfg.coin : 'coin') + ' in this wallet for the network fee.';
  return 'The wallet or the network said: ' + (e.message || 'an error with no message') + '.';
 }

 /* Does a list of steps, one transaction each. A step counts as done when the network shows its result, not when
    the wallet says so. While something we sent may still be on its way, it is never sent a second time: pressing
    the button again only looks again. */
 async function run(job, ui) {
  if (job.busy) return;
  job.busy = true;
  try {
   for (var i = 0; i < job.steps.length; i++) {
    var s = job.steps[i];
    ui.step(i);
    if (!s.sent) {
     await onSame(job, true);
     if (await s.done()) continue;
     var tx = {from: job.from, to: s.to, data: '0x' + s.data, value: '0x' + BigInt(s.value || 0).toString(16)};
     try { await rpc('eth_call', [tx, 'latest']); } /* ask first, so a refusal is explained before anyone signs */
     catch (e) { await wait(2500); await rpc('eth_call', [tx, 'latest']); } /* the wallet's network node can lag a moment */
     ui.say(s.ask);
     await onSame(job, true);
     s.sent = await rpc('eth_sendTransaction', [Object.assign({chainId: '0x' + Number(job.chain).toString(16)}, tx)]);
     s.nonce = null;
    }
    ui.say('Sent. Waiting for the network…', s.sent);
    await landed(job, s);
   }
   ui.step(job.steps.length);
   job.finished = true;
  } finally { job.busy = false; }
 }
 async function onSame(job, person) {
  var c = String(Number(BigInt(await rpc('eth_chainId'))));
  if (c !== job.chain) throw say('Your wallet is on another network now. Switch it back to ' + CHAINS[job.chain].name + ' to go on.');
  if (person && !same((await rpc('eth_accounts'))[0] || '', job.from)) throw say('Your wallet is on another account now. Switch it back to ' + short(job.from) + ' to go on.');
 }
 async function landed(job, s) {
  for (var end = Date.now() + 180000; Date.now() < end; await wait(1500)) {
   await onSame(job);
   if (await s.done()) return;
   var r = await rpc('eth_getTransactionReceipt', [s.sent]).catch(function () { return null; });
   if (r && r.status === '0x0') { s.sent = null; throw say('It failed on the network and nothing moved. Only the network fee was used.'); }
   if (s.nonce === null) { var t = await rpc('eth_getTransactionByHash', [s.sent]).catch(function () { return null; }); if (t && t.nonce) s.nonce = Number(BigInt(t.nonce)); }
   if (!r && s.nonce !== null && Number(BigInt(await rpc('eth_getTransactionCount', [job.from, 'latest']))) > s.nonce) {
    await wait(4000); if (await s.done()) return; /* sped up in the wallet: another number, the same result */
    s.sent = null; throw say('Your wallet cancelled or replaced it, and nothing arrived.');
   }
  }
  throw say('The network hasn\'t confirmed it yet. It can still go through, so don\'t send it again from your wallet. Look again in a few minutes.');
 }
 function txLink(box, hash) {
  if (!hash) return;
  box.appendChild(document.createTextNode(' '));
  if (cfg && cfg.explorer && /^0x[0-9a-f]{64}$/i.test(hash)) { var a = el('a', null, 'See it on the network'); a.href = cfg.explorer + '/tx/' + hash; a.target = '_blank'; a.rel = 'noopener noreferrer'; box.appendChild(a); }
  else box.appendChild(el('code', null, 'Transaction ' + hash));
 }

 /* ---------- step 1: find and connect a wallet ---------- */
 function addProvider(d) {
  if (!d || !d.provider || !d.info || providers.some(function (p) { return p.provider === d.provider; })) return;
  providers.push(d);
  drawWallets();
 }
 window.addEventListener('eip6963:announceProvider', function (e) { addProvider(e.detail); });
 window.dispatchEvent(new Event('eip6963:requestProvider'));
 setTimeout(function () {
  if (!providers.length && window.ethereum) addProvider({info: {uuid: 'injected', name: 'the wallet in this browser'}, provider: window.ethereum});
  drawWallets();
 }, 700);

 function onThisPc() { return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname); }
 if (OPEN.length || onThisPc()) $('notopen').hidden = true;

 function drawWallets() {
  if (account) return;
  var list = $('wallet-list'); list.textContent = '';
  if (!OPEN.length && !onThisPc()) { $('wallet-msg').textContent = 'The lock isn\'t open yet, so there is nothing to connect to. When it opens, you\'ll connect your wallet here.'; return; }
  if (!providers.length) {
   $('wallet-msg').textContent = 'There\'s no wallet in this browser. Add a wallet extension on a computer, or open this page inside your wallet app\'s own browser on a phone.';
   return;
  }
  $('wallet-msg').textContent = providers.length > 1 ? 'Choose the wallet to use:' : 'Connect to see your locks or make a new one. Connecting shows this page your address. It isn\'t sent to us.';
  providers.forEach(function (p) {
   var b = el('button', 'btn alt'); b.type = 'button';
   if (p.info.icon && /^data:image\//.test(p.info.icon)) { var i = el('img'); i.src = p.info.icon; i.alt = ''; b.appendChild(i); }
   b.appendChild(document.createTextNode('Connect ' + p.info.name));
   b.addEventListener('click', function () { connect(p); });
   list.appendChild(b);
  });
 }

 async function connect(p) {
  wallet = p.provider;
  try { account = (await rpc('eth_requestAccounts'))[0] || null; }
  catch (e) { $('wallet-msg').textContent = errorText(e); return; }
  if (wallet.on && heard.indexOf(wallet) < 0) {
   heard.push(wallet);
   var from = wallet;
   wallet.on('accountsChanged', function (a) { if (wallet === from) { account = a[0] || null; changed(); } });
   wallet.on('chainChanged', function () { if (wallet === from) changed(); });
  }
  checkChain();
 }
 /* Another account or network: whatever was being prepared is thrown away. Only something already sent stays on screen. */
 function changed() {
  seen++;
  if (plan && !plan.finished && (plan.busy || plan.steps.some(function (s) { return s.sent; }))) return;
  plan = null;
  checkChain();
 }

 async function checkChain() {
  var me = ++seen;
  ['make', 'review', 'progress', 'receipt', 'mine'].forEach(function (s) { $(s).hidden = true; });
  var body = $('wallet-msg'), list = $('wallet-list'); list.textContent = '';
  if (!account) { drawWallets(); return; }
  var who = 'Connected: ' + short(account), id, code;
  try {
   id = String(Number(BigInt(await rpc('eth_chainId'))));
   code = CHAINS[id] ? String(await rpc('eth_getCode', [M.address, 'latest'])).toLowerCase() : '';
  } catch (e) { if (me === seen) body.textContent = errorText(e); return; }
  if (me !== seen) return;
  chainId = id; cfg = CHAINS[id];
  if (!cfg) {
   body.textContent = who + '. This page doesn\'t know the network your wallet is on (number ' + id + '). Switch to one of these:';
   offerSwitch(list); return;
  }
  if (/^0x0?$/.test(code)) {
   body.textContent = who + ' on ' + cfg.name + '. The lock isn\'t on ' + cfg.name + ' yet, so nothing can be locked there.';
   offerSwitch(list); return;
  }
  if (code !== M.runtime) {
   body.textContent = who + ' on ' + cfg.name + '. Something else is at the lock\'s address on this network. Don\'t use it, and don\'t send anything there.';
   return;
  }
  body.textContent = who + ' on ' + cfg.name + '. The code there is exactly the code this page expects.';
  fillAssets();
  $('make').hidden = false;
  loadMine();
 }

 function offerSwitch(list) {
  Object.keys(CHAINS).forEach(function (id) {
   var c = CHAINS[id];
   if (id === chainId || (c.local ? !onThisPc() : OPEN.indexOf(Number(id)) < 0)) return;
   var b = el('button', 'btn alt', 'Switch to ' + c.name); b.type = 'button';
   b.addEventListener('click', async function () {
    try { await rpc('wallet_switchEthereumChain', [{chainId: '0x' + Number(id).toString(16)}]); }
    catch (e) { $('wallet-msg').textContent = errorText(e) + ' You can also switch networks inside the wallet.'; }
   });
   list.appendChild(b);
  });
 }

 /* ---------- step 2: the form ---------- */
 /* The coins this page knows: address '' is the network's own coin. Anything else gets null. */
 function coin(a) {
  if (!a || zero(a)) return {symbol: cfg.coin, decimals: cfg.decimals, address: '', most: cfg.most, own: true};
  return cfg.tokens.filter(function (t) { return same(t.address, a); })[0] || null;
 }
 function most(c) { return BigInt(Math.round(c.most * 1000)) * 10n ** BigInt(c.decimals) / 1000n; }
 function fillAssets() {
  var s = $('asset'), was = s.value; s.textContent = '';
  var o = el('option', null, cfg.coin + ' (this network\'s own coin)'); o.value = ''; s.appendChild(o);
  cfg.tokens.forEach(function (t) { var x = el('option', null, t.symbol); x.value = t.address; s.appendChild(x); });
  if (coin(was)) s.value = was; if (s.selectedIndex < 0) s.selectedIndex = 0;
  if (!$('day').value) $('day').value = isoDay(Date.now() / 1000 + 30 * DAY);
  showBalance(); whenSummary();
 }
 async function showBalance() {
  var c = coin($('asset').value), out = $('balance'), me = seen; out.textContent = '';
  $('most').textContent = 'While the lock is new, this page takes ' + fmt(most(c), c.decimals) + ' ' + c.symbol + ' at most, for a year at most.';
  try { var b = await held(c.address, account); if (me === seen && c === coin($('asset').value)) out.textContent = 'You have ' + fmt(b, c.decimals).replace(/(\.\d{6})\d+$/, '$1') + ' ' + c.symbol; } catch (e) {}
 }
 function schedule() {
  var kind = document.querySelector('input[name=kind]:checked').value, day = $('day').value, time = $('time').value || '12:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return {err: 'Choose a day.'};
  var first = Math.floor(new Date(day + 'T' + time).getTime() / 1000);
  if (!isFinite(first)) return {err: 'That day isn\'t a date.'};
  if (kind === 'once') return {first: first, every: 0, parts: 1, end: first};
  var every = Number($('every').value), parts = Number($('parts').value);
  if (!(every >= 1 && every <= 365 && every % 1 === 0)) return {err: 'The gap between parts must be a whole number of days, from 1 to 365.'};
  if (!(parts >= 2 && parts <= 366 && parts % 1 === 0)) return {err: 'An allowance needs a whole number of parts, 2 or more.'};
  return {first: first, every: every * DAY, parts: parts, end: first + (parts - 1) * every * DAY};
 }
 function whenSummary() {
  var allow = document.querySelector('input[name=kind]:checked').value === 'allowance';
  $('allow-rows').hidden = !allow;
  $('day-label').textContent = allow ? 'First part on' : 'The day';
  var s = schedule(), t = $('when-sum');
  if (s.err) { t.textContent = s.err; return; }
  t.textContent = allow ? s.parts + ' parts, one every ' + (s.every / DAY) + ' days, from ' + local(s.first) + ' to ' + local(s.end) + '.' : 'It comes back on ' + local(s.first) + '.';
 }
 $('asset').addEventListener('change', showBalance);
 ['day', 'time', 'every', 'parts'].forEach(function (id) { $(id).addEventListener('input', whenSummary); });
 document.querySelectorAll('input[name=kind]').forEach(function (r) { r.addEventListener('change', whenSummary); });
 document.querySelectorAll('input[name=to]').forEach(function (r) { r.addEventListener('change', function () { $('to-row').hidden = $('sure-row').hidden = r.value !== 'other' || !r.checked; }); });

 $('make').addEventListener('submit', async function (ev) {
  ev.preventDefault();
  var err = $('make-err'), me = seen, b = $('check'); err.textContent = ''; b.disabled = true;
  try {
   var p = await buildPlan();
   if (me !== seen) throw say('Your wallet changed while this was being checked. Look at the form again.');
   plan = p; drawReview();
  } catch (e) { err.textContent = errorText(e); }
  b.disabled = false;
 });

 async function buildPlan() {
  var from = account, chain = chainId, c = coin($('asset').value), amount = parseAmount($('amount').value, c.decimals);
  if (amount > most(c)) throw say('While the lock is new, this page takes ' + fmt(most(c), c.decimals) + ' ' + c.symbol + ' at most.');
  var bal = await held(c.address, from);
  if (amount > bal) throw say('This wallet has only ' + fmt(bal, c.decimals) + ' ' + c.symbol + '.');
  var s = schedule(); if (s.err) throw say(s.err);
  if (amount < BigInt(s.parts)) throw say('That is too little to split into ' + s.parts + ' parts.');
  var now = await chainNow();
  if (s.first < now + 3600) throw say('The day must be at least an hour from now.');
  if (s.end > now + LONGEST) throw say('While the lock is new, the last day must be within a year from today.');
  var other = document.querySelector('input[name=to]:checked').value === 'other', to = other ? $('toaddr').value.trim() : from, sp = spelling(to);
  if (other) {
   if (sp === 'bad') throw say('There\'s a mistake in that address. Copy it again from the wallet it belongs to.');
   if (zero(to) || same(to, M.address) || cfg.tokens.some(function (t) { return same(t.address, to); })) throw say('That isn\'t a person\'s address. Money sent there would be lost.');
   var code = String(await rpc('eth_getCode', [to, 'latest']));
   if (!/^0x0?$/.test(code) && !/^0xef0100/i.test(code)) throw say('That address is a program, not a person\'s wallet. This page only pays wallets.');
   if (!$('sure').checked) throw say('Tick the box about the address first.');
  }
  var n = [].map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  var terms = addrWord(to) + addrWord(c.address) + word(s.first) + word(s.every) + word(s.parts) + word('0x' + n);
  var at = readAddr(await read(M.address, SEL.where + addrWord(from) + terms), 0);
  if (zero(at) || await hasCode(at)) throw say('The network gave an answer that doesn\'t fit. Try again.');
  var make = {to: M.address, data: SEL.make + terms, value: c.own ? amount : 0n, done: function () { return hasCode(at); }};
  var gas = BigInt(await rpc('eth_estimateGas', [{from: from, to: make.to, data: '0x' + make.data, value: '0x' + make.value.toString(16)}])) + (c.own ? 0n : 70000n);
  var fee = gas * BigInt(await rpc('eth_gasPrice')), purse = c.own ? bal - amount : await held('', from);
  if (purse < fee * 3n / 2n) throw say('Keep a little ' + cfg.coin + ' in this wallet for the network fee, about ' + roughly(fee) + '.');
  make.ask = c.own ? 'Check your wallet and sign. After this there is no undo.' : 'Check your wallet and sign. This makes the lock. No money moves yet.';
  var steps = [make];
  if (!c.own) steps.push({to: c.address, data: SEL.transfer + addrWord(at) + word(amount), ask: 'Check your wallet and sign again. This sends the money into your lock. After this there is no undo.',
   done: async function () { return await held(c.address, at) >= amount; }});
  return {steps: steps, from: from, chain: chain, c: c, amount: amount, to: to, other: other, spelled: sp, s: s, fee: fee, at: at};
 }
 function roughly(fee) { return (Number(fee) / Math.pow(10, cfg.decimals)).toLocaleString('en-GB', {maximumSignificantDigits: 2, useGrouping: false}) + ' ' + cfg.coin; }

 /* ---------- step 3: review and type to confirm ---------- */
 function row(dl, k, v, sub) {
  var dd = el('dd', null, v);
  (sub || []).forEach(function (x) { if (x) dd.appendChild(el('span', 'small', x)); });
  dl.appendChild(el('dt', null, k)); dl.appendChild(dd);
 }
 function scheduleRows(dl, s) {
  if (s.parts === 1) { row(dl, 'Comes back', local(s.first), [utc(s.first)]); return; }
  row(dl, 'Comes back', s.parts + ' equal parts, one every ' + (s.every / DAY) + ' days');
  row(dl, 'First part', local(s.first), [utc(s.first)]);
  row(dl, 'Last part', local(s.end), [utc(s.end)]);
 }
 function typed(input, button, phrase) {
  input.value = ''; button.disabled = true;
  input.oninput = function () { button.disabled = input.value.trim().replace(/\s+/g, ' ').toLowerCase() !== phrase.toLowerCase(); };
 }
 function drawReview() {
  var p = plan, dl = $('sum'); dl.textContent = '';
  row(dl, 'Amount', fmt(p.amount, p.c.decimals) + ' ' + p.c.symbol, [p.s.parts > 1 && 'About ' + fmt(p.amount / BigInt(p.s.parts), p.c.decimals) + ' ' + p.c.symbol + ' each part']);
  row(dl, 'Coin', p.c.own ? cfg.coin + ', this network\'s own coin' : p.c.symbol, [p.c.address]);
  row(dl, 'Network', cfg.name);
  row(dl, 'Comes back to', p.to, [p.other ? 'Someone else\'s address. It can never be changed.' : 'Your own address, the one connected now. It can never be changed.', p.other && p.spelled === 'plain' && 'This address has no capital letters, so the page can\'t check it for typing mistakes. Compare every character.']);
  scheduleRows(dl, p.s);
  row(dl, 'Network fee', 'About ' + roughly(p.fee), ['Paid to the network, not to us.' + (p.c.own ? '' : ' You\'ll sign twice: once to make the lock, once to send the money into it.')]);
  if (p.c.freeze) row(dl, 'Be aware', 'The company behind ' + p.c.symbol + ' can freeze it', ['If it freezes your lock or your address, you may never get the money.']);
  row(dl, 'Your lock\'s address', p.at, ['A contract of its own. It will hold only this money.']);
  var phrase = 'lock ' + plain(p.amount, p.c.decimals) + ' ' + p.c.symbol + ' until ' + isoDay(p.s.end);
  $('phrase').textContent = phrase; typed($('confirm'), $('go'), phrase);
  $('make').hidden = true; $('review').hidden = false; $('review-h').focus();
 }
 $('back').addEventListener('click', function () { plan = null; $('review').hidden = true; $('make').hidden = false; $('amount').focus(); });

 /* ---------- step 4: sign and wait ---------- */
 $('go').addEventListener('click', go);
 $('retry').addEventListener('click', go);
 $('leave').addEventListener('click', function () { plan = null; checkChain(); });
 async function go() {
  var p = plan, msg = $('progress-msg'); if (!p) return;
  var names = p.c.own ? ['Lock the money'] : ['Make the lock', 'Send ' + fmt(p.amount, p.c.decimals) + ' ' + p.c.symbol + ' into it'], at = 0;
  function ticks(bad) { var ol = $('ticks'); ol.textContent = ''; names.forEach(function (n, i) { ol.appendChild(el('li', i < at ? 'done' : i === at ? (bad ? 'bad' : 'now') : '', n + (i < at ? ' ✓' : ''))); }); }
  $('review').hidden = true; $('progress').hidden = false; $('retry').hidden = $('leave').hidden = true; msg.textContent = 'One moment…'; $('progress-h').focus();
  try {
   await run(p, {step: function (i) { at = i; ticks(); }, say: function (t, hash) { msg.textContent = t; txLink(msg, hash); }});
   if (plan === p) showReceipt(p);
  } catch (e) {
   if (plan !== p) return;
   ticks(true);
   var sent = p.steps[at] && p.steps[at].sent;
   msg.textContent = errorText(e) + (at === 1 && !sent ? ' The lock is made but it\'s empty, and the money is still in your wallet. You can send it now, or later from "Your locks".' : '');
   txLink(msg, sent);
   $('retry').textContent = sent ? 'Look again' : 'Try again';
   $('retry').hidden = $('leave').hidden = false;
  }
 }
 var saved = {text: '', name: ''};
 function showReceipt(p) {
  var dl = $('rsum'), hash = p.steps.map(function (s) { return s.sent; }).filter(Boolean).pop() || ''; dl.textContent = '';
  row(dl, 'Your lock\'s address', p.at);
  row(dl, 'Network', cfg.name + ' (number ' + chainId + ')');
  row(dl, 'Locked', fmt(p.amount, p.c.decimals) + ' ' + p.c.symbol);
  row(dl, 'Comes back to', p.to);
  scheduleRows(dl, p.s);
  if (hash) row(dl, 'Transaction', hash);
  saved.name = 'money-lock-' + p.at.slice(2, 10) + '.txt';
  saved.text = ['Got It Twisted: your money lock', '',
   'Lock address:  ' + p.at, 'Network:       ' + cfg.name + ' (number ' + chainId + ')',
   'Locked:        ' + plain(p.amount, p.c.decimals) + ' ' + p.c.symbol + (p.c.own ? '' : ' (coin address ' + p.c.address + ')'),
   'Comes back to: ' + p.to,
   p.s.parts === 1 ? 'Date:          ' + utc(p.s.first) : 'Dates:         ' + p.s.parts + ' parts, one every ' + (p.s.every / DAY) + ' days, ' + utc(p.s.first) + ' to ' + utc(p.s.end),
   hash ? 'Transaction:   ' + hash : '', '',
   'To get it out if our page is gone: once it is due, send a transaction of 0 ' + cfg.coin + ' from any wallet to the',
   'lock address, with this as its data (also called "hex data"):', '', '0x' + SEL.release + addrWord(p.c.address), '',
   'The money can only go to the address above, whoever sends it. Nobody can take it out earlier.',
   'Anyone who says they can is a thief.'].join('\r\n');
  $('progress').hidden = true; $('receipt').hidden = false; $('receipt-h').focus();
  loadMine();
 }
 $('save').addEventListener('click', function () {
  var a = el('a'); a.href = URL.createObjectURL(new Blob([saved.text], {type: 'text/plain'})); a.download = saved.name;
  document.body.appendChild(a); a.click(); a.remove();
 });
 $('print').addEventListener('click', function () { window.print(); });
 $('another').addEventListener('click', function () { plan = null; $('receipt').hidden = true; $('make').hidden = false; $('amount').value = ''; showBalance(); });

 /* ---------- your locks ---------- */
 $('reload').addEventListener('click', loadMine);
 var mineRun = 0;
 async function loadMine() {
  if (!account || !cfg) return;
  var me = ++mineRun, n;
  $('mine').hidden = false;
  try { n = await read(M.address, SEL.counts + addrWord(account)); }
  catch (e) { if (me === mineRun) $('by').textContent = 'The list couldn\'t be read. Press Refresh.'; return; }
  if (me !== mineRun) return;
  $('others').hidden = !readWord(n, 1); $('others-n').textContent = String(readWord(n, 1));
  list($('by'), SEL.madeBy, Number(readWord(n, 0)), 'You haven\'t made a lock on ' + cfg.name + ' with this address.', me);
  list($('for'), SEL.paying, Number(readWord(n, 1)), '', me);
 }
 /* Newest first, ten at a time. */
 async function list(box, sel, left, none, me) {
  box.textContent = '';
  if (!left) { if (none) box.appendChild(el('p', 'small', none)); return; }
  var more = el('button', 'btn alt', 'Show older locks'); more.type = 'button'; box.appendChild(more);
  async function next() {
   more.disabled = true;
   var start = Math.max(0, left - 10), who = account;
   try {
    var d = await read(M.address, sel + addrWord(who) + word(start) + word(left - start)), now = await chainNow(), at = [];
    for (var i = Number(readWord(d, 1)) - 1; i >= 0; i--) at.push(readAddr(d, 2 + i));
    /* Each lock is read on its own: one strange lock can't hide the others. */
    var cards = await Promise.all(at.map(function (a) { return card(a, now).catch(function () { var c = el('article', 'lock'); c.appendChild(el('p', null, 'This lock couldn\'t be read just now. Press Refresh.')); c.appendChild(place(a)); return c; }); }));
    if (me !== mineRun) return;
    cards.forEach(function (c) { box.insertBefore(c, more); });
    left = start;
   } catch (e) { if (me === mineRun) box.insertBefore(el('p', 'err', 'The list couldn\'t be read. Press Refresh.'), more); }
   more.disabled = false; more.hidden = !left;
  }
  more.addEventListener('click', next);
  await next();
 }
 function place(a) {
  var p = el('p', 'meta', 'Lock address '), x = el(cfg.explorer ? 'a' : 'span', 'mono', a);
  if (cfg.explorer) { x.href = cfg.explorer + '/address/' + a; x.target = '_blank'; x.rel = 'noopener noreferrer'; }
  p.appendChild(x); return p;
 }
 async function look(a) {
  var d = await read(M.address, SEL.look + addrWord(a));
  return {at: a, to: readAddr(d, 0), asset: readAddr(d, 1), every: Number(readWord(d, 2)), partsLeft: Number(readWord(d, 3)), next: Number(readWord(d, 4)), ends: Number(readWord(d, 5)), latest: Number(readWord(d, 6))};
 }
 async function card(a, now) {
  var l = await look(a), c = coin(l.asset), box = el('article', 'lock'), top = el('div', 'top'), mine = same(l.to, account);
  box.appendChild(top);
  if (!c) { /* a stranger can invent a coin with any name, so its name is never shown */
   top.appendChild(el('span', 'amt', 'A coin this page doesn\'t know'));
   box.appendChild(el('p', 'meta', 'Anyone can make a coin with any name. If you didn\'t expect this, leave it alone: it can\'t take anything from you.'));
   box.appendChild(place(a)); return box;
  }
  var have = await held(c.address, a), money = function (v) { return fmt(v, c.decimals) + ' ' + c.symbol; }, whom = mine ? 'you' : short(l.to);
  var due = now >= l.next, state = !have ? (l.partsLeft ? 'Empty' : 'Paid out') : due ? 'Due now' : 'Locked';
  top.appendChild(el('span', 'amt', have || l.partsLeft ? money(have) : c.symbol));
  top.appendChild(el('span', {Empty: 'tag', 'Paid out': 'tag kept', 'Due now': 'tag sun', Locked: 'tag'}[state], state));
  if (state === 'Paid out') box.appendChild(el('p', null, 'Everything went to ' + whom + '.'));
  else if (state === 'Empty') box.appendChild(el('p', null, 'There is no money in this lock. It would pay ' + whom + ' on ' + local(l.next) + '.'));
  else {
   box.appendChild(el('p', null, (due ? 'It was due on ' : l.partsLeft > 1 ? 'Next part: ' : 'Comes back: ') + local(l.next) + (due ? '.' : '')));
   if (l.partsLeft > 1) box.appendChild(el('p', 'meta', l.partsLeft + ' parts left, one every ' + (l.every / DAY) + ' days. The last is on ' + local(l.ends) + '.'));
   box.appendChild(el('p', 'meta', 'It pays ' + whom + ', and nobody else.'));
  }
  box.appendChild(place(a));
  if (due && have) {
   var parts = l.partsLeft > 1 ? Math.min(l.partsLeft, 1 + Math.floor((now - l.next) / l.every)) : l.partsLeft;
   box.appendChild(payButton(l, c, parts === l.partsLeft ? have : have * BigInt(parts) / BigInt(l.partsLeft), whom));
  }
  if (now >= l.ends) { /* another coin sent here by mistake comes out after the last date */
   var rest = [coin('')].concat(cfg.tokens).filter(function (t) { return t !== c && !(t.own && c.own); });
   for (var i = 0; i < rest.length; i++) { var h = await held(rest[i].address, a); if (h) box.appendChild(payButton(l, rest[i], h, whom)); }
  }
  if (l.partsLeft && !due) {
   box.appendChild(addBox(l, c, have, money));
   if (mine) box.appendChild(laterBox(l, now));
  }
  return box;
 }
 function payButton(l, c, amount, whom) {
  var d = el('div', 'act'), b = el('button', 'btn', 'Release ' + fmt(amount, c.decimals) + ' ' + c.symbol + ' to ' + whom), was = l.partsLeft; b.type = 'button';
  d.appendChild(b);
  simple(d, b, {to: l.at, data: SEL.release + addrWord(c.address), ask: 'Check your wallet and sign. The money goes to ' + (whom === 'you' ? 'you' : l.to) + '.',
   done: async function () { return !(await held(c.address, l.at)) || (was > 0 && (same(c.address || '0x' + '0'.repeat(40), l.asset)) && (await look(l.at)).partsLeft < was); }});
  return d;
 }
 /* One button, one transaction. */
 function simple(box, b, step) {
  var out = el('p', 'small'), job = null, label = b.textContent; out.setAttribute('role', 'status'); box.appendChild(out);
  b.addEventListener('click', async function () {
   job = job || {steps: [step], from: account, chain: chainId};
   if (!step.sent) { job.from = account; job.chain = chainId; }
   b.disabled = true; out.className = 'small'; out.textContent = 'One moment…';
   try { await run(job, {step: function () {}, say: function (t, h) { out.textContent = t; txLink(out, h); }}); out.textContent = 'Done.'; loadMine(); }
   catch (e) { out.className = 'err'; out.textContent = errorText(e); txLink(out, step.sent); b.textContent = step.sent ? 'Look again' : label; b.disabled = false; }
  });
 }
 /* Shows what will happen in words, then asks for it to be typed. */
 function ask(d, lines, phrase, label, step) {
  var old = d.querySelector('.ask'); if (old) old.remove();
  var a = el('div', 'ask'), id = 't' + Math.random().toString(36).slice(2), lab = el('label', null, 'To go on, type '), inp = el('input'), b = el('button', 'btn', label), r = el('div', 'row confirm');
  lines.forEach(function (t) { a.appendChild(el('p', null, t)); });
  lab.appendChild(el('b', null, phrase)); lab.htmlFor = inp.id = id; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('autocapitalize', 'none'); b.type = 'button';
  r.appendChild(lab); r.appendChild(inp); a.appendChild(r); a.appendChild(b); typed(inp, b, phrase); simple(a, b, step);
  d.appendChild(a);
 }
 function fold(title, label, input, button, go) {
  var d = el('details'), r = el('div', 'row'), id = 'f' + Math.random().toString(36).slice(2), lab = el('label', null, label), b = el('button', 'btn alt', button), out = el('p', 'err');
  d.appendChild(el('summary', null, title)); lab.htmlFor = input.id = id; b.type = 'button';
  r.appendChild(lab); r.appendChild(input); r.appendChild(b); d.appendChild(r); d.appendChild(out);
  b.addEventListener('click', async function () { var old = d.querySelector('.ask'); if (old) old.remove(); out.textContent = ''; b.disabled = true; try { await go(d); } catch (e) { out.textContent = errorText(e); } b.disabled = false; });
  input.addEventListener('input', function () { var old = d.querySelector('.ask'); if (old && !old.querySelector('button').disabled) old.remove(); });
  return d;
 }
 function addBox(l, c, have, money) {
  var i = el('input'); i.inputMode = 'decimal'; i.autocomplete = 'off'; i.placeholder = '0.00';
  return fold(have ? 'Add money' : 'Send the money', c.symbol, i, 'Check it', async function (d) {
   var amount = parseAmount(i.value, c.decimals), before = await held(c.address, l.at), bal = await held(c.address, account);
   if (before + amount > most(c)) throw say('While the lock is new, this page takes ' + money(most(c)) + ' at most in one lock.');
   if (amount > bal) throw say('This wallet has only ' + money(bal) + '.');
   if (await chainNow() >= l.next) throw say('This lock is due now. Press Refresh.');
   ask(d, [money(amount) + ' goes into this lock. It comes back ' + (l.partsLeft > 1 ? 'in ' + l.partsLeft + ' parts, the last ' : '') + 'on ' + local(l.ends) + ', to ' + (same(l.to, account) ? 'you' : l.to) + '.', 'There is no undo.'],
    'add ' + plain(amount, c.decimals) + ' ' + c.symbol, 'Add it',
    {to: c.address || l.at, data: c.own ? '' : SEL.transfer + addrWord(l.at) + word(amount), value: c.own ? amount : 0n, ask: 'Check your wallet and sign.',
     done: async function () { return await held(c.address, l.at) >= before + amount; }});
  });
 }
 function laterBox(l, now) {
  var i = el('input'), end = l.ends - l.next; i.type = 'date'; i.value = isoDay(Math.min(l.next + 30 * DAY, l.latest - end));
  return fold('Make it later', l.partsLeft > 1 ? 'Next part on' : 'New day', i, 'Check it', async function (d) {
   var t = new Date(l.next * 1000), hm = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
   var next = Math.floor(new Date(i.value + 'T' + hm).getTime() / 1000) + l.next % 60;
   if (!isFinite(next)) throw say('Choose a day.');
   if (next <= l.next) throw say('That isn\'t later than ' + local(l.next) + '. A lock can only get longer.');
   if (next + end > l.latest) throw say('This lock can\'t go past ' + local(l.latest) + '.');
   if (next + end > now + LONGEST) throw say('While the lock is new, the last day must be within a year from today.');
   ask(d, ['It would come back ' + (end ? 'from ' + local(next) + ' to ' + local(next + end) : 'on ' + local(next)) + ', instead of ' + (end ? 'from ' : '') + local(l.next) + '.', 'You can\'t move it back.'],
    'later until ' + isoDay(next + end), 'Make it later',
    {to: l.at, data: SEL.delay + word(next), ask: 'Check your wallet and sign.', done: async function () { return (await look(l.at)).next === next; }});
  });
 }
})();
