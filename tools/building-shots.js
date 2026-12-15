'use strict';
// Screenshots each building's floor picker on some maps in the Drawing style, so picker problems can be
// matched to Bryan's screenshots. Prints "SHOT <map> <key> <jpeg base64>" lines to the log.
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
