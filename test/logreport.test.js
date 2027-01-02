'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildLogReport } = require('../lib/logreport');
const { scanLogHistory } = require('../lib/history');
const { app, notifications, V } = require('./fixtures/logs');

function folderWith(extraNote) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-report-'));
  const dir = path.join(root, `log_2026.12.14_21-00-00_${V}`);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, `log_2026.12.14_21-00-00_${V} application_000.log`), app);
  fs.writeFileSync(path.join(dir, `log_2026.12.14_21-00-00_${V} notifications_000.log`), notifications + extraNote);
  return root;
}

test('log report shows modes, chat types and quests, with account details masked', () => {
  const odd = `2026-12-14 21:30:00.000 -05:00|${V}|Info|notifications|Got notification | ChatMessageReceived\r\n  "aid": 12345678, "Nickname": "SomePlayer"\r\n`;
  const root = folderWith(odd);
  const text = buildLogReport(root, { taskLists: { PvP: new Set(['5967530a86f77462ba22226b']), 'PvP season': new Set() }, version: '9.9.9' });
  assert.match(text, /Session mode lines: PvpSeason/);
  assert.match(text, /Chat notifications: 4 \(type 10: 1, type 12: 1, type 1: 1, no readable message: 1\)/);
  assert.match(text, /quest finished 5967530a86f77462ba22226b \[PvP\]/);
  assert.match(text, /unreadable: Got notification \| ChatMessageReceived \| next lines: "aid": "…", "Nickname": "…"/);
  assert.doesNotMatch(text, /SomePlayer|12345678/);
});

test('log history says what the game called its mode', () => {
  const root = folderWith('');
  const r = scanLogHistory(root);
  assert.deepStrictEqual(r.rawModes, { PvpSeason: { sessions: 1, quests: 2, first: `log_2026.12.14_21-00-00_${V}`, last: `log_2026.12.14_21-00-00_${V}` } });
});
