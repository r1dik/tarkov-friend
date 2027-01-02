'use strict';
// Screenshots each building's floor picker on some maps in the Drawing style, so picker problems can be
// matched to the user's screenshots. Prints "SHOT <map> <key> <jpeg base64>" lines to the log.
// Usage: SHOT_MAPS=customs node tools/building-shots.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  for (const name of (process.env.SHOT_MAPS || 'customs').split(',')) {
    await page.select('#map-select', name);
    await new Promise(r => setTimeout(r, 1500));
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.svgInner || !metaFor(app.viewMap).svgPath, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2500));
    if (process.env.SHOT_OVERVIEW) {
      console.log(`TILES ${name} ${JSON.stringify(await page.evaluate(async () => { const m = metaFor(app.viewMap); const out = {}; for (const l of [{ name: 'ground', tilePath: m.tilePath }, ...floorsOf(m)].slice(0, 4)) { if (!l.tilePath) continue; for (const z of [0, 1, 2, 3]) { try { const r = await fetch(l.tilePath.replace('{z}', z).replace('{x}', 0).replace('{y}', 0)); out[`${l.name} z${z}`] = r.status; } catch (e) { out[`${l.name} z${z}`] = String(e.message).slice(0, 40); } } } return { maxZoom: m.maxZoom, minZoom: m.minZoom, tileSize: m.tileSize, out }; }))}`);
      console.log(`META ${name} ${JSON.stringify(await page.evaluate(() => { const m = metaFor(app.viewMap); return { svg: m.svgPath || null, tile: m.tilePath || null, bounds: m.bounds, layers: floorsOf(m).map(l => ({ name: l.name, svg: l.svgLayer || null, tile: l.tilePath || null, h: (l.extents || []).map(e => e.height) })) }; }))}`);
      // The whole map in four quarters, big enough to judge the drawing.
      const b = await page.evaluate(() => { const bb = toBounds(metaFor(app.viewMap).bounds); return [bb.getSouth(), bb.getWest(), bb.getNorth(), bb.getEast()]; });
      await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds), { animate: false }));
      await new Promise(r => setTimeout(r, 2000));
      { const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
        console.log(`SHOT ${name} overview_all null ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: rect })}`); }
      if (process.env.SHOT_OVERVIEW === 'all') continue;
      const [s0, w0, n0, e0] = b, hz = (n0 - s0) / 2, hx = (e0 - w0) / 2;
      for (const [i, [s1, w1]] of [[s0 + hz, w0], [s0 + hz, w0 + hx], [s0, w0], [s0, w0 + hx]].entries()) {
        await page.evaluate((a, c, d, e) => mapView.map.fitBounds(L.latLngBounds([a, c], [d, e]), { animate: false }), s1, w1, s1 + hz, w1 + hx);
        await new Promise(r => setTimeout(r, 1800));
        const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
        console.log(`SHOT ${name} overview_q${i} null ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: rect })}`);
      }
      continue;
    }
    const each = !!process.env.SHOT_FLOORS;  // also a shot of every floor of every picker, the whole-map one too
    const blds = await page.evaluate(each => mapView.buildings.filter(b => each || !b.whole).map(b => ({ key: b.key, whole: !!b.whole, box: b.box, floors: b.order?.map(i => i) })), each);
    console.log(`${name}: ${blds.length} pickers: ${blds.map(b => b.key).join(' | ')}`);
    for (const b of blds) {
      await page.evaluate(b => {
        if (!b.box) { mapView.map.fitBounds(mapView.bounds || mapView.map.getBounds(), { animate: false }); return; }  // a whole-map picker has no box
        const pad = 35, bb = L.latLngBounds([b.box.z0 - pad, b.box.x0 - pad], [b.box.z1 + pad, b.box.x1 + pad]);
        mapView.map.fitBounds(bb, { animate: false });
      }, b);
      await new Promise(r => setTimeout(r, 1500));
      const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      for (const fl of each ? b.floors : [null]) {
        if (fl != null) {
          await page.evaluate((key, fl) => [...document.querySelectorAll('button[data-bld]')].find(e => e.dataset.bld === key && e.dataset.fl === String(fl))?.click(), b.key, fl);
          await new Promise(r => setTimeout(r, 1200));
        }
        const jpg = await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 50, clip: rect });
        console.log(`SHOT ${name} ${b.key.replace(/\s+/g, '_')}${fl != null ? `_f${fl}` : ''} ${JSON.stringify(b.box)} ${jpg}`);
      }
    }
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
