'use strict';
// Icebreaker with every layer on: for each deck, how many markers show fully, faded or hidden, and the
// floors the app puts the markers on. Usage: node tools/icebreaker-probe.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length > 100, { timeout: 60000 });
  await page.select('#map-select', 'icebreaker');
  await new Promise(r => setTimeout(r, 2000));
  await page.evaluate(() => { for (const k of LAYER_KEYS) { const el = document.getElementById(`layer-${k}`); if (el && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change')); } } });
  await new Promise(r => setTimeout(r, 6000));
  const info = await page.evaluate(() => {
    const meta = metaFor(app.viewMap), ls = floorsOf(meta);
    const by = {};
    for (const { p } of mapView.placed) { const { b, f } = floorAt(meta, p); const k = `${b?.key}|${f < 0 ? 'ground' : ls[f].name}`; by[k] = (by[k] || 0) + 1; }
    const heights = ls.map(l => `${l.name}: ${(l.extents || []).map(e => JSON.stringify(e.height)).join(' ')}`);
    return { placed: mapView.placed.length, by, heights, ground: meta.heightRange, buildings: mapView.buildings.map(b => b.key + ':' + b.order.join(',')) };
  });
  console.log('PROBE ' + JSON.stringify(info));
  const order = await page.evaluate(() => mapView.buildings[0].order);
  for (const fl of order) {
    const where = await page.evaluate(fl => { const btn = document.querySelector(`button[data-fl="${fl}"]`); const r = btn.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: btn.textContent }; }, fl);
    await page.mouse.click(where.x, where.y);
    await new Promise(r => setTimeout(r, 800));
    const c = await page.evaluate(() => { let full = 0, faded = 0, gone = 0; for (const { m } of mapView.placed) { const o = m.options.opacity; if (m.getElement()?.classList.contains('tf-gone') || o === 0) gone++; else if (o < 1) faded++; else full++; } return { full, faded, gone, rooms: document.querySelectorAll('.leaflet-tf-rooms-pane .room-name, .leaflet-tf-rooms-pane span').length }; });
    console.log(`DECK ${where.label}: ${JSON.stringify(c)}`);
    console.log(`PICKSHOT ${String(where.label).replace(/\W+/g, '_')} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 45 })}`);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
