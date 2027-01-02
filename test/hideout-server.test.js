'use strict';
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

const LEDX = '5c0530ee86f774697952d952', BTC = '59faff1d86f7746c51718c9c';

test('hideout: levels per character, keep list, Intelligence Center level, loot and flea marks, picture reading', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-hs-'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: path.join(root, 'none'), screenshotsPath: path.join(root, 'none2') });
  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(base + p)).json();
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', body: JSON.stringify(body) })).json();

  let h = await get('/api/hideout?mode=regular');
  assert.strictEqual(h.stations.length, 2);
  assert.deepStrictEqual(h.built, {});
  assert.strictEqual(h.items[LEDX].shortName, 'LEDX');
  assert.ok(h.items[LEDX].buy > 0);
  assert.strictEqual(h.keep.find(k => k.id === LEDX).count, 4); // Medstation 1 + Intelligence Center 3
  assert.deepStrictEqual(h.money, {});

  // Build Intelligence Center 2 and Medstation 1 on PvP; the Settings level follows.
  let r = await post('/api/hideout', { mode: 'regular', levels: { 'st-intel': 2, 'st-med': 1, nonsense: 3 } });
  assert.deepStrictEqual(r.built, { 'st-intel': 2, 'st-med': 1 });
  assert.strictEqual(settings.profile('regular').intelCenter, 2);
  assert.strictEqual(settings.profile('pvp-season').intelCenter, 1); // other character untouched
  h = await get('/api/hideout?mode=regular');
  assert.deepStrictEqual(h.keep.map(k => [k.id, k.count]).sort(), [[BTC, 2], [LEDX, 3]].sort());
  assert.deepStrictEqual((await get('/api/hideout?mode=pvp-season')).built, {});

  // Flea results say what an item is still kept for.
  const flea = await get('/api/flea/search?q=bitcoin&mode=regular');
  assert.deepStrictEqual(flea.results[0].hideout.uses, [{ station: 'Medstation', level: 2, count: 2 }]);

  // The loot check no longer counts levels already built.
  const lootRes = await post('/api/loot/value', { mode: 'regular', items: [{ id: LEDX }] });
  const needs = lootRes.results[0].needs.filter(n => n.kind === 'hideout');
  assert.deepStrictEqual(needs.map(n => `${n.station} ${n.level}`), ['Intelligence Center 3']);

  // Needed items: open quests plus hideout levels not built, found-in-raid marked, with a count set aside.
  let nd = await get('/api/needed?mode=regular');
  const salewa = nd.items.find(i => i.id === 's');
  assert.deepStrictEqual([salewa.total, salewa.fir, salewa.need], [3, 3, 3]);
  assert.deepStrictEqual(nd.items.find(i => i.id === LEDX).uses.map(u => `${u.station} ${u.level}`), ['Intelligence Center 3']);
  await post('/api/needed', { mode: 'regular', id: 's', have: 2 });
  nd = await get('/api/needed?mode=regular');
  assert.strictEqual(nd.items.find(i => i.id === 's').need, 1);
  // The same count on Item uses, whichever tab changes it, and each character has its own.
  const want = async (m = 'regular') => { const w = (await get(`/api/uses?mode=${m}&id=${LEDX}`)).want; return [w.have, w.left]; };
  const atFirst = [await want(), await want('pve')];
  assert.deepStrictEqual(atFirst[0], [0, 3]);
  const r1 = await post('/api/needed', { mode: 'regular', id: LEDX, have: 2 });
  assert.deepStrictEqual(r1.have, { s: 2, [LEDX]: 2 });
  assert.deepStrictEqual([await want(), await want('pve')], [[2, 1], atFirst[1]]);
  assert.strictEqual((await get('/api/needed?mode=regular')).items.find(i => i.id === LEDX).have, 2);
  await post('/api/needed', { mode: 'regular', id: LEDX, have: -4 });
  assert.deepStrictEqual(await want(), [0, 3]);
  assert.strictEqual((await get('/api/needed?mode=pve')).items.find(i => i.id === 's')?.have ?? 0, 0);
  await post('/api/progress', { mode: 'regular', taskId: '5967733e86f774602332fc84', status: 'done' });
  assert.strictEqual((await get('/api/needed?mode=regular')).items.find(i => i.id === 's'), undefined);

  // Picture reading: names and levels, with the level saved now.
  const w = (text, x, y) => ({ text, x0: x, y0: y, x1: x + text.length * 12, y1: y + 20 });
  const m = await post('/api/hideout/match', { mode: 'regular', words: [w('Medstation', 100, 100), w('Level', 100, 126), w('2', 170, 126)] });
  assert.deepStrictEqual(m.stations.map(s => [s.name, s.level, s.current]), [['Medstation', 2, 1]]);
  r = await post('/api/hideout', { mode: 'regular', levels: { 'st-med': 2 }, source: 'screenshot' });
  assert.strictEqual(r.built['st-med'], 2);
  assert.ok(progress.load('regular').history.some(e => e.station === 'st-med' && e.source === 'screenshot'));
});

test('starting a character fresh clears only that character: quests, hideout, set-aside items, level', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-fresh-'));
  const settings = new Settings(path.join(root, 'data'));
  settings.update({ logsPath: path.join(root, 'none'), screenshotsPath: path.join(root, 'none2') });
  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  const get = async p => (await fetch(base + p)).json();
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', body: JSON.stringify(body) })).json();

  for (const mode of ['regular', 'pve']) {
    await post('/api/hideout', { mode, levels: { 'st-med': 1 } });
    await post('/api/needed', { mode, id: 's', have: 2 });
    progress.set(mode, 'some-quest', 'done', 'manual');
  }
  settings.update({ profiles: { pve: { playerLevel: 30 }, regular: { playerLevel: 40 } } });
  assert.strictEqual((await post('/api/progress/reset', { mode: 'pve' })).error, 'confirm required');
  const r = await post('/api/progress/reset', { mode: 'pve', confirm: true });
  assert.deepStrictEqual(r.tasks, {});
  assert.strictEqual(r.settings.profiles.pve.playerLevel, 1);
  assert.deepStrictEqual((await get('/api/hideout?mode=pve')).built, {});
  assert.deepStrictEqual(progress.have('pve'), {});
  assert.ok(progress.resetAt('pve'));
  // PvP stays as it was.
  assert.deepStrictEqual((await get('/api/hideout?mode=regular')).built, { 'st-med': 1 });
  assert.deepStrictEqual(progress.have('regular'), { s: 2 });
  assert.strictEqual(progress.get('regular')['some-quest'], 'done');
  assert.strictEqual(settings.profile('regular').playerLevel, 40);
});
