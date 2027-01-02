'use strict';
// Which PMC spawns light up at the raid's start, and how long (the user, Jan 1), on made-up spots.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = vm.createContext({ setInterval() {} });
for (const f of ['shotzoom.js', 'spawns.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
const run = code => vm.runInContext(code, ctx);
const near = (areas, me, within) => { ctx.a = areas; ctx.me = me; ctx.w = within; return [...run('nearAreas(a, me, w)')].map(([a, m]) => [a.key, m]); };
const area = (key, ...xs) => ({ key, spots: xs.map(([x, z = 0, y = 0]) => ({ x, y, z })) });

test('close spawns: within reach, nearest first, his own start left out', () => {
  const list = [area('own', [0], [8]), area('b', [100], [92]), area('c', [0, 149]), area('d', [300])];
  assert.deepEqual(near(list, { x: 2, y: 0, z: 0 }, 150), [['b', 90], ['c', 150]]);
  assert.deepEqual(near(list, { x: 2, y: 0, z: 0 }, 50), [['b', 90]], 'with none that close, the nearest one');
});
test('close spawns: an area of several starts is lit for its other ones', () => {
  assert.deepEqual(near([area('wide', [0], [5], [40])], { x: 0, y: 0, z: 0 }, 150), [['wide', 40]]);
});
test('close spawns: on a floor above his own, and when he stands at none of them', () => {
  const list = [area('own', [0]), area('above', [3, 0, 12])];
  assert.deepEqual(near(list, { x: 0, y: 0, z: 0 }, 150), [], 'straight above his start: the same place');
  assert.deepEqual(near([area('a', [60]), area('b', [90])], { x: 0, y: 0, z: 0 }, 150), [['a', 60], ['b', 90]], 'nobody starts where he is, so none is his');
});
test('close spawns: only from a first screenshot in the first minute, not for a Scav, and for three minutes', () => {
  const t = { map: 'customs', liveAt: 1e6, closed: false, scav: null, points: [{ x: 0, y: 0, z: 0, at: 1e6 + 20e3 }, { at: 1e6 + 90e3 }] };
  const until = more => { ctx.t = { ...t, ...more }; return run('nearUntil(t)'); };
  assert.equal(until({}), 1e6 + 180e3);
  assert.equal(until({ points: [{ at: 1e6 - 5e3 }] }), 1e6 + 180e3, 'during the countdown');
  assert.equal(until({ liveAt: null }), 1e6 + 200e3);
  assert.equal(until({ points: [{ at: 1e6 + 61e3 }] }), 0);
  for (const no of [{ scav: true }, { closed: true }, { points: [] }, { map: null }]) assert.equal(until(no), 0);
});
test('close spawns: 150 m on a big map, less on a small one', () => {
  assert.equal(Math.round(run('nearWithin(900)')), 149);
  assert.equal(Math.round(run('nearWithin(300)')), 74);
});
