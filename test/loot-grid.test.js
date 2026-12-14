'use strict';
// The loot checker's item finder, run in Node on made-up in-raid screens: plain coloured items with
// frames and a short name in several grids at their own offsets (pockets, rig slots, a backpack,
// a body and a crate), gear slots that aren't a grid, and checks with a box around the mouse.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), vm = require('vm');
const root = require('path').join(__dirname, '..', 'public') + '/';
const stub = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'checked' || k === 'hidden' ? false : stub), apply: () => stub, set: () => true });
const ctx = { console, Math, Date, performance: { now: () => Date.now() }, Float32Array, Float64Array, Uint16Array, Int32Array, Uint8Array, Map, Set, Promise, setTimeout, JSON, Number, String, Array, Object, Infinity, isFinite,
  $: () => stub, document: { querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: () => stub }, window: {}, localStorage: { getItem: () => null, setItem() {} }, location: { href: 'http://x/' }, app: {} };
vm.createContext(ctx);
for (const f of ['stash.js', 'loot.js']) vm.runInContext(fs.readFileSync(root + f, 'utf8').replace(/^'use strict';/, ''), ctx, { filename: f });

function scene(cell, W, H, seed) {
  let s = seed * 7919; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const px = new Uint8ClampedArray(W * H * 4);
  const rect = (x, y, w, h, r, g, b) => { for (let yy = Math.max(0, y | 0); yy < Math.min(H, (y + h) | 0); yy++) for (let xx = Math.max(0, x | 0); xx < Math.min(W, (x + w) | 0); xx++) { const q = (yy * W + xx) * 4; px[q] = r; px[q + 1] = g; px[q + 2] = b; px[q + 3] = 255; } };
  const stroke = (x, y, w, h, c) => { rect(x, y, w, 1, c, c + 3, c + 5); rect(x, y + h - 1, w, 1, c, c + 3, c + 5); rect(x, y, 1, h, c, c + 3, c + 5); rect(x + w - 1, y, 1, h, c, c + 3, c + 5); };
  rect(0, 0, W, H, 11, 12, 13);
  let gy = cell * 1.2;
  for (const [w, h] of [[2, 2], [2, 2], [2, 2], [3, 3], [5, 2], [5, 2]]) { stroke(40, gy, w * cell * 0.95, h * cell * 0.75, 58); gy += h * cell * 0.75 + cell * 0.55; if (gy > H - 2 * cell) break; }
  const gx0 = Math.round(W * 0.27), lootX = Math.round(W * 0.66);
  const grids = [
    [gx0, Math.round(cell * 1.3), 1, 1], [gx0 + cell + 5, Math.round(cell * 1.3), 1, 1], [gx0 + 2 * cell + 10, Math.round(cell * 1.3), 1, 1], [gx0 + 3 * cell + 15, Math.round(cell * 1.3), 1, 1],
    [gx0, Math.round(cell * 2.9), 1, 2], [gx0 + cell + 7, Math.round(cell * 2.9), 1, 2], [gx0 + 2 * cell + 14, Math.round(cell * 2.9), 1, 2], [gx0 + 3 * cell + 21, Math.round(cell * 2.9), 2, 2], [gx0 + 5 * cell + 28, Math.round(cell * 2.9), 2, 2],
    [gx0 + 3, Math.round(cell * 5.6), 5, 6], [lootX, Math.round(cell * 1.4), 6, 5], [lootX + 9, Math.round(cell * 7.4), 7, 4],
  ];
  const placed = [];
  for (const [sx, sy, cols, rows] of grids) {
    if (sx + cols * cell >= W || sy + rows * cell >= H) continue;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { rect(sx + i * cell, sy + j * cell, cell, cell, 18, 20, 22); for (let k = 0; k < 25; k++) { const v = 22 + rnd() * 5; rect(sx + i * cell + rnd() * cell, sy + j * cell + rnd() * cell, 2, 2, v, v, v); } }
    for (let i = 0; i <= cols; i++) rect(sx + i * cell, sy, 1, rows * cell + 1, 44, 47, 49);
    for (let j = 0; j <= rows; j++) rect(sx, sy + j * cell, cols * cell + 1, 1, 44, 47, 49);
    const used = Array.from({ length: rows }, () => new Array(cols).fill(false));
    for (let t = 0; t < Math.max(1, Math.round(cols * rows * 0.35)); t++) {
      const [w, h] = [[1, 1], [1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 2]][Math.floor(rnd() * 7)];
      if (w > cols || h > rows) continue;
      let spot = null;
      for (let k = 0; k < 20 && !spot; k++) { const i = Math.floor(rnd() * (cols - w + 1)), j = Math.floor(rnd() * (rows - h + 1)); let free = true; for (let y = j; y < j + h && free; y++) for (let x = i; x < i + w; x++) if (used[y][x]) free = false; if (free) spot = [i, j]; }
      if (!spot) continue;
      for (let y = spot[1]; y < spot[1] + h; y++) for (let x = spot[0]; x < spot[0] + w; x++) used[y][x] = true;
      const X = sx + spot[0] * cell, Y = sy + spot[1] * cell, pw = w * cell, ph = h * cell;
      const base = [30 + rnd() * 40, 30 + rnd() * 40, 30 + rnd() * 40];
      rect(X, Y, pw, ph, ...base);
      for (let k = 0; k < 12 * w * h; k++) rect(X + 4 + rnd() * (pw - 16), Y + cell * 0.3 + rnd() * (ph - cell * 0.4), 3 + rnd() * cell * 0.3, 3 + rnd() * cell * 0.2, rnd() * 200, rnd() * 200, rnd() * 200);
      for (let k = 0; k < 4; k++) rect(X + pw - 6 - k * 7, Y + 4, 4, cell * 0.14, 210, 210, 210);
      stroke(X, Y, pw, ph, 92);
      placed.push({ x: X, y: Y, w, h });
    }
  }
  return { px, placed };
}


const around = vm.runInContext('itemAround', ctx);
for (const [cell, W, H, seed] of [[63, 1920, 1080, 1], [84, 2560, 1440, 2], [63, 1920, 1080, 3]]) {
  test(`loot grids: whole screen ${W}x${H}, and the item under the mouse`, () => {
    const { px, placed } = scene(cell, W, H, seed);
    const a = ctx.analyseLootPixels(px, W, H);
    const { found } = ctx.findLootItems(a, cell);
    const near = (f, p, dx = 0, dy = 0) => Math.abs(f.x + dx - p.x) <= cell / 3 && Math.abs(f.y + dy - p.y) <= cell / 3;
    const right = placed.filter(p => found.some(f => near(f, p) && f.w === p.w && f.h === p.h)).length;
    const extra = found.filter(f => !placed.some(p => near(f, p))).length;
    assert.ok(right >= placed.length * 0.9, `scan found ${right} of ${placed.length}`);
    assert.ok(extra <= 1, `${extra} things found that aren't items`);
    let ok = 0;
    let s = 5; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (const p of placed) {
      const cx = Math.round(p.x + p.w * cell * (0.2 + 0.6 * rnd())), cy = Math.round(p.y + p.h * cell * (0.2 + 0.6 * rnd()));
      const w = Math.round(cell * 14), h = Math.round(cell * 8);
      const left = Math.max(0, Math.min(W - w, cx - (w >> 1))), top = Math.max(0, Math.min(H - h, cy - (h >> 1)));
      const sub = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) sub.set(px.subarray(((top + y) * W + left) * 4, ((top + y) * W + left + w) * 4), y * w * 4);
      const b = ctx.analyseLootPixels(sub, w, h);
      const cur = { x: cx - left, y: cy - top };
      const f = ctx.findLootItems(b, cell).found.find(o => cur.x >= o.x && cur.x < o.x + o.pw && cur.y >= o.y && cur.y < o.y + o.ph) || around(b, cur, cell);
      if (f && near(f, p, left, top) && f.w === p.w && f.h === p.h) ok++;
    }
    assert.ok(ok >= placed.length * 0.9, `under the mouse: ${ok} of ${placed.length}`);
  });
}

test('loot grids: a single pocket found by its frame alone', () => {
  const W = 400, H = 300, L = 63;
  const px = new Uint8ClampedArray(W * H * 4).fill(12);
  const set = (x, y, v) => { const q = (y * W + x) * 4; px[q] = px[q + 1] = px[q + 2] = v; };
  for (let k = 0; k <= L; k++) { set(100 + k, 80, 95); set(100 + k, 80 + 2 * L, 95); }
  for (let k = 0; k <= 2 * L; k++) { set(100, 80 + k, 95); set(100 + L, 80 + k, 95); }
  const f = around(ctx.analyseLootPixels(px, W, H), { x: 130, y: 150 }, L);
  assert.deepStrictEqual([f.x, f.y, f.w, f.h], [100, 80, 1, 2]);
});
