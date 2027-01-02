'use strict';
// The Gunsmith tab's picture of a gun in Chrome with tarkov.dev's real guns: every gun is drawn with its parts around it, a click
// on a part or its dot swaps it, the boxes hide sorts of parts, quests keep the list, and a narrow window gets the list.
// Usage: node test/browser-gunview.js http://localhost:7399 /path/to/chrome   (PICKER_SHOTS=1 prints pictures)
const puppeteer = require('puppeteer-core');
const [base, chrome] = process.argv.slice(2).filter(Boolean).slice(-2);
const bad = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'], defaultViewport: { width: 1920, height: 1080 } });
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  const shot = async name => { if (process.env.PICKER_SHOTS) { await loaded(); await wait(400); console.log(`${name}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 80 })); } };
  const loaded = () => page.waitForFunction(() => [...document.querySelectorAll('#gs-build img')].every(i => i.complete), { timeout: 30000 }).catch(() => {});
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  await post('/api/mode', { mode: 'regular' });
  await post('/api/settings', { profiles: { regular: { playerLevel: 40 } } });
  const { traders } = await (await fetch(`${base}/api/trades?mode=regular`)).json();
  await post('/api/trades/traders', { mode: 'regular', levels: Object.fromEntries(traders.map(t => [t.id, t.max])) });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length && app.maps.length, { timeout: 90000 });
  await page.click('.tabs button[data-tab="gunsmith"]');
  await page.waitForFunction(() => gsUi.db && !gsUi.busy && gsUi.build, { timeout: 60000 });
  check(!(await page.$('.gv')) && !!(await page.$('.gs-part')), 'a quest build is still a list');
  const gun = (short, kit = '') => page.evaluate((short, kit) => {
    if (gsUi.choice.quest) { $('#gs-quest').value = ''; $('#gs-quest').dispatchEvent(new Event('change')); }
    const i = gsUi.db.items.find(x => x.gun && x.short === short), k = kit && gsUi.db.kits.find(k => gsItem(k.gun) === i && k.name.endsWith(kit));
    $('#gs-gun').value = i.id; $('#gs-gun').dispatchEvent(new Event('change'));
    gsKitControl();
    if (k) { gsUi.kit = k.id; gsRebuild({ fresh: true }); }
  }, short, kit);
  // What's on the picture, measured on the page: tiles that touch, leave the frame or lie far from the gun, and dots off it.
  const look = () => page.evaluate(() => {
    const f = $('.gv').getBoundingClientRect(), box = e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, tiles = [...document.querySelectorAll('.gv-tile')].map(e => [e.dataset.path, box(e)]);
    const hit = (a, b, m = 0) => a[0] < b[2] - m && a[2] > b[0] + m && a[1] < b[3] - m && a[3] > b[1] + m;
    const slots = GunView.slots(gsUi.db, gsUi.build).length, img = $('.gv-gun'), words = [...document.querySelectorAll('.gv-word')].map(box);
    return { tiles: tiles.length, slots, dots: document.querySelectorAll('.gv-dot').length, words: words.length, text: $('.gv').innerText, note: $('.gv-note').innerText,
      touch: tiles.filter(([p, a], i) => tiles.some(([q, b], j) => j < i && hit(a, b, 1))).map(x => x[0]),
      out: tiles.filter(([, a]) => a[0] < f.left || a[2] > f.right || a[1] < f.top || a[3] > f.bottom).map(x => x[0]),
      head: tiles.filter(([, a]) => hit(a, box($('.gv-kinds')))).map(x => x[0]), hidden: words.filter(w => tiles.some(([, a]) => hit(w, a, 1))).length,
      gun: img && [img.naturalWidth, Math.round(img.getBoundingClientRect().width), Math.round(img.getBoundingClientRect().height)], frame: [Math.round(f.width), Math.round(f.height)] };
  });
  const raw = s => /undefined|NaN|\[object|Infinity|[0-9a-f]{24}|null/.exec(s)?.[0];
  const fine = v => v.tiles === v.slots && !v.touch.length && !v.out.length && !v.head.length && !v.hidden && !raw(v.text);
  const say = v => `${v.tiles} of ${v.slots} slots, ${v.dots} dots, ${v.words} names, gun ${v.gun}, frame ${v.frame}${v.touch.length ? `, touching ${v.touch}` : ''}${v.out.length ? `, outside ${v.out}` : ''}${v.head.length ? `, on the boxes ${v.head}` : ''}${v.hidden ? `, ${v.hidden} names on tiles` : ''}`;
  await gun('MP5', 'Default'); await loaded();
  let v = await look();
  check(fine(v) && v.gun[0] > 1000 && v.dots === v.tiles && !v.note, `MP5: ${say(v)}`);
  await shot('GV_MP5');
  const tile = name => page.evaluate(name => gvUi.tiles.find(t => gsSlotName(t.s.slot) === name)?.id, name);
  // Swap the stock on its tile, and open the magazine on its dot.
  let id = await tile('Stock');
  await page.click(`.gv-tile[data-path="${id}"]`);
  let p = await page.evaluate(() => { const r = $('#gs-picker').getBoundingClientRect(), f = $('.gv').getBoundingClientRect(); return { opts: document.querySelectorAll('.gs-opt').length, inside: r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom, scroll: $('.gs-list').scrollHeight >= $('.gs-list').clientHeight }; });
  check(p.opts > 1 && p.inside, `a click on the stock lists ${p.opts} others beside it`);
  await shot('GV_PICK');
  const was = await page.evaluate(() => ({ n: gvUi.tiles.find(t => t.id === gsUi.open).s.n, recoil: Gunsmith.stats(gsUi.db, gsUi.build).recoil }));
  await page.evaluate(() => [...document.querySelectorAll('.gs-opt')].find(o => /recoil/.test(o.innerText) && o.dataset.n !== '').click());
  const now = await page.evaluate(id => ({ n: gvUi.tiles.find(t => t.id === id).s.n, recoil: Gunsmith.stats(gsUi.db, gsUi.build).recoil, open: !!$('#gs-picker'), side: $('#gs-side').innerText }), id);
  check(now.n !== was.n && now.recoil !== was.recoil && !now.open && /What to get/i.test(now.side), `another stock goes on: recoil ${was.recoil} to ${now.recoil}`);
  v = await look();
  check(/closest/.test(v.note) && fine(v), `the note says which build is in the picture: ${v.note}`);
  id = await tile('Magazine');
  await page.evaluate(id => $(`.gv-link[data-path="${id}"] .gv-dot`).dispatchEvent(new MouseEvent('click', { bubbles: true })), id);
  check(await page.evaluate(id => gsUi.open === id && !!$('#gs-picker') && !!$('#gs-find'), id), 'a click on a dot opens its slot');
  await page.type('#gs-find', '50'); await wait(150);
  check(await page.evaluate(() => $('#gs-find').value === '50' && document.activeElement.id === 'gs-find'), 'the search in the panel takes typing');
  await page.keyboard.press('Escape');
  check(!(await page.$('#gs-picker')), 'Escape closes the panel');
  await page.hover(`.gv-tile[data-path="${id}"]`);
  check(await page.evaluate(() => !$('.gv-tip').hidden && document.querySelectorAll('.gv-link.on').length === 1), `resting on a part names it: ${await page.evaluate(() => $('.gv-tip').innerText.replace(/\n/g, ' / '))}`);
  // The boxes at the top.
  const kinds = await page.evaluate(() => { const n = document.querySelectorAll('.gv-tile').length, v = document.querySelectorAll('.gv-tile.k-v').length; $('[data-kind="v"]').click(); const left = document.querySelectorAll('.gv-tile').length; $('[data-kind="v"]').click(); return { n, v, left, back: document.querySelectorAll('.gv-tile').length }; });
  check(kinds.v > 1 && kinds.left === kinds.n - kinds.v && kinds.back === kinds.n, `the vital parts box hides ${kinds.v} of ${kinds.n} and brings them back`);
  await page.click('#gv-list');
  check(!(await page.$('.gv')) && !!(await page.$('.gs-part')), 'Show as a list gives the list');
  await page.click('#gv-picture');
  const info = await page.evaluate(() => { const w = () => $('.gv').clientWidth, a = w(); $('#gv-info').click(); const b = w(), side = $('#gs-side').offsetWidth; $('#gv-info').click(); return [a, b, side, w()]; });
  check(info[0] !== info[1] && info[3] === info[0], `Info opens and closes the numbers: ${info}`);
  await page.click('#gs-reset');
  check(await page.evaluate(n => gvUi.tiles.some(t => t.s.n === n), was.n), 'Back to how it comes puts the old stock back on');
  // Guns with many slots, a pistol, a build of his own.
  for (const [g, k, name] of [['M4A1', 'Carbine', 'GV_M4'], ['M4A1', 'SOPMOD II', 'GV_SOPMOD'], ['Glock 17', 'Default', 'GV_PISTOL'], ['AK-74N', 'Default', 'GV_AK'], ['P90', 'Default', 'GV_P90'], ['MP-133', 'Default', 'GV_MP133'], ['Mosin Infantry', 'Default', 'GV_MOSIN']]) {
    await gun(g, k); await loaded(); v = await look();
    check(fine(v) && !v.note, `${g} ${k}: ${say(v)}`); await shot(name);
  }
  // Every gun as it comes, in four window sizes.
  for (const [w, h] of [[1920, 1080], [3440, 1440], [1280, 760], [900, 900]]) {
    await page.setViewport({ width: w, height: h }); await wait(300);
    const shorts = await page.evaluate(() => gsUi.db.items.filter(i => i.gun).map(i => i.id)), wrong = [], small = []; let most = 0, noDots = 0, lines = 0;
    for (const g of shorts) {
      await page.evaluate(g => { gsUi.choice = { gun: g }; const std = gsUi.db.kits.find(k => gsItem(k.gun).id === g && k.std && k.game); gsUi.kit = std?.id || ''; gsRebuild({ fresh: true }); }, g);
      const x = await look(); most = Math.max(most, x.tiles); lines += x.dots; noDots += x.tiles - x.dots;
      const name = await page.evaluate(g => gsUi.db.items.find(i => i.id === g).short, g);
      if (!fine(x)) wrong.push(`${name} ${say(x)}`);
      if (x.gun && x.gun[1] < x.frame[0] * .3) small.push(`${name} ${x.gun[1]} of ${x.frame[0]}`);
    }
    check(!wrong.length, `${w}x${h}: all ${shorts.length} guns drawn, up to ${most} slots, ${lines} lines, ${noDots} slots without one${wrong.length ? `: ${wrong.slice(0, 5).join(' | ')}` : ''}`);
    if (small.length) console.log(`SMALL ${small.length}: ${small.slice(0, 8).join('; ')}`);
    await gun('MP5', 'Default'); await shot(`GV_${w}`);
  }
  await page.setViewport({ width: 3440, height: 1440 }); await gun('M4A1', 'SOPMOD II'); await wait(300); await shot('GV_WIDE');
  // Pictures: how many guns have one of their own.
  console.log('NO SPOTS', await page.evaluate(() => { const k = gsUi.db.kits.filter(k => k.game); return `${k.filter(x => !GUN_POINTS[x.id]).map(x => x.name).join('; ')} of ${k.length}`; }));
  await page.setViewport({ width: 390, height: 844 }); await wait(400);
  const wide = await page.evaluate(() => [...document.querySelectorAll('#tab-gunsmith *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1; }).length);
  check(!(await page.$('.gv')) && !!(await page.$('.gs-part')) && !wide, 'a phone gets the list');
  check(!bad.some(b => b.startsWith('page error')), `no page errors ${bad.filter(b => b.startsWith('page error')).join(' | ')}`);
  await post('/api/settings', { profiles: { regular: { playerLevel: 1 } } }); // the checks after this one count on it
  await browser.close();
  if (bad.length) { console.log(`FAILED ${bad.length}: ${bad.join(' | ')}`); process.exit(1); }
  console.log('GUN VIEW OK');
})().catch(e => { console.log('FAILED', e.stack); process.exit(1); });
