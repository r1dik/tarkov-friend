'use strict';
// Starting the app while something already has its port.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { claimPort, listenerPid, endByForce, ask, HEADER } = require('../lib/instance');
const { createApp } = require('../server');
const { Settings } = require('../lib/settings');
const { Progress } = require('../lib/progress');
const { TarkovDev } = require('../lib/tarkovdev');
const fx = require('./fixtures/graphql');
const VERSION = require('../package.json').version;

const PAGE = '<html><title>Tarkov Friend</title></html>';
const listen = (srv, port = 0) => new Promise((ok, bad) => { srv.once('error', bad); srv.listen(port, '127.0.0.1', () => ok(srv.address().port)); });
const tryListen = port => new Promise(r => { const s = http.createServer(); s.once('error', r); s.listen(port, '127.0.0.1', () => s.close(() => r(null))); });
const close = s => new Promise(r => { s.close(r); s.closeAllConnections?.(); });
// A pretend running copy. asked: the POSTs it got.
function copy(version, answers = {}) {
  const asked = [];
  const srv = http.createServer((req, res) => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version }));
    if (req.url === '/') return res.end(PAGE);
    if (req.method === 'POST') asked.push([req.url, req.headers[HEADER]]);
    res.statusCode = answers[req.url] || 404; res.end('{}');
    if (req.url === '/api/quit' && res.statusCode === 200) setTimeout(() => close(srv), 50);
  });
  return { srv, asked };
}
const opts = { version: '1.2.0', tryListen, platform: 'win32', log: {}, sleep: () => new Promise(r => setTimeout(r, 20)) };

test('free port: listen', async () => {
  const s = http.createServer(), port = await listen(s); await close(s);
  assert.deepStrictEqual(await claimPort({ ...opts, port }), { action: 'listen', port });
});

test('the same or a newer version is running: it opens its window and this start leaves', async t => {
  for (const v of ['1.2.0', '1.3.0']) {
    const c = copy(v, { '/api/window': 200 }), port = await listen(c.srv);
    t.after(() => close(c.srv));
    assert.deepStrictEqual(await claimPort({ ...opts, port, endFn: () => assert.fail('must not end it') }), { action: 'leave', port, version: v });
    assert.deepStrictEqual(c.asked, [['/api/window', '1']]);
  }
});

test('an older version that knows how is asked to quit; one from before that is ended', async () => {
  let c = copy('1.1.0', { '/api/quit': 200 }), port = await listen(c.srv);
  assert.deepStrictEqual(await claimPort({ ...opts, port, endFn: () => assert.fail('must not force it') }), { action: 'listen', port });
  assert.deepStrictEqual(c.asked, [['/api/quit', '1']]);
  c = copy('0.44.0'); port = await listen(c.srv);
  const forced = [];
  assert.deepStrictEqual(await claimPort({ ...opts, port, endFn: async (p, o) => { forced.push([p, o.answered]); await close(c.srv); return true; } }), { action: 'listen', port });
  assert.deepStrictEqual(forced, [[port, true]]);
});

test('a copy that just closes says "not now" and frees the port: this one takes it', async () => {
  const c = copy('1.2.0', { '/api/window': 409 }), port = await listen(c.srv);
  setTimeout(() => close(c.srv), 80);
  assert.deepStrictEqual(await claimPort({ ...opts, port, endFn: () => assert.fail('must not end it') }), { action: 'listen', port });
});

test('a stuck copy is ended, another silent program is not', async () => {
  const socks = new Set();
  const stuck = net.createServer(s => { socks.add(s); s.on('error', () => {}); }), port = await listen(stuck);
  const drop = () => new Promise(r => { stuck.close(r); for (const s of socks) s.destroy(); });
  const quickAsk = (p, u, o) => ask(p, u, { ...o, timeoutMs: 100 });
  // Not Tarkov Friend: left alone, and the next port is taken.
  const r = await claimPort({ ...opts, port, askFn: quickAsk, endFn: async (p, o) => { assert.strictEqual(o.answered, false); return false; } });
  assert.strictEqual(r.action, 'listen'); assert.ok(r.port > port);
  assert.deepStrictEqual(await claimPort({ ...opts, port, askFn: quickAsk, endFn: async () => { await drop(); return true; } }), { action: 'listen', port });
});

test('another web server on the port is left alone', async t => {
  const other = http.createServer((req, res) => res.end('{"version":"2.0.0"}')), port = await listen(other);
  t.after(() => close(other));
  const r = await claimPort({ ...opts, port, endFn: () => assert.fail('must not end it') });
  assert.strictEqual(r.action, 'listen'); assert.ok(r.port > port);
});

test("ends only a program called TarkovFriend, found in netstat's table in any language", async () => {
  const table = '\r\nAktive Verbindungen\r\n\r\n  Proto  Lokale Adresse         Remoteadresse          Status           PID\r\n  TCP    127.0.0.1:7270         127.0.0.1:50111        HERGESTELLT     4242\r\n  TCP    127.0.0.1:72700        0.0.0.0:0              ABHÖREN         1\r\n  TCP    127.0.0.1:7270         0.0.0.0:0              ABHÖREN         4242\r\n';
  assert.strictEqual(listenerPid(table, 7270), 4242);
  assert.strictEqual(listenerPid(table, 7271), null);
  const tryEnd = async (name, answered) => {
    const ran = [];
    const ok = await endByForce(7270, { answered, runFn: async (cmd, args) => { ran.push([cmd, ...args].join(' ')); return cmd === 'netstat' ? table : cmd === 'tasklist' ? `"${name}","4242","Console","1","90,000 K"\r\n` : ''; } });
    assert.strictEqual(ran.includes('taskkill /PID 4242 /F'), ok);
    return ok;
  };
  assert.strictEqual(await tryEnd('TarkovFriend.exe', false), true);
  assert.strictEqual(await tryEnd('TarkovFriend (1).exe', false), true);
  assert.strictEqual(await tryEnd('EscapeFromTarkov.exe', true), false);
  assert.strictEqual(await tryEnd('node.exe', false), false);
  assert.strictEqual(await tryEnd('node.exe', true), true); // started with start.bat
});

test('the real server: pages, a second start, and quitting', async t => {
  const settings = new Settings(fs.mkdtempSync(path.join(os.tmpdir(), 'tf-')));
  const td = new TarkovDev({ cacheDir: path.join(settings.dir, 'cache'), fetchImpl: fx.makeFetch(), log: { warn() {} } });
  let quits = 0, windows = 0;
  const server = createApp({ settings, progress: new Progress(settings.dir), td, startWatchers: false, log: { warn() {} }, quit: () => quits++, openWindow: () => windows++, pageTimes: { closedMs: 1500 } });
  const port = await listen(server), base = `http://127.0.0.1:${port}`;
  t.after(() => { server.stopAll(); return close(server); });
  assert.deepStrictEqual(await claimPort({ ...opts, version: VERSION, port }), { action: 'leave', port, version: VERSION });
  assert.strictEqual(windows, 1);
  // Not from a web page, which can't send the header.
  for (const u of ['/api/quit', '/api/window']) assert.strictEqual((await fetch(base + u, { method: 'POST' })).status, 403);
  assert.strictEqual(quits, 0);
  // A page opens, connects, and says it closed.
  const id = 'ab'.repeat(12), q = `page=${id}&own=1`;
  await fetch(`${base}/api/page/open?${q}`, { method: 'POST' });
  const ctrl = new AbortController();
  const es = await fetch(`${base}/api/events?${q}`, { signal: ctrl.signal });
  const first = Buffer.from((await es.body.getReader().read()).value).toString();
  assert.match(first, /event: version\ndata: "\d+\.\d+\.\d+"/);
  assert.deepStrictEqual((await (await fetch(base + '/api/pages')).json()).pages, [{ expected: false, local: true, app: true, live: true, closed: false }]);
  await fetch(`${base}/api/page/close?${q}`, { method: 'POST' });
  ctrl.abort();
  for (let i = 0; i < 60 && !quits; i++) await new Promise(r => setTimeout(r, 100));
  assert.strictEqual(quits, 1);
  assert.strictEqual((await ask(port, '/api/window', { method: 'POST' })).status, 409); // on its way out
});

test('stopping the Windows helper twice writes to it once', async () => {
  const { WindowsHelper } = require('../lib/capture');
  const { EventEmitter } = require('events');
  const { PassThrough } = require('stream');
  const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill() {} });
  let sent = ''; proc.stdin.on('data', d => { sent += d; });
  const h = new WindowsHelper({ scriptDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-')), spawnFn: () => proc });
  const ready = h.start(); proc.stdout.write('READY\t1x1*\n'); await ready;
  const asked = h.appWindow(); await new Promise(r => setTimeout(r, 20)); proc.stdout.write('APPWINDOW\topen\n');
  assert.strictEqual(await asked, true);
  h.stop(); h.stop();
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(sent, 'APPWINDOW\nQUIT\n');
});
