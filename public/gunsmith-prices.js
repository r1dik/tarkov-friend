'use strict';
// Gunsmith: which of a part's offers count with the tab's switches, and what that makes it cost. Shared by the page and the tests.
// sw: { now: only what I can get now, flea: the flea counts, barter: barters count }.
const GunPrices = (() => {
  const MISSING = 1e7;
  const cost = (o, sw) => ((o.kind === 'barter' || o.kind === 'craft') && !sw.flea ? o.traderPrice : o.price);
  const counts = (o, sw) => (o.kind === 'flea' ? sw.flea : o.kind === 'barter' || o.kind === 'craft' ? sw.barter : true);
  // The offer to use, the cheapest one that counts: { ...offer, cost } or null.
  function pick(offers, sw) {
    let best = null;
    for (const o of offers || []) {
      if (!counts(o, sw) || (sw.now && !o.ok)) continue;
      const c = cost(o, sw);
      if (c == null) continue;
      // The same price: cash before a barter or a craft.
      if (!best || c < best.cost || (c === best.cost && best.kind !== 'trader' && best.kind !== 'flea')) best = { ...o, cost: c };
    }
    return best;
  }
  // How far off an offer is: 0 for one he only has to find the items for, then trader levels and quests to go. What the
  // switches leave out comes last. Without sw every way counts.
  const far = (o, sw) => (o.gap ?? (o.level || 1) - 1 + (o.quest ? 0.5 : 0)) + (sw && !counts(o, sw) ? 10 : 0);
  // Every way to get it, the nearest first; at the same distance cash, then a barter, a craft and the flea.
  function ways(offers, sw = null) {
    const kind = o => ['trader', 'barter', 'craft', 'flea'].indexOf(o.kind);
    return [...(offers || [])].sort((a, b) => far(a, sw) - far(b, sw) || kind(a) - kind(b) || (a.price ?? 1e9) - (b.price ?? 1e9));
  }
  const later = (offers, sw = null) => ways(offers, sw)[0] || null;
  // A price for every part (by place in db.items) and the guns to start from, cheapest first, for Gunsmith.solve.
  function price(db, offers, sw) {
    const memo = new Map();
    return n => {
      let v = memo.get(n);
      if (v === undefined) {
        const list = offers[db.items[n].id], p = pick(list, sw);
        const l = p ? null : later(list, sw);
        // Of two he can't get, the one he's nearer to, then the cheaper one.
        memo.set(n, v = p ? p.cost : MISSING + (l ? Math.min(far(l, sw), 5) * 1e5 + Math.min(l.price ?? 20000, 99999) : 8e5));
      }
      return v;
    };
  }
  // only: the id of the one he picked himself.
  function kits(db, offers, sw, gun, gifts = [], only = null) {
    const list = db.kits.filter(k => k.gun === gun).map(k => {
      if (gifts.includes(k.id)) return { ...k, cost: 0, gift: true };
      const p = pick(offers[k.id], sw);
      return { ...k, cost: p ? p.cost : MISSING, offer: p, later: p ? null : later(offers[k.id], sw) };
    });
    if (only && list.some(k => k.id === only)) return list.filter(k => k.id === only);
    // One that can't be had is only worth a try as the standard gun, when none can be bought.
    const can = list.filter(k => k.cost < MISSING);
    const use = can.length ? can : (list.filter(k => k.std && k.game).concat(list.filter(k => k.std))).slice(0, 1);
    return use.sort((a, b) => a.cost - b.cost);
  }
  return { MISSING, pick, later, ways, price, kits, cost };
})();
if (typeof module === 'object') module.exports = GunPrices;
