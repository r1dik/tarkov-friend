'use strict';
// Writes public/gunpoints.js and tools/gun-marks.json from what tools/gun-points.js printed. Usage: node tools/gun-points-save.js LOG
const fs = require('fs'), path = require('path');
// Looked over by eye: here the picture match took the wrong part of the gun, so these builds' pictures aren't used.
const WRONG = new Set(['M16A1 Mk.12 mod.0', 'M4A1 Space Trooper', 'M1A 2k18 NY', 'OP-SKS TA11D', 'SKS Tactical', 'MP-155 Ultima', 'M700 AICS']);
const out = {}, log = fs.readFileSync(process.argv[2], 'utf8').split('\n'), used = new Set();
for (const l of log) {
  if (l.startsWith('MARKS ')) fs.writeFileSync(path.join(__dirname, 'gun-marks.json'), '{\n' + Object.entries(JSON.parse(l.slice(6))).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(',\n') + '\n}\n');
  if (!l.startsWith('PT ')) continue;
  const [name, id, , p] = JSON.parse(l.slice(3));
  if (WRONG.has(name)) { used.add(name); continue; }
  // A gas block carried onto the muzzle: the handguard in this picture is a shorter one.
  if (p.gb && p.mz && p.gb[0] < p.mz[0] + 12) delete p.gb;
  out[id] = [name, { ...p, a: p.a[0] }];
}
for (const n of WRONG) if (!used.has(n)) console.log('not in the log:', n);
fs.writeFileSync(path.join(__dirname, '../public/gunpoints.js'), `'use strict';
// Where each kind of part sits on tarkov.dev's pictures of guns, in thousandths of the picture, by ready-made build. Read off by
// eye on each gun's standard build and carried to its other builds by tools/gun-points.js; made by tools/gun-points-save.js.
// a: the picture's width over its height; b: the box around the gun; then mz muzzle, br barrel, gb gas block, hg handguard (a box),
// fs/rs front and rear sight, sc scope, rc receiver, ch/c2 charging handle, mg magazine, pg pistol grip, st stock, fg foregrip,
// tc tactical, mt/m2/m3 mounts, bp bipod, tr trigger, hm hammer, ct catch.
const GUN_POINTS = {
${Object.entries(out).map(([id, [name, p]]) => `  '${id}': ${JSON.stringify(p).replace(/"/g, '')}, // ${name}`).join('\n')}
};
if (typeof module === 'object') module.exports = GUN_POINTS;
`);
console.log(Object.keys(out).length, 'pictures');
