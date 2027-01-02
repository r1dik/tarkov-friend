'use strict';
// The spawn mark and the dotted path: which screenshots belong to which raid, on made-up logs and names.
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { RaidTrail } = require('../lib/trail');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const { FakeGame } = require('./helpers/raid');

const MIN = 60e3;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-path-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(50); }
  return false;
}
// An app on a made-up game; open() can be called again on the same folders, like closing and opening the app.
function world() {
  const root = tmp(), game = new FakeGame(root), data = path.join(root, 'data');
  const open = async t => {
    const settings = new Settings(data);
    settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
    const td = new TarkovDev({ cacheDir: path.join(data, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
    const errors = [];
    const server = createApp({ settings, progress: new Progress(data), td, log: { warn: m => errors.push(m) } });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    let shut = false;
    const close = () => { if (!shut) { shut = true; server.stopAll(); server.close(); } };
    t.after(close);
    const see = async () => (await (await fetch(`http://127.0.0.1:${server.address().port}/api/bootstrap`)).json()).state;
    const xs = async () => ((await see()).trail?.points || []).map(p => p.x);
    return { server, td, close, see, xs, errors, has: list => until(async () => JSON.stringify(await xs()) === JSON.stringify(list)) };
  };
  return { game, open, data };
}

// Side by side: each has its own folders and its own app.
describe('raid path', { concurrency: true }, () => {
test('path: a raid from start to end, then the next raid starts a new one', async t => {
  const { game, open } = world();
  game.launch();
  const app = await open(t);
  // In the menu or the hideout, before any raid: no path.
  await sleep(300);
  game.shot(Date.now(), [900, 1, 900]);
  assert.ok(await until(async () => (await app.see()).position?.x === 900));
  assert.deepStrictEqual(await app.xs(), []);

  game.loading(Date.now(), 'bigmap', 'AAAAA1');
  assert.ok(await until(async () => (await app.see()).currentMap === 'customs'));
  assert.strictEqual((await app.see()).position, null);
  game.started(Date.now());
  assert.ok(await until(async () => (await app.see()).raid.live));
  let s = await app.see();
  assert.deepStrictEqual([s.trail.map, s.trail.points.length, s.trail.closed], ['customs', 0, false]);
  assert.deepStrictEqual(s.reminder, { on: true, sound: false });
  game.shot(Date.now(), [10, 1, 20], 90);
  assert.ok(await app.has([10]));
  s = await app.see();
  assert.ok(s.trail.points[0].at - s.trail.liveAt < 10e3, 'the first shot is seconds after the start');
  assert.deepStrictEqual([s.position.x, Math.round(s.position.yaw), s.position.map], [10, 90, 'customs']);
  assert.ok(!JSON.stringify(s.trail).includes('.png'), 'file names stay in the app');
  await sleep(1100);
  game.shot(Date.now(), [30, 4, 20]);
  assert.ok(await app.has([10, 30]));

  // Taken a moment before the raid ended and read after it: still this raid's. One from the hideout isn't.
  await sleep(1100);
  const end = Date.now();
  game.over(end, 'bigmap', 'AAAAA1');
  assert.ok(await until(async () => (await app.see()).raid.ended));
  game.shot(end - 500, [50, 4, 20]);
  assert.ok(await app.has([10, 30, 50]));
  await sleep(1100);
  game.shot(Date.now(), [-1, 0.5, -1]);
  await sleep(2200);
  s = await app.see();
  assert.deepStrictEqual(await app.xs(), [10, 30, 50], 'a hideout picture is no part of the path');
  assert.strictEqual(s.position.x, 50, 'and does not move him on the map');
  assert.strictEqual(s.trail.closed, true, 'the path stays after the raid');

  // The next raid, on the same map: empty until its first shot.
  game.loading(Date.now(), 'bigmap', 'AAAAA2');
  assert.ok(await app.has([]));
  assert.strictEqual((await app.see()).position, null);
  game.started(Date.now());
  game.shot(Date.now(), [70, 1, 20]);
  assert.ok(await app.has([70]));

  // On to another map by transit: no end in the log, just the next raid.
  await sleep(1100);
  game.loading(Date.now(), 'factory4_day', 'BBBBB1');
  assert.ok(await until(async () => (await app.see()).trail.map === 'factory'));
  assert.deepStrictEqual(await app.xs(), []);
  game.started(Date.now());
  assert.ok(await until(async () => (await app.see()).raid.live));
  game.shot(Date.now(), [5, 1, 5]);
  assert.ok(await app.has([5]));
  assert.deepStrictEqual(app.errors, []);
});

test('path: with tarkov.dev slow at the raid start, the position shows and the path catches up', async t => {
  const { game, open } = world();
  game.launch();
  const app = await open(t);
  let go;
  const held = new Promise(r => { go = r; }), real = app.td.getMaps.bind(app.td);
  await sleep(300);
  app.td.getMaps = async (...a) => { await held; return real(...a); };
  game.loading(Date.now(), 'bigmap', 'EEEEE1').started(Date.now());
  await sleep(1200);
  game.shot(Date.now(), [10, 1, 20]);
  assert.ok(await until(async () => (await app.see()).position?.x === 10, 8000));
  assert.deepStrictEqual(await app.xs(), []);
  go();
  assert.ok(await app.has([10]));
  assert.deepStrictEqual([(await app.see()).position.map, (await app.see()).trail.map], ['customs', 'customs']);
  assert.deepStrictEqual(app.errors, []);
});

test('path: a crash and a reconnect carry on, a raid that is over does not', async t => {
  const { game, open } = world();
  game.launch(Date.now() - 10 * MIN).loading(Date.now() - 9 * MIN, 'bigmap', 'CCCCC1').started(Date.now() - 8 * MIN);
  game.shot(Date.now() - 7 * MIN, [1, 1, 1]);
  const app = await open(t);
  assert.ok(await app.has([1]));
  const live = (await app.see()).trail.liveAt;

  // The game crashes and is started again; a picture from the menu in between isn't in the raid.
  await sleep(1100);
  game.launch();
  assert.ok(await until(async () => (await app.see()).raid === null));
  assert.strictEqual((await app.see()).trail.closed, true);
  await sleep(1100);
  game.shot(Date.now(), [-1, 0.5, -1]);
  await sleep(1800);
  assert.deepStrictEqual(await app.xs(), [1]);
  game.loading(Date.now(), 'bigmap', 'CCCCC1');
  assert.ok(await until(async () => (await app.see()).trail.closed === false));
  assert.strictEqual((await app.see()).position.x, 1, 'his last place is back');
  game.started(Date.now());
  assert.ok(await until(async () => (await app.see()).raid.live));
  assert.strictEqual((await app.see()).raid.liveAt, live, 'the raid clock keeps the first start');
  game.shot(Date.now(), [2, 1, 1]);
  assert.ok(await app.has([1, 2]));

  // Lost connection, no crash: back to the menu and in again.
  await sleep(1100);
  game.menu(Date.now());
  assert.ok(await until(async () => (await app.see()).trail.closed));
  game.loading(Date.now(), 'bigmap', 'CCCCC1').started(Date.now());
  assert.ok(await until(async () => !(await app.see()).trail.closed));
  game.shot(Date.now(), [3, 1, 1]);
  assert.ok(await app.has([1, 2, 3]));

  // Killed, and into the same raid's server as a scav: a new raid.
  await sleep(1100);
  game.over(Date.now(), 'bigmap', 'CCCCC1');
  assert.ok(await until(async () => (await app.see()).raid.ended));
  game.loading(Date.now() + 5, 'bigmap', 'CCCCC1');
  assert.ok(await app.has([]));
  assert.deepStrictEqual(app.errors, []);
});

test('path: the app opened, closed and opened again in the middle of a raid', async t => {
  const { game, open, data } = world(), now = Date.now();
  game.launch(now - 60 * MIN);
  // An earlier raid in the same log, with its own shots.
  game.loading(now - 55 * MIN, 'factory4_day', 'DDDDD1').started(now - 54 * MIN);
  game.shot(now - 50 * MIN, [100, 1, 1]);
  game.over(now - 45 * MIN, 'factory4_day', 'DDDDD1');
  game.shot(now - 40 * MIN, [-1, 1, 1]);
  game.loading(now - 20 * MIN, 'bigmap', 'DDDDD2').started(now - 19 * MIN);
  game.shot(now - 15 * MIN, [11, 1, 1]);
  game.shot(now - 12 * MIN, [12, 1, 1]);
  const kept = fs.readdirSync(game.shots).length;

  let app = await open(t);
  assert.ok(await app.has([11, 12]), "only this raid's earlier shots");
  let s = await app.see();
  assert.strictEqual(Math.round((s.trail.points[0].at - s.trail.liveAt) / MIN), 4, 'the first one is known to be 4 minutes in');
  assert.strictEqual(s.position.x, 12);
  game.shot(Date.now(), [13, 1, 1]);
  assert.ok(await app.has([11, 12, 13]));
  app.close();
  assert.strictEqual(fs.readdirSync(game.shots).length, kept, 'closing deletes only the shot taken while it was open');

  // Shots 11 and 12 are deleted by hand and one is taken while the app is closed: the path has all of them.
  for (const f of fs.readdirSync(game.shots)) if (/_1[12]\.00/.test(f)) fs.unlinkSync(path.join(game.shots, f));
  game.shot(Date.now(), [14, 1, 1]);
  app = await open(t);
  assert.ok(await app.has([11, 12, 13, 14]));

  // The logs folder is read again from its start: earlier raids go by and the path is still there.
  await app.server.importLogHistory?.().catch(() => {});
  const port = app.server.address().port;
  const set = b => fetch(`http://127.0.0.1:${port}/api/settings`, { method: 'POST', body: JSON.stringify(b) });
  fs.symlinkSync(game.logs, path.join(data, 'same-logs'), 'junction');
  await set({ logsPath: path.join(data, 'same-logs') });
  await sleep(1500);
  assert.ok(await app.has([11, 12, 13, 14]));

  // Opened again after the raid: the path is still there, as a finished one.
  app.close();
  game.over(Date.now(), 'bigmap', 'DDDDD2');
  app = await open(t);
  assert.ok(await until(async () => (await app.see()).raid?.ended));
  s = await app.see();
  assert.deepStrictEqual([s.trail.points.length, s.trail.closed], [4, true]);
  assert.deepStrictEqual(app.errors, []);
});

test('path: a practice raid that only shows the menu again, and a raid the log never ended', () => {
  const t0 = Date.now() - 100 * MIN, dir = tmp(), t = new RaidTrail(path.join(dir, 'p.json'));
  const at = (x, m) => t.add({ x, y: 1, z: 1, yaw: 0, file: `${x}.png` }, t0 + m * MIN);
  assert.strictEqual(at(1, 1), false, 'no raid yet');
  // No raid ID in a practice raid: the next one is a new raid all the same.
  assert.strictEqual(t.start({ raidId: null, startedAt: 'a', startMs: t0, map: 'customs', minutes: 40 }), false);
  t.live(t0 + MIN);
  assert.strictEqual(at(2, 0.5), true, 'during the countdown he stands on his spawn');
  assert.strictEqual(at(3, 5), true);
  assert.strictEqual(at(3, 5), false, 'one file, one point');
  assert.strictEqual(t.add({ x: 0, y: 0, z: 0, yaw: 0, file: 'o.png' }, t0 + 6 * MIN), false, 'a picture with no place in its name');
  t.close(t0 + 10 * MIN);
  assert.strictEqual(at(4, 11), false);
  assert.strictEqual(at(5, 9), true, 'read late, taken before he left');
  assert.strictEqual(t.start({ raidId: null, startedAt: 'b', startMs: t0 + 20 * MIN, map: 'customs', minutes: 40 }), false);
  assert.strictEqual(t.view().points.length, 0);
  // Read out of order, kept in time order; long after the raid's own length nothing is added.
  t.live(t0 + 20 * MIN);
  assert.ok(at(7, 30) && at(6, 25));
  assert.deepStrictEqual(t.view().points.map(p => p.x), [6, 7]);
  assert.strictEqual(at(8, 90), false);
  assert.strictEqual(at(9, 19), false, 'taken before this raid');
  // Someone else's end (another raid's ID) closes nothing.
  t.start({ raidId: 'X', startedAt: 'c', startMs: t0 + 95 * MIN, map: 'woods', minutes: 40 });
  t.close(t0 + 96 * MIN, { over: true, raidId: 'Y' });
  assert.strictEqual(t.view().closed, false);
  // Kept on disk; a broken or old file is no path.
  assert.strictEqual(new RaidTrail(t.file).view().map, 'woods');
  fs.writeFileSync(t.file, '{"points":[');
  assert.strictEqual(new RaidTrail(t.file).view(), null);
  fs.writeFileSync(t.file, JSON.stringify({ startMs: Date.now() - 13 * 3600e3, map: 'woods', points: [] }));
  assert.strictEqual(new RaidTrail(t.file).view(), null);
});
});
