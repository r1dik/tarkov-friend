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
  console.log('TRADES_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('trades ok');
})().catch(e => { console.error(e); process.exit(1); });
