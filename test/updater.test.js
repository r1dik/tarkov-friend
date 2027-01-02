'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Updater, isNewer, parseVersion, DOWNLOAD_PREFIX } = require('../lib/updater');

const NEW_EXE = Buffer.from('MZ pretend new TarkovFriend.exe '.repeat(4000));
const SHA = crypto.createHash('sha256').update(NEW_EXE).digest('hex');

function release(tag, { exeUrl = `${DOWNLOAD_PREFIX}${tag}/TarkovFriend.exe`, sumUrl = `${DOWNLOAD_PREFIX}${tag}/TarkovFriend.exe.sha256`, size = NEW_EXE.length } = {}) {
  return { tag_name: tag, html_url: `https://github.com/r1dik/tarkov-friend/releases/tag/${tag}`, body: 'notes',
    assets: [{ name: 'TarkovFriend.exe', browser_download_url: exeUrl, size }, { name: 'TarkovFriend.exe.sha256', browser_download_url: sumUrl, size: 64 }] };
}
function fakeFetch({ rel, exe = NEW_EXE, sum = `${SHA}  TarkovFriend.exe\n`, status = 200, calls = [] }) {
  return async (url, opts) => {
    calls.push({ url, ua: opts?.headers?.['User-Agent'] });
    if (url.includes('api.github.com')) return new Response(JSON.stringify(rel), { status, headers: { 'content-type': 'application/json' } });
    if (url.endsWith('.sha256')) return new Response(sum);
    if (url.endsWith('.exe')) return new Response(exe, { headers: { 'content-length': String(exe.length) } });
    return new Response('nope', { status: 404 });
  };
}

test('versions compare by number, not text', () => {
  assert.deepStrictEqual(parseVersion('v0.10.2'), [0, 10, 2]);
  assert.ok(isNewer('0.10.0', '0.9.9'));
  assert.ok(isNewer('v1.0.0', '0.3.0'));
  assert.ok(!isNewer('0.3.0', '0.3.0'));
  assert.ok(!isNewer('0.2.9', '0.3.0'));
  assert.ok(!isNewer('nightly', '0.3.0'));
});

test('check: finds a newer release on GitHub, ignores older ones and odd download links', async () => {
  const calls = [];
  let u = new Updater({ current: '0.3.0', fetchImpl: fakeFetch({ rel: release('v0.4.0'), calls }), platform: 'linux' });
  let s = await u.check();
  assert.strictEqual(s.available, true);
  assert.strictEqual(s.latest, '0.4.0');
  assert.strictEqual(s.canInstall, false); // not the Windows exe
  assert.strictEqual(calls[0].url, 'https://api.github.com/repos/r1dik/tarkov-friend/releases/latest');
  assert.strictEqual(calls[0].ua, 'TarkovFriend-updater');

  u = new Updater({ current: '0.4.0', fetchImpl: fakeFetch({ rel: release('v0.4.0') }) });
  assert.strictEqual((await u.check()).available, false);

  u = new Updater({ current: '0.3.0', fetchImpl: fakeFetch({ rel: release('v0.4.0', { exeUrl: 'https://evil.example/TarkovFriend.exe' }) }) });
  assert.strictEqual((await u.check()).available, false);

  u = new Updater({ current: '0.3.0', fetchImpl: fakeFetch({ rel: { message: 'Not Found' }, status: 404 }) });
  s = await u.check();
  assert.strictEqual(s.available, false);
  assert.match(s.error, /no public release/);
});

function setup(t, fetchOpts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-upd-'));
  const exePath = path.join(dir, 'TarkovFriend.exe');
  fs.writeFileSync(exePath, 'MZ old version');
  const spawned = [];
  let exited = null;
  const u = new Updater({
    current: '0.3.0', fetchImpl: fakeFetch(fetchOpts), exePath, platform: 'win32', log: { log() {} },
    spawnFn: (cmd, args, opts) => { spawned.push({ cmd, args, opts }); return { unref() {} }; },
  });
  return { u, dir, exePath, spawned, exit: code => { exited = code; }, exited: () => exited };
}

test('install: downloads, checks the checksum, swaps the exe and restarts it', async t => {
  const env = setup(t, { rel: release('v0.4.0') });
  await env.u.check();
  let closed = false;
  const r = await env.u.install({ closeServer: async () => { closed = true; }, keepWindow: true, exit: env.exit });
  assert.deepStrictEqual(r, { restarting: true, version: '0.4.0' });
  assert.ok(closed);
  assert.deepStrictEqual(fs.readFileSync(env.exePath), NEW_EXE);
  assert.strictEqual(fs.readFileSync(path.join(env.dir, 'TarkovFriend.old.exe'), 'utf8'), 'MZ old version');
  assert.strictEqual(env.spawned[0].cmd, env.exePath);
  assert.deepStrictEqual(env.spawned[0].args, ['--updated', '--no-open']);
  assert.strictEqual(env.spawned[0].opts.detached, true);
  assert.strictEqual(env.spawned[0].opts.env.PKG_EXECPATH, ''); // starts as the app, not as plain Node
  await new Promise(r => setTimeout(r, 400));
  assert.strictEqual(env.exited(), 0);
  // The new version removes the old file on start.
  const next = new Updater({ current: '0.4.0', exePath: env.exePath, platform: 'win32', fetchImpl: async () => { throw new Error('offline'); } });
  next.cleanupOld();
  assert.ok(!fs.existsSync(path.join(env.dir, 'TarkovFriend.old.exe')));
});

test('install: a download that does not match the checksum changes nothing', async t => {
  const env = setup(t, { rel: release('v0.4.0'), sum: `${'0'.repeat(64)}  TarkovFriend.exe` });
  await env.u.check();
  await assert.rejects(env.u.install({ closeServer: async () => {}, exit: env.exit }), /checksum/);
  assert.strictEqual(fs.readFileSync(env.exePath, 'utf8'), 'MZ old version');
  assert.deepStrictEqual(fs.readdirSync(env.dir), ['TarkovFriend.exe']);
  assert.strictEqual(env.spawned.length, 0);
  assert.strictEqual(env.u.get().status, 'error');
});

test('install: a cut-off download changes nothing', async t => {
  const env = setup(t, { rel: release('v0.4.0'), exe: NEW_EXE.subarray(0, 1000), sum: '' });
  env.u.release = null;
  await env.u.check();
  await assert.rejects(env.u.install({ closeServer: async () => {}, exit: env.exit }));
  assert.strictEqual(fs.readFileSync(env.exePath, 'utf8'), 'MZ old version');
  assert.strictEqual(env.spawned.length, 0);
});
