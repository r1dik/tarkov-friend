'use strict';
// Every light room of the buildings drawn by hand on Reserve and Customs can be walked to from the rest of its floor,
// or from outside, a stair or a locked door (the user, Dec 23: rooms drawn right, with their doors). The rooms his map
// itself shows with no doorway are listed here with why.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const KNOWN = [
  ['customs USEC building ground', 563, -55], ['customs USEC building ground', 565, -49], // behind their locked doors
  ['customs boiler 3rd Floor', 117, -73],          // tarkov.dev draws a rim between the catwalks and their stair
  ['reserve White Knight 2nd Floor', 88, -32],     // his map shuts the stair off; the way in is the green doorway on the north roof
  ['reserve Black Bishop ground', -130, -18],      // locked
  ['customs mechanic ground', 93, -165], ['customs mechanic 2nd Floor', 93, -165], // the corner behind the stairs
  ['customs mechanic 2nd Floor', 77, -148],
  ['reserve Black Bishop 2nd Floor', -114, -32],   // its door opens on the hall below
  ['reserve Black Bishop 3rd Floor', -107, -21],
  ['reserve Dome 4th Floor', -8, 173],             // the shaft in the middle
];
test('rooms drawn by hand on Reserve and Customs have a way in', () => {
  const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'tools', 'shut-loot.js')], { encoding: 'utf8' });
  const shut = [...out.matchAll(/^ {2}(?:SHUT|EMPTY) (.+?): room ([\d.]+) m2 round (-?[\d.]+),(-?[\d.]+)( dark)?/gm)]
    .filter(m => /^(reserve|customs) (?!Underground)/.test(m[1]) && !m[5] && !/outbuildings/.test(m[1]))
    .filter(m => !KNOWN.some(([n, x, z]) => n === m[1].replace(/ +/g, ' ') && Math.hypot(x - m[3], z - m[4]) < 3))
    .map(m => m[0].trim());
  assert.deepStrictEqual(shut, []);
});
// Bigger solid blocks the user confirmed as wall (Dec 26: the long strip above White Pawn's basement).
const SOLID = [['reserve', 'Underground', -108, 77.7]];
test('no floor is hidden under a solid wall', () => {
  global.window ||= {};
  require('../public/traced-floors.js');
  const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  for (const t of window.TRACED_FLOORS) for (const w of t.walls || []) assert.ok(w.length > 1 || area(w[0]) < 100 || SOLID.some(([m, n, x, z]) => m === t.map && n === t.names[0] && Math.hypot(...[x, z].map((v, k) => v - w[0].reduce((q, p) => q + p[k], 0) / w[0].length)) < 1), `${t.map} ${t.names[0]} ${t.floor}: a solid ${Math.round(area(w[0]))} m2 wall`);
});

test('the loot the user explained lies on, in or under a drawn thing', () => {
  global.window ||= {};
  require('../public/traced-floors.js');
  const inside = ([x, z], r) => r.reduce((c, a, i) => { const b = r[(i + 1) % r.length]; return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !c : c; }, false);
  const near = ([x, z], r) => inside([x, z], r) || [0, 1, 2, 3, 4, 5, 6, 7].some(i => inside([x + 0.4 * Math.cos(i * Math.PI / 4), z + 0.4 * Math.sin(i * Math.PI / 4)], r));
  const kinds = (map, floor) => (window.TRACED_FLOORS || []).filter(t => t.map === map && t.floor === floor).flatMap(t => t.things || []);
  for (const [map, floor, kind, at] of [
    ['reserve', 'Bunkers', 'boards', [-78.14, 111.86]], ['reserve', 'Bunkers', 'table', [-49.58, 134.79]], ['reserve', 'Bunkers', 'rack', [-57.63, 136]],
    ['reserve', 'Bunkers', 'box', [-119.6, 76.82]], ['reserve', 'Bunkers', 'closet', [-170.4, -5.36]], ['interchange', '2nd Floor', 'lockers', [-65.33, 3.98]], ['interchange', '2nd Floor', 'lockers', [-66.49, -3.52]],
    ['interchange', '2nd Floor', 'lockers', [-69.44, 4.08]], ['interchange', '2nd Floor', 'lockers', [-69, 9.43]], ['interchange', '2nd Floor', 'truck', [-130.84, -228.38]],
  ]) assert.ok(kinds(map, floor).some(([k, [r]]) => k === kind && near(at, r)), `${map} ${floor}: ${kind} at ${at}`);
  // The three strips by White Pawn are solid wall, with the box beside one and not in it (the user, Dec 25 and 26).
  const walls = window.TRACED_FLOORS.find(t => t.map === 'reserve' && t.floor === 'Bunkers').walls, at = p => walls.find(([r]) => inside(p, r));
  const solid = at([-120, 74]);
  for (const p of [[-120, 74], [-104, 70], [-109, 78]]) assert.ok(at(p), `the strip above White Pawn at ${p} is a solid wall`);
  const box = kinds('reserve', 'Bunkers').find(([k]) => k === 'box')[1][0], mid = [0, 1].map(k => (Math.min(...box.map(p => p[k])) + Math.max(...box.map(p => p[k]))) / 2);
  assert.ok(!inside(mid, solid[0]), 'the box stands beside the wall');
});
