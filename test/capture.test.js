'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough, Writable } = require('stream');
const { nextLook, parseHotkey, CaptureStore, WindowsHelper, Capturer, HELPER_PS1 } = require('../lib/capture');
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
          const [kind, a, b, c, d, e] = buf.slice(0, i).split('\t');
          buf = buf.slice(i + 1);
          if (kind === 'CAPTURE' && a === 'cursor') record.rest = d;
          if (kind === 'CAPTURE' && d && record.moved) say('CAPTURED\tmoved');
          else if (kind === 'CAPTURE' && a === 'cursor') { fs.writeFileSync(b, PNG); record.which = a; say('CAPTURED\tcursor\t1176x672\t588,336\t1300,700\t2560x1440'); }
          else if (kind === 'CAPTURE') { fs.writeFileSync(b, PNG); record.which = a; record.sound = c; say(`CAPTURED\t${a === 'game' ? 'game' : 'primary'}\t2560x1440`); }
          else if (kind === 'HOTKEYS') {
            record.hotkeys = {}; record.hotkey = null;
            const res = a.split(',').map(part => {
              const [id, mods, vk] = part.split(':').map(Number);
              const ok = vk !== 0x7b;
              if (ok) { record.hotkeys[id] = [mods, vk]; if (id === 1) record.hotkey = [mods, vk]; }
              return `${id}:${ok ? 'ok' : 'fail'}`;
            });
            say(`HOTKEYS\t${res.join(',')}`);
          }
          else if (kind === 'POPUP') { record.popup = [Number(a), Number(b), Buffer.from(c, 'base64').toString('utf8')]; record.popupRaw = c; record.popupFrom = e; say(record.popupOver ? `POPUP_OK\t77\t${record.popupOver}` : 'POPUP_OK\t77\tvisible\tdrawn\t77\trouble'); }
          else if (kind === 'HOVER') { record.hover = [Number(a), b]; say(`HOVER\t${Number(a) > 0 ? 'on' : 'off'}`); }
          else if (kind === 'NOHOTKEY') { record.hotkey = null; record.hotkeys = {}; say('NOHOTKEY_OK'); }
          else if (kind === 'QUIT') { setImmediate(() => proc.emit('exit', 0)); }
        }
        cb();
      },
    });
    proc.kill = () => proc.emit('exit', 1);
    proc.press = (id = 1) => say(`PRESSED\t${id}`);
    proc.rest = (x, y) => say(`RESTED\t${x},${y}`);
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
  assert.match(HELPER_PS1, /Cursor\.Position/);
  assert.match(HELPER_PS1, /ShowWithoutActivation/); // the price popup never takes focus from the game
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
  assert.deepStrictEqual(await helper.setHotkeys({ 1: parseHotkey('Ctrl+F9'), 2: parseHotkey('F12') }), { 1: true, 2: false });
  assert.deepStrictEqual(rec.hotkey, [2, 0x78]);
  const pressed = [];
  helper.on('pressed', id => pressed.push(id));
  rec.proc.press();
  rec.proc.press(3);
  await sleep(20);
  assert.deepStrictEqual(pressed, [1, 3]);
  const cur = await helper.capture('cursor', out + '3');
  assert.deepStrictEqual(cur, { picked: 'cursor', size: '1176x672', cursor: { x: 588, y: 336 }, screenCursor: { x: 1300, y: 700 }, screenSize: '2560x1440' });
  await helper.popup(1300, 700, 'Bitcoin\t₽ 300,000 a slot');
  assert.deepStrictEqual(rec.popup, [1300, 700, 'Bitcoin ₽ 300,000 a slot']);
  // The text goes over as plain ASCII (base64 of UTF-8), so the ₽ survives any console code page.
  assert.match(rec.popupRaw, /^[A-Za-z0-9+/=]+$/);
  assert.match(HELPER_PS1, /UTF8\.GetString\(\[Convert\]::FromBase64String\(\$p\[3\]\)\)/);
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

test('Capturer: three hotkeys, cursor capture for the loot check, and the popup', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const rec = {};
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const capturer = new Capturer({ store: new CaptureStore(path.join(dir, 'caps')), helper, log: { warn() {} } });
  await capturer.configure({ captureHotkey: 'Ctrl+F9', lootCheckHotkey: 'Ctrl+F1', lootScanHotkey: 'Ctrl+F9' });
  assert.strictEqual(capturer.hotkeys.capture.status, 'on');
  assert.strictEqual(capturer.hotkeys.lootCheck.status, 'on');
  assert.strictEqual(capturer.hotkeys.lootScan.status, 'taken', 'the same keys twice: the second is refused');
  assert.deepStrictEqual(rec.hotkeys, { 1: [2, 0x78], 2: [2, 0x70] });
  await capturer.configure({ lootCheckHotkey: 'F12' });
  assert.strictEqual(capturer.hotkeys.lootCheck.status, 'taken', 'another program has it');
  assert.strictEqual(capturer.hotkeys.capture.status, 'off');
  const got = [];
  capturer.on('captured', it => got.push(it));
  rec.proc.press(2);
  await sleep(30);
  assert.strictEqual(got[0].purpose, 'loot-check');
  assert.deepStrictEqual(got[0].cursor, { x: 588, y: 336 });
  assert.strictEqual(rec.which, 'cursor');
  rec.proc.press(3);
  await sleep(30);
  assert.strictEqual(got[1].purpose, 'loot-scan');
  assert.strictEqual(rec.which, 'game');
  await capturer.popup(10, 20, 'Hi');
  assert.deepStrictEqual(rec.popup, [10, 20, 'Hi']);
  await capturer.configure({});
  assert.deepStrictEqual(rec.hotkeys, {});
  helper.stop();
});

test('Capturer: the optional hover check takes a cursor picture when the pointer rests, one rest after another', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const rec = {};
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const capturer = new Capturer({ store: new CaptureStore(path.join(dir, 'caps')), helper, log: { warn() {} } });
  const got = [];
  capturer.on('captured', it => got.push(it));
  assert.strictEqual((await capturer.configureHover(700)).status, 'on');
  assert.deepStrictEqual(rec.hover, [700, 'EscapeFromTarkov']);
  rec.proc.rest(1300, 700);
  await sleep(40);
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].purpose, 'loot-check');
  assert.strictEqual(got[0].source, 'hover');
  assert.deepStrictEqual([got[0].look, got[0].more], [1, true]);
  assert.strictEqual(rec.which, 'cursor');
  assert.strictEqual(rec.rest, '1300,700', 'the helper is told where the pointer rested');
  // A rest right after the first waits its turn; one in between that ended is never looked at.
  rec.proc.rest(1360, 700);
  await sleep(40);
  rec.proc.rest(1420, 700);
  await sleep(300);
  assert.strictEqual(got.length, 1, 'not two pictures right after each other');
  await sleep(500);
  assert.strictEqual(got.length, 2);
  assert.strictEqual(rec.rest, '1420,700');
  assert.strictEqual((await capturer.configureHover(0)).status, 'off');
  assert.deepStrictEqual(rec.hover, [0, 'EscapeFromTarkov']);
  capturer.lastHoverAt = 0;
  rec.proc.rest(1300, 700);
  await sleep(40);
  assert.strictEqual(got.length, 2, 'off means no pictures');
  helper.stop();
});
test('Capturer: a rest whose name is not up yet is looked at again, as long as the pointer stays', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const rec = {};
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const capturer = new Capturer({ store: new CaptureStore(path.join(dir, 'caps')), helper, log: { warn() {} } });
  const got = [];
  capturer.on('captured', it => got.push(it));
  await capturer.configureHover(400);
  rec.proc.rest(1300, 700);
  await sleep(40);
  assert.deepStrictEqual([got.length, got[0].look, got[0].more], [1, 1, true]);
  assert.strictEqual(capturer.lookAgain(got[0].rest, 1), true);
  assert.strictEqual(capturer.lookAgain(got[0].rest, 1), false, 'a phone asking about the same picture adds none');
  await sleep(150);
  assert.strictEqual(got.length, 1, 'not before its time');
  await sleep(200);
  assert.deepStrictEqual([got.length, got[1].rest, got[1].look], [2, got[0].rest, 2]);
  assert.ok(got[1].rested >= 690 && got[1].rested < 900, `at about 0.7 s: ${got[1].rested}`);
  // The pointer has moved on: the helper takes no picture, and nothing more comes.
  rec.moved = true;
  assert.strictEqual(capturer.lookAgain(got[1].rest, 2), true);
  await sleep(400);
  assert.strictEqual(got.length, 2);
  rec.moved = false;
  // Asking about a rest that has ended does nothing.
  rec.proc.rest(1500, 700);
  await sleep(40);
  assert.strictEqual(capturer.lookAgain(got[0].rest, 2), false);
  helper.stop();
});
test('looks at a rest: 0.7, 1 and 1.4 s, fewer for the slower settings, and it always ends', () => {
  const looks = ms => { const out = [ms]; for (let t = ms; (t = nextLook(ms, t)) != null;) out.push(t); return out; };
  assert.deepStrictEqual(looks(400), [400, 700, 1000, 1400]);
  assert.deepStrictEqual(looks(700), [700, 1000, 1400]);
  assert.deepStrictEqual(looks(1000), [1000, 1400]);
  assert.deepStrictEqual(looks(1500), [1500, 1900]);
  assert.strictEqual(nextLook(400, 1460), null);
  assert.strictEqual(nextLook(1500, 1950), null);
});
test('hover check: the Windows helper only reports rests over the game window, and never at its centre', () => {
  assert.match(HELPER_PS1, /GetForegroundWindow\(\) != game/);
  assert.match(HELPER_PS1, /r\.Left \+ r\.Right\) \/ 2/);
  assert.match(HELPER_PS1, /'HOVER'/);
  assert.doesNotMatch(HELPER_PS1, /SendInput|mouse_event|keybd_event|SetCursorPos|ReadProcessMemory|OpenProcess/);
});
test('the price popup: told where the mouse rested, and says when it was too late to show', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-cap-'));
  const rec = {};
  const helper = new WindowsHelper({ scriptDir: dir, spawnFn: fakeSpawn(rec), log: { warn() {} } });
  const { base, capturer } = await startApp(t, { helper });
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', body: JSON.stringify(body) })).json();
  await post('/api/settings', { lootPopup: true });
  const price = popupAt => post('/api/loot/value', { mode: 'regular', items: [{ id: fx.items[0].id, count: 1 }], popupAt });
  // The check key: the spot of the picture is the one that counts.
  const key = await price({ x: 1300, y: 700 });
  assert.strictEqual(key.popup, 'shown');
  assert.strictEqual(rec.popupFrom, undefined);
  // The check by itself: the spot where the rest began, a few pixels from the picture's.
  await capturer.configureHover(400);
  rec.proc.rest(1297, 702);
  await sleep(60);
  const by = await price({ x: 1300, y: 700, rest: capturer.rest.id });
  assert.strictEqual(by.popup, 'shown');
  assert.strictEqual(rec.popupFrom, '1297,702');
  // The price came after the mouse had moved.
  for (const [over, said] of [['moved', /mouse had moved/], ['away', /another window/], ['closed', /inventory/]]) {
    rec.popupOver = over;
    assert.match((await price({ x: 1300, y: 700, rest: capturer.rest.id })).popup, said);
  }
});
test('the price popup goes when the mouse moves, by asking Windows where the pointer is and nothing more', () => {
  assert.match(HELPER_PS1, /PopupSlack = 4;/);
  assert.match(HELPER_PS1, /popupUp\.ElapsedMilliseconds >= popupMs \|\| PopupOver\(popupAt, popupOver, popupPointer\) != null/);
  assert.match(HELPER_PS1, /0x8 \| 0x20 \| 0x80 \| 0x08000000/); // on top, clicks go through, never active
  assert.ok(HELPER_PS1.lastIndexOf('HidePopup()') < HELPER_PS1.lastIndexOf('StopHotkey()'), 'on closing, the note goes first');
  assert.doesNotMatch(HELPER_PS1, /GetAsyncKeyState|GetRawInputData|WH_MOUSE/);
});
