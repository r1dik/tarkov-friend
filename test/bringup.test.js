'use strict';
// A screenshot in a raid brings the app's window up and tells the pages to show him: when it does, and when not.
const { describe, it: test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const { WindowsHelper, HELPER_PS1 } = require('../lib/capture');
const { EventEmitter } = require('events');
const { BringUp } = require('../lib/bringup');
const fx = require('./fixtures/graphql');
const { FakeGame } = require('./helpers/raid');

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(40); } return false; }

// The app on a made-up game, with a stand-in for the Windows side that counts how often the window was asked up.
async function world(t, { logs = true, before = () => {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-up-')), game = new FakeGame(root), data = path.join(root, 'data');
  before(game);
  const settings = new Settings(data);
  settings.update({ logsPath: logs ? game.logs : path.join(root, 'none'), screenshotsPath: game.shots });
  const td = new TarkovDev({ cacheDir: path.join(data, 'cache'), fetchImpl: fx.makeFetch({ calls: [] }), log: { warn() {} } });
  const raised = [], warmed = [];
  const capturer = Object.assign(new EventEmitter(), { supported: true, answer: 'up', configure: async () => ({}), configureHover: async () => ({}), watchList: async () => ({ status: 'off' }), watchEnd: async () => ({ status: 'off' }), stop() {},
    warm() { warmed.push(1); }, async raise() { raised.push(Date.now()); return this.answer; } });
  const server = createApp({ settings, progress: new Progress(data), td, capturer, log: { warn() {} } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.stopAll(); server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`, shots = [];
  const events = await fetch(`${base}/api/events`);
  (async () => { let buf = ''; const d = new TextDecoder(); for await (const c of events.body) { buf += d.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const m = /^event: shot\ndata: (.*)$/m.exec(buf.slice(0, i)); if (m) shots.push(JSON.parse(m[1])); buf = buf.slice(i + 2); } } })().catch(() => {});
  const see = async () => (await (await fetch(`${base}/api/bootstrap`)).json()).state;
  return { game, server, settings, td, capturer, raised, warmed, shots, see, base };
}

describe('bring up', { concurrency: true }, () => {
  test('in a raid each screenshot brings the app up with his place; the hideout and the menu do not', async t => {
    const w = await world(t);
    w.game.launch();
    assert.ok(await until(async () => (await w.see()).logs.status === 'watching'));
    await sleep(1200);
    w.game.shot(Date.now(), [1, 1, 1]);
    assert.ok(await until(async () => (await w.see()).position?.x === 1));
    assert.deepStrictEqual([w.raised.length, w.shots.length], [0, 0], 'a picture before any raid');
    w.game.loading(Date.now(), 'bigmap', 'AAAAA1').started(Date.now());
    assert.ok(await until(async () => (await w.see()).raid?.live));
    assert.strictEqual(w.warmed.length, 1, 'the helper is started when the raid loads');
    const t0 = Date.now();
    w.game.shot(Date.now(), [10, 1, 20], 90);
    assert.ok(await until(() => w.raised.length === 1 && w.shots.length === 1));
    assert.ok(Date.now() - t0 < 1500, `up within a second or so (${Date.now() - t0} ms)`);
    assert.deepStrictEqual([w.shots[0].x, w.shots[0].z, w.shots[0].map, w.shots[0].zoom], [10, 20, 'customs', 8]);
    assert.strictEqual((await w.see()).shotZoom, 8);
    for (const v of [4, 'nonsense', null, '']) w.settings.update({ shotZoom: v });
    assert.ok(await until(async () => (await w.see()).bringUp === 'up'));
    await sleep(1100);
    w.capturer.answer = 'over-game';
    w.game.shot(Date.now(), [30, 1, 20]);
    assert.ok(await until(() => w.raised.length === 2 && w.shots.length === 2));
    assert.strictEqual(w.shots[1].zoom, 4, 'where the slider is');
    assert.ok(await until(async () => (await w.see()).bringUp === 'over-game'), 'Settings can say why it stayed behind');
    w.game.over(Date.now(), 'bigmap', 'AAAAA1');
    assert.ok(await until(async () => (await w.see()).raid.ended));
    await sleep(1100);
    w.game.shot(Date.now(), [-1, 1, -1]);
    await sleep(1200);
    assert.deepStrictEqual([w.raised.length, w.shots.length], [2, 2], 'a picture from the hideout after the raid');
  });

  test('off in Settings: the place still shows, the window and the pages stay as they are', async t => {
    const w = await world(t);
    w.settings.update({ shotBringsMap: false });
    w.game.launch();
    await sleep(1200);
    w.game.loading(Date.now(), 'bigmap', 'BBBBB1').started(Date.now());
    assert.ok(await until(async () => (await w.see()).raid?.live));
    w.game.shot(Date.now(), [10, 1, 20]);
    assert.ok(await until(async () => (await w.see()).position?.x === 10));
    assert.strictEqual((await w.see()).shotZoom, null, 'no slider on the map then');
    await sleep(300);
    assert.deepStrictEqual([w.raised.length, w.shots.length, w.warmed.length], [0, 0, 0]);
  });

  test('screenshots from before the app was opened never bring it up', async t => {
    const w = await world(t, { before: g => { g.launch(); g.loading(Date.now() - 60e3, 'bigmap', 'CCCCC1').started(Date.now() - 50e3); g.shot(Date.now() - 40e3, [10, 1, 20]); } });
    assert.ok(await until(async () => (await w.see()).position?.x === 10), 'his place is caught up');
    await sleep(900);
    assert.deepStrictEqual([w.raised.length, w.shots.length], [0, 0]);
    w.game.shot(Date.now(), [30, 1, 20]);
    assert.ok(await until(() => w.raised.length === 1 && w.shots.length === 1), 'the next one does');
  });

  test('the screenshot zoom: what was picked in Settings before carries over to the slider', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-zoom-')), open = v => { fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ shotZoom: v })); return new Settings(dir).get('shotZoom'); };
    assert.deepStrictEqual(['close', 'medium', 'wide', 'keep', 0, 17, 99, -3, 'x', null].map(open), [12, 8, 4, 0, 0, 17, 17, 0, 8, 8]);
    const { shotZoomMetres, shotZoomSpan, SHOT_ZOOM_MAX } = require('../public/shotzoom');
    assert.deepStrictEqual([12, 8, 4].map(v => Math.round(shotZoomMetres(v) / 10) * 10), [150, 300, 590]);
    for (const side of [40, 170, 575, 1500]) for (let v = 1; v < SHOT_ZOOM_MAX; v++) assert.ok(Math.abs(shotZoomSpan(v, side) / shotZoomSpan(v + 1, side) - 2 ** 0.25) < 1e-9);
  });

  test('without the game\'s logs a screenshot still brings it up', async t => {
    const w = await world(t, { logs: false });
    await sleep(700);
    w.game.shot(Date.now(), [10, 1, 20]);
    assert.ok(await until(() => w.raised.length === 1 && w.shots.length === 1));
    assert.strictEqual(w.shots[0].map, null);
  });

  test('one picture brings the window up once, and a failure is only noted', async () => {
    const shown = [], warned = [];
    let n = 0;
    const b = new BringUp({ capturer: { warm: async () => { throw new Error('no'); }, raise: async () => { n++; throw new Error('gone'); } }, enabled: () => true, show: p => shown.push(p.map), log: { warn: m => warned.push(m) } });
    b.warm();
    await b.shot('a.png', { x: 1, map: null });
    await b.shot('a.png', { x: 1, map: 'customs' });
    assert.deepStrictEqual([n, shown, b.view()], [1, [null, 'customs'], 'error']);
    assert.strictEqual(warned.length, 2);
  });

  test('the helper asks for the window without making it active, and touches only the app\'s', async () => {
    let sent = '', proc;
    const h = new WindowsHelper({ scriptDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-h-')), spawnFn: () => { proc = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stderr: Object.assign(new EventEmitter(), { setEncoding() {} }), stdin: { write: x => { sent += x; }, end() {} }, kill() {} }); setImmediate(() => proc.stdout.emit('data', 'READY\t1x1*\n')); return proc; } });
    const asked = h.raise('G'); assert.ok(await until(() => sent)); proc.stdout.emit('data', 'RAISE\tover-game\n');
    assert.strictEqual(await asked, 'over-game');
    assert.strictEqual(sent, 'RAISE\tG\n');
    for (const bad of ['SetForegroundWindow', 'BringWindowToTop', 'SetFocus', 'SwitchToThisWindow', 'AttachThreadInput', 'SetActiveWindow']) assert.ok(!HELPER_PS1.includes(bad), bad);
    const calls = HELPER_PS1.match(/\b(?:SetWindowPos|ShowWindow)\((\w+),/g).filter(c => !/IntPtr/.test(c));
    assert.ok(calls.length >= 4 && calls.every(c => /\(app,$/.test(c)), calls.join(' '));
  });
});
