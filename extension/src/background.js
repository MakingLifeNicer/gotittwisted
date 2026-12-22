// Got It Twisted for browsers. GPL-3.0. Keeps the browser's blocking rules in step with the
// stored block. Makes no network requests and reads no pages: the browser itself applies the
// rules in rules/*.json, made from the Windows app's lists by tools/make_rules.py.
'use strict';
if (typeof GIT === 'undefined') importScripts('block.js'); // Chrome; Firefox loads it first
const ext = typeof browser !== 'undefined' ? browser : chrome;
const dnr = ext.declarativeNetRequest;

async function load() {
  const v = await ext.storage.local.get(['block', 'weekly']);
  return { block: v.block || null, weekly: v.weekly || 0 };
}

// Turns the rule files on or off to match the stored block. Safe to run any number of times.
// With host access, gambling pages are sent to the extension's own page; without it (the
// person can take it away), they are blocked plainly and the browser shows its own error page.
async function sync() {
  const { block } = await load();
  const on = GIT.active(block), pred = on && !!block.predictions;
  const access = await ext.permissions.contains({ origins: ['*://*/*'] });
  const want = {
    gambling: on, gambling_pages: on && access, gambling_pages_plain: on && !access,
    predictions: pred, predictions_pages: pred && access, predictions_pages_plain: pred && !access,
    predictions_allow: on && !pred,
  };
  await dnr.updateEnabledRulesets({
    enableRulesetIds: Object.keys(want).filter((k) => want[k]),
    disableRulesetIds: Object.keys(want).filter((k) => !want[k]),
  });
}

// Every change goes through here, so the rules in block.js are the only way in.
async function handle(msg) {
  const now = Date.now();
  const { block, weekly } = await load();
  if (msg.do === 'block') {
    const next = GIT.block(block, msg.days, !!msg.predictions, now);
    const save = { block: next };
    if (!GIT.active(block)) save.weekly = GIT.number(msg.weekly);
    await ext.storage.local.set(save);
  } else if (msg.do === 'remove') {
    GIT.remove(block, now);
    await ext.storage.local.remove(['block', 'weekly']);
  } else if (msg.do === 'weekly') {
    await ext.storage.local.set({ weekly: GIT.number(msg.weekly) });
  } else if (msg.do === 'wait') {
    await ext.storage.local.set({ waitUntil: now + 20 * 60 * 1000 });
  } else if (msg.do !== 'state') {
    throw new Error('Unknown request.');
  }
  await sync();
  const v = await ext.storage.local.get(['block', 'weekly', 'waitUntil']);
  return { block: v.block || null, weekly: v.weekly || 0, waitUntil: v.waitUntil || 0, now: Date.now() };
}

ext.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only the extension's own pages may ask; web pages cannot reach this listener.
  if (sender.id !== ext.runtime.id || !msg || typeof msg.do !== 'string') return false;
  handle(msg).then((state) => reply({ ok: true, state }), (e) => reply({ ok: false, error: e.message }));
  return true;
});

ext.runtime.onInstalled.addListener(sync);
ext.runtime.onStartup.addListener(sync);
ext.permissions.onAdded.addListener(sync);
ext.permissions.onRemoved.addListener(sync);
sync();
