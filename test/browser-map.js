'use strict';
// Runs in CI with real Chrome and live tarkov.dev data: opens Shoreline, ticks the new map layers,
// checks bosses, locked doors (with a quest's key), switches, loot spots, PMC spawns and the floor picker.
// Usage: node test/browser-map.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [], pictures404 = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => {
    if (r.status() < 400 || r.url().endsWith('/favicon.ico')) return;
    if (/assets\.tarkov\.dev|tile/.test(r.url())) pictures404.push(`${r.status()} ${r.url()}`); else errors.push(`${r.status()} ${r.url()}`);
  });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length > 100, { timeout: 60000 });
  await page.select('#map-select', 'shoreline');
  for (const k of ['bosses', 'doors', 'switches', 'loot', 'spawns', 'quests']) {
    if (!(await page.$eval(`#layer-${k}`, e => e.checked))) await page.click(`#layer-${k}`);
  }
  // Start a Shoreline quest that needs a key, so its door should turn gold.
  const keyQuest = await page.evaluate(async () => {
    const sh = app.maps.find(m => m.normalizedName === 'shoreline');
    const lockKeys = new Set(sh.locks.map(l => l.keyId).filter(Boolean));
    const ids = t => [...(t.neededKeys || []).flatMap(n => n.keys || []), ...(t.objectives || []).flatMap(o => (o.requiredKeys || []).flat(2))].map(k => (typeof k === 'string' ? k : k?.id));
    const t = app.tasks.find(x => ids(x).some(id => lockKeys.has(id)));
    if (!t) return null;
    await fetch('/api/progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: app.mode, taskId: t.id, status: 'active' }) });
    return t.name;
  });
  if (keyQuest) await page.waitForFunction(n => app.tasks.some(t => t.name === n && app.progress[t.id] === 'active'), { timeout: 15000 }, keyQuest);
  await page.evaluate(() => drawOverlays());
  await new Promise(r => setTimeout(r, 1500));
  const count = sel => page.$$eval(`#map ${sel}`, e => e.length);
  const counts = { bosses: await count('.boss'), doors: await count('.lk'), questDoors: await count('.lk.quest'), switches: await count('.sw'), loot: await count('.loot'), spawns: await count('.spawn') };
  console.log(`Shoreline markers: ${JSON.stringify(counts)}; quest with a key: ${keyQuest || 'none found'}`);
  for (const k of ['bosses', 'doors', 'loot', 'spawns']) if (!counts[k]) errors.push(`no ${k} drawn on Shoreline`);
  if (keyQuest && !counts.questDoors) errors.push(`the door for "${keyQuest}" isn't marked`);
  const bossNames = await page.evaluate(() => [...document.querySelectorAll('#map .leaflet-marker-icon')].map(e => e.title).filter(t => /%$/.test(t)));
  console.log(`Boss markers: ${[...new Set(bossNames)].join(', ')}`);
  // Floors
  const floors = await page.$$eval('#floor-select option', o => o.map(x => x.textContent));
  const hidden = await page.$eval('#floor-field', e => e.hidden);
  console.log(`Floor picker ${hidden ? 'HIDDEN' : 'shown'}: ${floors.join(', ')}`);
  if (hidden || !floors.includes('2nd Floor')) errors.push('no floor picker on Shoreline');
  const dim = () => page.evaluate(() => ({ dim: mapView.placed.filter(x => x.m.options.opacity === 0.3).length, all: mapView.placed.length }));
  const ground = await dim();
  await page.select('#floor-select', String(floors.indexOf('2nd Floor') - 1));
  const second = await dim();
  const svgShown = await page.evaluate(() => [...(mapView.svgInner?.children || [])].filter(g => g.id && !g.classList.contains('tf-hidden-layer')).map(g => g.id));
  console.log(`Dimmed markers: ground level ${ground.dim} of ${ground.all}, 2nd Floor ${second.dim} of ${second.all}; drawing groups shown: ${svgShown.join(', ')}`);
  if (!ground.dim || ground.dim === second.dim) errors.push('switching floors did not change which markers are dimmed');
  if (!svgShown.includes('Second_Floor')) {
    // tarkov.dev's map pictures sometimes fail on their side; that's not this app's fault.
    if (pictures404.some(u => /^5\d\d .*Shoreline\.svg/.test(u))) console.log("::warning::tarkov.dev couldn't send the Shoreline drawing just now, so the floor drawing wasn't checked");
    else errors.push("the 2nd floor drawing isn't shown");
  }
  // Pictures: the Resort on the 2nd floor, and the whole map with bosses.
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([[-175, -275], [-55, -120]])));
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_RESORT_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 330, y: 60, width: 1100, height: 800 } }));
  await page.select('#floor-select', '-1');
  for (const k of ['doors', 'switches', 'loot', 'spawns']) await page.click(`#layer-${k}`);
  await page.evaluate(() => mapView.map.setZoom(2.5));
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_SHORE_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 0, y: 60, width: 1600, height: 900 } }));
  if (pictures404.length) console.log(`Missing pictures (${pictures404.length}): ${pictures404.slice(0, 5).join(' | ')}`);
  await browser.close();
  if (errors.length) { console.log(`FAIL ${errors.join(' | ')}`); process.exit(1); }
  console.log('Map layers OK');
})().catch(e => { console.error(e); process.exit(1); });
