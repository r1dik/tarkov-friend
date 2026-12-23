'use strict';
// Faults found when every feature was checked (the user, Dec 23: "Double check all of the other features").
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev, fillTraderPrices, tradersUnpriced } = require('../lib/tarkovdev');
const { analyzeItem } = require('../lib/flea');
const { ammoTable, caliberName } = require('../lib/ammo');
const { tradeTable } = require('../lib/trades');
const { missingPrerequisites } = require('../lib/quests');
const fx = require('./fixtures/graphql');
const { taskMsg, V } = require('./fixtures/logs');

const flea = { minPlayerLevel: 15, Ti: 0.03, Tr: 0.03 };
const DEBUT = '5936d90786f7742b1420ba5b';

test('flea: a trader price of 0 is no buyer, and one silly listing does not set the value', () => {
  const quest = analyzeItem({ basePrice: 100, noFlea: true, traderSell: [{ trader: 'Prapor', priceRUB: 0 }] }, flea, { playerLevel: 20 });
  assert.equal(quest.bestTrader, null);
  assert.equal(quest.verdict.sellTo, 'none');
  const ring = analyzeItem({ basePrice: 5000, lastLow: 504300, avg24h: 6999, traderSell: [{ trader: 'Fence', priceRUB: 2000 }] }, flea, { playerLevel: 20 });
  assert.equal(ring.fleaPrice, 504300, 'buying still costs the lowest offer');
  assert.ok(ring.oddLow && ring.fleaNet < 6999 && ring.perSlot < 6999);
  const normal = analyzeItem({ basePrice: 5000, lastLow: 8000, avg24h: 6999, traderSell: [] }, flea, { playerLevel: 20 });
  assert.ok(!normal.oddLow);
  assert.equal(normal.fleaNet, 8000 - normal.fee);
});

test('season: trader prices at a hundredth of the regular ones are all replaced, real ones are kept', () => {
  const regular = Array.from({ length: 8 }, (_, i) => ({ id: `i${i}`, traderSell: [], traderBuy: [{ trader: 'Prapor', priceRUB: 20000 + i, level: 1 }, { trader: 'Prapor', priceRUB: 30000 + i, level: 3 }] }));
  const at = f => regular.map(r => ({ ...r, traderBuy: r.traderBuy.map(o => ({ ...o, priceRUB: Math.round(o.priceRUB * f) })) }));
  assert.ok(tradersUnpriced(at(0.01), regular));
  assert.deepEqual(fillTraderPrices(at(0.01), regular)[2].traderBuy.map(o => o.priceRUB), [20002, 30002], 'matched by loyalty level');
  assert.ok(!tradersUnpriced(at(0.8), regular));
  assert.deepEqual(fillTraderPrices(at(0.8), regular), at(0.8));
});

test('prices to buy at: only traders at his level, with their quest done', () => {
  const offers = [{ trader: 'Peacekeeper', priceRUB: 500, level: 3 }, { trader: 'Prapor', priceRUB: 700, level: 1, quest: 'q1' }, { trader: 'Skier', priceRUB: 900, level: 1 }];
  const items = [{ id: 'in', name: 'In', shortName: 'In', basePrice: 100, noFlea: true, traderSell: [], traderBuy: offers },
    { id: 'far', name: 'Far', shortName: 'Far', basePrice: 100, noFlea: true, traderSell: [], traderBuy: offers.slice(0, 1) },
    { id: 'out', name: 'Out', shortName: 'Out', basePrice: 100, noFlea: true, traderSell: [{ trader: 'Skier', priceRUB: 5000 }], traderBuy: [] }];
  const crafts = [{ id: 'c', kind: 'craft', stationId: 's', station: 'S', level: 1, inputs: [{ id: 'in', count: 1 }, { id: 'far', count: 1 }], out: { id: 'out', count: 1 } }];
  const row = (buyLevels, done) => tradeTable({ crafts, items, flea, profile: { playerLevel: 5 }, buyLevels, done: new Set(done) })[0];
  assert.deepEqual(row({}, []).inputs.map(i => [i.buy, i.buyLocked]), [[900, null], [500, 'Peacekeeper 3']]);
  assert.deepEqual(row({}, ['q1']).inputs.map(i => [i.buy, i.buyLocked]), [[700, null], [500, 'Peacekeeper 3']]);
  assert.deepEqual(row({ Peacekeeper: 3 }, []).inputs.map(i => [i.buy, i.buyLocked]), [[500, null], [500, null]]);
  const round = { id: 'r', name: 'R', noFlea: true, traderSell: [], traderBuy: [offers[1]], ammo: { caliber: 'Caliber58x42', pen: 30, damage: 40 } };
  const buy = done => ammoTable([round], flea, { playerLevel: 5 }, {}, done).rows[0];
  assert.deepEqual(buy(new Set()).later, { price: 700, where: 'Prapor', level: 1, quest: true });
  assert.equal(buy(new Set(['q1'])).buy.price, 700);
  assert.equal(caliberName('Caliber58x42'), '5.8x42');
});

const REQ = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', taskRequirements: [{ task: { id: 'a' }, status: ['active', 'complete'] }] },
  { id: 'c', name: 'C', taskRequirements: [{ task: { id: 'a' }, status: ['complete', 'failed'] }] }];
test('quests: a need that takes several states is met by any of them', () => {
  assert.deepEqual(missingPrerequisites(REQ, 'b', {}).map(m => m.status), ['active']);
  assert.deepEqual(missingPrerequisites(REQ, 'b', { a: 'active' }), []);
  assert.deepEqual(missingPrerequisites(REQ, 'c', { a: 'failed' }), []);
  assert.deepEqual(missingPrerequisites(REQ, 'c', { a: 'active' }).map(m => m.status), ['done']);
});

// The page's own scripts in Node, with a page that isn't there.
function page() {
  const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'checked' || k === 'hidden' ? false : k === 'options' || k === 'children' ? [] : k === 'value' ? '' : el()), apply: () => el(), construct: () => el(), set: () => true });
  const ctx = { console: { error() {}, warn() {}, log() {} }, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, fetch: () => new Promise(() => {}), EventSource: el(), L: el(), Option: el(), Image: el(), CSS: { escape: s => s },
    document: { querySelector: () => el(), querySelectorAll: () => [], getElementById: () => el(), addEventListener() {}, createElement: () => el(), readyState: 'complete' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { href: 'http://x/' }, performance };
  ctx.window = ctx;
  ctx.addEventListener = () => {};
  vm.createContext(ctx);
  for (const f of ['app.js', 'questchain.js', 'stash.js', 'loot.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/^\/\*[\s\S]*?\*\/\s*/, '').replace(/^'use strict';/, ''), ctx, { filename: f });
  return { run: s => vm.runInContext(s, ctx), set: (k, v) => { ctx.__v = v; vm.runInContext(`${k} = __v`, ctx); } };
}

test('page: which quests count as available', () => {
  const p = page();
  p.set('app.tasks', [...REQ, { id: 'h', name: 'H', hiddenUnlock: true }]);
  const can = (id, progress) => { p.set('app.progress', progress); return p.run(`isAvailable(app.tasks.find(t => t.id === '${id}'), {})`); };
  assert.equal(can('b', {}), false);
  assert.equal(can('b', { a: 'active' }), true, 'started is enough');
  assert.equal(can('c', { a: 'active' }), false);
  assert.equal(can('c', { a: 'failed' }), true, 'failed counts too');
  assert.equal(can('h', {}), false, "an unlock nobody can name isn't available");
  assert.equal(p.run("couldTake(app.tasks.find(t => t.id === 'h'), {})"), true);
  p.set('app.progress', { a: 'failed' });
  assert.deepEqual({ ...p.run("(({ how, met }) => ({ how, met }))(chainNeedText(app.tasks[2].taskRequirements[0], new Map(app.tasks.map(t => [t.id, t]))))") }, { how: 'done or failed', met: true });
});

test('page: extract switches in the order you pull them, and spawn areas in words', () => {
  const p = page();
  p.run("app.viewMap = 'the-lab'");
  assert.deepEqual([...p.run("extractConditions({ name: 'Cargo Elevator', switches: ['Cargo Elevator Extract Button', 'Cargo Elevator Call Button', 'Cargo Elevator Power'] })")],
    ['Pull first: Cargo Elevator Power', 'Pull first: Cargo Elevator Call Button', 'Pull first: Cargo Elevator Extract Button']);
  assert.equal(p.run("zoneLabel('Dorms')"), 'Dorms');
  assert.equal(p.run("zoneLabel('GateTowerLeft')"), 'Gate tower left');
  assert.equal(p.run("zoneLabel('Old Gas Station 2')"), 'Old Gas Station 2');
  assert.equal(p.run("zoneLabel('KorrDown1')"), 'Korr down');
  assert.equal(p.run("zoneLabel('1BD1PortAmbush1')"), 'Port ambush');
  assert.equal(p.run("zoneLabel('1VSRFSnipeRoofPort2')"), 'Snipe roof port');
});

test('item check: names a letter apart are left to the picture', () => {
  const p = page();
  const key = (id, name, more = {}) => ({ id, name, shortName: name, w: 1, h: 1, worth: 10, noFlea: false, ...more });
  p.set('stashUi.catalog', [key('k118', 'Dorm room 118 key'), key('k108', 'Dorm room 108 key'), key('gas', 'Gas analyzer'),
    key('q', 'Weapon case', { noFlea: true, worth: 0 }), key('w', 'Weapon case', { worth: 9e6 })]);
  const settle = (text, d = {}) => { p.set('globalThis.dd', d); return p.run(`(() => { const t = matchFullName(${JSON.stringify(text)}); const icons = stashUi.catalog.filter(it => dd[it.id] != null).map(it => ({ it, d: dd[it.id] })).sort((a, b) => a.d - b.d); const r = settleTooltip(t, icons); return JSON.stringify([r.pick.id, r.sure]); })()`); };
  assert.equal(settle('Dorm room 118 key'), '["k118",true]', 'read letter for letter');
  assert.equal(JSON.parse(settle('Dorm room 1l8 key'))[1], false, 'could be either');
  assert.equal(settle('Dorm room 1l8 key', { k118: 0.04, k108: 0.01 }), '["k108",true]', 'the picture tells');
  assert.equal(JSON.parse(settle('Dorm room 1l8 key', { k118: 0.012, k108: 0.01 }))[1], false, 'the pictures are alike');
  assert.equal(settle('Gas analyzcr'), '["gas",true]', 'nothing else is close');
  assert.equal(settle('Weapon case'), '["w",true]', 'the one you can sell');
  assert.equal(settle('Weapon case', { q: 0.01, w: 0.04 }), '["q",true]', 'unless the picture says otherwise');
});

// A made-up game folder the app watches.
async function live(t, { files = {}, before, season, folder = 'log_2026.12.20_21-00-00_1' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fc-'));
  const logs = path.join(root, 'Logs');
  fs.mkdirSync(path.join(root, 'Screenshots'), { recursive: true });
  const write = (dir, list) => { fs.mkdirSync(path.join(logs, dir), { recursive: true }); for (const [n, text] of Object.entries(list)) fs.writeFileSync(path.join(logs, dir, `${n}_000.log`), text); };
  write(folder, files);
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logs, screenshotsPath: path.join(root, 'Screenshots'), gameMode: 'regular' });
  const progress = new Progress(settings.dir);
  progress.clearFromLogs('pvp-season', '2000-01-01T00:00:00Z');
  before?.(progress);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  if (season) td.getSeason = async () => ({ data: season });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const until = async fn => { const end = Date.now() + 6000; while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
  return { server, progress, until, write, root };
}
const line = (time, msg, kind = 'application') => `2026-12-20 ${time}.000 -05:00|${V}|Info|${kind}|${msg}\r\n`;
const quest = (time, type, id) => line(time, 'Got notification | ChatMessageReceived', 'notifications') + taskMsg(type, `${id} x`) + '\r\n';

test('tracking: a quest done before he switched characters stays on the character that did it', async t => {
  const { server, progress, until } = await live(t, { files: {
    application: line('21:00:00', 'Session mode: Regular') + line('22:00:00', 'Session mode: Pve'),
    notifications: quest('21:30:00', 12, DEBUT),
  } });
  assert.ok(await until(() => server.state.detectedMode === 'pve' && server.state.logActivity.quests === 1));
  assert.equal(progress.get('regular')[DEBUT], 'done');
  assert.deepEqual(progress.get('pve'), {});
});

test('tracking: starting the game again ends a raid the last session never closed', async t => {
  const { server, until, write } = await live(t, { files: {
    application: line('21:00:00', 'Session mode: Pve') + line('21:04:05', "TRACE-NetworkGameCreate profileStatus: 'RaidMode: Online, Location: bigmap, Sid: x, shortId: AB12CD'") + line('21:04:30', 'GameStarted:2.1 real:2.2'),
  } });
  assert.ok(await until(() => server.state.raid?.live));
  await new Promise(r => setTimeout(r, 30));
  write('log_2026.12.20_23-00-00_1', { application: line('23:00:00', 'Something else') });
  assert.ok(await until(() => server.state.raid === null));
  assert.equal(server.state.sessionMode, null, "the new session hasn't said its mode");
  assert.equal(server.state.detectedMode, 'pve');
});

test('tracking: a character started fresh does not get its old quests back when the app restarts', async t => {
  const { server, progress, until } = await live(t, { before: p => p.reset('regular'), files: {
    application: line('21:00:00', 'Session mode: Regular'), notifications: quest('21:30:00', 12, DEBUT),
  } });
  // The log line's time is made to be before the reset, whenever this runs.
  progress.load('regular').resetAt = '2026-12-31T00:00:00Z';
  assert.ok(await until(() => server.state.logActivity.quests === 1));
  await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(progress.get('regular'), {});
});

test('tracking: a session that has not said its mode is held while a season runs', async t => {
  const { server, progress, until } = await live(t, { season: { id: 'S9', name: 'Nine', start: Date.now() - 864e5, end: Date.now() + 864e5 }, files: {} });
  await until(() => server.state.seasonRunning);
  await server.onGameEvent({ type: 'sessionMode', mode: 'pvp-season', raw: 'PvpSeason' });
  await server.onGameEvent({ type: 'task', status: 'finished', taskId: DEBUT, at: '2026-12-31 10:00:00.000' });
  assert.equal(progress.get('pvp-season')[DEBUT], 'done');
  await server.onGameEvent({ type: 'sessionMode', mode: 'regular', raw: 'Regular' });
  await server.onGameEvent({ type: 'newSession', replay: true });
  await server.onGameEvent({ type: 'task', status: 'finished', taskId: DEBUT, at: '2026-12-31 11:00:00.000' });
  assert.deepEqual(progress.get('regular'), {});
  assert.equal(server.state.logActivity.held, 1);
});

test('screenshots: a position in the file name lands on the map of the raid', async t => {
  const { server, until, root } = await live(t, { files: {} });
  const name = '2026-12-20[21-10]_125.4, 1.2, -30.5_0.0, 0.7, 0.0, 0.7_10.5 (0).png';
  await until(() => server.state.screenshots.status === 'watching');
  await server.onGameEvent({ type: 'raidStart', mapNameId: 'bigmap', at: '2026-12-20 21:04:05.000' });
  fs.writeFileSync(path.join(root, 'Screenshots', name), 'x');
  assert.ok(await until(() => server.state.position));
  const { x, y, z, map } = server.state.position;
  assert.deepEqual([x, y, z, map], [125.4, 1.2, -30.5, 'customs']);
});
