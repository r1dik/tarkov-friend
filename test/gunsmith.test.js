'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../public/gunsmith-core');
const P = require('../public/gunsmith-prices');
const { normalizeGuns, buildSteps, orderSteps, gunOffers } = require('../lib/gunsmith');
const { TarkovDev } = require('../lib/tarkovdev');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { createApp } = require('../server');
const { randomGun, bruteForce, dice } = require('./helpers/guns');

const LASER = '55818b164bdc2ddc698b456c';
const slot = (id, name, allowed, required = false, cats = []) => ({ id, nameId: `mod_${name.toLowerCase()}`, name, required, filters: { allowedItems: allowed, allowedCategories: cats, excludedItems: [], excludedCategories: [] } });
const mod = (id, over = {}, props = {}) => ({ id, name: `${id} part`, shortName: id, weight: 0.1, categories: ['mod'], types: ['mods'], basePrice: 100, width: 1, height: 1, conflictingItems: [], conflictingSlotIds: [], containsItems: [], ...over,
  properties: { propertiesType: 'ItemPropertiesWeaponMod', ergonomics: 0, recoilModifier: 0, accuracyModifier: 0, slots: [], ...props } });
const buy = (trader, price, level = 1, taskUnlock = null) => ({ trader, price, priceRUB: price, currency: 'RUB', minTraderLevel: level, taskUnlock });

// The way tarkov.dev's items file has them.
const RAW = { itemCategories: { [LASER]: { name: 'Comb. tact. device' } }, fleaMarket: { minPlayerLevel: 15, enabled: true, sellOfferFeeRate: 0.03, sellRequirementFeeRate: 0.03 }, items: Object.fromEntries([
  { id: 'gun', name: 'Test gun', shortName: 'TG', weight: 1, width: 2, height: 1, categories: ['weapon'], types: ['gun'], basePrice: 1000, lastLowPrice: 9000, conflictingItems: [], conflictingSlotIds: [],
    containsItems: [{ item: 'short', count: 1 }, { item: 'wood', count: 1 }, { item: 'mag4', count: 1 }],
    properties: { propertiesType: 'ItemPropertiesWeapon', caliber: 'Caliber12g', ergonomics: 40, recoilVertical: 100, recoilHorizontal: 300, sightingRange: 100, centerOfImpact: 0.4,
      slots: [slot('s1', 'Barrel', ['short', 'long'], true), slot('s2', 'Stock', ['wood', 'grip'], true), slot('s3', 'Magazine', ['mag4', 'mag8'], true), slot('s4', 'Mount', ['rail'])] } },
  mod('short', { buyFromTrader: [buy('jaeger', 1000)] }, { propertiesType: 'ItemPropertiesBarrel', ergonomics: -2, centerOfImpact: 0.2, increaseSize: { left: 1 } }),
  mod('long', { buyFromTrader: [buy('jaeger', 1500)] }, { propertiesType: 'ItemPropertiesBarrel', ergonomics: -6, recoilModifier: -0.1, increaseSize: { left: 2 } }),
  mod('wood', { buyFromTrader: [buy('jaeger', 900)] }, { ergonomics: 2, recoilModifier: -0.25, increaseSize: { right: 2 } }),
  mod('grip', { buyFromTrader: [buy('jaeger', 800, 2)], lastLowPrice: 700 }, { ergonomics: 11, recoilModifier: -0.05 }),
  mod('mag4', {}, { propertiesType: 'ItemPropertiesMagazine', capacity: 4 }),
  mod('mag8', { buyFromTrader: [buy('skier', 2000)] }, { propertiesType: 'ItemPropertiesMagazine', capacity: 8, ergonomics: -3 }),
  mod('rail', { buyFromTrader: [buy('skier', 500)] }, { slots: [slot('s5', 'Tactical', [], false, [LASER])] }),
  mod('blue', { categories: [LASER, 'mod'], buyFromTrader: [buy('skier', 3000, 1, 'q-laser')], lastLowPrice: 2500 }, { ergonomics: 1 }),
  mod('red', { categories: [LASER, 'mod'], conflictingItems: ['long'] }, { ergonomics: -1 }),
  { id: 'kit', name: 'Test gun Default', shortName: 'TG Default', weight: 1.3, width: 5, height: 1, categories: ['weapon'], types: ['preset'], basePrice: 1000, buyFromTrader: [buy('jaeger', 8000)],
    containsItems: [{ item: 'gun', count: 1 }, { item: 'short', count: 1 }, { item: 'wood', count: 1 }, { item: 'mag4', count: 1 }],
    properties: { propertiesType: 'ItemPropertiesPreset', baseItem: 'gun', default: true, ergonomics: 40, recoilVertical: 75, recoilHorizontal: 225 } },
  mod('hdd', { name: 'Damaged hard drive', shortName: 'HDD', types: ['barter'], buyFromTrader: [buy('skier', 4000)] }, { propertiesType: undefined, slots: undefined }),
].map(i => [i.id, i])) };
const attrs = o => Object.fromEntries(['accuracy', 'durability', 'effectiveDistance', 'ergonomics', 'height', 'magazineCapacity', 'muzzleVelocity', 'recoil', 'weight', 'width'].map(k => [k, o[k] || { value: 0, compareMethod: '>=' }]));
const TASKS = { tasks: {
  t1: { id: 't1', name: 'Gunsmith - MP-133', trader: 'mechanic', minPlayerLevel: 0, startRewards: { items: [{ item: 'kit', count: 1 }] }, objectives: [{ id: 'o1', type: 'buildWeapon', item: 'gun', containsAll: [], containsCategory: [LASER], containsOne: [],
    buildAttributes: attrs({ durability: { value: 60, compareMethod: '>=' }, ergonomics: { value: 45, compareMethod: '>=' }, recoil: { value: 390, compareMethod: '<=' }, magazineCapacity: { value: 5, compareMethod: '>=' }, width: { value: 3, compareMethod: '<=' } }) }] },
  t2: { id: 't2', name: 'Gunsmith Master - Part 2', trader: 'mechanic', minPlayerLevel: 40, objectives: [{ id: 'o2', type: 'buildWeapon', item: 'gun', containsAll: ['red', 'long'], containsCategory: [], buildAttributes: attrs({}) }] },
  t3: { id: 't3', name: 'Gunsmith Master - Part 10', trader: 'mechanic', minPlayerLevel: 40, objectives: [{ id: 'o3', type: 'buildWeapon', item: 'nope', containsAll: [], containsCategory: [], buildAttributes: attrs({}) }] },
  t4: { id: 't4', name: 'A shotgun for Prapor', trader: 'mechanic', minPlayerLevel: 5, objectives: [{ id: 'o4', type: 'buildWeapon', item: 'gun', containsAll: [], containsCategory: [], buildAttributes: attrs({ ergonomics: { value: 200, compareMethod: '>=' } }) }] },
  'q-laser': { id: 'q-laser', name: 'Laser show', trader: 'mechanic', minPlayerLevel: 2, objectives: [] },
} };
const TRADERS = { traders: Object.fromEntries(['mechanic', 'jaeger', 'skier'].map(k => [k, { id: k, name: k[0].toUpperCase() + k.slice(1), normalizedName: k, levels: [{ level: 1 }, { level: 2 }, { level: 3 }, { level: 4 }] }])) };
const db = normalizeGuns(RAW);
const at = id => db.items.findIndex(i => i.id === id);
const steps = buildSteps(TASKS, RAW);

test('gunsmith: slots, conflicts and presets come out of the items file', () => {
  assert.deepStrictEqual(db.items[0].slots.map(s => s.name), ['Barrel', 'Stock', 'Magazine', 'Mount']);
  // A slot that takes a whole category takes every part in it.
  assert.deepStrictEqual(db.lists[db.items[at('rail')].slots[0].list].map(n => db.items[n].id).sort(), ['blue', 'red']);
  assert.deepStrictEqual(db.items[at('red')].not, [at('long')]);
  assert.ok(!db.items.some(i => i.id === 'hdd'), 'only what fits on a gun');
  assert.strictEqual(db.kits.length, 2);
});

test('gunsmith: a gun\'s stats are its own plus its parts', () => {
  const { build, left } = G.fromParts(db, 0, db.kits.find(k => k.id === 'kit').parts);
  assert.deepStrictEqual(left, []);
  const s = G.stats(db, build);
  assert.deepStrictEqual([s.ergo, s.rv, s.rh, s.recoil, s.weight, s.w, s.h, s.cap, s.range], [40, 75, 225, 300, 1.3, 5, 1, 4, 100]);
  // Sides stick out as far as the longest part there, not all of them added up.
  const long = G.swap(db, build, [0], at('long'));
  assert.strictEqual(G.stats(db, long).w, 6);
  assert.strictEqual(G.stats(db, long).recoil, 260);
});

test('gunsmith: quest rules, and "at least 0" is no rule', () => {
  const req = G.questRules(db, steps[0]);
  assert.deepStrictEqual(req.rules.map(r => `${r.key}${r.op}${r.value}`), ['ergo>=45', 'recoil<=390', 'cap>=5', 'w<=3']);
  assert.strictEqual(req.durability, 60);
  assert.strictEqual(steps[0].cats[0].name, 'tactical device (flashlight or laser)');
  assert.deepStrictEqual(steps[0].gifts, ['kit']);
  const accurate = G.questRules(db, { ...steps[0], attrs: { ...steps[0].attrs, accuracy: { value: 5, compareMethod: '>=' } } });
  assert.deepStrictEqual(accurate.unread, ['accuracy']); // said on the tab rather than passed over
});

test('gunsmith: quests in the order you get them', () => {
  assert.deepStrictEqual(orderSteps(steps, Object.values(TASKS.tasks)).map(s => s.name), ['Gunsmith - MP-133', 'Gunsmith Master - Part 2', 'Gunsmith Master - Part 10', 'A shotgun for Prapor']);
});

const items = Object.values(RAW.items).map(i => ({ id: i.id, name: i.name, shortName: i.shortName, basePrice: i.basePrice, lastLow: i.lastLowPrice || null, avg24h: null, traderSell: [],
  traderBuy: (i.buyFromTrader || []).map(o => ({ trader: TRADERS.traders[o.trader].name, priceRUB: o.priceRUB, level: o.minTraderLevel, ...(o.taskUnlock ? { quest: o.taskUnlock } : {}) })) }));
const barters = [{ id: 'b', trader: 'Mechanic', traderId: 'mechanic', level: 1, inputs: [{ id: 'hdd', count: 1 }], out: { id: 'grip', count: 1 }, taskId: null }];
const offersFor = o => gunOffers({ ids: [...db.items, ...db.kits].map(i => i.id), items, flea: { minPlayerLevel: 15, Ti: 0.03, Tr: 0.03 }, profile: { playerLevel: 5 }, levels: {}, done: new Set(), barters, ...o });

test('gunsmith: where to get a part, by trader level, quest, flea and barter', () => {
  const o = offersFor();
  const all = { now: true, flea: true, barter: true };
  assert.strictEqual(P.pick(o.grip, all).kind, 'barter'); // Jaeger 2 and the flea are both out of reach
  assert.strictEqual(P.pick(o.grip, all).cost, 4000);
  assert.strictEqual(P.pick(o.grip, { ...all, barter: false }), null);
  assert.strictEqual(P.pick(o.blue, all), null);
  assert.strictEqual(P.later(o.blue).quest, 'q-laser');
  assert.strictEqual(P.pick(o.red, { ...all, now: false }), null); // nobody sells it
  const later = offersFor({ profile: { playerLevel: 20 }, levels: { Jaeger: 2 }, done: new Set(['q-laser']) });
  assert.strictEqual(P.pick(later.grip, all).kind, 'flea');
  assert.strictEqual(P.pick(later.grip, { ...all, flea: false }).cost, 800);
  assert.strictEqual(P.pick(later.blue, all).cost, 2500);
  // Some things open on the flea at a higher level than the flea itself.
  assert.strictEqual(P.pick(offersFor({ profile: { playerLevel: 20 }, fleaLevels: { grip: 25 } }).grip, all).kind, 'barter');
  // The season's flea before anyone sells on it.
  assert.ok(!Object.values(offersFor({ flea: { enabled: false, shut: true }, profile: { playerLevel: 20 } })).flat().some(x => x.kind === 'flea'));
});

test('gunsmith: the cheapest build that passes, from what he can get now', () => {
  const offers = offersFor({ done: new Set(['q-laser']) }), sw = { now: true, flea: true, barter: true }, price = P.price(db, offers, sw), req = G.questRules(db, steps[0]);
  const kits = P.kits(db, offers, sw, 0, steps[0].gifts);
  const r = G.find(db, req, { price, kits });
  assert.strictEqual(r.missing, 0);
  assert.ok(G.check(db, r.build, req).ok);
  assert.deepStrictEqual(r.buy.map(n => db.items[n].id).sort(), ['blue', 'grip', 'mag8', 'rail']);
  assert.strictEqual(r.cost, 4000 + 2000 + 500 + 3000); // the gun comes with the quest, and so does its barrel
  assert.deepStrictEqual(r.left.map(n => db.items[n].id).sort(), ['mag4', 'wood']);
});

test('gunsmith: when it can\'t be built yet, the build that lacks the least, and that it\'s certain', () => {
  const offers = offersFor(), sw = { now: true, flea: false, barter: false }, price = P.price(db, offers, sw), req = G.questRules(db, steps[0]);
  const r = G.find(db, req, { price, kits: P.kits(db, offers, sw, 0, steps[0].gifts) });
  assert.ok(r.build && r.proven);
  assert.strictEqual(r.missing, 2); // the grip and a laser
  const never = G.find(db, G.questRules(db, steps[3]), { price, kits: P.kits(db, offers, sw, 0) });
  assert.strictEqual(never.build, null);
  assert.ok(never.proven);
  // A quest that wants two parts the game won't have together, and one for a gun nobody has data for.
  assert.strictEqual(G.find(db, G.questRules(db, steps[1]), { price, kits: P.kits(db, offers, sw, 0) }).build, null);
  assert.strictEqual(G.find(db, G.questRules(db, steps[2]), { price, kits: [] }).why, 'nogun');
});

test('gunsmith: other parts for a slot pass the quest too', () => {
  const offers = offersFor({ done: new Set(['q-laser']), profile: { playerLevel: 20 }, levels: { Jaeger: 2 } }), sw = { now: false, flea: true, barter: true };
  const price = P.price(db, offers, sw), req = G.questRules(db, steps[0]), kits = P.kits(db, offers, sw, 0, steps[0].gifts), r = G.find(db, req, { price, kits });
  const path = G.pathTo(r.build, G.walk(r.build).find(p => db.items[p.n].id === 'blue').node);
  const red = G.other(db, req, r.build, path, at('red'), { price, kits, kit: r.kit });
  assert.strictEqual(red.how, 'swap');
  assert.ok(G.check(db, red.build, req).ok);
  assert.strictEqual(G.other(db, req, r.build, [1], at('wood'), { price, kits, kit: r.kit }).how, 'no'); // too long and not enough ergonomics
  assert.strictEqual(G.other(db, req, r.build, path, null, { price, kits, kit: r.kit }).how, 'no'); // the quest wants a tactical device
});

test('gunsmith: against every possible build of 500 made-up guns', () => {
  let can = 0, missed = 0, exact = 0;
  for (let seed = 1; seed <= 500; seed++) {
    const g = randomGun(seed), { best } = bruteForce(g), r = G.solve(g.db, g.req, { price: g.price, prove: true });
    if (r.build) assert.ok(G.check(g.db, r.build, g.req).ok, `gun ${seed}: the build passes`);
    if (r.build) assert.ok(best, `gun ${seed}: a build where there is none`);
    if (r.proven) assert.strictEqual(best, null, `gun ${seed}: called impossible, but there is a build`);
    if (best) { can++; if (!r.build) missed++; else if (r.cost <= best.cost + 1e-6) exact++; }
  }
  assert.ok(can > 150);
  assert.ok(missed <= 2, `missed ${missed} of ${can}`);
  assert.ok(exact >= can * 0.85, `the cheapest in ${exact} of ${can}`);
});

test('gunsmith: the tab\'s data over the app, parts sent once', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-gs-'));
  const files = { items: RAW, tasks: TASKS, traders: TRADERS, maps: { maps: { m: { id: 'm', name: 'Factory', normalizedName: 'factory' } } }, crafts: { crafts: [] }, hideout: {},
    barters: { barters: [{ id: 'b', trader: 'mechanic', minTraderLevel: 1, requiredItems: [{ item: 'hdd', count: 1 }], offeredItem: { item: 'grip', count: 1 } }] } };
  const fetchImpl = async url => { const f = /regular\/(\w+)$/.exec(String(url))?.[1]; return files[f] ? { ok: true, status: 200, json: async () => ({ data: files[f] }), text: async () => '' } : { ok: false, status: 404, json: async () => ({}), text: async () => '' }; };
  const settings = new Settings(path.join(root, 'data')), progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`, get = async p => (await fetch(base + p)).json();
  await fetch(`${base}/api/progress`, { method: 'POST', body: JSON.stringify({ taskId: 't1', status: 'active' }) });
  const d = await get('/api/gunsmith?mode=regular');
  assert.strictEqual(d.db.items[0].caliber, '12 gauge');
  assert.strictEqual(d.steps[0].status, 'active');
  assert.strictEqual(d.quests['q-laser'], 'Laser show');
  assert.strictEqual(P.pick(d.offers.grip, { now: true, barter: true }).wants[0].short, 'HDD');
  assert.deepStrictEqual(d.traders.map(x => x.name).sort(), ['Jaeger', 'Mechanic', 'Skier']);
  const again = await get(`/api/gunsmith?mode=regular&have=${d.stamp}`);
  assert.ok(!again.db && again.offers.grip);
  await fetch(`${base}/api/trades/traders`, { method: 'POST', body: JSON.stringify({ mode: 'regular', levels: { jaeger: 2 } }) });
  assert.strictEqual(P.pick((await get('/api/gunsmith?mode=regular')).offers.grip, { now: true }).where, 'Jaeger');
  for (const f of ['gunsmith-worker.js', 'gunsmith-core.js', 'gunsmith-prices.js']) assert.strictEqual((await fetch(`${base}/${f}`)).status, 200);
});

// The user's AKS-74U on Dec 30 2026 (PvP season, flea shut, low traders), with tarkov.dev's numbers of that day. The app took the
// stock off to get the gun down to 3 cells, and then had to have a foregrip nobody would sell him to make up the ergonomics.
const AKSU = (() => {
  const S = '57dc347d245977596754e7a1';
  const m = (id, name, ergo, recoil, weight, buyFromTrader = [], props = {}, over = {}) => mod(id, { name, shortName: name, weight, buyFromTrader, ...over }, { ergonomics: ergo, recoilModifier: recoil, ...props });
  const mag = (id, name, ergo, weight, capacity, offers = []) => m(id, name, ergo, 0, weight, offers, { propertiesType: 'ItemPropertiesMagazine', capacity, increaseSize: { down: 1 } });
  const onGun = ['pistolgrip', S, '6L20', 'brake', 'cover', 'gas', 'wood'];
  const raw = { itemCategories: {}, items: Object.fromEntries([
    { id: 'aksu', name: 'AKS-74U', shortName: 'AKS-74U', weight: 1.809, width: 3, height: 1, categories: ['weapon'], types: ['gun'], conflictingItems: [], conflictingSlotIds: [], containsItems: onGun.map(item => ({ item, count: 1 })),
      properties: { propertiesType: 'ItemPropertiesWeapon', caliber: 'Caliber545x39', ergonomics: 44, recoilVertical: 108, recoilHorizontal: 272, sightingRange: 100, centerOfImpact: 0.1,
        slots: [slot('p', 'Pistol_Grip', ['pistolgrip'], true), slot('s', 'Stock', [S, 'fixed']), slot('m', 'Magazine', ['6L20', '6L31', 'drum', 'sg545']), slot('z', 'Muzzle', ['brake']), slot('r', 'Receiver', ['cover']), slot('g', 'Gas_Block', ['gas'], true)] } },
    m('pistolgrip', 'AKS-74U bakelite pistol grip', 2, 0, 0.07, [buy('prapor', 1061)], { increaseSize: { down: 1 } }),
    m(S, 'AKS-74U skeletonized stock', 10, -0.21, 0.218, [buy('prapor', 2100)], { increaseSize: { right: 1 } }), m('fixed', 'A stock that doesn\'t fold', 20, -0.25, 0.3, [buy('prapor', 500)], { increaseSize: { right: 1 } }),
    mag('6L20', '6L20 30-round magazine', -1.5, 0.215, 30, [buy('prapor', 2763)]), mag('6L31', '6L31 60-round magazine', -10, 0.3, 60, [buy('prapor', 48582, 4)]), mag('drum', 'RPK-16 95-round drum', -12, 0.68, 95), mag('sg545', 'SG545 60-round magazine', -14, 0.325, 60, [buy('mechanic', 23402, 4)]),
    m('brake', 'AKS-74U muzzle brake', -1, -0.05, 0.1, [buy('prapor', 978)]), m('cover', 'AKS-74U dust cover', 3, 0, 0.136, [buy('prapor', 1630)]), m('gas', 'AKS-74U gas tube', 0, 0, 0.03, [buy('mechanic', 2502)], { slots: [slot('h', 'Handguard', ['wood', 'b11'], true)] }),
    m('wood', 'AKS-74U wooden handguard', 10, 0, 0.116, [buy('prapor', 950)]), m('b11', 'AKS-74U Zenit B-11 handguard', 12, 0, 0.15, [buy('skier', 7480)], { slots: [slot('f', 'Foregrip', ['kac', 'hk', 'afg'])] }),
    m('kac', 'KAC vertical foregrip', 0, -0.015, 0.072, [buy('peacekeeper', 13031)]), m('hk', 'HK Sturmgriff foregrip', 0, -0.015, 0.068, [buy('peacekeeper', 9062)]), m('afg', 'Magpul AFG tactical foregrip (Forest Green)', 8, 0, 0.082, [buy('mechanic', 14791, 3)]),
    { id: 'aksu-default', name: 'AKS-74U Default', shortName: 'AKS-74U Default', weight: 2.694, width: 4, height: 2, categories: ['weapon'], types: ['preset'], containsItems: ['aksu', ...onGun].map(item => ({ item, count: 1 })),
      properties: { propertiesType: 'ItemPropertiesPreset', baseItem: 'aksu', default: true, ergonomics: 66.5, recoilVertical: 80, recoilHorizontal: 201 } },
    ...['coffee', 'herring', 'tape', 'screwdriver'].map(id => ({ id, name: id, shortName: id, types: ['barter'], categories: [], properties: {} })),
  ].map(i => [i.id, i])) };
  const gdb = normalizeGuns(raw), n = id => gdb.items.findIndex(i => i.id === id);
  const need = (value, compareMethod = '>=') => ({ value, compareMethod });
  const step = { id: 'o', name: 'Gunsmith - AKS-74U', gun: 'aksu', parts: ['b11'], cats: [], gifts: ['aksu-default'],
    attrs: attrs({ ergonomics: need(56), recoil: need(550, '<='), weight: need(3.5, '<='), magazineCapacity: need(60), effectiveDistance: need(100), width: need(3, '<='), height: need(2, '<='), durability: need(60) }) };
  const all = Object.values(raw.items).map(i => ({ id: i.id, name: i.name, shortName: i.shortName, basePrice: 1, traderSell: [], traderBuy: (i.buyFromTrader || []).map(o => ({ trader: o.trader[0].toUpperCase() + o.trader.slice(1), priceRUB: o.priceRUB, level: o.minTraderLevel })) }));
  const trade = (trader, level, input, count, out) => ({ id: `${trader}-${out}`, trader, traderId: trader, level, inputs: [{ id: input, count }], out: { id: out, count: 1 }, taskId: null });
  const his = { Prapor: 1, Skier: 1, Peacekeeper: 2, Mechanic: 1, Jaeger: 2, Ref: 1 }, sw = { now: true, flea: true, barter: true };
  const set = (o = {}) => {
    const offers = gunOffers({ ids: [...gdb.items, ...gdb.kits].map(i => i.id), items: all, flea: { enabled: false, shut: true }, profile: { playerLevel: 16 }, levels: his, done: new Set(), barters: [trade('Prapor', 2, 'coffee', 2, '6L31'), trade('Prapor', 3, 'herring', 2, 'drum'), trade('Ref', 3, 'herring', 13, 'drum')],
      crafts: [{ stationId: 'lav', station: 'Lavatory', level: 1, taskId: 'cones', inputs: [{ id: '6L20', count: 4 }, { id: 'tape', count: 1 }, { id: 'screwdriver', count: 1, tool: true }], out: { id: '6L31', count: 1 } }], ...o });
    const price = P.price(gdb, offers, sw), kits = P.kits(gdb, offers, sw, 0, step.gifts);
    return { offers, price, kits };
  };
  return { db: gdb, n, step, set, sw, raw, req: G.questRules(gdb, step), stock: n(S) };
})();

test('gunsmith: the AKS-74U keeps its stock, folded, and needs no foregrip', () => {
  const { db: d, n, req, set, stock } = AKSU, o = set(), r = G.find(d, req, o), c = G.check(d, r.build, req);
  const std = G.fromParts(d, 0, d.kits.find(k => k.id === 'aksu-default').parts).build, s = G.stats(d, std);
  assert.deepStrictEqual([s.ergo, s.weight, s.w, s.folded, s.h], [66.5, 2.694, 4, 3, 2]); // as tarkov.dev has it, and folded
  assert.ok(c.ok && r.proven && r.fewest);
  assert.ok(G.walk(r.build).some(p => p.n === stock));
  assert.deepStrictEqual(r.buy.map(x => d.items[x].id).sort(), ['6L31', 'b11']); // of the big magazines, the one he's nearest to
  assert.strictEqual(r.missing, 1);
  assert.strictEqual(c.stats.ergo, 60);
  assert.deepStrictEqual(c.rows.filter(x => x.fold).map(x => [x.key, x.have]), [['w', 3]]);
  // The closest he can build now: the same gun with the magazine he has.
  assert.deepStrictEqual(r.close.fails.map(x => [x.key, x.have, x.want]), [['cap', 30, 60]]);
  assert.deepStrictEqual([r.close.missing, r.close.cost], [0, 7480]);
});

test('gunsmith: the grips he can buy go straight on, and what doesn\'t pass says why', () => {
  const { db: d, n, req, set } = AKSU, o = set(), r = G.find(d, req, o), kit = r.kit;
  const at2 = id => G.pathTo(r.build, G.walk(r.build).find(p => p.n === n(id)).node), grip = [...at2('b11'), 0];
  for (const id of ['kac', 'hk']) { const x = G.other(d, req, r.build, grip, n(id), { ...o, kit }); assert.strictEqual(x.how, 'swap'); assert.strictEqual(G.stats(d, x.build).ergo, 60); }
  const small = G.other(d, req, r.build, at2('6L31'), n('6L20'), { ...o, kit });
  assert.strictEqual(small.how, 'no');
  assert.deepStrictEqual(small.why.rows.map(x => [x.key, x.have, x.want]), [['cap', 30, 60]]);
  // A stock that isn't known to fold is too wide, and says so.
  const wide = G.other(d, req, r.build, [1], n('fixed'), { ...o, kit });
  assert.deepStrictEqual([wide.how, wide.why.rows.map(x => [x.key, x.have, x.want])], ['no', [['w', 4, 3]]]);
  // The build he was shown, without its stock: there the KAC really comes to 49 where 56 is wanted.
  const bare = G.fromParts(d, 0, ['pistolgrip', 'drum', 'cover', 'gas', 'b11', 'afg'].map(n)).build;
  const path = G.pathTo(bare, G.walk(bare).find(p => p.n === n('afg')).node), k = G.check(d, G.swap(d, bare, path, n('kac')), req);
  assert.deepStrictEqual(k.rows.filter(x => !x.ok).map(x => [x.key, x.have, x.want]), [['ergo', 49, 56]]);
});

test('gunsmith: what he\'s nearest to comes first, and a hideout craft counts once it can be made', () => {
  const { db: d, n, set, sw, req } = AKSU, where = o => P.ways(o.offers['6L31'], sw).map(w => `${w.where} ${w.level} ${w.kind}`);
  assert.deepStrictEqual(where(set()), ['Prapor 2 barter', 'Lavatory 1 craft', 'Prapor 4 trader']);
  assert.strictEqual(P.pick(set({ built: { lav: 1 } }).offers['6L31'], sw), null); // the quest that opens it isn't taken
  const near = set({ built: { lav: 1 }, taken: new Set(['cones']) });
  assert.strictEqual(P.pick(near.offers['6L31'], sw), null); // nobody sells the tape
  assert.deepStrictEqual([P.later(near.offers['6L31'], sw).kind, P.later(near.offers['6L31'], sw).tools[0].id], ['craft', 'screwdriver']);
  const four = set({ levels: { Prapor: 4, Skier: 1 } }), r = G.find(d, req, four);
  assert.deepStrictEqual([r.missing, r.cost], [0, 7480 + 48582]);
  assert.ok(!P.ways(set().offers['6L31'], { ...sw, barter: false })[0].wants);
});

test('gunsmith: as few parts he can\'t get as there can be, against every build of 1,000 made-up guns', () => {
  let can = 0, few = 0, sure = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const g = randomGun(seed), roll = dice(seed + 5000);
    g.db.items.forEach(it => { if (it.size?.[1] && roll() < 0.5) it.folds = 1; });
    const cost = g.db.items.map(() => Math.floor(1 + roll(60)) * 500 + (roll() < 0.5 ? G.MISSING : 0)), price = n => cost[n];
    const { best } = bruteForce({ ...g, price }), r = G.find(g.db, g.req, { price, kits: [{ parts: [], cost: 0 }] });
    if (!best) { assert.strictEqual(r.build, null); continue; }
    const least = Math.floor(best.cost / G.MISSING);
    if (!r.build || !least) continue;
    can++;
    assert.ok(G.check(g.db, r.build, g.req).ok);
    if (r.missing === least) few++;
    if (r.fewest) { sure++; assert.strictEqual(r.missing, least, `gun ${seed}: called the fewest`); }
    if (r.close) { assert.ok(r.close.fails.length, `gun ${seed}: the closest build passes`); assert.strictEqual(r.close.missing, 0); }
  }
  assert.ok(can > 250);
  assert.ok(few >= can * 0.99, `the fewest in ${few} of ${can}`);
  assert.ok(sure >= can * 0.9, `sure of ${sure} of ${can}`);
});
