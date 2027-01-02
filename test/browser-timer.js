'use strict';
// The raid's timer at the top middle of the map (the user, Dec 28), in Chrome: in place, still while the map moves, out
// of the way of clicks, and nothing under or over it that belongs beside it (extract names, the note, the reminder).
//   node test/browser-timer.js CHROME       its own app with test data, no connection needed
//   node test/browser-timer.js URL CHROME   a running app with live data: every map, four window sizes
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
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
// A raid on the map shown (or on another), with so many seconds left.
const raid = (page, left, more = {}) => page.evaluate((left, more) => {
  const on = more.on || app.viewMap, r = left == null ? null : { live: true, minutes: 40, liveAt: Date.now() - (2400 - left) * 1000 - 400, ...more.raid };
  app.state = { ...app.state, currentMap: r && apiMapFor(on).normalizedName, raid: r }; renderHeader(); renderRaidPanel();
}, left, more);
const look = page => page.evaluate(() => {
  const el = $('#raid-timer'), t = el.getBoundingClientRect(), m = $('#map').getBoundingClientRect(), hit = (a, b, pad = 0) => a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad;
  const seen = q => [...document.querySelectorAll(q)].filter(e => e.getBoundingClientRect().width && getComputedStyle(e).visibility !== 'hidden'), under = q => (t.width ? seen(q).filter(e => hit(e.getBoundingClientRect(), t, -1)) : []).map(e => (e.closest('.exw')?.querySelector('.ex').firstChild || e).textContent.trim().slice(0, 40));
  return { shown: !!t.width, text: el.textContent, off: Math.round(Math.abs(t.left + t.right - m.left - m.right) / 2), top: Math.round(t.top - m.top), w: Math.round(t.width), h: Math.round(t.height), left: Math.round(t.left), color: getComputedStyle(el.querySelector('b') || el).color,
    names: under('#map .ex'), signs: under('#map .ex-dot'), floors: under('#map .fp-pin .fp'), controls: under('#map .leaflet-control, #map-note:not([hidden]), .map-options, #shot-reminder:not([hidden])'), quests: under('#map .qm').length, side: /\d+:\d\d left|Time is up|Loading in/.test($('#raid-panel').textContent) };
});

async function own(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-timer-')), quiet = { warn() {} };
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const server = createApp({ settings: new Settings(dir), progress: new Progress(dir), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, page = await open(browser, base, '1600x1000');
  await page.evaluate(() => showMap('customs')); await wait(800);
  let s = await look(page);
  check(!s.shown && !s.text, `no raid: nothing there (${JSON.stringify(s)})`);
  await raid(page, 2399, { raid: { live: false, liveAt: null } }); s = await look(page);
  check(s.shown && s.text === 'Loading in…' && s.off <= 1, `loading in: ${s.text}`);
  await raid(page, 1500); s = await look(page);
  check(s.shown && /^(25:00|24:59) left$/.test(s.text) && s.off <= 1 && s.top >= 4 && s.top <= 16 && !s.side, `in raid: top middle of the map, not in the side panel (${JSON.stringify(s)})`);
  await wait(2100);
  const t2 = await look(page);
  check(/^24:5[5-8] left$/.test(t2.text), `it counts down (${t2.text})`);
  // It stays put when the map is dragged from right on it, and zoomed.
  const mid = [s.left + s.w / 2, await page.$eval('#raid-timer', e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; })], centre = () => page.evaluate(() => { const c = mapView.map.getCenter(); return [c.lat, c.lng, mapView.map.getZoom()]; });
  const c0 = await centre();
  await page.mouse.move(...mid); await page.mouse.down(); await page.mouse.move(mid[0] + 60, mid[1] + 90, { steps: 6 }); await page.mouse.up(); await wait(600);
  const c1 = await centre();
  await page.mouse.wheel({ deltaY: -360 }); await wait(900);
  const c2 = await centre(), t3 = await look(page);
  check(Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) > 5 && c2[2] > c1[2], `a drag and the wheel over it move the map (${[c0, c1, c2].map(c => c.map(v => v.toFixed(1)))})`);
  check(t3.left === t2.left && t3.top === t2.top && t3.w === t2.w, 'and the timer stays where it was');
  // A click on it reaches the mark under it, whose popup then opens clear of the timer.
  await page.evaluate(() => { const m = mapView.map, box = m.getContainer().getBoundingClientRect(), t = $('#raid-timer').getBoundingClientRect(), ll = m.containerPointToLatLng([t.left + t.width / 2 - box.left, t.top + t.height / 2 - box.top]); window.probe = L.marker(ll, { icon: L.divIcon({ className: '', html: '<i class="qm" style="display:block"></i>', iconSize: [18, 18] }) }).bindPopup('<h4>Probe</h4><p>One line</p><p>Two lines</p>').addTo(m); });
  await page.mouse.click(...mid); await wait(900);
  const pop = await page.evaluate(() => { const p = document.querySelector('#map .leaflet-popup-content-wrapper')?.getBoundingClientRect(), t = $('#raid-timer').getBoundingClientRect(); return p ? { top: p.top, timer: t.bottom, text: document.querySelector('#map .leaflet-popup').textContent } : null; });
  check(pop && /Probe/.test(pop.text) && pop.top >= pop.timer, `a click on it opens the mark under it, below the timer (${JSON.stringify(pop)})`);
  await page.evaluate(() => { mapView.map.closePopup(); probe.remove(); });
  // The size is the same at 10:00 and 9:59; red under five minutes; then "Time is up", then nothing.
  await raid(page, 605); const w10 = (await look(page)).w; await raid(page, 590); s = await look(page);
  check(s.w === w10, `as wide at ${s.text} as before (${w10}, ${s.w})`);
  const plain = s.color; await raid(page, 200); s = await look(page);
  check(s.color !== plain && /^3:(20|19) left$/.test(s.text), `red under five minutes (${s.text}, ${s.color})`);
  await raid(page, -10); s = await look(page);
  check(s.text === 'Time is up' && s.off <= 1, `at zero: ${s.text}`);
  await raid(page, 900, { raid: { minutes: null } }); s = await look(page);
  check(s.text === 'Raid length unknown for this map' && s.off <= 1, `no known length: ${s.text}`);
  await raid(page, -500); check(!(await look(page)).shown, 'gone soon after its time is up');
  await raid(page, 900, { raid: { ended: true } }); check(!(await look(page)).shown, 'gone when the raid is over');
  // Another map than the raid's.
  const other = await page.evaluate(() => [...$('#map-select').options].map(o => o.value).find(v => v !== 'customs'));
  await raid(page, 900);
  await page.evaluate(m => showMap(m), other); await wait(700);
  check(!(await look(page)).shown, `not on ${other} while the raid is on Customs`);
  await page.evaluate(() => showMap('customs')); await wait(900);
  s = await look(page);
  check(s.shown && s.off <= 1, 'and back with the raid\'s map');
  // The note and the raid start reminder stand below it.
  await page.evaluate(() => { const n = $('#map-note'); n.textContent = 'Nobody has drawn this map yet, so there are no walls or loot here.'; n.hidden = false; $('#shot-reminder').hidden = false; renderRaidPanel(); });
  s = await look(page);
  check(!s.controls.length, `the note and the reminder leave it free (${s.controls})`);
  await shot(page, 'timer-note');
  await page.evaluate(() => { $('#map-note').hidden = true; $('#shot-reminder').hidden = true; });
  // Extract names keep clear, also when one is dragged under it.
  const names = await page.evaluate(() => { const m = apiMapFor('customs'), b = toBounds(metaFor('customs').bounds), c = b.getCenter(); m.extracts = [-90, -45, 0, 45, 90].map((d, i) => ({ id: `t${i}`, name: `Top extract number ${i}`, faction: 'pmc', position: { x: c.lng + d, y: 0, z: c.lat } })); $('#layer-pmc').checked = true; drawOverlays(); mapView.map.setView(c, 3, { animate: false }); return m.extracts.length; });
  await wait(500);
  let worst = 0, moved = 0;
  for (const dy of [-60, -60, -60, -60, -40, -40, -30, -30]) {
    await page.evaluate(dy => mapView.map.panBy([0, -dy], { animate: false }), dy); await wait(350);
    s = await look(page); worst = Math.max(worst, s.names.length); moved++;
  }
  check(names === 5 && !worst, `no extract name under it after ${moved} drags (${worst})`);
  await shot(page, 'timer-own');
  await page.close();

  const phone = await open(browser, base, '390x844');
  await phone.evaluate(() => showMap('customs')); await wait(700); await raid(phone, 1500);
  s = await look(phone);
  check(s.shown && s.off <= 1 && s.left > 50 && !s.controls.length, `on a phone (${JSON.stringify(s)})`);
  await raid(phone, 900, { raid: { minutes: null } }); s = await look(phone);
  check(s.shown && s.off <= 1 && !s.controls.length, `and the longest words fit there (${JSON.stringify(s)})`);
  await phone.evaluate(() => showMapOptions(true));
  check(await phone.evaluate(() => { const t = $('#raid-timer').getBoundingClientRect(); return !!document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)?.closest('.sidebar'); }), 'the phone\'s map options open over it');
  server.stopAll?.(); server.close();
}

async function live(browser) {
  const want = (process.env.SHOTS || '').split(',').filter(Boolean).map(x => x.split('@'));
  const sizes = want.length ? [...new Set(want.map(w => w[1]))] : ['1600x1000', '1080x1900', '800x900', '390x844'];
  for (const size of sizes) {
    const page = await open(browser, url, size);
    await page.evaluate(() => { for (const k of ['pmc', 'scav', 'transits', 'bosses', 'quests', 'names']) $(`#layer-${k}`).checked = true; });
    const maps = want.length ? want.filter(w => w[1] === size).map(w => w[0]) : await page.evaluate(() => [...$('#map-select').options].map(o => o.value));
    for (const m of maps) {
      await raid(page, null); await page.evaluate(m => showMap(m), m);
      await page.waitForFunction(() => mapView.svgInner || mapView.drawnOnly || $('#map-style').value !== 'svg' || !metaFor(app.viewMap).svgPath, { timeout: 30000 }).catch(() => {});
      await wait(400);
      const before = await look(page);
      await raid(page, 1512); await wait(500); await raid(page, 1512); await wait(50); // once more: news from the app may have come in between
      const s = await look(page), what = `${m} ${size}`;
      check(!before.shown && s.shown && s.off <= 1 && !s.names.length && !s.controls.length && !s.side, `${what}: ${s.text}, ${s.w}x${s.h}; names under it: ${s.names.join(', ') || 'none'}; buttons and notes: ${s.controls.join(', ') || 'none'}`);
      if (s.signs.length || s.floors.length || s.quests) console.log(`note ${what}: under it, whole map: extract signs ${s.signs.join(', ') || 0}, floor buttons ${s.floors.join(', ') || 0}, quest marks ${s.quests}`);
      await shot(page, `timer-${m}-${size}`);
    }
    await page.close();
  }
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  await (url ? live : own)(browser);
  await browser.close();
  console.log(bad.length ? `FAIL ${bad.length}: ${bad.map(b => b.slice(0, 200)).join(' | ')}` : 'Raid timer OK');
  process.stdout.write('', () => process.exit(bad.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
