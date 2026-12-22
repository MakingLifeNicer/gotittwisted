// Got It Twisted for browsers. GPL-3.0. The dates and the money, with no browser calls,
// so the tests can run it in Node. Same rules as Engine.Block / Engine.Unblock on Windows.
(function (root) {
  'use strict';
  const DAY = 24 * 60 * 60 * 1000;
  // "For good" is stored as this date. Nothing in the extension brings it forward.
  const FOREVER = Date.UTC(9999, 11, 31);
  const FOR_GOOD = -1;
  // The choices, as on Windows. The number is days; -1 is for good.
  const PERIODS = [['1 week', 7], ['1 month', 30], ['6 months', 182], ['1 year', 365]];

  const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const time = (s) => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : null; };

  function active(s) { return !!(s && time(s.started) !== null); }
  function permanent(s) { const u = active(s) ? time(s.until) : null; return u !== null && new Date(u).getUTCFullYear() === 9999; }
  // Over only when a real end date has passed. A block without a readable end date is never over.
  function over(s, now) { const u = active(s) ? time(s.until) : null; return u !== null && !permanent(s) && now >= u; }

  // Turns the block on for some days, or adds days to a running block. The end never moves earlier.
  function block(s, days, predictions, now) {
    if (!(days === FOR_GOOD || (Number.isInteger(days) && days >= 0 && days <= 1830))) throw new Error('Pick a length.');
    const on = active(s);
    const old = on ? time(s.until) : null;
    const start = old !== null && old > now ? old : now;
    let until;
    if (days === FOR_GOOD || permanent(s)) until = FOREVER;
    else {
      until = start + days * DAY;
      const limit = addYears(now, 5);
      if (until > limit) until = start > limit ? start : limit;
    }
    if (on && s.predictions) predictions = true;
    return { started: on ? s.started : iso(now), until: iso(until), predictions: !!predictions };
  }

  function addYears(t, n) { const d = new Date(t); d.setUTCFullYear(d.getUTCFullYear() + n); return d.getTime(); }

  // Takes the block off once the chosen time is over. Throws otherwise.
  function remove(s, now) {
    if (!active(s)) throw new Error('The block is not on.');
    if (permanent(s)) throw new Error('You chose to block gambling for good.');
    if (!over(s, now)) throw new Error('You chose to stay blocked until ' + longDate(time(s.until)) + '.');
    return null;
  }

  function day(s, now) { return active(s) ? Math.max(1, Math.floor((now - time(s.started)) / DAY) + 1) : 0; }
  function lit(s, now) { return active(s) ? Math.min(30, day(s, now)) : 0; }

  function longDate(t) {
    if (t === null) return 'a later date';
    return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  // A typed amount: "20", "20.50", "1,000", "20,5". Anything else, or 0 or less, is 0.
  function number(text) {
    let t = String(text || '').trim().replace(/\s/g, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(t)) return 0;
    const v = parseFloat(t);
    return v > 0 && v < 1e7 ? v : 0;
  }

  const whole = (v) => Math.round(v).toLocaleString('en-US');
  const money = (v) => (Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

  function kept(s, weekly, now) {
    if (!weekly) return 'See what you keep by not gambling';
    if (active(s)) return 'About ' + whole(weekly * Math.max(0, now - time(s.started)) / DAY / 7) + ' not gambled so far';
    return 'That is ' + whole(weekly * 52) + ' a year';
  }

  // {0} is the amount the person typed, or "it".
  const IDEAS = [
    ['Pay {0} off what you owe', 'A card, a loan, or someone you borrowed from'],
    ['Send {0} to someone you trust', 'Ask them to hold it until next month'],
    ['Lock {0} in savings', 'Pick an account that makes you wait to take it out'],
    ['Spend {0} on something you need', "Groceries, fuel, or a bill before it's due"]];

  const api = { DAY, FOREVER, FOR_GOOD, PERIODS, IDEAS, iso, time, active, permanent, over, block, remove, day, lit, longDate, number, money, kept };
  root.GIT = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
