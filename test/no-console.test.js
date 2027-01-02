'use strict';
// No black window: the exe's header, the log file, and what a failed start says.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hideConsole } = require('../tools/no-console');
const { logToFile, messageBox } = require('../lib/say');
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tf-'));

test('the exe is marked as windowed, and nothing else in it changes', () => {
  const file = path.join(dir(), 'a.exe'), b = Buffer.alloc(600, 7);
  b.write('MZ'); b.writeUInt32LE(128, 0x3c); b.write('PE\0\0', 128, 'latin1'); b.writeUInt16LE(3, 128 + 92);
  fs.writeFileSync(file, b);
  assert.strictEqual(hideConsole(file), 3);
  b.writeUInt16LE(2, 128 + 92);
  assert.deepStrictEqual(fs.readFileSync(file), b);
  assert.strictEqual(hideConsole(file), 2); // again: fine
  fs.writeFileSync(file, 'x'.repeat(600));
  assert.throws(() => hideConsole(file), /not a Windows program/);
});

test('what the app prints is kept in app.log, which stays small', () => {
  const d = dir(), printed = [];
  fs.writeFileSync(path.join(d, 'app.log'), 'x'.repeat(300 * 1024));
  const con = { log: (...a) => printed.push(a), warn() { throw new Error('no console'); }, error() {} };
  const file = logToFile(d, con);
  con.log('Port %d', 7270); con.warn('careful'); con.error(new Error('broke'));
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^\S+Z Port 7270\n\S+Z warn: careful\n\S+Z error: Error: broke\n/);
  assert.deepStrictEqual(printed, [['Port %d', 7270]]);
  assert.strictEqual(fs.statSync(path.join(d, 'app.old.log')).size, 300 * 1024);
});

test('the message box gets its text outside the command, and only on Windows', async () => {
  let got = null, end = null;
  const spawnFn = (cmd, args, opts) => { got = { args, opts }; return { on(ev, fn) { if (ev === 'exit') end = fn; } }; };
  const closed = messageBox("it's \"broken\"; $(calc)", { spawnFn, platform: 'win32' });
  assert.ok(!got.args.join(' ').includes('calc'));
  assert.strictEqual(got.opts.env.TF_MESSAGE, "it's \"broken\"; $(calc)");
  end(0);
  assert.strictEqual(await closed, true);
  assert.strictEqual(await messageBox('x', { spawnFn: assert.fail, platform: 'linux' }), false);
  assert.strictEqual(await messageBox('x', { spawnFn() { throw new Error('no PowerShell'); }, platform: 'win32' }), false);
});
