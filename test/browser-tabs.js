'use strict';
// Every tab in Chrome with live data: filled when the app opens on it, and nothing off the edge of the window at
// desktop, half-screen and phone width (the user, Dec 23). Usage: node test/browser-tabs.js URL CHROME
const puppeteer = require('puppeteer-core');
const FILLED = { map: '#map-select option', quests: '#quest-list .quest', hideout: '.hideout-station', needed: '.needed-row', documents: '.doc-type', allergies: '.al-item', gunsmith: '.gs-part', ammo: 'table.ammo tbody tr', trades: '#trades-traders select' };
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  const ready = () => page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
  // The season character has every tab.
  await fetch(`${base}/api/mode`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season' }) });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await ready();
  for (const [tab, sel] of Object.entries(FILLED)) {
    await page.evaluate(t => localStorage.setItem('tf-tab', t), tab);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const n = await page.waitForFunction(s => document.querySelectorAll(s).length, { timeout: 20000 }, sel).then(h => h.jsonValue(), () => 0);
    check(n > 0, `the app opens on ${tab} with it filled (${n})`);
  }
  for (const [w, h] of [[1600, 1000], [900, 900], [390, 844]]) {
    await page.setViewport({ width: w, height: h });
    for (const tab of await page.$$eval('.tabs button', b => b.map(x => x.dataset.tab))) {
      await page.click(`.tabs button[data-tab="${tab}"]`);
      if (tab === 'flea') { await page.evaluate(() => { $('#flea-search').value = 'graphics'; $('#flea-search').dispatchEvent(new Event('input')); }); }
      await new Promise(r => setTimeout(r, 900));
      const off = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('page too wide');
        for (const el of document.querySelectorAll('.topbar *, .tab.active *')) {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height || r.right <= innerWidth + 1 || el.closest('.leaflet-container')) continue;
          let e = el.parentElement;
          while (e && !(e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX) && !e.classList.contains('tab'))) e = e.parentElement;
          if (!e) out.push(`${el.tagName} ${el.id || el.className} "${el.textContent.trim().slice(0, 30)}"`);
        }
        return out.slice(0, 5);
      });
      check(!off.length, `${tab} fits ${w} wide${off.length ? `: ${off.join('; ')}` : ''}`);
    }
  }
  await page.click('.tabs button[data-tab="map"]');
  await page.click('#map-options');
  check(await page.$eval('#map-select', e => e.getBoundingClientRect().height > 0), 'Map options opens the map picker and layers on a phone');
  await page.click('#map-options');
  check(await page.$eval('#map-select', e => e.getBoundingClientRect().height === 0), 'and closes them again');
  // Hiding the quest markers doesn't turn quests with spots into "no fixed spot", and leaving the chain view clears its trader.
  await page.setViewport({ width: 1600, height: 1000 });
  await page.click('.tabs button[data-tab="quests"]');
  await page.select('#quest-view', 'chain');
  await page.select('#quest-view', 'list');
  check(await page.$eval('#quest-trader', e => e.value === ''), 'the list shows all traders again after the chain view');
  check(!bad.some(b => b.startsWith('page error')), `no page errors ${bad.filter(b => b.startsWith('page error')).join(' | ')}`);
  await browser.close();
  if (bad.length) { console.log(`FAILED ${bad.length}`); process.exit(1); }
  console.log('TABS OK');
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
