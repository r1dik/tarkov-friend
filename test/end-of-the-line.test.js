'use strict';
// End of the Line was drawn by hand before tarkov.dev had a map of it (the user, Dec 29). The only outside check on
// where its walls lie is tarkov.dev's own list of extract, boss, padlock and spawn spots: each must be on, or within
// 1.5 m of, the drawn floor of its height.
const { test } = require('node:test');
const assert = require('node:assert');
global.window = global.window || {};
require('../public/drawn-maps.js');
const own = require('../lib/own-maps');

const D = window.DRAWN_MAPS['end-of-the-line'], meta = own.entryOf(own.OWN, 'end-of-the-line');
// [x, z] by floor, from tarkov.dev on Dec 29 2026.
const SPOTS = {"ground": [[-124.6, 54.7], [2, 9.5], [10.1, -18.4], [-40.9, 5.9], [23.3, 200.1], [-70.9, 157.3], [37.6, 216.1], [-41.8, 215.6], [-70.8, 183], [46.6, 109.2], [-35.9, 216.8], [-70.9, 218.9], [-69.5, 220.6], [1.8, 178.5], [-59.6, 166.1], [-58.9, 222.9], [61.1, 24.2], [80.8, 64], [18.8, -18.4], [-56.2, -51.3], [44, 37.7], [-66.1, -47.6], [8, 87], [82, -25], [77, 18]],
  "Catwalks": [[-22.1, -20]],
  "TerraGroup": [[-55.5, 6.9], [-2.7, 42.2], [6.9, 66.8], [-31.7, 72.6], [30.6, 10.5], [5.4, -7.7], [-29.4, 47.6], [28.2, 52.6], [38.1, 33], [16, 32.6], [8, 52.9], [19.3, -20.9], [13.4, -20.6], [62.2, -11.1], [27.8, -17.7], [3.1, 27.9], [-34.3, 39.2], [24.7, 40.1]],
  "Level 03": [[26.3, 17.9], [21.4, 1.8], [11.9, 9.4], [21.7, -12.4], [20.1, 31.8], [-0.5, 1.5], [4.2, 4.2]],
  "Ramps 03-02": [[-22.8, -4], [-28.3, 10], [-23.8, 11.3], [-24, 10.2]],
  "Level 02": [[31.3, 4.7], [23.9, 25.3], [-3.7, 27.9], [-3, 10], [25.1, 18.3], [22.6, -7.2], [0.8, 10.6], [34.3, 7.7]],
  "Ramps 02-01": [[1, 21]],
  "Level 01": [[11.2, 2.8], [1.5, 18.4], [7.6, 33.1], [9.9, 38.3], [26.8, 2.2], [7.1, 18.3]]};

const inside = (q, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [a, b] = r[i], [e, f] = r[j]; if ((b > q[1]) !== (f > q[1]) && q[0] < (e - a) * (q[1] - b) / (f - b) + a) c = !c; } return c; };
const near = (q, r) => Math.min(...r.map((a, i) => { const b = r[(i + 1) % r.length], dx = b[0] - a[0], dz = b[1] - a[1]; const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dz); }));

test('the known spots of End of the Line lie on its drawn floors', () => {
  const off = [];
  for (const [f, ps] of Object.entries(SPOTS)) for (const p of ps) {
    const on = D.floors[f].slabs.some(([o, ...holes]) => inside(p, o) && !holes.some(h => inside(p, h)));
    if (!on && Math.min(...D.floors[f].slabs.flat().map(r => near(p, r))) > 1.5) off.push(`${f} ${p}`);
  }
  assert.deepStrictEqual(off, []);
});

test('its floors stack without gaps in height, and every drawn point is on the map', () => {
  let top = meta.heightRange[1];
  for (const l of meta.layers) { assert.strictEqual(l.extents[0].height[0], top, l.name); top = l.extents[0].height[1]; }
  const [[x1, z0], [x0, z1]] = meta.bounds;
  for (const [n, f] of Object.entries(D.floors)) for (const [x, z] of [...f.slabs.flat(2), ...f.lines.flat(), ...f.flights.flatMap(s => s.ring)]) assert.ok(x > x0 && x < x1 && z > z0 && z < z1, `${n} ${x},${z}`);
});
