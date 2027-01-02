'use strict';
// PvP season 2 in Chrome with live data: extract notes, UN soldiers, the undrawn new map, documents, the shut
// flea and the crafts list. Usage: node test/browser-season2.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(`page: ${e.message}`));
  const shot = async name => console.log(`${name}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  // Regular PvP: none of the season's notes. A test before this one may have left the app on another character.
  await page.select('#mode-select', 'regular');
  await page.waitForFunction(() => app.mode === 'regular' && app.tasks.length > 100, { timeout: 60000 });
  await page.select('#map-select', 'customs');
  await wait(1500);
  const pvp = await page.evaluate(() => ({ note: !!document.querySelector('.season-note'), un: !document.querySelector('#untar-row').hidden, text: document.querySelector('#raid-panel').innerText }));
  if (pvp.note || pvp.un || /Players report/.test(pvp.text)) errors.push('season notes show on regular PvP');
  await page.select('#mode-select', 'pvp-season');
  await page.waitForFunction(() => app.mode === 'pvp-season' && app.season, { timeout: 60000 }).catch(() => errors.push('no running season'));
  await wait(2500);
  const c = await page.evaluate(() => ({ season: app.season, note: !!document.querySelector('.season-note'), un: document.querySelectorAll('#map .bossgrp.un').length, bossNames: [...document.querySelectorAll('#map .bossgrp:not(.un)')].length,
    exits: [...document.querySelectorAll('#raid-panel .ex-row')].map(r => r.innerText.replace(/\s+/g, ' ')) }));
  console.log(`Customs in season: ${JSON.stringify(c)}`);
  if (!c.note || !c.un || !c.exits.some(e => /Trailer Park.*GPS/.test(e)) || !c.exits.some(e => /UN Dorms V-Ex.*€/.test(e)) || c.exits.some(e => /^Dorms V-Ex/.test(e))) errors.push('Customs season notes or UN soldiers missing');
  await shot('S2_CUSTOMS');
  // Every extract tarkov.dev has for a map is on the drawing: the user, Dec 26, missed Exit to Railway.
  const want = { customs: ['UN Dorms V-Ex'], reserve: ['Sewer Manhole'], interchange: ['Exit to Railway', 'Roadside Pipeline', 'UN Power Station V-Ex', 'Hole in the Fence', 'Railway Exfil'], woods: ['Village Ford', 'UN Roadblock North / Abandoned UN Post', 'UN Bridge V-Ex'], lighthouse: ['Path to Shoreline / Passage to Shoreline', 'UN Road to Reserve V-Ex'], shoreline: ['UN Road to North V-Ex'], 'streets-of-tarkov': ['Sewer River', 'UN Primorsky V-Ex'], 'ground-zero-21': ['Meat Truck Hatch', 'UN Police Cordon V-Ex'], 'end-of-the-line': ['Flooded Basement', "Povodyr's Path"] };
  await page.evaluate(() => { for (const id of ['layer-pmc', 'layer-scav', 'layer-transits']) if (!$('#' + id).checked) $('#' + id).click(); });
  for (const [m, names] of Object.entries(want)) {
    await page.select('#map-select', m); await wait(1200);
    const r = await page.evaluate(() => { const box = document.querySelector('#map').getBoundingClientRect(); return { on: [...document.querySelectorAll('#map .ex')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.x + b.width / 2 > box.x && b.x + b.width / 2 < box.right && b.y + b.height / 2 > box.y && b.y + b.height / 2 < box.bottom; }).map(e => e.firstChild.textContent), all: extractsHere(apiMapFor(app.viewMap)).filter(e => !isOldExtract(e)).map(e => e.name), nopos: extractsHere(apiMapFor(app.viewMap)).filter(e => !e.position).map(e => e.name) }; });
    const missing = [...names.filter(n => !r.all.includes(n)), ...r.all.filter(n => !r.on.includes(n))];
    console.log(`Extracts ${m}: ${r.on.join('; ')}${missing.length ? ` MISSING ${missing.join('; ')}` : ''}`);
    if (missing.length || r.on.some(n => /^tr_/.test(n))) errors.push(`${m}: extracts not on the map: ${missing.join('; ') || 'untranslated transit'}`);
    if (['interchange', 'woods', 'end-of-the-line'].includes(m)) await shot(`S2_EX_${m.toUpperCase()}`);
  }
  await page.select('#map-select', 'ground-zero-21');
  await wait(1500);
  const gz = await page.evaluate(() => [...document.querySelectorAll('#map .ex')].map(e => e.textContent).join('; '));
  console.log(`Ground Zero 21+ extracts: ${gz}`);
  await page.select('#map-select', 'ground-zero').catch(() => {});
  await wait(1500);
  const g0 = await page.evaluate(() => [...document.querySelectorAll('#map .ex')].map(e => e.textContent).join('; '));
  console.log(`Ground Zero extracts: ${g0}`);
  if (/Scav Bunker|UN Roadblock|Pinewood/.test(g0)) errors.push('extracts of other maps on Ground Zero');
  // The new map: an empty sheet with the spots tarkov.dev knows, and his position on it.
  const has = await page.$('#map-select option[value="end-of-the-line"]');
  if (!has) errors.push('End of the Line not in the map list');
  else {
    await page.select('#map-select', 'end-of-the-line');
    await wait(1500);
    const e = await page.evaluate(() => {
      const p = app.maps.find(m => m.normalizedName === 'end-of-the-line').bosses[0].locations[0].positions[0];
      app.state.position = { x: p.x + 5, y: p.y, z: p.z + 5, yaw: 0, map: 'end-of-the-line' }; drawOverlays();
      return { note: document.querySelector('#map-note').innerText, bosses: [...document.querySelectorAll('#map .bossgrp')].length, me: !!mapView.layers.me, bounds: metaFor('end-of-the-line').bounds, tiles: document.querySelectorAll('#map .leaflet-tile').length };
    });
    console.log(`End of the Line: ${JSON.stringify(e)}`);
    if (!/drawn/.test(e.note) || !e.bosses || !e.me) errors.push('End of the Line: no note, boss marks or position');
    await shot('S2_EOL');
    await page.evaluate(() => { app.state.position = null; });
  }
  await page.select('#map-select', 'customs');
  await wait(800);
  if (await page.$eval('#map-note', e => !e.hidden)) errors.push('the undrawn-map note stays on Customs');
  // Documents: the running pass first, with a plain line when its spots aren't known.
  if (!(await page.$eval('#layer-bpdocs', e => e.checked))) await page.click('#layer-bpdocs');
  await page.waitForFunction(() => document.querySelector('#bpdocs-type option[value="s1"]'), { timeout: 60000 }).catch(() => {});
  const d = await page.evaluate(() => ({ pick: document.querySelector('#bpdocs-type').value, note: document.querySelector('#bpdocs-note').textContent, groups: [...document.querySelectorAll('#bpdocs-type optgroup')].map(o => `${o.label}: ${o.children.length}`), marks: document.querySelectorAll('#map .bpdoc').length }));
  console.log(`Documents: ${JSON.stringify(d)}`);
  if (d.pick !== 's2' || (!d.marks && !/no spots/.test(d.note) && !/none here/.test(d.groups.join()))) errors.push('season 2 documents not picked first or not explained');
  await page.select('#map-select', 'factory');
  await page.waitForFunction(() => bpDocsCache.get('pvp-season:factory')?.spots, { timeout: 60000 }).catch(() => {});
  await wait(1200);
  const rep = await page.evaluate(() => ({ dashed: document.querySelectorAll('#map .bpdoc.reported').length, plain: document.querySelectorAll('#map .bpdoc:not(.reported)').length, note: document.querySelector('#bpdocs-note').textContent }));
  console.log(`Factory documents: ${JSON.stringify(rep)}`);
  if (!rep.dashed && !rep.plain) errors.push('no season 2 document spots on Factory');
  if (rep.dashed) {
    // Sure and unsure ones look different, each popup has its words, and Project alone still shows the shared spots.
    const kinds = await page.evaluate(() => { const sure = document.querySelector('#map .bpdoc.reported:not(.unsure)'), not = document.querySelector('#map .bpdoc.reported.unsure'); return { sure: sure?.textContent, not: not?.textContent, colors: [sure, not].map(e => e && getComputedStyle(e).borderColor) }; });
    console.log(`Document marks: ${JSON.stringify(kinds)}`);
    if (!kinds.sure || kinds.sure === '?' || kinds.not !== '?' || kinds.colors[0] === kinds.colors[1]) errors.push('sure and unsure document spots look the same');
    if (rep.dashed !== 10) errors.push(`${rep.dashed} reported document spots on Factory, not 10`);
  }
  await shot('S2_DOCS');
  await page.click('#layer-bpdocs');
  // Flea and crafts.
  await page.evaluate(() => document.querySelector('[data-tab="flea"]').click());
  await page.type('#flea-search', 'PEQ-15');
  await page.waitForFunction(() => document.querySelectorAll('#flea-results .item-cell').length > 0, { timeout: 60000 });
  const f = await page.evaluate(() => ({ banner: document.querySelector('#flea-banner').innerText, hidden: document.querySelector('#flea-banner').hidden, row: document.querySelector('#flea-results tr').innerText.replace(/\s+/g, ' ') }));
  console.log(`Flea: ${JSON.stringify(f)}`);
  if (f.hidden || !/euros/.test(f.banner) || /₽205\b/.test(f.row)) errors.push('flea banner missing, or euros shown as roubles');
  await shot('S2_FLEA');
  await page.evaluate(() => document.querySelector('[data-tab="trades"]').click());
  await page.waitForFunction(() => tradesUi.data?.mode === 'pvp-season' && document.querySelectorAll('#trades-list .trade-row').length > 5, { timeout: 60000 }).catch(() => errors.push('crafts and barters list is empty in season'));
  console.log(`Trades: ${await page.$eval('#trades-meta', e => e.textContent)} / ${await page.$$eval('#trades-list .trade-row', r => r.slice(0, 2).concat(r.slice(-1)).map(x => x.innerText.replace(/\s+/g, ' ')).join(' | '))}`);
  await shot('S2_TRADES');
  await browser.close();
  if (errors.length) { console.log('FAIL season 2:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok   season 2 in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
