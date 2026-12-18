'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: opens the Hideout tab, sets a level, checks the
// keep list and the Intelligence Center level follow, then draws station names with "LEVEL n" under each
// (light on dark, like the game), reads it with the bundled OCR and saves what it read.
// Usage: node test/browser-hideout.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Estimating resolution|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico') && !r.url().includes('assets.tarkov.dev')) errors.push(`${r.status()} ${r.url()}`); });
  await page.setViewport({ width: 2000, height: 1088 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  await page.select('#mode-select', 'pvp-season');
  await page.waitForFunction(() => app.mode === 'pvp-season', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('[data-tab="hideout"]').click());
  await page.waitForFunction(() => document.querySelectorAll('#hideout-stations .hideout-station').length >= 15, { timeout: 60000 });
  // A mode switch can drop and reload the list just after it shows; wait until it's settled on the season.
  const settled = () => page.waitForFunction(() => hideoutUi.data && hideoutUi.mode === 'pvp-season' && !hideoutUi.loading, { timeout: 60000 });
  await settled();
  await new Promise(r => setTimeout(r, 1500));
  await settled();
  const info = await page.evaluate(() => {
    const d = hideoutUi.data;
    const s = d.stations.map(st => `${st.name} ${st.levels.length}`);
    const lv = d.stations.flatMap(st => st.levels);
    return { count: d.stations.length, names: s.join(', '), traders: lv.filter(l => l.traders.length).length, skills: lv.filter(l => l.skills.length).length, stationsNeeded: lv.filter(l => l.stations.length).length, items: Object.keys(d.items).length, keep: d.keep.length, withIcon: Object.values(d.items).filter(i => i.icon).length };
  });
  console.log(`Stations: ${info.count} (${info.names})`);
  console.log(`Levels needing traders ${info.traders}, skills ${info.skills}, other stations ${info.stationsNeeded}; ${info.items} items (${info.withIcon} with icons); keep list ${info.keep} kinds`);
  if (!info.traders || !info.stationsNeeded) errors.push('no trader or station requirements came through');
  console.log('HIDEOUT_PNG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 }));

  // Set Intelligence Center to 1 from the tab: the keep list shrinks and Settings follows.
  const intel = await page.evaluate(() => hideoutUi.data.stations.find(s => /intelligence/i.test(s.name))?.id);
  const keepBefore = await page.evaluate(() => hideoutUi.data.keep.reduce((a, k) => a + k.count, 0));
  await page.select(`select[data-station="${intel}"]`, '1');
  await page.waitForFunction(id => hideoutUi.data?.built[id] === 1, { timeout: 15000 }, intel);
  const after = await page.evaluate(() => ({ keep: hideoutUi.data.keep.reduce((a, k) => a + k.count, 0), ic: app.settings.profiles['pvp-season'].intelCenter, shown: document.querySelector('#intel-from-hideout').textContent }));
  console.log(`Intelligence Center 1: items to keep ${keepBefore} -> ${after.keep}, Settings level ${after.ic} (shows ${after.shown})`);
  if (after.keep >= keepBefore || after.ic !== 1 || after.shown !== '1') errors.push('setting a level did not update the keep list or the Intelligence Center level');

  // A fully built station moves to the "Fully built" fold at the bottom and can still be changed there.
  const top = await page.evaluate(() => { const s = hideoutUi.data.stations.find(x => !/intelligence/i.test(x.name) && (document.querySelector(`select[data-station="${x.id}"]`)?.options.length || 0) > 1); return { id: s.id, top: s.levels[s.levels.length - 1].level }; });
  await page.select(`select[data-station="${top.id}"]`, String(top.top));
  await page.waitForFunction(id => !!document.querySelector(`#hideout-built select[data-station="${id}"]`), { timeout: 15000 }, top.id);
  const fold = await page.evaluate(() => ({ count: document.querySelectorAll('#hideout-built .hideout-station').length, last: document.querySelector('#hideout-stations').lastElementChild?.id }));
  console.log(`Fully built fold: ${fold.count} station(s), last in the list: ${fold.last}`);
  if (fold.last !== 'hideout-built') errors.push('the fully built fold is not at the bottom');
  // Back to its lowest level (some stations start at 1, not 0).
  const low = await page.evaluate(id => document.querySelector(`select[data-station="${id}"]`).options[0].value, top.id);
  await page.select(`select[data-station="${top.id}"]`, low);
  await page.waitForFunction(id => !document.querySelector(`#hideout-built select[data-station="${id}"]`) && !!document.querySelector(`select[data-station="${id}"]`), { timeout: 15000 }, top.id);

  // Flea results mark an item still wanted.
  const flea = await page.evaluate(async () => {
    const k = hideoutUi.data.keep[0];
    const name = hideoutUi.data.items[k.id]?.name;
    const r = await api(`/api/flea/search?mode=pvp-season&q=${encodeURIComponent(name)}`);
    const hit = r.results.find(x => x.item.id === k.id);
    return { name, tag: hit?.hideout ? hideoutUsesText(hit.hideout) : null };
  });
  console.log(`Flea: ${flea.name} -> ${flea.tag}`);
  if (!flea.tag) errors.push('flea result has no hideout mark');

  // A picture of three stations with their level under each.
  const drawn = await page.evaluate(() => {
    const st = hideoutUi.data.stations.filter(s => s.name.length > 4 && s.levels.length >= 2).slice(0, 6);
    const pick = [st[0], st[2], st[4]].filter(Boolean).map((s, i) => ({ id: s.id, name: s.name, level: Math.min(s.levels.length, i + 1) }));
    const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
    const x = c.getContext('2d');
    x.fillStyle = '#0d0f10'; x.fillRect(0, 0, c.width, c.height);
    x.textBaseline = 'top';
    pick.forEach((p, i) => {
      const left = 200 + i * 520;
      x.fillStyle = '#1a1d1f'; x.fillRect(left - 20, 780, 420, 120);
      x.fillStyle = '#d8d2c4'; x.font = 'bold 22px Arial'; x.fillText(p.name.toUpperCase(), left, 800);
      x.fillStyle = '#9a958a'; x.font = '18px Arial'; x.fillText(`LEVEL ${p.level}`, left, 840);
    });
    window.__hideoutPicture = c.toDataURL('image/png');
    return pick;
  });
  console.log(`Drew: ${drawn.map(p => `${p.name} ${p.level}`).join(' | ')}`);
  const t0 = Date.now();
  await page.evaluate(async () => { const img = await loadImage(window.__hideoutPicture); await readHideoutPictures([img]); });
  const read = await page.evaluate(() => [...hideoutUi.found.values()].map(f => ({ id: f.stationId, name: f.name, level: f.level })));
  console.log(`OCR took ${((Date.now() - t0) / 1000).toFixed(1)}s. Status: ${await page.$eval('#hideout-ocr-status', e => e.textContent)}`);
  console.log(`Read: ${read.map(r => `${r.name} ${r.level}`).join(' | ')}`);
  const wrong = drawn.filter(p => !read.some(r => r.id === p.id && r.level === p.level));
  // Tick every row and save.
  await page.evaluate(() => { for (const f of hideoutUi.found.values()) f.checked = true; renderHideoutOcr(); });
  await page.click('#hideout-save-ocr');
  await page.waitForFunction(ids => ids.every(([id, lv]) => hideoutUi.data?.built[id] === lv), { timeout: 15000 }, read.filter(r => r.level != null).map(r => [r.id, r.level]));
  console.log(`Saved. Built now: ${JSON.stringify(await page.evaluate(() => hideoutUi.data.built))}`);

  // A real 4K screenshot of the Hideout's bottom bar (cropped): levels are "01", "02" under the icons.
  const bar = 'data:image/png;base64,' + require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'hideout-bar-4k.png')).toString('base64');
  await page.evaluate(() => clearHideoutOcr());
  const t1 = Date.now();
  await page.evaluate(async src => { const img = await loadImage(src); await readHideoutPictures([img]); }, bar);
  const real = await page.evaluate(() => Object.fromEntries([...hideoutUi.found.values()].map(f => [f.name, f.level])));
  console.log(`4K bar took ${((Date.now() - t1) / 1000).toFixed(1)}s: ${JSON.stringify(real)}`);
  const expect = { Heating: 2, 'Intelligence Center': 1, 'Shooting Range': 1, 'Water Collector': 2 };
  const barWrong = Object.entries(expect).filter(([n, lv]) => real[n] !== lv).map(([n]) => n);
  // Covered by a badge or blank: no level rather than a wrong one.
  for (const [n, ok] of [['Generator', [null, 3]], ['Gym', [null]], ['Cultist Circle', [null]]]) if (n in real && !ok.includes(real[n])) barWrong.push(n);
  if (barWrong.length) errors.push(`4K bar misread: ${barWrong.join(', ')}`);
  await page.evaluate(() => clearHideoutOcr());

  // Put the CI character back.
  await page.evaluate(async () => { const levels = Object.fromEntries(Object.keys(hideoutUi.data.built).map(k => [k, 0])); await saveHideoutLevels(levels); });
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (wrong.length || errors.length) { console.log(`FAIL misread: ${wrong.map(p => p.name).join(', ') || 'none'}`); process.exit(1); }
  console.log('ok   hideout tab works in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
