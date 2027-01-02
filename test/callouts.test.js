'use strict';
// Extract names round the map: where they stand (public/callouts.js), without a browser.
const test = require('node:test');
const assert = require('node:assert');
const { layoutNames, CALL } = require('../public/callouts.js');

const over = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
const onMap = (s, m) => s.x < m.r && s.x + s.w > m.l && s.y < m.b && s.y + s.h > m.t;
const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const cross = (a, b) => { const [p, q, r, s] = [a.slice(0, 2), a.slice(2), b.slice(0, 2), b.slice(2)]; return side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0; };
const crossings = out => out.flatMap((a, i) => out.slice(i + 1).filter(b => a && b && cross(a.line, b.line))).length;
let seed = 11;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const some = (n, m, extra) => Array.from({ length: n }, () => ({ x: m.l + rnd() * (m.r - m.l), y: m.t + rnd() * (m.b - m.t), w: 80 + Math.round(rnd() * 110), h: rnd() < 0.5 ? 18 : 34, ...extra }));
const clean = (out, W, H) => {
  const on = out.filter(Boolean);
  on.forEach((a, i) => { assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, 'in the window'); on.slice(i + 1).forEach(b => assert.ok(!over(a, b), 'no name over another')); });
};

test('a wide window: every name is off the map, apart from the others, and hardly a line crosses', () => {
  const map = { l: 514, t: 75, r: 1756, b: 1271 };
  for (let i = 0; i < 6; i++) {
    const out = layoutNames({ w: 2270, h: 1346, map, items: some(27, map) });
    clean(out, 2270, 1346);
    assert.ok(out.every(s => s && !onMap(s, map) && !s.beside), 'all off the map');
    assert.ok(crossings(out) <= 2, `${crossings(out)} lines cross`);
  }
});

test('a name with room straight beside the map gets a level line to the nearer side', () => {
  const [a, b] = layoutNames({ w: 1600, h: 900, map: { l: 400, t: 20, r: 1200, b: 880 }, items: [{ x: 450, y: 300, w: 120, h: 20 }, { x: 1100, y: 500, w: 120, h: 20 }] });
  assert.ok(a.x + a.w === 400 - CALL.off && Math.abs(a.line[3] - 300) < 1);
  assert.ok(b.x === 1200 + CALL.off && Math.abs(b.line[3] - 500) < 1);
});

test('zoomed in, a name stands by its sign and never on it; one out of view has none', () => {
  const items = [{ x: 600, y: 400, w: 120, h: 34 }, { x: 5, y: 5, w: 120, h: 34 }, { x: -40, y: 300, w: 120, h: 34 }];
  const [mid, corner, out] = layoutNames({ w: 1200, h: 800, map: { l: -900, t: -700, r: 2400, b: 1800 }, items });
  assert.ok(mid.beside && Math.hypot(mid.line[2] - 600, mid.line[3] - 400) < 30 && !over(mid, { x: 595, y: 395, w: 10, h: 10 }));
  assert.ok(corner && corner.x >= 0 && corner.y >= 0 && !over(corner, { x: 0, y: 0, w: 10, h: 10 }));
  assert.equal(out, null);
});

test('a phone: names go over and under the map, PMC ones first, the rest wait', () => {
  const map = { l: 10, t: 183, r: 380, b: 539 };
  const items = [...some(14, map, { rank: 1 }), ...some(16, map, { rank: 0 })];
  const out = layoutNames({ w: 390, h: 722, map, items });
  clean(out, 390, 722);
  assert.ok(out.every(s => !s || !onMap(s, map)));
  const got = rank => out.filter((s, i) => s && items[i].rank === rank).length;
  assert.ok(got(1) >= 12 && got(1) / 14 > got(0) / 16, `${got(1)} of 14 PMC, ${got(0)} of 16 others`);
});

test("this raid's own always have a name, and the buttons on the map stay clear", () => {
  const map = { l: 0, t: 0, r: 390, b: 722 }, zoom = { x: 10, y: 10, w: 34, h: 64 };
  const items = [...some(12, map, { must: true }), ...some(12, map)];
  const out = layoutNames({ w: 390, h: 722, map, items, blocked: [zoom] });
  items.forEach((it, i) => { if (it.must) assert.ok(out[i], 'has its name'); if (out[i]) assert.ok(!over(out[i], zoom), 'off the zoom buttons'); });
});

test("one of this raid's own under a floor picker still gets its name", () => {
  const picker = { x: 200, y: 0, w: 190, h: 400 };
  const [s] = layoutNames({ w: 390, h: 722, map: { l: 0, t: 0, r: 390, b: 722 }, items: [{ x: 300, y: 200, w: 150, h: 40, must: true }], blocked: [picker] });
  assert.ok(s && !over(s, picker));
});

test('the same marks give the same places every time, and quickly', () => {
  const map = { l: 46, t: 161, r: 1264, b: 776 }, ask = { w: 1310, h: 937, map, items: some(32, map), marks: some(200, map).map(p => ({ x: p.x, y: p.y, r: 9, cost: 25 })) };
  const one = layoutNames(ask), t = performance.now();
  assert.deepEqual(layoutNames(ask), one);
  assert.ok(performance.now() - t < 1000);
});
