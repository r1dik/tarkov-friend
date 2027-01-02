'use strict';
// The legend beside the map's boxes (the user, Dec 28): every box has the mark it puts on the map, a box with several
// has them named under it, each looks the same as on the map, and no mark on the map is left without a word. The
// sidebar's order is his too: quests, then the boxes, then everything else.
//   node test/browser-legend.js CHROME       its own app with test data, no connection needed
//   node test/browser-legend.js URL CHROME   a running app with live data
// PICKER_SHOTS=1 prints pictures too.
const puppeteer = require('puppeteer-core');
const args = process.argv.slice(2).filter(Boolean), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const shot = async (page, name, clip) => { if (process.env.PICKER_SHOTS) console.log(`LEGENDSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 80, ...(clip ? { clip } : {}) })}`); };

const look = page => page.evaluate(() => {
  const side = document.querySelector('#map-sidebar'), sb = side.getBoundingClientRect(), out = { boxes: 0, none: [], tall: [], wide: [], keys: [], differ: [], unsaid: [] };
  const parts = el => [...el.querySelectorAll('*')].filter(e => !e.closest('.lk') && getComputedStyle(e).display !== 'none' && !(e instanceof SVGSVGElement));
  for (const k of LAYER_KEYS) {
    const row = document.querySelector(`#layer-${k}`).closest('label');
    if (!row.offsetHeight) continue;
    out.boxes++;
    const slot = row.querySelector('.mk-slot'), mk = slot?.querySelector('.mk'), r = mk?.getBoundingClientRect();
    const drawn = mk && parts(mk).map(e => e.getBoundingClientRect()).filter(b => b.width > 2 || b.height > 2);
    if (!drawn?.length || !slot.title) out.none.push(k);
    else for (const b of drawn) if (b.left < r.left - 4 || b.right > r.right + 4 || b.top < r.top - 4 || b.bottom > r.bottom + 4) { out.wide.push(`${k} ${Math.round(b.left - r.left)} ${Math.round(b.right - r.right)} ${Math.round(b.top - r.top)} ${Math.round(b.bottom - r.bottom)}`); break; }
    if (row.offsetHeight > 24) out.tall.push(`${k} ${row.offsetHeight}`);
  }
  if (side.scrollWidth > side.clientWidth) out.wide.push(`the panel by ${side.scrollWidth - side.clientWidth}`);
  // The same look: color, border, corners, size before the legend shrinks it.
  const style = e => { const el = e.matches('.path-stop') ? e.firstElementChild : e, s = getComputedStyle(el); return ['background-color', 'border-top-color', 'border-top-style', 'border-top-width', 'border-top-left-radius', 'width', 'height', ...(el.textContent.trim() ? ['color', 'font-size'] : [])].map(p => s.getPropertyValue(p)).join(' '); };
  for (const [k, list] of Object.entries(LEGEND_KEYS)) for (const [find, , word] of list) {
    const on = document.querySelector(`#map ${find}`), here = document.querySelector(`#legend-${k} ${find}`);
    if (!!on !== !!here) out.differ.push(`${word}: ${on ? 'on the map, not named' : 'named, not on the map'}`);
    if (!on || !here) continue;
    out.keys.push(word);
    const el = here.closest('.mk-key').getBoundingClientRect();
    if (el.right > sb.right || el.height > 22) out.wide.push(word);
    const alike = [...document.querySelectorAll(`#map ${find}`)].some(m => { const a = style(m).split(' '), b = style(here).split(' '); return /^\.lk|qm|puz|wide|ex-dot/.test(find) ? true : a.join() === b.join(); });
    if (!alike) out.differ.push(`${word}: ${style(on)} | ${style(here)}`);
  }
  // Every mark a box puts on the map is one of the legend's.
  const known = [...document.querySelectorAll('#map-sidebar .mk .mk-at')].flatMap(e => [...e.querySelectorAll('[class]')]).map(e => (e.className.baseVal ?? e.className).split(' ')[0]);
  const finds = Object.values(LEGEND_KEYS).flat().map(x => x[0]);
  for (const n of ['quests', 'extracts', 'bosses', 'cultists', 'untar', 'doors', 'switches', 'safes', 'caches', 'jackets', 'cabinets', 'spawns', 'valuables', 'bpdocs', 'puzzles', 'path']) for (const m of mapView.layers[n]?.getLayers() || []) {
    const el = m.getElement?.()?.firstElementChild;
    if (!el || m instanceof L.Polyline || m.tfLine === undefined && el.querySelector(':scope > .ex-line')) continue;
    const mark = el.matches('.exw') ? el.firstElementChild : el, cls = mark.className.baseVal ?? mark.className;
    const several = LEGEND_KEYS[{ extracts: 'transits' }[n] || n], own = /^ex-dot (pmc|scav|transit)( not-mine)?$/.test(cls);
    if (!known.includes(cls.split(' ')[0]) || (several && !own && !mark.matches('.lkw') && !finds.some(f => mark.matches(f)))) out.unsaid.push(cls);
  }
  out.unsaid = [...new Set(out.unsaid)];
  const top = q => document.querySelector(q).getBoundingClientRect().top;
  out.order = ['#map-select', '#map-quest-list', '#layer-quests', '#layer-path', '#style-field:not([hidden]), #follow-raid', '#raid-panel', '#position-hint'].map(top).every((t, i, a) => !i || t > a[i - 1]);
  const q = document.querySelector('#map-quest-list');
  out.quests = [q.querySelectorAll('.mq').length, q.offsetHeight, q.scrollHeight];
  out.firstBox = Math.round(top('#layer-quests') + side.scrollTop - sb.top);
  return out;
});
async function verdict(page, what, words = []) {
  const r = await look(page);
  check(!r.none.length && !r.tall.length && !r.wide.length && !r.differ.length && !r.unsaid.length && r.order && words.every(w => r.keys.includes(w)), `${what}: ${JSON.stringify(r)}`);
  return r;
}
const allLayers = (page, on = true) => page.evaluate(on => { for (const el of document.querySelectorAll('[id^="layer-"]')) if (el.type === 'checkbox' && el.checked !== on) { el.checked = on; el.dispatchEvent(new Event('change', { bubbles: true })); } }, on);
async function open(browser, base) {
  const page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
// Three of the raid's own extracts on this map: open, with a clock, and red.
const raidList = page => page.evaluate(() => {
  const own = extractsHere(apiMapFor(app.viewMap)).filter(e => e.position).slice(0, 3);
  raidExtractMarks = () => new Map(own.map((e, i) => [extractKey(e), { name: e.name, state: i === 1 ? 'unknown' : 'none', red: i === 2 }]));
  drawOverlays();
});

async function offline(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-legend-')), quiet = { warn() {} };
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const page = await open(browser, `http://127.0.0.1:${server.address().port}`);
  await page.select('#map-select', 'customs');
  await wait(1000);
  await allLayers(page, false); await wait(300);
  const off = await verdict(page, 'every box off');
  check(!off.keys.length, 'with every box off only the marks beside the boxes show, no lines under them');
  await allLayers(page); await wait(800); // the documents and loose loot asked of the server are in
  const fail = await page.evaluate(() => {
    const m = apiMapFor('customs'), at = i => ({ x: 100 + i * 25, y: 1, z: -100 });
    m.extracts = ['pmc', 'pmc', 'pmc', 'shared', 'scav'].map((faction, i) => ({ id: `e${i}`, name: `Exit ${i}`, faction, position: at(i) }));
    m.loot = ['safe', 'buried-barrel-cache', 'jacket', 'filing-cabinet', 'filing-cabinet'].map((kind, i) => ({ kind, name: kind, position: { ...at(i), z: -50 }, ...(i > 2 ? { cabinets: i === 3 ? 1 : 5, drawers: 4 } : {}) }));
    m.switches = [{ name: 'Lever', position: at(6) }];
    m.locks = [{ type: 'door', keyId: 'k', keyName: 'Dorm room key', position: at(7) }];
    m.pmcSpawns = [{ zone: 'z', position: at(8) }];
    m.bosses = [{ key: 'b', name: 'Boss', chance: 1, escorts: [], locations: [{ name: 'Here', chance: 1, positions: [at(9)] }] }];
    app.progress = Object.fromEntries(app.tasks.map(t => [t.id, 'active']));
    app.state.position = { ...at(3), yaw: 45, map: 'customs', at: Date.now() };
    app.state.trail = { map: 'customs', points: [{ ...at(1), at: Date.now() - 6e4 }, { ...at(3), at: Date.now() }] };
    const key = `${app.mode}:customs`;
    bpDocsCache.set(key, { types: [{ id: 'a', name: 'Test documentation', shortName: 'Test', season: 1, here: true }, { id: 'b', name: 'Medical documentation', shortName: 'Med', season: 1, here: true }], seasons: [{ season: 1, name: 'Season 1', spots: true }],
      spots: [{ ids: ['a'], position: at(10) }, { ids: ['a', 'b'], position: at(11) }],
      reported: { season: 1, text: '', ids: ['a', 'b'], spots: [{ ids: ['b'], sure: true, where: 'x', position: at(12) }, { ids: ['a', 'b'], sure: true, where: 'x', position: at(13) }, { ids: ['a'], sure: false, where: 'x', position: at(14) }] } });
    valuablesCache.set(`${app.mode}:customs:${$('#valuables-min').value}:${Math.floor(Date.now() / 18e5)}`, { spots: [60000, 150000, 400000].map((each, i) => ({ position: { ...at(i), z: 0 }, items: [{ name: 'Thing', each, sellTo: 'flea' }] })) });
    try { drawOverlays(); } catch (e) { return String(e.stack); }
    return null;
  });
  if (fail) check(false, `drawing the marks: ${fail}`);
  await raidList(page); await wait(500);
  await verdict(page, 'one of everything', ['one cabinet', 'several side by side', 'under 100k', '100k+', '300k+', 'one type', 'several types', 'found by players', 'one or the other', 'not confirmed', 'PMC + scav', 'yours this raid', 'yours, with a ? or a clock', 'closed', 'where you started', 'a screenshot']);
  await shot(page, 'offline');
  // The mark is part of the box's row: a click on it ticks the box.
  const was = await page.$eval('#layer-cabinets', e => e.checked);
  await page.click('label:has(#layer-cabinets) .mk'); await wait(200);
  check(was !== await page.$eval('#layer-cabinets', e => e.checked), 'a click on a mark ticks its box');
  check(await page.$eval('#legend-cabinets', e => e.hidden), 'the line under a box goes when the box is off');
  // Each kind of loot goes and comes back by its own box (the user, Dec 31).
  const loot = () => page.evaluate(() => Object.fromEntries(Object.values(LOOT_LAYERS).map(k => [k, document.querySelectorAll(`#map .loot.${k}`).length])));
  const all = { safe: 1, cache: 1, jacket: 1, cabinet: 2 }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  await page.click('#layer-cabinets'); await wait(200);
  check(same(await loot(), all), `every kind of loot is on: ${JSON.stringify(await loot())}`);
  for (const [box, kind] of [['safes', 'safe'], ['caches', 'cache'], ['jackets', 'jacket'], ['cabinets', 'cabinet']]) {
    await page.click(`#layer-${box}`); await wait(200);
    const got = await loot();
    check(same(got, { ...all, [kind]: 0 }), `the ${box} box takes only its own marks away: ${JSON.stringify(got)}`);
    await page.click(`#layer-${box}`); await wait(200);
  }
  // A kind this map has none of says so beside its box.
  const none = await page.evaluate(() => { const m = apiMapFor('customs'), had = m.loot; m.loot = had.filter(c => c.kind !== 'jacket'); drawOverlays(); const r = Object.keys(LOOT_LAYERS).filter(k => $(`#layer-${k}`).closest('label').matches('.none-here')); m.loot = had; drawOverlays(); return r; });
  check(same(none, ['jackets']), `only the box with nothing on this map says so: ${none}`);
  // The old single box: every kind starts as that one was, and his own picks after that are kept.
  const reopen = async set => {
    await page.evaluate(s => { for (const [k, v] of Object.entries(s)) v == null ? localStorage.removeItem(`tf-layer-${k}`) : localStorage.setItem(`tf-layer-${k}`, v); }, set);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && mapView.map, { timeout: 30000 });
    return page.evaluate(() => Object.keys(LOOT_LAYERS).filter(k => $(`#layer-${k}`).checked).join());
  };
  const fresh = { safes: null, caches: null, jackets: null, cabinets: null };
  check(await reopen({ ...fresh, loot: 'true' }) === 'safes,caches,jackets,cabinets', 'loot spots was on: every kind starts on');
  check(await reopen({ jackets: 'false' }) === 'safes,caches,cabinets', 'jackets turned off stay off');
  check(await reopen({ ...fresh, loot: 'false' }) === '', 'loot spots was off: every kind starts off');
  check(await reopen({ ...fresh, loot: null }) === '', 'a first start: every kind starts off');
  server.stopAll?.(); server.close();
}

async function live(browser) {
  const page = await open(browser, url);
  const mode = async m => { await page.select('#mode-select', m); await page.waitForFunction(m => app.mode === m && app.tasks.length > 100, { timeout: 60000 }, m); };
  await mode('pvp-season');
  await allLayers(page);
  // A usual number of quests: 14 of this map's.
  const some = () => page.evaluate(() => { const ids = new Set(mapsOf(app.viewMap).map(m => m.id)); app.progress = Object.fromEntries(app.tasks.filter(t => questMaps(t).some(m => ids.has(m.id))).slice(0, 14).map(t => [t.id, 'active'])); drawOverlays(); });
  for (const name of ['woods', 'factory', 'the-labyrinth', 'customs', 'streets-of-tarkov']) {
    await page.select('#map-select', name);
    await wait(2500); await some(); await wait(1500);
    if (name === 'woods') await raidList(page);
    if (name === 'streets-of-tarkov') await mode('regular').then(() => wait(2000)).then(some);
    await wait(500);
    await verdict(page, `live ${name}`);
    await shot(page, name);
    if (name === 'woods') {
      await page.evaluate(() => { document.querySelector('#map-sidebar').scrollTop = 420; }); await wait(200); await shot(page, 'woods-down');
      await page.evaluate(() => { document.querySelector('#map-sidebar').scrollTop = 0; });
      await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 }); await wait(500);
      await page.click('#map-options'); await wait(400);
      await verdict(page, 'live woods on a phone'); await shot(page, 'phone');
      await page.evaluate(() => { document.querySelector('#map-sidebar').scrollTop = 480; }); await wait(200); await shot(page, 'phone-down');
      await page.click('#map-options'); await page.setViewport({ width: 1600, height: 1000 }); await wait(500);
    }
  }
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  await (url ? live(browser) : offline(browser));
  await browser.close();
  if (bad.length) { console.error(`Legend problems:\n${bad.join('\n')}`); process.exit(1); }
  console.log('Legend: OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
