'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { normalizeCrafts, normalizeBarters, tradeTable } = require('../lib/trades');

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
