// Each traced shape list keeps the form the map drawing reads: slabs, dark rooms, shops and wall fills are
// [outer ring, holes...]; stairwells are single rings. A wrong form stops the whole map from drawing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'traced-floors.js'), 'utf8'), { window });
const depth = v => { let d = 0; while (Array.isArray(v)) { v = v[0]; d++; } return d; };

test('traced floor shapes keep the form the map reads', () => {
  for (const e of window.TRACED_FLOORS) {
    const at = `${e.map} ${e.floor} ${(e.names || []).join('/')}`;
    for (const k of ['shapes', 'dark', 'shops', 'walls']) for (const v of e[k] || []) assert.strictEqual(depth(v), 3, `${at} ${k}`);
    for (const v of e.wells || []) assert.strictEqual(depth(v), 2, `${at} wells`);
    // Thin walls: one straight line each, two points.
    for (const v of e.lines || []) { assert.strictEqual(depth(v), 2, `${at} lines`); assert.strictEqual(v.length, 2, `${at} lines`); }
    for (const v of e.flights || []) { assert.strictEqual(depth(v[0]), 2, `${at} flights`); assert.ok(['up', 'down'].includes(v[1]), `${at} flights`); }
  }
});

// Reserve's buildings drawn by hand, room by room, from Bryan's maps looked at by eye (Dec 23: "make sure all rooms are
// drawn correctly with doors and stuff"): every floor has its walls as lines with the door gaps in them, and its stairs.
test('Reserve buildings are drawn with walls, doors and stairs', () => {
  const want = { 'White Pawn': 5, 'Black Pawn': 5, 'White King': 4, 'White Knight': 4, 'Black Knight': 3, 'White Bishop': 3, 'Black Bishop': 3, 'Dome': 5, 'train depot': 3 };
  for (const [name, n] of Object.entries(want)) {
    const fl = window.TRACED_FLOORS.filter(e => e.map === 'reserve' && (e.names || [])[0] === name);
    assert.strictEqual(fl.length, n, name);
    for (const e of fl) {
      assert.ok(e.lines.length >= 3, `${name} ${e.floor} walls`);
      assert.ok(/by hand/.test(e.note), `${name} ${e.floor} drawn by hand, not traced`);
      assert.ok(e.flights.length >= 1, `${name} ${e.floor} stairs`);
      assert.ok(e.bare, `${name} ${e.floor} drawn with its own walls`);
    }
  }
});
