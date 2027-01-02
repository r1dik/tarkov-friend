'use strict';
// Allergies is the PvP season character's tab; Documents shows on every character until the season ends (the user, Dec 27).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { seasonOver, KNOWN } = require('../lib/seasons');
const { Progress } = require('../lib/progress');
const { Settings } = require('../lib/settings');
const { DocCount } = require('../lib/doccount');
const { createApp } = require('../server');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');

const DAY = 24 * 3600e3, S2 = '6ae4930d8814ccf1cd045e5b', END = KNOWN[S2].end;
const s2 = { id: S2, start: KNOWN[S2].start, end: END };

test('which tabs show, and an open one that goes gives way to the map', () => {
  const html = read('index.html');
  for (const t of ['documents', 'allergies']) assert.match(html, new RegExp(`<button data-tab="${t}" hidden>`));
  const src = /const SEASON_TABS[\s\S]*?\n}\n/.exec(read('app.js'))[0];
  const tab = active => ({ hidden: true, classList: { contains: () => active } });
  const run = (mode, seasonOver, open) => {
    const buttons = { documents: tab(open === 'documents'), allergies: tab(open === 'allergies') }, went = [];
    new Function('app', 'document', 'showTab', `${src} showSeasonTabs();`)({ mode, state: { seasonOver } }, { querySelector: s => buttons[/data-tab="(\w+)"/.exec(s)[1]] }, t => went.push(t));
    return [!buttons.documents.hidden, !buttons.allergies.hidden, went];
  };
  assert.deepEqual(run('pvp-season', false, 'documents'), [true, true, []]);
  assert.deepEqual(run('regular', false, 'documents'), [true, false, []]);
  assert.deepEqual(run('pve', undefined, 'documents'), [true, false, []], 'not known yet: it stays');
  assert.deepEqual(run('pve', false, 'allergies'), [true, false, ['map']]);
  assert.deepEqual(run('regular', true, 'documents'), [false, false, ['map']]);
  assert.deepEqual(run('pvp-season', true, 'documents'), [false, true, ['map']]);
});

test('the season is over only once its end has passed; a missing or too early date never ends it', () => {
  const now = Date.parse('2027-02-01T00:00:00Z'), after = END + DAY;
  assert.equal(seasonOver({ season: s2, now }), false);
  assert.equal(seasonOver({ season: s2, now: after }), true);
  assert.equal(seasonOver({ season: { ...s2, end: null }, now }), false);
  assert.equal(seasonOver({ season: { ...s2, end: now - DAY }, now }), false, "earlier than the game's own countdown");
  assert.equal(seasonOver({ season: { ...s2, end: END + 30 * DAY }, now: after }), false, 'moved back');
  assert.equal(seasonOver({ season: null, now }), false, 'tarkov.dev out of reach');
  assert.equal(seasonOver({ season: null, now: after }), true);
  assert.equal(seasonOver({ season: { id: 'S3', start: after - DAY, end: null }, now: after }), false, 'a new season with no end given');
  assert.equal(seasonOver({ season: { id: 'S3', start: after + 9 * DAY, end: after + 99 * DAY }, last: { id: S2, end: END }, now: after }), true, 'between two seasons');
  assert.equal(seasonOver({ season: { id: 'S4', start: after + 9 * DAY }, last: { id: 'S3', end: after + DAY }, now: after }), false, 'the next one is listed while this one runs');
  assert.equal(seasonOver({ season: s2, now: after, playedAt: after - 1000 }), false, 'the game was in PvP season mode after that date');
  assert.equal(seasonOver({ season: s2, now: after, playedAt: END - 1000 }), true);
});

test('the app says so to the page, remembers the season, and keeps the counts', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-over-')), doc = '6aede7f3179ad57c2e08dc67';
  const run = async season => {
    const td = { getSeason: async () => { if (!season) throw new Error('down'); return { data: season }; }, getItems: async () => ({ data: { items: [] } }), getTasks: async () => ({ data: [] }) };
    const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: { warn() {} }, startWatchers: false });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    t.after(() => { server.stopAll(); server.close(); });
    const base = `http://127.0.0.1:${server.address().port}`;
    await server.checkSeason();
    return { base, over: async () => (await (await fetch(`${base}/api/bootstrap`)).json()).state.seasonOver };
  };
  const old = { id: 'old', start: Date.now() - 90 * DAY, end: Date.now() + DAY };
  const a = await run(old);
  assert.equal(await a.over(), false);
  await fetch(`${a.base}/api/documents`, { method: 'POST', body: JSON.stringify({ id: doc, step: 1 }) });
  assert.deepEqual(new DocCount(dir).season(), { id: 'old', end: old.end });
  assert.equal(await (await run({ ...old, end: Date.now() - DAY })).over(), true);
  assert.equal(await (await run(null)).over(), true, 'still over with tarkov.dev down');
  assert.equal(await (await run({ id: 'new', start: Date.now() - DAY, end: null })).over(), false, 'back with the next season');
  assert.equal(new DocCount(dir).view('pve').all[doc], 1);
});
