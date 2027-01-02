'use strict';
// The raid's extract list in the app: when it looks, when it takes pictures, and that the list goes with its raid.
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { RaidExtracts, cleanRows, mergeRows, listKey } = require('../lib/raidextracts');
const { Capturer, CaptureStore, HELPER_PS1 } = require('../lib/capture');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const { FakeGame } = require('./helpers/raid');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(20); } return false; }
const R = (name, more = {}) => ({ kind: 'exit', number: 1, name, raw: name, state: 'none', ...more });

// Stands in for the Windows helper: takes "pictures" and says when the list is up.
class FakeHelper extends EventEmitter {
  constructor() { super(); this.watches = []; this.shots = 0; this.gone = false; }
  async watchList(ms) { this.watches.push(ms); return { status: ms ? 'on' : 'off', looks: 5, cost: 1 }; }
  async watchEnd(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async capture(which, file) { if (this.gone) return null; this.shots++; fs.writeFileSync(file, 'x'); return { picked: which, size: '10x10' }; }
  stop() {}
}
function app(t, times = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-ex-')), helper = new FakeHelper(), store = new CaptureStore(path.join(dir, 'caps'));
  const capturer = new Capturer({ store, helper, platform: 'win32', log: { warn() {} } });
  const w = { raid: true, on: true, changes: 0, helper, store, capturer, taken: [] };
  capturer.on('captured', i => w.taken.push(i));
  w.x = new RaidExtracts({ capturer, raidOn: () => w.raid, enabled: () => w.on, changed: () => w.changes++, log: { warn() {} }, times: { settle: 5, again: 5, read: 150, ...times } });
  w.answer = async (rows, more = {}) => { const n = w.taken.length; assert.ok(await until(() => w.taken.length > (w.seen || 0)), 'a picture was taken'); w.seen = w.taken.length; return w.x.read({ id: w.taken.at(-1).id, rows, ...more }); };
  t.after(() => w.x.stop());
  return w;
}

describe('raid extracts', { concurrency: true }, () => {
test('looks only during a raid with the setting on', async t => {
  const w = app(t);
  w.raid = false; await w.x.update();
  assert.deepEqual(w.helper.watches, [], 'nothing before a raid');
  w.raid = true; await w.x.update(); await w.x.update();
  assert.deepEqual([w.helper.watches, w.x.view().watch.status], [[400], 'on'], 'once');
  w.on = false; await w.x.update();
  assert.deepEqual([w.helper.watches, w.x.view().watch.status], [[400, 0], 'off']);
});

test('a clock keeps the time its picture was taken, a red row its reason', async t => {
  const w = app(t);
  w.helper.emit('list', true);
  const red = R('UN Checkpoint', { label: 'EXFIL', red: true, reason: 'Hostile to UN Force' });
  await w.answer([red, R('Railroad to Reserve', { state: 'time', time: '0:02:27' })]);
  const [a, b] = w.x.view().rows;
  assert.deepEqual([a.label, a.reason, a.at], ['EXFIL', 'Hostile to UN Force', null]);
  assert.deepEqual([b.at, b.time], [w.taken.at(-1).at, '0:02:27']);
  await w.answer([red, R('Railroad to Reserve', { state: 'time', time: '0:32:27' })]);
  await w.answer([red, R('Railroad to Reserve', { state: 'time', time: '0:02:26' })]);
  assert.equal(w.helper.shots >= 3, true, 'two clocks that disagree: it looks again');
  await w.answer([{ ...red, reason: null }, R('Railroad to Reserve', { state: 'time', time: '0:02:26' })]);
  assert.deepEqual([w.x.view().rows[0].reason, w.x.view().rows[1].time], ['Hostile to UN Force', '0:02:26'], 'missed once: still known');
  w.helper.emit('list', false); w.helper.emit('list', true);
  await w.answer([R('UN Checkpoint'), R('Railroad to Reserve')]);
  assert.equal(w.x.view().rows[0].reason, null, 'no longer red');
  assert.equal(cleanRows([{ ...red, label: '<b>', reason: `x${'y'.repeat(200)}` }])[0].reason.length, 60);
});

test('pictures go on until two say the same, and each one is deleted', async t => {
  const w = app(t);
  w.helper.emit('list', true);
  assert.equal(await w.answer([]), false, 'only the bar: O was pressed once');
  await w.answer([R('Gate 3')]);
  await w.answer([R('Gate 3'), R('Cellars', { number: 2 })]);
  assert.equal(w.x.view().rows.length, 2);
  await w.answer([R('Gate 3'), R('CELLARS', { number: 2 })]);
  await sleep(60);
  assert.equal(w.helper.shots, 4, 'and then it stops');
  assert.deepEqual(w.store.list(), []);
  w.helper.emit('list', false); w.helper.emit('list', true);
  await w.answer([R('Gate 3')]);
  assert.equal(w.x.view().rows.length, 2, 'fewer rows once: they may still be coming in');
  await w.answer([R('Gate 3')]);
  assert.equal(w.x.view().rows.length, 1, 'twice: that is the list now');
});

test('no page to read, the list gone, or the one extract he stands in: nothing is lost', async t => {
  const w = app(t, { read: 30 });
  w.helper.emit('list', true);
  await w.answer([R('Gate 3'), R('Cellars')]);
  w.helper.emit('list', false);
  await sleep(50);
  const n = w.helper.shots;
  await sleep(50);
  assert.equal(w.helper.shots, n, 'no pictures once it is gone');
  // The reading of a picture taken just before the list went still counts.
  w.helper.emit('list', true);
  assert.ok(await until(() => w.taken.length > w.seen));
  w.helper.emit('list', false);
  await w.answer([R('Gate 3'), R('Cellars'), R('Gate 0')]);
  assert.equal(w.x.view().rows.length, 3);
  w.helper.emit('list', true);
  assert.equal(await w.answer([R('Gate 3')], { atExtract: true }), false);
  assert.equal(w.x.view().rows.length, 3);
  w.helper.emit('list', false);
  // Nobody answers: it gives up on that picture and tries again, and not for ever.
  w.helper.shots = 0; w.helper.emit('list', true);
  assert.ok(await until(() => w.helper.shots === 12));
  await sleep(80);
  assert.equal(w.helper.shots, 12);
  assert.deepEqual(w.store.list(), []);
  // The bar went away between the look and the picture.
  w.helper.gone = true; w.helper.emit('list', false); w.helper.emit('list', true);
  await sleep(60);
  assert.equal(w.x.view().rows.length, 3);
  assert.equal(w.x.read({ id: 'cap-1-1.bmp', rows: [R('Fake')] }), false, 'an answer to a picture it did not take');
});

test('the list goes with its raid, and comes back when he goes back into it', t => {
  const w = app(t), list = { at: 1, rows: [R('Gate 3')] };
  w.x.set(list); w.x.raidStarts(false); assert.equal(w.x.view().rows, null, 'a new raid');
  w.x.set(list); w.x.raidOver(); assert.equal(w.x.view().rows, null, 'raid over');
  w.x.raidStarts(true); assert.equal(w.x.view().rows, null);
  w.x.set(list); w.x.raidLeft(); assert.equal(w.x.view().rows, null, 'in the menu');
  w.x.raidStarts(true); assert.equal(w.x.view().rows.length, 1, 'the same raid again');
  w.x.raidLeft(); w.x.raidStarts(false); w.x.raidStarts(true); assert.equal(w.x.view().rows, null);
});

test('what a page sends is checked, and an unread row keeps its earlier reading', () => {
  assert.deepEqual(cleanRows([{ kind: 'x', number: 1e9, name: '  a \n b ', raw: 'r'.repeat(999), state: 'q' }, null]).map(r => [r.kind, r.number, r.name, r.raw.length, r.state]), [[null, null, 'a b', 120, 'unread'], [null, null, '', 0, 'unread']]);
  assert.deepEqual(cleanRows('no'), []);
  const none = { kind: null, name: '', raw: '~' };
  assert.deepEqual(mergeRows([R('A'), none], [R('A'), R('B')]).map(r => r.name), ['A', 'B']);
  assert.deepEqual(mergeRows([R('B'), none], [R('A'), R('B')]).map(r => r.name), ['B', ''], 'B is there already');
  assert.equal(listKey([R('Gate 3', { state: 'time', time: '0:01:10' })]), listKey([R('gate 3', { state: 'time', time: '0:01:09' })]));
  assert.notEqual(listKey([R('Gate 3')]), listKey([R('Gate 3', { state: 'unknown' })]));
});

test('through the app: raid starts, list read, page told, raid over', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-exapp-')), game = new FakeGame(root).launch(), data = path.join(root, 'data');
  const settings = new Settings(data); settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
  assert.equal(settings.get('extractList'), true);
  const helper = new FakeHelper(), capturer = new Capturer({ store: new CaptureStore(path.join(data, 'caps')), helper, platform: 'win32', log: { warn() {} } });
  const td = new TarkovDev({ cacheDir: path.join(data, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
  const server = createApp({ settings, progress: new Progress(data), td, capturer, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`, see = async () => (await (await fetch(`${base}/api/bootstrap`)).json()).state;
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  let last = null;
  capturer.on('captured', i => { last = i; });
  await until(async () => (await see()).logs.status === 'watching');
  assert.deepEqual((await see()).extracts, { watch: { status: 'off', error: null }, at: null, rows: null });
  game.loading(Date.now(), 'bigmap', 'LIST01').started(Date.now());
  assert.ok(await until(async () => (await see()).extracts.watch.status === 'on'));
  helper.emit('list', true);
  assert.ok(await until(() => last));
  assert.equal(last.purpose, 'extracts');
  assert.deepEqual(await post('/api/raid/extracts', { id: last.id, rows: [R('Crossroads'), R('Dorms V-Ex', { number: 2, state: 'unknown' })] }), { used: true });
  assert.deepEqual((await see()).extracts.rows.map(r => [r.name, r.state]), [['Crossroads', 'none'], ['Dorms V-Ex', 'unknown']]);
  // One goes red later in the raid, and back.
  for (const red of [true, false]) {
    helper.emit('list', false); last = null; helper.emit('list', true);
    assert.ok(await until(() => last));
    await post('/api/raid/extracts', { id: last.id, rows: [R('Crossroads', { red }), R('Dorms V-Ex', { number: 2 })] });
    assert.deepEqual((await see()).extracts.rows.map(r => r.red), [red, false]);
  }
  helper.emit('list', false);
  await post('/api/raid/extracts', { clear: true });
  assert.equal((await see()).extracts.rows, null);
  server.raidExtracts.set({ at: 1, rows: [R('Crossroads')] });
  await post('/api/settings', { extractList: false });
  assert.ok(await until(async () => (await see()).extracts.watch.status === 'off'));
  assert.equal((await see()).extracts.rows.length, 1, 'turning it off keeps what was read');
  await post('/api/settings', { extractList: true });
  assert.ok(await until(async () => (await see()).extracts.watch.status === 'on'));
  game.over(Date.now(), 'bigmap', 'LIST01');
  assert.ok(await until(async () => { const s = await see(); return s.extracts.watch.status === 'off' && !s.extracts.rows; }));
});

test('the helper only copies the screen: no key is read', () => {
  assert.match(HELPER_PS1, /WatchList/);
  for (const bad of ['GetAsyncKeyState', 'GetKeyState', 'GetKeyboardState', 'RegisterRawInput', 'SetWindowsHookEx']) assert.ok(!HELPER_PS1.includes(bad), bad);
});
});
