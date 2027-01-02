'use strict';
// Looks for gun builds away from the page, so the page stays quick. Messages in: { data: { db, offers } },
// { find: id, ... }, { others: id, ... }; out: { find: id, result } and { others: id, n, result }, then { others: id, done }.
importScripts('gunsmith-core.js', 'gunsmith-prices.js');
let db = null, offers = {}, latest = 0;

function setup({ step, gun, sw, kit, gifts, pins }) {
  const price = GunPrices.price(db, offers, sw);
  const req = step ? Gunsmith.questRules(db, step) : { gun, rules: [], parts: [], cats: [] };
  let kits = GunPrices.kits(db, offers, sw, req.gun, gifts);
  if (kit) kits = GunPrices.kits(db, offers, sw, req.gun, gifts, kit);
  return { req, price, kits, pins: pins || [] };
}

onmessage = async ({ data: m }) => {
  if (m.data) { if (m.data.db) db = m.data.db; offers = m.data.offers; return; }
  if (m.stop) { latest = 0; return; }
  if (m.find) {
    latest = 0;
    const o = setup(m);
    let result;
    try { result = Gunsmith.find(db, o.req, o); } catch (err) { result = { build: null, why: 'error', error: err.message }; }
    for (const r of [result, result.close]) if (r?.kit) r.kit = r.kit.id;
    postMessage({ find: m.find, result });
  }
  if (m.others) {
    latest = m.others;
    const o = setup(m), kit = o.kits.find(k => k.id === m.kitNow) || o.kits[0];
    let last = Date.now();
    for (const n of m.list) {
      let result;
      try { result = Gunsmith.other(db, o.req, m.build, m.path, n, { ...o, kit }); } catch { result = { how: 'no' }; }
      if (result.kit) result.kit = result.kit.id;
      postMessage({ others: m.others, n, result });
      // Lets a newer question in.
      if (Date.now() - last > 60) { await new Promise(r => setTimeout(r)); last = Date.now(); if (latest !== m.others) return; }
    }
    postMessage({ others: m.others, done: true });
  }
};
