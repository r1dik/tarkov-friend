'use strict';
// When a raid stops being shown (the user, Dec 28 2026: the app still said "In raid: Woods, time is up" after the raid):
// the game's own end, only the menu's line, or no line at all, on made-up logs.
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const { buildLogReport } = require('../lib/logreport');
const fx = require('./fixtures/graphql');
const { FakeGame } = require('./helpers/raid');

const MIN = 60e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(50); }
  return false;
}
function newGame() { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-end-')); return { root, game: new FakeGame(root) }; }
async function open(t, { root, game }, opts = {}) {
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
  const td = new TarkovDev({ cacheDir: path.join(root, 'data', 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
  const errors = [];
  const server = createApp({ settings, progress: new Progress(settings.dir), td, log: { warn: m => errors.push(m) }, ...opts });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const see = async () => (await (await fetch(`http://127.0.0.1:${server.address().port}/api/bootstrap`)).json()).state;
  return { see, errors, is: fn => until(async () => fn(await see())) };
}
const MENU = ['SelectProfile ProfileId:abc AccountId:123', 'PrepareSelectedProfileLocally ProfileId:abc AccountId:123', 'CompleteSelectedProfile ProfileId:abc AccountId:123', 'Init: pstrGameVersion: 1.4.0.0'];

describe('raid end', { concurrency: true }, () => {
for (const said of MENU) {
  test(`end: only "${said.split(' ')[0]}" in the log`, async t => {
    const w = newGame(), { game } = w;
    game.launch();
    // The same lines at the start of the game and while a raid loads end nothing.
    game.say(Date.now(), said);
    const app = await open(t, w);
    game.loading(Date.now(), 'Woods', 'MENU01').say(Date.now(), said);
    assert.ok(await app.is(s => s.currentMap === 'woods'));
    game.started(Date.now());
    assert.ok(await app.is(s => s.raid?.live && !s.raid.ended), 'the raid is on');
    const live = (await app.see()).raid.liveAt;
    game.shot(Date.now(), [10, 1, 20]);
    assert.ok(await app.is(s => s.position?.x === 10));

    await sleep(1100);
    game.say(Date.now(), said).say(Date.now(), said);
    assert.ok(await app.is(s => s.raid.ended && !s.raid.live), 'the raid is over');
    // The map keeps his path and last place: not moved by a hideout picture, nor cleared by a cancelled search.
    await sleep(1100);
    game.say(Date.now(), 'Network game matching cancelled').shot(Date.now(), [-1, 0.5, -1]);
    await sleep(2500);
    let s = await app.see();
    assert.deepStrictEqual([s.position.x, s.currentMap, s.trail.points.length, s.trail.closed, s.raid?.ended], [10, 'woods', 1, true, true]);

    // After a lost connection he goes back in: the raid, its clock and the path are back.
    game.loading(Date.now(), 'Woods', 'MENU01').started(Date.now());
    assert.ok(await app.is(x => x.raid.live && !x.raid.ended));
    s = await app.see();
    assert.deepStrictEqual([s.raid.liveAt, s.trail.points.length, s.trail.closed, s.position.x], [live, 1, false, 10]);
    assert.deepStrictEqual(app.errors, []);
  });
}

test('end: no line at all, it goes by the clock', async t => {
  // Factory: 20 minutes, and 15 more in case the map's length is out of date.
  const w = newGame(), from = Date.now() - 35 * MIN + 3000;
  w.game.launch(from - 2 * MIN).loading(from - MIN, 'factory4_day', 'CLOCK1').started(from).shot(from + 5 * MIN, [7, 1, 7]);
  const app = await open(t, w, { raidCheckMs: 100 });
  assert.ok(await app.is(s => s.raid?.live), 'still counted a moment before');
  assert.ok(await app.is(s => s.raid.ended && !s.raid.live));
  const s = await app.see();
  assert.deepStrictEqual([s.trail.points.length, s.trail.closed, s.position.x], [1, true, 7], 'the path stays');
  assert.deepStrictEqual(app.errors, []);
});

test('end: the app opened hours after a raid the log never ended, or ended by the menu alone', async t => {
  for (const menu of [false, true]) {
    const w = newGame(), from = Date.now() - 3 * 60 * MIN;
    w.game.launch(from - 2 * MIN).loading(from - MIN, 'Woods', 'OLD001').started(from).shot(from + 5 * MIN, [7, 1, 7]);
    if (menu) w.game.say(from + 20 * MIN, MENU[1]);
    const app = await open(t, w);
    assert.ok(await app.is(s => s.raid?.ended), menu ? 'menu' : 'nothing');
    assert.ok(await app.is(s => s.trail.points.length === 1), 'its screenshots are still found');
  }
});

test("end: an earlier raid's end that comes late does not end this one", async t => {
  const w = newGame(), { game } = w;
  game.launch().loading(Date.now(), 'Woods', 'FIRST1').started(Date.now());
  const app = await open(t, w);
  assert.ok(await app.is(s => s.raid?.live));
  game.menu(Date.now());
  assert.ok(await app.is(s => s.raid.ended));
  game.loading(Date.now(), 'bigmap', 'SECND2').started(Date.now());
  assert.ok(await app.is(s => s.raid.live && s.raid.raidId === 'SECND2'));
  game.over(Date.now(), 'Woods', 'FIRST1');
  await sleep(1500);
  assert.strictEqual((await app.see()).raid.ended, false);
  game.over(Date.now(), 'bigmap', 'SECND2');
  assert.ok(await app.is(s => s.raid.ended && s.raid.over));
});

test('end: the page shows "time is up" for two minutes, no longer', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const part = src.slice(src.indexOf('function raidSecondsLeft'), src.indexOf('function fmtClock'));
  const shown = vm.runInNewContext(`${part}; raidShown`, { Date, Math });
  const raid = (min, more) => ({ live: true, ended: false, minutes: 40, liveAt: Date.now() - min * MIN, ...more });
  assert.deepStrictEqual([null, raid(5), raid(41), raid(43), raid(5, { ended: true }), raid(99, { minutes: null }), { live: false, ended: false }].map(shown), [false, true, true, false, false, true, true]);
});

test('end: the log report says how each raid ended, with no account or server details', () => {
  const { game } = newGame(), t0 = Date.now() - 3 * 60 * MIN;
  game.launch(t0).menu(t0);
  game.loading(t0 + MIN, 'Woods', 'REPRT1').started(t0 + 2 * MIN).say(t0 + 9 * MIN, 'Player SomeName hit 12345678').say(t0 + 10 * MIN, MENU[1]).say(t0 + 10 * MIN, MENU[2]);
  game.loading(t0 + 11 * MIN, 'Woods', 'REPRT1').started(t0 + 12 * MIN).menu(t0 + 13 * MIN);
  game.loading(t0 + 20 * MIN, 'bigmap', 'REPRT2').started(t0 + 21 * MIN).say(t0 + 30 * MIN, 'Something new: 5');
  game.over(t0 + 9 * MIN, 'Woods', 'REPRT1');
  const text = buildLogReport(game.logs, { version: '9.9.9' });
  const lines = text.split('\n').map(l => l.trim().replace(/^\d\d:\d\d:\d\d /, ''));
  const at = lines.indexOf('Raid lines:');
  assert.deepStrictEqual(lines.slice(at + 1, at + 11), [
    'loading (raid 1, Woods, online)', 'live', 'other lines in that raid: Player', 'menu (PrepareSelectedProfileLocally)',
    'loading (raid 1, Woods, online)', 'live', 'menu (SelectProfile)',
    'loading (raid 2, bigmap, online)', 'live', 'nothing after that in this file says the raid ended',
  ]);
  assert.match(text, /other lines in that raid: Something$/m);
  assert.match(text, /over \(raid 1, Woods\)/);
  assert.doesNotMatch(text, /SomeName|12345678|1\.2\.3\.4|17000|REPRT|abc/);
});
});
