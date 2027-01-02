'use strict';
// Checks the app's drawn Interchange mall floors against tarkov.dev's own floor pictures and drawing, with
// tarkov.dev's loot, key and lock spots on top (the user, Dec 18: Ultra Med's loot showed in the next store).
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
  // Every staircase in the app's one stair look (the user, Dec 18): how many flights each drawing got, and a close look.
  let sn = 0;
  for (const name of ['factory', 'shoreline', 'streets-of-tarkov', 'terminal', 'customs', 'interchange']) {
    await page.select('#map-select', name);
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.svgInner, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2500));
    const info = await page.evaluate(() => {
      const svg = mapView.svgInner;
      const groups = svg ? [...svg.querySelectorAll('g[id]')].filter(g => /^stairs/i.test(g.id)) : [];
      const tags = {};
      for (const g of groups) for (const e of g.querySelectorAll('*')) if (!e.closest('g.tf-stairs')) tags[e.nodeName] = (tags[e.nodeName] || 0) + 1;
      return { made: mapView.svgStairs, groups: groups.map(g => `${g.id}:${g.querySelectorAll('.tf-stairs polygon').length}`), tags };
    });
    console.log(`Stair look on ${name}: ${JSON.stringify(info)}`);
    await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
    await new Promise(r => setTimeout(r, 1200));
    console.log(`MAP_STAIR_${sn++}_JPG ${name} whole x ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
    // Zoom on up to two flights that show on screen.
    for (let k = 0; k < 2; k++) {
      const ok = await page.evaluate(k => {
        const vis = [...document.querySelectorAll('#map .tf-stairs polygon')].map(p => p.getBoundingClientRect()).filter(r => r.width > 0.5 && r.height > 0.5);
        const r = vis[Math.floor(vis.length * (k + 1) / 3)];
        if (!r) return false;
        const map = mapView.map, box = map.getContainer().getBoundingClientRect();
        mapView.map.setView(map.containerPointToLatLng([r.x + r.width / 2 - box.left, r.y + r.height / 2 - box.top]), Math.min(map.getMaxZoom(), map.getZoom() + 3), { animate: false });
        return true;
      }, k);
      if (!ok) break;
      await new Promise(r => setTimeout(r, 1200));
      console.log(`MAP_STAIR_${sn++}_JPG ${name} close ${k} ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
      await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
      await new Promise(r => setTimeout(r, 800));
    }
  }
  // Labs redo (the user, Dec 18): each level with its sectors, room names, stair tags, and the extracts it shows.
  await page.select('#map-select', 'the-lab');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.evaluate(() => { for (const id of ['layer-pmc', 'layer-scav']) { const c = document.getElementById(id); if (!c.checked) c.click(); } });
  await new Promise(r => setTimeout(r, 3000));
  const labFloors = await page.evaluate(() => { const b = mapView.buildings.find(x => x.whole) || mapView.buildings[0]; return b ? { key: b.key, order: b.order } : null; });
  console.log('Labs floors ' + JSON.stringify(labFloors));
  for (const i of labFloors?.order || []) {
    const info = await page.evaluate((key, i) => {
      setBuildingFloor(key, i);
      mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds));
      const meta = metaFor(app.viewMap);
      const ex = (apiMapFor(app.viewMap)?.extracts || []).map(e => `${e.name}@${e.position ? [e.position.x, e.position.y, e.position.z].map(v => Math.round(v * 10) / 10).join(',') : '-'}=${floorName(meta, floorOf(meta, e.position))}`);
      const shown = [...document.querySelectorAll('#map .ex')].filter(e => !e.closest('.tf-gone') && getComputedStyle(e.closest('.leaflet-marker-icon') || e).opacity !== '0').map(e => e.textContent.trim());
      return { floor: floorName(meta, i), names: document.querySelectorAll('#map .room-name').length, tags: document.querySelectorAll('#map .stair-to').length, legend: !!document.querySelector('.sector-legend'), shown, ex };
    }, labFloors.key, i);
    console.log('Labs level ' + JSON.stringify(info));
    await new Promise(r => setTimeout(r, 2000));
    console.log(`MAP_LABS_${i < 0 ? 'G' : i}_JPG ${info.floor} ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 65, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  }
  await browser.close();
})().catch(e => { console.log('align failed: ' + e.message); process.exit(0); });
