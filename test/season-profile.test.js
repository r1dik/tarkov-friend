'use strict';
// A new PvP season is a new character: its progress never goes onto regular PvP, and the last
// season's progress is kept aside rather than carried into the next one.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Progress } = require('../lib/progress');
const { sessionModeToGameMode } = require('../lib/logparse');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const { taskMsg, V } = require('./fixtures/logs');

const DAY = 24 * 3600e3;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-szn-'));
const DEBUT = '5936d90786f7742b1420ba5b';

test('any mode name that mentions a season counts as the PvP season; unknown names are not guessed', () => {
  for (const raw of ['PvpSeason', 'Seasonal', 'PvP_Season2', 'SeasonPvp', 'PVPSEASON', 'szn', 'Pvp-Season']) assert.equal(sessionModeToGameMode(raw), 'pvp-season', raw);
  assert.equal(sessionModeToGameMode('Regular'), 'regular');
  assert.equal(sessionModeToGameMode('Pvp'), 'regular');
  assert.equal(sessionModeToGameMode('Pve'), 'pve');
  for (const raw of ['Arena', 'Hardcore', 'Online', '', '123']) assert.equal(sessionModeToGameMode(raw), null, raw);
});

function fill(p, mode, tag) {
  p.set(mode, `q-${tag}`, 'done', 'log-history');
  p.setHideout(mode, { [`st-${tag}`]: 2 });
  p.setTraders(mode, { [`tr-${tag}`]: 3 });
  p.setHave(mode, `it-${tag}`, 4);
}

test('a new season keeps the last one aside and starts empty; regular PvP and PvE are not touched', () => {
  const dir = tmp();
  const p = new Progress(dir);
  const now = Date.now();
  const s1 = { id: 'S1', name: 'Season 1', start: now - 60 * DAY, end: null };
  fill(p, 'regular', 'pvp');
  fill(p, 'pve', 'pve');
  // The season character's progress was made during season 1.
  assert.deepEqual(p.startSeasonIfNew('pvp-season', s1, { now }), { started: false, stamped: true });
  fill(p, 'pvp-season', 's1');
  assert.equal(p.season('pvp-season').id, 'S1');
  // The same season again changes nothing.
  assert.deepEqual(p.startSeasonIfNew('pvp-season', s1, { now }), { started: false });

  // Season 2 is announced but hasn't begun: nothing yet.
  const s2 = { id: 'S2', name: 'Season 2', start: now + DAY, end: null };
  assert.deepEqual(p.startSeasonIfNew('pvp-season', s2, { now }), { started: false });
  assert.equal(p.get('pvp-season')['q-s1'], 'done');

  // Season 2 begins.
  const r = p.startSeasonIfNew('pvp-season', s2, { now: now + 2 * DAY, profile: { playerLevel: 42, intelCenter: 3, hideoutManagement: 20 } });
  assert.equal(r.started, true);
  assert.equal(r.archived, 'progress-pvp-season-season-S1.json');
  assert.deepEqual(p.get('pvp-season'), {});
  assert.deepEqual(p.hideout('pvp-season'), {});
  assert.deepEqual(p.traders('pvp-season'), {});
  assert.deepEqual(p.have('pvp-season'), {});
  assert.equal(p.season('pvp-season').id, 'S2');
  assert.equal(Date.parse(p.logsFrom('pvp-season')), now + DAY);
  // Season 1 is kept whole, with its level.
  const kept = JSON.parse(fs.readFileSync(path.join(dir, r.archived), 'utf8'));
  assert.equal(kept.tasks['q-s1'], 'done');
  assert.equal(kept.hideout['st-s1'], 2);
  assert.equal(kept.traders['tr-s1'], 3);
  assert.equal(kept.have['it-s1'], 4);
  assert.equal(kept.profile.playerLevel, 42);
  // Regular PvP and PvE are exactly as they were, also after a restart.
  const again = new Progress(dir);
  for (const [mode, tag] of [['regular', 'pvp'], ['pve', 'pve']]) {
    assert.deepEqual(again.get(mode), { [`q-${tag}`]: 'done' });
    assert.deepEqual(again.hideout(mode), { [`st-${tag}`]: 2 });
    assert.deepEqual(again.traders(mode), { [`tr-${tag}`]: 3 });
    assert.deepEqual(again.have(mode), { [`it-${tag}`]: 4 });
  }
  assert.deepEqual(again.get('pvp-season'), {});

  // Season 3 after season 2: season 2 is kept in a file of its own too.
  fill(again, 'pvp-season', 's2');
  const r3 = again.startSeasonIfNew('pvp-season', { id: 'S3', start: now + 30 * DAY }, { now: now + 31 * DAY });
  assert.equal(r3.archived, 'progress-pvp-season-season-S2.json');
  assert.ok(fs.existsSync(path.join(dir, 'progress-pvp-season-season-S1.json')));
  assert.deepEqual(again.get('pvp-season'), {});
});

test('season progress from before this version is kept aside when a newer season has begun', () => {
  const dir = tmp();
  const p = new Progress(dir);
  fill(p, 'pvp-season', 'old');
  // Made long ago, with no season stamp (how Dec 18 left it).
  const data = p.load('pvp-season');
  data.updatedAt = new Date(Date.now() - 10 * DAY).toISOString();
  fs.writeFileSync(p.file('pvp-season'), JSON.stringify(data));
  const fresh = new Progress(dir);
  const r = fresh.startSeasonIfNew('pvp-season', { id: 7, start: Date.now() - DAY });
  assert.equal(r.started, true);
  assert.match(r.archived, /^progress-pvp-season-season-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepEqual(fresh.get('pvp-season'), {});
  // A season tarkov.dev shows as over is never started.
  const dir2 = tmp();
  const q = new Progress(dir2);
  fill(q, 'pvp-season', 'x');
  assert.deepEqual(q.startSeasonIfNew('pvp-season', { id: 1, start: Date.now() - 90 * DAY, end: Date.now() - DAY }), { started: false });
  assert.equal(q.season('pvp-season'), null);
});

// An app with a log folder (sessions from Dec 19 on) and a season whose dates the test sets. Seasons
// here begin after Dec 18, the day the old season's logs were cleared once.
async function app(t, { season, shown = 'regular', sessions }) {
  const root = tmp();
  const logs = path.join(root, 'Logs');
  for (const [i, s] of sessions.entries()) {
    const name = `log_2026.12.${String(19 + i).padStart(2, '0')}_18-00-00_1.0.0.1`;
    const dir = path.join(logs, name);
    fs.mkdirSync(dir, { recursive: true });
    const day = `2026-12-${String(19 + i).padStart(2, '0')}`;
    fs.writeFileSync(path.join(dir, `${name} application_000.log`), s.mode ? `${day} 18:00:00.000 -05:00|${V}|Info|application|Session mode: ${s.mode}\r\n` : `${day} 18:00:00.000 -05:00|${V}|Info|application|nothing\r\n`);
    fs.writeFileSync(path.join(dir, `${name} notifications_000.log`), `${day} 18:05:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n${taskMsg(12, `${s.task} successMessageText`)}\r\n`);
  }
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logs, gameMode: shown, followGameMode: false, profiles: { 'pvp-season': { playerLevel: 30 }, regular: { playerLevel: 55 } } });
  const progress = new Progress(settings.dir);
  const box = { season };
  const base = fx.makeFetch();
  const fetchImpl = async (url, opts) => url.endsWith('pvp-season/season')
    ? { ok: true, status: 200, json: async () => ({ data: box.season }), text: async () => '' }
    : base(url, opts);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = async (p, body) => (await fetch(url + p, { method: 'POST', body: JSON.stringify(body) })).json();
  const setSeason = s => { box.season = s; td.mem.delete('season'); fs.rmSync(path.join(settings.dir, 'cache', 'season.json'), { force: true }); };
  return { progress, settings, post, setSeason };
}

test('log import: a season session goes to the season character even when PvP is on screen', async t => {
  const season = { id: 'S1', start: Date.parse('2026-12-18T12:00:00Z'), end: null };
  const { progress, post } = await app(t, { season, sessions: [{ mode: 'PvP_Season2', task: DEBUT }] });
  const r = await post('/api/progress/import-logs', {});
  assert.equal(progress.get('pvp-season')[DEBUT], 'done');
  assert.equal(progress.get('regular')[DEBUT], undefined);
  assert.equal(r.modes.regular, undefined);
});

test('log import: an unknown mode name is held, never put on PvP', async t => {
  const season = { id: 'S1', start: Date.parse('2026-12-18T12:00:00Z'), end: null };
  const { progress, post } = await app(t, { season, sessions: [{ mode: 'Regular', task: DEBUT }, { mode: 'Arena', task: '5936d90786f7742b1420ba5c' }] });
  const r = await post('/api/progress/import-logs', {});
  assert.equal(progress.get('regular')[DEBUT], 'done');
  assert.deepEqual(r.held.unknownNames, { Arena: 1 });
  assert.equal(Object.keys(progress.get('regular')).length, 1);
});

test('log import: while a season runs, a session that never says its mode is held instead of going to PvP', async t => {
  const season = { id: 'S1', start: Date.now() - DAY, end: null };
  const { progress, post } = await app(t, { season, sessions: [{ mode: null, task: DEBUT }] });
  const r = await post('/api/progress/import-logs', {});
  assert.equal(r.held.unnamed, 1);
  assert.deepEqual(progress.get('regular'), {});
});

test('log import: when the next season begins, the season character starts fresh and PvP keeps everything', async t => {
  const s1 = { id: 'S1', start: Date.parse('2026-12-18T12:00:00Z'), end: null };
  const { progress, settings, post, setSeason } = await app(t, { season: s1, sessions: [{ mode: 'PvpSeason', task: DEBUT }, { mode: 'Regular', task: DEBUT }] });
  await post('/api/progress/import-logs', {});
  assert.equal(progress.get('pvp-season')[DEBUT], 'done');
  assert.equal(progress.get('regular')[DEBUT], 'done');
  progress.setHideout('pvp-season', { lavatory: 2 });
  // Make the season character's progress look older than the next season.
  progress.load('pvp-season').updatedAt = new Date(Date.now() - 5 * DAY).toISOString();
  setSeason({ id: 'S2', name: 'Season 2', start: Date.now() - 60e3, end: null });
  const r = await post('/api/progress/import-logs', {});
  // The old season's logs are from before season 2 began: skipped, not carried over.
  assert.deepEqual(progress.get('pvp-season'), {});
  assert.deepEqual(progress.hideout('pvp-season'), {});
  assert.equal(r.modes['pvp-season'].skippedOld, 1);
  assert.equal(settings.profile('pvp-season').playerLevel, 1);
  // Regular PvP is untouched.
  assert.equal(progress.get('regular')[DEBUT], 'done');
  assert.equal(settings.profile('regular').playerLevel, 55);
  assert.ok(fs.existsSync(path.join(settings.dir, 'progress-pvp-season-season-S1.json')));
});

test('live: after the game names a mode the app does not know, quest updates are held, not put on PvP', async t => {
  const logsFx = require('./fixtures/logs');
  const root = tmp();
  const logsDir = path.join(root, 'EFT', 'Logs');
  const session = path.join(logsDir, 'log_2026.12.20_21-00-00_1.0.0.5.42334');
  fs.mkdirSync(session, { recursive: true });
  fs.mkdirSync(path.join(root, 'Screenshots'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: logsDir, screenshotsPath: path.join(root, 'Screenshots'), gameMode: 'regular' });
  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const until = async (fn, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); } return false; };
  const appLog = path.join(session, '2026.12.20_21-00-00_1.0.0.5.42334 application_000.log');
  fs.writeFileSync(appLog, `2026-12-20 21:00:00.000 -05:00|${V}|Info|application|Session mode: Regular\n`);
  assert.ok(await until(() => server.state.detectedMode === 'regular'));
  fs.appendFileSync(appLog, `2026-12-20 21:30:00.000 -05:00|${V}|Info|application|Session mode: Arena\n`);
  assert.ok(await until(() => server.state.heldModeRaw === 'Arena'));
  fs.writeFileSync(path.join(session, '2026.12.20_21-00-00_1.0.0.5.42334 notifications_000.log'), logsFx.notifications);
  assert.ok(await until(() => (server.state.logActivity.held || 0) >= 2), 'held');
  assert.deepEqual(progress.get('regular'), {});
  assert.deepEqual(progress.get('pvp-season'), {});
});
