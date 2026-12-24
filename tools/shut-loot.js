'use strict';
// Loot shut in by the app's own drawing: on every floor the app draws, which spots lie in a room with no doorway,
// no stairs and no locked door, or in a part drawn dark (closed off)? Such a room must have a way in that the
// drawing misses, or its wall is in the wrong place.
// Reads the SPOTS and PROBE lines tools/marker-check.js prints with MARKER_LIST=1 MARKER_PROBE=1.
// Usage: node tools/shut-loot.js log.txt [more.txt]
const fs = require('fs');
global.window = {};
require('../public/traced-floors.js');
require('../public/drawn-maps.js');
const spots = {}, locks = {};
for (const f of process.argv.slice(2)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
  const m = line.match(/\b(SPOTS|PROBE) (\S+) ([[{].*)$/);
  if (!m) continue;
  const d = JSON.parse(m[3]);
  if (m[1] === 'SPOTS') (spots[m[2]] ||= []).push(...d); else locks[m[2]] = d.locks;
}
const floors = [];
for (const t of window.TRACED_FLOORS) if (t.lines?.length || t.walls?.length) floors.push({ map: t.map, name: t.names[0], floor: t.floor === 'Ground' ? 'ground' : t.floor, shapes: t.shapes, walls: t.walls || [], lines: t.lines || [], dark: t.dark || [], things: t.things || [], flights: (t.flights || []).map(f => f[0]) });
for (const [map, D] of Object.entries(window.DRAWN_MAPS)) for (const [floor, f] of Object.entries(D.floors)) if (f.lines?.length || f.walls?.length) floors.push({ map, name: '', floor, shapes: f.slabs, walls: f.walls || [], lines: f.lines || [], dark: [], things: [], flights: (f.flights || []).map(x => x.ring || x[0]) });
const inside = (x, z, rings) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const nearRing = (x, z, r, d) => r.some(([ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length], l = (bx - ax) ** 2 + (bz - az) ** 2, t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)) : 0; return Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z) < d; });
// The mall's two Control posters hang on a wall and on a shaft's side (the user, Dec 23).
const ON_WALLS = [['interchange', '2nd Floor', 62.11, -179], ['interchange', '3rd Floor', -27.97, -18.6]];
const G = 0.2;
for (const F of floors) {
  const pts = [...F.shapes.flat(2), ...F.lines.flat(1), ...F.walls.flat(2)], xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const lo = a => a.reduce((m, v) => Math.min(m, v), 1e9), hi = a => a.reduce((m, v) => Math.max(m, v), -1e9);
  const x0 = lo(xs) - 2, z0 = lo(zs) - 2, W = Math.ceil((hi(xs) + 2 - x0) / G), H = Math.ceil((hi(zs) + 2 - z0) / G);
  const free = new Uint8Array(W * H), id = (x, z) => Math.floor((z - z0) / G) * W + Math.floor((x - x0) / G);
  const fill = (rings, v) => {
    for (let j = 0; j < H; j++) {
      const z = z0 + (j + 0.5) * G, cut = [];
      for (const r of rings) for (let i = 0; i < r.length; i++) { const [ax, az] = r[i], [bx, bz] = r[(i + 1) % r.length]; if ((az > z) !== (bz > z)) cut.push(ax + (z - az) / (bz - az) * (bx - ax)); }
      cut.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cut.length; k += 2) for (let i = Math.max(0, Math.ceil((cut[k] - x0) / G - 0.5)); i < W && x0 + (i + 0.5) * G < cut[k + 1]; i++) free[j * W + i] = v;
    }
  };
  for (const s of F.shapes) fill(s, 1);
  if (F.floor === 'ground') for (let i = 0; i < free.length; i++) if (!free[i]) free[i] = 2; // outdoors is a way in at ground level
  for (const s of F.walls) fill(s, 0);
  for (const [, s] of F.things) fill(s, 0);                                    // furniture and the like: nothing to walk into
  for (const [[ax, az], [bx, bz]] of F.lines) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.1) || 1;
    for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n; for (const [dx, dz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) free[id(x + dx, z + dz)] = 0; }
  }
  const comp = new Int32Array(W * H), C = [null];
  for (let i = 0; i < free.length; i++) if (free[i] && !comp[i]) {
    const c = { n: 0, out: false, sx: 0, sz: 0 }, k = C.push(c) - 1, q = [i]; comp[i] = k;
    while (q.length) { const a = q.pop(); c.n++; c.sx += a % W; c.sz += Math.floor(a / W); if (free[a] === 2) c.out = true; const px = a % W; for (const b of [px ? a - 1 : -1, px < W - 1 ? a + 1 : -1, a - W, a + W]) if (b >= 0 && b < free.length && free[b] && !comp[b]) { comp[b] = k; q.push(b); } }
  }
  const near = (x, z, r) => { const s = new Set(); for (let dz = -r; dz <= r; dz += G) for (let dx = -r; dx <= r; dx += G) if (Math.hypot(dx, dz) <= r) { const px = Math.floor((x + dx - x0) / G), pz = Math.floor((z + dz - z0) / G); if (px >= 0 && pz >= 0 && px < W && pz < H && comp[pz * W + px]) s.add(comp[pz * W + px]); } return s; };
  const main = C.reduce((m, c, i) => (i && (!m || c.n > C[m].n) ? i : m), 0);
  for (const f of F.flights) { const cx = f.reduce((s, p) => s + p[0], 0) / f.length, cz = f.reduce((s, p) => s + p[1], 0) / f.length; const at = near(cx, cz, 0.8); if (!at.size) for (const [x, z] of f) for (const k of near(x, z, 0.6)) at.add(k); /* the floor is cut out under the mall's escalators */ for (const k of at) C[k].stairs = true; }
  for (const l of locks[F.map] || []) if (l[5] === F.floor) for (const k of near(l[1], l[2], 1.8)) C[k].lock = true;
  // The biggest room needs a way in too where the floor has stairs (White Knight's 4F was shut off from its own stair).
  const ok = k => C[k].out || C[k].stairs || C[k].lock || (k === main && !F.flights.length);
  const mine = (spots[F.map] || []).filter(s => s[6] === F.floor && F.shapes.some(sh => inside(s[2], s[4], sh)));
  let dark = 0, on = 0; const shut = {};
  for (const s of mine) {
    // on a wall (posters), or on, in or under a thing the user named: no door to look for
    if (ON_WALLS.some(([m, f, x, z]) => m === F.map && f === F.floor && Math.hypot(x - s[2], z - s[4]) < 0.5) || F.things.some(([, t]) => nearRing(s[2], s[4], t[0], 0.4) || inside(s[2], s[4], t))) { on++; continue; }
    const inDark = F.dark.some(d => inside(s[2], s[4], d));
    if (inDark) dark++;
    let k = comp[id(s[2], s[4])]; if (!k) k = [...near(s[2], s[4], 0.5)][0];
    if (!k) { console.log(`  INWALL ${F.map} ${F.name} ${F.floor}: ${s[0]} "${s[1]}" ${s[2]},${s[4]}`); continue; }
    if (inDark) console.log(`  DARK ${F.map} ${F.name} ${F.floor}: ${s[0]} "${s[1]}" ${s[2]},${s[4]} y ${s[3]}${!ok(k) ? ' NO WAY IN' : ''}`);
    if (!ok(+k)) (shut[k] ||= []).push(s);
  }
  for (const [k, ss] of Object.entries(shut)) { const c = C[k]; console.log(`  SHUT ${F.map} ${F.name} ${F.floor}: room ${(c.n * G * G).toFixed(1)} m2 round ${(x0 + c.sx / c.n * G).toFixed(1)},${(z0 + c.sz / c.n * G).toFixed(1)}: ${ss.map(s => `${s[0]} "${s[1]}" ${s[2]},${s[4]}`).join('; ')}`); }
  // Rooms with no way in and no loot either: a doorway may be missing there too.
  C.forEach((c, k) => { if (k && !ok(k) && !shut[k] && c.n * G * G >= 3) { const x = x0 + c.sx / c.n * G, z = z0 + c.sz / c.n * G; console.log(`  EMPTY ${F.map} ${F.name} ${F.floor}: room ${(c.n * G * G).toFixed(1)} m2 round ${x.toFixed(1)},${z.toFixed(1)}${F.dark.some(d => inside(x, z, d)) ? ' dark' : ''}`); } });
  console.log(`SHUTLOOT ${F.map} | ${F.name} | ${F.floor} | spots ${mine.length} | in rooms with no way in ${Object.values(shut).flat().length} | in dark parts ${dark} | on things or walls ${on}`);
}
