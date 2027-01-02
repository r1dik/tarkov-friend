'use strict';
// The Allergies tab: marks belong to the PvP season character and go with it when a season ends.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { consumableKind, allergyList, allergicIds } = require('../lib/allergies');
const { Progress } = require('../lib/progress');
const { withNeeds, popupText } = require('../lib/loot');
const { Settings } = require('../lib/settings');
const { createApp } = require('../server');

const DAY = 24 * 3600e3;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-alg-'));
const S = 'pvp-season';

test('food, drinks and every medical item are told apart; other items are left out', () => {
  const k = (t, categories, key = 'propertiesType') => consumableKind({ properties: { [key]: `ItemProperties${t}` }, categories });
  assert.equal(k('FoodDrink', ['5448e8d04bdc2ddf718b4569']), 'food');
  assert.equal(k('FoodDrink', ['5448e8d64bdc2dce718b4568']), 'drink');
  assert.equal(k('FoodDrink', [{ id: '5448e8d64bdc2dce718b4568' }], '__typename'), 'drink'); // the backup source's shape
  assert.deepEqual(['Painkiller', 'Stim', 'MedKit', 'MedicalItem', 'SurgicalKit'].map(t => k(t)), ['pill', 'injector', 'care', 'care', 'care']);
  assert.equal(k('Ammo'), null);
  assert.equal(consumableKind({}), null);
  const list = allergyList([{ id: 'b', name: 'Water', kind: 'drink' }, { id: 'a', name: 'Crackers', kind: 'food' }, { id: 'x', name: 'Rifle' }], { b: { state: 'safe' } });
  assert.deepEqual(list.map(i => [i.id, i.state]), [['a', null], ['b', 'safe']]);
});

test('marks are kept, taken back, and cleared when the character starts fresh', () => {
  const dir = tmp(), p = new Progress(dir);
  p.setAllergy(S, 'water', 'allergic');
  p.setAllergy(S, 'crackers', 'safe');
  p.setAllergy(S, 'crackers', null);
  assert.throws(() => p.setAllergy(S, 'water', 'maybe'));
  const again = new Progress(dir);
  assert.deepEqual(Object.keys(again.allergies(S)), ['water']);
  assert.equal(again.allergies(S).water.state, 'allergic');
  assert.deepEqual(again.allergies('regular'), {});
  again.reset('regular');
  assert.equal(again.allergies(S).water.state, 'allergic');
  again.reset(S);
  assert.deepEqual(again.allergies(S), {});
});

test('a new season starts with no allergies and keeps the old ones in the old season\'s file', () => {
  const dir = tmp(), p = new Progress(dir), now = Date.now();
  p.startSeasonIfNew(S, { id: 'S2', start: now - 30 * DAY }, { now });
  p.setAllergy(S, 'water', 'allergic'); // the only thing set: still worth keeping
  assert.equal(p.startSeasonIfNew(S, { id: 'S2', start: now - 30 * DAY }, { now }).started, false);
  const r = p.startSeasonIfNew(S, { id: 'S3', start: now + DAY }, { now: now + 2 * DAY });
  assert.equal(r.started, true);
  assert.deepEqual(p.allergies(S), {});
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, r.archived), 'utf8')).allergies.water.state, 'allergic');
});

test('a season whose start date is corrected keeps only the marks made since', () => {
  const dir = tmp(), start = Date.parse('2026-12-26T07:00:00Z');
  fs.writeFileSync(path.join(dir, `progress-${S}.json`), JSON.stringify({ season: { id: 'S2', start: '2026-10-05T00:00:00Z' }, tasks: {}, history: [],
    allergies: { old: { state: 'safe', at: '2026-11-01T00:00:00Z' }, today: { state: 'allergic', at: '2026-12-26T20:00:00Z' } }, updatedAt: '2026-12-26T20:00:00Z' }));
  const p = new Progress(dir);
  assert.equal(p.startSeasonIfNew(S, { id: 'S2', start }, { now: start + DAY }).started, true);
  assert.deepEqual(Object.keys(p.allergies(S)), ['today']);
});

test('the page\'s data: always the season character, read again when saved items don\'t say what is food', async t => {
  const dir = tmp(), calls = [];
  const td = { getItems: async (mode, opts) => { calls.push([mode, !!opts?.force]); return { data: { items: opts?.force ? [{ id: 'w', name: 'Water', kind: 'drink' }] : [{ id: 'w', name: 'Water' }] } }; }, getSeason: async () => null };
  const progress = new Progress(dir);
  const server = createApp({ settings: new Settings(dir), progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const url = `http://127.0.0.1:${server.address().port}/api/allergies`;
  const post = body => fetch(url, { method: 'POST', body: JSON.stringify(body) }).then(r => r.status);
  assert.equal(await post({ id: 'w', state: 'allergic', mode: 'regular' }), 200);
  assert.deepEqual(await (await fetch(url)).json(), { items: [{ id: 'w', name: 'Water', shortName: '', icon: null, kind: 'drink', state: 'allergic' }], total: 4 });
  assert.deepEqual(calls, [[S, false], [S, true]]);
  assert.deepEqual(progress.allergies('regular'), {});
  assert.equal(await post({ id: 'w', state: 'maybe' }), 400);
  assert.equal(await post({ state: 'safe' }), 400);
  assert.equal(await post({ id: 'w', state: null }), 200);
  assert.deepEqual(progress.allergies(S), {});
});

test('the loot check warns about marked items, also under their second id, and only on the season character', async t => {
  const items = [{ id: 'w1', name: 'Water', kind: 'drink', w: 1, h: 2 }, { id: 'w2', name: 'Water', kind: 'drink', w: 1, h: 2 }, { id: 'c', name: 'Crackers', kind: 'food' }, { id: 'x', name: 'Rifle' }];
  const marks = { w1: { state: 'allergic' }, c: { state: 'safe' } };
  assert.deepEqual([...allergicIds(items, marks)], ['w1', 'w2']);
  assert.equal(allergicIds(items, {}).size, 0);
  const [r, safe] = withNeeds([{ id: 'w2', name: 'Water', total: 9000 }, { id: 'c', name: 'Crackers', total: 1 }], items, new Map(), allergicIds(items, marks));
  assert.equal(r.allergic, true);
  assert.equal('allergic' in safe, false);
  assert.equal(popupText(r), "ALLERGIC: don't use it|Water|₽9,000 (₽4,500 a slot)");

  const dir = tmp(), progress = new Progress(dir);
  progress.setAllergy(S, 'w1', 'allergic');
  const td = { getItems: async mode => ({ mode, data: { items, flea: {} } }), getTasks: async () => ({ data: [] }), getHideoutStations: async () => ({ data: [] }), getSeason: async () => null };
  const server = createApp({ settings: new Settings(dir), progress, td, log: { warn() {} }, startWatchers: false });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => { server.stopAll(); server.close(); });
  const check = async mode => (await fetch(`http://127.0.0.1:${server.address().port}/api/loot/value`, { method: 'POST', body: JSON.stringify({ mode, items: [{ id: 'w2', count: 1 }] }) })).json();
  const season = await check(S);
  assert.deepEqual([season.results[0].allergic, season.allergic], [true, ['w1', 'w2']]);
  const pvp = await check('regular');
  assert.deepEqual([pvp.results[0].allergic, pvp.allergic], [undefined, []]);
});
