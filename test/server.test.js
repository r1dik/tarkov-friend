'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const logs = require('./fixtures/logs');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(100); }
  return false;
}

test('end to end: data, flea, log tracking and screenshot position', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-'));
  const logsDir = path.join(root, 'EFT', 'Logs');
  const session = path.join(logsDir, 'log_2026.12.14_21-00-00_1.0.0.5.42334');
  const shots = path.join(root, 'Screenshots');
  fs.mkdirSync(session, { recursive: true });
  fs.mkdirSync(shots);
  fs.writeFileSync(path.join(shots, 'my-old-shot.png'), ''); // already there: never deleted

  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logsDir, screenshotsPath: shots });
  const progress = new Progress(settings.dir);
  const calls = [];
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch({ calls }), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(base + p)).json();
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', body: JSON.stringify(body) })).json();

  // Data endpoints
  const maps = await get('/api/maps');
  assert.strictEqual(maps.maps.length, 3);
  assert.ok(maps.meta.find(g => g.normalizedName === 'customs'));
  const tasks = await get('/api/tasks');
  assert.strictEqual(tasks.tasks.filter(x => !x.byHand).length, 4);
  assert.strictEqual(tasks.tasks.filter(x => x.byHand).length, 19, 'season 2\'s new quests for every character, without the season\'s own');

  // Manual progress
  let pr = await post('/api/progress', { taskId: '5936d90786f7742b1420ba5b', status: 'active' });
  assert.strictEqual(pr.tasks['5936d90786f7742b1420ba5b'], 'active');

  // Flea (PvP)
  const flea = await get('/api/flea/search?q=ledx');
  assert.strictEqual(flea.mode, 'regular');
  assert.strictEqual(flea.results[0].item.shortName, 'LEDX');
  assert.strictEqual(flea.results[0].analysis.verdict.sellTo, 'trader'); // level 1: flea locked, so Therapist
  // Season mode with no season data yet falls back to PvP prices and says so
  const season = await get('/api/flea/search?q=bitcoin&mode=pvp-season');
  assert.strictEqual(season.mode, 'regular');
  assert.match(season.error, /Season prices aren't available yet/);

  // Live tracking from the game's log files
  const appLog = path.join(session, '2026.12.14_21-00-00_1.0.0.5.42334 application_000.log');
  const noteLog = path.join(session, '2026.12.14_21-00-00_1.0.0.5.42334 notifications_000.log');
  fs.writeFileSync(appLog, logs.app);
  assert.ok(await until(() => server.state.currentMap === 'customs'), 'map from log');
  assert.strictEqual(server.state.detectedMode, 'pvp-season');
  assert.strictEqual(server.state.raid.live, true);
  assert.strictEqual(server.state.raid.liveAt, Date.parse('2026-12-14T21:04:30.000'), 'raid clock starts at the GameStarted line (local time, like the log)');
  const boot = await get('/api/bootstrap');
  assert.strictEqual(boot.state.mode, 'pvp-season');

  // Screenshot position
  fs.writeFileSync(path.join(shots, '2026-12-14[21-07]_182.10, 3.90, 153.70_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png'), '');
  assert.ok(await until(() => server.state.position), 'position from screenshot');
  assert.strictEqual(server.state.position.map, 'customs');
  assert.strictEqual(server.state.position.x, 182.1);
  // Written in two pieces, like the game flushing mid-message
  const half = Math.floor(logs.notifications.length / 2);
  fs.appendFileSync(noteLog, logs.notifications.slice(0, half));
  await sleep(1200);
  fs.appendFileSync(noteLog, logs.notifications.slice(half));
  assert.ok(await until(() => progress.get('pvp-season')['5967530a86f77462ba22226b'] === 'done'), 'quest done from log');
  assert.ok(await until(() => server.state.raid?.ended === true), 'raid over');
  // Settings can show what the log gave: quest updates read and where the last one went.
  assert.ok(server.state.logActivity.quests >= 1);
  assert.ok(server.state.logActivity.chats >= server.state.logActivity.quests);
  assert.equal(server.state.logActivity.last.mode, 'pvp-season');
  assert.ok(server.state.logActivity.last.name);
  // Season progress is separate from PvP progress
  assert.strictEqual(progress.get('regular')['5967530a86f77462ba22226b'], undefined);

  // Once the raid is over a picture is of the hideout: it doesn't move him on the map.
  fs.writeFileSync(path.join(shots, '2026-12-14[21-30]_1.00, 1.00, 1.00_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png'), '');
  await sleep(2000);
  assert.strictEqual(server.state.position.x, 182.1);
  // Closing the app deletes the game screenshots taken while it ran, and only those.
  assert.strictEqual(server.cleanGameShots(), 2);
  assert.deepStrictEqual(fs.readdirSync(shots), ['my-old-shot.png']);

  // New season reset needs confirmation
  const bad = await fetch(base + '/api/progress/reset', { method: 'POST', body: '{}' });
  assert.strictEqual(bad.status, 400);
  pr = await post('/api/progress/reset', { confirm: true, mode: 'pvp-season' });
  assert.deepStrictEqual(pr.tasks, {});

  // Static files, and no escaping the public folder
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /Tarkov Friend/);
  const esc = await fetch(base + '/..%2fserver.js');
  assert.ok([403, 404].includes(esc.status));

  // Live event stream sends the current state first
  const first = await new Promise((resolve, reject) => {
    http.get(base + '/api/events', res => { res.once('data', c => { resolve(String(c)); res.destroy(); }); }).on('error', reject);
  });
  assert.match(first, /^event: state/);
});

test('cached data is used when tarkov.dev is down', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-'));
  const cacheDir = path.join(root, 'cache');
  const ok = new TarkovDev({ cacheDir, fetchImpl: fx.makeFetch(), log: { warn() {} } });
  await ok.getTasks('regular');
  const down = new TarkovDev({ cacheDir, fetchImpl: fx.makeFetch({ failHosts: ['api.tarkov.dev'] }), log: { warn() {} } });
  const res = await down.getTasks('regular', { force: true });
  assert.strictEqual(res.stale, true);
  assert.strictEqual(res.data.length, 4);
});

test('an old log session is not replayed as the current raid', async () => {
  const { LogWatcher } = require('../lib/watchers');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-'));
  const s = path.join(root, 'log_2026.12.01_20-00-00_1.0');
  fs.mkdirSync(s);
  fs.writeFileSync(path.join(s, 'x application_000.log'), logs.app);
  const old = (Date.now() - 3 * 86400e3) / 1000;
  fs.utimesSync(s, old, old);
  const w = new LogWatcher({ logsPath: root, pollMs: 100 });
  const seen = [];
  w.on('event', e => seen.push(e));
  await w.start();
  await sleep(400);
  fs.appendFileSync(path.join(s, 'x application_000.log'), `2026-12-14 22:00:00.000 -05:00|1|Info|application|Session mode: Pve\n`);
  await sleep(400);
  w.stop();
  assert.deepStrictEqual(seen.map(e => e.mode), ['pve']);
});
