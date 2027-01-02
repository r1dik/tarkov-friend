'use strict';
// The names of camps and big places (public/places.js) against tarkov.dev's maps list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'places.js'), 'utf8');
const { BIG_PLACES, placesOf } = vm.runInNewContext(`${src}\n({ BIG_PLACES, placesOf })`, {});
const metas = Object.fromEntries(require('./fixtures/maps-meta-new.json').map(g => [g.normalizedName, g.maps[0]]));

test('every name stands inside its map, once', () => {
  for (const [map, list] of Object.entries(BIG_PLACES)) {
    assert.ok(metas[map], map);
    const [[x0, z0], [x1, z1]] = metas[map].bounds;
    for (const p of list) assert.ok(p.x > Math.min(x0, x1) && p.x < Math.max(x0, x1) && p.z > Math.min(z0, z1) && p.z < Math.max(z0, z1), `${map}: ${p.name}`);
    assert.equal(new Set(list.map(p => p.name)).size, list.length, map);
    assert.ok(list.some(p => p.main), map);
  }
});

test('a spot tarkov.dev names too is where tarkov.dev has it', () => {
  let same = 0;
  for (const [map, list] of Object.entries(BIG_PLACES)) for (const p of list) {
    const l = (metas[map].labels || []).find(l => l.text.toLowerCase() === p.name.toLowerCase());
    if (!l) continue;
    same++;
    assert.ok(Math.hypot(l.position[0] - p.x, l.position[1] - p.z) < 40, `${map}: ${p.name}`);
  }
  assert.ok(same > 40, `${same} names compared`);
});

test("Ground Zero's two versions share their names; maps with rooms only have none", () => {
  assert.equal(placesOf('ground-zero-21'), placesOf('ground-zero'));
  for (const m of ['the-lab', 'icebreaker', 'the-labyrinth', 'end-of-the-line', undefined]) assert.equal(placesOf(m).length, 0);
});
