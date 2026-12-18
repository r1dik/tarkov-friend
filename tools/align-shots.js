'use strict';
// Checks the app's drawn Interchange mall floors against tarkov.dev's own floor pictures and drawing, with
// tarkov.dev's loot, key and lock spots on top (Bryan, Dec 18: Ultra Med's loot showed in the next store).
// Runs in CI with real Chrome and live tarkov.dev data. Prints MAP_ALIGN_<n>_JPG <base64> pictures.
// Usage: node tools/align-shots.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  await page.select('#map-select', 'interchange');
  await new Promise(r => setTimeout(r, 3000));
  const spots = await page.evaluate(async () => {
    const v = await fetch('/api/maps/valuables?mode=regular&map=interchange&min=0').then(x => x.json()).catch(() => ({}));
    const ic = app.maps.find(m => m.normalizedName === 'interchange');
    return { loose: (v.spots || []).map(l => l.position), locks: (ic?.locks || []).map(l => ({ p: l.position, n: l.keyName })) };
  });
  console.log(`Align: ${spots.loose.length} loose spots, ${spots.locks.length} locks`);
  const meta = await page.evaluate(() => floorsOf(metaFor('interchange')).map((l, i) => ({ i, name: l.name, svg: l.svgLayer, tile: !!l.tilePath })));
  console.log('Align: Interchange floors ' + JSON.stringify(meta));
  const shots = [
    ['ULTRA', 25, 55, 85, 30],
    ['SOUTH', -10, 75, 105, 15],
    ['KIBA', -55, -60, 30, -5],
    ['EMERCOM', -15, -140, 60, -80],
    ['MID', -80, -180, 110, -100],
    ['IDEA', -110, -320, 40, -190],
  ];
  let n = 0;
  for (const style of ['svg']) {
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style);
    await new Promise(r => setTimeout(r, 3000));
    for (const fl of meta.filter(l => /2nd|3rd|1st/i.test(l.name))) {
      const drawn = fl.name;
      const y = fl.name === '2nd Floor' ? [26, 33] : [33, 42];
      await page.evaluate((fi, drawn, y, spots) => {
        for (const b of mapView.buildings) if (b.floors.includes(fi)) mapView.floorSel.set(b.key, fi);
        applyFloorDrawing(); applyFloorDim();
        if (typeof drawHandFloors === 'function' && mapView.svgInner) drawHandFloors();
        mapView.handLayer?.remove();
        if (window._al) window._al.remove();
        const g = window._al = L.layerGroup().addTo(mapView.map);
        const ll = pts => pts.map(([x, z]) => [z, x]);
        for (const t of (window.TRACED_FLOORS || []).filter(t => t.map === 'interchange' && t.floor === drawn)) {
          for (const w of t.walls || []) for (const r of (Array.isArray(w[0][0]) ? w : [w])) L.polygon(ll(r), { color: '#00e5ff', weight: 1, fill: false, interactive: false }).addTo(g);
          for (const [nm, x, z] of t.shopNames || []) L.marker([z, x], { icon: L.divIcon({ className: '', html: `<span style="color:#0ff;font:bold 10px sans-serif;text-shadow:0 0 2px #000">${nm}</span>` }), interactive: false }).addTo(g);
        }
        for (const p of spots.loose) if (p.y >= y[0] && p.y < y[1]) L.circleMarker([p.z, p.x], { radius: 3, color: '#ff2050', weight: 1, fillOpacity: 1, interactive: false }).addTo(g);
        for (const l of spots.locks) if (l.p.y >= y[0] && l.p.y < y[1]) L.circleMarker([l.p.z, l.p.x], { radius: 5, color: '#ffd000', weight: 2, fillOpacity: 0.3, interactive: false }).bindTooltip(l.n || '', { permanent: true, className: '' }).addTo(g);
      }, fl.i, drawn, y, spots);
      for (const [label, x0, z0, x1, z1] of shots) {
        if (fl.name !== '3rd Floor' && label === 'ULTRA') continue;
        await page.evaluate((x0, z0, x1, z1) => mapView.map.fitBounds(L.latLngBounds([z0, x0], [z1, x1])), x0, z0, x1, z1);
        await new Promise(r => setTimeout(r, 2500));
        console.log(`MAP_ALIGN_${n++}_JPG ${style} ${fl.name} ${label} ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
      }
    }
  }
  // Every map's drawing: which groups hold stairs, ramps, escalators and ladders (Bryan, Dec 18: one stair look everywhere).
  for (const name of await page.$$eval('#map-select option', o => o.map(x => x.value))) {
    await page.select('#map-select', name);
    await page.waitForFunction(() => mapView.svgInner, { timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1500));
    const info = await page.evaluate(() => {
      const svg = mapView.svgInner;
      const ids = svg ? [...svg.querySelectorAll('g[id]')].map(g => g.id) : [];
      const st = ids.filter(id => /stair|ramp|escal|ladder|step/i.test(id)).map(id => `${id}(${svg.querySelector(`[id="${CSS.escape(id)}"]`).querySelectorAll('path,rect,polygon,polyline,line').length})`);
      const traced = (window.TRACED_FLOORS || []).filter(t => t.map === app.viewMap);
      const D = window.DRAWN_MAPS?.[app.viewMap];
      return { svg: !!svg, stairGroups: st, tracedFlights: traced.reduce((n, t) => n + (t.flights || []).length, 0), tracedMarks: traced.reduce((n, t) => n + (t.stairs || []).length, 0),
        drawnStairs: D ? Object.values(D.stairs || {}).reduce((n, a) => n + a.length, 0) : 0, allIds: ids.slice(0, 80).join(',') };
    });
    console.log(`Stairs on ${name}: ${JSON.stringify(info)}`);
  }
  await browser.close();
})().catch(e => { console.log('align failed: ' + e.message); process.exit(0); });
