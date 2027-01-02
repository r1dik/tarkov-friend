'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: opens the Crafts & barters tab, sets a trader
// level and checks rows show with a profit.
// Usage: node test/browser-trades.js http://localhost:7399 /path/to/chrome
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
  await page.select('#mode-select', 'pvp-season');
  await page.waitForFunction(() => app.mode === 'pvp-season', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('[data-tab="trades"]').click());
  await page.waitForFunction(() => tradesUi.data && document.querySelectorAll('#trades-traders select').length > 3, { timeout: 60000 });
  const before = await page.evaluate(() => ({ rows: tradesUi.data.rows.length, now: tradesUi.data.rows.filter(r => r.available).length,
    traders: [...document.querySelectorAll('#trades-traders label')].map(l => l.textContent.trim().replace(/\s+/g, ' ')).join(', ') }));
  console.log(`Rows ${before.rows}, doable now ${before.now}; traders: ${before.traders}`);
  const pk = await page.evaluate(() => tradesUi.data.traders.find(t => /prapor/i.test(t.name))?.id);
  await page.select(`select[data-trader="${pk}"]`, '3');
  await page.waitForFunction(id => tradesUi.data.traderLevels[id] === 3, { timeout: 15000 }, pk);
  await page.evaluate(() => { document.querySelector('#trades-kind').value = 'barter'; document.querySelector('#trades-kind').dispatchEvent(new Event('change')); });
  const after = await page.evaluate(() => ({ now: tradesUi.data.rows.filter(r => r.available).length, shown: document.querySelectorAll('#trades-list .trade-row').length,
    meta: document.querySelector('#trades-meta').textContent, top: [...document.querySelectorAll('#trades-list .trade-row')].slice(0, 3).map(r => r.innerText.replace(/\s+/g, ' ').slice(0, 160)) }));
  console.log(`Prapor 3: doable now ${after.now}, barters shown ${after.shown}; ${after.meta}`);
  console.log(`Top: ${after.top.join(' | ')}`);
  if (after.now <= before.now || !after.shown) errors.push('trader level did not open more barters, or none shown');
  // The list starts at the left under the controls, not squeezed to the right beside them.
  const box = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); const f = document.querySelector(sel).parentElement.querySelector('.needed-filters').getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), below: r.top >= f.bottom - 1 }; }, '#trades-list');
  console.log(`Layout: list left ${box.left}px, width ${box.width}px, below the controls ${box.below}`);
  if (box.left > 60 || !box.below || box.width < 900) errors.push('the list is not full width under the controls');
  // Every trade: Ref's level can be set, a search finds the ones without a price, quests have names, and the
  // Christmas Tree's three ornaments can be told apart.
  const set = (sel, v, prop = 'value') => page.evaluate((s, x, k) => { const e = document.querySelector(s); e[k] = x; e.dispatchEvent(new Event(e.type === 'search' ? 'input' : 'change')); }, sel, v, prop);
  const rows = () => page.$$eval('#trades-list .trade-row', r => r.map(x => x.innerText.replace(/\s+/g, ' ')));
  const all = await page.evaluate(() => ({ ref: !!tradesUi.data.traders.find(t => /^ref$/i.test(t.name) && document.querySelector(`select[data-trader="${t.id}"]`)), unnamed: tradesUi.data.rows.filter(r => r.needs.some(n => /a quest$/.test(n))).length, coins: tradesUi.data.rows.filter(r => r.inputs.some(i => i.shortName === 'GP' && i.count % 1)).length }));
  if (!all.ref) errors.push("Ref's level can't be set");
  if (all.unnamed || all.coins) errors.push(`${all.unnamed} trades wait for a quest without a name, ${all.coins} ask for part of a GP coin`);
  await set('#trades-kind', ''); await set('#trades-now', false, 'checked'); await set('#trades-solid', false, 'checked');
  const shots = [];
  for (const [what, mode, want] of [['graphics card', 'regular', /156× GP/], ['dogtag', 'pvp-season', /level 15 or higher/], ['repair kit', 'regular', /a used one.*fills up one you've used/], ['Snatch', 'pvp-season', /needs .*quest Snatch/], ['armored case', 'pvp-season', /quest item/]]) {
    if (await page.evaluate(() => app.mode) !== mode) { await page.select('#mode-select', mode); await page.waitForFunction(m => tradesUi.data?.mode === m, { timeout: 60000 }, mode); }
    await set('#trades-search', what);
    const found = (await rows()).filter(r => want.test(r));
    console.log(`Search ${what} (${mode}): ${found.length ? found[0].slice(0, 260) : 'NOT FOUND'}`);
    if (!found.length) errors.push(`searching "${what}" in ${mode} shows no row with ${want}`);
    shots.push(await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  }
  await set('#trades-search', 'ornament');
  const tree = await rows();
  console.log(`Christmas Tree: ${tree.length} rows; ${(tree[0] || '').slice(0, 220)}`);
  if (tree.length && !/\((Red|Silver|Violet)\)/.test(tree.join())) errors.push("the ornaments' colors don't show");
  shots.push(await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  // The user's own search, Jan 1: "rat cola" with a space. The game's list had no RatCola trade that day.
  const note = () => page.$eval('#trades-list', e => e.innerText.replace(/\s+/g, ' ').slice(0, 400));
  for (const mode of ['pvp-season', 'regular', 'pve']) {
    if (await page.evaluate(() => app.mode) !== mode) { await page.select('#mode-select', mode); await page.waitForFunction(m => tradesUi.data?.mode === m, { timeout: 60000 }, mode); }
    await set('#trades-search', 'rat cola');
    const has = await page.evaluate(() => tradesUi.data.rows.filter(r => [r.out, ...r.inputs].some(i => /ratcola/i.test(i.name))).length), got = await rows(), said = await note();
    console.log(`rat cola (${mode}): ${has} trades in the data, ${got.length} shown; ${said}`);
    if (got.length !== has || (!has && !/No craft or barter uses or gives "rat cola"/.test(said))) errors.push(`"rat cola" in ${mode}: ${has} trades, ${got.length} shown`);
    await set('#trades-search', 'RFB');
    console.log(`RFB (${mode}): ${(await rows()).join(' | ').slice(0, 500)}`);
  }
  // A trade the filters hide is named with what it needs, and "Show them" brings it up.
  await page.select('#mode-select', 'pvp-season'); await page.waitForFunction(() => tradesUi.data?.mode === 'pvp-season', { timeout: 60000 });
  await set('#trades-now', true, 'checked'); await set('#trades-solid', true, 'checked'); await set('#trades-search', 'kel tec rfb');
  const hid = await note();
  console.log(`Hidden: ${hid}`);
  shots.push(await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  if (!/match(es)?, but the filters hide/.test(hid) || !/needs Skier 2/.test(hid)) errors.push('a hidden trade is not named with what it needs');
  else { await page.click('#trades-show'); const up = await rows(); console.log(`Show them: ${up.length} rows`); if (!up.length) errors.push('"Show them" shows nothing'); }
  if (process.env.SHOTS) for (const s of shots) console.log('TRADES_SHOT ' + s);
  console.log('TRADES_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('trades ok');
})().catch(e => { console.error(e); process.exit(1); });
