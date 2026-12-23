'use strict';
// Labs: seven room edges moved out (0.7 to 1.8 m) to where tarkov.dev places the loot by their walls; its floor
// pictures leave a dark band there. Moves the floor's corner points in a box. Usage: node tools/labs-room-edges.js (once)
const fs = require('fs');
const file = require('path').join(__dirname, '..', 'public', 'drawn-maps.js');
const MOVES = [
  // floor, box x0 z0 x1 z1, axis (0 x, 1 z), new place
  ['Second Level', [-134.7, -336.1, -127.7, -335.8], 1, -334.4],  // the room by the lift stairs, south edge
  ['ground', [-134.9, -335.45, -129.8, -335.2], 1, -333.7],        // the same room a level down
  ['Second Level', [-251.4, -382, -241.4, -381.75], 1, -382.8],    // the two rooms side by side, north edges
  ['Second Level', [-221.3, -382, -211.1, -381.75], 1, -382.8],
  ['ground', [-120.4, -447.1, -120.1, -443.3], 0, -121.6],         // the small end room, west and south edges
  ['ground', [-121.7, -443.6, -118.9, -443.3], 1, -442.35],
  ['ground', [-118.1, -437.3, -118, -433.7], 0, -119.2],           // the recess below it
];
const lines = fs.readFileSync(file, 'utf8').split('\n');
const at = lines.findIndex((l, i) => l.startsWith("Object.assign(window.DRAWN_MAPS['the-lab'], {\"floors\"") && lines[i - 1].includes('labs-redraw.py'));
const [, head, json, tail] = lines[at].match(/^(Object\.assign\(window\.DRAWN_MAPS\['the-lab'\], )(\{.*\})(\);)$/);
const D = JSON.parse(json);
for (const [f, [x0, z0, x1, z1], axis, to] of MOVES) {
  let n = 0;
  for (const s of D.floors[f].slabs) for (const r of s) for (const p of r) if (p[0] >= x0 && p[0] <= x1 && p[1] >= z0 && p[1] <= z1) { p[axis] = to; n++; }
  if (!n) throw new Error(`${f} ${x0},${z0}: no corners there (already moved?)`);
  console.log(f, x0, z0, `${n} corners`);
}
lines[at] = head + JSON.stringify(D) + tail;
fs.writeFileSync(file, lines.join('\n'));
