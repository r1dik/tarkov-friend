'use strict';
// The PMC level after a raid: when the app looks, whose level it is, and which readings count.
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { RaidLevel } = require('../lib/raidlevel');
const { Capturer, CaptureStore } = require('../lib/capture');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const { raidLevelNote, readEndPicture, hasEndTitle, END_TITLE } = require('../public/raidlevel.js');
const { readPng } = require('./helpers/png');
const { HELPER_PS1 } = require('../lib/capture');
const fx = require('./fixtures/graphql');
const { FakeGame } = require('./helpers/raid');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(20); } return false; }

class FakeHelper extends EventEmitter {
  constructor() { super(); this.watches = []; this.shots = 0; }
  async watchList(ms) { return { status: ms ? 'on' : 'off', looks: 0, cost: 0 }; }
  async watchEnd(ms) { this.watches.push(ms); return { status: ms ? 'on' : 'off', looks: 5, cost: 1 }; }
  async capture(which, file) { this.shots++; fs.writeFileSync(file, 'x'); return { picked: which, size: '10x10' }; }
  stop() {}
}
function make(t, levels = {}, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-lv-'))) {
  const helper = new FakeHelper(), store = new CaptureStore(path.join(dir, 'caps')), log = { warn() {} };
  const capturer = new Capturer({ store, helper, platform: 'win32', log });
  const w = { dir, helper, store, on: true, levels: { regular: 1, pve: 1, 'pvp-season': 1, ...levels }, said: [], taken: [] };
  capturer.on('captured', i => w.taken.push(i));
  w.x = new RaidLevel({ dir, capturer, log, enabled: () => w.on, level: m => w.levels[m], save: (m, n) => { w.levels[m] = n; }, say: (s, k) => w.said.push([k, s]), times: { settle: 2, again: 2, slow: 4, read: 150 } });
  // One raid whose end screen says these numbers, one picture each.
  w.raid = async (key, reads, { mode = 'regular', scav = false, sure = false } = {}) => {
    w.x.raidStarts({ key, mode, scav }); w.x.raidLive(); w.x.raidOver();
    helper.emit('endscreen', true);
    for (const level of reads) {
      const n = w.seen || 0;
      if (!await until(() => w.taken.length > n, 400)) break;
      w.seen = w.taken.length;
      w.x.read({ id: w.taken.at(-1).id, level, sure });
    }
    helper.emit('endscreen', false);
    await sleep(10);
    w.seen = w.taken.length;
    return w.levels[mode];
  };
  t.after(() => w.x.stop());
  return w;
}

// ---- pictures: the top quarter of the user's two end-of-raid screens (Dec 28 2026) at 1440 lines, and the game's digits.
const shot = name => readPng(path.join(__dirname, 'fixtures', name));
const FIRST = shot('end-first.png'), EXPERIENCE = shot('end-experience.png'), DIGITS = shot('end-digits.png');
const blank = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255).map((v, i) => (i % 4 === 3 ? 255 : 8)) });
// Copies a part of one picture into another, any size.
function put(to, from, [sx, sy, sw, sh], [dx, dy, dw, dh]) {
  for (let y = 0; y < Math.round(dh); y++) for (let x = 0; x < Math.round(dw); x++) {
    const fx = Math.min(from.width - 1.001, Math.max(0, sx + (x + 0.5) * sw / dw - 0.5)), fy = Math.min(from.height - 1.001, Math.max(0, sy + (y + 0.5) * sh / dh - 0.5));
    const xa = Math.floor(fx), ya = Math.floor(fy), px = Math.round(dx) + x, py = Math.round(dy) + y;
    if (px < 0 || py < 0 || px >= to.width || py >= to.height) continue;
    for (let c = 0; c < 3; c++) {
      const at = (X, Y) => from.data[(Y * from.width + X) * 4 + c], u = fx - xa, v = fy - ya;
      to.data[(py * to.width + px) * 4 + c] = (at(xa, ya) * (1 - u) + at(xa + 1, ya) * u) * (1 - v) + (at(xa, ya + 1) * (1 - u) + at(xa + 1, ya + 1) * u) * v;
    }
  }
  return to;
}
const resize = (p, width, height) => put(blank(width, height), p, [0, 0, p.width, p.height], [0, 0, width, height]);
// Writes a level over the one on a 2560x360 picture, its first digit where his has it.
const WIDE = [65, 43, 64, 62, 70, 62, 65, 64, 65, 65];
function write(p, x, top, n) {
  const k = 1440 / 2160;
  for (let y = Math.round(top * k) - 4; y < (top + 95) * k + 4; y++) for (let X = Math.round(x * k) - 3; X < (x + 150) * k; X++) for (let c = 0; c < 3; c++) p.data[(y * p.width + X) * 4 + c] = 10;
  for (const d of String(n)) { put(p, DIGITS, [Number(d) * 80, 0, WIDE[d], 95], [x * k, top * k, WIDE[d] * k, 95 * k]); x += WIDE[d] + 10; }
  return p;
}
const copy = p => ({ ...p, data: Uint8ClampedArray.from(p.data) });

describe('raid level', { concurrency: true }, () => {
test('reads both of his screens, at any size and on a wider monitor', () => {
  for (const [p, sure] of [[FIRST, false], [EXPERIENCE, true]]) {
    for (const h of [270, 300, 360, 400, 540]) assert.deepEqual(readEndPicture(resize(p, Math.round(p.width * h / 360), h)), { level: 16, sure }, `${h * 4} lines`);
    // 21:9: the same in the middle, and the bar's ends either there too or out at the sides.
    assert.deepEqual(readEndPicture(put(blank(3440, 360), p, [0, 0, 2560, 360], [440, 0, 2560, 360])), { level: 16, sure });
  }
  const far = put(put(put(blank(3440, 360), EXPERIENCE, [600, 0, 1360, 100], [1040, 0, 1360, 100]), EXPERIENCE, [0, 100, 700, 260], [0, 100, 700, 260]), EXPERIENCE, [1860, 100, 700, 260], [2740, 100, 700, 260]);
  assert.deepEqual(readEndPicture(far), { level: 16, sure: true });
});

test('reads every level from 1 to 79 on both screens', () => {
  for (let n = 1; n <= 79; n++) {
    const a = write(copy(FIRST), 1558, 300, n), b = write(write(copy(EXPERIENCE), 492, 397, n), 3310, 397, n + 1);
    for (const h of [360, 270]) {
      assert.deepEqual(readEndPicture(h === 360 ? a : resize(a, 1920, 270)), { level: n, sure: false }, `first screen, ${n}, ${h * 4} lines`);
      assert.deepEqual(readEndPicture(h === 360 ? b : resize(b, 1920, 270)), { level: n, sure: true }, `experience, ${n}, ${h * 4} lines`);
    }
  }
});

test('the next level is never taken for his, and nothing is read elsewhere', () => {
  const none = { level: null, sure: false }, gone = (p, x) => { for (let y = 110; y < 360; y++) for (let X = x; X < x + 700; X++) for (let c = 0; c < 3; c++) p.data[(y * p.width + X) * 4 + c] = 10; return p; };
  assert.deepEqual(readEndPicture(gone(copy(EXPERIENCE), 0)), none, 'only the 17 is there yet');
  assert.deepEqual(readEndPicture(write(copy(EXPERIENCE), 492, 397, 15)), none, '15 and 17');
  assert.deepEqual(readEndPicture(gone(copy(FIRST), 700)), none, 'the title alone, as on the kill list');
  // The game's other pictures, cut to their top quarter: no title there.
  for (const f of ['loot-tooltip-4k.png', 'tasks-list-4k.png', 'hideout-bar-4k.png', 'extract-list-red.png']) { const p = shot(f); assert.equal(hasEndTitle(p), false, f); assert.deepEqual(readEndPicture(p), none, f); }
  for (const v of [0, 255]) assert.equal(hasEndTitle({ width: 2560, height: 360, data: new Uint8ClampedArray(2560 * 360 * 4).fill(v) }), false, 'black, or snow');
  assert.ok(HELPER_PS1.includes(`EndTitle = "${END_TITLE}"`), 'the helper looks for the same title');
});

test('looks from the raid until a while after it, never on a Scav raid or with the setting off', async t => {
  const w = make(t), { x, helper } = w, last = () => helper.watches.at(-1);
  await x.update();
  assert.deepEqual(helper.watches, []);
  x.raidStarts({ key: 'A', mode: 'regular', scav: false }); await x.update();
  assert.deepEqual(helper.watches, [], 'not while it loads');
  x.raidLive(); await x.update(); assert.equal(last(), 2000);
  x.raidOver(); await x.update(); assert.equal(last(), 400);
  w.on = false; await x.update(); assert.equal(last(), 0);
  w.on = true; await x.update(); assert.equal(last(), 400);
  x.raid.endedAt -= 16 * 60e3; await x.update(); assert.equal(last(), 0, 'long over');
  for (const scav of [true, null, false]) {
    x.raidStarts({ key: 'B', mode: 'regular', scav }); x.raidLive(); await x.update();
    assert.equal(last(), scav ? 0 : 2000);
  }
});

test('two pictures have to agree, and none is left behind', async t => {
  const w = make(t, { regular: 12 });
  assert.equal(await w.raid('A', [null, 13, null, 12, 14]), 12, 'no two the same');
  assert.equal(await w.raid('B', [13, null, 13]), 13);
  assert.match(w.said.at(-1).join(), /good,Your regular character is level 13 now \(it was 12\)/);
  await sleep(30);
  assert.deepEqual(w.store.list(), []);
  assert.equal(await w.raid('C', [13, 13, 14, 14, 15, 15]), 15, 'the bar fills up while he watches');
  assert.equal(w.x.view().levels.regular.from, 13, 'undo goes back to before the raid');
  assert.equal(await w.raid('S', [16, 16], { scav: true }), 15, 'his Scav');
  assert.equal(await w.raid('D', [16], { sure: true }), 16, 'one picture with both levels on it');
  assert.equal(await w.raid('E', [17, 17, null, 16, 16]), 17, 'the bar starts again at the old level');
  assert.equal(w.x.view().levels.regular.pending, null);
});

test('a number that does not fit waits for the next raid or for him', async t => {
  const w = make(t, { regular: 24 });
  assert.equal(await w.raid('A', [2, 2, 2]), 24, 'lower');
  assert.equal(w.said.length, 1);
  assert.match(w.said[0][1], /seems to say level 2, but your regular character is at 24/);
  assert.equal(w.x.view().levels.regular.pending.level, 2);
  assert.equal(await w.raid('B', [25, 25]), 25, 'the old one still holds');
  assert.equal(w.x.view().levels.regular.pending, null);
  assert.equal(await w.raid('C', [3, 3]), 25);
  assert.equal(await w.raid('C', [3, 3]), 25, 'the same raid is not a second one');
  assert.equal(await w.raid('D', [4, 4]), 4, 'after a wipe: the next raid agrees');
  assert.equal(await w.raid('E', [44, 44]), 4, 'far higher');
  assert.equal(await w.raid('F', [4, 4]), 4);
  assert.equal(w.x.view().levels.regular.pending, null, 'back to normal');
  assert.equal(await w.raid('G', [30], { sure: true }), 4, 'odd, and seen only once');
  assert.equal(await w.raid('G2', [30, 30], { sure: true }), 30, 'the next level on the same screen says so too');
  await w.raid('H', [50, 50]);
  assert.ok(w.x.use('regular'));
  assert.deepEqual([w.levels.regular, w.x.use('regular')], [50, false]);
  assert.ok(w.x.undo('regular'));
  assert.deepEqual([w.levels.regular, w.x.undo('regular')], [30, false]);
});

test('a level never set takes the first reading, each character has its own, and it is all kept', async t => {
  const w = make(t);
  assert.equal(await w.raid('A', [23, 23], { mode: 'pvp-season' }), 23);
  assert.deepEqual(w.levels, { regular: 1, pve: 1, 'pvp-season': 23 });
  await w.raid('B', [9, 9], { mode: null });
  assert.match(w.said.at(-1)[1], /can't tell which character/);
  assert.deepEqual(w.levels, { regular: 1, pve: 1, 'pvp-season': 23 });
  w.x.typed('pve'); // he set it to 1 himself
  assert.equal(await w.raid('C', [40, 40], { mode: 'pve' }), 1);
  const again = make(t, { 'pvp-season': 23 }, w.dir);
  assert.equal(again.x.view().levels.pve.pending.level, 40);
  assert.equal(await again.raid('D', [40, 40], { mode: 'pve' }), 40);
  again.levels['pvp-season'] = 1; again.x.typed('pvp-season', { fresh: true });
  assert.equal(await again.raid('E', [5, 5], { mode: 'pvp-season' }), 5, 'started fresh');
});

test('only an answer to its own picture counts', async t => {
  const w = make(t, { regular: 5 });
  w.x.raidStarts({ key: 'A', mode: 'regular', scav: false }); w.x.raidLive(); w.x.raidOver();
  w.helper.emit('endscreen', true);
  assert.ok(await until(() => w.taken.length));
  assert.equal(w.x.read({ id: 'cap-1-1.bmp', level: 6 }), false);
  for (const level of ['6', 0, 80, 6.5, null]) assert.equal(w.x.read({ id: w.taken.at(-1).id, level }), false);
  assert.ok(await until(() => w.helper.shots >= 6), 'it goes on while the screens are up');
  w.helper.emit('endscreen', false);
  await sleep(30);
  const n = w.helper.shots;
  await sleep(50);
  assert.equal(w.helper.shots, n, 'and stops with them');
});

test('what Settings says', () => {
  assert.equal(raidLevelNote(undefined, 5), null);
  assert.equal(raidLevelNote({ level: 14, from: 12, at: 1 }, 20), null, 'he typed another since');
  assert.equal(raidLevelNote({ level: 14, from: 12, at: 1 }, 14).button.act, 'undo');
  assert.equal(raidLevelNote({ level: 14, from: 12, at: 1, pending: { level: 41, at: 1 } }, 14).button.text, 'Use 41');
});

test('through the app: the log says whose raid it was', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-lvapp-')), game = new FakeGame(root).launch(Date.now(), 'PvpSeason'), data = path.join(root, 'data');
  const settings = new Settings(data); settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
  assert.equal(settings.get('raidLevel'), true);
  const helper = new FakeHelper(), log = { warn() {} }, capturer = new Capturer({ store: new CaptureStore(path.join(data, 'caps')), helper, platform: 'win32', log });
  const server = createApp({ settings, progress: new Progress(data), td: new TarkovDev({ cacheDir: path.join(data, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log }), capturer, log });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`, boot = async () => (await fetch(`${base}/api/bootstrap`)).json();
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  let last = null;
  capturer.on('captured', i => { last = i; });
  const watching = on => until(async () => (await boot()).state.raidLevel.watch.status === (on ? 'on' : 'off'));
  const readAs = async level => { for (let i = 0; i < 2; i++) { last = null; if (!i) helper.emit('endscreen', true); assert.ok(await until(() => last)); assert.equal(last.purpose, 'raid-level'); await post('/api/raid/level', { id: last.id, level }); } helper.emit('endscreen', false); };
  await until(async () => (await boot()).state.logs.status === 'watching');
  game.menu(Date.now()).loading(Date.now(), 'bigmap', 'LEVEL1').started(Date.now());
  assert.ok(await watching(true));
  game.over(Date.now(), 'bigmap', 'LEVEL1');
  assert.ok(await until(() => helper.watches.at(-1) === 400));
  await readAs(17);
  let b = await boot();
  assert.deepEqual([b.settings.profiles['pvp-season'].playerLevel, b.settings.profiles.regular.playerLevel], [17, 1]);
  assert.ok(!JSON.stringify(b.state).includes('"abc"'), 'no profile number reaches the page');
  assert.equal((await post('/api/raid/level', { mode: 'pvp-season', undo: true })).settings.profiles['pvp-season'].playerLevel, 1);
  await post('/api/settings', { profiles: { 'pvp-season': { playerLevel: 16 } } });
  assert.deepEqual((await boot()).state.raidLevel.levels['pvp-season'].pending, null);
  // His Scav's raid: another profile number than the menu's.
  game.loading(Date.now(), 'bigmap', 'LEVEL2', { profile: 'scav1' }).started(Date.now());
  assert.ok(await watching(false));
  assert.equal((await boot()).state.raid.live, true);
  // His PMC again, back in the menu with no "match over" line.
  game.menu(Date.now()).loading(Date.now(), 'bigmap', 'LEVEL3').started(Date.now());
  assert.ok(await watching(true));
  game.menu(Date.now());
  assert.ok(await until(() => helper.watches.at(-1) === 400));
  await readAs(18);
  assert.equal((await boot()).settings.profiles['pvp-season'].playerLevel, 18);
  await post('/api/settings', { raidLevel: false });
  assert.ok(await watching(false));
});
});
