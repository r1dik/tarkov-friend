'use strict';
// Data for the Gunsmith tab: every gun and attachment with its slots, what fits in them, what can't go together and
// the numbers the game works a gun's stats out from; the quests that want a gun built; and where this character can
// get each part. The building itself (stats, checks, finding a build) is in public/gunsmith-core.js.

const { analyzeItem, canBuy } = require('./flea');
const { pricer } = require('./trades');
const { questsMissing } = require('./tradequests');
const { caliberName } = require('./ammo');

const GUN = 'ItemPropertiesWeapon', PRESET = 'ItemPropertiesPreset';
// The game's three sorts of parts (its Weapon modding screen has a box for each): vital, functional, gear.
const KINDS = { '55802f4a4bdc2ddb688b4569': 'v', '550aa4154bdc2dd8348b456b': 'f', '55802f3e4bdc2de7118b4584': 'g' };
// Stocks that fold, which takes the cell they stick out by off the gun's width. tarkov.dev doesn't say which do. From players
// (Dec 30 2026): the AKS-74U's own, for the AKS-74U quest (tarkov.help, raidsignal.com, lfcarry.com, a Steam thread: "folded (3x2)");
// the AKS-74's, of the same family; the AK-100 polymer one, for the AK-105 quest (lfcarry.com). Any other stays unfolded here.
const FOLDS = new Set(['57dc347d245977596754e7a1', '5ab626e4d8ce87272e4c6e43', '5ac50c185acfc400163398d4']);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

// tarkov.dev's items file -> { items: [...], lists: [[...]], kits: [...] }. Items point at each other by their place in
// `items`, and slots that take the same parts share one list, which keeps it small enough to send to the page.
function normalizeGuns(raw) {
  const all = Array.isArray(raw?.items) ? raw.items : Object.values(raw?.items || {});
  const src = all.filter(i => i?.properties?.slots || i?.properties?.propertiesType === GUN);
  const byId = new Map(src.map(i => [i.id, i]));
  // Only what some gun can take, itself or through another part.
  const inCat = new Map();
  for (const i of src) for (const c of i.categories || []) { if (!inCat.has(c)) inCat.set(c, []); inCat.get(c).push(i.id); }
  const fits = s => {
    const f = s.filters || {}, no = new Set(f.excludedItems || []), noCat = new Set(f.excludedCategories || []);
    const ids = new Set(f.allowedItems || []);
    for (const c of f.allowedCategories || []) for (const id of inCat.get(c) || []) ids.add(id);
    return [...ids].filter(id => byId.has(id) && !no.has(id) && !(byId.get(id).categories || []).some(c => noCat.has(c)) && byId.get(id).properties.propertiesType !== GUN);
  };
  const guns = src.filter(i => i.properties.propertiesType === GUN && (i.properties.slots || []).length);
  const at = new Map(), order = [];
  const add = id => { if (!at.has(id)) { at.set(id, order.length); order.push(id); } return at.get(id); };
  for (const g of guns) add(g.id);
  const lists = [], listAt = new Map();
  const items = [];
  for (let n = 0; n < order.length; n++) {
    const i = byId.get(order[n]), p = i.properties;
    const slots = (p.slots || []).map(s => {
      const ok = fits(s).map(add).sort((a, b) => a - b), key = ok.join();
      if (!listAt.has(key)) { listAt.set(key, lists.length); lists.push(ok); }
      return { id: s.id, name: s.name || s.nameId, key: s.nameId, ...(s.required ? { req: 1 } : {}), list: listAt.get(key) };
    });
    const size = p.increaseSize || {};
    const it = { id: i.id, name: i.name, short: i.shortName, icon: i.iconLink || null, ...(num(i.minLevelForFlea) ? { fleaLevel: num(i.minLevelForFlea) } : {}), ergo: num(p.ergonomics), weight: num(i.weight), cats: i.categories || [], slots };
    if (p.propertiesType === GUN) {
      Object.assign(it, { gun: 1, rv: num(p.recoilVertical), rh: num(p.recoilHorizontal), w: num(i.width) || 1, h: num(i.height) || 1, range: num(p.sightingRange),
        coi: num(p.centerOfImpact), caliber: p.caliber || null });
    } else {
      it.recoil = num(p.recoilModifier);
      const kind = (i.categories || []).map(c => KINDS[c]).find(Boolean);
      if (kind) it.kind = kind;
      if (num(p.accuracyModifier)) it.acc = num(p.accuracyModifier);
      if (num(p.centerOfImpact)) it.coi = num(p.centerOfImpact);
      if (p.capacity) it.cap = num(p.capacity);
      if (num(p.sightingRange)) it.range = num(p.sightingRange);
      const s = [size.left, size.right, size.up, size.down].map(num);
      if (s.some(Boolean)) it.size = s;
      if (p.increaseSizeForced) it.forced = 1;
      if (FOLDS.has(i.id)) it.folds = 1;
    }
    if (i.conflictingItems?.length) it.not = i.conflictingItems;
    if (i.conflictingSlotIds?.length) it.notSlots = i.conflictingSlotIds;
    if (i.conflictingCategories?.length) it.notCats = i.conflictingCategories;
    items.push(it);
  }
  for (const it of items) {
    if (!it.not) continue;
    it.not = it.not.map(id => at.get(id)).filter(n => n !== undefined);
    if (!it.not.length) delete it.not;
  }
  // Guns as they're sold: the presets, and the gun itself, which tarkov.dev prices with its standard parts on it.
  const kits = [];
  const parts = i => (i.containsItems || []).flatMap(c => Array(Math.min(Number(c.count) || 1, 8)).fill(typeof c.item === 'string' ? c.item : c.item?.id));
  for (const i of all) {
    const p = i?.properties;
    if (p?.propertiesType !== PRESET) continue;
    const gun = at.get(typeof p.baseItem === 'string' ? p.baseItem : p.baseItem?.id);
    if (gun === undefined) continue;
    const has = parts(i).map(id => at.get(id)).filter(n => n !== undefined && n !== gun);
    kits.push({ id: i.id, name: i.name, icon: i.gridImageLink || i.iconLink || null, gun, parts: has, ...(p.default ? { std: 1 } : {}),
      game: { ergo: p.ergonomics ?? null, rv: p.recoilVertical ?? null, rh: p.recoilHorizontal ?? null, moa: p.moa ?? null, weight: i.weight ?? null, w: i.width ?? null, h: i.height ?? null } });
  }
  for (const g of guns) kits.push({ id: g.id, name: g.name, icon: g.gridImageLink || g.iconLink || null, gun: at.get(g.id), parts: parts(g).map(id => at.get(id)).filter(n => n !== undefined && !items[n].gun), std: 1 });
  if (!guns.length) throw new Error('the items file had no guns');
  return { items, lists, kits };
}

// The quest steps that want a gun built, with what each asks for and the guns the quest hands out when it's taken.
function buildSteps(rawTasks, rawItems) {
  const catName = c => { const x = rawItems?.itemCategories?.[c]; return CAT_NAMES[c] || x?.name || 'part of one kind'; };
  const out = [];
  for (const t of Object.values(rawTasks?.tasks || rawTasks || {})) {
    if (!t?.id) continue;
    for (const o of t.objectives || []) {
      if (o?.type !== 'buildWeapon') continue;
      const id = x => (typeof x === 'string' ? x : x?.id);
      out.push({ id: o.id, taskId: t.id, name: t.name, optional: !!o.optional, gun: id(o.item), attrs: o.buildAttributes || {}, parts: (o.containsAll || []).map(id).filter(Boolean),
        cats: (o.containsCategory || []).map(id).filter(Boolean).map(c => ({ id: c, name: catName(c) })), ...(o.containsOne?.length ? { oneOf: o.containsOne.map(id) } : {}),
        gifts: (t.startRewards?.items || []).map(r => id(r.item)).filter(Boolean) });
    }
  }
  return out;
}
// tarkov.dev's category names, as players say them.
const CAT_NAMES = { '550aa4cd4bdc2dd8348b456c': 'suppressor', '55818b164bdc2ddc698b456c': 'tactical device (flashlight or laser)', '55818af64bdc2d5b648b4570': 'foregrip' };

// The Gunsmith quests in the order you get them: the ones each level opens, then the numbered Master line. tarkov.dev has no
// order for the first ones. The old part numbers are from a player guide (lfcarry.com, Dec 2026), which has the first five.
const OLD_PARTS = { 'Gunsmith - MP-133': 1, 'Gunsmith - AKS-74U': 2, 'Gunsmith - HK MP5': 3, 'Gunsmith - OP-SKS': 4, 'Gunsmith - Model 870': 5 };
function orderSteps(steps, tasks) {
  const level = new Map(tasks.map(t => [t.id, t.minPlayerLevel || 0]));
  const key = s => {
    const master = /^Gunsmith Master - Part (\d+)/.exec(s.name);
    return [/^Gunsmith/.test(s.name) ? 0 : 1, master ? 1 : 0, master ? Number(master[1]) : level.get(s.taskId) || 0, OLD_PARTS[s.name] || 99];
  };
  return steps.map(s => ({ ...s, ...(OLD_PARTS[s.name] ? { oldPart: OLD_PARTS[s.name] } : {}) })).sort((a, b) => {
    const x = key(a), y = key(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return a.name.localeCompare(b.name, 'en', { numeric: true });
  });
}

// Every way to get a part or a gun: { id: [{ kind: 'trader' | 'flea' | 'barter', price, ok, ... }] }. ok: this character can
// do it now. A barter's price is what its items cost (traderPrice: without the flea; null when a trader doesn't sell one), and
// so is a hideout craft's. gap: how far off one he can't do yet is, in trader or station levels, a quest counting for half of one.
// built: his hideout, { station id: level }. taken: quests he's on or has done; some trades open when their quest is taken (lib/tradequests.js).
function gunOffers({ ids, items, flea = {}, profile = {}, levels = {}, done = null, barters = [], crafts = [], built = {}, taken = done, fleaLevels = {} }) {
  const byId = new Map(items.map(i => [i.id, i])), want = new Set(ids), out = {};
  const put = (id, o) => (out[id] ||= []).push(o);
  const level = profile.playerLevel ?? 1;
  const gap = (need, has, quest) => Math.max(0, (need || 1) - (has || 1)) + (quest ? 0.5 : 0);
  for (const id of want) {
    const it = byId.get(id);
    if (!it) continue;
    for (const o of it.traderBuy || []) {
      if (!(o.priceRUB > 0)) continue;
      const quest = o.quest && done && !done.has(o.quest);
      put(id, { kind: 'trader', where: o.trader, level: o.level || 1, price: Math.round(o.priceRUB), ok: canBuy(o, levels, done), gap: gap(o.level, levels[o.trader], quest), ...(o.limit ? { limit: o.limit } : {}), ...(quest ? { quest: o.quest } : {}) });
    }
    const a = analyzeItem(it, flea, profile);
    if (a.fleaPrice && !it.noFlea && flea.enabled !== false) {
      const need = Math.max(flea.minPlayerLevel ?? 15, fleaLevels[id] || 0);
      put(id, { kind: 'flea', where: 'Flea', price: Math.round(a.fleaPrice), ok: level >= need, gap: Math.max(0, need - level) / 10, ...(level < need ? { playerLevel: need } : {}) });
    }
  }
  const any = pricer(items, flea, profile, levels, done), cash = pricer(items, { ...flea, enabled: false }, profile, levels, done);
  const total = (b, p) => b.inputs.reduce((s, i) => { const x = p(i.id); return s === null || x.buy == null || x.buyLocked ? null : s + x.buy * i.count; }, 0);
  const wants = list => list.map(i => ({ id: i.id, name: byId.get(i.id)?.name || 'an item', short: byId.get(i.id)?.shortName || '?', count: i.count }));
  for (const b of barters) {
    if (!want.has(b.out.id)) continue;
    const quest = questsMissing(b, done, taken)[0];
    const per = v => (v == null ? null : Math.round(v / (b.out.count || 1)));
    put(b.out.id, { kind: 'barter', where: b.trader, level: b.level, price: per(total(b, any)), traderPrice: per(total(b, cash)), ok: canBuy({ level: b.level, trader: b.trader }, levels) && !quest, gap: gap(b.level, levels[b.trader], quest), ...(b.buyLimit ? { limit: b.buyLimit } : {}),
      ...(quest ? { quest: quest.id } : {}), wants: wants(b.inputs) });
  }
  // What a craft uses up counts; tools come back.
  for (const c of crafts) {
    if (!want.has(c.out.id)) continue;
    const quest = questsMissing(c, c.quests ? done : taken, taken)[0], has = built[c.stationId] || 0, used = { inputs: c.inputs.filter(i => !i.tool) };
    const per = v => (v == null ? null : Math.round(v / (c.out.count || 1)));
    put(c.out.id, { kind: 'craft', where: c.station, level: c.level, price: per(total(used, any)), traderPrice: per(total(used, cash)), ok: has >= c.level && !quest, gap: Math.max(0, c.level - has) + (quest ? 0.5 : 0),
      ...(quest ? { quest: quest.id } : {}), wants: wants(used.inputs), tools: wants(c.inputs.filter(i => i.tool)) });
  }
  return out;
}

// What the Gunsmith tab gets. have: the stamp of the parts data the page already holds, so it's sent only once.
function gunView({ guns, have = null, items, trades, tasks, profile, progress = {}, levels, done, built = {} }) {
  const db = guns.data, stamp = `${guns.fetchedAt}`;
  const steps = orderSteps(db.steps, tasks).map(s => ({ ...s, status: progress[s.taskId] || null }));
  const cats = new Set([...steps.flatMap(s => s.cats.map(c => c.id)), ...db.items.flatMap(i => i.notCats || [])]);
  const ids = [...db.items.map(i => i.id), ...db.kits.map(k => k.id)];
  const fleaLevels = Object.fromEntries(db.items.filter(i => i.fleaLevel).map(i => [i.id, i.fleaLevel]));
  const offers = gunOffers({ ids, items: items.items, flea: items.flea, profile, levels, done, barters: trades.barters, crafts: trades.crafts || [], built,
    taken: new Set([...(done || []), ...Object.keys(progress).filter(id => progress[id] === 'active' || progress[id] === 'done')]), fleaLevels });
  const sells = new Set(Object.values(offers).flat().filter(o => o.kind === 'trader' || o.kind === 'barter').map(o => o.where));
  const names = new Map(tasks.map(t => [t.id, t.name]));
  const quests = Object.fromEntries([...new Set(Object.values(offers).flat().map(o => o.quest).filter(Boolean))].map(id => [id, names.get(id) || null]));
  return { stamp, steps, offers, quests, traders: trades.traders.filter(t => sells.has(t.name)),
    fleaShut: !!items.flea?.shut, fleaLevel: items.flea?.minPlayerLevel ?? 15, playerLevel: profile.playerLevel ?? 1,
    ...(have === stamp ? {} : { db: { items: db.items.map(i => ({ ...i, cats: i.cats.filter(c => cats.has(c)), ...(i.gun ? { caliber: caliberName(i.caliber) } : {}) })), lists: db.lists, kits: db.kits } }) };
}

module.exports = { normalizeGuns, buildSteps, orderSteps, gunOffers, gunView };
