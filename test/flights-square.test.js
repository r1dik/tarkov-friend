'use strict';
// The user, Dec 18 ("THEY WERE DIAGONAL THATS WHY THEY WERE WRONG"): every stair flight the app draws itself, in
// traced-floors.js and drawn-maps.js, is a true rectangle and lines up with the walls beside it. The check in
// browser-map.js only covers tarkov.dev's own stairs, so a hand-drawn flight on an angled building (Streets D3 2F,
// Dec 23) got through slanted.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');

global.window = global.window || {};
require(path.join(__dirname, '..', 'public', 'traced-floors.js'));
require(path.join(__dirname, '..', 'public', 'drawn-maps.js'));

const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
const off = d => { const t = ((d % 90) + 90) % 90; return Math.min(t, 90 - t); };
// Distance from point q to the outline of polygon p.
const distTo = (q, p) => Math.min(...p.map((a, i) => {
  const b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / L));
  return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dz);
}));

function floors() {
  const out = [];
  for (const t of window.TRACED_FLOORS) out.push({ at: `${t.map} ${t.names[0]} ${t.floor}`, flights: (t.flights || []).map(f => f[0]), edges: [...(t.shapes || []).flat(), ...(t.lines || []), ...(t.walls || []).flat()] });
  for (const [m, D] of Object.entries(window.DRAWN_MAPS)) for (const [n, f] of Object.entries(D.floors)) out.push({ at: `${m} ${n}`, flights: (f.flights || []).map(x => x.ring), edges: [...(f.slabs || []).flat(), ...(f.lines || []), ...(f.walls || []).flat()] });
  return out;
}

test('every drawn stair flight is a rectangle square to the walls beside it', () => {
  const bad = [];
  for (const fl of floors()) {
    const segs = [];
    for (const ring of fl.edges) for (let i = 0; i + 1 < ring.length; i++) { const a = ring[i], b = ring[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L >= 1.5) segs.push({ a, b, L, ang: ang(a, b) }); }
    // The floor's main direction, by wall length: what a flight with no wall close by lines up with.
    const votes = new Map();
    for (const s of segs) { const k = Math.round((((s.ang % 90) + 90) % 90)); votes.set(k, (votes.get(k) || 0) + s.L); }
    const main = [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0;
    for (const r of fl.flights) {
      const p = r.length > 4 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
      const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]).map(v => v.toFixed(1));
      if (p.length !== 4) { bad.push(`${fl.at} @${c}: ${p.length} corners`); continue; }
      const corner = Math.max(...p.map((q, i) => off(ang(q, p[(i + 1) % 4]) - ang(p[(i + 1) % 4], p[(i + 2) % 4]) + 90)));
      const a0 = ang(p[0], p[1]);
      const near = segs.filter(s => Math.min(distTo(s.a, p), distTo(s.b, p), ...p.map(q => distTo(q, [s.a, s.b]))) < 3);
      // Square to a wall beside it, or to the building's own grid where the walls beside it are short corners.
      const turn = Math.min(off(main - a0), ...near.map(s => off(s.ang - a0)));
      if (corner > 2 || turn > 3) bad.push(`${fl.at} @${c}: corners off by ${corner.toFixed(1)}°, ${turn.toFixed(1)}° off the walls beside it`);
    }
  }
  assert.deepStrictEqual(bad, []);
});
