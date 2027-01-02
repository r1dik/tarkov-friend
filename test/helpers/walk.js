'use strict';
// Walks a drawn floor (a traced-floors.js entry) from a point, with its walls in the way and the given doors shut.
const assert = require('node:assert');

const G = 0.25;
function walk(e, start, shut, box = e.box) {
  const [x0, z0, x1, z1] = box, W = Math.ceil((x1 - x0) / G), H = Math.ceil((z1 - z0) / G), free = new Uint8Array(W * H);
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
  for (const [, t] of e.things || []) fill(t, 0);
  for (const w of e.walls || []) fill(w, 0);
  for (const [[ax, az], [bx, bz]] of e.lines) { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.12) || 1; for (let i = 0; i <= n; i++) disc(ax + (bx - ax) * i / n, az + (bz - az) * i / n, 0.22); }
  for (const [x, z] of shut) disc(x, z, 1.6);
  const at = (x, z) => Math.floor((z - z0) / G) * W + Math.floor((x - x0) / G), seen = new Uint8Array(W * H), q = [at(...start)];
  assert.ok(free[q[0]], 'the walk starts on floor');
  seen[q[0]] = 1;
  while (q.length) { const c = q.pop(); for (const n of [c - 1, c + 1, c - W, c + W]) if (free[n] && !seen[n]) { seen[n] = 1; q.push(n); } }
  walk.reached = (x, z) => !!seen[at(x, z)];
  walk.area = () => seen.reduce((s, v) => s + v, 0) * G * G;
  walk.missed = () => { let n = 0; for (let i = 0; i < free.length; i++) if (free[i] && !seen[i]) n++; return n * G * G; };
  // The rooms (green) with more than a third of their floor out of reach, by their middle in metres.
  const mid = r => r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]).map(Math.round).join(',');
  return (e.shops || []).map(([r]) => r).filter(r => {
    const xs = r.map(p => p[0]), zs = r.map(p => p[1]); let all = 0, got = 0;
    for (let z = Math.min(...zs) + 0.1; z < Math.max(...zs); z += G) for (let x = Math.min(...xs) + 0.1; x < Math.max(...xs); x += G) { const c = at(x, z); if (free[c]) { all++; got += seen[c]; } }
    return got < 0.66 * all;
  }).map(mid);
}
module.exports = { walk };
