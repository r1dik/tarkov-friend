'use strict';
// Builds the digit pictures in public/digits.js from a Hideout screenshot: node tools/make-digit-templates.js shot.png x,y,digits ...
// Each x,y is the middle of a two-digit level number (like "03") on the screenshot; digits is what it says.
const path = require('path');
const fs = require('fs');
const { readPng } = require('../test/helpers/png');
const src = fs.readFileSync(path.join(__dirname, '../public/digits.js'), 'utf8');
const { hideoutDigits } = require('../public/digits.js');

const [file, ...spots] = process.argv.slice(2);
const img = readPng(file);
const sums = {};
for (const s of spots) {
  const [x, y, text] = s.split(',');
  const found = hideoutDigits.glyphs(img, Number(x) - 45, Number(y) - 22, Number(x) + 45, Number(y) + 22);
  const gl = found.glyphs.filter(g => g.y1 - g.y0 >= 18);
  if (gl.length !== text.length) { console.error(`${s}: found ${gl.length} glyphs`); continue; }
  gl.forEach((g, i) => {
    const d = text[i];
    const cells = hideoutDigits.grid(found, g);
    const aspect = (g.x1 - g.x0 + 1) / (g.y1 - g.y0 + 1);
    const t = sums[d] || (sums[d] = { n: 0, cells: cells.map(() => 0), aspect: 0 });
    t.n++; t.aspect += aspect; cells.forEach((c, k) => { t.cells[k] += c; });
  });
}
const out = {};
for (const [d, t] of Object.entries(sums).sort()) out[d] = { cells: t.cells.map(c => Math.min(9, Math.round((c / t.n) * 9))).join(''), aspect: Math.round((t.aspect / t.n) * 100) / 100 };
console.log(JSON.stringify(out));

