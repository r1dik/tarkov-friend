'use strict';
// Extract names beside the map, in Chrome with live data: on every map and several window sizes the whole map is
// brought in view and the names are checked: none over another, none on the map while there's room round it, each with
// its line, and a zoom, a drag, a click and a raid's own list keep working.
// Usage: node test/browser-callouts.js http://localhost:7399 /path/to/chrome
// SHOTS='woods@2560x1392;woods@1600x1000@1.5@list' prints those as pictures (map@size@zoom steps further in@list) and checks nothing.
const puppeteer = require('puppeteer-core');
const [,, base, chrome] = process.argv;
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  // A browser for each window size: a page behind another one stands still.
  const browsers = [], start = async () => { const b = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox'] }); browsers.push(b); return b; };
  const errors = [], sizes = (process.env.SIZES || '2560x1392,1600x1000,1080x1900,390x844').split(',');
  await fetch(`${base}/api/mode`, { method: 'POST', body: JSON.stringify({ mode: 'pvp-season' }) });
  const open = async (size) => {
    const [width, height] = size.split('x').map(Number), page = await (await start()).newPage();
    page.on('pageerror', e => errors.push(`page: ${e.message}`));
    await page.setViewport({ width, height, isMobile: width < 500, hasTouch: width < 500 });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks.length > 100 && app.maps.length && mapView.map, { timeout: 60000 });
    // Everything he has on in his own picture.
    await page.evaluate(() => { for (const k of ['pmc', 'scav', 'transits', 'untar', 'doors', 'switches', 'safes', 'caches', 'jackets', 'cabinets', 'valuables', 'bpdocs', 'spawns', 'quests']) { const el = $(`#layer-${k}`); if (!el.checked) { el.checked = true; } } drawOverlays(); });
    return page;
  };
  const go = async (page, m) => {
    await page.evaluate(m => showMap(m), m);
    await page.waitForFunction(m => app.viewMap === m && (mapView.svgInner || mapView.drawnOnly || $('#map-style').value !== 'svg' || !metaFor(m).svgPath), { timeout: 25000 }, m).catch(() => errors.push(`${m}: no drawing`));
    await wait(350);
  };
  // A raid's own list on the map shown: up to eight PMC extracts and transits, one closed, one with a clock.
  const list = (page, on) => page.evaluate(on => {
    if (!on) { app.state = { ...app.state, extracts: null, raid: null }; drawOverlays(); return; }
    const all = extractMarksOf(app.viewMap).filter(x => x.onMap && x.names[0] && (x.kind === 'transit' || x.faction !== 'scav')), rows = all.filter((_, i) => i % Math.ceil(all.length / 8) === 0);
    app.state = { ...app.state, currentMap: apiMapFor(app.viewMap).normalizedName, raid: { live: true, minutes: 40, liveAt: Date.now() - 6e5 }, extracts: { rows: rows.map((x, i) => ({ kind: x.kind, label: x.kind === 'transit' ? 'TRANSIT' : 'EXIT', number: i + 1, name: x.names[0], raw: x.names[0], state: i === 2 ? 'time' : 'none', time: i === 2 ? '00:12:30' : undefined, at: Date.now(), red: i === 1, reason: i === 1 ? 'Hostile to UN Force' : undefined })) } };
    drawOverlays();
  }, on);
  const zoomBy = async (page, by) => { if (by) { await page.evaluate(by => mapView.map.setZoom(mapView.map.getZoom() + by, { animate: false }), by); await wait(300); } };
  const look = page => page.evaluate(() => {
    const root = mapView.map.getContainer().getBoundingClientRect(), f = mapView.names?.frame || { l: 0, r: 0, t: 0, b: 0 }, out = { all: 0, off: 0, beside: 0, hid: 0, mineHid: [], over: [], onMap: [], cross: 0, noLine: [], crowd: [] };
    const box = el => { const r = el.getBoundingClientRect(); return { l: r.left - root.left, r: r.right - root.left, t: r.top - root.top, b: r.bottom - root.top }; };
    const names = [], onSign = m => { const n = m.getElement().querySelector('.ex').getBoundingClientRect(), d = m.getElement().querySelector('.ex-dot').getBoundingClientRect(); return n.left < d.right - 3 && d.left + 3 < n.right && n.top < d.bottom - 3 && d.top + 3 < n.bottom; }, hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
    for (const m of mapView.callouts) {
      const el = m.getElement(), p = mapView.map.latLngToContainerPoint(m.getLatLng());
      if (el.classList.contains('tf-gone') || p.x < 0 || p.y < 0 || p.x > root.width || p.y > root.height) continue;
      out.all++;
      const name = el.querySelector('.ex'), text = name.firstChild.textContent, b = box(name);
      if (el.classList.contains('ex-hid')) { out.hid++; if (m.options.mine) out.mineHid.push(text); else out.crowd.push(text); continue; }
      if (onSign(m)) out.over.push(`${text} / its own sign`);
      const onMap = b.l < f.r - 1 && b.r > f.l + 1 && b.t < f.b - 1 && b.b > f.t + 1;
      if (onMap) { out.beside++; out.onMap.push(text); } else out.off++;
      const line = m.tfLine.getElement(), lb = line.querySelector('path').getBoundingClientRect(), far = Math.hypot(Math.max(b.l - p.x, p.x - b.r, 0), Math.max(b.t - p.y, p.y - b.b, 0));
      if (far > 22 && (getComputedStyle(line.querySelector('svg')).visibility === 'hidden' || Math.hypot(lb.width, lb.height) < far * 0.7)) out.noLine.push(`${text} ${Math.round(far)} px off, line ${Math.round(lb.width)}x${Math.round(lb.height)}`);
      for (const o of names) if (hit(o.b, b)) out.over.push(`${o.text} / ${text}`);
      names.push({ text, b, s: mapView.names.spots.find(s => s && Math.abs(s.x - b.l) < 2 && Math.abs(s.y - b.t) < 2)?.line });
      const t = $('#raid-timer').getBoundingClientRect(); if (t.width && hit(b, { l: t.left - root.left, r: t.right - root.left, t: t.top - root.top, b: t.bottom - root.top })) out.over.push(`${text} / the raid's timer`);
      if (b.l < -1 || b.t < -1 || b.r > root.width + 1 || b.b > root.height + 1) out.over.push(`${text} / the window's edge`);
    }
    const sd = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    names.forEach((a, i) => names.slice(i + 1).forEach(b => { if (!a.s || !b.s) return; const [p, q, r, s] = [a.s.slice(0, 2), a.s.slice(2), b.s.slice(0, 2), b.s.slice(2)]; if (sd(p, q, r) * sd(p, q, s) < 0 && sd(r, s, p) * sd(r, s, q) < 0) out.cross++; }));
    const t = performance.now(); for (let i = 0; i < 3; i++) { mapView.names = null; placeExtractNames(); } out.ms = Math.round((performance.now() - t) / 3);
    out.frame = [f.l, f.t, f.r, f.b].map(Math.round); out.window = [Math.round(root.width), Math.round(root.height)];
    return out;
  });
  const shot = async (page, name) => console.log(`TABSHOT ${name} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 62 })}`);

  if ((process.env.SHOTS || '').trim()) {
    for (const s of process.env.SHOTS.split(';').filter(Boolean)) {
      const [m, size, by, how] = s.split('@'), page = await open(size);
      await go(page, m); await list(page, how === 'list'); await zoomBy(page, Number(by)); await wait(1500);
      const r = await look(page); console.log(`${s}: ${JSON.stringify(r)}`);
      if (how === 'hover') { await page.hover('#map .ex.pmc'); await wait(300); }
      await shot(page, s.replace(/[@.]/g, '_')); await page.browser().close();
    }
    for (const b of browsers) if (b.connected) await b.close(); for (const e of errors) console.log(`FAIL ${e}`); return;
  }

  await Promise.all(sizes.map(async size => {
    const page = await open(size), wide = parseInt(size, 10) >= 1000;
    const maps = await page.evaluate(() => [...document.querySelector('#map-select').options].map(o => o.value));
    for (const m of maps) for (const mine of [false, true]) {
      if (!mine) await go(page, m);
      await list(page, mine); await wait(250);
      for (const by of [0, 1]) {
        await zoomBy(page, by); const r = await look(page), what = `${size} ${m}${mine ? ', raid list' : ''}${by ? ', zoomed in' : ''}`;
        console.log(`${what}: ${r.all} names, ${r.off} off the map, ${r.beside} on it${r.beside && !by ? ` (${r.onMap.join(', ')})` : ''}, ${r.hid} waiting${r.hid && !by ? ` (${r.crowd.join(', ')})` : ''}, ${r.cross} lines cross, ${r.ms} ms, window ${r.window}, map ${r.frame}`);
        for (const x of r.over) errors.push(`${what}: ${x} print over each other`);
        for (const x of r.noLine) errors.push(`${what}: no line for ${x}`);
        for (const x of r.mineHid) errors.push(`${what}: ${x} is on the raid's list and has no name`);
        if (wide && !by && (r.hid || r.beside > (parseInt(size, 10) > 1500 ? (mine ? 2 : 0) : 8))) errors.push(`${what}: not off the map: ${[...r.onMap, ...r.crowd].join(', ')}`);
        await zoomBy(page, -by);
      }
    }
    await page.browser().close();
  }));

  // Zooming with the wheel, a drag, pointing and clicking.
  const page = await open('1600x1000');
  await list(page, false); await go(page, 'woods');
  const mid = await page.evaluate(() => { const r = mapView.map.getContainer().getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.mouse.move(...mid);
  // During a zoom each name's line stays on its name: measured in every frame.
  await page.evaluate(() => { window.gapSeen = { frames: 0, moving: 0, worst: 0 }; const tick = () => { for (const m of mapView.callouts) { const e = m.getElement(), l = m.tfLine.getElement(); if (e.classList.contains('ex-hid') || l.classList.contains('ex-hid')) continue; const n = e.querySelector('.ex').getBoundingClientRect(), p = l.querySelector('path').getBoundingClientRect(), d = e.getBoundingClientRect(); const x = Math.abs(p.left - d.left) < Math.abs(p.right - d.left) ? p.right : p.left; window.gapSeen.worst = Math.max(window.gapSeen.worst, Math.max(n.left - x, x - n.right, 0)); } window.gapSeen.frames++; if (mapView.map._animatingZoom) window.gapSeen.moving++; if (window.gapSeen.frames < 90) requestAnimationFrame(tick); }; tick(); });
  await page.mouse.wheel({ deltaY: -240 }); await wait(1800);
  const gap = await page.evaluate(() => window.gapSeen);
  console.log(`While zooming: ${JSON.stringify(gap)}`);
  if (!gap.moving || gap.worst > 12) errors.push(`a line leaves its name while zooming: ${JSON.stringify(gap)}`);
  const before = await page.evaluate(() => mapView.callouts.map(m => m.getElement().querySelector('.ex').style.transform));
  await page.mouse.down(); await page.mouse.move(mid[0] + 25, mid[1] + 12, { steps: 5 }); await page.mouse.up(); await wait(700);
  const r = await look(page);
  console.log(`After a drag: ${JSON.stringify(r)}; ${await page.evaluate(b => mapView.callouts.filter((m, i) => m.getElement().querySelector('.ex').style.transform !== b[i]).length, before)} names moved on the map`);
  for (const x of [...r.over, ...r.noLine]) errors.push(`after a drag: ${x}`);
  await page.evaluate(() => mapView.map.setZoom(mapView.map.getMinZoom(), { animate: false })); await wait(500);
  const name = await page.evaluateHandle(() => mapView.callouts.find(m => !m.getElement().classList.contains('ex-hid') && /ZB-014/.test(m.getElement().innerText)).getElement().querySelector('.ex'));
  await name.hover(); await wait(300);
  const hot = await page.evaluate(() => mapView.callouts.filter(m => m.getElement().classList.contains('ex-hot') && m.tfLine.getElement().classList.contains('ex-hot') && parseFloat(getComputedStyle(m.tfLine.getElement().querySelector('path:not(.under)')).strokeWidth) >= 3).map(m => m.getElement().innerText.split('\n')[0]));
  if (hot.join() !== 'ZB-014') errors.push(`pointing at ZB-014's name lights up: ${hot.join() || 'nothing'}`);
  await name.click(); await wait(600);
  const pop = await page.evaluate(() => document.querySelector('.leaflet-popup-content')?.innerText.replace(/\s+/g, ' ') || '');
  console.log(`ZB-014 on a click: ${pop}`);
  if (!/ZB-014.*key/i.test(pop)) errors.push(`clicking ZB-014's name opens: ${pop || 'nothing'}`);
  await page.evaluate(() => mapView.map.closePopup()); await wait(300);
  if (await page.evaluate(() => document.querySelectorAll('#map .ex-hot').length) > 2) errors.push('a line stays lit after the popup closes');
  // Unticking a kind takes its names, signs and lines away.
  await page.evaluate(() => { for (const k of ['pmc', 'scav', 'transits']) { $(`#layer-${k}`).checked = false; } drawOverlays(); }); await wait(300);
  const left = await page.evaluate(() => document.querySelectorAll('#map .ex, #map .ex-dot, #map .ex-line').length);
  if (left) errors.push(`${left} parts of extracts stay with every box off`);
  for (const b of browsers) if (b.connected) await b.close();
  if (errors.length) { console.log('FAIL extract names off the map:\n' + errors.join('\n')); process.exit(1); }
  console.log('ok   extract names off the map in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
