'use strict';
// Cultist Circle tab: the cheapest things to sacrifice (lib/circle.js) and the fixed recipes (lib/circle-recipes.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { cheapestSet, cheapestSets, circleView, gunValues, fits } = require('../lib/circle');
const { RECIPES, REFUSED, TRIED, TRIED_BASE, keyOf, ONE_TIME } = require('../lib/circle-recipes');
const { normalizeGuns } = require('../lib/gunsmith');
const { Progress } = require('../lib/progress');
const { Settings } = require('../lib/settings');
const { createApp } = require('../server');

const good = (id, value, costs, size = [1, 1]) => ({ id, value, size, copies: [].concat(costs).map(cost => ({ cost })) });
const five = c => Array(5).fill(c);
const says = s => s && `${s.cost}: ${s.items.map(([g, n]) => `${n} ${g.id}`).sort().join(', ')}`;

test('the cheapest set is the cheapest there is, checked against every possible one', () => {
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 120; k++) {
    const goods = Array.from({ length: 8 }, (_, i) => { const v = 100 * Math.ceil(r() * 2500); return good(`g${i}`, v, Array(r() < 0.4 ? 1 : 5).fill(Math.round(v * (0.4 + r())))); });
    const target = 300000;
    let best = Infinity;
    const go = (i, left, v, cost) => {
      if (v >= target) best = Math.min(best, cost);
      if (i === goods.length || !left) return;
      go(i + 1, left, v, cost);
      for (let n = 1, sum = 0; n <= Math.min(left, goods[i].copies.length); n++) { sum += goods[i].copies[n - 1].cost; go(i + 1, left - n, v + n * goods[i].value, cost + sum + (n ? 1000 : 0)); }
    };
    go(0, 5, 0, 0);
    const s = cheapestSet(goods, target);
    assert.equal(s ? s.cost + 1000 * s.items.length : Infinity, best);
    if (s) assert.ok(s.items.reduce((x, [g, n]) => x + g.value * n, 0) >= target && s.items.reduce((x, [, n]) => x + n, 0) <= 5);
  }
});

test('limits, and each next set does without the last one\'s main thing', () => {
  const goods = [good('a', 200000, [50000]), good('b', 100000, five(40000)), good('c', 400000, five(330000))];
  assert.deepEqual(cheapestSets(goods, 400000).map(says), ['130000: 1 a, 2 b', '160000: 4 b'], 'c costs too much next to the cheapest');
  assert.deepEqual(cheapestSets(goods, 400000, { dear: 9 }).map(says), ['130000: 1 a, 2 b', '160000: 4 b', '330000: 1 c']);
  assert.deepEqual(cheapestSets([good('x', 50000, five(1))], 400000), []);
});

test('a set has to fit in the circle', () => {
  assert.equal(fits(Array(5).fill([3, 2])), true);
  assert.equal(fits(Array(9).fill([3, 2])), true, 'the whole grid');
  assert.equal(fits(Array(5).fill([7, 2])), false);
  assert.equal(fits(Array(4).fill([6, 2])), true, 'three across, one on its end');
  assert.equal(fits([[10, 1]]), false);
  assert.deepEqual(cheapestSets([good('long', 100000, five(10), [7, 2]), good('small', 100000, five(20000))], 400000, { dear: 9 }).map(says), ['20030: 1 small, 3 long', '80000: 4 small']);
});

// A gun (1,000) with a mount (2,000) that carries a sight (3,000), and a grip (500): listed 6,500 with everything on.
const SLOT = (id, ok, name = id) => ({ id, name, nameId: id, filters: { allowedItems: ok } });
const part = (id, basePrice, slots = [], more = {}) => ({ id, name: id, shortName: id, basePrice, width: 1, height: 1, types: ['mods'], properties: { propertiesType: 'ItemPropertiesWeaponMod', slots }, ...more });
const RAW = { items: [
  part('gun', 1000, [SLOT('rail', ['mount']), SLOT('grip', ['grip'])], { types: ['gun'], containsItems: [{ item: 'mount', count: 1 }], properties: { propertiesType: 'ItemPropertiesWeapon', slots: [SLOT('rail', ['mount']), SLOT('grip', ['grip'])] } }),
  part('mount', 2000, [SLOT('scope', ['sight'])]), part('sight', 3000), part('grip', 500),
  part('kit', 6500, [], { width: 4, height: 2, types: ['preset'], properties: { propertiesType: 'ItemPropertiesPreset', baseItem: 'gun', default: true, ergonomics: 1 }, containsItems: ['gun', 'mount', 'sight', 'grip'].map(item => ({ item, count: 1 })) }),
] };
const price = i => ({ id: i.id, name: i.name, shortName: i.shortName, basePrice: i.basePrice, types: i.types, w: i.width, h: i.height, traderBuy: [], traderSell: [] });

test('a gun: listed value, and what it comes to when parts count deeper', () => {
  const v = gunValues(normalizeGuns(RAW), RAW.items.map(price));
  assert.deepEqual({ ...v.get('kit') }, { listed: 6500, guess: 1000 + 2 * 2000 + 3 * 3000 + 2 * 500, w: 4, h: 2 });
  assert.equal(v.get('gun'), null, 'the bare gun is sold as its preset');
});

const buy = (trader, priceRUB, level = 1, more = {}) => ({ trader, priceRUB, level, ...more });
const thing = (id, basePrice, traderBuy = [], more = {}) => ({ id, name: `The ${id}`, shortName: id, basePrice, types: [], w: 1, h: 1, traderBuy, traderSell: [], lastLow: null, avg24h: null, offers: null, ...more });
const view = (items, sw = {}, more = {}) => circleView({ items: { items, flea: { minPlayerLevel: 15, enabled: true, ...more.flea } }, guns: more.guns || null, trades: { traders: [{ id: 'p', name: 'Prapor', max: 4 }], barters: more.barters || [] },
  profile: { playerLevel: more.level ?? 40 }, levels: more.levels || {}, done: more.done || new Set(), tasks: [{ id: 'q', name: 'Debut' }], sw: { target: 400, now: true, restock: true, ...sw } });
const short = d => d.sets.map(s => `${s.kind} ${s.cost}: ${s.parts.map(p => `${p.count} ${p.id}`).sort().join(', ')}`);

test('traders only, the flea, levels, quests and restocks', () => {
  const items = [
    thing('vase', 100000, [buy('Prapor', 90000, 1, { limit: 2 }), buy('Skier', 95000)]),
    thing('card', 100000, [buy('Prapor', 60000, 3)]),
    thing('icon', 100000, [buy('Prapor', 50000, 1, { quest: 'q' })]),
    thing('lamp', 100000, [], { lastLow: 20000, avg24h: 30000, offers: 40 }),
    thing('rare', 400000, [], { lastLow: 1000, avg24h: 1000, offers: 2 }),
    thing('banned', 400000, [], { lastLow: 1000, offers: 50, noFlea: true }),
    thing([...REFUSED][0], 400000, [buy('Prapor', 10)]),
    thing('rounds', 400000, [buy('Prapor', 10)], { ammo: {} }),
  ];
  assert.deepEqual(short(view(items)), ['sure 370000: 4 vase']);
  assert.deepEqual(view(items).sets[0].parts[0].buys.map(b => [b.where, b.count, b.cost]), [['Prapor', 2, 90000], ['Skier', 2, 95000]]);
  assert.equal(view(items, { restock: false }).sets[0].cost, 360000);
  assert.equal(short(view(items, { flea: true }))[0], 'sure 120000: 4 lamp', "the day's average, not the one cheap offer");
  assert.deepEqual(short(view(items, { flea: true }, { level: 5 })), ['sure 370000: 4 vase'], 'below the flea level');
  assert.deepEqual(short(view(items, { flea: true }, { flea: { enabled: false, shut: true } })), ['sure 370000: 4 vase']);
  assert.equal(short(view(items, {}, { levels: { Prapor: 3 } }))[0], 'sure 240000: 4 card');
  assert.equal(short(view(items, {}, { done: new Set(['q']) }))[0], 'sure 200000: 4 icon');
  const later = view(items, { now: false });
  assert.equal(short(later)[0], 'sure 200000: 4 icon');
  assert.equal(later.sets[0].parts[0].buys[0].ok, false);
  assert.equal(later.quests.q, 'Debut');
  assert.deepEqual(short(view(items, { amulet: true })), ['sure 370000: 4 vase'], '347,827 still takes four');
  assert.equal(view(items, { amulet: true }).target, 347827);
  assert.equal(view(items, { target: 350 }).target, 350001);
});

test('barters count when asked, at what their items cost', () => {
  const items = [thing('box', 400000), thing('beer', 100, [buy('Skier', 1000)])];
  const barters = [{ kind: 'barter', trader: 'Prapor', level: 1, buyLimit: 1, inputs: [{ id: 'beer', count: 5 }], out: { id: 'box', count: 1 } }];
  assert.deepEqual(short(view(items, {}, { barters })), []);
  const d = view(items, { barter: true }, { barters });
  assert.deepEqual(short(d), ['sure 5000: 1 box']);
  assert.deepEqual(d.sets[0].parts[0].buys[0].wants.map(w => [w.short, w.count]), [['beer', 5]]);
});

test('guns: a guess says so, a tried set needs the same listed value as then, and the flea\'s guns don\'t count', () => {
  const MP5 = '59411aa786f7747aeb37f9a5';
  const mp5 = base => thing(MP5, base, [buy('Peacekeeper', 60000, 1, { limit: 5 })], { types: ['preset'], lastLow: 5, avg24h: 5, offers: 50 });
  const guns = { items: [{ id: 'g', slots: [{ list: 0 }] }, { id: 'm', slots: [] }], lists: [[1]], kits: [{ id: MP5, gun: 0, parts: [1], game: { w: 3, h: 2 } }, { id: 'K', gun: 0, parts: [1], game: { w: 5, h: 2 } }] };
  const parts = [thing('g', 1000), thing('m', 200000)];
  const kit = thing('K', 201000, [buy('Skier', 100000)], { types: ['preset'] });
  const d = view([mp5(41548), kit, ...parts], { flea: true }, { guns });
  assert.deepEqual(short(d), [`guess 120000: 2 ${MP5}`, 'sure 200000: 2 K', `tried 300000: 5 ${MP5}`]);
  assert.equal(d.sets.find(s => s.kind === 'guess').value, 2 * 401000);
  assert.ok(!short(view([mp5(50000), ...parts], {}, { guns })).some(s => /tried/.test(s)), 'changed since');
  assert.deepEqual(d.sets.find(s => s.kind === 'tried').parts[0].buys[0].where, 'Peacekeeper');
});

test('armor is never sure', () => {
  const d = view([thing('rig', 100000, [buy('Ragman', 1000)], { types: ['armor'] }), thing('vase', 100000, [buy('Skier', 9000)])]);
  assert.deepEqual(short(d), ['guess 5000: 5 rig', 'sure 36000: 4 vase']);
});

test('the fixed recipes: whole, no doubles, and priced under the same switches', () => {
  assert.equal(RECIPES.length, 71);
  const key = r => r.in.map(([id, n]) => `${id}x${n}`).sort().join();
  assert.equal(new Set(RECIPES.map(key)).size, 71);
  for (const r of RECIPES) {
    for (const [id, n] of [...r.in, ...r.out, ...(r.or || []).flat()]) { assert.match(id, /^[0-9a-f]{24}$/); assert.ok(n >= 1 && n <= 5); }
    assert.ok(r.in.reduce((s, [, n]) => s + n, 0) <= 5, 'five slots');
    assert.ok(r.out.length || r.pool || r.text);
    assert.ok(r.min > 0 && ['item', 'figurine', 'holiday', 'container', 'repeat'].includes(r.group));
  }
  assert.ok(TRIED.every(t => t.items.every(([id]) => TRIED_BASE[id])));
  const water = '5448fee04bdc2dbc018b4567', soap = '5c13cd2486f774072c757944', pate = '69774bb0a247161ff1068335';
  const items = [thing(water, 100, [buy('Therapist', 9000)]), thing(soap, 100, [], { lastLow: 30000, offers: 2 }), thing(pate, 100, [buy('Jaeger', 1000, 1, { limit: 4 })])];
  const cost = (d, id) => { const r = d.recipes.find(x => x.in.length === 1 && x.in[0].id === id); return [r.cost, r.in[0].at.join()]; };
  assert.deepEqual(cost(view(items), water), [9000, 'Therapist 1']);
  assert.deepEqual(cost(view(items), soap), [null, '']);
  assert.deepEqual(cost(view(items, { flea: true }), soap), [30000, 'Flea'], 'one is all it takes, so two offers will do');
  assert.equal(cost(view(items), pate)[0], null, 'five needed, four a restock');
  assert.equal(cost(view(items, { restock: false }), pate)[0], 5000);
});

const S = 'pvp-season', DAY = 24 * 3600e3, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-circle-'));
const SOAP = '5c13cd2486f774072c757944x1', REF = '68f26063b2b53abd200b9553x5';

test('one-time and repeatable recipes: each in one list, the doubtful repeats marked', () => {
  assert.equal(ONE_TIME.size, 62);
  const again = RECIPES.filter(r => r.repeat);
  assert.equal(again.length, 9);
  assert.equal(again.filter(r => r.unsure).length, 3);
  assert.ok(ONE_TIME.has(SOAP) && !ONE_TIME.has(REF) && again.map(keyOf).includes(REF));
});

test('a tick shows on its own character; the other one is only told', () => {
  const at = new Date().toISOString(), d = (ticked, elsewhere) => circleView({ items: { items: [], flea: {} }, sw: { target: 400 }, ticked, elsewhere }).recipes.find(r => r.key === SOAP);
  assert.deepEqual([d({ [SOAP]: at }).done, d({ [SOAP]: at }).elsewhere], [true, undefined]);
  assert.deepEqual([d({}, { mode: 'regular', ticked: { [SOAP]: at } }).done, d({}, { mode: 'regular', ticked: { [SOAP]: at } }).elsewhere], [false, 'regular']);
  assert.equal(circleView({ items: { items: [], flea: {} }, sw: { target: 400 }, ticked: { [REF]: at } }).recipes.find(r => r.key === REF).done, false, 'a repeatable one has no tick');
});

test('ticks last through a restart, are each character\'s own, and a new season starts with none', () => {
  const dir = tmp(), p = new Progress(dir), now = Date.now();
  p.startSeasonIfNew(S, { id: 'S2', start: now - 30 * DAY }, { now });
  p.setCircle(S, SOAP, true); p.setCircle('pve', SOAP, true); p.setCircle('pve', SOAP, false);
  const again = new Progress(dir);
  assert.deepEqual([Object.keys(again.circle(S)), again.circle('pve'), again.circle('regular')], [[SOAP], {}, {}]);
  assert.equal(again.startSeasonIfNew(S, { id: 'S2', start: now - 30 * DAY }, { now }).started, false);
  const r = again.startSeasonIfNew(S, { id: 'S3', start: now + DAY }, { now: now + 2 * DAY });
  assert.equal(r.started, true, 'ticks alone are worth keeping aside');
  assert.deepEqual(again.circle(S), {});
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, r.archived), 'utf8')).circle[SOAP]);
  again.setCircle('regular', SOAP, true); again.reset('regular');
  assert.deepEqual(again.circle('regular'), {}, 'a character started fresh');
});

test('a season whose start date is corrected keeps only the ticks made since', () => {
  const dir = tmp(), start = Date.parse('2026-12-26T07:00:00Z');
  fs.writeFileSync(path.join(dir, `progress-${S}.json`), JSON.stringify({ season: { id: 'S2', start: '2026-10-05T00:00:00Z' }, tasks: {}, history: [], circle: { old: '2026-11-01T00:00:00Z', [SOAP]: '2026-12-27T00:00:00Z' }, updatedAt: '2026-12-27T00:00:00Z' }));
  const p = new Progress(dir);
  assert.equal(p.startSeasonIfNew(S, { id: 'S2', start }, { now: start + 2 * DAY }).started, true);
  assert.deepEqual(Object.keys(p.circle(S)), [SOAP]);
});

test('the tooltip: who sells it, now ones first, with what stands in the way of the rest', () => {
  const soap = SOAP.slice(0, 24), gamma = '665ee77ccf2d642e98220bca';
  const items = [thing(soap, 100, [buy('Prapor', 500, 1, { quest: 'q' }), buy('Skier', 300, 4), buy('Jaeger', 900, 1, { limit: 2 })], { lastLow: 700, traderSell: [{ trader: 'Ragman', priceRUB: 60 }] }), thing(gamma, 1, [], { noFlea: true })];
  const d = view(items);
  assert.deepEqual(d.info[soap].buys.map(b => [b.where, b.ok, b.price, b.quest || null, b.limit]), [['Flea', true, 700, null, null], ['Jaeger', true, 900, null, 2], ['Skier', false, 300, null, null], ['Prapor', false, 500, 'Debut', null]]);
  assert.deepEqual(d.info[soap].sell, { where: 'Ragman', price: 60 });
  assert.deepEqual([d.info[gamma].name, d.info[gamma].buys, d.info[gamma].noFlea], ['Gamma (The Unheard Edition)', [], true]);
});

test('the page gets it for the character it asks about', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-circle-'));
  const td = { getItems: async m => ({ data: { items: [thing('vase', 100000, [buy('Prapor', m === 'pve' ? 1000 : 2000)])], flea: { enabled: true } } }), getGuns: async () => { throw new Error('no parts data'); },
    getTrades: async () => ({ data: { crafts: [], barters: [], traders: [{ id: 'p', name: 'Prapor', max: 4 }] } }), getTasks: async () => ({ data: [] }), getSeason: async () => null };
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const d = await (await fetch(`http://127.0.0.1:${server.address().port}/api/circle?mode=pve&target=350`)).json();
  assert.equal(d.mode, 'pve');
  assert.equal(d.goal, 350001);
  assert.equal(d.sets[0].cost, 4000);
  assert.equal(d.error, 'no parts data', 'goes on without the guns');
  assert.equal(d.recipes.length, 71);
  const post = async body => { const r = await fetch(`http://127.0.0.1:${server.address().port}/api/circle`, { method: 'POST', body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.deepEqual(await post({ mode: 'regular', recipe: SOAP, done: true }), [200, { mode: 'regular', done: [SOAP] }]);
  assert.equal((await post({ mode: 'regular', recipe: REF, done: true }))[0], 400);
  assert.equal((await post({ mode: 'regular', recipe: '__proto__', done: true }))[0], 400);
  const see = async m => { const r = (await (await fetch(`http://127.0.0.1:${server.address().port}/api/circle?mode=${m}`)).json()).recipes.find(x => x.key === SOAP); return [r.done, r.elsewhere || null]; };
  assert.deepEqual([await see('regular'), await see('pvp-season'), await see('pve')], [[true, null], [false, 'regular'], [false, null]]);
});

test('a gun set done since update 1.4 says so, and only at the value listed then', () => {
  const ADAR = '707265736574000000000072', gun = base => thing(ADAR, base, [buy('Skier', 137285, 1, { limit: 1 })], { types: ['preset'] });
  const guns = { items: [{ id: 'g', slots: [{ list: 0 }] }, { id: 'm', slots: [{ list: 1 }] }, { id: 's', slots: [] }], lists: [[1], [2]], kits: [{ id: ADAR, gun: 0, parts: [1, 2], game: { w: 5, h: 2 } }] };
  const parts = [thing('g', 1195), thing('m', 5000), thing('s', 130000)];
  const d = view([gun(136195), ...parts], {}, { guns });
  assert.deepEqual([short(d), d.sets[0].since], [[`tried 137285: 1 ${ADAR}`], '1.4'], 'once in the list, not as a guess too');
  assert.deepEqual(short(view([gun(150000), ...parts], {}, { guns })), []);
});

test('what the circle refuses is never suggested', () => {
  for (const id of ['6acc4c757587fb38c508c5fa', '6acc4e8fada0d6309902b04d']) assert.deepEqual(short(view([thing(id, 400000, [buy('Therapist', 1)])])), []);
});

test('what a reward sells for, and how that compares with what goes in', () => {
  const sells = (id, priceRUB, more = {}) => thing(id, 100, [], { traderSell: [{ trader: 'Therapist', priceRUB }], ...more });
  const HOLO = '6638a5474e92f038531e210e', CARD = '5c94bbff86f7747ee735c08f', BATTERY = '5d03794386f77420415576f5', KEY = '6939948dc2ceb9acd7082eb2', AMULET = '68f25fdf928cd23ddf0471fb';
  const items = [sells(HOLO, 10000), sells(CARD, 50000, { lastLow: 200000, avg24h: 200000 }), sells(BATTERY, 90000), sells(KEY, 40000), sells(AMULET, 7000)];
  const by = (d, id) => { const r = d.recipes.find(x => x.in[0].id === id && x.in.length === 1); return [r.worth, r.gain, !!r.more]; };
  const shut = view(items);
  assert.deepEqual(by(shut, BATTERY), [40000, -50000, false], 'worth less than what goes in');
  assert.deepEqual(by(shut, AMULET), [null, null, false], 'nobody buys the reward');
  assert.deepEqual(by(view([sells(HOLO, 10000)]), HOLO), [10000, 0, true], 'part of it nobody buys');
});
