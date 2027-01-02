'use strict';
// Pictures of every floor of a map the app draws whole, zoomed to that floor (End of the Line, Dec 29).
// Usage: node tools/line-shots.js http://localhost:7399 /path/to/chrome     LINE_MAP=end-of-the-line
const puppeteer = require('puppeteer-core');
(async () => {
  const [base, chrome] = process.argv.slice(2), want = process.env.LINE_MAP || 'end-of-the-line';
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  await page.evaluate(() => document.querySelector('[data-tab="map"]')?.click());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const shot = async n => { const b = await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }); for (let i = 0; i < b.length; i += 20000) { console.log(`LS ${n} ${b.slice(i, i + 20000)}`); await wait(15); } };
  await page.select('#map-select', want); await wait(2500);
  console.log('INFO', JSON.stringify(await page.evaluate(() => ({ note: document.querySelector('#map-note').innerText, style: document.querySelector('#style-field').hidden, order: mapView.buildings[0]?.order, credit: document.querySelector('.leaflet-control-attribution')?.innerText }))));
  await shot('whole');
  const order = await page.evaluate(() => mapView.buildings[0].order);
  for (const fl of order) {
    const label = await page.evaluate(fl => {
      const b = [...document.querySelectorAll('button[data-bld]')].find(b => Number(b.dataset.fl) === fl); b.click();
      const f = window.DRAWN_MAPS[app.viewMap].floors[fl < 0 ? 'ground' : floorsOf(metaFor(app.viewMap))[fl].name];
      mapView.map.fitBounds(L.latLngBounds(f.slabs.flat(2).map(([x, z]) => [z, x])).pad(0.03), { animate: false });
      return b.textContent.trim();
    }, fl);
    await wait(900);
    await shot(`f${fl}_${label.replace(/\W+/g, '_')}`);
  }
  // Every style a map can be opened in, with the one before it left picked.
  for (const s of ['plain', 'tile', 'svg']) {
    await page.select('#map-select', 'customs'); await wait(800); await page.select('#map-style', s); await wait(800);
    await page.select('#map-select', want); await wait(1200);
    console.log(`STYLE ${s}`, await page.evaluate(() => mapView.map.getPane('tf-drawn')?.querySelectorAll('path').length));
  }
  console.log('ERRORS', JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
