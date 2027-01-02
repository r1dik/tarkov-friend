'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GameShotCleaner } = require('../lib/gameshots');

const SHOT = '2026-12-18[21-07]_123.45, 2.10, -56.78_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png';
const SHOT2 = '2026-12-18[21-08]_10.00, 1.00, 5.00_0.00000, 0.70711, 0.00000, 0.70711_10.23 (0).png';

test('game screenshot cleaner deletes only the listed game screenshots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shots-'));
  const shots = path.join(dir, 'Screenshots');
  fs.mkdirSync(shots);
  for (const n of [SHOT, SHOT2, 'old.png', 'notes.txt']) fs.writeFileSync(path.join(shots, n), 'x');
  const list = path.join(dir, 'list.json');

  const c = new GameShotCleaner(list);
  assert.equal(c.add(shots, SHOT), true);
  assert.equal(c.add(shots, SHOT), false, 'no duplicates');
  assert.equal(c.add(shots, 'old.png'), false, 'not a game position name');
  assert.equal(c.add(shots, '../' + SHOT), false, 'no paths');
  assert.equal(c.add(shots, SHOT.replace('.png', '.txt')), false);
  assert.ok(fs.existsSync(list), 'list kept on disk');

  // The app was killed: a fresh cleaner reads the list and cleans at start.
  const next = new GameShotCleaner(list);
  assert.equal(next.clean(), 1);
  assert.deepEqual(fs.readdirSync(shots).sort(), [SHOT2, 'notes.txt', 'old.png'].sort());
  assert.ok(!fs.existsSync(list), 'list removed once empty');
  assert.equal(next.clean(), 0);

  // A file already gone is fine; a tampered list entry with a path is skipped.
  fs.writeFileSync(list, JSON.stringify([{ folder: shots, name: SHOT }, { folder: dir, name: '../Screenshots/old.png' }]));
  assert.equal(new GameShotCleaner(list).clean(), 0);
  assert.ok(fs.existsSync(path.join(shots, 'old.png')));

  // Switched off: forget without deleting.
  const off = new GameShotCleaner(list);
  off.add(shots, SHOT2);
  off.forget();
  assert.ok(fs.existsSync(path.join(shots, SHOT2)));
  assert.ok(!fs.existsSync(list));
  fs.rmSync(dir, { recursive: true, force: true });
});
