'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: opens the Cultist circle tab on the season and on regular PvP,
// flips the flea switch, changes a trader level, searches the recipes, hovers an
// item, ticks a one-time recipe and loads the page again, folds the list, and looks at an ultrawide's and a phone's width.
// Usage: node test/browser-circle.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico') && !r.url().includes('assets.tarkov.dev')) errors.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  const mode = async m => { await page.select('#mode-select', m); await page.waitForFunction(x => app.mode === x, { timeout: 60000 }, m); };
  // Runs `act`, then waits for the answer it asks for.
  const after = async act => { const n = await page.evaluate(() => { ccUi.data = null; return ccUi.seq; }); await act(); await page.waitForFunction(k => ccUi.seq > k && ccUi.data, { timeout: 60000 }, n); };
  const look = () => page.evaluate(() => ({ sets: [...document.querySelectorAll('.cc-set')].map(r => r.innerText.replace(/\s+/g, ' ')), best: ccUi.data.sets[0]?.cost ?? null, kinds: ccUi.data.sets.map(s => s.kind),
    recipes: document.querySelectorAll('.cc-recipe').length, note: document.querySelector('#cc-flea-note').textContent, goal: document.querySelector('#cc-goal').textContent }));
  const tick = id => page.evaluate(x => document.querySelector(x).click(), id);

  await mode('pvp-season');
  await after(() => page.evaluate(() => document.querySelector('[data-tab="circle"]').click()));
  const s = await look();
  console.log(`Season, traders at 1: ${s.sets.length} sets, ${s.recipes} recipes. ${s.goal}\n  ${s.sets.join('\n  ')}`);
  if (!s.sets.length || s.recipes !== 71) errors.push('no sets, or not every recipe');
  if (!(await page.evaluate(() => { const r = [...document.querySelectorAll('.cc-set')].find(x => /ADAR 2-15 .*PK-06/.test(x.innerText.replace(/\s+/g, ' ')) && x.querySelectorAll('.cc-part').length === 1); return r && r.querySelector('.cc-tag').textContent === 'Done on 1.4'; }))) errors.push('the ADAR with a PK-06 is not marked as done on 1.4');
  const order = by => page.evaluate(b => { const s = document.querySelector('#cc-sort'); s.value = b; s.dispatchEvent(new Event('change')); return { n: document.querySelectorAll('#cc-recipes .cc-recipe').length, heads: [...document.querySelectorAll('#cc-recipes h4')].map(h => h.textContent), rows: [...document.querySelectorAll('#cc-recipes .cc-recipe')].slice(0, 6).map(r => r.innerText.replace(/\s+/g, ' ')), vals: [...document.querySelectorAll('#cc-recipes .cc-recipe')].map(r => ccUi.data.recipes[r.dataset.recipe][b]).filter(v => v != null) }; }, by);
  for (const by of ['kind', 'worth', 'gain']) {
    const o = await order(by);
    console.log(`Order ${by}: ${o.heads.join(' / ')}\n  ${o.rows.join('\n  ')}`);
    if (o.n !== 62 || (by !== 'kind' && (o.vals.length < 20 || o.vals.some((v, i) => i && v > o.vals[i - 1])))) errors.push(`order by ${by} is off`);
  }
  await after(() => tick('#cc-flea'));
  const sf = await look();
  console.log(`Season with the flea ticked: best ${sf.best}; note "${sf.note}"`);

  await after(() => mode('regular'));
  const rf = await look();
  await after(() => tick('#cc-flea'));
  const r = await look();
  console.log(`PvP: best ${r.best} without the flea, ${rf.best} with it (${rf.note})`);
  const skier = await page.evaluate(() => ccUi.data.traders.find(t => /skier/i.test(t.name))?.id);
  await after(() => page.select(`#cc-traders select[data-trader="${skier}"]`, '2'));
  if (!(await page.evaluate(() => ccUi.data.sets.some(x => x.kind === 'tried' && x.parts.some(p => /STM-9/.test(p.name)))))) errors.push('Skier 2 did not bring the STM-9 set');
  await after(() => page.select('#cc-target', '350'));
  const low = await look();
  console.log(`350k: best ${low.best}. ${low.goal}`);
  if (low.best > r.best) errors.push('the lower goal costs more');
  await after(() => tick('#cc-amulet'));
  if (!/304,349/.test((await look()).goal)) errors.push('the amulet did not lower the goal');
  await page.type('#cc-search', 'bitcoin');
  const found = await page.evaluate(() => [...document.querySelectorAll('.cc-recipe')].map(x => x.textContent.replace(/\s+/g, ' ')));
  console.log(`Search "bitcoin": ${found.join(' | ')}`);
  if (found.length !== 4) errors.push(`expected 4 recipes with bitcoin, got ${found.length}`);
  await page.evaluate(() => { const i = document.querySelector('#cc-search'); i.value = ''; i.dispatchEvent(new Event('input')); });
  await after(() => tick('#cc-amulet'));
  await after(() => page.select('#cc-target', '400'));

  // His screen: an ultrawide, one-time recipes on the right.
  await page.setViewport({ width: 3420, height: 1230 });
  await after(() => mode('pvp-season'));
  const pics = () => page.waitForFunction(() => [...document.querySelectorAll('#cc-sets img')].every(i => i.complete), { timeout: 20000 }).catch(() => errors.push('pictures did not load'));
  await pics();
  const place = await page.evaluate(() => { const b = q => document.querySelector(q).getBoundingClientRect(); return { left: b('.cc-left').right, right: b('.cc-right').left, level: Math.abs(b('.cc-left').top - b('.cc-right').top), once: document.querySelectorAll('#cc-recipes .cc-recipe .cc-done').length, again: document.querySelectorAll('#cc-repeat-list .cc-recipe').length, boxes: document.querySelectorAll('#cc-repeat-list .cc-done').length, open: document.querySelector('#cc-repeat').open,
    small: document.querySelectorAll('#cc-sets .small-pic').length, tiles: document.querySelectorAll('#cc-sets .cc-tile').length }; });
  const cut = await page.evaluate(() => [...document.querySelectorAll('#tab-circle .cc-tile img')].filter(i => i.checkVisibility()).filter(i => { const a = i.getBoundingClientRect(), b = i.parentElement.getBoundingClientRect(); return a.top < b.top || a.left < b.left || a.right > b.right || a.bottom > b.bottom; }).length);
  if (cut) errors.push(`${cut} pictures are cut off`);
  console.log(`Ultrawide: ${JSON.stringify(place)}`);
  if (!(place.right > place.left && place.level < 2)) errors.push('the recipes are not beside the sets');
  if (place.once !== 62 || place.again !== 9 || place.boxes || place.open) errors.push('one-time and repeatable lists are not as they should be');
  const tipAt = async sel => { await page.mouse.move(5, 5); await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await new Promise(z => setTimeout(z, 300)); await page.hover(sel); await new Promise(z => setTimeout(z, 1200)); return page.evaluate(() => { const t = document.querySelector('#cc-tip'), r = t.getBoundingClientRect(), i = t.querySelector('img'); return { hidden: t.hidden, text: t.innerText.replace(/\s+/g, ' '), inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, pic: i ? [i.naturalWidth, i.naturalHeight, i.src.split('/').pop()] : null }; }); };
  const tip = await tipAt('#cc-sets .cc-part');
  console.log(`Tooltip on a gun: ${JSON.stringify(tip)}`);
  if (tip.hidden || !tip.inside || !/Skier|Prapor|Peacekeeper|Mechanic|Jaeger|Therapist/.test(tip.text) || !(tip.pic?.[0] >= 200)) errors.push('the tooltip on a gun is missing something');
  console.log('WIDE_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 80 }));
  const tip2 = await tipAt('#cc-recipes .cc-recipe:last-child .trade-in');
  console.log(`Tooltip in the recipes: ${JSON.stringify(tip2)}`);
  await tipAt('#cc-recipes .cc-recipe:nth-child(6) .trade-in');
  console.log('TIP_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  if (tip2.hidden || !tip2.inside) errors.push('no tooltip in the recipe list');
  await page.mouse.move(5, 5);
  if (!(await page.evaluate(() => document.querySelector('#cc-tip').hidden))) errors.push('the tooltip stays after leaving');

  // A tick stays after a reload, on this character only, and the other one says so without ticking.
  const key = await page.evaluate(() => document.querySelector('#cc-recipes .cc-done').dataset.key), box = `.cc-done[data-key="${key}"]`;
  const saved = page.waitForResponse(r => r.url().endsWith('/api/circle') && r.request().method() === 'POST');
  await page.click(box); await saved;
  await page.evaluate(() => document.querySelector('#cc-repeat').scrollIntoView({ block: 'center' }));
  await page.click('#cc-repeat summary');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('tf-circle') || '{}').repeatOpen, { timeout: 5000 }).catch(() => errors.push('the open list was not saved'));
  const again = async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 }); if (await page.evaluate(() => app.mode) !== 'pvp-season') await mode('pvp-season'); await page.evaluate(() => { showTab('circle'); loadCircle(); }); await page.waitForFunction(() => ccUi.data && ccUi.mode === app.mode, { timeout: 60000 }); };
  await again();
  let t = await page.evaluate(b => ({ on: document.querySelector(b).checked, dim: document.querySelector(b).closest('.cc-recipe').classList.contains('done'), count: document.querySelector('#cc-once-count').textContent, open: document.querySelector('#cc-repeat').open }), box);
  console.log(`Ticked, page loaded again: ${JSON.stringify(t)}`);
  if (!t.on || !t.dim || !/^1 of 62/.test(t.count) || !t.open) errors.push('the tick or the open list was not kept');
  await after(() => mode('regular'));
  const o = await page.evaluate(b => [document.querySelector(b).checked, document.querySelector(b).closest('.cc-recipe').textContent.includes('Ticked on your PvP season character')], box);
  if (o[0] || !o[1]) errors.push(`the other character: ticked ${o[0]}, told ${o[1]}`);
  await after(() => mode('pvp-season'));
  await pics(); await new Promise(z => setTimeout(z, 6000)); // and the messages about the switch are gone
  console.log('OPEN_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75 }));
  await page.click(box);
  await page.click('#cc-once-fold');
  await again();
  t = await page.evaluate(b => [document.querySelector(b).checked, document.querySelector('#cc-once').hidden, document.querySelector('#cc-once-fold').textContent, document.querySelector('#cc-once-count').textContent], box);
  console.log(`Unticked and folded, loaded again: ${JSON.stringify(t)}`);
  if (t[0] || !t[1] || t[2] !== 'Show list') errors.push('unticking or folding was not kept');
  await page.click('#cc-once-fold');

  await page.setViewport({ width: 1600, height: 1000 });
  await new Promise(z => setTimeout(z, 600));
  const over = () => page.evaluate(() => { const t = document.querySelector('#tab-circle'); return t.scrollWidth - t.clientWidth; });
  if (await over() > 2) errors.push(`at 1600 the tab is ${await over()}px too wide`);
  console.log('MID_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await page.setViewport({ width: 400, height: 860 });
  await new Promise(z => setTimeout(z, 500));
  if (await over() > 2) errors.push(`on a phone the tab is ${await over()}px too wide`);
  const under = await page.evaluate(() => document.querySelector('.cc-right').getBoundingClientRect().top >= document.querySelector('.cc-left').getBoundingClientRect().bottom - 1);
  if (!under) errors.push('on a phone the recipes are not under the sets');
  await page.evaluate(() => document.querySelector('#cc-recipes').scrollIntoView());
  await new Promise(z => setTimeout(z, 800));
  console.log('PHONE_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('circle ok');
})().catch(e => { console.error(e); process.exit(1); });
