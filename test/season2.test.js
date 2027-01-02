'use strict';
// Season 2 (Dec 26 2026): tarkov.dev has it starting while season 1 ran, and its flea prices are in euros.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withRealStart } = require('../lib/seasons');
const { Progress } = require('../lib/progress');
const { euroFlea, fillTraderPrices } = require('../lib/tarkovdev');
const { analyzeItem } = require('../lib/flea');

const S2 = { id: '6ae4930d8814ccf1cd045e5b', name: 'UNTAR CONTROL', start: 1791204695000, end: 1814346000000 };
const REAL = Date.parse('2026-12-26T07:00:00Z');
const NOW = Date.parse('2026-12-26T23:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-s2-'));
const write = (dir, data) => fs.writeFileSync(path.join(dir, 'progress-pvp-season.json'), JSON.stringify(data));

test("season 2 starts on Dec 26, not on tarkov.dev's Oct 5; a season never starts before the last one ended", () => {
  assert.equal(withRealStart(S2).start, REAL);
  assert.equal(withRealStart({ id: 'S9', start: 1000, end: null }, { id: 'S8', start: 1, end: 5000 }).start, 5000);
  assert.equal(withRealStart({ id: 'S9', start: 1000 }, { id: 'S9', start: 5000 }).start, 5000);
  assert.equal(withRealStart({ id: 'S9', start: 9000 }, { id: 'S8', end: 5000 }).start, 9000);
});

test('season 1 progress, left without a season, is kept aside when season 2 begins', () => {
  const dir = tmp();
  write(dir, { tasks: { old: 'done' }, traders: { t: 4 }, history: [{ taskId: 'old', status: 'done', source: 'manual', at: '2026-11-20T10:00:00Z' }], updatedAt: '2026-12-19T10:00:00Z', logsFrom: '2026-12-18T07:00:00Z' });
  const p = new Progress(dir);
  const r = p.startSeasonIfNew('pvp-season', withRealStart(S2), { now: NOW });
  assert.equal(r.started, true);
  assert.deepEqual(p.get('pvp-season'), {});
  assert.deepEqual(p.traders('pvp-season'), {});
  assert.equal(p.logsFrom('pvp-season'), '2026-12-26T07:00:00.000Z');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, r.archived), 'utf8')).tasks.old, 'done');
});

test('v0.38 took season 1 progress for season 2: only what was set since Dec 26 stays', () => {
  const dir = tmp();
  write(dir, {
    season: { id: S2.id, name: null, start: new Date(S2.start).toISOString() },
    tasks: { old: 'done', imported: 'done', today: 'active', byLog: 'done' }, hideout: { st1: 3, st2: 1 }, traders: { t: 4 },
    history: [
      { taskId: 'old', status: 'done', source: 'game-log', at: '2026-11-20T10:00:00Z' },
      { station: 'st1', level: 3, source: 'manual', at: '2026-11-21T10:00:00Z' },
      { taskId: 'imported', status: 'done', source: 'log-history', at: '2026-12-26T20:00:00Z' },
      { taskId: 'today', status: 'active', source: 'manual', at: '2026-12-26T20:05:00Z' },
      { taskId: 'byLog', status: 'done', source: 'game-log', at: '2026-12-26T21:00:00Z' },
      { station: 'st2', level: 1, source: 'manual', at: '2026-12-26T21:05:00Z' },
    ], updatedAt: '2026-12-26T21:05:00Z',
  });
  const p = new Progress(dir);
  const r = p.startSeasonIfNew('pvp-season', withRealStart(S2), { now: NOW });
  assert.equal(r.started, true);
  assert.deepEqual(p.get('pvp-season'), { today: 'active', byLog: 'done' });
  assert.deepEqual(p.hideout('pvp-season'), { st2: 1 });
  assert.deepEqual(p.traders('pvp-season'), {});
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, r.archived), 'utf8')).tasks).length, 4);
  // Once only.
  assert.deepEqual(p.startSeasonIfNew('pvp-season', withRealStart(S2), { now: NOW }), { started: false });
  assert.deepEqual(new Progress(dir).get('pvp-season'), { today: 'active', byLog: 'done' });
});

test('a character begun today only gets the right start date, nothing is moved', () => {
  const dir = tmp();
  write(dir, { season: { id: S2.id, start: new Date(S2.start).toISOString() }, tasks: { a: 'active' }, traders: { t: 1 },
    history: [{ taskId: 'a', status: 'active', source: 'game-log', at: '2026-12-26T21:00:00Z' }], updatedAt: '2026-12-26T21:00:00Z' });
  const p = new Progress(dir);
  assert.deepEqual(p.startSeasonIfNew('pvp-season', withRealStart(S2), { now: NOW }), { started: false, stamped: true });
  assert.deepEqual(p.get('pvp-season'), { a: 'active' });
  assert.deepEqual(p.traders('pvp-season'), { t: 1 });
  assert.equal(p.logsFrom('pvp-season'), '2026-12-26T07:00:00.000Z');
  assert.deepEqual(fs.readdirSync(dir), ['progress-pvp-season.json']);
});

const reg = n => Array.from({ length: n }, (_, i) => ({ id: `i${i}`, basePrice: 20000, lastLow: 40000 + i, avg24h: 41000, traderBuy: [{ trader: 'Peacekeeper', priceRUB: 18400 + i * 184, price: 100 + i, currency: 'EUR', level: 1 }], traderSell: [] }));
const FLEA = { minPlayerLevel: 1, enabled: true, Ti: 0.07, Tr: 0.07, currencies: ['EUR'] };

test("the season's flea counts as shut while only Peacekeeper's own offers are on it", () => {
  const regular = reg(300);
  const season = { flea: FLEA, items: regular.map((r, i) => ({ ...r, lastLow: 100 + i, avg24h: 100 + i, traderSell: [{ trader: 'Fence', priceRUB: 9000 }] })) };
  const out = euroFlea(season, regular);
  assert.equal(out.flea.shut, true);
  assert.equal(out.flea.enabled, false);
  assert.ok(out.items.every(i => i.lastLow === null));
  const a = analyzeItem(out.items[0], out.flea, { playerLevel: 5 });
  assert.equal(a.verdict.sellTo, 'trader');
  assert.match(a.verdict.reason, /isn't open yet/);
});

test('once players sell on it, euro prices are shown in roubles', () => {
  const regular = reg(300);
  const season = { flea: FLEA, items: regular.map(r => ({ ...r, lastLow: 250, avg24h: 260 })) };
  // 250 is Peacekeeper's own price for one of them.
  const out = euroFlea(season, regular);
  assert.equal(out.flea.shut, false);
  assert.equal(out.flea.enabled, true);
  assert.equal(out.items[0].lastLow, 46000);
  assert.equal(out.items[0].avg24h, 47840);
  assert.equal(out.items[150].lastLow, null);
  // If tarkov.dev gives them in roubles one day, they stay as they are.
  const rub = euroFlea({ flea: FLEA, items: regular.map(r => ({ ...r, lastLow: 45000, avg24h: 45000 })) }, regular);
  assert.equal(rub.items[0].lastLow, 45000);
});

test('season-only trader offers get a price from how far off the trader\'s others are; euros and dollars are never blown up', () => {
  const T = (priceRUB, trader = 'Mechanic', level = 1) => ({ trader, priceRUB, price: priceRUB, currency: 'RUB', level });
  const regular = Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, basePrice: 20000, traderBuy: [T(20000 + i * 100)], traderSell: [] }));
  regular.push({ id: 'only', basePrice: 20000, traderBuy: [T(26000, 'Prapor')], traderSell: [] }, { id: '5696686a4bdc2da3298b456a', basePrice: 121, traderBuy: [T(176, 'Skier')], traderSell: [] }, { id: 'odd', basePrice: 100, traderBuy: [], traderSell: [] });
  const season = regular.map(r => ({ ...r, traderBuy: r.traderBuy.map(o => ({ ...o, priceRUB: Math.floor(o.priceRUB / 100) })) }));
  season.find(i => i.id === 'only').traderBuy = [T(229)];
  season.find(i => i.id === '5696686a4bdc2da3298b456a').traderBuy = [T(17, 'Peacekeeper')];
  season.find(i => i.id === 'odd').traderBuy = [T(500)];
  const out = new Map(fillTraderPrices(season, regular).map(i => [i.id, i]));
  assert.equal(out.get('m0').traderBuy[0].priceRUB, 20000);
  assert.ok(Math.abs(out.get('only').traderBuy[0].priceRUB - 22900) < 200);
  assert.equal(out.get('only').traderBuy[0].approx, true);
  assert.equal(out.get('5696686a4bdc2da3298b456a').traderBuy[0].priceRUB, 176);
  assert.deepEqual(out.get('odd').traderBuy, []);
});

test('the app, opened after season 2 began: last season is kept aside, only logs since then are read, PvP stays as it was', async t => {
  if (Date.now() < REAL) return;
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { TarkovDev } = require('../lib/tarkovdev');
  const fx = require('./fixtures/graphql');
  const { taskMsg, V } = require('./fixtures/logs');
  const DEBUT = '5936d90786f7742b1420ba5b', OTHER = '5967530a86f77462ba22226b';
  const root = tmp(), logs = path.join(root, 'Logs');
  const session = (day, mode, task) => {
    const name = `log_${day.replace(/-/g, '.')}_18-00-00_1.0.0.1`, dir = path.join(logs, name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name} application_000.log`), `${day} 18:00:00.000 +00:00|${V}|Info|application|Session mode: ${mode}\r\n`);
    fs.writeFileSync(path.join(dir, `${name} notifications_000.log`), `${day} 18:05:00.000 +00:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n${taskMsg(12, `${task} successMessageText`)}\r\n`);
    const old = new Date('2026-11-20T18:10:00Z'); fs.utimesSync(dir, old, old); // not the running session
  };
  session('2026-11-20', 'PvpSeason', OTHER);
  session('2026-12-26', 'PvpSeason', DEBUT);
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logs, screenshotsPath: root, gameMode: 'pvp-season', profiles: { 'pvp-season': { playerLevel: 41 }, regular: { playerLevel: 55 } } });
  write(settings.dir, { season: { id: S2.id, start: new Date(S2.start).toISOString() }, tasks: { [OTHER]: 'done' }, history: [{ taskId: OTHER, status: 'done', source: 'log-history', at: '2026-12-26T19:30:00Z' }], updatedAt: '2026-12-26T19:30:00Z' });
  const progress = new Progress(settings.dir);
  progress.set('regular', 'pvp-quest', 'done', 'manual');
  const base = fx.makeFetch();
  const fetchImpl = async (url, opts) => (url.endsWith('pvp-season/season') ? { ok: true, status: 200, json: async () => ({ data: S2 }), text: async () => '' } : base(url, opts));
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, updater: { get: () => ({}), on() {}, start() {}, stop() {} } });
  t.after(() => server.stopAll());
  for (let i = 0; i < 60 && progress.get('pvp-season')[DEBUT] !== 'done'; i++) await new Promise(r => setTimeout(r, 100));
  assert.deepEqual(progress.get('pvp-season'), { [DEBUT]: 'done' });
  assert.deepEqual(progress.get('regular'), { 'pvp-quest': 'done' });
  assert.equal(settings.profile('pvp-season').playerLevel, 1);
  assert.equal(settings.profile('regular').playerLevel, 55);
  assert.ok(fs.readdirSync(settings.dir).some(f => /^progress-pvp-season-season-/.test(f)));
});
