'use strict';
// What each extract needs, in Chrome with live data: every rule belongs to an extract tarkov.dev has, and shows on its
// mark, in the sidebar and in words when it's clicked. PICKER_SHOTS=1 prints pictures.
// Usage: node test/browser-needs.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage(), errors = [];
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100 && app.maps.length, { timeout: 60000 });
  const shot = async name => { if (process.env.PICKER_SHOTS) console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 })}`); };
  for (const mode of ['pvp-season', 'regular']) {
    await page.select('#mode-select', mode);
    await page.waitForFunction(m => app.mode === m && app.maps.length && app.tasks.length && (m !== 'pvp-season' || app.season), { timeout: 60000 }, mode).catch(() => errors.push(`${mode}: didn't load`));
    await wait(1500);
    const maps = await page.evaluate(() => [...new Set([...Object.keys(EXTRACT_NEEDS), ...Object.keys(SEASON_NEEDS)])].filter(m => app.maps.some(x => x.normalizedName === m)));
    for (const m of maps) {
      await page.select('#map-select', m); await wait(700);
      const r = await page.evaluate(m => {
        const list = extractsHere(apiMapFor(m)).filter(e => e.faction !== 'scav'), names = new Set(list.flatMap(e => e.names || [e.name]).map(needsKey));
        const rules = [...Object.keys(EXTRACT_NEEDS[m] || {}), ...(seasonTwo() ? Object.keys(SEASON_NEEDS[m] || {}) : [])];
        const marks = new Map([...document.querySelectorAll('#map .ex')].map(e => [e.firstChild.textContent, [...e.querySelectorAll('.ex-need b')].map(b => b.textContent)]));
        const side = new Map([...document.querySelectorAll('#raid-panel .ex-group .ex-row')].map(e => [e.firstChild.textContent, [...e.querySelectorAll('.ex-need b')].map(b => b.textContent)]));
        return { mins: apiMapFor(m)?.raidDuration, gone: rules.filter(n => !names.has(n)), rows: list.map(e => ({ name: e.name, chips: needChips(extractNeeds(e)), mark: marks.get(e.name), side: side.get(e.name), old: isOldExtract(e) })) };
      }, m);
      console.log(`${mode} ${m} (${r.mins} min): ${r.rows.map(x => `${x.name}${x.chips.length ? ` [${x.chips.join(', ')}]` : ''}`).join('; ')}`);
      if (r.gone.length) console.log(`::warning::${mode} ${m}: rules for extracts tarkov.dev doesn't have: ${r.gone.join(', ')}`);
      for (const x of r.rows) if (x.mark && (x.mark.join() !== x.chips.join() || x.side?.join() !== x.chips.join()) && x.name !== 'Gate 3') // two of that name
        errors.push(`${mode} ${m} ${x.name}: wants ${x.chips.join()}, mark ${x.mark.join()}, sidebar ${x.side?.join()}`);
      for (const x of r.rows) if (x.old && (x.mark || x.side)) errors.push(`${m}: ${x.name} covers the one that took its place`);
      if (mode === 'pvp-season') await shot(`needs-${m}`);
    }
  }
  await page.select('#mode-select', 'pvp-season');
  await page.waitForFunction(() => app.mode === 'pvp-season' && app.season && app.maps.length, { timeout: 60000 }); await wait(1500);
  // Times left as the season's guide has them, against tarkov.dev's raid lengths; ZB-016's is the user's.
  const left = await page.evaluate(() => [['woods', 'ZB-016', 20], ['customs', 'Railroad to Reserve', 25], ['interchange', 'Railway Exfil', 25], ['shoreline', 'Railway Bridge', 35], ['ground-zero', 'Emercom Checkpoint', 15]].map(([m, name, min]) => ({ m, name, min, chips: needChips(extractNeeds({ name, faction: 'pmc' }, m)) })));
  console.log(`Times left: ${JSON.stringify(left)}`);
  for (const x of left) if (!x.chips.some(c => c.replace(/\?$/, '') === `At ${x.min} min left`)) errors.push(`${x.name} should open at ${x.min} min left: ${x.chips.join()}`);
  await page.select('#map-select', 'shoreline'); await wait(1000);
  const words = await page.evaluate(async () => { const out = {}; for (const n of ['Tunnel', 'Path to Lighthouse', "Climber's Trail"]) { const m = mapView.placed.find(x => x.m.getElement()?.querySelector('.ex')?.firstChild.textContent === n)?.m; m?.openPopup(); await new Promise(r => setTimeout(r, 400)); out[n] = document.querySelector('.leaflet-popup-content')?.innerText.replace(/\s+/g, ' ') || ''; } return out; });
  console.log(`In words: ${JSON.stringify(words)}`);
  if (!/Intellect.*7/.test(words.Tunnel) || !/GPS/.test(words['Path to Lighthouse']) || !/Paracord/.test(words["Climber's Trail"])) errors.push('Shoreline: the words are missing on a click');
  await shot('needs-popup');
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); await wait(1200); await shot('needs-phone');
  await browser.close();
  if (errors.length) { console.log('FAIL what extracts need:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok   what extracts need in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
