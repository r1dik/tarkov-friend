'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Settings } = require('../lib/settings');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-modes-'));

test('an older settings file moves its level and hideout to the PvP character', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ playerLevel: 23, intelCenter: 2, hideoutManagement: 10, gameMode: 'regular' }));
  const s = new Settings(dir);
  assert.deepStrictEqual(s.profile('regular'), { playerLevel: 23, intelCenter: 2, hideoutManagement: 10 });
  assert.deepStrictEqual(s.profile('pve'), { playerLevel: 1, intelCenter: 1, hideoutManagement: 0 });
  assert.deepStrictEqual(s.profile('pvp-season'), { playerLevel: 1, intelCenter: 1, hideoutManagement: 0 });
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.strictEqual(saved.playerLevel, undefined);
  assert.strictEqual(saved.profiles.regular.playerLevel, 23);
  // A second start reads the new layout and changes nothing.
  assert.deepStrictEqual(new Settings(dir).profile('regular'), { playerLevel: 23, intelCenter: 2, hideoutManagement: 10 });
});

test('changing one character leaves the others alone, with limits kept', () => {
  const s = new Settings(tmp());
  s.update({ profiles: { pve: { playerLevel: '40', intelCenter: 9 } } });
  assert.deepStrictEqual(s.profile('pve'), { playerLevel: 40, intelCenter: 3, hideoutManagement: 0 });
  assert.strictEqual(s.profile('regular').playerLevel, 1);
  s.update({ profiles: { pve: { hideoutManagement: 12 }, nonsense: { playerLevel: 5 } } });
  assert.deepStrictEqual(s.profile('pve'), { playerLevel: 40, intelCenter: 3, hideoutManagement: 12 });
  assert.strictEqual(s.all().profiles.nonsense, undefined);
});

const { createApp } = require('../server');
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

test('switching characters: picked by hand, auto-switch from the log, quests go to the log\'s mode', async t => {
  const root = tmp();
  const logsDir = path.join(root, 'EFT', 'Logs');
  const session = path.join(logsDir, 'log_2026.12.14_21-00-00_1.0.0.5.42334');
  fs.mkdirSync(session, { recursive: true });
  fs.mkdirSync(path.join(root, 'Screenshots'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logsDir, screenshotsPath: path.join(root, 'Screenshots'), profiles: { pve: { playerLevel: 30 } } });
  const progress = new Progress(settings.dir);
  progress.clearFromLogs('pvp-season', '2000-01-01T00:00:00Z'); // the old-season clear is done, so these test logs count
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(base + p)).json();
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', body: JSON.stringify(body) })).json();

  // Flea follows the character: level 1 in PvP has the flea locked, level 30 in PvE doesn't.
  assert.strictEqual((await get('/api/flea/search?q=ledx')).results[0].analysis.fleaLocked, true);
  assert.strictEqual((await get('/api/flea/search?q=ledx&mode=pve')).results[0].analysis.fleaLocked, false);

  // Picked by hand with no game running.
  let r = await post('/api/mode', { mode: 'pve' });
  assert.strictEqual(r.mode, 'pve');
  assert.strictEqual((await get('/api/bootstrap')).state.mode, 'pve');
  assert.strictEqual((await get('/api/flea/search?q=ledx')).results[0].analysis.fleaLocked, false);
  assert.strictEqual((await post('/api/mode', { mode: 'nope' })).error, 'unknown mode');

  // The game starts a season session: the app switches to that character.
  const appLog = path.join(session, '2026.12.14_21-00-00_1.0.0.5.42334 application_000.log');
  fs.writeFileSync(appLog, logs.app);
  assert.ok(await until(() => server.state.detectedMode === 'pvp-season'));
  // The first file read on start counts as history, so the saved pick stays until a fresh line comes in.
  fs.appendFileSync(appLog, '\n2026-12-14 21:30:00.000 -05:00|1.0.0.5.42334|Info|application|Session mode: Pve\n');
  assert.ok(await until(() => server.state.detectedMode === 'pve'));
  fs.appendFileSync(appLog, '2026-12-14 21:31:00.000 -05:00|1.0.0.5.42334|Info|application|Session mode: PvpSeason\n');
  assert.ok(await until(async () => (await get('/api/bootstrap')).state.mode === 'pvp-season'), 'auto-switched to season');

  // He looks at his PvP character while the season session runs.
  r = await post('/api/mode', { mode: 'regular' });
  assert.strictEqual(r.mode, 'regular');
  assert.strictEqual(server.state.modeOverride, 'regular');

  // A quest finished in that session still goes to the season character.
  const noteLog = path.join(session, '2026.12.14_21-00-00_1.0.0.5.42334 notifications_000.log');
  fs.writeFileSync(noteLog, logs.notifications);
  assert.ok(await until(() => progress.get('pvp-season')['5967530a86f77462ba22226b'] === 'done'), 'season quest saved to season');
  assert.strictEqual(progress.get('regular')['5967530a86f77462ba22226b'], undefined);

  // The game moves to another mode: the hand pick gives way.
  fs.appendFileSync(appLog, '2026-12-14 22:00:00.000 -05:00|1.0.0.5.42334|Info|application|Session mode: Pve\n');
  assert.ok(await until(async () => (await get('/api/bootstrap')).state.mode === 'pve'), 'auto-switched to PvE');
  assert.strictEqual(server.state.modeOverride, null);

  // Turning the automatic switch off goes back to the last hand pick.
  r = await post('/api/settings', { followGameMode: false });
  assert.strictEqual(r.mode, 'regular');
});
