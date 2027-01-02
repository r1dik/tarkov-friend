'use strict';
// A screenshot in a raid opens the map on him, zoomed in some (the user, Dec 28), in Chrome.
//   node test/browser-shotmap.js CHROME       its own app on a made-up game, no connection needed
//   node test/browser-shotmap.js URL CHROME   a running app with live data: every map, two window sizes
// PICKER_SHOTS=1 prints pictures too.
const puppeteer = require('puppeteer-core');
const args = process.argv.slice(2).filter(Boolean), chrome = args[args.length - 1], url = args.length > 1 ? args[0] : null;
const bad = [], wait = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const shot = async (page, name) => { if (process.env.PICKER_SHOTS) console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70 })}`); };
async function open(browser, base, size, { quiet = false } = {}) {
  const [width, height] = size.split('x').map(Number), page = await browser.newPage();
  page.on('pageerror', e => bad.push(`page error: ${e.message}`));
  await page.setViewport({ width, height, isMobile: width < 500, hasTouch: width < 500 });
  // No news from the app: it would put the real (empty) raid back.
  if (quiet) await page.evaluateOnNewDocument(() => { window.EventSource = function () { return { addEventListener() {}, close() {} }; }; });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length && mapView.map, { timeout: 90000 });
  return page;
}
// Where he is on the page, how many metres of the map show, and which map and tab.
const look = page => page.evaluate(() => {
  const map = mapView.map, box = $('#map').getBoundingClientRect(), p = app.state.position, at = p && map.latLngToContainerPoint(pos(p)), size = map.getSize();
  const c = map.getCenter(), metres = 100 / map.latLngToContainerPoint(c).distanceTo(map.latLngToContainerPoint([c.lat, c.lng + 100]));
  return { map: app.viewMap, tab: document.querySelector('.tabs button.active')?.dataset.tab, w: size.x, h: size.y, fits: Math.abs(size.x - box.width) < 2, off: at && Math.round(Math.hypot(at.x - size.x / 2, at.y - size.y / 2)), span: Math.round(Math.min(size.x, size.y) * metres), zoom: map.getZoom(), arrow: !!mapView.layers.me,
    inside: !!at && at.x > 40 && at.y > 40 && at.x < size.x - 40 && at.y < size.y - 40, popup: !!document.querySelector('#map .leaflet-popup'), floors: [...mapView.floorSel.values()] };
});

async function own(browser) {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createApp } = require('../server');
  const { Settings } = require('../lib/settings');
  const { Progress } = require('../lib/progress');
  const { TarkovDev } = require('../lib/tarkovdev');
  const { FakeGame } = require('./helpers/raid');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-shotmap-')), quiet = { warn() {} }, game = new FakeGame(dir);
  const td = new TarkovDev({ cacheDir: path.join(dir, 'cache'), fetchImpl: require('./fixtures/graphql').makeFetch(), log: quiet });
  const settings = new Settings(path.join(dir, 'data')); settings.update({ logsPath: game.logs, screenshotsPath: game.shots });
  const server = createApp({ settings, progress: new Progress(path.join(dir, 'data')), td, log: quiet });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`, page = await open(browser, base, '1600x1000');
  const shown = async x => page.waitForFunction(x => app.state.position?.x === x, { timeout: 8000 }, x).then(() => wait(700));
  game.launch(); await wait(1200);
  await page.evaluate(() => { showMap('factory'); showTab('settings'); });
  game.loading(Date.now(), 'bigmap', 'AAAAA1').started(Date.now());
  await page.waitForFunction(() => app.state.raid?.live, { timeout: 8000 });
  let s = await look(page);
  check(s.tab === 'settings', `the raid alone leaves the tab he's on (${s.tab})`);
  game.shot(Date.now(), [100, 1, 40], 90); await shown(100);
  s = await look(page);
  check(s.tab === 'map' && s.map === 'customs' && s.fits && s.off <= 2 && s.arrow, `a screenshot: the map tab, his map, him in the middle (${JSON.stringify(s)})`);
  check(s.span >= 230 && s.span <= 330, `about 300 metres across (${s.span})`);
  await shot(page, 'shotmap-own');
  // His to move after that, and a new raid timer tick or other news doesn't take it back.
  const near = s.zoom;
  await page.evaluate(() => mapView.map.setView(mapView.map.getBounds().getNorthEast(), 1.5, { animate: false })); await wait(1600);
  s = await look(page);
  check(s.zoom === 1.5 && s.off > 60, `moved and zoomed out by hand it stays that way (${JSON.stringify(s)})`);
  game.shot(Date.now(), [130, 1, 40], 90); await shown(130);
  s = await look(page);
  check(s.off <= 2 && s.zoom === near, `the next screenshot brings it back (${JSON.stringify(s)})`);
  // Zoomed in or out by hand: the next screenshot is back at the slider's zoom, and an open popup goes.
  const slider = '#map .shot-zoom input', snap = async x => { await wait(1100); game.shot(Date.now(), [x, 1, 40], 90); await shown(x); return look(page); };
  const wheel = async d => { const b = await (await page.$('#map')).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.wheel({ deltaY: d }); await wait(700); };
  for (const [d, x] of [[-600, 150], [900, 151]]) {
    await wheel(d); const by = (await look(page)).zoom;
    if (d < 0) await page.evaluate(() => L.popup().setLatLng(mapView.map.getCenter()).setContent('x').openOn(mapView.map));
    s = await snap(x); check(by !== near && s.off <= 2 && s.zoom === near && !s.popup, `zoomed by the wheel to ${by}: back to ${s.zoom} at the next screenshot`);
  }
  // The slider: dragged with the mouse, no Save anywhere. The map follows at once, the app keeps it, and it holds for
  // each screenshot after it.
  const says = () => page.evaluate(() => ({ v: Number($('#map .shot-zoom input').value), text: $('#map .shot-zoom output').textContent, kept: app.settings.shotZoom }));
  const drag = async part => {
    const b = await (await page.$(slider)).boundingBox(), y = b.y + b.height / 2, now = (await says()).v / 17, at = f => b.x + 8 + f * (b.width - 16);
    await page.mouse.move(at(now), y); await page.mouse.down(); await page.mouse.move(at((now + part) / 2), y, { steps: 4 }); await page.mouse.move(at(part), y, { steps: 4 });
    const during = await look(page); await page.mouse.up(); await wait(500); return { during, after: await look(page), ...(await says()) };
  };
  let left = 152; const spans = [];
  for (const part of [1, 12 / 17, 8 / 17, 4 / 17, 1 / 17]) {
    const d = await drag(part); s = await snap(left++); const s2 = await snap(left++); spans.push(s.span);
    check(d.v === Math.round(part * 17) && d.kept === d.v && settings.get('shotZoom') === d.v && d.during.zoom === d.after.zoom && d.after.zoom === s.zoom && s2.zoom === s.zoom && (s.off <= 2 || s.inside), `slider at ${d.v} (${d.text}): while dragging ${d.during.span} m, two screenshots ${s.span} and ${s2.span} m`);
    check(Math.abs(parseInt(d.text) - s.span) <= Math.max(6, s.span * 0.04), `and it says what shows (${d.text}, ${s.span} m)`);
    await shot(page, `shotmap-slider-${d.v}`);
  }
  check(spans.every((v, i) => !i || v > spans[i - 1] * 1.4), `each shows clearly more than the last (${spans})`);
  // By the keyboard, and all the way left: no zoom, only moved to him.
  await page.focus(slider); const c0 = (await look(page)).zoom; await page.keyboard.press('ArrowRight'); await wait(400);
  let k = await says(); const c1 = await look(page);
  check(k.v === 2 && k.kept === 2 && c1.zoom === c0 + 0.25 && c1.inside, `the arrow keys move the slider, not the map (${JSON.stringify(k)})`);
  await page.keyboard.press('Home'); await wait(400); k = await says();
  check(k.v === 0 && k.text === 'off' && k.kept === 0, `all the way left: ${k.text}`);
  await page.evaluate(() => mapView.map.setZoom(2.75, { animate: false })); s = await snap(left++);
  check(s.zoom === 2.75 && s.off <= 2, `no zoom: only moved to him (${s.zoom})`);
  // Another map has its own slider at the same place; a page opened again has it too, and so does another page.
  await page.evaluate(() => saveSetting({ shotZoom: 11 })); await wait(300);
  const others = await page.evaluate(() => { showMap('factory'); const a = $('#map .shot-zoom input').value; showMap('customs'); return [a, $('#map .shot-zoom input').value, document.querySelectorAll('#map .shot-zoom').length]; });
  const again = await open(browser, base, '1600x1000'), v2 = await again.evaluate(() => $('#map .shot-zoom input').value);
  await again.evaluate(() => { const i = $('#map .shot-zoom input'); i.value = 5; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); }); await wait(600); k = await says(); await again.close();
  check(others.join() === '11,11,1' && v2 === '11' && k.v === 5, `the same on other maps, after opening again and on another page (${others}; ${v2}; ${k.v})`);
  // Off: no zoom at a screenshot.
  const level = async (how, x) => { await page.evaluate(how => saveSetting({ shotZoom: how }), how); return snap(x); };
  // Drawn while another tab was open, the map is fitted once it shows, and left at that.
  await page.evaluate(() => { showTab('settings'); showMap('factory'); showMap('customs'); }); await wait(300);
  s = await level(0, 180); const fit = await page.evaluate(() => { const b = mapView.map.getZoom(); showMap('customs', true); return [b, mapView.map.getZoom()]; });
  check(s.tab === 'map' && (s.off <= 2 || s.inside) && fit[0] === fit[1], `no zoom, from another tab: as far out as the map opens (${fit})`);
  await page.evaluate(() => { showTab('settings'); showMap('factory'); showMap('customs'); showTab('map'); }); await wait(500);
  check(await page.evaluate(z => mapView.map.getZoom() === z, fit[1]), 'the Map tab opened by hand after that fits the map too');
  await page.evaluate(() => saveSetting({ shotZoom: 8 }));
  // "Switch to my raid's map" off, and looking at another map: the screenshot still shows him.
  await page.evaluate(async () => { await saveSetting({ followRaidMap: false }); showMap('factory'); }); await wait(1100);
  game.shot(Date.now(), [190, 1, 40], 90); await shown(190);
  s = await look(page);
  check(s.map === 'customs' && s.off <= 2, `with another map picked by hand (${JSON.stringify(s)})`);
  // Off: the map moves to him as before, no tab, no zoom.
  await page.evaluate(async () => { await saveSetting({ shotBringsMap: false, followRaidMap: true }); mapView.map.setZoom(2, { animate: false }); showTab('quests'); }); await wait(1100);
  game.shot(Date.now(), [191, 1, 40], 90); await shown(191);
  s = await look(page);
  check(s.tab === 'quests' && s.zoom === 2 && await page.evaluate(() => $('#map .shot-zoom').hidden), `switched off: the tab and the zoom stay, and the slider goes (${JSON.stringify(s)})`);
  // Settings: the box, and what it says when the app lay over the game.
  await page.evaluate(async () => { await saveSetting({ shotBringsMap: true }); fillSettings(); showTab('settings'); app.state = { ...app.state, bringUp: 'over-game' }; renderTrackerStatus(); });
  const box = await page.evaluate(() => { const b = document.querySelector('[name=shotBringsMap]'); b.scrollIntoView({ block: 'center' }); return { on: b.checked, says: $('#bring-up-status').textContent }; });
  check(box.on && /same part of the screen/.test(box.says), `Settings: ${JSON.stringify(box)}`);
  await shot(page, 'shotmap-settings');
  // A phone (another address than localhost): its tab is left alone, its map follows.
  await page.close();
  const os2 = require('os').networkInterfaces(), ip = Object.values(os2).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
  if (ip) {
    const lan = require('http').createServer((q, r) => server.emit('request', q, r)); await new Promise(r => lan.listen(0, ip, r));
    const phone = await open(browser, `http://${ip}:${lan.address().port}`, '390x844');
    await phone.evaluate(() => showTab('quests')); await wait(1100);
    game.shot(Date.now(), [192, 1, 40], 90); await phone.waitForFunction(() => app.state.position?.x === 192, { timeout: 8000 }); await wait(500);
    s = await look(phone); check(s.tab === 'quests', `a phone on another tab stays there (${s.tab})`);
    await phone.evaluate(() => showTab('map')); await wait(1100);
    game.shot(Date.now(), [193, 1, 40], 90); await phone.waitForFunction(() => app.state.position?.x === 193, { timeout: 8000 }); await wait(500);
    s = await look(phone); check(s.off <= 2 && s.span <= 330, `and on the map it follows (${JSON.stringify(s)})`);
    await phone.close(); lan.close();
  } else console.log('note: no other address to try a phone on');
  server.stopAll?.(); server.close();
}

// Every map: him at a few real spawn spots, from the whole map. In the middle, or in view where the map's edge is near.
async function live(browser) {
  for (const size of (process.env.SHOT_SIZES || '1600x1000,390x844').split(',')) {
    const page = await open(browser, url, size, { quiet: true });
    for (const m of await page.evaluate(() => [...$('#map-select').options].map(o => o.value))) {
      const spots = await page.evaluate(m => { const all = (apiMapFor(m).pmcSpawns || []).map(x => x.position); return [0, 0.5].map(f => all[Math.floor(all.length * f)]).filter(Boolean); }, m);
      for (const [i, p] of spots.entries()) {
        await page.evaluate((m, p) => { showMap('factory'); showMap(m); app.state = { ...app.state, shotZoom: 8, currentMap: m, raid: { live: true, minutes: 40, liveAt: Date.now() - 6e5 }, position: { ...p, yaw: 45, map: m, at: new Date().toISOString() } }; mapView.followPending = app.state.position; drawOverlays(); renderHeader(); renderRaidPanel(); renderShotZoom(); showMeOnMap({ ...app.state.position, zoom: 8 }); }, m, p);
        await wait(i ? 500 : 1500);
        const s = await look(page);
        check(s.map === m && (s.off <= 2 || s.inside) && s.span <= 330 && s.span >= 45 && s.arrow, `${m} ${size}: ${s.span} m across, off by ${s.off} (zoom ${s.zoom})`);
        if (!i) await shot(page, `shotmap-${m}-${size}`);
        if (i) continue;
        // Every step of the slider shows more than the one before it, until the whole map shows.
        const steps = [];
        for (let v = 17; v >= 1; v--) {
          await page.evaluate((p, v) => showMeOnMap({ ...p, map: app.viewMap, zoom: v }), p, v);
          const l = await look(page); steps.push(l.span);
          if (!l.inside) check(false, `${m} ${size} at ${v}: he isn't in view`);
          if ([4, 17].includes(v)) { await wait(150); await shot(page, `shotmap-${m}-${size}-${v}`); }
        }
        const whole = await page.evaluate(() => { const b = toBounds(metaFor(app.viewMap).bounds); return Math.min(b.getNorth() - b.getSouth(), b.getEast() - b.getWest()); });
        check(steps.every((x, i) => !i || x > steps[i - 1] || x > whole), `${m} ${size}: the slider goes ${steps.join(', ')} m (the map is ${Math.round(whole)})`);
        // Clear of everything else over the map: the timer, the note, buttons, floor lists, extract names.
        await page.evaluate((p, note) => { const n = $('#map-note'); if (note && n.hidden) { n.textContent = 'A note over the map that is long enough to take two lines or more in a narrow window, as some do.'; n.hidden = false; } showMeOnMap({ ...p, map: app.viewMap, zoom: 8 }); }, p, m === 'customs'); await wait(500);
        const hit = await page.evaluate(() => { const r = $('#map .shot-zoom').getBoundingClientRect(), b = $('#map').getBoundingClientRect(); return { in: r.width > 100 && r.left >= b.left && r.bottom <= b.bottom, over: [...document.querySelectorAll('#map .leaflet-control, #map .ex, #map .fp-whole, #map-note, #raid-timer, #map-options')].filter(e => !e.classList.contains('shot-zoom') && !e.closest('.shot-zoom')).filter(e => { const q = e.getBoundingClientRect(); return q.width && getComputedStyle(e).visibility !== 'hidden' && q.left < r.right && r.left < q.right && q.top < r.bottom && r.top < q.bottom; }).map(e => e.id || e.className + ' ' + e.textContent.trim().slice(0, 20)) }; });
        check(hit.in && !hit.over.length, `${m} ${size}: the slider is clear of the rest (${hit.over.join('; ') || 'nothing over it'})`);
        await shot(page, `shotmap-${m}-${size}-clear`);
      }
    }
    await page.close();
  }
}
(async () => {
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  await (url ? live : own)(browser);
  await browser.close();
  console.log(bad.length ? `FAIL ${bad.length}: ${bad.map(b => b.slice(0, 200)).join(' | ')}` : 'Screenshot map OK');
  process.stdout.write('', () => process.exit(bad.length ? 1 : 0));
})().catch(e => { console.error(e); process.exit(1); });
