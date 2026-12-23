'use strict';
// Every light room of the buildings drawn by hand on Reserve and Customs can be walked to from the rest of its floor,
// or from outside, a stair or a locked door (the user, Dec 23: rooms drawn right, with their doors). The rooms his map
// itself shows with no doorway are listed here with why.
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const KNOWN = [
  ['customs USEC building 2nd Floor', 566, -85],   // the north rooms: his map draws no door at the top of their stairs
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
test('no floor is hidden under a solid wall', () => {
  global.window = {};
  require('../public/traced-floors.js');
  const area = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  for (const t of window.TRACED_FLOORS) for (const w of t.walls || []) assert.ok(w.length > 1 || area(w[0]) < 100, `${t.map} ${t.names[0]} ${t.floor}: a solid ${Math.round(area(w[0]))} m2 wall`);
});
