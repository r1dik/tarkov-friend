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
  }
});
