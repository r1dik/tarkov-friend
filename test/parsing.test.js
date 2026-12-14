'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { splitEntries, LogStream } = require('../lib/logparse');
const { parseScreenshotName } = require('../lib/screens');
const logs = require('./fixtures/logs');

test('application log: mode, map and raid start', () => {
  const s = new LogStream();
  const evs = s.push(logs.app);
  assert.deepStrictEqual(evs.map(e => e.type), ['sessionMode', 'mapLoading', 'raidStart', 'raidLive']);
  assert.strictEqual(evs[0].mode, 'pvp-season');
  assert.strictEqual(evs[2].mapNameId, 'bigmap');
  assert.strictEqual(evs[2].raidId, 'AB12CD');
  assert.strictEqual(evs[2].online, true);
});

test('notifications log: quest started/finished, raid over, player chat ignored', () => {
  const evs = new LogStream().push(logs.notifications);
  assert.deepStrictEqual(evs.map(e => e.type + (e.status ? ':' + e.status : '')), ['task:started', 'task:finished', 'raidEnd']);
  assert.strictEqual(evs[1].taskId, '5967530a86f77462ba22226b');
  assert.strictEqual(evs[2].mapNameId, 'bigmap');
});

test('a JSON block split across two reads is held until complete', () => {
  const text = logs.notifications;
  const cut = text.indexOf('"templateId"', text.indexOf('successMessageText') - 80);
  const s = new LogStream();
  const first = s.push(text.slice(0, cut));
  assert.deepStrictEqual(first.map(e => e.status), ['started']);
  const second = s.push(text.slice(cut));
  assert.deepStrictEqual(second.map(e => e.type), ['task', 'raidEnd']);
});

test('a header line without its newline yet waits for the next read', () => {
  const line = `2026-12-14 21:01:02.123 -05:00|${logs.V}|Info|application|Session mode: Pve`;
  const s = new LogStream();
  assert.strictEqual(s.push(line.slice(0, 60)).length, 0);
  const evs = s.push(line.slice(60) + '\n');
  assert.strictEqual(evs[0].mode, 'pve');
});

test('handles a byte order mark and lines without a time zone', () => {
  const { entries } = splitEntries(`﻿2026-12-14 21:01:02.123|${logs.V}|Info|application|GameStarted:1 real:1\n`);
  assert.strictEqual(entries.length, 1);
  assert.strictEqual(entries[0].message, 'GameStarted:1 real:1');
});

test('screenshot name gives position and heading', () => {
  const p = parseScreenshotName('2026-12-14[21-07]_123.45, 2.10, -56.78_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png');
  assert.deepStrictEqual([p.x, p.y, p.z], [123.45, 2.1, -56.78]);
  assert.ok(Math.abs(p.yaw - 90) < 0.01, `yaw ${p.yaw}`);
  assert.strictEqual(parseScreenshotName('2026-12-14[21-07] (0).png'), null);
  assert.strictEqual(parseScreenshotName('holiday.png'), null);
});
