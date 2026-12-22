/*! © 2026 Got It Twisted. All rights reserved. gotittwisted.com/copyright/ */
/* Got It Twisted vault page. Plain JavaScript, no libraries, no server, no tracking.
   It talks only to the wallet in this browser (EIP-1193 / EIP-6963). Nothing is stored. */
(function () {
 'use strict';
 var V = window.VAULT, CHAINS = window.CHAINS, OPEN = window.OPEN; /* networks where the contract is */
 var DAY = 86400, MAX_LOCK = 1826 * DAY;
 var SEL = {lock: 'a440df1a', addMoney: 'bd95972c', lengthen: 'eed4947d', release: '37bdc99b', getLock: 'd68f4dd1',
  endsAt: 'ab4038cb', releasable: 'e4bf01a8', locksBy: '188ec9f3', locksFor: 'a08dbbec', countBy: 'f69a325f', countFor: '366569d4', approve: '095ea7b3',
  allowance: 'dd62ed3e', balanceOf: '70a08231', decimals: '313ce567', symbol: '95d89b41'};
 var LOCKED_TOPIC = '0x613d540815f125344f5818e91f8d399f1ae1c634171984595b14d653d47a903b';
 var ERRORS = {
  '4ea91b0d': 'It is not due yet. Nothing can release it before its date.',
  'd868b83a': 'That date or schedule is not allowed. Every part must be in the future and the last one within five years of the day the lock was made.',
  '749b5939': 'That amount is not allowed (zero, too large, or less than one unit per part).',
  '7401d931': 'That token does not behave like a normal token, so the vault will not take it.',
  '90b8ec18': 'The transfer was refused, by the token (paused or frozen by its issuer, or not enough approved) or by the recipient. Nothing changed; the money stays in the lock until the transfer can go through.',
  '67a2cc26': 'That recipient address cannot be used.',
  '1578538d': 'This lock is already fully paid out.',
  'aef72f3a': 'There is no lock with that number.',
  '78be0361': 'A part is due right now. Release it first.',
  '1c12f2e9': 'Only the address that made the lock can make it longer.',
  'a88ee577': 'That would not change anything.',
  '3ef33375': 'The vault was busy. Try again.'
 };

 var $ = function (id) { return document.getElementById(id); };
 var providers = [], wallet = null, account = null, chainId = null, cfg = null, plan = null;
 var tokenMeta = {};

 /* ---------- small helpers ---------- */
 function strip(h) { return String(h).replace(/^0x/, ''); }
 function word(n) { return BigInt(n).toString(16).padStart(64, '0'); }
 function addrWord(a) { return strip(a).toLowerCase().padStart(64, '0'); }
 function isAddr(a) { return /^0x[0-9a-fA-F]{40}$/.test(a || ''); }
 function readWord(data, i) { return BigInt('0x' + (strip(data).slice(64 * i, 64 * i + 64) || '0')); }
 function readAddr(data, i) { return '0x' + strip(data).slice(64 * i + 24, 64 * i + 64); }
 function readArray(data) {
  var off = Number(readWord(data, 0)) / 32, n = Number(readWord(data, off)), out = [];
  for (var i = 0; i < n; i++) out.push(readWord(data, off + 1 + i));
  return out;
 }
 function short(a) { return a.slice(0, 6) + '…' + a.slice(-4); }
 function same(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }
 function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
 function fmt(v, dec) {
  var s = v.toString().padStart(dec + 1, '0'), i = s.slice(0, s.length - dec), f = dec ? s.slice(-dec).replace(/0+$/, '') : '';
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? '.' + f : '');
 }
 function parseAmount(str, dec) {
  var s = String(str).replace(/[\s,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  var p = s.split('.'), f = p[1] || '';
  if (f.length > dec) return null;
  return BigInt(p[0]) * 10n ** BigInt(dec) + BigInt((f + '0'.repeat(dec)).slice(0, dec) || '0');
 }
 function local(ts) { return new Date(Number(ts) * 1000).toLocaleString(undefined, {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'}); }
 function utc(ts) { return new Date(Number(ts) * 1000).toLocaleString('en-GB', {timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'}) + ' UTC'; }
 function isoDay(ts) { var d = new Date(Number(ts) * 1000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

 /* ---------- talking to the wallet ---------- */
 function rpc(method, params) { return wallet.request({method: method, params: params || []}); }
 function ethCall(to, data) { return rpc('eth_call', [{to: to, data: '0x' + data}, 'latest']); }
 function errorText(e) {
  if (!e) return 'Something went wrong.';
  if (e.code === 4001 || /reject|denied|cancel/i.test(e.message || '')) return 'You said no in your wallet. Nothing was sent.';
  var blob = JSON.stringify(e, Object.getOwnPropertyNames(e)), m = blob.match(/0x([0-9a-f]{8})/gi) || [];
  for (var i = 0; i < m.length; i++) { var k = m[i].slice(2).toLowerCase(); if (ERRORS[k]) return ERRORS[k]; }
  if (/insufficient funds/i.test(blob)) return 'Not enough ' + (cfg ? cfg.coin : 'coin') + ' in this wallet to pay the network fee.';
  return 'The wallet or the network said: ' + (e.message || 'an error with no message') + '.';
 }
 async function send(data, value, to) {
  var tx = {from: account, to: to || V.address, data: '0x' + data};
  if (value) tx.value = '0x' + BigInt(value).toString(16);
  /* Ask the network first whether it would go through, so a refusal (not due yet, already
     released by someone else, a frozen token) is explained before the wallet asks for a signature. */
  /* A wallet's network node can lag a moment behind the approval it just confirmed, so a refusal
     is asked about once more after a short wait before it is believed. */
  try { await rpc('eth_call', [tx, 'latest']); }
  catch (e) { await new Promise(function (ok) { setTimeout(ok, 2500); }); await rpc('eth_call', [tx, 'latest']); }
  return rpc('eth_sendTransaction', [tx]);
 }
 async function receipt(hash) {
  for (;;) {
   var r = await rpc('eth_getTransactionReceipt', [hash]);
   if (r) { if (r.status !== '0x1') throw {message: 'the transaction failed on the network and nothing moved. The lock may have changed since this page last read it: press Refresh'}; return r; }
   await new Promise(function (ok) { setTimeout(ok, 1500); });
  }
 }
 async function chainNow() { var b = await rpc('eth_getBlockByNumber', ['latest', false]); return Number(BigInt(b.timestamp)); }
 async function meta(token) {
  if (!token || /^0x0{40}$/i.test(token)) return {symbol: cfg.coin, decimals: cfg.decimals, coin: true};
  var key = token.toLowerCase();
  if (tokenMeta[key]) return tokenMeta[key];
  var known = cfg.tokens.filter(function (t) { return same(t.address, token); })[0];
  var m = known ? {symbol: known.symbol, decimals: known.decimals, freeze: known.freeze} : null;
  if (!m) {
   var d = Number(readWord(await ethCall(token, SEL.decimals), 0)), s = '?';
   try { var r = strip(await ethCall(token, SEL.symbol)); var len = Number(readWord(r, 1)); s = decodeURIComponent(r.slice(128, 128 + len * 2).replace(/(..)/g, '%$1')); } catch (e) {}
   m = {symbol: s, decimals: d, unknown: true};
  }
  tokenMeta[key] = m;
  return m;
 }
 async function balance(token) {
  if (!token) return BigInt(await rpc('eth_getBalance', [account, 'latest']));
  return readWord(await ethCall(token, SEL.balanceOf + addrWord(account)), 0);
 }

 /* ---------- step 1: find and connect a wallet ---------- */
 function addProvider(d) {
  if (!d || !d.provider || providers.some(function (p) { return p.provider === d.provider; })) return;
  providers.push(d);
  drawWallets();
 }
 window.addEventListener('eip6963:announceProvider', function (e) { addProvider(e.detail); });
 window.dispatchEvent(new Event('eip6963:requestProvider'));
 setTimeout(function () {
  if (!providers.length && window.ethereum) addProvider({info: {uuid: 'injected', name: 'the wallet in this browser'}, provider: window.ethereum});
  drawWallets();
 }, 700);

 if (OPEN.length || onThisPc()) $('notopen').hidden = true;

 function drawWallets() {
  if (account) return;
  var list = $('wallet-list'); list.textContent = '';
  if (!OPEN.length && !onThisPc()) { $('wallet-msg').textContent = 'The lock isn\'t open yet, so there is nothing to connect to. When it opens, you\'ll connect your wallet here.'; return; }
  if (!providers.length) {
   $('wallet-msg').textContent = 'No wallet found in this browser. Add a wallet extension on a computer, or open this page inside your wallet app\'s own browser on a phone. Nothing here works without one.';
   return;
  }
  $('wallet-msg').textContent = providers.length > 1 ? 'Choose the wallet to use:' : 'Connect to see your locks or make a new one. Connecting shares your address with this page only; nothing is sent anywhere.';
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
  try {
   var accs = await rpc('eth_requestAccounts');
   account = accs[0];
  } catch (e) { $('wallet-msg').textContent = errorText(e); return; }
  if (wallet.on) {
   wallet.on('accountsChanged', function (a) { account = a[0] || null; tokenMeta = {}; checkChain(); });
   wallet.on('chainChanged', function () { tokenMeta = {}; checkChain(); });
  }
  checkChain();
 }

 async function checkChain() {
  ['make', 'review', 'progress', 'receipt', 'mine'].forEach(function (s) { $(s).hidden = true; });
  var body = $('wallet-msg'), list = $('wallet-list'); list.textContent = '';
  if (!account) { body.textContent = 'The wallet is not connected.'; drawWallets(); return; }
  chainId = String(Number(BigInt(await rpc('eth_chainId'))));
  cfg = CHAINS[chainId];
  var who = 'Connected: ' + short(account);
  if (!cfg) {
   body.textContent = who + '. This network (number ' + chainId + ') is not one this page knows. Switch your wallet to one of these:';
   offerSwitch(list); return;
  }
  var code = String(await rpc('eth_getCode', [V.address, 'latest'])).toLowerCase();
  if (code === '0x' || code === '0x0') {
   body.textContent = who + ' on ' + cfg.name + '. The vault is not on ' + cfg.name + ' yet: nobody has deployed it there. Nothing can be locked on this network.';
   offerSwitch(list); return;
  }
  if (code !== V.runtime) {
   body.textContent = who + ' on ' + cfg.name + '. Something other than the vault is at the vault\'s address on this network. Do not use it, and do not send anything there.';
   return;
  }
  body.textContent = who + ' on ' + cfg.name + '. The contract here is the exact vault code this page expects.';
  fillAssets();
  $('make').hidden = false;
  loadMine();
 }

 function onThisPc() { return /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname); }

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
 function fillAssets() {
  var s = $('asset'); s.textContent = '';
  var o = el('option', null, cfg.coin + ' (this network\'s own coin)'); o.value = ''; s.appendChild(o);
  cfg.tokens.forEach(function (t) { var x = el('option', null, t.symbol); x.value = t.address; s.appendChild(x); });
  o = el('option', null, 'Another token: paste its address'); o.value = 'custom'; s.appendChild(o);
  var d = new Date(Date.now() + 30 * DAY * 1000);
  if (!$('day').value) $('day').value = isoDay(d.getTime() / 1000);
  showBalance(); whenSummary();
 }
 function assetAddress() { var v = $('asset').value; return v === 'custom' ? $('custom').value.trim() : v; }
 async function showBalance() {
  $('custom-row').hidden = $('asset').value !== 'custom';
  var t = assetAddress(); $('balance').textContent = '';
  if (t && !isAddr(t)) return;
  try { var m = await meta(t), b = await balance(t); $('balance').textContent = 'You have ' + fmt(b, m.decimals).replace(/(\.\d{6})\d+$/, '$1') + ' ' + m.symbol; } catch (e) {}
 }
 function schedule() {
  var kind = document.querySelector('input[name=kind]:checked').value, day = $('day').value, time = $('time').value || '12:00';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return {err: 'Choose a day.'};
  var first = Math.floor(new Date(day + 'T' + time).getTime() / 1000);
  if (!isFinite(first)) return {err: 'That day is not a date.'};
  if (kind === 'once') return {first: first, every: 0, parts: 1, end: first};
  var every = Number($('every').value), parts = Number($('parts').value);
  if (!(every >= 1 && every <= 365 && every % 1 === 0)) return {err: 'The gap between parts must be a whole number of days, from 1 to 365.'};
  if (!(parts >= 2 && parts <= 1827 && parts % 1 === 0)) return {err: 'An allowance needs at least 2 parts.'};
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
 ['asset', 'custom'].forEach(function (id) { $(id).addEventListener('change', showBalance); });
 ['day', 'time', 'every', 'parts'].forEach(function (id) { $(id).addEventListener('input', whenSummary); });
 document.querySelectorAll('input[name=kind]').forEach(function (r) { r.addEventListener('change', whenSummary); });
 document.querySelectorAll('input[name=to]').forEach(function (r) { r.addEventListener('change', function () { $('to-row').hidden = r.value !== 'other' || !r.checked; }); });

 $('make').addEventListener('submit', async function (ev) {
  ev.preventDefault();
  var err = $('make-err'); err.textContent = '';
  try { plan = await buildPlan(); } catch (e) { err.textContent = e.message || errorText(e); return; }
  drawReview();
 });

 async function buildPlan() {
  var token = assetAddress();
  if (token && !isAddr(token)) throw new Error('That token address does not look right. It starts with 0x and has 40 letters and digits after it.');
  if (token) { var code = await rpc('eth_getCode', [token, 'latest']); if (code === '0x') throw new Error('There is no token at that address on ' + cfg.name + '.'); }
  var m = await meta(token);
  var amount = parseAmount($('amount').value, m.decimals);
  if (!amount || amount <= 0n) throw new Error('Type an amount, like 25 or 12.50.');
  var bal = await balance(token);
  if (amount > bal) throw new Error('This wallet has only ' + fmt(bal, m.decimals) + ' ' + m.symbol + '.');
  var s = schedule(); if (s.err) throw new Error(s.err);
  if (amount < BigInt(s.parts)) throw new Error('That is too little to split into ' + s.parts + ' parts.');
  var now = await chainNow();
  if (s.first < now + 3600) throw new Error('The day must be at least an hour from now.');
  if (s.end > now + MAX_LOCK - 3600) throw new Error('The last part must be within five years from today.');
  var other = document.querySelector('input[name=to]:checked').value === 'other';
  var to = other ? $('toaddr').value.trim() : account;
  if (!isAddr(to) || /^0x0{40}$/i.test(to) || same(to, V.address)) throw new Error('That recipient address does not look right.');
  if (other && (await rpc('eth_getCode', [to, 'latest'])) !== '0x') throw new Error('That address is a contract, not a normal wallet. Contracts can refuse payments, so the vault page only pays normal wallet addresses.');
  var data = SEL.lock + addrWord(token || '0x0') + word(amount) + addrWord(to) + word(s.first) + word(s.every) + word(s.parts);
  var price = BigInt(await rpc('eth_gasPrice')), gas;
  try { gas = BigInt(await rpc('eth_estimateGas', [{from: account, to: V.address, data: '0x' + data, value: token ? '0x0' : '0x' + amount.toString(16)}])); }
  catch (e) { gas = 200000n; } /* a token lock cannot be estimated before the approval; this is a safe upper guess */
  var approveGas = token ? 60000n : 0n;
  return {token: token, m: m, amount: amount, to: to, other: other, s: s, data: data, fee: (gas + approveGas) * price, approve: !!token, at: V.address};
 }

 /* ---------- step 3: review and type to confirm ---------- */
 function row(dl, k, v, sub) {
  var dt = el('dt', null, k), dd = el('dd', null, v);
  if (sub) sub.forEach(function (x) { dd.appendChild(el('span', 'small', x)); });
  dl.appendChild(dt); dl.appendChild(dd);
 }
 function scheduleRows(dl, s) {
  if (s.parts === 1) { row(dl, 'Comes back', local(s.first), [utc(s.first)]); return; }
  row(dl, 'Comes back', s.parts + ' equal parts, one every ' + (s.every / DAY) + ' days');
  row(dl, 'First part', local(s.first), [utc(s.first)]);
  row(dl, 'Last part', local(s.end), [utc(s.end)]);
 }
 function drawReview() {
  var p = plan, dl = $('sum'); dl.textContent = '';
  row(dl, 'Amount', fmt(p.amount, p.m.decimals) + ' ' + p.m.symbol, p.s.parts > 1 ? ['About ' + fmt(p.amount / BigInt(p.s.parts), p.m.decimals) + ' ' + p.m.symbol + ' each part'] : null);
  row(dl, 'Asset', p.token ? p.m.symbol + ' token' : cfg.coin + ', this network\'s own coin', p.token ? [p.token].concat(p.m.unknown ? ['This token is not on the page\'s list. Make sure it is the one you mean.'] : []) : null);
  row(dl, 'Network', cfg.name);
  row(dl, 'Comes back to', p.to, [p.other ? 'Someone else\'s address. It can never be changed.' : 'Your own address, the one connected now. It can never be changed.']);
  scheduleRows(dl, p.s);
  row(dl, 'Network fee', 'About ' + (Number(p.fee) / 10 ** cfg.decimals).toLocaleString('en-GB', {maximumSignificantDigits: 2}) + ' ' + cfg.coin, ['Paid to the network, not to us.' + (p.approve ? ' Two signatures: first an approval for exactly this amount, then the lock.' : '')]);
  if (p.m.freeze !== false && p.token) row(dl, 'Be aware', 'The issuer of ' + p.m.symbol + ' can freeze it', ['If it does, the money waits in the lock until the freeze is lifted.']);
  row(dl, 'Contract', p.at);
  plan.phrase = 'lock until ' + isoDay(p.s.end);
  $('phrase').textContent = plan.phrase;
  $('confirm').value = ''; $('go').disabled = true; $('review-err').textContent = '';
  $('make').hidden = true; $('review').hidden = false; $('review-h').focus();
 }
 $('confirm').addEventListener('input', function () {
  $('go').disabled = $('confirm').value.trim().replace(/\s+/g, ' ').toLowerCase() !== plan.phrase;
 });
 $('back').addEventListener('click', function () { $('review').hidden = true; $('make').hidden = false; $('amount').focus(); });

 /* ---------- step 4: sign, wait, receipt ---------- */
 function ticks(names, at, bad) {
  var ol = $('ticks'); ol.textContent = '';
  names.forEach(function (n, i) { ol.appendChild(el('li', i < at ? 'done' : i === at ? (bad ? 'bad' : 'now') : '', n + (i < at ? ' ✓' : ''))); });
 }
 $('go').addEventListener('click', go);
 $('retry').addEventListener('click', function () { $('progress').hidden = true; $('review').hidden = false; $('review-h').focus(); });
 async function go() {
  var p = plan, names = (p.approve ? ['Approve exactly ' + fmt(p.amount, p.m.decimals) + ' ' + p.m.symbol] : []).concat(['Lock it']), step = 0;
  $('review').hidden = true; $('progress').hidden = false; $('retry').hidden = true; $('progress-h').focus();
  var msg = $('progress-msg');
  try {
   if (p.approve) {
    ticks(names, 0);
    var have = readWord(await ethCall(p.token, SEL.allowance + addrWord(account) + addrWord(p.at)), 0);
    if (have < p.amount) {
     if (have > 0n) { msg.textContent = 'First, clearing an old approval (some tokens require it). Check your wallet.'; await receipt(await send(SEL.approve + addrWord(p.at) + word(0), 0, p.token)); }
     msg.textContent = 'Check your wallet: approve exactly this amount, never "unlimited".';
     var h1 = await send(SEL.approve + addrWord(p.at) + word(p.amount), 0, p.token);
     msg.textContent = 'Waiting for the network to confirm the approval…';
     await receipt(h1);
    }
    step = 1;
   }
   ticks(names, step);
   msg.textContent = 'Check your wallet and sign the lock. After this there is no undo.';
   var h = await send(p.data, p.token ? 0 : p.amount, p.at);
   msg.textContent = 'Waiting for the network to confirm the lock…';
   var r = await receipt(h);
   var log = r.logs.filter(function (l) { return same(l.address, p.at) && l.topics[0] === LOCKED_TOPIC; })[0];
   ticks(names, names.length);
   showReceipt(p, Number(BigInt(log.topics[1])), readWord(log.data, 1), h);
  } catch (e) {
   ticks(names, step, true);
   msg.textContent = errorText(e) + (step === 1 ? ' The approval is still there; it lets the vault take exactly this amount and nothing more.' : '');
   $('retry').hidden = false;
  }
 }
 var lastReceipt = '';
 function showReceipt(p, id, received, hash) {
  var dl = $('rsum'); dl.textContent = '';
  row(dl, 'Lock number', String(id));
  row(dl, 'Network', cfg.name + ' (network number ' + chainId + ')');
  row(dl, 'Amount locked', fmt(received, p.m.decimals) + ' ' + p.m.symbol, received !== p.amount ? ['Less than sent: this token takes a fee when it moves. The lock holds what arrived.'] : null);
  row(dl, 'Comes back to', p.to);
  scheduleRows(dl, p.s);
  row(dl, 'Contract', p.at);
  row(dl, 'Transaction', hash);
  lastReceipt = ['Got It Twisted vault receipt', '',
   'Lock number:   ' + id, 'Network:       ' + cfg.name + ' (chain id ' + chainId + ')', 'Contract:      ' + p.at,
   'Amount:        ' + fmt(received, p.m.decimals) + ' ' + p.m.symbol + (p.token ? ' (token ' + p.token + ')' : ''),
   'Comes back to: ' + p.to].concat([
   p.s.parts === 1 ? 'Due:           ' + utc(p.s.first) : 'Allowance:     ' + p.s.parts + ' parts, one every ' + (p.s.every / DAY) + ' days, ' + utc(p.s.first) + ' to ' + utc(p.s.end),
   'Transaction:   ' + hash, '',
   'To release it without this page: open the contract on a block explorer for this network, choose',
   '"Write contract", connect any wallet and call release(' + id + ') once it is due. The money goes only',
   'to the address above' + ', whoever presses it. Nobody can release it earlier.']).join('\r\n');
  $('progress').hidden = true; $('receipt').hidden = false; $('receipt-h').focus();
  loadMine();
 }
 $('save').addEventListener('click', function () {
  var a = el('a'); a.href = URL.createObjectURL(new Blob([lastReceipt], {type: 'text/plain'}));
  a.download = 'vault-lock-' + chainId + '-' + (lastReceipt.match(/Lock number:\s+(\d+)/) || [0, 'x'])[1] + '.txt';
  document.body.appendChild(a); a.click(); a.remove();
 });
 $('print').addEventListener('click', function () { window.print(); });
 $('another').addEventListener('click', function () { $('receipt').hidden = true; $('make').hidden = false; $('amount').value = ''; showBalance(); });

 /* ---------- your locks ---------- */
 $('reload').addEventListener('click', loadMine);
 async function getLock(id) {
  var d = await ethCall(V.address, SEL.getLock + word(id));
  return {id: id, at: V.address, token: readAddr(d, 0), next: Number(readWord(d, 1)), every: Number(readWord(d, 2)), recipient: readAddr(d, 3),
   partsLeft: Number(readWord(d, 4)), locker: readAddr(d, 5), created: Number(readWord(d, 6)), left: readWord(d, 7), paid: readWord(d, 8)};
 }
 async function loadMine() {
  if (!account || !cfg) return;
  $('mine').hidden = false;
  var now = await chainNow();
  var run = ++mineRun, by = await newest(SEL.countBy, SEL.locksBy), fr = await newest(SEL.countFor, SEL.locksFor);
  if (run !== mineRun) return; /* a newer refresh has started */
  await drawLocks($('by'), by, now, 'You have not made any locks on ' + cfg.name + '.', run);
  await drawLocks($('for'), fr, now, 'No locks pay this address on ' + cfg.name + '.', run);
 }
 var mineRun = 0;
 /* The newest 100 locks of a list. Anyone can make locks that pay any address, so a long list of
    tiny locks must not push a real one out of sight; the total is shown when there are more. */
 async function newest(countSel, listSel) {
  var at = V.address;
  var n = Number(readWord(await ethCall(at, countSel + addrWord(account)), 0)), start = Math.max(0, n - 100);
  var ids = readArray(await ethCall(at, listSel + addrWord(account) + word(start) + word(100)));
  ids.total = n;
  return ids;
 }
 async function drawLocks(box, ids, now, none, run) {
  var all = document.createDocumentFragment(); await drawList(all, ids, now);
  if (run !== mineRun) return;
  box.textContent = '';
  box.appendChild(ids.length ? all : el('p', 'small', none));
 }
 async function drawList(box, ids, now) {
  if (ids.total > ids.length) box.appendChild(el('p', 'small', 'Showing the newest ' + ids.length + ' of ' + ids.total + '. The rest can be looked up by number (see "how to use it without this page").'));
  for (var i = ids.length - 1; i >= 0; i--) {
   var l = await getLock(ids[i]);
   box.appendChild(await lockCard(l, now));
  }
 }
 async function lockCard(l, now) {
  var m = await meta(/^0x0{40}$/i.test(l.token) ? '' : l.token), c = el('article', 'lock');
  var top = el('div', 'top'), total = l.left + l.paid;
  top.appendChild(el('span', 'amt', fmt(total, m.decimals) + ' ' + m.symbol));
  var state, tag;
  var end = l.partsLeft ? l.next + (l.partsLeft - 1) * l.every : 0;
  if (!l.partsLeft) { state = 'Paid out'; tag = 'tag kept'; }
  else if (now >= l.next) { state = 'Due now'; tag = 'tag sun'; }
  else { state = 'Locked'; tag = 'tag'; }
  top.appendChild(el('span', tag, state));
  c.appendChild(top);
  if (m.unknown) c.appendChild(el('p', 'meta', 'Token ' + l.token + ' is not on this page\'s list. Anyone can make a token with any name, so this may not be the coin its name says.'));
  c.appendChild(el('p', 'meta', 'Lock ' + l.id + ' · pays ' + (same(l.recipient, account) ? 'you' : short(l.recipient)) + (same(l.locker, account) ? '' : ' · made by ' + short(l.locker) + ', not you')));
  if (l.partsLeft) {
   c.appendChild(el('p', null, (l.every ? 'Next part: ' : 'Comes back: ') + local(l.next)));
   if (l.every) c.appendChild(el('p', 'meta', l.partsLeft + ' parts left, the last on ' + local(end) + '. Still in the lock: ' + fmt(l.left, m.decimals) + ' ' + m.symbol + '.'));
  } else c.appendChild(el('p', 'meta', 'All ' + fmt(l.paid, m.decimals) + ' ' + m.symbol + ' went to ' + short(l.recipient) + '.'));
  var out = el('p', 'err');
  if (l.partsLeft && now >= l.next) {
   var b = el('button', 'btn', 'Release to ' + (same(l.recipient, account) ? 'you' : short(l.recipient))); b.type = 'button';
   b.addEventListener('click', function () { act(b, out, SEL.release + word(l.id), 0, l); });
   c.appendChild(b);
  }
  if (l.partsLeft && now < l.next && same(l.locker, account)) c.appendChild(changeBox(l, m, out));
  c.appendChild(out);
  return c;
 }
 function changeBox(l, m, out) {
  var d = el('details'); d.appendChild(el('summary', null, 'Make it longer or add money'));
  d.appendChild(el('p', 'small', 'A lock can only get longer. Nothing here can make it shorter.'));
  var r1 = el('div', 'row'), lab = el('label', null, l.every ? 'Extra parts' : 'New day'), inp = el('input');
  var idx = 'x' + l.id; lab.htmlFor = idx; inp.id = idx;
  if (l.every) { inp.type = 'number'; inp.min = 1; inp.value = 1; } else { inp.type = 'date'; inp.value = isoDay(l.next + 30 * DAY); }
  var b1 = el('button', 'btn alt', 'Make it longer'); b1.type = 'button';
  b1.addEventListener('click', function () {
   var next = l.next, add = 0;
   if (l.every) add = Number(inp.value); else next = Math.floor(new Date(inp.value + 'T' + new Date(l.next * 1000).toTimeString().slice(0, 5)).getTime() / 1000);
   if (!(add >= 0) || !(next >= l.next)) { out.textContent = 'That would not make it longer.'; return; }
   act(b1, out, SEL.lengthen + word(l.id) + word(next) + word(add), 0, l);
  });
  r1.appendChild(lab); r1.appendChild(inp); r1.appendChild(b1); d.appendChild(r1);
  var r2 = el('div', 'row'), lab2 = el('label', null, 'Add ' + m.symbol), inp2 = el('input');
  lab2.htmlFor = 'a' + l.id; inp2.id = 'a' + l.id; inp2.inputMode = 'decimal'; inp2.placeholder = '0.00';
  var b2 = el('button', 'btn alt', 'Add money'); b2.type = 'button';
  b2.addEventListener('click', async function () {
   var amt = parseAmount(inp2.value, m.decimals);
   if (!amt) { out.textContent = 'Type an amount, like 10 or 2.50.'; return; }
   var data = SEL.addMoney + word(l.id) + word(amt);
   if (m.coin) { act(b2, out, data, amt, l); return; }
   try { b2.disabled = true; out.textContent = 'Approve exactly ' + fmt(amt, m.decimals) + ' ' + m.symbol + ' in your wallet.'; await receipt(await send(SEL.approve + addrWord(l.at) + word(amt), 0, l.token)); }
   catch (e) { out.textContent = e instanceof Error && !e.code ? e.message : errorText(e); b2.disabled = false; return; }
   act(b2, out, data, 0, l);
  });
  r2.appendChild(lab2); r2.appendChild(inp2); r2.appendChild(b2); d.appendChild(r2);
  return d;
 }
 async function act(btn, out, data, value, l) {
  btn.disabled = true; out.className = 'small'; out.textContent = 'Check your wallet…';
  try {
   var h = await send(data, value, l.at);
   out.textContent = 'Waiting for the network…';
   await receipt(h);
   out.textContent = 'Done.';
   loadMine();
  } catch (e) { out.className = 'err'; out.textContent = errorText(e); btn.disabled = false; }
 }
})();
