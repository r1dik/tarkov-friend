'use strict';
// The raid information in the bottom right corner of the map (the user, Dec 29 2026), in Chrome: what it says, that
// nothing else on the map lies under or over it, and that clicks and drags go through it.
//   node test/browser-raidinfo.js CHROME       its own app with test data, no connection needed
//   node test/browser-raidinfo.js URL CHROME   a running app with live data: every map, five window sizes
// PICKER_SHOTS=1 prints pictures too; SHOTS='woods@1600x1000,customs@390x844' only those.
const puppeteer = require('puppeteer-core');
const args = process.argv.slice(2).filter(Boolean), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const shot = async (page, name) => { if (process.env.PICKER_SHOTS) console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 })}`); };
async function open(browser, base, size) {
  const [width, height] = size.split('x').map(Number), page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width, height, isMobile: width < 500, hasTouch: width < 500 });
  // No news from the app: it would put the real (empty) raid back.
  await page.evaluateOnNewDocument(() => { window.EventSource = function () { return { addEventListener() {}, close() {} }; }; });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
// A raid on the map shown, with up to `rows` of its extracts and transits on the game's list: the second closed, the third with a clock.
const raid = (page, rows) => page.evaluate(rows => {
  const all = extractMarksOf(app.viewMap).filter(x => x.onMap && x.names[0] && (x.kind === 'transit' || x.faction !== 'scav')), some = all.filter((_, i) => i % Math.max(1, Math.ceil(all.length / (rows || 1))) === 0);
  app.state = { ...app.state, ...(rows == null ? { raid: null, extracts: null } : { currentMap: apiMapFor(app.viewMap).normalizedName, raid: { live: true, minutes: 40, liveAt: Date.now() - 6e5 },
    extracts: rows ? { at: Date.now(), rows: some.map((x, i) => ({ kind: x.kind, label: x.kind === 'transit' ? 'TRANSIT' : 'EXIT', number: i + 1, name: x.names[0], raw: x.names[0], state: i === 2 ? 'time' : 'none', time: i === 2 ? '00:12:30' : undefined, at: Date.now(), red: i === 1, reason: i === 1 ? 'Hostile to UN Force' : undefined })) } : null }) };
  renderHeader(); drawOverlays();
  return rows && mapView.map.getSize().x >= 700 ? some.length : 0; // a narrow map: no list
}, rows);
const look = page => page.evaluate(() => {
  const el = $('#raid-info'), t = el.getBoundingClientRect(), m = $('#map').getBoundingClientRect(), hit = a => a.left < t.right && t.left < a.right && a.top < t.bottom && t.top < a.bottom;
  const under = q => [...document.querySelectorAll(q)].filter(e => { const r = e.getBoundingClientRect(); return r.width && e !== el && getComputedStyle(e).visibility !== 'hidden' && hit(r); }).map(e => (e.firstChild?.textContent || e.className || '').toString().trim().slice(0, 30));
  return { shown: !!t.width && getComputedStyle(el).visibility !== 'hidden', text: el.innerText, right: Math.round(m.right - t.right), bottom: Math.round(m.bottom - t.bottom), w: Math.round(t.width), h: Math.round(t.height), tall: t.height / m.height, inside: t.left >= m.left && t.top >= m.top, wide: el.scrollWidth > el.clientWidth + 1,
    rows: el.querySelectorAll('.ri-row').length, more: el.querySelector('.ri-more')?.textContent || '', red: el.querySelectorAll('.ri-row.red').length, clock: el.querySelector('.ex-ask')?.textContent || '', through: el.classList.contains('see-through'), aside: el.classList.contains('aside'),
    names: under('#map .ex'), controls: under('#map .leaflet-control, #raid-timer, #map-note:not([hidden]), .map-options'), quests: under('#map .qm').length, me: under('#map .me').length, floors: under('#map .fp-pin .fp').length, signs: under('#map .ex-dot').length,
    side: $('#raid-panel').innerText.replace(/\s+/g, ' ') };
});
const clear = s => s.inside && !s.wide && !s.names.length && !s.controls.length;

async function own(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-raidinfo-')), quiet = { warn() {} };
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ready = async size => {
    const page = await open(browser, base, size);
    await page.evaluate(() => {
      const m = apiMapFor('customs'), c = toBounds(metaFor('customs').bounds).getCenter();
      Object.assign(m, { raidDuration: 40, players: '10-12', transits: [] });
      m.extracts = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}`, name: `Extract number ${i}`, faction: i % 4 ? 'pmc' : 'shared', position: { x: c.lng + (i - 5) * 60, y: 0, z: c.lat + (i % 3 - 1) * 80 } }));
      $('#layer-pmc').checked = true;
    });
    await page.evaluate(() => showMap('customs', true)); await wait(800);
    return page;
  };
  const page = await ready('1600x1000');
  let s = await look(page);
  check(s.shown && /Raids here last 40 min/.test(s.text) && /Player PMCs: 10 to 12/.test(s.text) && !s.rows, `no raid: how long and how many (${s.text.replace(/\n/g, ' / ')})`);
  check(s.right >= 6 && s.right <= 14 && s.bottom <= 40 && clear(s), `in the bottom right corner, clear of everything (${JSON.stringify(s)})`);
  check(!/Raids here last|Player PMCs/.test(s.side) && /^Extracts/i.test(s.side) && /Extract number 3/.test(s.side), `and gone from the side panel, which keeps the extracts (${s.side.slice(0, 80)})`);
  const n = await raid(page, 10); await wait(500); s = await look(page);
  check(n === 10 && s.rows === 10 && !s.more && s.red === 1 && /^1\d:\d\d$/.test(s.clock) && clear(s), `in a raid with its list read: all its extracts (${s.text.replace(/\n/g, ' / ')})`);
  await shot(page, 'raidinfo-own');
  const c0 = s.clock; await wait(1600); s = await look(page);
  check(s.clock !== c0, `a clock runs on (${c0}, ${s.clock})`);
  // Clicks, drags and the wheel go through.
  const mid = await page.$eval('#raid-info', e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }), at = () => page.evaluate(() => { const c = mapView.map.getCenter(); return [c.lat, c.lng, mapView.map.getZoom()]; });
  await page.evaluate(() => mapView.map.setZoom(mapView.map.getZoom() + 2, { animate: false })); await wait(400);
  const a = await at(); await page.mouse.move(...mid); await page.mouse.down(); await page.mouse.move(mid[0] - 70, mid[1] - 50, { steps: 6 }); await page.mouse.up(); await wait(700);
  const b = await at(); await page.mouse.wheel({ deltaY: -360 }); await wait(900); const c = await at();
  check(Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 && c[2] > b[2], `a drag and the wheel over it move the map (${[a, b, c].map(v => v.map(x => x.toFixed(1)))})`);
  s = await look(page); check(clear(s) && s.shown, `and no name lies under it after that (${s.names})`);
  // A quest mark under it: see-through; moved away: as before. Its popup isn't covered.
  await page.evaluate(([x, y]) => { const m = mapView.map, r = m.getContainer().getBoundingClientRect(); window.probe = L.marker(m.containerPointToLatLng([x - r.left, y - r.top]), { icon: L.divIcon({ className: '', html: '<i class="qm" style="display:block"></i>', iconSize: [18, 18] }) }).bindPopup('<h4>Probe</h4><p>One line</p>', { autoPan: false }).addTo(m); clearOfRaidInfo(); }, mid);
  s = await look(page); check(s.through && s.quests === 1, 'a quest mark under it shows through');
  await page.mouse.click(...mid); await wait(600); s = await look(page);
  check(s.aside && !s.shown && await page.evaluate(() => !!document.querySelector('#map .leaflet-popup')), 'a click reaches the mark, and the box makes way for its popup');
  await page.evaluate(() => mapView.map.closePopup()); await wait(700); s = await look(page);
  check(!s.aside && s.shown, 'back once the popup is closed');
  await page.evaluate(() => mapView.map.panBy([400, 300], { animate: false })); await wait(400); s = await look(page);
  check(!s.through && !s.quests, 'solid again when the map is moved');
  // Extract names keep clear while dragging.
  await page.evaluate(() => { probe.remove(); mapView.map.setView(toBounds(metaFor('customs').bounds).getCenter(), 3, { animate: false }); }); await wait(300);
  let worst = 0;
  for (const [x, y] of [[-60, 0], [-60, -30], [0, -60], [60, -60], [60, 0], [-90, -40], [-40, 80], [90, 30]]) { await page.evaluate((x, y) => mapView.map.panBy([x, y], { animate: false }), x, y); await wait(300); worst = Math.max(worst, (await look(page)).names.length); }
  check(!worst, `no extract name under it after 8 drags (${worst})`);
  await raid(page, null); await wait(300); s = await look(page);
  check(!s.rows && /40 min/.test(s.text), 'after the raid its extracts are gone, the rest stays');
  await page.close();

  const low = await ready('1100x420'); await raid(low, 10); await wait(500); s = await look(low);
  check(s.rows < 10 && /more in the side panel|extracts in the side panel/.test(s.more) && s.tall <= 0.5 && clear(s), `a very low window: as many as fit (${s.rows}, "${s.more}", ${Math.round(s.tall * 100)}% of the height)`);
  await low.close();
  const phone = await ready('390x844'); await raid(phone, 10); await wait(500); s = await look(phone);
  check(s.shown && !s.rows && !s.more && s.w <= 200 && clear(s), `on a phone the two facts only (${JSON.stringify({ ...s, side: '' })})`);
  await phone.evaluate(() => showMapOptions(true));
  check(await phone.evaluate(() => { const t = $('#raid-info').getBoundingClientRect(); return !!document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)?.closest('.sidebar'); }), 'the phone\'s map options open over it');
  server.stopAll?.(); server.close();
}

async function live(browser) {
  const want = (process.env.SHOTS || '').split(',').filter(Boolean).map(x => x.split('@'));
  const sizes = want.length ? [...new Set(want.map(w => w[1]))] : ['3440x1392', '1600x1000', '1080x1900', '800x900', '390x844'];
  for (const size of sizes) {
    const page = await open(browser, url, size);
    await page.evaluate(() => { for (const k of ['pmc', 'scav', 'transits', 'bosses', 'quests', 'names']) $(`#layer-${k}`).checked = true; });
    const maps = want.length ? want.filter(w => w[1] === size).map(w => w[0]) : await page.evaluate(() => [...$('#map-select').options].map(o => o.value));
    for (const m of maps) {
      await raid(page, null); await page.evaluate(m => showMap(m), m);
      await page.waitForFunction(() => mapView.svgInner || mapView.drawnOnly || $('#map-style').value !== 'svg' || !metaFor(app.viewMap).svgPath, { timeout: 30000 }).catch(() => {});
      await wait(500);
      for (const list of [null, 8]) {
        const n = list ? await raid(page, list) : 0; await wait(400);
        const s = await look(page), what = `${m} ${size}${list ? ' in a raid' : ''}`, has = await page.evaluate(() => [apiMapFor(app.viewMap)?.raidDuration, raidPlayers(mapsOf(app.viewMap), app.mode, RAID_WORDS[app.viewMap])?.text]);
        const says = has.every(x => !x || s.text.includes(String(x))) && (n ? s.rows === n || !!s.more : !s.rows);
        check(s.shown && says && clear(s) && s.tall < 0.5 && (!s.quests && !s.me || s.through), `${what}: ${s.w}x${s.h}, ${s.rows} of ${n} extracts; names: ${s.names.join(', ') || 'none'}; buttons, timer, note: ${s.controls.join(', ') || 'none'}${says ? '' : `; says "${s.text}"`}${s.inside ? '' : '; outside'}${s.wide ? '; too wide' : ''}`);
        if (s.quests || s.signs || s.floors) console.log(`note ${what}: under it, whole map: quest marks ${s.quests}, extract signs ${s.signs}, floor buttons ${s.floors}`);
        if (list || !process.env.PICKER_SHOTS) await shot(page, `raidinfo-${m}-${size}`);
      }
    }
    // The longest words for the players, in PvE, on the maps with something in the corners.
    if (!want.length) for (const m of ['the-lab', 'the-labyrinth', 'icebreaker']) {
      const s = (await page.evaluate(async m => { await showMap(m); const was = app.mode; app.mode = 'pve'; renderRaidPanel(); window.backTo = was; }, m), await wait(400), await look(page));
      check(s.shown && /own group/.test(s.text) && clear(s), `${m} ${size} in PvE: ${s.w}x${s.h}; buttons, timer, note: ${s.controls.join(', ') || 'none'}`);
      if (size === '390x844') await shot(page, `raidinfo-pve-${m}-${size}`);
      await page.evaluate(() => { app.mode = backTo; renderRaidPanel(); });
    }
    await page.close();
  }
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  await (url ? live : own)(browser);
  await browser.close();
  console.log(bad.length ? `FAIL ${bad.length}: ${bad.map(b => b.slice(0, 200)).join(' | ')}` : 'Raid information OK');
  process.stdout.write('', () => process.exit(bad.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
