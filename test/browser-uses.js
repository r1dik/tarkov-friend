'use strict';
// Runs in CI with real Chrome and real tarkov.dev data: opens the Item uses tab and looks up an item with many uses, one
// with none, a key, one that only counts among others, a part and a tool, on all three characters.
// Usage: node test/browser-uses.js http://localhost:7399 /path/to/chrome. SHOTS=1 prints pictures.
const puppeteer = require('puppeteer-core');
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const errors = [];
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());
  const get = p => fetch(base + p).then(r => r.json());
  // A made-up character: early quests done, a few open, half a hideout.
  const { tasks } = await get('/api/tasks?mode=regular');
  const early = tasks.slice().sort((a, b) => (a.minPlayerLevel || 0) - (b.minPlayerLevel || 0));
  await post('/api/progress/bulk', { mode: 'regular', changes: early.slice(0, 60).map((t, i) => ({ taskId: t.id, status: i % 4 ? 'done' : 'active' })) });
  const h = await get('/api/hideout?mode=regular');
  await post('/api/hideout', { mode: 'regular', levels: Object.fromEntries(h.stations.map((s, i) => [s.id, Math.min(s.levels.length, i % 3)])) });
  await post('/api/settings', { profiles: { regular: { playerLevel: 20 } } });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico') && !r.url().includes('assets.tarkov.dev')) errors.push(`${r.status()} ${r.url()}`); });
  const shot = async name => { if (process.env.SHOTS) { await page.evaluate(() => Promise.race([Promise.all([...document.querySelectorAll('.tab.active img')].filter(i => { const r = i.getBoundingClientRect(); return r.top < innerHeight && r.width; }).map(i => (i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })))), new Promise(r => setTimeout(r, 4000))])); console.log(`USES_SHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 62 })}`); } };
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100, { timeout: 60000 });
  const mode = async m => { if (await page.evaluate(() => app.mode) !== m) { await page.select('#mode-select', m); await page.waitForFunction(x => app.mode === x && app.tasks.length > 100, { timeout: 60000 }, m); } };
  await mode('regular');
  await page.click('.tabs button[data-tab="uses"]');
  // Types a search the way a person does and waits for the first match's page.
  const look = async (q, name) => {
    await page.evaluate(() => { document.querySelector('#uses-search').value = ''; });
    await page.type('#uses-search', q);
    await page.waitForFunction((x, n) => usesUi.found?.q === x && usesUi.found.mode === app.mode && (!n ? !usesUi.found.items.length : usesUi.data?.mode === app.mode && usesUi.data.item.name === n && usesUi.id === usesUi.data.item.id), { timeout: 60000 }, q, name)
      .catch(() => errors.push(`searching "${q}" didn't open ${name || 'an empty list'}`));
    return page.evaluate(() => ({ found: [...document.querySelectorAll('.uses-hit b')].slice(0, 5).map(b => b.textContent), text: document.querySelector('#uses-item').innerText.replace(/\s+/g, ' '),
      secs: [...document.querySelectorAll('.uses-sec h3')].map(x => x.textContent.trim().replace(/\s+/g, ' ')), notes: [...document.querySelectorAll('.uses-note')].map(x => x.innerText), rows: document.querySelectorAll('.uses-row').length }));
  };
  const say = (what, r) => console.log(`${what}: ${r.secs.join(', ') || 'no sections'}${r.notes.length ? ` | NOTE ${r.notes.join(' / ').slice(0, 260)}` : ''} | ${r.text.slice(0, 700)}`);
  const odd = (what, r) => { const m = r.text.match(/.{0,30}(undefined|NaN|\[object|null|Infinity|[0-9a-f]{24}).{0,30}/); if (m) errors.push(`${what}: odd text "${m[0]}"`); };
  for (const m of ['regular', 'pvp-season', 'pve']) {
    await mode(m);
    const LIST = [['bolts', 'Bolts', ['Hideout', 'Crafts', 'Barters']], ['rat cola', 'Can of RatCola soda', null], ['factory emergency', 'Factory emergency exit key', ['Doors']], ['salewa', 'Salewa first aid kit', ['Quests']], ['toolset', 'Toolset', ['Crafts']],
      ['gpu', 'Graphics card', ['Other uses']], ['dogtag usec', 'Dogtag USEC', ['Quests', 'Barters']], ['red rebel', 'Red Rebel ice pick', ['Doors']], ['unknown device', 'Unknown device fragment', null], ['moonshine', 'Bottle of Fierce Hatchling moonshine', ['Other uses']], ['m855a1', '5.56x45mm M855A1', ['Guns that shoot it']]];
    for (const [q, name, secs] of LIST) {
      const r = await look(q, name);
      say(`${m} ${q}`, r); odd(`${m} ${q}`, r);
      if (secs) for (const s of secs) if (!r.secs.some(x => x.startsWith(s))) errors.push(`${m} ${q}: no "${s}" section`);
      if (q === 'unknown device' && !r.secs.length && !/No list has a use for it/.test(r.notes.join())) errors.push(`${m}: an item with no use doesn't say so`);
      if (['bolts', 'rat cola', 'factory emergency', 'unknown device', 'toolset'].includes(q) && m !== 'pve') await shot(`${m}-${q.replace(/ /g, '-')}`);
    }
    // The number still needed is the one on the Needed items tab.
    const same = await page.evaluate(async mode => {
      const list = (await api(`/api/needed?mode=${mode}`)).items.filter(i => !i.group).slice(0, 60), off = [];
      for (const i of list) { const u = await api(`/api/uses?mode=${mode}&id=${i.id}`); if (u.want.left !== i.need) off.push(`${i.name}: ${u.want.left} here, ${i.need} there`); }
      return { n: list.length, off };
    }, m);
    console.log(`${m}: ${same.n} items against Needed items, ${same.off.length} differ ${same.off.slice(0, 5).join('; ')}`);
    if (same.off.length) errors.push(`${m}: differs from Needed items: ${same.off.slice(0, 3).join('; ')}`);
  }
  await mode('regular');
  // A spread of other items, every sort there is: each page is made without an error or odd text.
  const sweep = await page.evaluate(async () => {
    const all = (await api('/api/stash/items?mode=regular')).items.map(i => i.id), bad = [], step = Math.floor(all.length / 220);
    let some = 0;
    for (let n = 0; n < all.length; n += step) {
      await openUses(all[n]);
      const t = document.querySelector('#uses-item').innerText, odd = t.match(/.{0,30}(undefined|NaN|\[object|\bnull\b|Infinity|[0-9a-f]{24}|an item tarkov\.dev has no data).{0,30}/);
      if (usesUi.data?.item && !t.includes(usesUi.data.item.name)) bad.push(`${all[n]}: page not drawn`);
      if (odd) bad.push(`${usesUi.data.item.name}: "${odd[0]}"`);
      if (document.querySelectorAll('.uses-sec').length) some++;
    }
    document.querySelectorAll('.uses-get').forEach(d => { d.open = true; });
    return { n: Math.ceil(all.length / step), some, bad };
  });
  console.log(`Sweep: ${sweep.n} items drawn, ${sweep.some} with a use, ${sweep.bad.length} odd ${sweep.bad.slice(0, 5).join(' | ')}`);
  if (sweep.bad.length) errors.push(`odd pages: ${sweep.bad.slice(0, 3).join(' | ')}`);
  await look('salewa', 'Salewa first aid kit');
  await page.evaluate(() => { const d = document.querySelector('details.uses-get'); if (d) { d.open = true; d.scrollIntoView(); } });
  await shot('where-to-get');
  // A name nobody has, and back.
  const none = await look('zzqx', null);
  console.log(`zzqx: ${await page.$eval('#uses-found', e => e.innerText)}`); if (!none) errors.push('no answer');
  // How many he has: one number here and on Needed items, whichever tab he changes it on.
  const input = '#uses-item [data-have] input', plus = '#uses-item [data-have] button[data-step="1"]', minus = '#uses-item [data-have] button[data-step="-1"]';
  const row = id => `.needed-row[data-id="${id}"]`, saved = (m, id) => get(`/api/needed?mode=${m}`).then(d => d.items.find(i => i.id === id)?.have);
  const until = (what, f, ...a) => page.waitForFunction(f, { timeout: 15000 }, ...a).catch(() => errors.push(what));
  // After a switch of character the page is drawn again as quests and prices come in: a person waits for it, so does this.
  const calm = async what => {
    const n = await page.evaluate(() => new Promise(done => { const box = document.querySelector('.tab.active'), t0 = Date.now(); let n = 0, t; const end = () => { o.disconnect(); done(n); }, o = new MutationObserver(() => { n++; clearTimeout(t); if (Date.now() - t0 > 15000) end(); else t = setTimeout(end, 900); }); o.observe(box, { childList: true, subtree: true }); t = setTimeout(end, 900); setTimeout(() => { clearTimeout(t); end(); }, 16000); }));
    if (n) console.log(`${what}: drawn again ${n} time(s) before it was still`);
    if (n > 12) errors.push(`${what}: the page keeps being drawn again (${n} times)`);
  };
  const tab = t => page.click(`.tabs button[data-tab="${t}"]`);
  await page.evaluate(() => { document.querySelector('#needed-hide-done').checked = false; });
  for (const m of ['regular', 'pvp-season']) {
    await mode(m); await tab('uses');
    const own = (await get(`/api/needed?mode=${m}`)).items.find(i => !i.group && i.total > 20 && i.total < 200);
    await look(own.name, own.name);
    await until(`${m}: no counter for ${own.name}`, id => usesUi.data?.item.ids.includes(id) && !!document.querySelector('#uses-item [data-have] input'), own.id);
    await calm(`${m} Item uses`);
    for (let i = 0; i < 6; i++) await page.click(plus);
    await page.click(minus);
    const now = await page.evaluate(() => [document.querySelector('#uses-item [data-have] input').value, document.querySelector('[data-need]').textContent, document.activeElement.dataset.step]);
    await wait(900);
    console.log(`${m} counter, ${own.name}: ${now.join(' | ')}; saved ${await saved(m, own.id)}`);
    if (now[0] !== '5' || now[2] !== '-1' || await saved(m, own.id) !== 5 || !now[1].includes(`need ${(own.total - 5).toLocaleString('en-US')}:`)) errors.push(`${m}: the counter on Item uses is off: ${now.join(' | ')}`);
    await shot(`${m}-counter`);
    await tab('needed');
    await until(`${m}: Needed items doesn't show the count set on Item uses`, s => document.querySelector(`${s} input`)?.value === '5', row(own.id));
    await shot(`${m}-needed`);
    // And the other way round, typed.
    await until(`${m}: Needed items is still loading`, () => !neededUi.stale);
    await calm(`${m} Needed items`);
    // The list is drawn anew (another item's count changed) while he's typing: his typing and his place in it stay.
    await page.click(`${row(own.id)} input`, { clickCount: 3 }); await page.keyboard.type('1');
    const other = await page.evaluate(id => neededUi.data.items.find(i => i.id !== id && !i.group && i.total > 3).id, own.id);
    await post('/api/needed', { mode: m, id: other, have: 1 });
    await until(`${m}: Needed items doesn't show another item's new count`, s => document.querySelector(`${s} input`)?.value === '1', row(other));
    await page.keyboard.type('2'); await page.keyboard.press('Enter');
    await wait(600);
    if (await saved(m, own.id) !== 12) errors.push(`${m}: typed 12 on Needed items, saved ${await saved(m, own.id)}`);
    await tab('uses');
    await until(`${m}: Item uses doesn't show the count set on Needed items`, () => document.querySelector('#uses-item [data-have] input')?.value === '12');
    await calm(`${m} Item uses again`);
    // Changed in another window while he's typing here: his typing stays, and his number counts.
    await page.click(input, { clickCount: 3 }); await page.keyboard.type('3');
    await post('/api/needed', { mode: m, id: own.id, have: 9 });
    await wait(700);
    if (await page.$eval(input, i => i.value) !== '3') errors.push(`${m}: typing was lost when the count changed elsewhere`);
    await page.keyboard.type('4'); await page.keyboard.press('Enter'); await wait(500);
    if (await saved(m, own.id) !== 34) errors.push(`${m}: typed 34, saved ${await saved(m, own.id)}`);
    await post('/api/needed', { mode: m, id: own.id, have: 2 });
    await until(`${m}: a count changed elsewhere doesn't show on Item uses`, () => document.querySelector('#uses-item [data-have] input')?.value === '2');
  }
  if ((await get('/api/needed?mode=pve')).items.some(i => i.have)) errors.push('a count went to another character too');
  // A quest that takes any of several items: the count all of them share.
  await mode('regular');
  await look('dogtag usec', 'Dogtag USEC');
  const any = await page.evaluate(() => usesUi.data.want.shared[0]?.id);
  if (!any) errors.push('no shared count for dogtags');
  else {
    await page.evaluate(id => [...document.querySelectorAll('#uses-item [data-have]')].find(x => x.dataset.have === id).querySelector('button[data-step="1"]').click(), any);
    await wait(500);
    const there = (await get('/api/needed?mode=regular')).items.find(i => i.id === any);
    console.log(`Shared count ${any}: ${there?.have} of ${there?.total}; ${await page.$$eval('.uses-have', l => l.map(x => x.innerText.replace(/\s+/g, ' ')).join(' / '))}`);
    if (there?.have !== 1) errors.push("the shared count isn't the one on Needed items");
    await shot('shared');
  }
  // Every item on Needed items has its counter, with that number, and no page has a wall of them.
  const all = await page.evaluate(async () => {
    const list = (await api('/api/needed?mode=regular')).items, names = {}, off = []; let most = [0, ''];
    for (const i of list.filter(x => !x.group)) { names[i.name] = (names[i.name] || 0) + 1; const u = await api(`/api/uses?mode=regular&id=${i.id}`); if (u.want.have !== i.have || !u.item.ids.includes(i.id)) off.push(i.name); if (u.want.shared.length > most[0]) most = [u.want.shared.length, i.name];
      for (const s of u.want.shared) { const r = list.find(x => x.id === s.id); if (!r || r.have !== s.have || r.total !== s.total) off.push(`${i.name}, ${s.id}`); } }
    return { n: list.length, off, twice: Object.entries(names).filter(([, n]) => n > 1).map(([k]) => k), most };
  });
  console.log(`Counters against Needed items: ${all.n} rows, ${all.off.length} differ ${all.off.slice(0, 5).join('; ')}; on it twice by name: ${all.twice.join(', ') || 'none'}; most shared on one page: ${all.most.join(' ')}`);
  if (all.off.length) errors.push(`counters differ from Needed items: ${all.off.slice(0, 3).join('; ')}`);
  // Another item from a row.
  await look('bolts', 'Bolts');
  const to = await page.$eval('.uses-link[data-uses]', b => b.dataset.uses); await page.click('.uses-link[data-uses]');
  await page.waitForFunction(id => usesUi.data?.item.id === id, { timeout: 20000 }, to).catch(() => errors.push("clicking a row's item didn't open it"));
  // A quest ticked done moves here by itself.
  await look('salewa', 'Salewa first aid kit');
  const q = await page.evaluate(() => usesUi.data.quests.find(x => x.status !== 'done')?.taskId);
  if (q) { await post('/api/progress', { mode: 'regular', taskId: q, status: 'done' }); await page.waitForFunction(id => usesUi.data.quests.find(x => x.taskId === id)?.status === 'done', { timeout: 20000 }, q).catch(() => errors.push("a quest that's done didn't show here by itself")); }
  // A key's door on the map.
  await look('dorm room 114', 'Dorm room 114 key');
  await page.evaluate(() => document.querySelector('.uses-map')?.click());
  await page.waitForFunction(() => document.querySelector('#tab-map').classList.contains('active') && app.viewMap === 'customs' && mapView.map, { timeout: 20000 }).catch(() => errors.push("the key's door didn't open the map"));
  await wait(2500);
  const door = await page.evaluate(() => { const p = usesUi.data.places.find(x => x.spots).spots[0], c = mapView.map.latLngToContainerPoint(pos(p)), s = mapView.map.getSize(); return { x: Math.round(c.x), y: Math.round(c.y), w: s.x, h: s.y, ticked: document.querySelector('#layer-doors').checked, labels: [...document.querySelectorAll('#map .leaflet-marker-icon')].filter(e => /114/.test(e.textContent)).length }; });
  console.log(`Door on the map: ${JSON.stringify(door)}`);
  if (!door.ticked || !door.labels || Math.abs(door.x - door.w / 2) > 60 || Math.abs(door.y - door.h / 2) > 60) errors.push("the key's door isn't in the middle of the map");
  await shot('door');
  await page.click('.tabs button[data-tab="uses"]');
  // The tab bar with every tab showing (the season character has them all), and the page at other sizes.
  await mode('pvp-season');
  for (const w of [2560, 2101, 2100, 1920, 1761, 1760, 1700, 1600, 1280, 1000, 390]) {
    await page.setViewport({ width: w, height: w < 500 ? 844 : 950, isMobile: w < 500, hasTouch: w < 500 });
    if (w < 500) { await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100 && usesUi.data, { timeout: 60000 }); }
    await wait(300);
    // As wide as the badge gets in a raid.
    await page.evaluate(() => { const b = document.querySelector('#raid-badge'); b.textContent = 'In raid: Streets of Tarkov · 48:10 left'; });
    const s = await page.evaluate(() => { const b = [...document.querySelectorAll('.tabs button')].filter(x => !x.hidden).map(x => x.getBoundingClientRect()); const st = document.querySelector('.status').getBoundingClientRect(), bar = document.querySelector('.topbar').getBoundingClientRect();
      const wrapped = [...document.querySelectorAll('.tabs button')].filter(x => !x.hidden && x.getClientRects().length && x.offsetHeight > 44).map(x => x.textContent);
      return { rows: new Set(b.map(r => Math.round(r.top))).size, right: Math.round(Math.max(...b.map(r => r.right))), status: Math.round(st.left), statusRight: Math.round(st.right), bar: Math.round(bar.height), wide: document.documentElement.scrollWidth - innerWidth, wrapped, over: [...document.querySelectorAll('#tab-uses *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.uses-found')).length }; });
    console.log(`Width ${w}: tabs in ${s.rows} row(s) to ${s.right}, badges ${s.status} to ${s.statusRight}, bar ${s.bar} px, page over by ${s.wide}, wrapped ${s.wrapped.join(', ') || 'none'}, parts past the edge ${s.over}`);
    if (s.wide > 0 || s.over || s.wrapped.length || s.statusRight > w) errors.push(`at ${w} px something runs off the side or a tab's name breaks`);
    if (w < 500) { await look('bolts', 'Bolts'); await shot('phone'); }
    if (w === 1000 || w === 1920) { await look('bolts', 'Bolts'); await shot(`w${w}`); }
  }
  await browser.close();
  if (errors.length) { console.error('Errors:\n' + errors.join('\n')); process.exit(1); }
  console.log('uses ok');
})().catch(e => { console.error(e); process.exit(1); });
