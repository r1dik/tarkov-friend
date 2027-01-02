'use strict';
// One Tarkov Friend at a time. Started while a copy is already running, the app asks that copy to open its
// window and leaves. If the running copy is an older version, or doesn't answer any more, it is ended and this
// one takes its place. A port held by some other program is left alone and the next one is used.
const http = require('http');
const { execFile } = require('child_process');
const { isNewer } = require('./updater');

const HEADER = 'x-tarkov-friend'; // a web page can't send this to the app without being allowed to
const wait = ms => new Promise(r => setTimeout(r, ms));

function ask(port, path, { method = 'GET', timeoutMs = 3000, limit = 65536 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, agent: false, headers: { [HEADER]: '1' } }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', c => { text += c; if (text.length > limit) { finish(); res.destroy(); } });
      res.on('end', finish);
      res.on('error', reject);
      function finish() { clearTimeout(timer); resolve({ status: res.statusCode, text }); }
    });
    const timer = setTimeout(() => req.destroy(Object.assign(new Error('no answer'), { code: 'NO_ANSWER' })), timeoutMs);
    req.on('error', err => { clearTimeout(timer); reject(err); });
    req.end();
  });
}

// Who answers on this port: { kind: 'free' | 'ours' | 'silent' | 'other', version }.
async function whoIsThere(port, { timeoutMs = 3000, askFn = ask } = {}) {
  let r;
  try { r = await askFn(port, '/api/version', { timeoutMs }); }
  catch (err) { return { kind: err.code === 'ECONNREFUSED' ? 'free' : 'silent' }; }
  let version = null;
  try { version = JSON.parse(r.text).version; } catch { /* not ours */ }
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return { kind: 'other' };
  // Any program could answer with a version; the app's page has its name in it.
  try { return /<title>Tarkov Friend<\/title>/.test((await askFn(port, '/', { timeoutMs })).text) ? { kind: 'ours', version } : { kind: 'other' }; }
  catch { return { kind: 'silent' }; }
}

const run = (cmd, args) => new Promise(resolve => execFile(cmd, args, { windowsHide: true, timeout: 10000 }, (err, stdout) => resolve(err ? '' : String(stdout))));

// The process listening on the port, from netstat's table. The word for "listening" is translated by
// Windows, so a listener is told by its far end, which is 0.
function listenerPid(netstat, port) {
  for (const line of netstat.split(/\r?\n/)) {
    const f = line.trim().split(/\s+/);
    if (f[0] === 'TCP' && f[1]?.endsWith(`:${port}`) && /:0$/.test(f[2] || '') && /^\d+$/.test(f[f.length - 1])) return Number(f[f.length - 1]);
  }
  return null;
}

// Ends the copy on this port. Without its own answer to go by, only a program called TarkovFriend is ended.
async function endByForce(port, { answered, runFn = run, self = process.pid } = {}) {
  const pid = listenerPid(await runFn('netstat', ['-ano', '-p', 'TCP']), port);
  if (!pid || pid === self) return false;
  const name = (/^"([^"]+)"/.exec((await runFn('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])).trim()) || [])[1] || '';
  if (!/^tarkov-?friend.*\.exe$/i.test(name) && !(answered && /^node\.exe$/i.test(name))) return false;
  await runFn('taskkill', ['/PID', String(pid), '/F']);
  return true;
}

// Decides what this start does about the port: { action: 'listen', port } or { action: 'leave', port } when
// the running copy opened its window. tryListen(port) answers null when it worked, or the error.
async function claimPort({ port, version, tryListen, platform = process.platform, log = console, ports = 10, askFn = ask, endFn = endByForce, sleep = wait }) {
  for (let p = port; p < port + ports; p++) {
    let ended = false, silent = 0;
    for (let tries = 0; tries < 40; tries++) {
      // Asked before listening too: with phone access switched on or off since, Windows would let a second
      // copy listen beside the first.
      const quick = tries === 0;
      const there = await whoIsThere(p, { timeoutMs: quick ? 400 : 3000, askFn });
      if (there.kind === 'free' || (quick && there.kind !== 'ours')) {
        const err = await tryListen(p);
        if (!err) return { action: 'listen', port: p };
        if (err.code !== 'EADDRINUSE' && err.code !== 'EACCES') throw err;
        if (err.code === 'EACCES') break;
        await sleep(quick ? 0 : 500);
        continue;
      }
      if (there.kind === 'other') break;
      if (there.kind === 'silent' && ++silent < 2) continue;
      if (there.kind === 'ours' && !isNewer(version, there.version)) {
        // Same version or newer: it opens its window. One that is just closing says no, and frees the port soon.
        const r = await askFn(p, '/api/window', { method: 'POST' }).catch(() => null);
        if (r?.status === 200) return { action: 'leave', port: p, version: there.version };
        if (tries < 10) { await sleep(500); continue; }
      }
      if (ended) { await sleep(500); continue; }
      log.log?.(there.kind === 'ours' ? `Closing Tarkov Friend ${there.version}, which was still running.` : 'Closing a copy of Tarkov Friend that stopped answering.');
      if (there.kind === 'ours') {
        const r = await askFn(p, '/api/quit', { method: 'POST' }).catch(() => null);
        if (r?.status === 200) { for (let i = 0; i < 12 && (await whoIsThere(p, { timeoutMs: 500, askFn })).kind !== 'free'; i++) await sleep(500); if ((await whoIsThere(p, { timeoutMs: 500, askFn })).kind === 'free') continue; }
      }
      if (platform !== 'win32' || !(await endFn(p, { answered: there.kind === 'ours' }))) break;
      ended = true;
    }
    log.log?.(`Port ${p} is used by another program. Trying ${p + 1}.`);
  }
  throw Object.assign(new Error(`No free port from ${port} to ${port + ports - 1}.`), { code: 'NO_PORT' });
}

module.exports = { claimPort, whoIsThere, listenerPid, endByForce, ask, HEADER };
