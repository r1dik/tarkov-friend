'use strict';
// Which loot spots lie in rooms the app draws dark (closed) on Interchange's mall floors? A closed room with loot in it
// may not be closed. Usage: node tools/dark-loot.js http://localhost:7399
global.window = {};
require('../public/traced-floors.js');
const inside = (x, z, rings) => { let c = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > z) !== (r[j][1] > z) && x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
(async () => {
  const base = process.argv[2];
  let spots = [];
  for (let i = 0; i < 20 && !spots.length; i++) {
    const r = await fetch(`${base}/api/maps/valuables?mode=regular&map=interchange&min=1`).then(r => r.json()).catch(e => ({ error: e.message }));
    spots = r.spots || [];
    if (!spots.length) { console.log('waiting', JSON.stringify(r).slice(0, 200)); await new Promise(r => setTimeout(r, 3000)); }
  }
  const floorOf = y => y < 25 ? 'Ground' : y < 32.9 ? '2nd Floor' : '3rd Floor';
  const mall = window.TRACED_FLOORS.filter(e => e.map === 'interchange' && e.names[0] === 'mall');
  const count = {};
  for (const s of spots) {
    const { x, y, z } = s.position, e = mall.find(e => e.floor === floorOf(y)), k = e?.floor;
    if (!e || !e.shapes.some(sh => inside(x, z, sh))) continue;
    count[k] = (count[k] || 0) + 1;
    if (e.dark.some(d => inside(x, z, d))) console.log(`DARKLOOT ${k} ${x.toFixed(1)},${z.toFixed(1)} y ${y.toFixed(1)} ${s.items?.[0]?.shortName}`);
    const shut = e.shops.find(sh => inside(x, z, sh));
    if (shut) { const m = shut[0].reduce((a, p) => [a[0] + p[0] / shut[0].length, a[1] + p[1] / shut[0].length], [0, 0]).map(Math.round); console.log(`SHOPLOOT ${k} ${m}`); }
  }
  console.log('DARKLOOT spots on the mall floors', JSON.stringify(count), 'of', spots.length);
})();
