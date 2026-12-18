'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CHAMBERS, puzzleSpots } = require('../lib/labyrinth');

test('labyrinth puzzles: chambers, key doors, switches, sealed doors and item spawns', () => {
  assert.deepStrictEqual(CHAMBERS.map(c => c.n), [1, 2, 3, 4, 5]);
  assert.ok(CHAMBERS.every(c => c.steps.length >= 3));
  const map = {
    extracts: [{ position: { x: -7, y: 0, z: 40 } }, { position: { x: 19, y: 1.1, z: 0 } }],
    locks: [
      { keyId: '679baa2c61f588ae2b062a24', position: { x: -31, y: 1.8, z: 58.9 } },
      { keyId: 'renamed-key', position: { x: 17.1, y: 1.2, z: 62.9 } },
      { keyId: 'other', position: { x: 0, y: 0, z: 0 } },
    ],
    switches: [
      { name: 'Trap switch (Fire)', position: { x: -43.6, y: 1.6, z: -10.9 } },
      { name: 'Trap switch', position: { x: 25.4, y: 1.4, z: 59.5 } },
      { name: 'Sealed Door', position: { x: -49.3, y: 1.7, z: -11.8 } },
      { name: 'Alarm switch', position: { x: 5, y: 0, z: 5 } },
    ],
    looseLoot: [
      { position: { x: -40, y: 1.5, z: 65 }, items: ['679baa2c61f588ae2b062a24', 'junk'] },
      { position: { x: -2, y: 4.6, z: -33 }, items: ['678fa929819ddc4c350c0317'] },
      { position: { x: 33, y: 0.4, z: 50 }, items: ['67ab3d4b83869afd170fdd3f', '67ab3d4b83869afd170fdd3f'] },
    ],
  };
  const items = [{ id: 'renamed-key', name: 'Key 04' }];
  const { chambers, spots } = puzzleSpots(map, items);
  assert.strictEqual(chambers.length, 5);
  const by = k => spots.filter(s => s.kind === k);
  assert.deepStrictEqual(by('door').map(d => d.chamber), [1, 4]);
  assert.deepStrictEqual(by('switch').map(d => d.chamber), [3, 4]);
  assert.strictEqual(by('sealed')[0].chamber, 3);
  assert.strictEqual(by('key')[0].chamber, 1);
  assert.strictEqual(by('key')[0].upstairs, false);
  assert.strictEqual(by('wheel')[0].upstairs, true);
  assert.strictEqual(by('torch').length, 1);
  assert.ok(!spots.some(s => /alarm/i.test(s.label)));
  assert.deepStrictEqual(puzzleSpots(undefined, []).spots, []);
});
