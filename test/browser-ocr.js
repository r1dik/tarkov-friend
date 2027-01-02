'use strict';
// Runs in CI with real Chrome: opens the app, draws a made-up quest list with real quest names
// as light text on a dark background (like the game), reads it with the bundled OCR, and saves.
// (The page keeps a live event stream open, so it never goes network-idle.)
// Usage: node test/browser-ocr.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Tesseract logs notes like "Estimating resolution" as errors; failed loads are caught below by URL.
  page.on('console', m => { if (m.type() === 'error' && !/Estimating resolution|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 2000, height: 1088 }); // the user's app window size
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  // Every checkbox on the map's sidebar sits on the line of its own words.
  const boxes = await page.evaluate(() => [...document.querySelectorAll('#tab-map .check')].filter(l => !l.hidden).map(l => {
    const box = l.querySelector('input').getBoundingClientRect(), lab = l.getBoundingClientRect();
    const mid = box.top + box.height / 2;
    return { text: l.textContent.trim(), height: Math.round(lab.height), sameLine: mid > lab.top && mid < lab.bottom && box.left < lab.left + 30 };
  }));
  console.log(`Map checkboxes: ${boxes.map(b => `${b.text} (${b.height}px${b.sameLine ? '' : ', NOT on its line'})`).join(' | ')}`);
  if (boxes.some(b => !b.sameLine || b.height > 30)) errors.push('a map checkbox is not on the same line as its words');
  console.log('SIDEBAR_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: 320, height: 470 } }));
  // Clicking the words ticks the box.
  const before = await page.$eval('#layer-scav', e => e.checked);
  await page.evaluate(() => [...document.querySelectorAll('#tab-map .check')].find(l => l.textContent.includes('Scav')).click());
  if ((await page.$eval('#layer-scav', e => e.checked)) === before) errors.push('clicking "Scav extracts" did not tick its box');
  const picked = await page.evaluate(() => {
    const names = app.tasks.map(t => t.name).filter(n => n.split(' ').length >= 2 && n.length < 28 && !/[^A-Za-z0-9 \-']/.test(n));
    const pick = [names[3], names[40], names[90], names[150]].filter(Boolean);
    document.querySelector('[data-tab="quests"]').click();
    document.querySelector('#import-toggle').click();
    const c = document.createElement('canvas');
    c.width = 1920; c.height = 1080;
    const x = c.getContext('2d');
    x.fillStyle = '#101214'; x.fillRect(0, 0, c.width, c.height);
    x.font = '16px Arial'; x.textBaseline = 'top';
    pick.concat(['Sell everything']).forEach((n, i) => {
      x.fillStyle = '#1c1f22'; x.fillRect(70, 114 + i * 48, 1230, 34);
      x.fillStyle = '#beb8aa';
      x.fillText(n, 90, 120 + i * 48); x.fillText('Prapor', 520, 120 + i * 48); x.fillText('Customs', 760, 120 + i * 48); x.fillText('Active', 1100, 120 + i * 48);
    });
    window.__testPicture = c.toDataURL('image/png');
    return pick;
  });
  console.log(`Drew quest names: ${picked.join(' | ')}`);
  const t0 = Date.now();
  await page.evaluate(async () => { const img = await loadImage(window.__testPicture); await readPictures([img]); });
  const found = await page.evaluate(() => [...importUi.matches.values()].map(m => m.name));
  console.log(`OCR took ${((Date.now() - t0) / 1000).toFixed(1)}s. Status: ${await page.$eval('#ocr-status', e => e.textContent)}`);
  console.log(`Found: ${found.join(' | ')}`);
  const missed = picked.filter(n => !found.includes(n));
  await page.click('#ocr-save');
  await page.waitForFunction(n => n.every(name => app.tasks.some(t => t.name === name && app.progress[t.id])), { timeout: 15000 }, found);
  const pvpMarked = await page.evaluate(() => Object.keys(app.progress).length);
  console.log(`Saved. Quests now marked: ${pvpMarked}`);

  // A crop of the user's 4K trader Tasks list: dark blue rows are completed quests, the brown one is not.
  const shot = 'data:image/png;base64,' + require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'tasks-list-4k.png')).toString('base64');
  await page.evaluate(() => { importUi.matches.clear(); renderOcrResults(); });
  await page.evaluate(async src => { const img = await loadImage(src); await readPictures([img]); }, shot);
  const rows = await page.evaluate(() => [...importUi.matches.values()].map(m => ({ name: m.name, blue: !!m.completedRow, pick: m.pick })));
  console.log(`Tasks list rows: ${rows.map(r => `${r.name}${r.blue ? ' (blue, Done)' : ` (${r.pick})`}`).join(' | ')}`);
  console.log(`Status: ${await page.$eval('#ocr-status', e => e.textContent)}`);
  const blueRows = rows.filter(r => r.blue);
  if (blueRows.length < 6 || blueRows.some(r => r.pick !== 'done')) errors.push('blue rows were not read as completed');
  if (rows.some(r => /persuasion/i.test(r.name) && r.blue)) errors.push('the brown row was read as completed');
  await page.evaluate(() => { importUi.matches.clear(); renderOcrResults(); });

  // Each mode is its own character: switch with the header menu, set a level, switch back.
  await page.select('#mode-select', 'pve');
  await page.waitForFunction(() => app.mode === 'pve' && Object.keys(app.progress).length === 0 && app.tasks.length > 100, { timeout: 60000 });
  await page.evaluate(() => document.querySelector('[data-tab="settings"]').click());
  const label = await page.$eval('#profile-mode', e => e.textContent);
  await page.$eval('[data-profile="playerLevel"]', e => { e.value = '33'; });
  await page.evaluate(() => document.querySelector('#settings-form').requestSubmit());
  await page.waitForFunction(() => app.settings.profiles.pve.playerLevel === 33, { timeout: 10000 });
  const saved = await page.evaluate(() => fetch('/api/settings').then(r => r.json()));
  await page.select('#mode-select', 'regular');
  await page.waitForFunction(n => app.mode === 'regular' && Object.keys(app.progress).length === n, { timeout: 60000 }, pvpMarked);
  const regularLevel = await page.$eval('[data-profile="playerLevel"]', e => e.value);
  console.log(`Mode switch: settings showed "${label}", PvE level ${saved.profiles.pve.playerLevel}, PvP level ${saved.profiles.regular.playerLevel} (field shows ${regularLevel}), PvP quests back: ${pvpMarked}`);
  if (label !== 'PvE' || saved.profiles.regular.playerLevel !== 1 || regularLevel !== '1') errors.push('mode switch kept the wrong character');
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (missed.length || errors.length) { console.log(`FAIL missed: ${missed.join(', ') || 'none'}`); process.exit(1); }
  console.log('ok   picture reading works in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
