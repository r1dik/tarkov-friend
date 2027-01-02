'use strict';
// Old game log folders and the old season: what goes, what stays.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { previewLogCleanup, runLogCleanup, folderDate } = require('../lib/logcleanup');
const { Progress } = require('../lib/progress');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const { taskMsg, V } = require('./fixtures/logs');

const HOUR = 3600e3;
function session(logs, name, ageMs, files = ['application_000.log', 'notifications_000.log']) {
  const dir = path.join(logs, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(dir, `${name} ${f}`), 'x'.repeat(100));
  const t = (Date.now() - ageMs) / 1000;
  for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), t, t);
  fs.utimesSync(dir, t, t);
  return dir;
}

test('log cleanup lists only old session folders and deletes only what was listed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-clean-'));
  const logs = path.join(root, 'Logs');
  fs.mkdirSync(logs);
  session(logs, 'log_2026.11.02_19-00-01_1.0.0.1.1', 40 * 24 * HOUR);
  session(logs, 'log_2026.12.10_9-05-00_1.0.0.1.1', 8 * 24 * HOUR);
  session(logs, 'log_2026.12.17_21-00-00_1.0.0.1.1', 30 * HOUR);
  session(logs, 'log_2026.12.18_1-00-00_1.0.0.1.1', 2 * HOUR); // watched now
  session(logs, 'log_2026.12.18_2-03-55_1.0.0.1.1', 3 * 60e3); // newest, being written
  const odd = session(logs, 'log_2026.12.01_10-00-00_1.0.0.1.1', 20 * 24 * HOUR);
  fs.mkdirSync(path.join(odd, 'sub'));
  session(logs, 'log_2026.12.02_10-00-00_1.0.0.1.1', 20 * 24 * HOUR, ['notes.txt']);
  fs.mkdirSync(path.join(logs, 'my stuff'));
  fs.writeFileSync(path.join(logs, 'readme.txt'), 'keep');
  fs.writeFileSync(path.join(root, 'outside.log'), 'keep');

  const keep = ['log_2026.12.18_1-00-00_1.0.0.1.1'];
  const pv = previewLogCleanup(logs, { keep });
  assert.equal(pv.found, true);
  assert.deepEqual(pv.folders.map(f => f.name), ['log_2026.11.02_19-00-01_1.0.0.1.1', 'log_2026.12.10_9-05-00_1.0.0.1.1', 'log_2026.12.17_21-00-00_1.0.0.1.1']);
  assert.equal(pv.count, 3);
  assert.equal(pv.size, 600);
  assert.equal(pv.first, folderDate('log_2026.11.02_19-00-01_1.0.0.1.1'));
  assert.equal(new Date(pv.last).getDate(), 17);
  const why = Object.fromEntries(pv.skipped.map(s => [s.name.slice(4, 14), s.reason]));
  assert.match(why['2026.12.18'], /watched|newest/);
  assert.match(why['2026.12.01'], /other than log files/);
  assert.match(why['2026.12.02'], /no log files/);

  // A folder that changed after the list was made stays.
  session(logs, 'log_2026.12.17_21-00-00_1.0.0.1.1', 0);
  const r = runLogCleanup(logs, pv.folders.map(f => f.name).concat(['../Logs', 'my stuff', 'log_2026.12.18_1-00-00_1.0.0.1.1']), { keep });
  assert.equal(r.removed.length, 2);
  assert.equal(r.size, 400);
  assert.equal(r.left.length, 4);
  const now = fs.readdirSync(logs).sort();
  assert.deepEqual(now, ['log_2026.12.01_10-00-00_1.0.0.1.1', 'log_2026.12.02_10-00-00_1.0.0.1.1', 'log_2026.12.17_21-00-00_1.0.0.1.1', 'log_2026.12.18_1-00-00_1.0.0.1.1', 'log_2026.12.18_2-03-55_1.0.0.1.1', 'my stuff', 'readme.txt']);
  assert.ok(fs.existsSync(path.join(root, 'outside.log')));
});

test('clearing what logs set keeps quests set by hand or from pictures', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-prog-'));
  const p = new Progress(dir);
  p.setMany('pvp-season', [{ taskId: 'a', status: 'done' }, { taskId: 'b', status: 'active' }], 'log-history');
  p.set('pvp-season', 'c', 'done', 'game-log');
  p.set('pvp-season', 'd', 'done', 'manual');
  p.set('pvp-season', 'e', 'active', 'screenshot');
  p.set('pvp-season', 'b', 'done', 'manual'); // set from logs, then by hand
  p.load('pvp-season').tasks.f = 'done'; // no record left
  p.setHideout('pvp-season', { x: 2 });
  assert.equal(p.clearFromLogs('pvp-season', '2026-12-18T07:00:00.000Z'), 3);
  assert.deepEqual(p.get('pvp-season'), { b: 'done', d: 'done', e: 'active' });
  assert.deepEqual(p.hideout('pvp-season'), { x: 2 });
  assert.equal(p.logsFrom('pvp-season'), '2026-12-18T07:00:00.000Z');
  const again = new Progress(dir);
  assert.equal(again.logsFrom('pvp-season'), '2026-12-18T07:00:00.000Z');
  assert.equal(again.load('pvp-season').clearedFromLogs.removed, 3);
});

async function seasonApp(t, seasonStart) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-season-'));
  const logs = path.join(root, 'Logs');
  const name = 'log_2026.12.05_18-00-00_1.0.0.1';
  const dir = path.join(logs, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name} application_000.log`), `2026-12-05 18:00:00.000 -05:00|${V}|Info|application|Session mode: PvpSeason\r\n`);
  fs.writeFileSync(path.join(dir, `${name} notifications_000.log`), `2026-12-05 18:05:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n${taskMsg(10, '5936d90786f7742b1420ba5b description')}\r\n`);
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logs, gameMode: 'pvp-season', followGameMode: false });
  const progress = new Progress(settings.dir);
  progress.set('pvp-season', 'from-old-logs', 'done', 'log-history');
  progress.set('pvp-season', 'by-hand', 'done', 'manual');
  const base = fx.makeFetch();
  const fetchImpl = async (url, opts) => url.endsWith('pvp-season/season')
    ? { ok: true, status: 200, json: async () => ({ data: { id: 's', name: 'Season', start: seasonStart, end: null } }), text: async () => '' }
    : base(url, opts);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => (await fetch(url + p, { method: 'POST', body: JSON.stringify(body) })).json();
  return { progress, post, url, logs };
}

test('the old season is cleared once and its logs stay ignored', async t => {
  const { progress, post } = await seasonApp(t, Date.parse('2026-12-01T00:00:00'));
  const r = await post('/api/progress/import-logs', {});
  assert.deepEqual(progress.get('pvp-season'), { 'by-hand': 'done' });
  assert.equal(r.modes['pvp-season'].skippedOld, 1);
  assert.equal(r.modes['pvp-season'].changed, 0);
  assert.equal(r.oldSeasonCleared.removed, 1);
  assert.ok(Date.now() - Date.parse(progress.logsFrom('pvp-season')) < 60e3);
  // Something set by hand afterwards is not cleared again.
  progress.set('pvp-season', 'later', 'done', 'game-log');
  await post('/api/progress/import-logs', {});
  assert.deepEqual(progress.get('pvp-season'), { 'by-hand': 'done', later: 'done' });
});

test('a season that began after the clear day counts its logs from its own start', async t => {
  const start = Date.now() - 60e3;
  if (start <= Date.parse('2026-12-18T00:00:00Z')) return; // only once that day has come
  const { progress, post } = await seasonApp(t, start);
  await post('/api/progress/import-logs', {});
  assert.equal(Date.parse(progress.logsFrom('pvp-season')), start);
});

test('the delete button lists first and deletes only after the list is confirmed', async t => {
  const { url, logs } = await seasonApp(t, Date.parse('2026-12-01T00:00:00'));
  session(logs, 'log_2026.11.20_18-00-00_1.0.0.1', 20 * 24 * HOUR);
  session(logs, 'log_2026.12.05_18-00-00_1.0.0.1', 10 * 24 * HOUR);
  const nowDir = session(logs, 'log_2026.12.18_2-03-55_1.0.0.1', 60e3);
  const get = async p => (await fetch(url + p)).json();
  const post = async (p, body) => { const res = await fetch(url + p, { method: 'POST', body: JSON.stringify(body) }); return { status: res.status, ...(await res.json()) }; };
  assert.equal((await post('/api/logs/cleanup', { confirm: true, token: 'guess' })).status, 400);
  const pv = await get('/api/logs/cleanup');
  assert.equal(pv.count, 2);
  assert.ok(!pv.folders, 'the folder list stays on the app side');
  assert.equal((await post('/api/logs/cleanup', { token: pv.token })).status, 400);
  const r = await post('/api/logs/cleanup', { confirm: true, token: pv.token });
  assert.equal(r.removed, 2);
  assert.ok(fs.existsSync(nowDir));
  assert.equal((await post('/api/logs/cleanup', { confirm: true, token: pv.token })).status, 400, 'a list is used once');
});
