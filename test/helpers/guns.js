'use strict';
// Made-up guns for the Gunsmith tests: small enough that every possible build can be tried.
const G = require('../../public/gunsmith-core');

// The same numbers every time for one seed.
function dice(seed) { let x = seed * 2654435761 >>> 0 || 1; return (n = 1) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return (x / 4294967296) * n; }; }

function randomGun(seed) {
  const r = dice(seed), int = (a, b) => a + Math.floor(r(b - a + 1));
  const items = [{ id: 'gun', name: 'Gun', short: 'Gun', gun: 1, ergo: int(30, 50), weight: 1 + r(), rv: int(50, 150), rh: int(100, 300), w: 2, h: 1, range: 100, cats: [], slots: [] }];
  const lists = [];
  const slot = (key, n, deep, req) => {
    const list = [];
    for (let i = 0; i < n; i++) {
      const at = items.length;
      items.push({ id: `p${at}`, name: `Part ${at}`, short: `P${at}`, ergo: int(-8, 12), recoil: -int(0, 20) / 100 + (r() < 0.2 ? 0.05 : 0), weight: Math.round(r(0.5) * 100) / 100,
        cats: r() < 0.25 ? ['laser'] : [], slots: [], ...(key === 'mod_magazine' ? { cap: int(1, 4) * 10 } : {}), ...(r() < 0.3 ? { range: int(1, 8) * 100 } : {}), ...(r() < 0.3 ? { size: [int(0, 1), int(0, 2), 0, int(0, 1)] } : {}) });
      list.push(at);
      if (deep && r() < 0.5) items[at].slots.push(slot('mod_x', int(1, 3), false, r() < 0.4));
    }
    lists.push(list);
    return { id: `s${lists.length}`, name: key, key, list: lists.length - 1, ...(req ? { req: 1 } : {}) };
  };
  items[0].slots.push(slot('mod_barrel', int(2, 4), true, true), slot('mod_magazine', int(2, 3), false, false), slot('mod_stock', int(2, 4), true, r() < 0.5));
  if (r() < 0.6) items[0].slots.push(slot('mod_muzzle', int(1, 3), false, false));
  for (let i = 0; i < 3; i++) { const a = int(1, items.length - 1), b = int(1, items.length - 1); if (a !== b) (items[a].not ||= []).push(b); }
  if (r() < 0.3) items[int(1, items.length - 1)].notSlots = [items[0].slots[2].id];
  const price = items.map(() => (r() < 0.15 ? Infinity : int(1, 60) * 500));
  const rules = [{ key: 'ergo', op: '>=', value: int(35, 65) }, { key: 'recoil', op: '<=', value: Math.round((items[0].rv + items[0].rh) * (0.6 + r(0.4))) }];
  if (r() < 0.6) rules.push({ key: 'weight', op: '<=', value: Math.round((1.8 + r(1.5)) * 10) / 10 });
  if (r() < 0.5) rules.push({ key: 'cap', op: '>=', value: int(1, 3) * 10 });
  if (r() < 0.4) rules.push({ key: 'range', op: '>=', value: int(2, 6) * 100 });
  if (r() < 0.4) rules.push({ key: 'w', op: '<=', value: int(2, 5) });
  const req = { gun: 0, mag: true, rules, parts: r() < 0.3 ? [int(1, items.length - 1)] : [], cats: r() < 0.4 ? [{ id: 'laser', name: 'laser' }] : [] };
  return { db: { items, lists, kits: [] }, req, price: n => price[n] };
}

// Every build there is.
function* builds(db, n) {
  const slots = db.items[n].slots;
  function* fill(k) {
    if (k === slots.length) { yield {}; return; }
    for (const rest of fill(k + 1)) {
      if (!slots[k].req) yield rest;
      for (const x of db.lists[slots[k].list]) for (const kid of builds(db, x)) yield { ...rest, [k]: kid };
    }
  }
  for (const kids of fill(0)) yield { n, kids };
}
// The cheapest one that passes, by trying them all: { cost, build } or null.
function bruteForce({ db, req, price }) {
  let best = null, tried = 0;
  for (const b of builds(db, req.gun)) {
    tried++;
    const cost = G.walk(b).slice(1).reduce((s, p) => s + price(p.n), 0);
    if (cost === Infinity || (best && cost >= best.cost)) continue;
    if (G.check(db, b, req).ok) best = { cost, build: b };
  }
  return { best, tried };
}
module.exports = { randomGun, builds, bruteForce, dice };
