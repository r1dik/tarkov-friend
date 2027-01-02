'use strict';
// Quest marks are the map's top layer (the user, Dec 28): nothing on the map covers one on a floor that's shown, except
// the floor buttons, which must always take a click. Faint quest marks of other floors stay under the rest, and
// extracts under a quest mark can still be clicked.
//   node test/browser-questtop.js CHROME       its own app with test data and marks stacked on one spot, no connection needed
//   node test/browser-questtop.js URL CHROME   a running app with live data: crowded maps with every layer on, both map styles
// PICKER_SHOTS=1 prints pictures too.
const puppeteer = require('puppeteer-core');
const args = process.argv.slice(2).filter(Boolean), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const shot = async (page, name) => { if (process.env.PICKER_SHOTS) { const r = await page.$eval('#map', e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; }); console.log(`TOPSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: r })}`); } };

// What a click would hit, for every quest mark, extract and floor button in view.
const look = page => page.evaluate(() => {
  const box = $('#map').getBoundingClientRect(), meta = metaFor(app.viewMap);
  const at = (x, y) => (x > box.left + 1 && x < box.right - 1 && y > box.top + 1 && y < box.bottom - 1 ? document.elementFromPoint(x, y) : null);
  const mid = el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const say = el => (el.closest('.leaflet-marker-icon')?.textContent || el.className?.baseVal || el.className || el.tagName).toString().trim().slice(0, 40);
  const out = { quests: 0, under: [], faint: 0, faintOnTop: 0, extracts: 0, dead: [], buttons: 0, deadButtons: [] };
  for (const { m, p } of mapView.placed) {
    const el = m.getElement();
    if (!el || el.classList.contains('tf-gone')) continue;
    if (m.options.quest) {
      if (offFloor(meta, p)) { out.faint++; if (el.closest('.leaflet-tf-quests-pane')) out.faintOnTop++; continue; }
      const hit = at(...mid(el));
      if (!hit || hit.closest('.leaflet-control, .leaflet-popup, .toast')) continue;
      out.quests++;
      if (!hit.closest('.leaflet-tf-quests-pane, .fp')) out.under.push(say(hit));
    }
  }
  // An extract with words of its own to open: some of it is free to click.
  const all = mapView.layers.extracts?.getLayers().filter(m => m.getPopup()) || [];
  for (const m of all) {
    const el = m.getElement().querySelector('.ex'), r = el.getBoundingClientRect();
    let seen = 0, free = 0, mine = 0, i = 0;
    for (let x = r.left + 2; x < r.right - 1; x += 4) for (let y = r.top + 2; y < r.bottom - 1; y += 4) { i++; const h = at(x, y); if (!h || h.closest('.leaflet-control, .toast')) continue; seen++; if (el.contains(h)) free++; else if (h.closest('.leaflet-tf-quests-pane')) mine++; }
    if (seen < i) continue;
    out.extracts++;
    if (mine && free < 3) out.dead.push(el.textContent);
  }
  for (const b of document.querySelectorAll('#map .leaflet-tf-pickers-pane button[data-bld]')) {
    const hit = at(...mid(b));
    if (!hit || !b.offsetWidth || hit.closest('.leaflet-control, .leaflet-popup, .toast')) continue;
    out.buttons++;
    if (!hit.closest('.fp')) out.deadButtons.push(`${b.textContent} under ${say(hit)}`);
  }
  // Names of rooms and shops take no clicks, so what covers what goes by their layer.
  const z = n => Number(getComputedStyle(mapView.map.getPane(n)).zIndex);
  out.order = !mapView.map.getPane('tf-rooms') || z('tf-quests') > z('tf-rooms');
  out.order = out.order && z('tf-quests') > z('markerPane') && z('tf-quests') < z('popupPane') && (!mapView.map.getPane('tf-pickers') || (z('tf-pickers') > z('tf-quests') && z('tf-pickers') < z('tooltipPane')));
  return out;
});
async function verdict(page, what, { some = true } = {}) {
  const r = await look(page);
  check((!some || r.quests) && !r.under.length && !r.faintOnTop && !r.dead.length && !r.deadButtons.length && r.order, `${what}: ${JSON.stringify(r)}`);
  return r;
}
async function open(browser, base) {
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
const allLayers = page => page.evaluate(() => { for (const el of document.querySelectorAll('[id^="layer-"]')) if (el.type === 'checkbox' && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); } });

async function stacked(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-top-')), quiet = { warn() {} };
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = await open(browser, `http://127.0.0.1:${server.address().port}`);
  await page.select('#map-select', 'customs');
  await wait(1000);
  await allLayers(page);
  // One of everything on the folder's spot outside and on the dorm room upstairs; he stands on the first.
  const fail = await page.evaluate(() => {
    const m = apiMapFor('customs'), spots = [{ x: 196.4, y: 1.2, z: -153.3 }, { x: 182.1, y: 3.9, z: 153.7 }];
    m.extracts = spots.map((position, i) => ({ id: `s${i}`, name: `Stacked exit ${i}`, faction: 'pmc', position }));
    m.loot = spots.map(position => ({ kind: 'safe', name: 'Safe', position }));
    m.switches = spots.map(position => ({ name: 'Lever', position }));
    m.locks = spots.map(position => ({ type: 'door', keyId: 'k', keyName: 'Dorm room key', position }));
    m.pmcSpawns = spots.map((position, i) => ({ zone: `z${i}`, position }));
    m.bosses = [{ key: 'b', name: 'Boss', chance: 1, escorts: [], locations: [{ name: 'Here', chance: 1, positions: spots }] }];
    const t = app.tasks.find(x => x.name === 'Bad Rep Evidence');
    app.progress = { ...app.progress, [t.id]: 'active' };
    app.state.position = { ...spots[0], yaw: 45, map: 'customs', at: Date.now() };
    // One of the two exits is on this raid's own list, which lifts it over the bosses.
    const own = raidExtractMarks; window.ownMarks = own;
    raidExtractMarks = () => new Map([[extractKey(m.extracts[0]), { name: 'Stacked exit 0', state: 'none' }]]);
    try { drawOverlays(); } catch (e) { return String(e); }
    mapView.map.setView([-153.3, 196.4], 3, { animate: false });
    return null;
  });
  if (fail) check(false, `drawing the stacked marks: ${fail}`);
  await wait(800);
  let r = await verdict(page, 'everything on one spot outside');
  check(r.extracts >= 1 && r.quests >= 1, 'the stacked exit and the quest mark were both in view');
  await shot(page, 'stacked');
  // The arrow can still be found: part of it is in the open.
  const arrow = await page.evaluate(() => { const b = document.querySelector('#map .me').getBoundingClientRect(); let n = 0; for (let x = b.left; x < b.right; x += 2) for (let y = b.top; y < b.bottom; y += 2) if (document.elementFromPoint(x, y)?.closest('.me')) n++; return n * 4; });
  check(arrow > 250, `his arrow shows around a quest mark on the same spot (${arrow} square pixels)`);
  // A click there opens the quest; a click on the exit's end opens the exit.
  const click = async sel => { const b = await page.$eval(sel, e => { const r = e.getBoundingClientRect(); return { l: r.left, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); return b; };
  check(await page.evaluate(() => { const el = document.querySelector('#map .me'), on = el.classList.contains('wide'); const b = app.state.position; app.state.position = { ...b, x: b.x + 60 }; drawOverlays(); const off = document.querySelector('#map .me').classList.contains('wide'); app.state.position = b; drawOverlays(); return on && !off; }), 'the arrow is larger only while a quest mark lies on it');
  await wait(300);
  const q = await click('#map .leaflet-tf-quests-pane .qm.item');
  await page.mouse.click(q.x, q.y); await wait(500);
  check(/Bad Rep Evidence/.test(await page.$eval('#map .leaflet-popup', e => e.textContent).catch(() => '')), 'a click on the spot opens the quest');
  await page.evaluate(() => mapView.map.closePopup()); await wait(400);
  const e = await click('#map .ex.mine');
  await page.mouse.click(e.l + 5, e.y); await wait(500);
  check(/Stacked exit 0/.test(await page.$eval('#map .leaflet-popup h4', x => x.textContent).catch(() => '')), "a click on the exit's name beside it opens the exit");
  await page.evaluate(() => { mapView.map.closePopup(); mapView.map.setView([153.7, 182.1], 4, { animate: false }); });
  await wait(800);
  r = await verdict(page, 'the dorms on the ground floor, the quest upstairs', { some: false });
  check(r.faint >= 1, 'the quest upstairs is faint and under the rest while the ground floor shows');
  await page.evaluate(() => { const meta = metaFor(app.viewMap), { b, f } = floorAt(meta, { x: 182.1, y: 3.9, z: 153.7 }); setBuildingFloor(b.key, f); });
  await wait(600);
  r = await verdict(page, 'the dorms on the 2nd floor');
  check(r.quests >= 1 && r.buttons >= 1, 'with its floor picked the quest is on top and the floor buttons still work');
  await shot(page, 'stacked-dorms');
  server.stopAll?.(); server.close();
}

async function live(browser) {
  const page = await open(browser, url);
  await page.select('#mode-select', 'regular');
  await page.waitForFunction(() => app.mode === 'regular' && app.tasks.length > 100, { timeout: 60000 });
  await allLayers(page);
  await page.evaluate(() => { const p = {}; for (const t of app.tasks) p[t.id] = 'active'; app.progress = p; });
  for (const style of ['svg', 'plain', 'tile']) {
    for (const name of ['customs', 'interchange', 'reserve', 'shoreline', 'streets-of-tarkov', 'the-lab', 'woods']) {
      if (style === 'tile' && !['customs', 'shoreline'].includes(name)) continue;
      await page.select('#map-select', name);
      if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style).catch(() => {});
      await page.waitForFunction(() => mapView.svgInner || mapView.drawnOnly || $('#map-style').value !== 'svg', { timeout: 30000 }).catch(() => {});
      await wait(2500);
      // He stands on the quest mark nearest the middle of them all.
      const to = await page.evaluate(() => {
        for (const t of app.tasks) app.progress[t.id] = 'active';
        app.state.position = null; drawOverlays();   // a late answer from the app may have put the real progress back
        const meta = metaFor(app.viewMap), ps = mapView.placed.filter(x => x.m.options.quest && !offFloor(meta, x.p)).map(x => x.p);
        if (!ps.length) return null;
        const c = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, z: ps.reduce((a, p) => a + p.z, 0) / ps.length };
        const p = ps.reduce((a, b) => (Math.hypot(b.x - c.x, b.z - c.z) < Math.hypot(a.x - c.x, a.z - c.z) ? b : a));
        app.state.position = { ...p, yaw: 60, map: app.viewMap, at: Date.now() };
        drawOverlays();
        return p;
      });
      await wait(700);
      await verdict(page, `${name} in ${style}, whole map`);
      await shot(page, `${name}-${style}-whole`);
      if (to) {
        await page.evaluate(p => mapView.map.setView([p.z, p.x], Math.min(mapView.map.getZoom() + 1.5, mapView.map.getMaxZoom()), { animate: false }), to);
        await wait(1000);
        await verdict(page, `${name} in ${style}, closer`);
        await shot(page, `${name}-${style}-close`);
      }
    }
  }
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  await (url ? live : stacked)(browser);
  await browser.close();
  if (bad.length) console.log(`FAIL ${bad.length}: ${bad.map(b => b.slice(0, 200)).join(' | ')}`); else console.log('Quest marks on top OK');
  process.stdout.write('', () => process.exit(bad.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
