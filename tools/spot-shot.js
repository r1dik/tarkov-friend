'use strict';
// A picture of one place on one floor with loot layers on, and which floor each loot spot there is on.
// Usage: SPOT='interchange|3rd Floor|93,50|30' node tools/spot-shot.js http://localhost:7399 /path/to/chrome
// SPOT: map|floor name as tarkov.dev names it (or ground)|x,z centre|half size in metres; several joined by ';'.
const puppeteer = require('puppeteer-core');
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  for (const spec of (process.env.SPOT || '').split(';').filter(Boolean)) {
    const [name, floor, c, r, bname] = spec.split('|');
    const [cx, cz] = c.split(',').map(Number), half = Number(r);
    for (const variant of (process.env.SPOT_VARIANTS || '-').split(',')) {
    if (variant !== '-') await page.evaluate(async v => {
      const e = await (await fetch(`/cmp/${v}.json`)).json();
      const i = window.TRACED_FLOORS.findIndex(t => t.map === e.map && t.floor === e.floor && t.names[0] === e.names[0]);
      window.TRACED_FLOORS[i] = e;
      await showMap(app.viewMap === 'factory' ? 'customs' : 'factory');
    }, variant);
    await page.select('#map-select', name);
    await new Promise(r => setTimeout(r, 1500));
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.buildings && (mapView.svgInner || mapView.drawnOnly), { timeout: 30000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2000));
    const info = await page.evaluate(async (floor, cx, cz, half, bname, layers) => {
      for (const id of layers) { const el = document.getElementById(id); if (el && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change')); } }
      const min = document.getElementById('valuables-min'); if (min) { min.value = [...min.options].map(o => o.value).sort((a, b) => a - b)[0] || min.value; min.dispatchEvent(new Event('change')); }
      const meta = metaFor(app.viewMap), ls = floorsOf(meta);
      const f = floor === 'ground' ? -1 : floor[0] === '#' ? Number(floor.slice(1)) : ls.findIndex(l => l.name === floor);   // #n: by index (a name with a ' breaks the workflow's quoting)
      const b = (bname && mapView.buildings.find(x => x.names?.includes(bname))) || mapView.buildings.find(x => !x.whole && inBox({ x: cx, z: cz }, x.box)) || mapView.buildings.find(x => x.whole);
      if (b) setBuildingFloor(b.key, f);
      // half 0: the whole map, as it opens.
      mapView.map.fitBounds(half ? L.latLngBounds([cz - half, cx - half], [cz + half, cx + half]) : toBounds(meta.bounds), { animate: false });
      await new Promise(r => setTimeout(r, 2500));
      const q = `mode=${encodeURIComponent(app.mode)}&map=${encodeURIComponent(app.viewMap)}`;
      const vals = await api(`/api/maps/valuables?${q}&min=1`);
      const here = (vals.spots || []).filter(s => Math.abs(s.position.x - cx) <= half && Math.abs(s.position.z - cz) <= half);
      const by = {};
      for (const s of here) { const r = floorAt(meta, s.position); const k = r.f < 0 ? 'ground' : ls[r.f].name; (by[k] ||= []).push(`${s.items[0]?.shortName}@${s.position.y.toFixed(1)}`); }
      return { building: b?.key, floorShown: floor, keyLabels: document.querySelectorAll('#map .lkw .lk').length, keyLabelsHidden: document.querySelectorAll('#map .lk-hid').length, spotsByFloor: by };
    }, floor, cx, cz, half, bname, (process.env.SPOT_LAYERS || 'layer-valuables,layer-safes,layer-caches,layer-jackets,layer-cabinets,layer-bpdocs').split(','));
    console.log(`SPOTINFO ${name} ${floor} ${JSON.stringify(info)}`);
    const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    console.log(`SPOTSHOT ${name} ${variant}_${floor.replace(/\s+/g, '_')}_${cx}_${cz} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 65, clip: rect })}`);
    }
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
