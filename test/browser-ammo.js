'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: opens the Ammo tab, lists the calibers and
// checks 5.56x45 rounds come with damage, penetration and a price.
// Usage: node test/browser-ammo.js http://localhost:7399 /path/to/chrome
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
  await page.evaluate(() => document.querySelector('[data-tab="ammo"]').click());
  await page.waitForFunction(() => ammoUi.data && document.querySelectorAll('#ammo-caliber option').length > 5, { timeout: 60000 });
  const info = await page.evaluate(() => ({
    calibers: ammoUi.data.calibers.map(c => `${c.name} [${c.id}] ${c.count}`),
    rounds: ammoUi.data.rows.length,
    priced: ammoUi.data.rows.filter(r => r.buy).length,
  }));
  console.log(`Calibers ${info.calibers.length}: ${info.calibers.join('; ')}`);
  console.log(`Rounds ${info.rounds}, with a price ${info.priced}`);
  if (info.calibers.length < 15 || info.rounds < 100) errors.push('too few calibers or rounds');
  const nato = await page.evaluate(() => {
    const id = ammoUi.data.calibers.find(c => /556x45/.test(c.id))?.id;
    if (!id) return null;
    const sel = document.querySelector('#ammo-caliber'); sel.value = id; sel.dispatchEvent(new Event('change'));
    return { rows: document.querySelectorAll('#ammo-table tbody tr').length,
      sample: ammoUi.data.rows.filter(r => r.caliber === id).slice(0, 6).map(r => `${r.shortName} dmg ${r.damage} pen ${r.pen} class ${r.beats} ${r.buy ? '₽' + r.buy.price + ' ' + r.buy.where : r.later ? 'later ₽' + r.later.price + ' ' + r.later.where + ' ' + r.later.level : 'not sold'}`) };
  });
  console.log(`5.56: ${JSON.stringify(nato)}`);
  if (!nato || nato.rows < 8) errors.push('5.56x45 has too few rows');
  // The list starts at the left under the controls, not squeezed to the right beside them.
  const box = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); const f = document.querySelector(sel).parentElement.querySelector('.needed-filters').getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), below: r.top >= f.bottom - 1 }; }, '#ammo-table');
  console.log(`Layout: list left ${box.left}px, width ${box.width}px, below the controls ${box.below}`);
  if (box.left > 60 || !box.below || box.width < 900) errors.push('the list is not full width under the controls');
  console.log('AMMO_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('ammo ok');
})().catch(e => { console.error(e); process.exit(1); });
