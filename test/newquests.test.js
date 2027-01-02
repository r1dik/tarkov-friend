'use strict';
// Season 2's new quests, written in from player guides until tarkov.dev has them (lib/newquests.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { QUESTS, withNewQuests, plain } = require('../lib/newquests');
const { Progress } = require('../lib/progress');
const { needsIndex } = require('../lib/loot');
const { neededList } = require('../lib/needed');
const { missingPrerequisites, matchQuestNames } = require('../lib/quests');
const { planRaids } = require('../public/planner.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const maps = ['reserve', 'lighthouse', 'woods', 'customs', 'shoreline', 'interchange', 'streets-of-tarkov', 'ground-zero', 'end-of-the-line'].map(n => ({ id: `id-${n}`, name: n, normalizedName: n }));
const old = [{ id: 'a1', name: 'Introduction', trader: { name: 'Mechanic' }, objectives: [] }, { id: 'a2', name: 'Vanguard', trader: { name: 'Skier' }, objectives: [] }];
const find = (l, n) => l.find(t => t.name === n);

test("every character gets Jaeger's line; Peacekeeper's comes only with season 2", () => {
  const all = withNewQuests(old, { maps }).tasks, season = withNewQuests(old, { maps, season: 2 }).tasks;
  assert.strictEqual(all.length, old.length + 19);
  assert.strictEqual(season.length, old.length + 28);
  assert.ok(find(all, 'The Guiding Hand - Failed Retreat') && !find(all, 'Lay the Cable') && find(season, 'Lay the Cable'));
  assert.strictEqual(withNewQuests(old, { maps, season: 3 }).tasks.length, old.length + 19);
  // An older quest of the same name from another trader is not the new one.
  assert.strictEqual(season.filter(t => t.name === 'Vanguard').length, 2);
});

test('each quest is whole: known maps, steps in words, spots with a distance, earlier quests that are in the list', () => {
  const { tasks } = withNewQuests([], { maps, season: 2 });
  const ids = new Set(tasks.map(t => t.id));
  assert.strictEqual(ids.size, QUESTS.length);
  for (const t of tasks) {
    assert.ok(t.byHand && /^[0-9a-f]{24}$/.test(t.trader.id) && t.objectives.length, t.name);
    for (const r of t.taskRequirements) assert.ok(ids.has(r.task.id), `${t.name} needs ${r.task.id}`);
    for (const o of t.objectives) {
      assert.ok(o.description.length > 10 && o.type, t.name);
      for (const m of [...o.maps, ...(o.zones || []).map(z => z.map)]) assert.match(m.id, /^id-/, `${t.name}: ${m.normalizedName}`);
      for (const z of o.zones || []) assert.ok(z.near > 0 && ['x', 'y', 'z'].every(k => Number.isFinite(z.position[k])) && o.maps.some(m => m.id === z.map.id), t.name);
      for (const i of [...(o.items || []), ...(o.useAny || [])]) assert.match(i.id, /^[0-9a-f]{24}$/, t.name);
    }
  }
  const last = find(tasks, 'The Guiding Hand - Invitation');
  assert.deepStrictEqual(missingPrerequisites(tasks, last.id, {}).length, 6);
  // Read from a picture of his Tasks list, by name.
  assert.deepStrictEqual(matchQuestNames('The Guiding Hand - Trails   Lighthouse\nRerouting...  Woods', tasks).map(m => m.name).sort(), ['Rerouting...', 'The Guiding Hand - Trails']);
});

test('what they need goes to Needed items and the raid planner', () => {
  const { tasks } = withNewQuests([], { maps, season: 2 });
  const active = Object.fromEntries(['The Guiding Hand - The Mark', 'Lay the Cable', 'Full Disclosure', 'In and Out'].map(n => [find(tasks, n).id, 'active']));
  const rows = neededList(needsIndex(tasks, active, []), []);
  const row = n => rows.find(r => r.name.startsWith(n));
  assert.strictEqual(rows.find(r => r.id === '6afee583485e0a6ca804e6bc').need, 3);
  assert.deepStrictEqual([row('Any Electronics').need, row('Any Electronics').anyCount, row('Backpacks').need, row('Backpacks').fir], [4, 0, 10, 10]);
  const p = planRaids({ tasks, status: id => active[id] || null, mapOf: m => ({ key: m.normalizedName }), maps: maps.map(m => ({ key: m.normalizedName, name: m.name })) });
  const at = k => p.maps.find(m => m.key === k);
  assert.deepStrictEqual(at('customs').items.map(i => [i.name, i.count]), [['Any Electronics or Energy elements item', 2]]);
  assert.ok(at('reserve').items.some(i => i.name === 'RB-PSP1 key or RB-PSP2 key') && at('reserve').items.some(i => /Minefield/.test(i.name)));
  assert.deepStrictEqual(p.atHome.map(q => q.task.name), ['Full Disclosure']);
});

test("once tarkov.dev has one, ours goes and his mark moves over, once, unless the real one has a mark", () => {
  const theirs = [...old, { id: 'real1', name: '[UNTAR Control] Lay the cable', trader: { name: 'Peacekeeper' }, objectives: [] }, { id: 'real2', name: 'The Guiding Hand — Trails', trader: { name: 'Jaeger' }, objectives: [] }];
  assert.strictEqual(plain('[UNTAR Control] Lay the cable'), 'lay the cable');
  const { tasks, moved } = withNewQuests(theirs, { maps, season: 2 });
  assert.deepStrictEqual(moved, { 's2:trails': 'real2', 's2:cable': 'real1' });
  assert.strictEqual(tasks.length, theirs.length + 26);
  assert.deepStrictEqual(find(tasks, 'Rerouting...').taskRequirements[0].task, { id: 'real1' });
  const p = new Progress(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-nq-')));
  p.setMany('pvp-season', [{ taskId: 's2:cable', status: 'done' }, { taskId: 's2:trails', status: 'active' }, { taskId: 'real2', status: 'done' }]);
  assert.deepStrictEqual(p.takeOver('pvp-season', moved).sort(), ['real1', 'real2']);
  assert.deepStrictEqual(p.get('pvp-season'), { real1: 'done', real2: 'done' });
  assert.strictEqual(p.lastSource('pvp-season', 'real1'), 'manual');
  assert.deepStrictEqual(p.takeOver('pvp-season', moved), []);
});

test('in the app: the season character has them, a mark is kept, and tarkov.dev listing one takes its place', async t => {
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { TarkovDev } = require('../lib/tarkovdev');
  const fx = require('./fixtures/graphql'), logs = require('./fixtures/logs');
  const JAEGER = '5c0647fdd443bc2504c2d371', REAL = '6afc00000000000000000001';
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-nq-')), session = path.join(root, 'Logs', 'log_2026.12.29_18-00-00_1.4.0.0');
  fs.mkdirSync(session, { recursive: true });
  const app = path.join(session, '2026.12.29_18-00-00_1.4.0.0 application_000.log'), chat = path.join(session, '2026.12.29_18-00-00_1.4.0.0 notifications_000.log');
  fs.writeFileSync(app, `2026-12-29 18:00:00.000 +00:00|${logs.V}|Info|application|Session mode: PvpSeason\r\n`);
  fs.writeFileSync(chat, '');
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: path.join(root, 'Logs'), screenshotsPath: root, gameMode: 'pvp-season' });
  const progress = new Progress(settings.dir);
  progress.clearFromLogs('pvp-season', '2000-01-01T00:00:00Z');
  const S2 = { id: '6ae4930d8814ccf1cd045e5b', name: 'UNTAR CONTROL', start: 1791204695000, end: 1814346000000 };
  const base = fx.makeFetch();
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), log: { warn() {} }, fetchImpl: async (u, o) => (u.endsWith('pvp-season/season') ? { ok: true, status: 200, json: async () => ({ data: S2 }), text: async () => '' } : base(u, o)) });
  // tarkov.dev's list, before and after it has the quest.
  const list = (await td.getTasks('pvp-season')).data;
  let now = { data: list };
  td.getTasks = async () => now;
  const server = createApp({ settings, progress, td, log: { warn() {} }, updater: { get: () => ({}), on() {}, start() {}, stop() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}`, get = async p => (await fetch(url + p)).json();
  if (Date.now() < Date.parse('2026-12-26T07:00:00Z')) return;
  const first = await get('/api/tasks?mode=pvp-season');
  assert.strictEqual(first.tasks.filter(x => x.byHand).length, 28);
  await fetch(`${url}/api/progress`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season', taskId: 's2:retreat', status: 'active' }) });
  // The game says a quest of Jaeger's was finished, by a number nobody knows yet: he's told, and nothing is marked.
  for (let i = 0; i < 50 && server.state.sessionMode !== 'pvp-season'; i++) await sleep(100);
  const line = logs.taskMsg(12, `${REAL} successMessageText`).replace('"dialogId": "d"', `"dialogId": "${JAEGER}"`);
  fs.appendFileSync(chat, `2026-12-29 18:05:00.000 +00:00|${logs.V}|Info|notifications|Got notification | ChatMessageReceived\r\n${line}\r\n`);
  for (let i = 0; i < 80 && !server.state.recent.some(r => /Jaeger/.test(r.text)); i++) await sleep(100);
  assert.match(server.state.recent.map(r => r.text).join('|'), /A quest from Jaeger was finished, and tarkov\.dev doesn't have it yet/);
  assert.deepStrictEqual(progress.get('pvp-season'), { 's2:retreat': 'active' });
  // tarkov.dev lists it: his mark goes over, and the log, read again for it alone, says it's done.
  now = { data: [...list, { id: REAL, name: 'The Guiding Hand - Failed Retreat', trader: { id: JAEGER, name: 'Jaeger' }, objectives: [], taskRequirements: [] }] };
  const second = await get('/api/tasks?mode=pvp-season');
  assert.strictEqual(second.tasks.filter(x => x.byHand).length, 27);
  assert.ok(second.progress[REAL]);
  assert.strictEqual(second.progress['s2:retreat'], undefined);
  for (let i = 0; i < 60 && progress.get('pvp-season')[REAL] !== 'done'; i++) await sleep(100);
  assert.deepStrictEqual(progress.get('pvp-season'), { [REAL]: 'done' });
});
