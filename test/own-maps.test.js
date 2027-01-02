'use strict';
// The drawn floors find their floor by tarkov.dev's name for it. Whatever maps list the app has (an old saved
// one, one that names floors differently, or none), every drawn floor must still be in the list it uses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
global.window = {};
require('../public/traced-floors.js');
require('../public/drawn-maps.js');
const own = require('../lib/own-maps');
const { TarkovDev } = require('../lib/tarkovdev');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const fx = require('./fixtures/graphql');
const OLD = require('./fixtures/maps-meta.json');
const NEW = require('./fixtures/maps-meta-new.json');

const layers = (list, map) => own.entryOf(list, map).layers?.map(l => l.name) || [];
const drawn = map => Object.keys(window.DRAWN_MAPS[map].floors).filter(n => n !== 'ground').sort();
// Every drawn floor has its floor in the list, and maps drawn whole have no floor without a drawing.
function check(list, what) {
  for (const map of Object.keys(window.DRAWN_MAPS)) assert.deepStrictEqual(layers(list, map).slice().sort(), drawn(map), `${map} with ${what}`);
  for (const t of window.TRACED_FLOORS) if (t.floor !== 'Ground') assert.ok(layers(list, t.map).includes(t.floor), `${t.map} ${t.floor} with ${what}`);
}
const answer = d => ({ ok: true, status: 200, json: async () => d, text: async () => JSON.stringify(d) });
function setup({ saved, send }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-own-'));
  fs.mkdirSync(path.join(dir, 'cache'));
  for (const [k, v] of Object.entries(saved || {})) fs.writeFileSync(path.join(dir, 'cache', `${k}.json`), JSON.stringify({ data: v, fetchedAt: Date.now() }));
  const asked = [], base = fx.makeFetch();
  const net = { send };
  const fetchImpl = async (url, o) => {
    if (!url.includes('maps.json')) return base(url, o);
    asked.push(url);
    if (!net.send) throw new Error('no connection');
    return answer(net.send);
  };
  return { dir, asked, net, td: new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl, log: { warn() {} } }) };
}

test("the app's own list covers every map with drawings", () => {
  assert.deepStrictEqual(own.WHOLE.slice().sort(), Object.keys(window.DRAWN_MAPS).sort());
  assert.deepStrictEqual(own.PARTS, [...new Set(window.TRACED_FLOORS.map(t => t.map))].sort());
  check(own.OWN, "the app's own list");
  assert.deepStrictEqual(own.mismatched(OLD), ['icebreaker'], 'the old list is the one that broke Icebreaker');
  assert.deepStrictEqual(own.mismatched(NEW), []);
});

test("the app's own floor names are for floors in the list", () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  const names = new Function(`${src.match(/const FLOOR_NAMES = \{[\s\S]*?\n\};/)[0]} return FLOOR_NAMES;`)();
  for (const [map, set] of Object.entries(names)) assert.deepStrictEqual(Object.keys(set).filter(Boolean).sort(), layers(own.OWN, map).slice().sort(), map);
});

test('a saved list from before the update is left alone and a new one fetched', async () => {
  const { td, asked } = setup({ saved: { 'maps-meta': OLD }, send: NEW });
  const r = await td.getMapsMeta();
  assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual(r.ownFloors, []);
  check(r.data, 'a new list');
});

test('a saved list whose floors do not match is fetched again', async () => {
  const { td, asked } = setup({ saved: { 'maps-meta2': OLD }, send: NEW });
  const r = await td.getMapsMeta();
  assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual(r.ownFloors, []);
  check(r.data, 'the list fetched again');
});

test("tarkov.dev's list still doesn't match: the app's own decks, and it doesn't ask again on every load", async () => {
  const { td, asked } = setup({ send: OLD });
  let r;
  for (let i = 0; i < 3; i++) r = await td.getMapsMeta();
  assert.ok(asked.length <= 2, `asked ${asked.length} times`);
  assert.deepStrictEqual(r.ownFloors, ['icebreaker']);
  check(r.data, 'the old list');
  // Other maps keep tarkov.dev's own entry.
  assert.deepStrictEqual(own.entryOf(r.data, 'woods'), own.entryOf(OLD, 'woods'));
});

test('no connection: the maps still open, with or without a saved list', async () => {
  for (const saved of [undefined, { 'maps-meta': OLD }, { 'maps-meta2': OLD }]) {
    const { td, asked } = setup({ saved });
    const r = await td.getMapsMeta();
    await td.getMapsMeta();
    check(r.data, `no connection, saved ${saved ? Object.keys(saved) : 'nothing'}`);
    assert.strictEqual(r.stale, true);
    assert.ok(asked.length <= 1, `asked ${asked.length} times`);
  }
});

test("any drawn map's floors renamed: the app's own", () => {
  for (const map of [...own.WHOLE, ...own.PARTS]) {
    const list = JSON.parse(JSON.stringify(NEW)), m = own.entryOf(list, map);
    if (!m?.layers?.length) continue; // not in tarkov.dev's list yet (End of the Line)
    m.layers[0].name = 'Deck X';
    const r = own.fit(list);
    assert.deepStrictEqual(r.own, [map]);
    check(r.list, `${map} renamed`);
  }
});

test('a map the app drew before tarkov.dev did: added without calling the list wrong', () => {
  assert.strictEqual(own.entryOf(NEW, 'end-of-the-line'), null);
  const r = own.fit(NEW);
  assert.deepStrictEqual(r.own, []);
  assert.strictEqual(own.entryOf(r.list, 'end-of-the-line').own, true);
  // Once tarkov.dev lists it with floors of its own, the app's drawing keeps the floors it was made for.
  const theirs = [...NEW, { normalizedName: 'end-of-the-line', maps: [{ projection: 'interactive', layers: [{ name: '2nd Floor' }] }] }];
  assert.deepStrictEqual(own.fit(theirs).own, ['end-of-the-line']);
});

test('Refresh data says what could not be fetched', async t => {
  const { td, dir, net } = setup({ send: NEW });
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const refresh = async () => (await fetch(`http://127.0.0.1:${server.address().port}/api/refresh`, { method: 'POST', body: '{}' })).json();
  assert.deepStrictEqual(await refresh(), { ok: true, failed: [] });
  net.send = null;
  const r = await refresh();
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.failed.map(f => f.what), ['map floors']);
});
