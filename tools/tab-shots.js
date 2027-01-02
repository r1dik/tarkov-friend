'use strict';
// Pictures of every tab with live data and a made-up character, at desktop, narrow and phone size, plus a
// check of each page for cut-off or overlapping parts, missing pictures and odd text.
// Run by hand in the trace workflow (capture=test, maps=tools/tab-shots.js). Usage: node tools/tab-shots.js URL CHROME
// SHOT_ONLY: a comma list of picture names to print (all when empty).
const puppeteer = require('puppeteer-core');
const TABS = ['map', 'planner', 'quests', 'flea', 'loot', 'hideout', 'needed', 'uses', 'documents', 'allergies', 'ammo', 'trades', 'settings'];
const SIZES = { desk: [1600, 1000], narrow: [900, 900], phone: [390, 844] };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const [base, chrome] = process.argv.slice(2);
  const only = (process.env.SHOT_ONLY || '').split(',').filter(Boolean);
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  const get = p => fetch(base + p).then(r => r.json());
  // A made-up character per mode: a few quests done and active, some stations, a level.
  for (const [mode, level, take] of [['regular', 22, 25], ['pve', 41, 60]]) {
    const { tasks } = await get(`/api/tasks?mode=${mode}`);
    const sorted = tasks.slice().sort((a, b) => (a.minPlayerLevel || 0) - (b.minPlayerLevel || 0));
    await post('/api/progress/bulk', { mode, changes: sorted.slice(0, take).map((t, i) => ({ taskId: t.id, status: i % 3 ? 'done' : 'active' })) });
    const h = await get(`/api/hideout?mode=${mode}`);
    await post('/api/hideout', { mode, levels: Object.fromEntries(h.stations.slice(0, 14).map((s, i) => [s.id, i % 3 + (mode === 'pve' ? 1 : 0)])) });
    await post('/api/settings', { profiles: { [mode]: { playerLevel: level } } });
  }
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const shot = async (page, name, opts = {}) => { if (only.length && !only.includes(name)) return; console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, ...opts })}`); };
  const audit = (page, name) => page.evaluate(name => {
    const root = document.querySelector('.tab.active'), out = [], W = innerWidth;
    const seen = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    if (document.documentElement.scrollWidth > W + 1) out.push(`page wider than the window by ${document.documentElement.scrollWidth - W}`);
    const label = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.split(' ').join('.') : ''} "${(el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
    const scrolls = el => { for (let e = el.parentElement; e; e = e.parentElement) if (/(auto|scroll)/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1) return e; return null; };
    const past = [], cut = [], inScroll = new Set();
    for (const el of document.querySelectorAll('.topbar *, .tab.active *')) {
      if (!seen(el) || el.closest('.leaflet-container') || el.closest('svg')) continue;
      const r = el.getBoundingClientRect();
      if (r.right > W + 1 && !past.some(p => p.contains(el))) { const s = scrolls(el); if (s) inScroll.add(label(s).slice(0, 60)); past.push(el); if (!s || s === root) out.push(`off the right edge: ${label(el)}`); }
      if (el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible' && el.clientWidth) cut.push(label(el));
    }
    if (inScroll.size) out.push(`scrolls sideways: ${[...inScroll].slice(0, 3).join('; ')}`);
    if (cut.length) out.push(`cut text ${cut.length}: ${cut.slice(0, 4).join('; ')}`);
    const imgs = [...root.querySelectorAll('img')].filter(i => i.complete && !i.naturalWidth && seen(i));
    if (imgs.length) out.push(`missing pictures ${imgs.length}: ${imgs.slice(0, 4).map(i => i.src).join(' ')}`);
    const txt = root.innerText;
    const odd = txt.match(/.{0,30}(undefined|NaN|\[object|null|Infinity|[0-9a-f]{24}).{0,30}/g);
    if (odd) out.push(`odd text ${odd.length}: ${odd.slice(0, 5).join(' || ')}`);
    const zero = txt.match(/.{0,40}₽[01]\b(?![,.\d]).{0,20}/g);
    if (zero) out.push(`prices of 0 or 1: ${zero.length}: ${zero.slice(0, 5).join(' || ')}`);
    return `AUDIT ${name}: ${out.length ? out.slice(0, 14).join('\n    ') : 'clean'}`;
  }, name);
  const errors = [];
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    await post('/api/mode', { mode });
    for (const [size, [w, h]] of Object.entries(SIZES)) {
      if (mode !== 'regular' && size !== 'desk') continue;
      const page = await browser.newPage();
      page.on('pageerror', e => errors.push(`${mode} ${size}: ${e.message}`));
      await page.setViewport({ width: w, height: h, isMobile: size === 'phone', hasTouch: size === 'phone' });
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
      for (const tab of TABS) {
        if (mode !== 'pvp-season' && tab === 'allergies') continue; // season character only
        await page.evaluate(t => document.querySelector(`.tabs button[data-tab="${t}"]`).click(), tab);
        if (tab === 'flea') await page.evaluate(() => { $('#flea-search').value = 'graphics'; $('#flea-search').dispatchEvent(new Event('input')); });
        await wait(tab === 'map' || tab === 'loot' ? 4000 : 1800);
        const name = `${mode}-${size}-${tab}`;
        console.log(await audit(page, name));
        await shot(page, name);
        if (size === 'phone' && tab === 'map') { await page.click('#map-options'); await wait(400); await shot(page, `${name}-options`); await page.click('#map-options'); }
        if (size !== 'desk') { const long = await page.evaluate(() => { const t = document.querySelector('.tab.active'); const b = t.scrollTop; t.scrollTop = 700; return t.scrollTop > b + 50; }); if (long && tab !== 'map') await shot(page, `${name}-lower`); }
        if (tab === 'quests') {
          await page.select('#quest-view', 'chain'); await wait(600);
          console.log(await audit(page, `${name}-chain`)); await shot(page, `${name}-chain`);
          await page.select('#quest-view', 'list'); await wait(300);
          console.log(`BACK TO LIST ${name}: trader filter now "${await page.$eval('#quest-trader', e => e.selectedOptions[0].textContent)}", ${await page.$eval('#quest-count', e => e.textContent)}`);
          await page.select('#quest-trader', '');
          await page.evaluate(() => $('#import-toggle').click()); await wait(600);
          console.log(await audit(page, `${name}-import`)); await shot(page, `${name}-import`);
        }
        if (tab === 'flea') { await page.evaluate(() => $('#stash-toggle').click()); await wait(800); console.log(await audit(page, `${name}-stash`)); await shot(page, `${name}-stash`); }
      }
      // Opened again with that tab as the last one used: is anything in it?
      if (size === 'desk' && mode === 'regular') for (const tab of TABS) {
        await page.evaluate(t => localStorage.setItem('tf-tab', t), tab);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length, { timeout: 60000 });
        await wait(2500);
        const len = await page.evaluate(() => { const t = document.querySelector('.tab.active'); return `${t.id}: ${t.innerText.length} letters, ${t.querySelectorAll('tr, .hideout-station, .needed-row, .trade-row, .quest').length} rows`; });
        console.log(`REOPEN ${tab}: ${len}`);
      }
      await page.close();
    }
  }
  // Every marker on every map: what its popup says.
  await post('/api/mode', { mode: 'regular' });
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(`maps: ${e.message}`));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.evaluateOnNewDocument(() => localStorage.setItem('tf-tab', 'map'));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
  await page.evaluate(() => { for (const k of LAYER_KEYS) { const e = document.getElementById(`layer-${k}`); if (!e.checked) { e.checked = true; e.dispatchEvent(new Event('change')); } } });
  for (const m of await page.$$eval('#map-select option', o => o.map(x => x.value))) {
    await page.select('#map-select', m); await wait(5000);
    console.log(await page.evaluate(m => {
      const out = [], layers = {};
      for (const [k, g] of Object.entries(mapView.layers)) {
        const ms = g.getLayers ? g.getLayers() : [g];
        layers[k] = ms.length;
        const texts = ms.map(x => { const p = x.getPopup?.(); if (!p) return x.options?.icon?.options?.html || ''; let c = p.getContent(); if (typeof c === 'function') c = c(x); return String(c); });
        const odd = texts.filter(t => /undefined|NaN|null|\[object|\b[0-9a-f]{24}\b/.test(t.replace(/<img[^>]*>/g, '').replace(/href="[^"]*"/g, '')));
        if (odd.length) out.push(`${k} odd ${odd.length}: ${odd.slice(0, 2).join(' ## ').slice(0, 300)}`);
        if (['bosses', 'cultists', 'switches', 'extracts', 'doors'].includes(k)) out.push(`${k}: ${[...new Set(texts.map(t => t.replace(/<br>/g, ', ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()))].slice(0, k === 'doors' ? 6 : 40).join(' / ').slice(0, 1800)}`);
      }
      out.unshift(JSON.stringify(layers));
      const broken = [...document.querySelectorAll('#map img')].filter(i => i.complete && !i.naturalWidth).map(i => i.src);
      if (broken.length) out.push(`missing pictures: ${[...new Set(broken)].slice(0, 5).join(' ')}`);
      out.push(`raid panel: ${$('#raid-panel').innerText.replace(/\s+/g, ' ').slice(0, 700)}`);
      return `MAPS ${m}: ${out.join('\n    ')}`;
    }, m));
    await shot(page, `map-${m}`);
  }
  console.log(`PAGE ERRORS ${errors.length}: ${errors.slice(0, 10).join(' | ')}`);
  await browser.close();
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
