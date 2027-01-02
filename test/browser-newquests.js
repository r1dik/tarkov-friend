'use strict';
// Season 2's new quests and document spots in Chrome with live data: the Quests tab, the marks on the maps, the legend,
// the raid planner, Needed items and the quest chain. Once tarkov.dev has a quest itself, ours goes, and this only
// checks the ones left. Usage: node test/browser-newquests.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  const shot = async name => { if (process.env.PICKER_SHOTS) console.log(`${name}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 72 })); };
  await fetch(`${base}/api/mode`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season' }) });
  const load = async m => (await (await fetch(`${base}/api/tasks?mode=${m}`)).json()).tasks;
  const season = await load('pvp-season'), pvp = await load('regular'), mine = season.filter(t => t.byHand);
  console.log(`QUESTS season ${mine.length} by hand of ${season.length}, PvP ${pvp.filter(t => t.byHand).length}: ${mine.map(t => t.name).join('; ')}`);
  const names = season.map(t => t.name.replace(/\s*\[[^\]]*\]/g, '').toLowerCase());
  const twice = mine.filter(t => names.filter(n => n === t.name.toLowerCase()).length > 1).map(t => t.name);
  check(!twice.length, `none is in the list twice${twice.length ? `: ${twice.join(', ')}` : ''}`);
  check(!pvp.some(t => t.byHand && /Lay the Cable|Vanguard/.test(t.name)), "PvP doesn't get the season's own quests");
  if (!mine.length) { console.log('tarkov.dev has them all now'); await browser.close(); process.exit(bad.length ? 1 : 0); }
  const nomap = mine.flatMap(t => t.objectives.flatMap(o => o.maps)).filter(m => !/^[0-9a-f]{24}$/.test(m.id)).map(m => m.normalizedName);
  check(!nomap.length, `every map in them is one tarkov.dev knows ${nomap.join(', ')}`);
  await fetch(`${base}/api/progress/bulk`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season', changes: mine.map(t => ({ taskId: t.id, status: 'active' })) }) });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.mode === 'pvp-season' && app.tasks.length > 100 && mapView.map, { timeout: 90000 });
  // Marks: every spot with a place is on its map, inside the drawing, and says how sure it is.
  const spots = {};
  for (const t of mine) for (const o of t.objectives) for (const z of o.zones || []) (spots[z.map.normalizedName] ||= []).push(t.name);
  for (const m of Object.keys(spots)) {
    await page.select('#map-select', m);
    await wait(1800);
    const r = await page.evaluate(() => { const box = $('#map').getBoundingClientRect(); return { marks: document.querySelectorAll('#map .qm.about').length, unsure: document.querySelectorAll('#map .qm.about.unsure').length, out: [...document.querySelectorAll('#map .qm.about')].filter(e => { const b = e.getBoundingClientRect(); return b.x < box.x || b.right > box.right || b.y < box.y || b.bottom > box.bottom; }).length, legend: $('#legend-quests')?.innerText.replace(/\s+/g, ' '), list: document.querySelectorAll('#map-quest-list .mq').length }; });
    check(r.marks === spots[m].length && !r.out && /about here|not confirmed/.test(r.legend || ''), `${m}: ${spots[m].length} spots, ${JSON.stringify(r)}`);
    await shot(`NQ_${m.toUpperCase()}`);
  }
  // A click on one opens the quest, its step and how far off the mark can be.
  await page.evaluate(() => { const l = Object.entries(mapView.markersByTask).find(([id]) => id.startsWith('s2:'))[1]; l[0].openPopup(); });
  await wait(500);
  const pop = await page.$eval('#map .leaflet-popup', e => e.innerText.replace(/\s+/g, ' ')).catch(() => '');
  check(/From player guides, within about \d+ metres/.test(pop), `popup: ${pop}`);
  await page.select('#map-select', 'end-of-the-line');
  await wait(1200);
  const eol = await page.evaluate(() => ({ list: [...document.querySelectorAll('#map-quest-list .mq b')].map(b => b.textContent), exits: extractsHere(apiMapFor('end-of-the-line')).map(e => `${e.name}: ${needChips(extractNeeds(e)).join(', ')}`) }));
  console.log(`EOL ${JSON.stringify(eol)}`);
  check(eol.list.length >= 8 && eol.exits.some(e => /Flooded Basement: Drain water, No backpack\?/.test(e)), 'End of the Line lists its quests, and Flooded Basement what it needs');
  // Quests tab.
  await page.click('.tabs button[data-tab="quests"]');
  await page.select('#quest-status', 'active');
  await wait(600);
  const q = await page.evaluate(() => ({ cards: document.querySelectorAll('#quest-list .quest').length, tags: document.querySelectorAll('#quest-list .by-hand').length, note: document.querySelector('.by-hand-note')?.innerText, level: [...document.querySelectorAll('#quest-list .meta')].some(e => /level \d/.test(e.innerText)), first: document.querySelector('#quest-list .quest').innerText }));
  console.log(`TAB ${JSON.stringify(q)}`);
  check(q.tags === mine.length && /player guides/.test(q.note || '') && !q.level, 'the Quests tab shows them, says where they come from, and claims no level');
  await shot('NQ_TAB');
  await page.click('.tabs button[data-tab="planner"]');
  await wait(700);
  const plan = await page.evaluate(() => ({ maps: [...document.querySelectorAll('.plan-map b')].map(b => b.textContent).join(' '), notes: $('#plan-notes').innerText }));
  check(/End of the Line/.test(plan.maps) && /once you mark them Active/.test(plan.notes), `planner: ${JSON.stringify(plan)}`);
  await page.evaluate(() => [...document.querySelectorAll('.plan-map')].find(b => /Customs/.test(b.textContent))?.click());
  await wait(400);
  check(/Electronics or Energy elements/.test(await page.$eval('#plan-detail', e => e.innerText)), 'the planner says what to bring to Customs');
  await shot('NQ_PLAN');
  await page.click('.tabs button[data-tab="needed"]');
  await page.waitForFunction(() => document.querySelectorAll('.needed-row').length > 5, { timeout: 60000 });
  await page.type('#needed-search', 'Lay the Cable');
  await wait(500);
  const need = await page.$eval('#needed-list', e => e.innerText.replace(/\s+/g, ' '));
  check(/Any Electronics or Energy elements item.*need 4/.test(need) && !/Any of 0/.test(need), `needed: ${need.slice(0, 200)}`);
  // The chain: Jaeger's line, one after another.
  await page.click('.tabs button[data-tab="quests"]');
  await page.select('#quest-view', 'chain');
  await page.evaluate(() => { const s = $('#quest-trader'); s.value = [...s.options].find(o => o.textContent === 'Jaeger').value; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); });
  await wait(700);
  const chain = await page.evaluate(() => [...document.querySelectorAll('.chain-card')].find(c => /Invitation/.test(c.querySelector('h4').textContent))?.innerText.replace(/\s+/g, ' '));
  check(/In Beast's Skin/.test(chain || '') && /Junction Station/.test(chain || ''), `chain: ${chain}`);
  // Document spots of the same guides.
  await page.click('.tabs button[data-tab="map"]');
  await page.evaluate(() => { app.progress = {}; if (!$('#layer-bpdocs').checked) $('#layer-bpdocs').click(); });
  for (const [m, n] of Object.entries({ 'ground-zero': 7, customs: 2, woods: 3, lighthouse: 2, reserve: 1 })) {
    await page.select('#map-select', m);
    await page.waitForFunction(k => bpDocsCache.get(k)?.spots, { timeout: 60000 }, `pvp-season:${m}`).catch(() => {});
    await wait(1200);
    const d = await page.evaluate(() => ({ marks: document.querySelectorAll('#map .bpdoc').length, dashed: document.querySelectorAll('#map .bpdoc.reported').length, note: $('#bpdocs-note').textContent }));
    check(d.dashed === n || (!d.dashed && d.marks > 0), `${m} documents: ${JSON.stringify(d)}`);
    await shot(`NQ_DOCS_${m.toUpperCase()}`);
  }
  await fetch(`${base}/api/progress/bulk`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season', changes: mine.map(t => ({ taskId: t.id, status: 'none' })) }) });
  await browser.close();
  if (bad.length) { console.log(`FAILED ${bad.join('; ')}`); process.exit(1); }
  console.log('NEW QUESTS OK');
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
