'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough, Writable } = require('stream');
const { parseHotkey, CaptureStore, WindowsHelper, Capturer, HELPER_PS1 } = require('../lib/capture');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a00000000049454e44ae426082', 'hex');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Acts like the PowerShell helper: same line protocol, writes a real PNG.
function fakeSpawn(record = {}) {
  return (cmd, args) => {
    record.cmd = cmd; record.args = args;
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    const say = line => proc.stdout.write(line + '\r\n');
    let buf = '';
    proc.stdin = new Writable({
      write(chunk, enc, cb) {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const [kind, a, b, c] = buf.slice(0, i).split('\t');
          buf = buf.slice(i + 1);
          if (kind === 'CAPTURE') { fs.writeFileSync(b, PNG); record.sound = c; say(`CAPTURED\t${a === 'game' ? 'game' : 'primary'}\t2560x1440`); }
          else if (kind === 'HOTKEY') { record.hotkey = [Number(a), Number(b)]; say(Number(b) === 0x7b ? 'HOTKEY_FAIL' : 'HOTKEY_OK'); }
          else if (kind === 'NOHOTKEY') { record.hotkey = null; say('NOHOTKEY_OK'); }
          else if (kind === 'QUIT') { setImmediate(() => proc.emit('exit', 0)); }
        }
        cb();
      },
    });
    proc.kill = () => proc.emit('exit', 1);
    proc.press = () => say('PRESSED');
    record.proc = proc;
    setImmediate(() => say('READY\t2560x1440*,1920x1080'));
    return proc;
  };
}

test('hotkeys: readable combinations, and keys that would break the game are refused', () => {
  assert.deepStrictEqual(parseHotkey('Ctrl+Shift+F9'), { mods: 6, vk: 0x78, label: 'Ctrl+Shift+F9' });
  assert.deepStrictEqual(parseHotkey('shift + ctrl + f9'), { mods: 6, vk: 0x78, label: 'Ctrl+Shift+F9' });
  assert.deepStrictEqual(parseHotkey('F10'), { mods: 0, vk: 0x79, label: 'F10' });
  assert.deepStrictEqual(parseHotkey('Alt+Q'), { mods: 1, vk: 0x51, label: 'Alt+Q' });
  assert.deepStrictEqual(parseHotkey('Ctrl+Num5'), { mods: 2, vk: 0x65, label: 'Ctrl+Num5' });
  assert.strictEqual(parseHotkey('Insert').vk, 0x2d);
  assert.strictEqual(parseHotkey(''), null);
  assert.throws(() => parseHotkey('Q'), /on its own/);
  assert.throws(() => parseHotkey('Shift+Q'), /on its own/);
  assert.throws(() => parseHotkey('PrtSc'), /game's own screenshot key/);
  assert.throws(() => parseHotkey('Hyper+F9'), /isn't a key I can combine/);
  assert.throws(() => parseHotkey('Ctrl+Banana'), /don't know the key/);
});

test('helper script: desktop capture and a normal hotkey, nothing that touches the game', () => {
  assert.match(HELPER_PS1, /CopyFromScreen/);
  assert.match(HELPER_PS1, /RegisterHotKey/);
  assert.match(HELPER_PS1, /"READY`t"/); // PowerShell tab escape survived
  assert.doesNotMatch(HELPER_PS1, /\{\{BT\}\}/);
  for (const bad of ['OpenProcess', 'ReadProcessMemory', 'WriteProcessMemory', 'SetWindowsHookEx', 'SendInput', 'keybd_event', 'CreateRemoteThread', 'PrintWindow']) {
    assert.ok(!HELPER_PS1.includes(bad), `script must not use ${bad}`);
  }
});

test('temp folder: leftovers from a closed app are deleted on start, other files are left alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  fs.writeFileSync(path.join(dir, 'cap-1765700000000-1.png'), PNG);
  fs.writeFileSync(path.join(dir, 'cap-1765700000000-2.png.tmp'), 'x');
  fs.writeFileSync(path.join(dir, 'keep-me.txt'), 'x');
  const store = new CaptureStore(dir);
  assert.strictEqual(store.wipedOnStart, 2);
  assert.deepStrictEqual(fs.readdirSync(dir), ['keep-me.txt']);
  assert.strictEqual(store.file('../keep-me.txt'), null);
  assert.strictEqual(store.file('cap-1-1.png'), null);
  const { id, file } = store.newPath();
  fs.writeFileSync(file, PNG);
  assert.strictEqual(store.file(id), file);
  assert.deepStrictEqual(store.list().map(x => x.id), [id]);
  assert.deepStrictEqual(store.clear(), { removed: 1 });
  assert.deepStrictEqual(store.list(), []);
});

test('Windows helper: starts PowerShell once, captures, and reports hotkey presses', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const rec = {};
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const out = path.join(dir, 'cap-1765700000000-1.png');
  const [a, b] = await Promise.all([helper.capture('game', out), helper.capture('game', out + '2')]);
  assert.deepStrictEqual(a, { picked: 'game', size: '2560x1440' });
  assert.strictEqual(b.picked, 'game');
  assert.strictEqual(rec.cmd, 'powershell.exe');
  assert.ok(rec.args.includes('-File'));
  const script = fs.readFileSync(path.join(dir, 'capture-helper.ps1'), 'utf8');
  assert.match(script, /\r\n/); // Windows line endings
  assert.strictEqual(helper.screens, '2560x1440*,1920x1080');
  assert.strictEqual(await helper.setHotkey(parseHotkey('Ctrl+F9')), true);
  assert.deepStrictEqual(rec.hotkey, [2, 0x78]);
  let pressed = 0;
  helper.on('pressed', () => pressed++);
  rec.proc.press();
  await sleep(20);
  assert.strictEqual(pressed, 1);
  helper.stop();
});

async function startApp(t, { helper }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-'));
  const settings = new Settings(path.join(root, 'data'));
  const progress = new Progress(settings.dir);
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch({}), log: { warn() {} } });
  const store = new CaptureStore(path.join(settings.dir, 'temp-captures'));
  const capturer = new Capturer({ store, helper, log: { warn() {} } });
  const server = createApp({ settings, progress, td, log: { warn() {} }, startWatchers: false, capturer });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.stopAll(); server.close(); });
  return { base, store, settings, capturer };
}

test('server: screenshot button, hotkey, list, file and delete after save', async t => {
  const rec = {};
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const { base, store } = await startApp(t, { helper });
  const post = async (p, body) => { const r = await fetch(base + p, { method: 'POST', body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json() }; };

  // Live events, as the app window sees them
  const events = [];
  const ctrl = new AbortController();
  t.after(() => ctrl.abort());
  fetch(base + '/api/events', { signal: ctrl.signal }).then(async r => {
    const dec = new TextDecoder();
    for await (const chunk of r.body) events.push(dec.decode(chunk));
  }).catch(() => {});

  const shot = await post('/api/capture');
  assert.strictEqual(shot.status, 200);
  assert.match(shot.body.id, /^cap-\d{13}-\d+\.png$/);
  assert.strictEqual(shot.body.source, 'button');
  const file = await fetch(`${base}/api/captures/file?id=${shot.body.id}`);
  assert.strictEqual(file.headers.get('content-type'), 'image/png');
  assert.deepStrictEqual(Buffer.from(await file.arrayBuffer()), PNG);
  assert.strictEqual((await fetch(`${base}/api/captures/file?id=..%2Fsettings.json`)).status, 400);

  // Turn on the hotkey, then press it
  const set = await post('/api/settings', { captureHotkey: 'ctrl+shift+f9' });
  assert.deepStrictEqual(set.body.hotkey, { label: 'Ctrl+Shift+F9', status: 'on', error: null });
  assert.deepStrictEqual(rec.hotkey, [6, 0x78]);
  rec.proc.press();
  await sleep(100);
  assert.strictEqual(rec.sound, 'sound');
  const list = await (await fetch(base + '/api/captures')).json();
  assert.strictEqual(list.items.length, 2);
  assert.strictEqual(list.hotkey.status, 'on');
  assert.ok(events.join('').includes('event: capture'), 'the window hears about the hotkey picture');
  assert.ok(events.join('').includes('"source":"hotkey"'));

  // A key another program holds, and a key that isn't allowed
  const taken = await post('/api/settings', { captureHotkey: 'F12' });
  assert.strictEqual(taken.body.hotkey.status, 'taken');
  const bad = await post('/api/settings', { captureHotkey: 'Q' });
  assert.strictEqual(bad.body.hotkey.status, 'invalid');
  const off = await post('/api/settings', { captureHotkey: '' });
  assert.strictEqual(off.body.hotkey.status, 'off');
  assert.strictEqual(rec.hotkey, null);

  // Saving or clearing the list deletes the pictures
  const cleared = await post('/api/captures/clear');
  assert.deepStrictEqual(cleared.body, { removed: 2 });
  assert.deepStrictEqual(store.list(), []);
});

test('server: off Windows the button explains itself instead of failing', async t => {
  const { base } = await startApp(t, { helper: null });
  const r = await fetch(base + '/api/capture', { method: 'POST', body: '{}' });
  assert.strictEqual(r.status, 400);
  assert.match((await r.json()).error, /Windows only/);
  const list = await (await fetch(base + '/api/captures')).json();
  assert.strictEqual(list.supported, false);
});
