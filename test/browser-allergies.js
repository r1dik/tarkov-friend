'use strict';
// The Allergies tab in Chrome with live items: marking, the four slots, the filters, a reload and starting fresh.
// Usage: node test/browser-allergies.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1000 } });
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  const shot = async name => { if (process.env.PICKER_SHOTS) console.log(`${name}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75 })); };
  // The tab only shows on the season character.
  await fetch(`${base}/api/mode`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season' }) });
  const open = async () => {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length, { timeout: 90000 });
    await page.click('.tabs button[data-tab="allergies"]');
    await page.waitForSelector('.al-item', { timeout: 60000 });
  };
  const look = () => page.evaluate(() => ({ count: $('#allergy-count').textContent, meta: $('#allergy-meta').textContent, note: $('#allergy-note').textContent, slots: [...document.querySelectorAll('.al-slot')].map(s => s.innerText.replace(/\s+/g, ' ').trim()), rows: document.querySelectorAll('.al-item').length }));
  const mark = (name, set) => page.evaluate((name, set) => [...document.querySelectorAll('.al-item')].find(r => r.querySelector('.al-name').textContent === name).querySelector(`[data-set="${set}"]`).click(), name, set);
  await open();
  const groups = await page.evaluate(() => [...document.querySelectorAll('#allergy-list h3')].map(h => `${h.textContent} ${(h.nextElementSibling.matches('.al-grid') ? h.nextElementSibling : h.nextElementSibling.nextElementSibling).children.length}`));
  console.log(`Groups: ${groups.join(', ')}`);
  check(groups.length === 5, 'food, drinks, pills, injectors and medkits all have items');
  let s = await look();
  const total = s.rows;
  check(total > 60 && s.count === '0 of 4 found' && s.meta === `0 safe · ${total} not tried yet`, `starts empty with ${total} items`);
  await shot('ALLERGY_EMPTY');
  for (const n of ['Can of herring', 'Propital regenerative stimulant injector']) await mark(n, 'allergic');
  for (const n of ['Army crackers', 'Rye croutons', 'Bottle of water (0.6L)', 'Analgin painkillers', 'Can of beef stew (Large)']) await mark(n, 'safe');
  s = await look();
  check(s.count === '2 of 4 found' && s.meta.startsWith('5 safe') && s.slots.filter(x => /Not found yet/.test(x)).length === 2, `two marked: ${JSON.stringify(s)}`);
  await new Promise(r => setTimeout(r, 1500));
  await shot('ALLERGY_TWO');
  s = await look();
  check(s.count === '2 of 4 found' && s.meta.startsWith('5 safe'), 'quick marks all stay once the app has answered');
  await open();
  s = await look();
  check(s.count === '2 of 4 found' && s.meta.startsWith('5 safe'), 'the marks are there after a reload');
  await mark('Army crackers', 'safe');
  check((await look()).meta.startsWith('4 safe'), 'pressing Safe again puts it back to not tried');
  await page.select('#allergy-show', 'allergic');
  check((await look()).rows === 2, 'the filter shows only the allergies');
  await page.select('#allergy-show', '');
  await page.type('#allergy-search', 'injector');
  check((await look()).rows > 10, 'search finds the injectors');
  await page.evaluate(() => { $('#allergy-search').value = ''; renderAllergies(); });
  for (const n of ['Pack of milk', 'Pack of sugar']) await mark(n, 'allergic');
  check(/all 4/.test((await look()).note), 'says when all four are found');
  await mark('Pack of oat flakes', 'allergic');
  check(/marked 5/.test((await look()).note), 'says when more than four are marked');
  await page.click('.al-slot.found button');
  check((await look()).count === '4 of 4 found', 'the cross on a slot takes it off');
  // The loot check on a drawn backpack holding two of the allergies and two other items, on the season character
  // (herring is the one the cross took off just now).
  const loot = mode => page.evaluate(async mode => {
    await switchMode(mode);
    showTab('loot'); await warmLoot();
    const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
    const c = document.createElement('canvas'), x = c.getContext('2d'), cell = 63, sx = 700, sy = 300, cols = 6, rows = 4;
    c.width = 1920; c.height = 1080;
    x.fillStyle = '#0b0c0d'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#121416'; x.fillRect(sx, sy, cols * cell, rows * cell);
    x.fillStyle = '#2c2f31';
    for (let i = 0; i <= cols; i++) x.fillRect(sx + i * cell, sy, 1, rows * cell + 1);
    for (let j = 0; j <= rows; j++) x.fillRect(sx, sy + j * cell, cols * cell + 1, 1);
    const at = [['Can of herring', 0, 0], ['Propital regenerative stimulant injector', 2, 0], ['Army crackers', 4, 0], ['Pack of milk', 0, 2]];
    const spots = {};
    for (const [name, i, j] of at) {
      const it = stashUi.catalog.find(o => o.name === name);
      x.drawImage(await load(`/api/stash/icon?id=${it.id}`), sx + i * cell, sy + j * cell, it.w * cell, it.h * cell);
      x.strokeStyle = '#5c5f61'; x.strokeRect(sx + i * cell + 0.5, sy + j * cell + 0.5, it.w * cell - 1, it.h * cell - 1);
      spots[name] = { x: sx + (i + it.w / 2) * cell, y: sy + (j + it.h / 2) * cell };
    }
    const img = await load(c.toDataURL('image/png'));
    await lootScan(img, { size: '1920x1080' });
    await lootCheck(img, { cursor: spots['Pack of milk'], screenSize: '1920x1080' });
    return { rows: lootUi.scan.rows.map(r => `${r.price?.name}${r.sure ? '' : ' ?'}${r.price?.allergic ? ' ALLERGIC' : ''}`), red: document.querySelectorAll('#loot-scan tr.allergic .allergy-warn').length, card: $('#loot-last').innerText.replace(/\s+/g, ' '), warn: !!document.querySelector('#loot-last .loot-card.allergic .allergy-warn') };
  }, mode);
  const season = await loot('pvp-season');
  console.log('Loot check, season:', JSON.stringify(season));
  check(season.red === 2 && season.warn && !season.rows.some(r => /(crackers|herring).*ALLERGIC/.test(r)), 'the loot check and the scan warn about the allergies and not about a safe item');
  await shot('ALLERGY_LOOT');
  const pvp = await loot('regular');
  check(!pvp.red && !pvp.warn, 'no warning on the PvP character, which has no traits');
  await page.evaluate(() => switchMode('pvp-season'));
  await page.click('.tabs button[data-tab="allergies"]');
  await page.setViewport({ width: 390, height: 844 });
  await page.evaluate(() => { $('.al-how').open = true; });
  await new Promise(r => setTimeout(r, 800));
  await shot('ALLERGY_PHONE');
  await fetch(`${base}/api/progress/reset`, { method: 'POST', body: JSON.stringify({ confirm: true, mode: 'pvp-season' }) });
  await page.waitForFunction(() => $('#allergy-count').textContent === '0 of 4 found', { timeout: 10000 }).then(() => check(true, 'starting the season character fresh empties the open page'), () => check(false, 'starting fresh empties the open page'));
  await browser.close();
  if (bad.length) { console.log(`FAILED ${bad.join('; ')}`); process.exit(1); }
  console.log('ALLERGIES OK');
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
