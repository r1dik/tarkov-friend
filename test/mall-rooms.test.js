'use strict';
// Interchange's mall (Dec 23): walk each floor from its main walkway on the drawn floor with the walls in the way.
// With the game's locked doors shut, only the locked rooms and the rooms the map shows without a doorway stay out of
// reach; with them open, only the latter.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');

global.window = global.window || {};
require(path.join(__dirname, '..', 'public', 'traced-floors.js'));
const floor = f => window.TRACED_FLOORS.find(e => e.map === 'interchange' && e.names[0] === 'mall' && e.floor === f);

const G = 0.25;
function walk(e, start, shut) {
  const [x0, z0, x1, z1] = e.box, W = Math.ceil((x1 - x0) / G), H = Math.ceil((z1 - z0) / G), free = new Uint8Array(W * H);
  // even-odd fill of a shape with its holes
  const fill = (rings, v) => {
    for (let j = 0; j < H; j++) {
      const z = z0 + (j + 0.5) * G, xs = [];
      for (const r of rings) for (let i = 0; i < r.length; i++) {
        const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length];
        if ((az > z) !== (bz > z)) xs.push(ax + (z - az) / (bz - az) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, Math.ceil((xs[k] - x0) / G - 0.5)); i < W && x0 + (i + 0.5) * G < xs[k + 1]; i++) free[j * W + i] = v;
    }
  };
  const disc = (x, z, r) => { for (let j = Math.floor((z - r - z0) / G); j <= (z + r - z0) / G; j++) for (let i = Math.floor((x - r - x0) / G); i <= (x + r - x0) / G; i++) if (i >= 0 && j >= 0 && i < W && j < H && Math.hypot(x0 + (i + 0.5) * G - x, z0 + (j + 0.5) * G - z) <= r) free[j * W + i] = 0; };
  for (const s of e.shapes) fill(s, 1);
  for (const d of e.dark) fill(d, 0);
  for (const [[ax, az], [bx, bz]] of e.lines) { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.12) || 1; for (let i = 0; i <= n; i++) disc(ax + (bx - ax) * i / n, az + (bz - az) * i / n, 0.22); }
  for (const [x, z] of shut) disc(x, z, 1.6);
  const at = (x, z) => Math.floor((z - z0) / G) * W + Math.floor((x - x0) / G), seen = new Uint8Array(W * H), q = [at(...start)];
  assert.ok(free[q[0]], 'the walk starts on floor');
  seen[q[0]] = 1;
  while (q.length) { const c = q.pop(); for (const n of [c - 1, c + 1, c - W, c + W]) if (free[n] && !seen[n]) { seen[n] = 1; q.push(n); } }
  walk.reached = (x, z) => !!seen[at(x, z)];
  // The rooms (green) with more than a third of their floor out of reach, by their middle in metres.
  const mid = r => r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]).map(Math.round).join(',');
  return e.shops.map(([r]) => r).filter(r => {
    const xs = r.map(p => p[0]), zs = r.map(p => p[1]); let all = 0, got = 0;
    for (let z = Math.min(...zs) + 0.1; z < Math.max(...zs); z += G) for (let x = Math.min(...xs) + 0.1; x < Math.max(...xs); x += G) { const c = at(x, z); if (free[c]) { all++; got += seen[c]; } }
    return got < 0.66 * all;
  }).map(mid);
}
const name = (e, m) => { const [x, z] = m.split(',').map(Number); const n = [...e.shopNames].sort((a, b) => Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z))[0]; return Math.hypot(n[1] - x, n[2] - z) < 6 ? n[0] : m; };

// The game's lock marks; the logistics office's sits 2 m inside its doorway, so the doorway itself is given.
const LOCKS_1F = [[81.3, 115.7], [-102.8, 80.5], [85.2, 104.6], [34.1, -108.3], [24.1, -112.9], [6.7, -107.3], [-9.4, -33.7]];

test('mall 1F: every shop has a way in, and the locked rooms close', () => {
  const e = floor('2nd Floor'), start = [-39, -52];
  assert.deepStrictEqual(walk(e, start, []).map(m => name(e, m)), ['-83,101']);                 // no doorway on the map
  assert.deepStrictEqual(walk(e, start, LOCKS_1F).map(m => name(e, m)).sort(), ['-102,76', '-83,101', '86,101', '86,116', 'Emercom', 'KIBA'].sort());
});

test('mall 2F: every shop has a way in, and the ULTRA medical storage closes', () => {
  const e = floor('3rd Floor'), start = [0, -52];
  assert.deepStrictEqual(walk(e, start, []).map(m => name(e, m)), ['ARENA']);                    // no doorway on the map
  assert.ok(walk.reached(63.7, 41), 'the storage in Apteka\'s corner opens');
  assert.deepStrictEqual(walk(e, start, [[67.5, 40.9]]).map(m => name(e, m)), ['ARENA']);
  assert.ok(!walk.reached(63.7, 41), 'and shuts at its lock');
});
