'use strict';
// Pictures of the season 2 document marks and the PMC spawn marks, to look at before a release.
// Usage: SHOTS='factory|3rd Floor|20,39|30|bpdocs;customs||0,0|0|spawns,pmc' node tools/marks-shots.js http://localhost:7399 /path/to/chrome
// Each: map|floor as tarkov.dev names it (empty: ground)|x,z centre|half size in metres (0: whole map)|layers to show (popupN: open the N-th document mark).
const puppeteer = require('puppeteer-core');
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1300, height: 950 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  await page.select('#mode-select', 'pvp-season');
  await page.waitForFunction(() => app.mode === 'pvp-season' && app.season, { timeout: 60000 }).catch(() => console.log('no running season'));
  for (const [i, spec] of (process.env.SHOTS || '').split(';').filter(Boolean).entries()) {
    const [name, floor, c, r, layers] = spec.split('|'), [cx, cz] = c.split(',').map(Number), half = Number(r);
    await page.select('#map-select', name);
    await page.waitForFunction(() => mapView.buildings && (mapView.svgInner || mapView.drawnOnly), { timeout: 20000 }).catch(() => {});
    const info = await page.evaluate(async (floor, cx, cz, half, layers) => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      for (const el of document.querySelectorAll('[id^="layer-"]')) { const on = layers.includes(el.id.slice(6)); if (el.checked !== on) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); } }
      const meta = metaFor(app.viewMap), f = floor ? floorsOf(meta).findIndex(l => l.name === floor) : -1;
      for (const b of mapView.buildings) if ((half ? b.whole || inBox({ x: cx, z: cz }, b.box) : b.whole) && (f < 0 || b.floors.includes(f))) setBuildingFloor(b.key, f);
      // A floor only the picker's own button reaches (Factory's tunnels).
      for (const e of f < 0 ? [] : document.querySelectorAll(`button[data-bld][data-fl="${f}"]`)) if (!half) e.click();
      mapView.map.fitBounds(half ? L.latLngBounds([cz - half, cx - half], [cz + half, cx + half]) : toBounds(meta.bounds), { animate: false });
      await wait(1800);
      // popupN among the layers: the n-th document mark's popup open.
      const pop = layers.find(l => /^popup\d+$/.test(l));
      if (pop) { mapView.layers.bpdocs?.getLayers()[Number(pop.slice(5))]?.openPopup(); await wait(900); }
      const spots = (bpDocsCache.get(`${app.mode}:${app.viewMap}`)?.reported?.spots || []).map(s => `${floorAt(meta, s.position).f < 0 ? 'ground' : floorsOf(meta)[floorAt(meta, s.position).f].name}: ${s.where.slice(0, 40)}`);
      return { mode: app.mode, floors: floorsOf(meta).map(l => l.name), spawns: document.querySelectorAll('#map .spawn').length, docs: document.querySelectorAll('#map .bpdoc').length, note: document.querySelector('#bpdocs-note').textContent, spots };
    }, floor, cx, cz, half, layers.split(','));
    console.log(`MARKS ${i} ${name} ${JSON.stringify(info)}`);
    const rect = await page.$eval(half < 0 ? 'body' : '#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    console.log(`MARKSHOT ${i}_${name}_${(floor || 'ground').replace(/\s+/g, '_')} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 62, clip: rect })}`);
  }
  await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }).then(b => console.log(`MARKSHOT page_whole ${b}`));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
