'use strict';
// Cultist Circle tab: the cheapest things to sacrifice, from traders and (if wanted) the flea, and the fixed recipes.
//
// The circle adds up the base value of up to five things, tarkov.dev's basePrice, not what they cost. 350,001 or more
// takes 14 hours and gives better loot; from 400,000 there's a 25% chance of a 6 hour one with things his quests and
// hideout still want. What a gun counts for isn't known for sure: players' tests (cultistcircle.com's lab, up to Dec 22
// 2026, and one gun after update 1.4) show it's more than its listed value, and fit a rule where the gun counts once, a part on it twice, a part on
// that part three times. So a gun has two values here: listed (safe) and that rule's (a guess, marked "?").
const { gunOffers } = require('./gunsmith');
const { analyzeItem } = require('./flea');
const Gunsmith = require('../public/gunsmith-core');
const GunPrices = require('../public/gunsmith-prices');
const { RECIPES, REFUSED, TRIED, TRIED_BASE, keyOf: recipeKey } = require('./circle-recipes');

const TARGETS = { 400: 400000, 350: 350001 };
const SLOTS = 5, GRID = [9, 6], AMULET = 1.15;
const GUESS_SPARE = 1.03; // a set that leans on the guess has to clear the target by this much

const partValue = (db, node, base, depth = 0) => {
  const own = base.get(db.items[node.n].id);
  if (!(own >= 0)) return NaN;
  return Object.values(node.kids || {}).reduce((s, k) => s + partValue(db, k, base, depth + 1), own * (depth + 1));
};

// Guns as they're sold: id -> { listed, guess }. guess is null when a part can't be placed or priced.
function gunValues(db, items) {
  const base = new Map(items.map(i => [i.id, i.basePrice || 0]));
  const sold = new Set(db.kits.filter(k => k.game).map(k => k.gun)), out = new Map();
  for (const k of db.kits) {
    // tarkov.dev lists a gun's standard build under the gun's own id as well as the preset's: the preset is the one sold.
    if (!k.game && sold.has(k.gun)) { out.set(k.id, null); continue; }
    const { build, left } = Gunsmith.fromParts(db, k.gun, k.parts);
    const flat = [k.gun, ...k.parts].reduce((s, n) => s + (base.get(db.items[n].id) || 0), 0);
    const listed = k.game ? base.get(k.id) || flat : flat;
    const guess = left.length ? null : partValue(db, build, base);
    out.set(k.id, { listed, guess: guess > listed ? Math.floor(guess) : null, w: k.game?.w, h: k.game?.h });
  }
  return out;
}

// What an item is worth to the circle: { value, guess, why } or null when it can't go in. guess: the higher value it
// probably has, when that isn't sure. why: 'gun' or 'armor', when even the listed one needs a word.
function worth(it, guns) {
  if (!it || !(it.basePrice > 0) || REFUSED.has(it.id) || it.ammo) return null;
  const types = it.types || [];
  if (types.includes('ammoBox') || types.includes('ammo') || /sealed weapon case|christmas gift/i.test(it.name)) return null;
  if (guns.has(it.id)) { const g = guns.get(it.id); return g && { value: g.listed, guess: g.guess, why: 'gun' }; }
  if (types.includes('gun') || types.includes('preset')) return null; // a gun with no parts data: can't say
  if (['armor', 'helmet', 'rig', 'armorPlate'].some(t => types.includes(t))) return { value: it.basePrice, guess: null, why: 'armor' };
  return { value: it.basePrice, guess: null, why: null };
}

// Used up in steps, so the cheapest flea offer can be a nearly spent one.
const partlyUsed = it => (it.types || []).some(t => ['keys', 'meds', 'provisions', 'injectors'].includes(t)) && !(it.types || []).includes('injectors')
  || /repair kit|fuel/i.test(it.name);

// What each copy costs, cheapest first (up to five), under the switches: [{ cost, offer }]. need: with fewer flea offers
// than that it isn't counted there.
// sw: { flea, now, barter, restock }. restock: no more than a trader sells him before the next restock.
function copies(it, offers, sw, need = SLOTS) {
  const list = [];
  for (const o of offers || []) {
    if (o.kind === 'flea' ? !sw.flea : o.kind === 'barter' ? !sw.barter : false) continue;
    if (sw.now && !o.ok) continue;
    let cost = GunPrices.cost(o, sw);
    if (!(cost > 0)) continue;
    if (o.kind === 'flea') {
      if (it.offers != null && it.offers < need) continue;
      // One cheap offer is gone after one: the day's average is nearer what the next ones cost.
      cost = Math.max(cost, it.avg24h || 0);
    }
    list.push({ cost, offer: o, most: o.kind !== 'flea' && o.limit > 0 && sw.restock ? o.limit : SLOTS });
  }
  list.sort((a, b) => a.cost - b.cost || (a.offer.kind === 'barter') - (b.offer.kind === 'barter'));
  const out = [];
  // One trader's cash offers for the same thing at several levels share a limit.
  const left = new Map();
  for (const o of list) {
    const key = `${o.offer.kind} ${o.offer.where} ${o.offer.level || ''}`;
    let n = Math.min(left.get(key) ?? o.most, SLOTS - out.length);
    left.set(key, (left.get(key) ?? o.most) - n);
    while (n-- > 0) out.push({ cost: o.cost, offer: o.offer });
  }
  return out;
}

// Can these all lie in the circle's grid at once, turned any way?
function fits(sizes, [W, H] = GRID) {
  if (sizes.reduce((s, [w, h]) => s + w * h, 0) > W * H) return false;
  const rects = [...sizes].sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  const full = (1 << W) - 1, rows = Array(H).fill(0);
  const put = k => {
    if (k === rects.length) return true;
    const [a, b] = rects[k];
    for (const [w, h] of a === b ? [[a, b]] : [[a, b], [b, a]]) {
      if (w > W || h > H) continue;
      for (let y = 0; y + h <= H; y++) for (let x = 0; x + w <= W; x++) {
        const m = (((1 << w) - 1) << x) & full;
        let free = true;
        for (let r = y; r < y + h && free; r++) if (rows[r] & m) free = false;
        if (!free) continue;
        for (let r = y; r < y + h; r++) rows[r] |= m;
        if (put(k + 1)) return true;
        for (let r = y; r < y + h; r++) rows[r] &= ~m;
      }
    }
    return false;
  };
  return put(0);
}

const STEP = 100; // values are counted in hundreds, rounded down, so a set never comes out worth more than it is
const FUSS = 1000; // roubles a second kind of thing has to save before it's worth buying

// The cheapest set of up to `slots` things worth at least `target`: { cost, items: [[good, count]] } or null.
// goods: [{ id, value, size: [w, h], copies: [{ cost }] }] (copies cheapest first). most: id -> fewer copies than it has.
function cheapestSet(goods, target, { slots = SLOTS, most = new Map() } = {}) {
  const goal = Math.ceil(target / STEP), W = goal + 1;
  const list = goods.filter(g => g.copies.length && g.value >= STEP && most.get(g.id) !== 0).sort((a, b) => a.copies[0].cost - b.copies[0].cost);
  const count = g => Math.min(g.copies.length, slots, most.get(g.id) ?? slots);
  // Something can only be in it if there aren't already five copies of better things for less.
  const use = [];
  for (const g of list) {
    let better = 0;
    for (const h of use) { if (h.value >= g.value) for (let n = 0; n < count(h) && h.copies[n].cost + FUSS <= g.copies[0].cost; n++) better++; if (better >= slots) break; }
    if (better < slots) use.push(g);
  }
  // best[k][v]: the least it costs to reach v with k things at most, going through the goods one by one.
  const best = Array.from({ length: slots + 1 }, () => { const a = new Float64Array(W).fill(Infinity); a[0] = 0; return a; });
  const took = use.map(g => {
    const worth = Math.floor(g.value / STEP), sum = [0], pick = Array.from({ length: slots + 1 }, () => new Uint8Array(W));
    for (let n = 1; n <= count(g); n++) sum.push(sum[n - 1] + g.copies[n - 1].cost);
    for (let k = slots; k > 0; k--) for (let n = 1; n < sum.length && n <= k; n++) {
      const from = best[k - n], to = best[k], p = pick[k], gain = n * worth, cost = sum[n] + FUSS;
      for (let v = 1; v < W; v++) { const c = from[v > gain ? v - gain : 0] + cost; if (c < to[v]) { to[v] = c; p[v] = n; } }
    }
    return { g, worth, sum, pick };
  });
  if (best[slots][goal] === Infinity) return null;
  const items = [];
  let k = slots, v = goal, cost = 0;
  for (let i = took.length - 1; i >= 0 && v > 0; i--) {
    const n = took[i].pick[k][v];
    if (!n) continue;
    items.push([took[i].g, n]); cost += took[i].sum[n];
    k -= n; v = Math.max(0, v - n * took[i].worth);
  }
  return { cost, items };
}

// The cheapest sets, each next one without the thing that brings most of the value to the ones before it. One that
// doesn't fit in the circle's grid is tried again with one less of its biggest thing.
function cheapestSets(goods, target, { count = 4, dear = 2.5 } = {}) {
  const out = [], most = new Map();
  for (let tries = 0; out.length < count && tries < 25; tries++) {
    const s = cheapestSet(goods, target, { most });
    if (!s || (out.length && s.cost > out[0].cost * dear)) break;
    if (!fits(s.items.flatMap(([g, n]) => Array(n).fill(g.size)))) {
      const [big, n] = [...s.items].sort((x, y) => y[0].size[0] * y[0].size[1] - x[0].size[0] * x[0].size[1])[0];
      most.set(big.id, n - 1);
      continue;
    }
    out.push(s);
    most.set([...s.items].sort((x, y) => y[0].value * y[1] - x[0].value * x[1])[0][0].id, 0);
  }
  return out;
}

// What an item's tooltip says: where it can be had now or later (the best four), and who pays the most for it.
function itemInfo(it, offers, { flea, profile, names, gun = false, name = null }) {
  const buys = (offers || []).filter(o => (o.kind === 'flea' ? !gun : o.price > 0 || o.wants)).sort((a, b) => !!b.ok - !!a.ok || (a.price ?? Infinity) - (b.price ?? Infinity)).slice(0, 4)
    .map(o => ({ kind: o.kind, where: o.where, level: o.level || null, price: o.price ?? null, ok: !!o.ok, limit: o.limit || null, ...(o.quest ? { quest: names.get(o.quest) || 'a quest' } : {}),
      ...(o.playerLevel ? { playerLevel: o.playerLevel } : {}), ...(o.wants ? { wants: o.wants.map(w => ({ short: w.short, count: w.count })) } : {}) }));
  const best = analyzeItem(it, flea, profile).bestTrader;
  return { name: name || it.name, short: it.shortName || null, icon: it.icon || null, grid: it.grid || null, base: it.basePrice || null, buys, noFlea: !!it.noFlea || gun, sell: best ? { where: best.trader, price: Math.round(best.priceRUB) } : null };
}

// ticked: the one-time recipes marked done on this character ({ key: when }). elsewhere: { mode, ticked } of the character it may
// share them with. Everything the tab shows. sw: { target: 400 | 350, flea, now, barter, restock, amulet }.
function circleView({ items, guns, trades = { barters: [], traders: [] }, tasks = [], profile = {}, levels = {}, done = null, taken = done, ticked = {}, elsewhere = null, sw }) {
  const all = items.items, flea = items.flea || {}, byId = new Map(all.map(i => [i.id, i]));
  const db = guns || { items: [], kits: [], lists: [] };
  const values = gunValues(db, all);
  const fleaLevels = Object.fromEntries(all.filter(i => i.fleaLevel).map(i => [i.id, i.fleaLevel]));
  const offers = gunOffers({ ids: all.map(i => i.id), items: all, flea, profile, levels, done, taken, barters: trades.barters, fleaLevels });
  const goal = TARGETS[sw.target] || TARGETS[400], target = Math.ceil(goal / (sw.amulet ? AMULET : 1));
  const goods = [];
  for (const it of all) {
    const w = worth(it, values);
    if (!w) continue;
    // A gun on the flea comes with any parts and any wear, so only a trader's counts.
    const c = copies(it, w.why === 'gun' ? (offers[it.id] || []).filter(o => o.kind !== 'flea') : offers[it.id], sw);
    if (!c.length) continue;
    const g = values.get(it.id);
    goods.push({ id: it.id, value: w.value, guess: w.guess, why: w.why, size: [g?.w || it.w || 1, g?.h || it.h || 1], copies: c });
  }
  const good = new Map(goods.map(g => [g.id, g]));
  const row = (set, kind, value) => {
    const parts = set.items.map(([g, n]) => {
      const it = byId.get(g.id), buys = [];
      for (const c of g.copies.slice(0, n)) { const b = buys.find(x => x.offer === c.offer); if (b) b.count++; else buys.push({ ...c, count: 1 }); }
      return { id: g.id, name: it.name, shortName: it.shortName, icon: it.icon, count: n, value: g.value, guess: g.guess, why: g.why,
        buys: buys.map(b => ({ kind: b.offer.kind, where: b.offer.where, level: b.offer.level || null, cost: b.cost, count: b.count, limit: b.offer.limit || null, ok: b.offer.ok, quest: b.offer.quest || null,
          playerLevel: b.offer.playerLevel || null, ...(b.offer.wants ? { wants: b.offer.wants } : {}), ...(b.offer.kind === 'flea' && partlyUsed(it) ? { full: true } : {}) })) };
    });
    return { kind, cost: Math.round(set.cost), value: Math.floor(value), parts };
  };
  const sum = (set, key) => set.items.reduce((s, [g, n]) => s + (key(g)) * n, 0);
  const sets = [], keys = new Set(), keyOf = s => s.items.map(([g, n]) => `${g.id}x${n}`).sort().join();
  // What adds up on listed values alone, armor left out.
  for (const s of cheapestSets(goods.filter(g => g.why !== 'armor'), target)) { keys.add(keyOf(s)); sets.push(row(s, 'sure', sum(s, g => g.value))); }
  // What players put in and got the timer for.
  const tried = [];
  for (const t of TRIED) {
    if (t.reaches < target || !t.items.every(([id, n]) => good.get(id)?.copies.length >= n && byId.get(id).basePrice === TRIED_BASE[id])) continue;
    const s = { items: t.items.map(([id, n]) => [good.get(id), n]), since: t.since };
    s.cost = s.items.reduce((c, [g, n]) => c + g.copies.slice(0, n).reduce((x, y) => x + y.cost, 0), 0);
    if (!keys.has(keyOf(s))) tried.push([s, t.reaches]);
  }
  for (const [s, reaches] of tried.sort((a, b) => a[0].cost - b[0].cost).slice(0, 3)) { keys.add(keyOf(s)); sets.push({ ...row(s, 'tried', reaches), ...(s.since ? { since: s.since } : {}) }); }
  // What would be cheaper still if the guess about guns is right, or armor counts as listed.
  const guessed = goods.map(g => ({ ...g, sure: g.value, value: g.guess || g.value }));
  const sureBest = Math.min(...sets.filter(s => s.kind === 'sure').map(s => s.cost));
  for (const s of cheapestSets(guessed, Math.ceil(target * GUESS_SPARE))) {
    if (keys.has(keyOf(s)) || s.cost >= sureBest) continue;
    const back = { cost: s.cost, items: s.items.map(([g, n]) => [good.get(g.id), n]) };
    sets.push(row(back, 'guess', sum(back, g => g.guess || g.value)));
  }
  sets.sort((a, b) => a.cost - b.cost);

  // The fixed recipes, with what the ingredients cost under the same switches.
  const thing = ([id, count], names) => { const it = byId.get(id); return { id, count, name: names?.[id] || it?.name || 'an item tarkov.dev has no data for', shortName: it?.shortName || '?', icon: it?.icon || null }; };
  // What things bring when he sells them where he gets the most now. more: some of it nobody buys, so it's at least this.
  const most = id => { const it = byId.get(id); if (!it) return 0; const a = analyzeItem(it, flea, profile); return Math.round(Math.max(a.bestTrader?.priceRUB || 0, a.fleaLocked ? 0 : a.fleaNet || 0)); };
  const sale = l => { let sum = 0, more = false; for (const [id, n] of l) { const v = most(id); if (v > 0) sum += v * n; else more = true; } return { sum, more }; };
  const reward = r => {
    if (r.pool) { const all = r.pool.of.map(id => sale([[id, 1]])); return { sum: Math.round(all.reduce((s, x) => s + x.sum, 0) / all.length * r.pool.pick), more: all.some(x => x.more), about: true }; }
    const ways = [r.out, ...(r.or || [])].map(sale);
    return { sum: Math.min(...ways.map(w => w.sum)), more: ways[0].more, about: ways.some(w => w.sum !== ways[0].sum) };
  };
  const recipes = RECIPES.map((r, n) => {
    let cost = 0;
    const ins = r.in.map(p => {
      const it = byId.get(p[0]), c = it ? copies(it, offers[p[0]], sw, p[1]) : [];
      const ok = c.length >= p[1];
      const total = ok ? c.slice(0, p[1]).reduce((s, x) => s + x.cost, 0) : null;
      cost = cost === null || total === null ? null : cost + total;
      return { ...thing(p, r.names), cost: total === null ? null : Math.round(total), at: ok ? [...new Set(c.slice(0, p[1]).map(x => (x.offer.kind === 'flea' ? 'Flea' : `${x.offer.where} ${x.offer.level}`)))] : [] };
    });
    const key = recipeKey(r), got = r.text ? null : reward(r), puts = sale(r.in);
    return { n, key, done: !r.repeat && !!ticked[key], ...(!r.repeat && elsewhere?.ticked?.[key] ? { elsewhere: elsewhere.mode } : {}), group: r.group, in: ins, out: r.out.map(p => thing(p, r.names)), ...(r.or ? { or: r.or.map(l => l.map(p => thing(p, r.names))) } : {}),
      ...(r.pool ? { pool: { pick: r.pool.pick, of: r.pool.of.map(id => thing([id, 1])) } } : {}), text: r.text || null, min: r.min, repeat: !!r.repeat, unsure: r.unsure || null,
      // worth: what the reward sells for (null: nobody buys any of it). gain: how much more than what goes in would sell for.
      ...(got?.sum ? { worth: got.sum, gain: got.sum - puts.sum, ...(got.more ? { more: true } : {}), ...(got.about ? { about: true } : {}) } : { worth: null, gain: null }), cost: cost === null ? null : Math.round(cost) };
  });
  const names = new Map(tasks.map(t => [t.id, t.name]));
  const sells = new Set(Object.values(offers).flat().filter(o => o.kind !== 'flea').map(o => o.where));
  const info = {}, called = Object.assign({}, ...RECIPES.map(r => r.names));
  const shown = [...sets.flatMap(s => s.parts), ...recipes.flatMap(r => [...r.in, ...r.out, ...(r.or || []).flat(), ...(r.pool?.of || [])])];
  for (const { id } of shown) if (!info[id] && byId.has(id)) info[id] = itemInfo(byId.get(id), offers[id], { flea, profile, names, gun: values.has(id), name: called[id] });
  return { sets, recipes, info, goal, target, quests: Object.fromEntries([...new Set(sets.flatMap(s => s.parts.flatMap(p => p.buys.map(b => b.quest))).filter(Boolean))].map(id => [id, names.get(id) || null])),
    traders: trades.traders.filter(t => sells.has(t.name)), fleaShut: !!flea.shut, fleaLevel: flea.minPlayerLevel ?? 15, playerLevel: profile.playerLevel ?? 1 };
}

module.exports = { circleView, cheapestSet, cheapestSets, gunValues, worth, copies, fits, TARGETS };
