'use strict';
// Writes lib/own-maps.json: the app's own copy of the floor list its drawings were made for, one entry per map
// (floor names, heights and map scale, from tarkov.dev's maps list). lib/own-maps.js falls back on it.
// Usage: node tools/own-maps.js maps.json   (run again whenever a drawing is redone for a newer list)
const fs = require('fs');
const path = require('path');
const list = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = [];
for (const g of list) {
  const maps = (g.maps || []).filter(m => m.projection === 'interactive').map(({ _heightRange, ...m }) => m);
  if (maps.length) out.push({ normalizedName: g.normalizedName, maps });
}
const text = '[\n' + out.map(g => JSON.stringify(g)).join(',\n') + '\n]\n';
fs.writeFileSync(path.join(__dirname, '..', 'lib', 'own-maps.json'), text);
console.log(`${out.length} maps, ${text.length} bytes`);
