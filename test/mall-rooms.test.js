'use strict';
// Interchange's mall (Dec 23): walk each floor from its main walkway on the drawn floor with the walls in the way.
// With the game's locked doors shut, only the locked rooms and the rooms the map shows without a doorway stay out of
// reach; with them open, only the latter.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { walk } = require('./helpers/walk');

global.window = global.window || {};
require(path.join(__dirname, '..', 'public', 'traced-floors.js'));
const floor = f => window.TRACED_FLOORS.find(e => e.map === 'interchange' && e.names[0] === 'mall' && e.floor === f);

const name = (e, m) => { const [x, z] = m.split(',').map(Number); const n = [...e.shopNames].sort((a, b) => Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z))[0]; return Math.hypot(n[1] - x, n[2] - z) < 6 ? n[0] : m; };

// The game's lock marks; the logistics office's sits 2 m inside its doorway, so the doorway itself is given.
const LOCKS_1F = [[81.3, 115.7], [-102.8, 80.5], [85.2, 104.6], [34.1, -108.3], [24.1, -112.9], [6.7, -107.3], [-9.4, -33.7]];

test('mall 1F: every shop has a way in, and the locked rooms close', () => {
  const e = floor('2nd Floor'), start = [-39, -52];
  assert.deepStrictEqual(walk(e, start, []).map(m => name(e, m)), ['-83,102']);                 // no doorway on the map
  assert.deepStrictEqual(walk(e, start, LOCKS_1F).map(m => name(e, m)).sort(), ['-102,76', '-83,102', '86,101', '86,116', 'Emercom', 'KIBA'].sort());
});

test('mall 2F: every shop has a way in, and the ULTRA medical storage closes', () => {
  const e = floor('3rd Floor'), start = [0, -52];
  assert.deepStrictEqual(walk(e, start, []).map(m => name(e, m)), ['ARENA']);                    // no doorway on the map
  assert.ok(walk.reached(63.7, 41), 'the storage in Apteka\'s corner opens');
  assert.deepStrictEqual(walk(e, start, [[67.5, 40.9]]).map(m => name(e, m)), ['ARENA']);
  assert.ok(!walk.reached(63.7, 41), 'and shuts at its lock');
});
