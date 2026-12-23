'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { normalizeStations, levelsStillNeeded, itemsToKeep, readHideoutWords } = require('../lib/hideout');
const { Progress } = require('../lib/progress');
const fx = require('./fixtures/graphql');

const stations = normalizeStations({ data: { hideoutStations: fx.hideoutStations } }, {});

test('hideout stations: the GraphQL shape with trader, skill and station needs', () => {
  assert.deepStrictEqual(stations.map(s => s.name), ['Intelligence Center', 'Medstation']);
  const med2 = stations[1].levels[1];
  assert.deepStrictEqual(med2.traders, [{ name: 'Therapist', level: 2 }]);
  assert.deepStrictEqual(med2.stations, [{ id: 'st-intel', name: 'Intelligence Center', level: 1 }]);
  assert.strictEqual(med2.seconds, 7200);
  assert.deepStrictEqual(stations[0].levels[0].skills, [{ name: 'Attention', level: 3 }]);
});

test('hideout stations: the prebuilt file shape with plain ids and a traders file', () => {
  const raw = { data: { stations: { a: { name: 'Lavatory', normalizedName: 'lavatory', levels: [{ level: 1, constructionTime: 60, itemRequirements: [{ item: 'x', quantity: 3 }], traderRequirements: [{ trader: 'tr1', value: 2 }], stationLevelRequirements: [{ station: 'b', level: 1 }] }] }, b: { name: 'Generator', levels: [{ level: 1, itemRequirements: [] }] } } } };
  const out = normalizeStations(raw, { tr1: { name: 'Mechanic' } });
  const lav = out.find(s => s.name === 'Lavatory');
  assert.strictEqual(lav.id, 'a');
  assert.deepStrictEqual(lav.levels[0].items, [{ id: 'x', count: 3 }]);
  assert.deepStrictEqual(lav.levels[0].traders, [{ name: 'Mechanic', level: 2 }]);
  assert.deepStrictEqual(lav.levels[0].stations, [{ id: 'b', name: 'Generator', level: 1 }]);
  assert.throws(() => normalizeStations({ data: {} }), /no stations/);
});

test('hideout: levels already built drop out of what the loot check and keep list want', () => {
  const all = levelsStillNeeded(stations, {});
  assert.strictEqual(all.length, 4);
  const some = levelsStillNeeded(stations, { 'st-med': 1, 'st-intel': 3 });
  assert.deepStrictEqual(some.map(l => `${l.station} ${l.level}`), ['Medstation 2']);
  const keep = itemsToKeep(stations, { 'st-med': 1 });
  const btc = keep.find(k => k.id === '59faff1d86f7746c51718c9c');
  assert.strictEqual(btc.count, 3); // Medstation 2 + Intelligence Center 1
  const ledx = keep.find(k => k.id === '5c0530ee86f774697952d952');
  assert.deepStrictEqual(ledx.uses, [{ station: 'Intelligence Center', level: 3, count: 3 }]);
  const next = itemsToKeep(stations, { 'st-med': 1 }, { nextOnly: true });
  assert.strictEqual(next.find(k => k.id === '5c0530ee86f774697952d952'), undefined); // intel 3 isn't the next level
});

// A word list laid out like the game's Hideout screen: station names with the level beside them.
function word(text, x, y, w = text.length * 12) { return { text, x0: x, y0: y, x1: x + w, y1: y + 20 }; }

test('hideout: money is counted on its own, not as items to keep or loot', () => {
  const { moneyNeeded } = require('../lib/hideout');
  const st = normalizeStations({ data: { hideoutStations: [{ id: 'g', name: 'Generator', levels: [{ level: 1, itemRequirements: [{ item: { id: '5449016a4bdc2d6f028b456f' }, count: 100000 }, { item: { id: 'plug' }, count: 1 }] }, { level: 2, itemRequirements: [{ item: { id: '569668774bdc2da2298b4568' }, count: 500 }] }] }] } }, {});
  assert.deepStrictEqual(itemsToKeep(st).map(k => k.id), ['plug']);
  assert.deepStrictEqual(moneyNeeded(st), { '₽': 100000, '€': 500 });
  assert.deepStrictEqual(moneyNeeded(st, { g: 1 }), { '€': 500 });
  assert.deepStrictEqual(levelsStillNeeded(st).map(l => l.level), [1]);
});

test('reading a Hideout picture: station names and the level next to each', () => {
  const words = [
    word('MEDSTATION', 100, 100), word('LEVEL', 100, 126), word('2', 170, 126, 10),
    word('INTELLIGENCE', 400, 100), word('CENTER', 560, 100), word('LEVEL', 400, 126), word('1', 470, 126, 10),
    word('GENERATOR', 700, 100), // not a station in this list
  ];
  const r = readHideoutWords(words, stations);
  assert.deepStrictEqual(r.stations.map(s => [s.name, s.level]), [['Intelligence Center', 1], ['Medstation', 2]]);
  assert.strictEqual(r.pmcLevel, null);
});

test('reading a Hideout picture: a misread name still matches, a level over the top is ignored', () => {
  const r = readHideoutWords([word('Medstatlon', 100, 100), word('Lvl.9', 230, 100, 40), word('Intelligence', 400, 300), word('Centre', 560, 300)], stations);
  const med = r.stations.find(s => s.name === 'Medstation');
  assert.ok(med && med.level === null);
  assert.ok(r.stations.find(s => s.name === 'Intelligence Center'));
});

test('reading the Character screen: the PMC level', () => {
  assert.strictEqual(readHideoutWords([word('PLAYER', 50, 50), word('LEVEL', 50, 80), word('42', 120, 80, 24)], stations).pmcLevel, 42);
  assert.strictEqual(readHideoutWords([word('Level:17', 50, 80)], stations).pmcLevel, 17);
});

test('progress: hideout levels kept per character, and a reset clears them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-hideout-'));
  const p = new Progress(dir);
  assert.deepStrictEqual(p.setHideout('pvp-season', { a: 2, b: 0 }), { a: 2 });
  assert.deepStrictEqual(new Progress(dir).hideout('pvp-season'), { a: 2 });
  assert.deepStrictEqual(new Progress(dir).hideout('regular'), {});
  p.setHideout('pvp-season', { a: 0 });
  assert.deepStrictEqual(p.hideout('pvp-season'), {});
  p.setHideout('pvp-season', { a: 1 });
  p.reset('pvp-season');
  assert.deepStrictEqual(p.hideout('pvp-season'), {});
});
