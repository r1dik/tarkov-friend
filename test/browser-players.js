'use strict';
// How many players each map holds, in the corner of the map, in Chrome with live data: every map in every mode has
// the line, with tarkov.dev's own numbers in it. PICKER_SHOTS=1 prints pictures of a few.
// Usage: node test/browser-players.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100 && app.maps.length, { timeout: 60000 });
  for (const mode of ['pvp-season', 'regular', 'pve']) {
    await page.evaluate(() => { app.dataAt = null; });
    await page.select('#mode-select', mode);
    await page.waitForFunction(m => app.mode === m && app.dataAt?.startsWith(`${m}:`), { timeout: 60000 }, mode).catch(() => errors.push(`${mode}: didn't load`));
    const maps = await page.evaluate(() => [...document.querySelector('#map-select').options].map(o => o.value));
    if (maps.length < 14) errors.push(`${mode}: only ${maps.length} maps`);
    for (const m of maps) {
      await page.select('#map-select', m); await wait(250);
      const r = await page.evaluate(m => {
        const el = document.querySelector('#raid-info .raid-players'), box = el?.getBoundingClientRect();
        return { text: el?.textContent || '', after: el?.previousElementSibling?.textContent, inside: !!box && box.right <= document.querySelector('#map').getBoundingClientRect().right, raw: mapsOf(m).map(x => x.players) };
      }, m);
      const ok = r.inside && (mode === 'pve' ? /own group/.test(r.text) : r.raw.every(x => x && String(x).split('-').every(n => r.text.includes(n))));
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${mode} ${m}: "${r.text}" (tarkov.dev ${r.raw.join(', ')}; after "${r.after}")`);
      if (!ok) errors.push(`${mode} ${m}`);
      if (process.env.PICKER_SHOTS && ['factory', 'customs', 'icebreaker'].includes(m) && mode !== 'regular') {
        const at = await page.$eval('#raid-info', e => { const b = e.getBoundingClientRect(); return { x: b.right - 500, y: b.bottom - 300, width: 510, height: 320 }; });
        console.log(`TABSHOT players-${mode}-${m} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75, clip: at })}`);
      }
    }
  }
  await browser.close();
  if (errors.length) { console.error(`FAILED:\n${errors.join('\n')}`); process.exit(1); }
  console.log('Every map says how many players it holds.');
})().catch(e => { console.error(e); process.exit(1); });
