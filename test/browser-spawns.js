'use strict';
// A click on a PMC spawn's X shows every spot it stands for, another click folds them back (the user, Jan 1).
//   node test/browser-spawns.js CHROME       its own app with test data, no connection needed
//   node test/browser-spawns.js URL CHROME   a running app with live data: every X on every map, clicked with the mouse
// PICKER_SHOTS=1 prints pictures too.
const puppeteer = require('puppeteer-core');
const args = process.argv.slice(2).filter(Boolean), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const shot = async (page, name) => { if (process.env.PICKER_SHOTS) { const r = await page.$eval('#map', e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }); console.log(`SPAWNSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: r })}`); } };
async function open(browser, base, { width = 1600, height = 1000, quiet = false } = {}) {
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width, height });
  // No news from the app: it would put the real (empty) raid back.
  if (quiet) await page.evaluateOnNewDocument(() => { window.EventSource = function () { return { addEventListener() {}, close() {} }; }; });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
// Lit up at the raid's start: the areas with their metres, as they stand on the map.
const lit = page => page.evaluate(() => { const on = e => e && getComputedStyle(e).display !== 'none' && Number(getComputedStyle(e).opacity) > 0.5; return { box: $('#layer-spawns').checked, marks: [...document.querySelectorAll('#map .spawn')].length, near: [...document.querySelectorAll('#map .spawn.near')].map(e => e.closest('.leaflet-marker-icon')).filter(on).map(e => `${e.querySelector('.spawn-m')?.textContent}${e.classList.contains('named') ? ` ${e.querySelector('.spawn-fl')?.textContent}` : ''}`) }; });
// One area as it stands on the map: the real spots it shows, its marks, and where to click the n-th of them.
const look = (page, i, n = 0) => page.evaluate((i, n) => {
  const a = mapView.spawnAreas[i], marks = a.marks ? a.marks.map(h => h.m) : a.layers, real = apiMapFor(app.viewMap).pmcSpawns.map(s => s.position);
  const at = m => { const r = m.getElement().querySelector('.spawn').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const hidden = m => getComputedStyle(m.getElement()).display === 'none';
  const shown = a.marks ? a.marks.flatMap(h => h.spots) : [];
  return { spots: a.spots.length, open: !!a.marks, marks: marks.length, shown: new Set(shown).size, off: marks.filter(m => !real.some(p => Math.abs(p.x - m.getLatLng().lng) < 0.01 && Math.abs(p.z - m.getLatLng().lat) < 0.01)).length,
    lines: a.layers.filter(l => l instanceof L.Polyline && l.getElement()?.style.display !== 'none').length, hidden: marks.filter(hidden).length, title: marks[n].options.title,
    tags: marks.map(m => { const t = m.getElement().querySelector('.spawn-fl'); return t && getComputedStyle(t).display !== 'none' ? t.textContent : ''; }), nums: marks.map(m => m.getElement().querySelector('.spawn-n')?.textContent || ''),
    at: at(marks[n]), free: marks[n].getElement().contains(document.elementFromPoint(...at(marks[n]))), over: (e => `${e?.tagName} ${e?.className?.baseVal ?? e?.className} ${e?.closest('.leaflet-marker-icon')?.textContent || ''}`.slice(0, 90))(document.elementFromPoint(...at(marks[n]))), popup: document.querySelector('#map .leaflet-popup-content')?.textContent || '' };
}, i, n);

async function own(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-spawns-')), quiet = { warn() {} };
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const { FakeGame } = require('./helpers/raid');
  const settings = new Settings(path.join(dir, 'data')), game = new FakeGame(dir);
  settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
  const server = createApp({ settings, progress: new Progress(path.join(dir, 'data')), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = await open(browser, `http://127.0.0.1:${server.address().port}`);
  await page.select('#map-select', 'customs');
  await wait(900);
  // Five spots outside, two of them half a metre apart; a room's two floors in the dorms; one spot by itself.
  await page.evaluate(() => {
    const m = apiMapFor('customs'), s = (zone, x, y, z) => ({ zone, position: { x, y, z } });
    m.pmcSpawns = [s('Field', 300, 1, -150), s('Field', 306, 1, -150), s('Field', 294, 1, -148), s('Field', 300, 1, -142), s('Field', 300.5, 1, -142), s('Dorms', 182.1, 1, 153.7), s('Dorms', 186, 3.9, 153.7), s('Alone', -100, 1, -100)];
    m.extracts = []; m.transits = []; m.loot = []; m.locks = []; m.switches = []; m.bosses = [];
    for (const el of document.querySelectorAll('[id^="layer-"]')) if (el.type === 'checkbox') { el.checked = /layer-(spawns|near)$/.test(el.id); el.dispatchEvent(new Event('change', { bubbles: true })); }
    mapView.map.setView([-148, 300], 4, { animate: false });
  });
  await wait(300);
  const click = async (i, n = 0, opts) => { const r = await look(page, i, n); await page.mouse.click(...r.at, opts); await wait(150); return look(page, i); };
  const count = () => page.$$eval('#map .spawn', e => e.length);
  let r = await look(page, 0);
  check(await count() === 3 && !r.open && /5 spots/.test(r.title), `three areas, one X each (${r.title})`);
  r = await click(0);
  check(r.open && r.shown === 5 && !r.off && !r.popup && r.lines === r.marks - 1, `a click shows all five, each on its real spot (${JSON.stringify(r)})`);
  check(r.nums.filter(Boolean).join() === '2' && r.marks === 4, 'two spots half a metre apart share an X with a 2');
  check(await count() === 6, 'the other areas stay folded');
  await shot(page, 'own-open');
  await page.evaluate(() => mapView.map.setView([-142, 300], 7, { animate: false })); await wait(300);
  r = await look(page, 0);
  check(r.marks === 5 && !r.nums.some(Boolean), `closer in they come apart (${r.marks} marks)`);
  await page.evaluate(() => mapView.map.setView([-148, 300], 4, { animate: false })); await wait(300);
  await page.evaluate(() => drawOverlays());
  check((await look(page, 0)).shown === 5, 'still open after the map is drawn again');
  r = await click(0, 2);
  check(!r.open && r.marks === 1 && !r.lines && await count() === 3, 'a click on any of them folds them back into one X');
  r = await click(0, 0, { count: 2, clickCount: 2 });
  check(r.open, "a double click opens them and doesn't fold them again");
  await page.evaluate(() => mapView.map.setView([-148, 300], 4, { animate: false })); await wait(300);
  await click(0);
  // Two floors of one building: the other floor's spot can still be read and says where it is.
  await page.evaluate(() => mapView.map.setView([153.7, 184], 4, { animate: false })); await wait(300);
  const floors = await page.evaluate(() => mapView.spawnAreas[1].spots.map(p => { const { b, f } = floorAt(metaFor('customs'), p); return [b?.key, f]; }));
  r = await click(1);
  check(floors[0][0] && floors[0][1] !== floors[1][1] && r.shown === 2 && r.tags.filter(Boolean).length === 1, `one of two floors is named (${JSON.stringify(floors)} ${r.tags})`);
  const was = r.tags.filter(Boolean)[0];
  await page.evaluate(k => { const s = mapView.spawnAreas[1].marks.map(h => h.f), cur = mapView.floorSel.get(k); setBuildingFloor(k, s.find(f => f !== cur)); }, floors[0][0]);
  await shot(page, 'own-floors');
  const after = await page.evaluate(k => { const a = mapView.spawnAreas[1]; return a.marks.every(h => h.m.getElement().classList.contains('off') === (h.f !== mapView.floorSel.get(k))); }, floors[0][0]);
  check(after, `the floor buttons change which one is named (first ${was})`);
  await page.evaluate(() => mapView.map.setView([-100, -100], 4, { animate: false })); await wait(300);
  r = await click(2);
  check(!r.open && /One spawn spot/.test(r.popup), `an X with one spot says so (${r.popup})`);

  // The raid's first screenshot lights up the areas close to him, his own start left out (the user, Jan 1).
  const field = async () => { // a start, one 95 m off, one 120 m off, one far away
    await page.evaluate(() => { const m = apiMapFor('customs'), s = (zone, x, z) => ({ zone, position: { x, y: 1, z } }); m.pmcSpawns = [s('Own', 300, -150), s('Own', 308, -150), s('Close', 395, -150), s('Close', 400, -150), s('Other', 300, -30), s('Far', 560, -150)]; });
  };
  const box = on => page.evaluate(on => { const e = $('#layer-spawns'); if (e.checked !== on) e.click(); }, on);
  const near = async (fn, ms = 6000) => { const end = Date.now() + ms; let r; do { r = await lit(page); if (fn(r)) return r; await wait(120); } while (Date.now() < end); return r; };
  await field(); await box(false);
  game.launch(Date.now()).menu(Date.now()); await wait(1200);
  game.loading(Date.now(), 'bigmap', 'NEAR01').started(Date.now()); await wait(900);
  check(!(await lit(page)).marks, 'nothing is lit before the first screenshot');
  game.shot(Date.now(), [301, 1, -149], 90);
  r = await near(x => x.near.length);
  check(r.near.sort().join() === '120 m,95 m' && r.marks === 2, `the first screenshot lights up the two close ones, with the spawn box off (${JSON.stringify(r)})`);
  await wait(900); await shot(page, 'own-near');
  await box(true); r = await lit(page);
  check(r.near.length === 2 && r.marks === 4, `with the box on the others stand there as ever (${JSON.stringify(r)})`);
  const at = await page.evaluate(() => mapView.spawnAreas.findIndex(a => a.near === 95));
  r = await click(at);
  check(r.open && r.shown === 2 && (await lit(page)).near.length === 2, 'a lit one opens with a click too, and stays lit');
  await box(false);
  await page.evaluate(() => $('#layer-near').click());
  check(!(await lit(page)).marks, 'its own box turns them off');
  await page.evaluate(() => $('#layer-near').click());
  check((await lit(page)).near.length === 2, 'and on again');
  await page.evaluate(() => { app.state.trail.liveAt -= 179e3; });
  r = await near(x => !x.marks, 4000);
  check(!r.marks, 'three minutes into the raid they go away by themselves');
  game.menu(Date.now()); await wait(700);
  game.loading(Date.now(), 'bigmap', 'NEAR02', { profile: 'scav9' }).started(Date.now()); await wait(900);
  game.shot(Date.now(), [302, 1, -149], 90);
  await page.waitForFunction(() => app.state.trail?.points.length === 1 && app.state.trail.scav === true, { timeout: 8000 }).catch(() => bad.push("the Scav raid wasn't told apart"));
  check(!(await lit(page)).marks, 'a Scav raid lights up none');
  await page.close();
  server.stopAll?.();
  await new Promise(r => { server.close(r); server.closeAllConnections?.(); });
}

const areasOk = r => !r.ownLit && (r.areas < 2 || !r.none);
// Every X on every map: a real click opens exactly the real spots, another folds them.
async function live(browser) {
  const page = await open(browser, url, { width: 1900, height: 1080, quiet: true });
  const maps = await page.evaluate(() => [...document.querySelector('#map-select').options].map(o => o.value).filter(v => apiMapFor(v)?.pmcSpawns?.length));
  for (const name of maps) {
    await page.select('#map-select', name);
    await page.waitForFunction(() => mapView.svgEls || mapView.drawnOnly || !metaFor(app.viewMap).svgPath, { timeout: 8000 }).catch(() => {});
    await wait(400);
    const all = await page.evaluate(() => {
      for (const el of document.querySelectorAll('[id^="layer-"]')) if (el.type === 'checkbox' && el.checked !== /layer-(spawns|near)$/.test(el.id)) { el.checked = !el.checked; el.dispatchEvent(new Event('change', { bubbles: true })); }
      const meta = metaFor(app.viewMap), where = p => { const { b, f } = floorAt(meta, p); return b ? `${b.key}/${f}` : ''; };
      const at = p => [p.x, p.y, p.z].map(v => Math.round(v * 10)).join();
      return { listed: new Set(apiMapFor(app.viewMap).pmcSpawns.map(s => at(s.position))).size, areas: mapView.spawnAreas.map(a => ({ n: a.spots.length, p: a.p, floors: new Set(a.spots.map(where)).size, near: Math.min(...a.spots.flatMap((p, i) => a.spots.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.z - q.z)))), wide: Math.max(0, ...a.spots.flatMap((p, i) => a.spots.slice(i + 1).map(q => Math.hypot(p.x - q.x, p.z - q.z)))) })) };
    });
    const out = { areas: all.areas.length, spots: all.areas.reduce((s, a) => s + a.n, 0), listed: all.listed, single: all.areas.filter(a => a.n === 1).length, most: Math.max(...all.areas.map(a => a.n)), nearest: Math.min(...all.areas.map(a => a.near)), widest: Math.round(Math.max(...all.areas.map(a => a.wide))), severalFloors: all.areas.filter(a => a.floors > 1).length, shared: 0, tags: 0, wrong: [] };
    if (process.env.PICKER_SHOTS) console.log(`NEAR ${name} ${JSON.stringify(await page.evaluate(() => {
      const gap = (p, a) => Math.min(...a.spots.map(q => Math.hypot(p.x - q.x, p.z - q.z))), A = mapView.spawnAreas, same = A.flatMap(a => a.spots).filter((p, i, l) => l.some((q, j) => j < i && Math.hypot(p.x - q.x, p.z - q.z) < 0.1 && Math.abs(p.y - q.y) < 0.1)).length;
      return { same, nearest: A.map(a => Math.round(Math.min(...A.filter(b => b !== a).map(b => gap(a.p, b))))).sort((x, y) => x - y), within: Object.fromEntries([75, 100, 150, 200].map(r => [r, A.map(a => A.filter(b => b !== a && gap(a.p, b) <= r).length).sort((x, y) => x - y).join(' ')])) };
    }))}`);
    let found = 0; // every spot tarkov.dev lists is behind one X, once
    for (const [i, a] of all.areas.entries()) {
      // About the zoom he had on Reserve: some 330 metres across the map.
      await page.evaluate(p => { const { b, f } = floorAt(metaFor(app.viewMap), p); for (const w of mapView.buildings) if (w.whole && w !== b) setBuildingFloor(w.key, -1); if (b && mapView.floorSel.get(b.key) !== f) setBuildingFloor(b.key, f); mapView.map.fitBounds(L.latLngBounds([[p.z - 90, p.x - 165], [p.z + 90, p.x + 165]]), { animate: false }); }, a.p);
      const was = await look(page, i);
      if (!was.free) { out.wrong.push(`area ${i}: its X can't be clicked, under ${was.over} at ${was.at.map(Math.round)}`); continue; }
      await page.mouse.click(...was.at);
      const r = await look(page, i);
      if (a.n === 1) { found++; if (!/One spawn spot/.test(r.popup)) out.wrong.push(`area ${i}: no popup`); await page.evaluate(() => mapView.map.closePopup()); continue; }
      if (!r.open || r.shown !== a.n || r.off || r.hidden || r.lines !== r.marks - 1) out.wrong.push(`area ${i}: ${JSON.stringify(r)}`);
      found += r.shown;
      const last = await look(page, i, r.marks - 1);
      if (last.free) { await page.mouse.click(...last.at); const back = await look(page, i); if (back.open || back.marks !== 1) out.wrong.push(`area ${i}: a click on its last spot doesn't fold it`); } else { out.covered = (out.covered || 0) + 1; await page.evaluate(i => { openSpawns.delete(mapView.spawnAreas[i].key); drawOverlays(); }, i); }
      out.shared += r.nums.filter(Boolean).length; out.tags += r.tags.filter(Boolean).length;
    }
    if (found !== all.listed) out.wrong.push(`${found} spots for ${all.listed} listed`);
    await page.evaluate(() => { for (const a of mapView.spawnAreas) openSpawns.add(a.key); drawOverlays(); });
    await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds), { animate: false }));
    await wait(200);
    if (name === 'reserve') await shot(page, 'reserve-all-open');
    await page.evaluate(() => { openSpawns.clear(); drawOverlays(); });
    check(!out.wrong.length, `${name}: ${JSON.stringify(out)}`);
  }
  // A start at every area of every map: his own isn't lit, something else is, and how many.
  for (const name of maps) {
    await page.select('#map-select', name); await wait(300);
    const r = await page.evaluate(() => {
      const areas = spawnAreas(apiMapFor(app.viewMap).pmcSpawns), b = toBounds(metaFor(app.viewMap).bounds), within = nearWithin(Math.min(b.getNorth() - b.getSouth(), b.getEast() - b.getWest()));
      const got = areas.flatMap(a => a.spots.map(p => ({ a, n: nearAreas(areas, p, within) })));
      const num = l => l.sort((x, y) => x - y);
      return { within: Math.round(within), areas: areas.length, lit: [0, 0.5, 1].map(q => num(got.map(g => g.n.size))[Math.floor(q * (got.length - 1))]), metres: num(got.flatMap(g => [...g.n.values()])).filter((x, i, l) => !i || i === l.length - 1), ownLit: got.filter(g => g.a.spots.length <= 5 && g.n.has(g.a)).length, none: got.filter(g => !g.n.size).length };
    });
    check(areasOk(r), `${name}, close at the start: ${JSON.stringify(r)}`);
  }
  if (!process.env.PICKER_SHOTS) return;
  for (const [name, i] of [['reserve', 1], ['woods', 4], ['customs', 6], ['factory', 2], ['lighthouse', 3]]) {
    await page.select('#map-select', name);
    await page.waitForFunction(() => mapView.svgEls || !metaFor(app.viewMap).svgPath, { timeout: 8000 }).catch(() => {});
    await page.evaluate(i => {
      for (const el of document.querySelectorAll('[id^="layer-"]')) if (el.type === 'checkbox') el.checked = /layer-(near|me|path|names|pmc)$/.test(el.id);
      const p = spawnAreas(apiMapFor(app.viewMap).pmcSpawns)[i].p;
      app.state.trail = { map: app.viewMap, startMs: Date.now() - 3e4, liveAt: Date.now() - 5e3, closed: false, scav: false, points: [{ ...p, yaw: 0, at: Date.now() }] };
      app.state.position = { ...p, yaw: 0, map: app.viewMap, at: new Date().toISOString() };
      mapView.followPending = app.state.position; followMyFloor();
      drawOverlays(); showMeOnMap({ ...app.state.position, zoom: 8 });
    }, i);
    await wait(1200); await shot(page, `near-${name}`);
  }
  await page.evaluate(() => { app.state.trail = null; app.state.position = null; });
  // Reserve as in his picture, with the boxes as they start: the four X in view folded, then open.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^tf-layer-/.test(k)) localStorage.removeItem(k); localStorage.setItem('tf-layer-spawns', '1'); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  await page.evaluate(() => { const e = $('#layer-spawns'); if (!e.checked) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } });
  await page.select('#map-select', 'reserve');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  const mid = await page.evaluate(() => { const b = mapView.buildings.find(x => /white knight/i.test(x.name || '')), at = b ? { x: (b.box.x0 + b.box.x1) / 2, z: (b.box.z0 + b.box.z1) / 2 } : mapView.spawnAreas[0].p; mapView.map.fitBounds(L.latLngBounds([[at.z - 90, at.x - 165], [at.z + 90, at.x + 165]]), { animate: false }); return [b?.name, at]; });
  console.log(`Reserve picture around ${JSON.stringify(mid)}`);
  await wait(1500); await shot(page, 'reserve-folded');
  await page.evaluate(() => { for (const a of mapView.spawnAreas) if (a.spots.length > 1) openSpawns.add(a.key); drawOverlays(); });
  await wait(800); await shot(page, 'reserve-open');
  await page.close();
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  await (url ? live : own)(browser);
  await browser.close();
  if (bad.length) { console.error(`${bad.length} wrong:\n${bad.join('\n')}`); process.exit(1); }
  console.log('spawn spots: all fine');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
