'use strict';
// Bringing in quests you already have: old logs, quest names read from pictures, earlier quests.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const { scanLogHistory } = require('../lib/history');
const { matchQuestNames, missingPrerequisites } = require('../lib/quests');
const fx = require('./fixtures/graphql');
const { taskMsg, V } = require('./fixtures/logs');

const DEBUT = '5936d90786f7742b1420ba5b';
const PICNIC = '59674cd986f7744ab26e32f2';
const SHORTAGE = '5967733e86f774602332fc84';
const BAD_REP = '5967530a86f77462ba22226b';

function writeSession(logsDir, name, { mode, quests }) {
  const dir = path.join(logsDir, name);
  fs.mkdirSync(dir, { recursive: true });
  const day = name.slice(4, 14).replace(/\./g, '-');
  const app = mode ? `${day} 18:00:00.000 -05:00|${V}|Info|application|Session mode: ${mode}\r\n` : '';
  fs.writeFileSync(path.join(dir, `${name} application_000.log`), app);
  const notes = quests.map(([time, type, id]) => `${day} ${time}.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n${taskMsg(type, `${id} description`)}`).join('\r\n') + '\r\n';
  fs.writeFileSync(path.join(dir, `${name} notifications_000.log`), notes);
}

function makeLogs(root) {
  const logsDir = path.join(root, 'Logs');
  // A PvP wipe from before the season, a season session, a later season session, and one with no mode line.
  writeSession(logsDir, 'log_2026.10.01_18-00-00_1.0.0.1', { mode: 'Regular', quests: [['18:05:00', 10, DEBUT], ['19:00:00', 12, DEBUT]] });
  writeSession(logsDir, 'log_2026.11.20_18-00-00_1.0.0.1', { mode: 'PvpSeason', quests: [['18:05:00', 10, SHORTAGE]] }); // before the season below
  writeSession(logsDir, 'log_2026.12.10_18-00-00_1.0.0.5', { mode: 'PvpSeason', quests: [['18:05:00', 10, DEBUT], ['18:30:00', 12, DEBUT], ['18:40:00', 10, PICNIC], ['18:50:00', 10, BAD_REP]] });
  writeSession(logsDir, 'log_2026.12.12_18-00-00_1.0.0.5', { mode: 'PvpSeason', quests: [['18:10:00', 11, BAD_REP], ['18:20:00', 10, BAD_REP]] });
  writeSession(logsDir, 'log_2026.12.13_18-00-00_1.0.0.5', { mode: null, quests: [['18:10:00', 12, SHORTAGE]] });
  return logsDir;
}

test('every old log folder is read, in time order, with its game mode', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-hist-'));
  const { folders, events } = scanLogHistory(makeLogs(root));
  assert.equal(folders, 5);
  assert.equal(events.length, 10);
  assert.deepEqual(events.map(e => e.mode), ['regular', 'regular', 'pvp-season', 'pvp-season', 'pvp-season', 'pvp-season', 'pvp-season', 'pvp-season', 'pvp-season', null]);
  assert.deepEqual(events.slice(-3).map(e => e.status), ['failed', 'started', 'finished']);
});

test('quest names are found in text read from a picture', () => {
  const text = [
    'TASKS', 'Debut   Prapor   Woods, Customs   Active',
    'Shootcut Picnlc   Skier   Woods', // misread letters
    'Shortages', // not the same word
    'Bad Rep Evidence  Prapor  Customs',
  ].join('\n');
  const found = matchQuestNames(text, fx.tasks).map(m => m.name).sort();
  assert.deepEqual(found, ['Bad Rep Evidence', 'Debut', 'Shootout Picnic']);
  assert.deepEqual(matchQuestNames('Gunsmith - Part 1', [{ id: 'a', name: 'Gunsmith - Part 10' }, { id: 'b', name: 'Gunsmith - Part 1' }]).map(m => m.taskId), ['b']);
});

test('earlier required quests are found through the whole chain', () => {
  const tasks = [
    { id: 'a', name: 'A', taskRequirements: [] },
    { id: 'b', name: 'B', taskRequirements: [{ task: { id: 'a' }, status: ['complete'] }] },
    { id: 'c', name: 'C', taskRequirements: [{ task: { id: 'b' }, status: ['complete'] }, { task: { id: 'x' }, status: ['complete'] }] },
    { id: 'd', name: 'D', taskRequirements: [{ task: { id: 'c' }, status: ['active'] }, { task: { id: 'b' }, status: ['failed'] }] },
  ];
  assert.deepEqual(missingPrerequisites(tasks, 'd', {}), [{ id: 'a', name: 'A', status: 'done' }, { id: 'b', name: 'B', status: 'done' }, { id: 'c', name: 'C', status: 'active' }]);
  assert.deepEqual(missingPrerequisites(tasks, 'd', { a: 'done', c: 'active' }), [{ id: 'b', name: 'B', status: 'done' }]);
});

test('server: import old logs, mark with earlier quests, match text, list screenshots', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-imp-'));
  const logsDir = makeLogs(root);
  const shots = path.join(root, 'Screenshots');
  fs.mkdirSync(shots);
  fs.writeFileSync(path.join(shots, '2026-12-14[20-00]_quests.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(shots, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(root, 'secret.png'), 'x');

  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logsDir, screenshotsPath: shots, gameMode: 'pvp-season', followGameMode: false });
  const progress = new Progress(settings.dir);
  progress.clearFromLogs('pvp-season', '2000-01-01T00:00:00Z'); // the one-time Dec 18 season clear has its own test
  const base = fx.makeFetch();
  const seasonStart = Date.parse('2026-12-01T00:00:00');
  const fetchImpl = async (url, opts) => url.endsWith('pvp-season/season')
    ? { ok: true, status: 200, json: async () => ({ data: { id: 's', name: 'Season', start: seasonStart, end: null } }), text: async () => '' }
    : base(url, opts);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(url + p)).json();
  const post = async (p, body) => (await fetch(url + p, { method: 'POST', body: JSON.stringify(body) })).json();

  const r = await post('/api/progress/import-logs', {});
  assert.equal(r.found, true);
  assert.equal(r.folders, 5);
  assert.equal(r.unknownMode, 1);
  // Season: Debut done, Picnic active, Bad Rep failed then restarted -> active; Shortage was started before
  // the season, and finished in a session whose log names no mode, which goes to the character on screen.
  assert.equal(r.shownMode, 'pvp-season');
  assert.deepEqual(progress.get('pvp-season'), { [DEBUT]: 'done', [PICNIC]: 'active', [BAD_REP]: 'active', [SHORTAGE]: 'done' });
  assert.equal(r.chats, 10);
  assert.equal(r.modes['pvp-season'].skippedOld, 1);
  assert.deepEqual(progress.get('regular'), { [DEBUT]: 'done' });
  // Running it again changes nothing.
  const again = await post('/api/progress/import-logs', {});
  assert.equal(again.modes['pvp-season'].changed, 0);

  // After starting fresh, older events are skipped.
  progress.reset('regular');
  const afterReset = await post('/api/progress/import-logs', {});
  assert.equal(afterReset.modes.regular.changed, 0);
  assert.deepEqual(progress.get('regular'), {});

  // Marking a quest offers its earlier quests.
  assert.deepEqual((await get(`/api/prereqs?mode=regular&taskId=${PICNIC}`)).missing.map(m => m.name), ['Debut']);
  const set = await post('/api/progress', { mode: 'regular', taskId: PICNIC, status: 'active', withPrereqs: true });
  assert.equal(set.prereqsMarked, 1);
  assert.deepEqual(set.tasks, { [PICNIC]: 'active', [DEBUT]: 'done' });
  const plain = await post('/api/progress', { mode: 'pve', taskId: PICNIC, status: 'done' });
  assert.equal(plain.prereqsMarked, 0);

  // Text read from a picture -> matches with current status; then a bulk save.
  const m = await post('/api/quests/match', { mode: 'regular', text: 'Shortage  Therapist\nShootout Picnic Skier' });
  assert.deepEqual(m.matches.map(x => [x.name, x.current]).sort(), [['Shootout Picnic', 'active'], ['Shortage', null]]);
  const bulk = await post('/api/progress/bulk', { mode: 'regular', changes: [{ taskId: SHORTAGE, status: 'done' }], withPrereqs: true });
  assert.equal(bulk.tasks[SHORTAGE], 'done');

  // Screenshots: only pictures in the screenshot folder are listed and served.
  const list = await get('/api/screenshots/recent');
  assert.deepEqual(list.files.map(f => f.name), ['2026-12-14[20-00]_quests.png']);
  const img = await fetch(`${url}/api/screenshots/file?name=${encodeURIComponent('2026-12-14[20-00]_quests.png')}`);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${url}/api/screenshots/file?name=${encodeURIComponent('../secret.png')}`)).status, 400);
  assert.equal((await fetch(`${url}/api/screenshots/file?name=notes.txt`)).status, 400);

  // What the game logged as the season can go on another character; the log report reads the same folder.
  progress.reset('pve');
  const moved = await post('/api/progress/import-logs', { remap: { 'pvp-season': 'pve', pve: 'nonsense' } });
  assert.deepEqual(moved.remap, { 'pvp-season': 'pve' });
  assert.ok(!moved.modes['pvp-season'] && moved.modes.pve, 'season updates went to PvE');
  assert.equal(moved.rawModes.PvpSeason.sessions >= 1, true);
  const rep = await get('/api/logs/report');
  assert.match(rep.text, /Session mode lines: /);
});
