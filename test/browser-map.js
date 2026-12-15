'use strict';
// Runs in CI with real Chrome and live tarkov.dev data: opens Shoreline, ticks the new map layers,
// checks bosses, cultists, locked doors (with a quest's key), switches, loot spots, PMC spawn areas and the
// floor pickers beside buildings (the Resort, and the Customs dorms in the picture style).
// Usage: node test/browser-map.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [], pictures404 = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('response', r => {
    if (r.status() < 400 || r.url().endsWith('/favicon.ico')) return;
    if (/assets\.tarkov\.dev|tile/.test(r.url())) pictures404.push(`${r.status()} ${r.url()}`); else errors.push(`${r.status()} ${r.url()}`);
  });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length > 100, { timeout: 60000 });
  await page.select('#map-select', 'shoreline');
  for (const k of ['bosses', 'doors', 'switches', 'loot', 'spawns', 'quests']) {
    if (!(await page.$eval(`#layer-${k}`, e => e.checked))) await page.click(`#layer-${k}`);
  }
  // Start a Shoreline quest that needs a key, so its door should turn gold.
  const keyQuest = await page.evaluate(async () => {
    const sh = app.maps.find(m => m.normalizedName === 'shoreline');
    const lockKeys = new Set(sh.locks.map(l => l.keyId).filter(Boolean));
    const ids = t => [...(t.neededKeys || []).flatMap(n => n.keys || []), ...(t.objectives || []).flatMap(o => (o.requiredKeys || []).flat(2))].map(k => (typeof k === 'string' ? k : k?.id));
    const t = app.tasks.find(x => ids(x).some(id => lockKeys.has(id)));
    if (!t) return null;
    await fetch('/api/progress', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: app.mode, taskId: t.id, status: 'active' }) });
    return t.name;
  });
  if (keyQuest) await page.waitForFunction(n => app.tasks.some(t => t.name === n && app.progress[t.id] === 'active'), { timeout: 15000 }, keyQuest);
  await page.evaluate(() => drawOverlays());
  await new Promise(r => setTimeout(r, 1500));
  const count = sel => page.$$eval(`#map ${sel}`, e => e.length);
  const counts = { bosses: await count('.bossgrp:not(.cult) .boss'), bossMarkers: await count('.bossgrp:not(.cult)'), doors: await count('.lk'), questDoors: await count('.lk.quest'), switches: await count('.sw'), loot: await count('.loot'), spawns: await count('.spawn') };
  const raw = await page.evaluate(() => { const sh = app.maps.find(m => m.normalizedName === 'shoreline'); return { spawnSpots: sh.pmcSpawns.length, bossEntries: sh.bosses.map(b => b.name) }; });
  console.log(`Shoreline markers: ${JSON.stringify(counts)}; PMC spawn spots ${raw.spawnSpots}; bosses listed: ${raw.bossEntries.join(', ')}; quest with a key: ${keyQuest || 'none found'}`);
  for (const k of ['bosses', 'doors', 'loot', 'spawns']) if (!counts[k]) errors.push(`no ${k} drawn on Shoreline`);
  if (counts.spawns * 2 > raw.spawnSpots) errors.push(`PMC spawns weren't merged into areas (${counts.spawns} dots for ${raw.spawnSpots} spots)`);
  if (keyQuest && !counts.questDoors) errors.push(`the door for "${keyQuest}" isn't marked`);
  const bossNames = await page.evaluate(() => [...document.querySelectorAll('#map .leaflet-marker-icon')].map(e => e.title).filter(t => /%$/.test(t)));
  console.log(`Boss markers: ${bossNames.join(' | ')}`);
  if (bossNames.some(n => /cultist/i.test(n))) errors.push('cultists show with the bosses while their box is off');
  // Cultists have their own box.
  await page.click('#layer-cultists');
  await new Promise(r => setTimeout(r, 500));
  const cult = await page.evaluate(() => [...document.querySelectorAll('#map .leaflet-marker-icon')].filter(e => e.querySelector('.bossgrp.cult')).map(e => e.title));
  console.log(`Cultist markers: ${cult.join(' | ') || 'none'}`);
  if (!cult.length) errors.push('no cultists drawn on Shoreline with their box ticked');
  await page.click('#layer-cultists');
  // Floors: one picker per building, next to it.
  await page.waitForFunction(() => mapView.svgEls, { timeout: 30000 }).catch(() => {});
  const blds = await page.evaluate(() => mapView.buildings.map(b => ({ key: b.key, whole: !!b.whole, box: b.box && [b.box.x0, b.box.z0, b.box.x1, b.box.z1].map(Math.round), floors: b.order.map(i => floorName(metaFor(app.viewMap), i)), shapes: (mapView.svgEls || []).filter(e => e.key === b.key).length })));
  console.log(`Buildings with floors (${blds.length}): ${blds.map(b => `${b.key} [${b.box}] ${b.floors.join('/')} ${b.shapes} shapes`).join(' | ')}`);
  const pickers = await page.$$eval('#map .fp', e => e.length);
  if (await page.$('#floor-select')) errors.push('the old map-wide Floor menu is still there');
  const resort = blds.find(b => !b.whole && b.box && (b.box[0] + b.box[2]) / 2 > -275 && (b.box[0] + b.box[2]) / 2 < -120 && (b.box[1] + b.box[3]) / 2 > -175 && (b.box[1] + b.box[3]) / 2 < -55 && b.floors.includes('2nd Floor'));
  console.log(`Floor pickers on the map: ${pickers}; Resort: ${resort ? resort.key : 'NOT FOUND'}`);
  if (!resort) {
    if (pictures404.some(u => /^5\d\d .*Shoreline\.svg/.test(u))) console.log("::warning::tarkov.dev couldn't send the Shoreline drawing just now, so the Resort's floors weren't checked");
    else errors.push('no floor picker for the Resort');
  } else {
    const dim = () => page.evaluate(() => ({ dim: mapView.placed.filter(x => x.m.options.opacity === OFF_FLOOR).length, all: mapView.placed.length, outside: mapView.placed.filter(x => x.m.options.opacity === OFF_FLOOR && !buildingAt(x.p)).length }));
    const ground = await dim();
    const fl = await page.evaluate(k => { const b = mapView.buildings.find(x => x.key === k); const i = b.order.find(i => floorName(metaFor(app.viewMap), i) === '2nd Floor'); const btn = [...document.querySelectorAll('#map .fp button')].find(x => x.dataset.bld === k && Number(x.dataset.fl) === i); if (!btn) return null; btn.click(); return i; }, resort.key);
    if (fl == null) errors.push("the Resort's picker has no 2nd Floor button");
    await new Promise(r => setTimeout(r, 300));
    const second = await dim();
    const shapes = await page.evaluate((k, f) => { const els = mapView.svgEls || []; const vis = e => !e.el.classList.contains('tf-hidden-layer'); return { resortShown: els.filter(e => e.key === k && e.floor === f && vis(e)).length, otherShown: els.filter(e => e.key !== k && vis(e)).length }; }, resort.key, fl);
    console.log(`Dimmed markers: ground ${ground.dim} of ${ground.all}, Resort on 2nd Floor ${second.dim} of ${second.all} (dimmed outside any building: ${second.outside}); Resort 2nd floor shapes shown ${shapes.resortShown}, other floor shapes shown ${shapes.otherShown}`);
    if (ground.dim === second.dim) errors.push("picking the Resort's 2nd floor didn't change which markers are dimmed");
    if (second.outside) errors.push("picking the Resort's floor dimmed markers outside it");
    if (!shapes.resortShown) errors.push("the Resort's 2nd floor drawing isn't shown");
    if (shapes.otherShown) errors.push('floor drawings of other buildings showed too');
  }
  // Pictures: the Resort on the 2nd floor, and the whole map with bosses.
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([[-175, -275], [-55, -120]])));
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_RESORT_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 330, y: 60, width: 1100, height: 800 } }));
  for (const k of ['doors', 'switches', 'loot']) await page.click(`#layer-${k}`);
  await page.evaluate(() => mapView.map.setZoom(2.5));
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_SHORE_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 0, y: 60, width: 1600, height: 900 } }));
  // Customs: floors come with named outlines and floor pictures in the picture style.
  await page.select('#map-select', 'customs');
  await new Promise(r => setTimeout(r, 1500));
  if (await page.$eval('#style-field', e => !e.hidden)) { await page.select('#map-style', 'tile'); await new Promise(r => setTimeout(r, 1500)); }
  const cust = await page.evaluate(() => {
    const b = mapView.buildings.find(x => (x.names || []).includes('dorms'));
    if (!b) return { names: mapView.buildings.map(x => x.key) };
    const i = b.order.find(f => f >= 0 && floorsOf(metaFor(app.viewMap))[f]?.tilePath);
    document.querySelector(`#map .fp button[data-bld="${b.key}"][data-fl="${i}"]`)?.click();
    const pane = mapView.map.getPane(`tf-floor-${mapView.buildings.indexOf(b)}`);
    return { names: mapView.buildings.map(x => x.key), pickers: document.querySelectorAll('#map .fp').length, tiles: mapView.floorTiles.length, clipped: !!pane?.style.clipPath };
  });
  console.log(`Customs buildings: ${cust.names.join(', ')}; pickers ${cust.pickers}; floor picture layers ${cust.tiles}; cut to the building: ${cust.clipped}`);
  if (cust.pickers == null) errors.push('no floor picker for the Customs dorms');
  else if (!cust.tiles || !cust.clipped) errors.push("the dorms' floor picture didn't show, or isn't cut to the dorms");
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([[100, 140], [215, 270]])));
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_DORMS_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 330, y: 60, width: 1100, height: 800 } }));
  // Every map's floor pickers: each floor should bring up its own picture (a drawing or tiles).
  const noImage = [], summary = [];
  for (const style of ['svg', 'tile']) {
    const maps = await page.evaluate(() => app.maps.map(m => m.normalizedName).filter(n => floorsOf(metaFor(n)).length));
    for (const name of maps) {
      await page.select('#map-select', name);
      if (await page.$eval('#style-field', e => e.hidden)) { if (style === 'tile') continue; } else await page.select('#map-style', style);
      await page.waitForFunction(() => { const m = metaFor(app.viewMap); const tile = !mapView.svgInner && (!m.svgPath || $('#map-style').value === 'tile'); return (!svgFloorsOf(m).size || mapView.svgEls) && (tile || mapView.svgInner); }, { timeout: 20000 }).catch(() => {});
      await new Promise(r => setTimeout(r, 400));
      if (style === 'svg') console.log(`Buildings on ${name}: ` + JSON.stringify(await page.evaluate(() => {
        const meta = metaFor(app.viewMap), ls = floorsOf(meta);
        return { dropped: mapView.droppedBuildings, buildings: mapView.buildings.map(b => {
          const marks = {};
          for (const { p } of mapView.placed) { const r = floorAt(meta, p); if (r.b === b) { const k = r.f < 0 ? 'ground' : ls[r.f].name; marks[k] = (marks[k] || 0) + 1; } }
          return { key: b.key, names: b.names, whole: !!b.whole, size: b.whole ? null : `${Math.round(b.box.x1 - b.box.x0)}x${Math.round(b.box.z1 - b.box.z0)}`, at: b.whole ? null : `${Math.round((b.box.x0 + b.box.x1) / 2)},${Math.round((b.box.z0 + b.box.z1) / 2)}`,
            floors: b.floors.map(f => `${ls[f].name}: ${(mapView.svgEls || []).filter(e => e.key === b.key && e.floor === f).length} shapes${ls[f].tilePath ? ', tiles' : ''}, ${(ls[f].extents || []).flatMap(e => e.bounds || []).filter(x => inBox({ x: (x[0][0] + x[1][0]) / 2, z: (x[0][1] + x[1][1]) / 2 }, b.box, 2)).length} outlines`), marks };
        }) };
      })));
      const res = await page.evaluate(async () => {
        const meta = metaFor(app.viewMap), out = [];
        for (const b of [...mapView.buildings]) {
          for (const f of b.order.filter(i => i >= 0)) {
            setBuildingFloor(b.key, f);
            const l = floorsOf(meta)[f];
            const svgShapes = (mapView.svgEls || []).filter(e => e.key === b.key && e.floor === f && e.el.isConnected && !e.el.classList.contains('tf-hidden-layer') && !e.el.closest('.tf-ghost')).length;
            const otherShapes = (mapView.svgEls || []).filter(e => e.key !== b.key && e.el.isConnected && !e.el.classList.contains('tf-hidden-layer')).length;
            const group = !mapView.svgEls && mapView.svgInner && [...mapView.svgInner.children].some(g => l.svgLayer && (g.id === l.svgLayer || g.dataset.keepWithGroup === l.svgLayer) && !g.classList.contains('tf-hidden-layer') && g.querySelector('path,rect,polygon,polyline'));
            const byKey = (mapView.svgEls || []).filter(e => e.floor === f).reduce((o, e) => { o[e.key] = (o[e.key] || 0) + 1; return o; }, {});
            out.push({ b: b.key, f: l.name, other: otherShapes, byKey: JSON.stringify(byKey), img: svgShapes ? `drawing (${svgShapes})` : group ? 'drawing' : mapView.floorTiles.length ? 'tiles' : '' });
          }
          setBuildingFloor(b.key, -1);
        }
        return { style: mapView.svgInner ? 'drawing' : 'pictures', out };
      });
      const missing = res.out.filter(x => !x.img);
      for (const x of res.out.filter(x => x.other)) errors.push(`${name} ${res.style}: picking ${x.f} in ${x.b} also showed ${x.other} shapes of other buildings`);
      summary.push(`${name} (${res.style}): ${res.out.length} floor picks, ${missing.length} with no picture`);
      for (const x of missing) noImage.push(`${name} ${res.style} ${x.b}: ${x.f} (shapes of this floor by building: ${x.byKey})`);
    }
  }
  // Two buildings on different floors at once: each picker changes only its own building.
  for (const name of ['customs', 'shoreline', 'streets-of-tarkov', 'reserve']) {
    for (const style of ['svg', 'tile']) {
      await page.select('#map-select', name);
      if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style);
      await page.waitForFunction(() => mapView.buildings?.length && (!mapView.svgInner || mapView.svgEls), { timeout: 30000 }).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      const r = await page.evaluate(() => {
        const keys = mapView.buildings.map(b => b.key);
        const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
        const bs = mapView.buildings.filter(b => !b.whole && b.order.some(i => i >= 0)).slice(0, 10);
        const bad = [];
        let pairs = 0;
        for (let a = 0; a < bs.length; a++) for (let c = a + 1; c < bs.length; c++) {
          const A = bs[a], B = bs[c];
          const before = new Map(mapView.floorSel);
          const fa = A.order.find(i => i >= 0), fb = B.order.filter(i => i >= 0).find(i => i !== fa) ?? B.order.find(i => i >= 0);
          setBuildingFloor(A.key, fa); setBuildingFloor(B.key, fb); pairs++;
          if (mapView.floorSel.get(A.key) !== fa) bad.push(`${B.key} moved ${A.key}`);
          const others = mapView.buildings.filter(x => x !== A && x !== B && mapView.floorSel.get(x.key) !== before.get(x.key)).map(x => x.key);
          if (others.length) bad.push(`${A.key}+${B.key} moved ${others.join(',')}`);
          const shown = (mapView.svgEls || []).filter(e => e.el.isConnected && !e.el.classList.contains('tf-hidden-layer') && !e.el.closest('.tf-ghost') && e.key !== A.key && e.key !== B.key).length;
          if (shown) bad.push(`${A.key}+${B.key} showed ${shown} shapes of other buildings`);
          setBuildingFloor(A.key, before.get(A.key)); setBuildingFloor(B.key, before.get(B.key));
        }
        return { style: mapView.svgInner ? 'drawing' : 'pictures', buildings: bs.length, pairs, dup, bad: bad.slice(0, 6) };
      });
      console.log(`Two buildings at once on ${name} (${r.style}): ${r.buildings} buildings, ${r.pairs} pairs, ${r.bad.length ? r.bad.join(' | ') : 'all independent'}`);
      if (r.dup.length) errors.push(`${name}: buildings sharing a key: ${r.dup.join(', ')}`);
      if (r.bad.length) errors.push(`${name} ${r.style}: ${r.bad.join(' | ')}`);
      if (style === 'svg' && !(await page.$eval('#style-field', e => !e.hidden))) break;
    }
  }
  console.log(`Floor pictures: ${summary.join(' | ')}`);
  console.log(`Floors with no picture of their own: ${noImage.join(' | ') || 'none'}`);
  // Valuable loose loot on Shoreline: markers with item names on hover.
  await page.select('#map-select', 'shoreline');
  if (!(await page.$eval('#layer-valuables', e => e.checked))) await page.click('#layer-valuables');
  await page.waitForFunction(() => document.querySelectorAll('#map .val').length > 0, { timeout: 60000 }).catch(() => {});
  const vals = await page.evaluate(() => {
    const got = [...valuablesCache.values()].find(v => v && v.spots && v.map === 'shoreline');
    const m = []; mapView.layers.valuables?.eachLayer(x => m.push(x));
    return { markers: document.querySelectorAll('#map .val').length, allSpots: got?.allSpots, spots: got?.spots.length, hover: m[0]?.getTooltip()?.getContent(), hi: document.querySelectorAll('#map .val.hi').length };
  });
  console.log(`Valuable loot on Shoreline: ${JSON.stringify(vals)}`);
  if (!vals.markers || !vals.hover) errors.push('no valuable loot markers on Shoreline');
  for (const min of ['250000', '25000']) {
    await page.select('#valuables-min', min);
    await new Promise(r => setTimeout(r, 2500));
    console.log(`Valuable loot over ${min}: ${await page.$$eval('#map .val', e => e.length)} markers`);
  }
  await page.select('#valuables-min', '50000');
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_VALUABLES_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  await page.click('#layer-valuables');
  // Customs with its floor pickers, as Bryan sees it.
  await page.select('#map-select', 'customs');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_CUSTOMS_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  console.log('Customs drawing groups: ' + await page.evaluate(() => [...(mapView.svgInner?.querySelectorAll(':scope > g[id], :scope > g > g[id]') || [])].map(g => `${g.id}(${g.querySelectorAll('path,rect,polygon,polyline').length})`).join(', ')));
  console.log('Customs layers: ' + await page.evaluate(() => JSON.stringify(floorsOf(metaFor('customs')).map(l => ({ name: l.name, svg: l.svgLayer, tile: l.tilePath?.slice(-60) })))));
  // No Ground Zero tutorial in the map list.
  const list = await page.$$eval('#map-select option', o => o.map(x => x.value));
  if (list.some(v => /tutorial/.test(v))) errors.push('the Ground Zero tutorial is still in the map list');
  console.log(`Map list: ${list.join(', ')}`);
  // Interchange's big stores.
  await page.select('#map-select', 'interchange');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1000));
  const stores = await page.$$eval('#map .store-name', e => e.map(x => x.textContent));
  console.log(`Interchange stores: ${stores.join(', ')}`);
  if (stores.length !== 3) errors.push(`Interchange shows ${stores.length} store names, not 3`);
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([-330, -240], [230, 140])));
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_STORES_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  // Lab grids for checking hand-drawn shapes against the map.
  const gridOn = (x0, x1, z0, z1, step, lab) => page.evaluate((x0, x1, z0, z1, step, lab) => {
    if (window._grid) window._grid.remove();
    const g = window._grid = L.layerGroup().addTo(mapView.map);
    for (let x = x0; x <= x1; x += step) L.polyline([[z0, x], [z1, x]], { color: x % lab === 0 ? '#ff0' : '#0ff', weight: x % lab === 0 ? 1.4 : 0.5, opacity: 0.85, interactive: false }).addTo(g);
    for (let z = z0; z <= z1; z += step) L.polyline([[z, x0], [z, x1]], { color: z % lab === 0 ? '#ff0' : '#0ff', weight: z % lab === 0 ? 1.4 : 0.5, opacity: 0.85, interactive: false }).addTo(g);
    for (let x = Math.ceil(x0 / lab) * lab; x <= x1; x += lab) for (let z = Math.ceil(z0 / lab) * lab; z <= z1; z += lab) L.marker([z, x], { icon: L.divIcon({ className: '', html: `<span style="color:#ff0;font:bold 10px sans-serif;text-shadow:0 0 2px #000,0 0 2px #000">${x},${z}</span>` }), interactive: false }).addTo(g);
  }, x0, x1, z0, z1, step, lab);
  const snap = async (label, z0, x0, z1, x1) => {
    await page.evaluate((z0, x0, z1, x1) => mapView.map.fitBounds(L.latLngBounds([z0, x0], [z1, x1])), z0, x0, z1, x1);
    await new Promise(r => setTimeout(r, 2500));
    console.log(`MAP_${label}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  };
  // Woods: the bunker placed by hand.
  await page.select('#map-select', 'woods');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 800));
  const places = await page.$$eval('#map .place-name', e => e.map(x => x.textContent));
  if (!places.includes('Bunker')) errors.push('Woods shows no Bunker');
  await snap('WOODSBUNKER', -460, -340, -370, -210);
  // Customs: the oilrig & panda building's hand-drawn floors in the Drawing style.
  await page.select('#map-select', 'customs');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  const orb = await page.evaluate(() => { const b = mapView.buildings.find(x => x.names?.includes('oilrig & panda')); return b && { key: b.key, order: b.order, floors: floorsOf(metaFor('customs')).map(l => l.name) }; });
  if (!orb) errors.push('Customs has no oilrig & panda building');
  else {
    for (const f of [-1, ...orb.order.filter(f => f >= 0)]) {
      await page.evaluate((k, f) => setBuildingFloor(k, f), orb.key, f);
      await new Promise(r => setTimeout(r, 300));
      const parts = await page.evaluate(() => mapView.handLayer ? mapView.handLayer.getLayers().length : 0);
      const n = f < 0 ? 'G' : orb.floors[f].replace(/\D/g, '') || f;
      console.log(`Oilrig hand floor ${n}: ${parts} shapes`);
      if (!parts) errors.push(`the oilrig & panda building has no hand drawing on floor ${n}`);
    }
  }
  // Factory: no Gate 2 extract, and a look at the east side under a grid.
  await page.select('#map-select', 'factory');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  const fx = await page.evaluate(() => (apiMapFor('factory').extracts || []).map(e => `${e.name} [${e.faction}] @${Math.round(e.position?.x)},${Math.round(e.position?.z)}`));
  console.log('Factory extracts: ' + JSON.stringify(fx));
  const fxShown = await page.$$eval('#map .ex', e => e.map(x => x.textContent));
  console.log('Factory extracts shown: ' + JSON.stringify(fxShown));
  if (fxShown.some(t => /^gate 2$/i.test(t))) errors.push('Factory still shows Gate 2 as an extract');
  const g2 = await page.evaluate(() => (apiMapFor('factory').extracts || []).find(e => /gate 2/i.test(e.name))?.position || null);
  console.log('Factory Gate 2 at: ' + JSON.stringify(g2));
  await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_FACTORYALL_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  if (g2) {
    const gx = Math.round(g2.x / 10) * 10, gz = Math.round(g2.z / 10) * 10;
    await snap('FG2_svg', gz - 35, gx - 35, gz + 35, gx + 35);
    await page.evaluate(() => window._grid?.remove());
  }
  // Lab: Customs dorms under a grid, on every floor, in both styles.
  await page.select('#map-select', 'customs');
  for (const style of ['svg', 'tile']) {
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style);
    await page.waitForFunction(() => mapView.svgEls || mapView.ghostSvg, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1500));
    const dorms = await page.evaluate(() => mapView.buildings.filter(b => b.names.some(n => /dorm/i.test(n))).map(b => ({ key: b.key, names: b.names, box: b.box, order: b.order, floors: floorsOf(metaFor('customs')).map(l => l.name) })));
    console.log(`Dorms ${style}: ${JSON.stringify(dorms)}`);
    for (const d of dorms) {
      const { x0, x1, z0, z1 } = d.box;
      const X0 = Math.floor(x0 / 10) * 10 - 10, X1 = Math.ceil(x1 / 10) * 10 + 10, Z0 = Math.floor(z0 / 10) * 10 - 10, Z1 = Math.ceil(z1 / 10) * 10 + 10;
      for (const f of [-1, ...d.order.filter(f => f >= 0)]) {
        await page.evaluate((k, f) => setBuildingFloor(k, f), d.key, f);
        await gridOn(X0, X1, Z0, Z1, 2, 10);
        const n = f < 0 ? 'G' : d.floors[f].replace(/\D/g, '') || f;
        const tag = d.names.join('_').replace(/[^a-z0-9]+/gi, '').slice(0, 12);
        await snap(`DORM_${tag}_${style}_${n}`, Z0, X0, Z1, X1);
      }
    }
    await page.evaluate(() => window._grid?.remove());
  }
  // Lab: how Interchange's drawing paints escalators.
  await page.select('#map-select', 'interchange');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  console.log('Interchange fills: ' + await page.evaluate(() => {
    const c = {};
    for (const e of mapView.svgInner.querySelectorAll('path,rect,polygon,polyline,circle,ellipse,use')) {
      const f = (e.getAttribute('fill') || e.style.fill || getComputedStyle(e).fill || '') + '|' + (e.closest('g[id]')?.id || '');
      (c[f] = c[f] || { n: 0, ex: e.outerHTML.slice(0, 160) }).n++;
    }
    return JSON.stringify(Object.entries(c).sort((a, b) => b[1].n - a[1].n).slice(0, 40));
  }));
  console.log('Interchange defs: ' + await page.evaluate(() => [...(mapView.svgInner.ownerSVGElement || mapView.svgInner).querySelectorAll('defs > *')].map(d => `${d.nodeName}#${d.id}`).join(', ').slice(0, 2000)));
  await snap('ICESC', -120, -110, -40, -10);
  await page.evaluate(() => { const b = mapView.buildings.find(b => b.whole) || mapView.buildings[0]; if (b) setBuildingFloor(b.key, b.order.find(f => f >= 0)); });
  await snap('ICESC2', -120, -110, -40, -10);
  // Clicking a quest switches its building to the quest's floor.
  await page.select('#map-select', 'shoreline');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 800));
  const qf = await page.evaluate(() => {
    const meta = metaFor(app.viewMap);
    for (const [id, ms] of Object.entries(mapView.markersByTask)) {
      for (const m of ms) {
        const p = mapView.placed.find(x => x.m === m)?.p;
        const { b, f } = floorAt(meta, p);
        if (!b || f === mapView.floorSel.get(b.key)) continue;
        const el = document.querySelector(`#map-quests .mq[data-task="${id}"]`) || document.querySelector(`.mq[data-task="${id}"]`);
        if (!el) continue;
        const first = ms.map(x => floorAt(meta, mapView.placed.find(y => y.m === x)?.p)).find(r => r.b === b);
        el.click();
        return { task: id, building: b.key, want: floorName(meta, first.f), got: floorName(meta, mapView.floorSel.get(b.key)) };
      }
    }
    return null;
  });
  console.log(`Quest click floor: ${JSON.stringify(qf)}`);
  if (qf && qf.want !== qf.got) errors.push(`clicking a quest left ${qf.building} on ${qf.got}, not ${qf.want}`);
  await new Promise(r => setTimeout(r, 2500));
  console.log('MAP_QUESTFLOOR_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  // Factory's tunnels, as Bryan saw them.
  await page.select('#map-select', 'factory');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  const tun = await page.evaluate(() => { const meta = metaFor(app.viewMap); const b = mapView.buildings[0]; const f = b?.order.find(i => i >= 0 && /tunnel/i.test(floorsOf(meta)[i].name)); if (f == null) return null; setBuildingFloor(b.key, f); mapView.map.fitBounds(toBounds(meta.bounds)); return { b: b.key, veils: mapView.svgInner?.querySelectorAll('#tf-veils rect').length }; });
  console.log(`Factory tunnels: ${JSON.stringify(tun)}`);
  console.log('Factory drawing: ' + JSON.stringify(await page.evaluate(() => {
    const meta = metaFor(app.viewMap), inner = mapView.svgInner;
    if (!inner) return null;
    const vis = e => { const r = e.getBoundingClientRect(); return `${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}${e.classList.contains('tf-hidden-layer') ? ' hidden' : ''}`; };
    return {
      inner: inner.nodeName, viewBox: inner.getAttribute('viewBox'), groundLayer: meta.svgLayer,
      floors: floorsOf(meta).map(l => ({ name: l.name, svg: l.svgLayer, ext: (l.extents || []).length, tile: !!l.tilePath })),
      buildings: mapView.buildings.map(b => ({ key: b.key, whole: !!b.whole, box: b.box, floors: b.floors, sel: mapView.floorSel.get(b.key), svgBox: b.svgBox })),
      groups: [...inner.children].map(g => `${g.nodeName}#${g.id || ''} ${vis(g)}`),
      veil: [...inner.querySelectorAll('#tf-veils rect')].map(r => [...r.attributes].map(a => `${a.name}=${a.value}`).join(' ') + ' screen ' + vis(r)),
      els: Object.entries((mapView.svgEls || []).reduce((o, e) => { const k = `${e.floor}/${e.key}/${e.el.classList.contains('tf-hidden-layer') ? 'off' : 'on'}`; o[k] = (o[k] || 0) + 1; return o; }, {})),
    };
  })));
  if (!tun) errors.push('no Tunnels button on Factory');
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_TUNNELS_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  if (pictures404.length) console.log(`Missing pictures (${pictures404.length}): ${pictures404.slice(0, 5).join(' | ')}`);
  await browser.close();
  if (errors.length) { console.log(`FAIL ${errors.join(' | ')}`); process.exit(1); }
  console.log('Map layers OK');
})().catch(e => { console.error(e); process.exit(1); });
