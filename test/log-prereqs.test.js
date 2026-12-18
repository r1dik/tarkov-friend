'use strict';
// A quest the game logs as started or done fills in the earlier quests it needs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const { taskMsg, V } = require('./fixtures/logs');

const DEBUT = '5936d90786f7742b1420ba5b';
const PICNIC = '59674cd986f7744ab26e32f2'; // needs Debut complete

async function app(t, before) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-pre-'));
  const logs = path.join(root, 'Logs');
  const name = 'log_2026.12.18_1-00-00_1.0.0.1';
  const dir = path.join(logs, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name} application_000.log`), `2026-12-18 01:00:00.000 -05:00|${V}|Info|application|Session mode: Regular\r\n`);
  fs.writeFileSync(path.join(dir, `${name} notifications_000.log`), `2026-12-18 01:05:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n${taskMsg(10, `${PICNIC} description`)}\r\n`);
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logs, gameMode: 'regular', followGameMode: false });
  const progress = new Progress(settings.dir);
  progress.clearFromLogs('pvp-season', '2000-01-01T00:00:00Z');
  before?.(progress);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => (await fetch(url + p, { method: 'POST', body: JSON.stringify(body) })).json();
  return { progress, post, server };
}

test('old logs: a started quest marks the quest before it done', async t => {
  const { progress, post } = await app(t);
  const r = await post('/api/progress/import-logs', {});
  assert.deepEqual(progress.get('regular'), { [PICNIC]: 'active', [DEBUT]: 'done' });
  assert.equal(r.modes.regular.earlier, 1);
  assert.equal(r.modes.regular.active, 1);
  assert.equal(r.modes.regular.changed, 2);
  assert.equal(progress.lastSource('regular', DEBUT), 'log-history');
  const again = await post('/api/progress/import-logs', {});
  assert.equal(again.modes.regular.changed, 0);
  assert.equal(again.modes.regular.earlier, 0);
});

test('old logs: an earlier quest he set himself stays as he set it', async t => {
  const failed = await app(t, p => p.set('regular', DEBUT, 'failed', 'manual'));
  await failed.post('/api/progress/import-logs', {});
  assert.deepEqual(failed.progress.get('regular'), { [PICNIC]: 'active', [DEBUT]: 'failed' });
  const byHand = await app(t, p => p.set('regular', DEBUT, 'active', 'screenshot'));
  const r = await byHand.post('/api/progress/import-logs', {});
  assert.deepEqual(byHand.progress.get('regular'), { [PICNIC]: 'active', [DEBUT]: 'active' });
  assert.equal(r.modes.regular.earlier, 0);
  // Set by the logs before: that one is filled in.
  const fromLogs = await app(t, p => p.set('regular', DEBUT, 'active', 'game-log'));
  await fromLogs.post('/api/progress/import-logs', {});
  assert.equal(fromLogs.progress.get('regular')[DEBUT], 'done');
});

test('live game log: a quest started now fills in the quest before it', async t => {
  const { progress, server } = await app(t, p => p.set('regular', 'other', 'failed', 'manual'));
  await server.onGameEvent({ type: 'task', status: 'started', taskId: PICNIC, at: new Date().toISOString(), replay: false });
  assert.deepEqual(progress.get('regular'), { other: 'failed', [PICNIC]: 'active', [DEBUT]: 'done' });
  assert.equal(progress.lastSource('regular', DEBUT), 'game-log');
  // Failing a quest fills in nothing.
  const f = await app(t);
  await f.server.onGameEvent({ type: 'task', status: 'failed', taskId: PICNIC, at: new Date().toISOString(), replay: false });
  assert.deepEqual(f.progress.get('regular'), { [PICNIC]: 'failed' });
});
