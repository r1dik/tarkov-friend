'use strict';
// Reserve's underground south (Dec 23), walked on the drawn floor with its walls in the way: every room that isn't dark
// on the user's picture can be reached, D-2's level included, and each of the game's locked doors shuts a room.
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { walk } = require('./helpers/walk');

global.window = global.window || {};
require(path.join(__dirname, '..', 'public', 'traced-floors.js'));
const e = window.TRACED_FLOORS.find(t => t.map === 'reserve' && t.names[0] === 'Underground');
const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const south = e.shapes.filter(s => area(s[0]) > 3000).sort((a, b) => b.length - a.length)[0];
const xs = south[0].map(p => p[0]), zs = south[0].map(p => p[1]);
const box = [Math.min(...xs) - 2, Math.min(...zs) - 2, Math.max(...xs) + 2, Math.max(...zs) + 2];
// The junction is dark on his picture but walked over: a landing with a flight on it. Every other dark room is closed.
const inside = ([x, z], r) => r.reduce((c, a, i) => { const b = r[(i + 1) % r.length]; return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
const mid = r => [0, 1].map(k => r.reduce((s, p) => s + p[k], 0) / r.length);
const floor = { ...e, shapes: [south], dark: e.dark.filter(d => !e.flights.some(([r]) => inside(mid(r), d[0]))) };

// Where the doorway stands for each lock mark of the game's (the marks sit up to 2 m off).
const doorBy = ([x, z]) => {
  let best = null;
  for (const a of e.lines) for (const b of e.lines) if (a !== b) for (const p of a) for (const q of b) {
    const g = Math.hypot(p[0] - q[0], p[1] - q[1]), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d = Math.hypot(m[0] - x, m[1] - z);
    const u = Math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0]), v = Math.atan2(q[1] - p[1], q[0] - p[0]);
    if (g > 0.6 && g < 3.8 && Math.abs(Math.sin(u - v)) < 0.03 && d < 2.2 && (!best || d < best.d)) best = { m, d };
  }
  return best && best.m;
};
const LOCKS = { 'RB-BK': [-157.88, 72.87], 'RB-TB': [-162.77, 65.72], 'RB-GN': [-62.89, 31.46], 'RB-OP': [-68.48, 22.41], 'RB-PKPM': [-120.25, 27.7], 'RB-PKPTS': [-99.61, 16.55] };
const START = [-110, 44];                                                                           // the hall below the command block

test("Reserve's underground south: every lit room is reached, down to D-2", () => {
  walk(floor, START, [], box);
  assert.ok(walk.missed() < 25, `${walk.missed()} m2 of floor cut off`);
  assert.ok(walk.reached(-121, 172), 'D-2');
});

test("Reserve's underground south: each locked door shuts its room", () => {
  walk(floor, START, [], box);
  const all = walk.area();
  for (const [key, at] of Object.entries(LOCKS)) {
    const door = doorBy(at);
    assert.ok(door, `${key}: a doorway by its lock mark`);
    walk(floor, START, [door], box);
    const shut = all - walk.area();
    assert.ok(shut > 14 && shut < 200, `${key} shuts ${shut.toFixed(0)} m2`);
  }
});
