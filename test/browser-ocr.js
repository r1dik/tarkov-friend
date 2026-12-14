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
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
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
  console.log(`Saved. Quests now marked: ${await page.evaluate(() => Object.keys(app.progress).length)}`);
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (missed.length || errors.length) { console.log(`FAIL missed: ${missed.join(', ') || 'none'}`); process.exit(1); }
  console.log('ok   picture reading works in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
