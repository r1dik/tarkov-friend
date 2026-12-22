'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { docTypes, docSpots } = require('../lib/bpdocs');

test('battle pass documents: types by id or name, spots per map', () => {
  const items = [
    { id: '6a31807f17005505b70d5827', name: 'Financial documents', shortName: 'Finances' },
    { id: 'x1', name: 'Test documentation', shortName: 'Test' },
    { id: 'x2', name: 'Document case', shortName: 'Docs' },
    { id: 'x3', name: 'Medical documents', shortName: 'Medical' },
  ];
  const types = docTypes(items);
  // Season 1's listed documents first; a known name with an id no season lists is a newer season's.
  assert.deepStrictEqual(types.map(t => t.name), ['Financial documents', 'Medical documents', 'Test documentation']);
  assert.deepStrictEqual(types.map(t => t.seasonName), ['Season 1', 'Newer season (not sorted yet)', 'Newer season (not sorted yet)']);
  const map = { looseLoot: [
    { position: { x: 1, y: 0, z: 2 }, items: ['6a31807f17005505b70d5827', 'bolts'] },
    { position: { x: 3, y: 0, z: 4 }, items: ['x1', 'x1', '6a31807f17005505b70d5827'] },
    { position: { x: 5, y: 0, z: 6 }, items: ['bolts'] },
  ] };
  const r = docSpots(map, types);
  assert.strictEqual(r.spots.length, 2);
  assert.deepStrictEqual(r.spots[1].ids, ['x1', '6a31807f17005505b70d5827']);
  assert.deepStrictEqual(Object.fromEntries(r.types.map(t => [t.shortName, t.here])), { Finances: 2, Medical: 0, Test: 1 });
  assert.deepStrictEqual(docSpots(undefined, types).spots, []);
});
