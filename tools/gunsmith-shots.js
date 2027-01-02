'use strict';
// Pictures and every word of the Gunsmith tab in the states a player meets, to read it as a whole. Runs on the old tab too.
// Usage: node tools/gunsmith-shots.js [names, comma list] http://localhost:7399 /path/to/chrome   (prints NAME_JPG base64 and TEXT lines)
const puppeteer = require('puppeteer-core');
const [base, chrome] = process.argv.slice(2).filter(Boolean).slice(-2), only = (process.argv.slice(2, -2)[0] || '').split(',').filter(Boolean);
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1600, height: 1200 } });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGE ERROR', e.message));
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  const mode = 'pvp-season';
  await post('/api/mode', { mode });
  const { tasks } = await (await fetch(`${base}/api/tasks?mode=${mode}`)).json();
  await post('/api/progress', { mode, taskId: tasks.find(t => t.name === 'Gunsmith - AKS-74U').id, status: 'active' });
  const { traders } = await (await fetch(`${base}/api/trades?mode=${mode}`)).json();
  const levels = l => post('/api/trades/traders', { mode, levels: Object.fromEntries(traders.map(t => [t.id, Math.min(l[t.name] || l.rest || 1, t.max)])) });
  const settled = async () => { await wait(300); await page.waitForFunction(() => gsUi.db && !gsUi.busy && (gsUi.build || document.querySelector('.gs-verdict')), { timeout: 60000 }); };
  const shot = async (name, sel = '#tab-gunsmith') => {
    console.log(`TEXT ${name} ${JSON.stringify(await page.evaluate(s => document.querySelector(s).innerText, sel))}`);
    if (only.length && !only.includes(name)) return;
    await page.waitForFunction(() => [...document.querySelectorAll('#tab-gunsmith img')].every(i => i.complete || i.loading === 'lazy'), { timeout: 15000 }).catch(() => {});
    await wait(700);
    console.log(`${name}_JPG ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 78 })}`);
  };
  const free = () => page.evaluate(() => { const b = document.querySelector('#gs-kind-gun'); if (b) b.click(); else { $('#gs-quest').value = ''; $('#gs-quest').dispatchEvent(new Event('change')); } });
  const quest = async name => { await page.evaluate(n => { document.querySelector('#gs-kind-quest')?.click(); $('#gs-quest').value = gsUi.data.steps.find(s => s.name === n).id; $('#gs-quest').dispatchEvent(new Event('change')); }, name); await settled(); };
  const gun = async short => { await page.evaluate(s => { $('#gs-gun').value = gsUi.db.items.find(i => i.gun && i.short === s).id; $('#gs-gun').dispatchEvent(new Event('change')); }, short); await settled(); };
  const open = async re => {
    await page.evaluate(src => { const r = new RegExp(src, 'i'); [...document.querySelectorAll('.gs-part, .gs-empty, .gv-tile')].find(b => r.test(b.dataset.slot || b.querySelector('small, .gv-slot')?.textContent || b.textContent)).click(); }, re);
    await page.waitForFunction(() => gsUi.othersDone, { timeout: 60000 }); await wait(200);
    await page.evaluate(() => { for (const d of document.querySelectorAll('#gs-picker details')) d.open = true; if (!document.querySelector('.gv')) $('#gs-picker').scrollIntoView({ block: 'center' }); });
  };
  const close = () => page.evaluate(() => $('#gs-close')?.click());
  await levels({ Peacekeeper: 2, Jaeger: 2 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
  await page.click('.tabs button[data-tab="gunsmith"]');
  await settled();
  await shot('LOW'); // the active quest, one part out of reach
  await open('foregrip'); await shot('LOW_GRIP'); await close();
  await open('magazine'); await shot('LOW_MAG', '#gs-picker'); await close();
  await page.evaluate(() => { const d = $('.gs-close'); if (d) d.open = true; }); await shot('LOW_CLOSE');
  await quest('Gunsmith Master - Part 1'); await shot('LOW_MASTER');
  await levels({ rest: 3 }); await wait(1500); await settled();
  await quest('Gunsmith - MP-133'); await shot('PASS');
  await open('.'); await shot('PASS_PICK', '#gs-picker');
  const took = await page.evaluate(() => { const n = [...gsUi.others].find(([, r]) => r.how === 'rebuild' || r.how === 'swap'); if (n) gsTake(n[0]); return !!n; });
  await wait(300); if (took) { await shot('PINS'); await page.evaluate(() => $('#gs-reset')?.click()); await settled(); }
  await quest('Gunsmith - M4A1'); await shot('M4'); await open('handguard'); await shot('M4_PICK', '#gs-picker'); await close();
  await quest('Gunsmith Master - Part 1'); await page.click('#gs-now'); await settled(); await shot('ANYONE'); await page.click('#gs-now'); await settled();
  // States the search never ends in on its own.
  for (const [name, r] of [['NONE', { build: null, why: 'numbers' }], ['NO_DATA', { build: null, why: 'nogun' }], ['ERROR', { build: null, why: 'error', error: 'out of memory' }]]) {
    await page.evaluate(r => { gsUi.result = r; gsUi.build = null; gsRender(); }, r); await shot(name);
  }
  await quest('Gunsmith - AKS-74U');
  for (const w of [900, 390]) { await page.setViewport({ width: w, height: w > 500 ? 1200 : 1500 }); await wait(300); await shot(`LOW_${w}`); }
  await open('magazine'); await shot('PHONE_PICK'); await close();
  await page.setViewport({ width: 1920, height: 1080 });
  await free(); await settled(); await gun('MP5'); await shot('FREE');
  await open('stock'); await shot('FREE_PICK'); await close();
  await page.evaluate(() => { const k = gsUi.build.kids, i = gsItem(gsUi.build.n).slots.findIndex((s, j) => s.req && k[j]); if (i >= 0) delete k[i]; else delete k[0]; gsRender(); }); await shot('FREE_GAP');
  await page.evaluate(() => $('#gs-reset').click()); await page.evaluate(() => $('#gv-list').click()); await shot('FREE_LIST');
  await page.evaluate(() => $('#gv-picture').click());
  // Every sentence there is over all quests, three trader levels, once each.
  await page.setViewport({ width: 1600, height: 1200 });
  const seen = new Set();
  for (const l of [1, 2, 4]) {
    await levels({ rest: l }); await wait(1200);
    for (const s of await page.evaluate(() => gsUi.data.steps.map(x => x.name).filter((n, i, a) => a.indexOf(n) === i))) {
      await quest(s);
      for (const t of await page.evaluate(() => [...document.querySelectorAll('.gs-verdict, .gs-side p, .gs-side li, .gs-side small')].map(e => e.innerText))) for (const x of t.split('\n')) seen.add(x.replace(/[₽\d][\d,.]*/g, '#'));
    }
  }
  console.log(`SENTENCES ${JSON.stringify([...seen].sort())}`);
  await browser.close();
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
