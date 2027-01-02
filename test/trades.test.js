'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { normalizeCrafts, normalizeBarters, tradeTable } = require('../lib/trades');
const { linkTradeQuests, questsMissing } = require('../lib/tradequests');

const items = [
  { id: 'in', name: 'Input', shortName: 'In', basePrice: 100, lastLow: 1000, traderSell: [{ trader: 'Therapist', priceRUB: 400 }], traderBuy: [] },
  { id: 'tool', name: 'Tool', shortName: 'Tool', basePrice: 100, lastLow: 50000, traderSell: [], traderBuy: [] },
  { id: 'out', name: 'Output', shortName: 'Out', basePrice: 5000, lastLow: 9000, traderSell: [{ trader: 'Therapist', priceRUB: 3000 }], traderBuy: [{ trader: 'Prapor', priceRUB: 8000 }] },
];
const flea = { minPlayerLevel: 15, Ti: 0.03, Tr: 0.03 };

test('trades: prebuilt craft and barter files normalize', () => {
  const crafts = normalizeCrafts([{ id: 'c', station: 'st', level: 2, duration: 1800, productItem: { item: 'out', count: 2 },
    requiredItems: [{ item: 'in', count: 3 }, { item: 'tool', count: 1, attributes: { tool: true } }], taskUnlock: 'q1' }], [{ id: 'st', name: 'Workbench' }]);
  assert.deepStrictEqual(crafts[0], { id: 'c', kind: 'craft', stationId: 'st', station: 'Workbench', level: 2, seconds: 1800,
    inputs: [{ id: 'in', count: 3, tool: false }, { id: 'tool', count: 1, tool: true }], out: { id: 'out', count: 2, tool: false }, taskId: 'q1', taskName: null });
  const barters = normalizeBarters([{ id: 'b', trader: 'tp', minTraderLevel: 3, requiredItems: [{ item: 'in', count: 2 }], offeredItem: { item: 'out', count: 1 }, buyLimit: 2 }], { tp: { name: 'Prapor' } });
  assert.strictEqual(barters[0].trader, 'Prapor');
  assert.strictEqual(barters[0].level, 3);
});

test('trades: profit, per hour, tools free, and what this character can do', () => {
  const crafts = normalizeCrafts([{ id: 'c', station: 'st', level: 2, duration: 1800, productItem: { item: 'out', count: 2 },
    requiredItems: [{ item: 'in', count: 3 }, { item: 'tool', count: 1, attributes: { tool: true } }] }], [{ id: 'st', name: 'Workbench' }]);
  const barters = normalizeBarters([{ id: 'b', trader: 'tp', minTraderLevel: 2, requiredItems: [{ item: 'in', count: 2 }], offeredItem: { item: 'out', count: 1 }, taskUnlock: 'q1' }], { tp: { name: 'Prapor' } });
  // Level 20: the flea is open. Input costs 1000 there; the output nets more on the flea than Therapist pays.
  let rows = tradeTable({ crafts, barters, items, flea, profile: { playerLevel: 20 }, built: { st: 2 }, traderLevels: { tp: 2 }, done: new Set(['q1']) });
  const c = rows.find(r => r.id === 'c'), b = rows.find(r => r.id === 'b');
  assert.strictEqual(c.cost, 3000); // the tool isn't used up
  assert.strictEqual(c.out.thin, false); // offers unknown
  assert.ok(c.out.sell > 3000 && c.out.sellTo === 'Flea');
  assert.strictEqual(c.profit, c.out.sell * 2 - 3000);
  assert.strictEqual(c.perHour, c.profit * 2); // half an hour
  assert.ok(c.available && b.available);
  assert.strictEqual(b.saves, 8000 - 2000); // Prapor sells the output for 8000
  // Level 5, nothing built, traders unknown: the flea is shut, so the input can't be bought and the craft
  // and barter need a station, a trader level and a quest.
  rows = tradeTable({ crafts, barters, items, flea, profile: { playerLevel: 5 }, built: {}, traderLevels: {}, done: new Set() });
  assert.deepStrictEqual(rows.find(r => r.id === 'c').unpriced, ['In']);
  assert.strictEqual(rows.find(r => r.id === 'c').profit, null);
  assert.deepStrictEqual(rows.find(r => r.id === 'c').needs, ['Workbench 2']);
  assert.deepStrictEqual(rows.find(r => r.id === 'b').needs, ['Prapor 2', 'a quest']);
});

// The user, Jan 1: "can you double check all of the crafts and barters".
test('trades: whole GP coins, dogtag levels, quest items and refills', () => {
  const GP = '5d235b4d86f7742e017bc88a';
  const barters = normalizeBarters([
    { id: 'gp', trader: 'ref', minTraderLevel: 1, requiredItems: [{ item: GP, count: 155.1, attributes: {} }], offeredItem: { item: 'out', count: 1 } },
    { id: 'gp1', trader: 'ref', minTraderLevel: 1, requiredItems: [{ item: GP, count: 0.42, attributes: {} }], offeredItem: { item: 'in', count: 1 } },
    { id: 'dog', trader: 'tp', minTraderLevel: 1, requiredItems: [{ item: 'tag', count: 5, attributes: { minLevel: 8 } }], offeredItem: { item: 'out', count: 1 } }], { tp: { name: 'Peacekeeper' } });
  assert.deepStrictEqual(barters.map(b => b.inputs[0].count), [156, 1, 5]);
  assert.strictEqual(barters[2].inputs[0].minLevel, 8);
  const crafts = normalizeCrafts([
    { id: 'kit', station: 'st', level: 1, duration: 60, requiredItems: [{ item: 'out', count: 1, attributes: {} }, { item: 'in', count: 2, attributes: {} }], productItem: { item: 'out', count: 1 } },
    { id: 'card', station: 'st', level: 1, duration: 60, requiredItems: [{ item: 'in', count: 1, attributes: {} }], requiredQuestItems: [{ item: 'drive' }, { item: 'pass', count: 1, consumed: true }], productItem: { item: 'out', count: 1 } },
    { id: 'water', station: 'st', level: 3, duration: 60, requiredItems: [{ item: 'in', count: 0.66, attributes: {} }], productItem: { item: 'out', count: 1 } },
  ], [{ id: 'st', name: 'Workbench' }], { drive: { name: 'Flash drive' }, pass: { name: 'Pass' } });
  const more = [...items, { id: 'tag', name: 'Dogtag', shortName: 'Dogtag', traderSell: [], traderBuy: [] }, { id: GP, name: 'GP coin', shortName: 'GP', noFlea: true, traderSell: [], traderBuy: [] }];
  const rows = tradeTable({ crafts, barters, items: more, flea, profile: { playerLevel: 20 }, built: { st: 3 }, traderLevels: {}, done: new Set() });
  const row = id => rows.find(r => r.id === id);
  // A used kit filled up: the used one isn't bought new, and there's no profit, only what it saves next to a new one.
  assert.strictEqual(row('kit').cost, 2000);
  assert.strictEqual(row('kit').profit, null);
  assert.strictEqual(row('kit').saves, 8000 - 2000);
  assert.ok(row('kit').refill && row('kit').inputs[0].used);
  assert.deepStrictEqual(row('card').inputs.slice(1).map(i => [i.name, i.quest, i.tool]), [['Flash drive', true, true], ['Pass', true, false]]);
  assert.strictEqual(row('water').cost, 660);
  assert.strictEqual(row('dog').inputs[0].minLevel, 8);
});

test('trades: items that share a short name go by their full one', () => {
  const orn = ['Red', 'Silver'].map(c => ({ id: c, name: `Ornament (${c})`, shortName: 'Ornament', traderSell: [], traderBuy: [] }));
  const crafts = normalizeCrafts([{ id: 'c', station: 'st', level: 1, duration: 60, requiredItems: [{ item: 'Red', count: 2 }, { item: 'Silver', count: 1 }, { item: 'in', count: 1 }], productItem: { item: 'out', count: 1 } }], [{ id: 'st', name: 'Tree' }]);
  const [r] = tradeTable({ crafts, items: [...items, ...orn], flea, profile: { playerLevel: 20 }, built: { st: 1 } });
  assert.deepStrictEqual(r.inputs.map(i => i.label), ['Ornament (Red)', 'Ornament (Silver)', 'In']);
  assert.deepStrictEqual(r.unpriced, ['Ornament (Red)', 'Ornament (Silver)']);
});

test('trades: the quests that open them, read from the quests\' own rewards too', () => {
  const unlock = (level, item, trader = 'tp') => ({ offerUnlock: [{ trader, level, item }] });
  const tasks = { tasks: {
    a: { id: 'a', name: 'Textile', finishRewards: unlock(4, 'bag') }, b: { id: 'b', name: 'Textile', finishRewards: unlock(4, 'bag') },
    c: { id: 'c', name: 'Broadcast - Part 5', finishRewards: unlock(3, 'scope') }, g: { id: 'g', name: 'Mall', finishRewards: unlock(4, 'pistol') }, d: { id: 'd', name: 'Sold', finishRewards: unlock(2, 'ammo') },
    e: { id: 'e', name: 'Cones', startRewards: { craftUnlock: [{ station: 'lav', level: 1, item: 'mag', count: 1 }] } },
    f: { id: 'f', name: 'Cheer', finishRewards: { craftUnlock: [{ station: 'tree', level: 1, item: 'gun', count: 1 }] } } } };
  const its = [['bag', 'Bag'], ['scope', 'Scope'], ['ammo', 'Ammo'], ['mag', 'Mag'], ['gun', 'AK-308'], ['gunDefault', 'AK-308 Default'], ['pistol', 'Pistol']].map(([id, name]) => ({ id, name, traderBuy: id === 'ammo' ? [{ trader: 'Prapor', level: 2, priceRUB: 5, quest: 'd' }] : [] }));
  const b = (id, item, level, quest) => ({ id, trader: 'tp', minTraderLevel: level, taskUnlock: quest, requiredItems: [{ item: 'in', count: 1 }], offeredItem: { item, count: 1 } });
  const crafts = normalizeCrafts([{ id: 'mag', station: 'lav', level: 1, taskUnlock: 'e', requiredItems: [{ item: 'in', count: 1 }], productItem: { item: 'mag', count: 1 } },
    { id: 'gun', station: 'tree', level: 1, requiredItems: [{ item: 'in', count: 1 }], productItem: { item: 'gunDefault', count: 1 } }], []);
  const barters = normalizeBarters([b('bag', 'bag', 4, 'a'), b('scope', 'scope', 3, null), b('ammo', 'ammo', 2, null), b('pistol', 'pistol', 4, null)], { tp: { name: 'Prapor' } });
  linkTradeQuests({ crafts, barters, tasks, items: its, traders: [{ id: 'tp', name: 'Prapor' }] });
  const of = (l, id) => l.find(t => t.id === id), done = (...x) => new Set(x);
  // One of a pair of quests (one a side) is enough, and its name shows.
  assert.deepStrictEqual(of(barters, 'bag').quests.map(q => q.id), ['a', 'b']);
  assert.deepStrictEqual(questsMissing(of(barters, 'bag'), done('b')), []);
  assert.strictEqual(questsMissing(of(barters, 'bag'), done()).length, 2);
  // tarkov.dev had these two open to everyone: the only trade the quest can mean, and a gun sold as a build.
  assert.deepStrictEqual(of(barters, 'scope').quests.map(q => q.name), ['Broadcast - Part 5']);
  assert.deepStrictEqual(of(crafts, 'gun').quests.map(q => q.name), ['Cheer']);
  // The same on the quest's word alone: open, with a question mark.
  assert.deepStrictEqual([of(barters, 'pistol').quests, of(barters, 'pistol').maybeQuest], [[], { name: 'Mall', listed: true }]);
  // A quest that opens the cash offer says nothing about the barter.
  assert.deepStrictEqual(of(barters, 'ammo').quests, []);
  // Opened by taking the quest, not by finishing it.
  assert.deepStrictEqual(questsMissing(of(crafts, 'mag'), done(), done('e')), []);
  assert.strictEqual(questsMissing(of(crafts, 'mag'), done(), done()).length, 1);
  const rows = tradeTable({ crafts, barters, items: its, flea, built: { lav: 1, tree: 1 }, traderLevels: { tp: 4 } });
  assert.deepStrictEqual(rows.map(r => r.needs), [['quest Cones taken'], ['quest Cheer'], ['quest Textile'], ['quest Broadcast - Part 5'], [], []]);
});

test('trades: the same trade listed twice counts as one, opened by either quest', () => {
  const mk = (id, quest) => ({ id, trader: 'tp', minTraderLevel: 1, taskUnlock: quest, requiredItems: [{ item: 'in', count: 7 }], offeredItem: { item: 'out', count: 1 } });
  const barters = normalizeBarters([mk('1', { id: 'bear', name: 'Price' }), mk('2', { id: 'usec', name: 'Price' })], { tp: { name: 'Mechanic' } });
  linkTradeQuests({ barters });
  const rows = done => tradeTable({ barters, items, flea, profile: { playerLevel: 20 }, done: new Set(done) });
  assert.deepStrictEqual(rows([]).map(r => r.needs), [['quest Price']]);
  assert.ok(rows(['usec'])[0].available);
});

test('trades: /api/trades with trader levels per character', async t => {
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const fx = require('./fixtures/graphql');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-trades-'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: path.join(root, 'none'), screenshotsPath: path.join(root, 'none2'), profiles: { regular: { playerLevel: 20 } } });
  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(base + p)).json();
  let r = await get('/api/trades?mode=regular');
  assert.strictEqual(r.rows.length, 3);
  assert.deepStrictEqual(r.traders.map(x => x.name), ['Peacekeeper']);
  const ledx = r.rows.find(x => x.id === 'c1');
  assert.strictEqual(ledx.inputs.find(i => i.tool).shortName, 'SICC');
  assert.ok(ledx.profit > 500000);
  assert.deepStrictEqual(ledx.needs, ['Medstation 1']);
  assert.deepStrictEqual(r.rows.find(x => x.id === 'b1').needs, ['Peacekeeper 2', 'quest Debut']);
  // Build the Medstation and set Peacekeeper 2 on PvP; PvE stays as it was.
  progress.setHideout('regular', { 'st-med': 1 });
  const s = await (await fetch(base + '/api/trades/traders', { method: 'POST', body: JSON.stringify({ mode: 'regular', levels: { 'tr-pk': 2, bogus: 3 } }) })).json();
  assert.deepStrictEqual(s.traderLevels, { 'tr-pk': 2 });
  r = await get('/api/trades?mode=regular');
  assert.ok(r.rows.find(x => x.id === 'c1').available);
  assert.deepStrictEqual(r.rows.find(x => x.id === 'b1').needs, ['quest Debut']);
  assert.deepStrictEqual((await get('/api/trades?mode=pve')).traderLevels, {});
});
