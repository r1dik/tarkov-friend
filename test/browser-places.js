'use strict';
// Names of camps and big places on every map, in Chrome with live data, in both drawn map styles.
// Usage: node test/browser-places.js http://localhost:7399 /path/to/chrome
// PLACE_SHOTS=map,map (or all) also prints pictures, whole map and zoomed in; PLACE_SEASON=1 on the season character.
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const wait = ms => new Promise(r => setTimeout(r, ms));
const want = (process.env.PLACE_SHOTS || '').split(',').filter(Boolean);
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  const ready = () => page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await ready();
  const mode = async m => { await page.select('#mode-select', m); await page.waitForFunction(m => app.mode === m && app.tasks.length > 100, { timeout: 60000 }, m); };
  await mode(process.env.PLACE_SEASON ? 'pvp-season' : 'regular');
  const shot = async name => { const clip = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }); console.log(`PLACESHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 62, clip })}`); };
  const open = async (map, style) => {
    await page.select('#map-select', map); await wait(150);
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style);
    await page.waitForFunction(() => mapView.svgInner || !metaFor(app.viewMap).svgPath, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds), { animate: false }));
    await wait(900);
  };
  const look = () => page.evaluate(() => {
    const root = document.querySelector('#map').getBoundingClientRect(), all = [...document.querySelectorAll('#map [data-place]')];
    const seen = all.filter(e => getComputedStyle(e).visibility !== 'hidden').map(e => ({ t: e.textContent, r: e.getBoundingClientRect() }));
    const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const exits = [...document.querySelectorAll('#map .ex')].map(e => ({ t: e.textContent, r: e.getBoundingClientRect() }));
    return { names: seen.map(s => s.t), waiting: all.length - seen.length, waits: all.filter(e => getComputedStyle(e).visibility === 'hidden').map(e => e.textContent), row: !document.querySelector('#names-row').hidden,
      off: seen.filter(s => s.r.left < root.left || s.r.right > root.right || s.r.top < root.top || s.r.bottom > root.bottom).map(s => s.t),
      clash: seen.flatMap((a, i) => seen.slice(i + 1).filter(b => over(a.r, b.r)).map(b => `${a.t} on ${b.t}`)),
      twice: seen.map(s => s.t).filter((t, i, a) => a.indexOf(t) !== i),
      covered: seen.filter(s => exits.some(e => { const w = Math.min(e.r.right, s.r.right) - Math.max(e.r.left, s.r.left), h = Math.min(e.r.bottom, s.r.bottom) - Math.max(e.r.top, s.r.top); return w > 0 && h > 0 && w * h > s.r.width * s.r.height * .3; })).map(s => s.t) };
  });
  const maps = await page.$$eval('#map-select option', o => o.map(x => x.value));
  for (const map of maps) for (const style of ['svg', 'plain']) {
    await open(map, style);
    const n = await look(), known = await page.evaluate(() => placesOf(app.viewMap).filter(p => !p.season).length);
    console.log(`Places ${map} ${style}: ${n.names.length} shown, ${n.waiting} wait for zoom${n.waits.length ? ` (${n.waits.join('; ')})` : ''}: ${n.names.join('; ')}${n.covered.length ? ` | under an extract: ${n.covered.join('; ')}` : ''}`);
    if (n.clash.length) errors.push(`${map} ${style}: names over each other: ${n.clash.join('; ')}`);
    if (n.twice.length) errors.push(`${map} ${style}: printed twice: ${n.twice.join('; ')}`);
    if (n.off.length) errors.push(`${map} ${style}: off the map: ${n.off.join('; ')}`);
    if (known && n.names.length + n.waiting < known) errors.push(`${map} ${style}: ${n.names.length} names of ${known}`);
    if (n.waiting > 2) errors.push(`${map} ${style}: ${n.waiting} names don't fit with the whole map in view`);
    if (n.row !== known > 0) errors.push(`${map}: the box for names ${n.row ? 'shows with nothing to hide' : 'is missing'}`);
    if (want.includes(map) || want[0] === 'all') {
      await shot(`${map}_${style}`);
      if (known) { await page.evaluate(() => { const p = placesOf(app.viewMap)[0]; mapView.map.setView([p.z, p.x], mapView.map.getZoom() + 2, { animate: false }); }); await wait(700); await shot(`${map}_${style}_near`); }
    }
  }
  // The box: takes every one of these names away, Reserve's buildings and the mall's stores too, and is remembered.
  await open('reserve', 'svg');
  if (!(await look()).names.includes('White Knight')) errors.push("Reserve's building names are gone");
  await page.click('#layer-names'); await wait(500);
  const count = async m => { if (m) await open(m, 'svg'); return page.$$eval('#map [data-place]', e => e.length); };
  const left = [await count(), await count('interchange'), await count('woods')];
  const pickers = await page.$$eval('#map .ex', e => e.length);
  if (left.some(Boolean) || !pickers) errors.push(`with the box off: ${left} names left, ${pickers} extracts`);
  await page.reload({ waitUntil: 'domcontentloaded' }); await ready();
  await wait(1500);
  if (await page.$eval('#layer-names', e => e.checked)) errors.push('the box is on again after a restart');
  await page.click('#layer-names'); await open('woods', 'svg');
  if (!(await count())) errors.push('the names do not come back');
  // Underground on Reserve and in Factory's tunnels nothing above ground is named.
  await open('reserve', 'svg');
  await page.evaluate(() => { const b = mapView.buildings.find(x => x.whole); setBuildingFloor(b.key, b.order.find(i => i >= 0)); }); await wait(500);
  if (await count()) errors.push('surface names in the Underground view');
  await page.evaluate(() => { const b = mapView.buildings.find(x => x.whole); setBuildingFloor(b.key, -1); });
  await open('factory', 'svg');
  const tun = await page.evaluate(() => { const b = mapView.buildings.find(b => b.order.some(i => /tunnel|basement/i.test(floorsOf(metaFor('factory'))[i]?.name || ''))); if (!b) return floorsOf(metaFor('factory')).map(l => l.name); setBuildingFloor(b.key, b.order.find(i => /tunnel|basement/i.test(floorsOf(metaFor('factory'))[i]?.name || ''))); return document.querySelectorAll('#map [data-place]').length; });
  if (tun !== 0) errors.push(`Factory's tunnels: ${tun}`);
  await page.evaluate(() => { for (const b of mapView.buildings) setBuildingFloor(b.key, -1); });
  // A name never sits on top of a mark, and the UN camp is the season's.
  const z = await page.evaluate(() => [mapView.map.getPane('tf-places').style.zIndex, getComputedStyle(mapView.map.getPane('markerPane')).zIndex].map(Number));
  if (z[0] >= z[1]) errors.push(`names are over the marks: ${z}`);
  for (const [m, un] of [['regular', false], ['pvp-season', true]]) {
    await mode(m); await open('interchange', 'svg');
    const on = await page.evaluate(() => ({ un: [...document.querySelectorAll('#map [data-place]')].some(e => e.textContent === 'UN Camp'), season: app.season?.number }));
    if (on.un !== (un && on.season === 2)) errors.push(`UN Camp on ${m}: ${on.un}`);
    if (un && want.length) await shot('interchange_season');
  }
  await mode('regular'); // as the other checks expect it
  await browser.close();
  if (errors.length) { console.log('FAIL places:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok   names of big places in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
