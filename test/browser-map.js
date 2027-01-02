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
  // The user, Dec 18: Drawing is the default map style, listed first; the tarkov.dev map is checked at the end.
  const firstStyle = await page.evaluate(() => ({ value: $('#map-style').value, first: $('#map-style').options[0].value }));
  if (firstStyle.value !== 'svg' || firstStyle.first !== 'svg') errors.push(`Drawing isn't the default map style on a fresh start: ${JSON.stringify(firstStyle)}`);
  // An old remembered tarkov.dev pick turns into Drawing once after the update.
  const switched = await page.evaluate(async () => {
    localStorage.setItem('tf-map-style', 'plain'); localStorage.removeItem('tf-map-style-drawing-default');
    return true;
  });
  if (switched) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length > 100, { timeout: 60000 });
    const after = await page.evaluate(() => ({ value: $('#map-style').value, saved: localStorage.getItem('tf-map-style') }));
    if (after.value !== 'svg' || after.saved !== 'svg') errors.push(`an old tarkov.dev pick wasn't switched to Drawing: ${JSON.stringify(after)}`);
    // After that once, his own pick is kept.
    await page.evaluate(() => localStorage.setItem('tf-map-style', 'plain'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length && app.tasks.length > 100, { timeout: 60000 });
    const kept = await page.evaluate(() => $('#map-style').value);
    if (kept !== 'plain') errors.push(`a tarkov.dev pick made after the switch wasn't remembered: ${kept}`);
  }
  await page.select('#map-style', 'svg');
  await page.select('#map-select', 'shoreline');
  for (const k of ['bosses', 'doors', 'switches', 'safes', 'caches', 'jackets', 'cabinets', 'spawns', 'quests']) {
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
  // The user, Dec 18: Reserve listed quests he didn't have. "Could take" is off unless he ticks it, and the guess
  // skips quests that need a trader loyalty level the app hasn't seen.
  const guess = await page.evaluate(() => {
    const names = ['Documents', 'Disease History', 'Safe Corridor', 'Reserve Expert', 'Pest Control', 'Special Comms'];
    const seen = loyaltySeen();
    return { boxOn: $('#layer-available').checked, quests: names.map(n => app.tasks.find(t => t.name === n)).filter(Boolean).map(t => `${t.name}: level ${t.minPlayerLevel || 0}, ${(t.taskRequirements || []).length} earlier, trader ${(t.traderRequirements || []).map(r => `${r.trader} ${r.type} ${r.value}`).join('+') || 'none'}, could take ${isAvailable(t, seen)}`) };
  });
  console.log(`Could-take box on at start: ${guess.boxOn}; ${guess.quests.join(' | ')}`);
  if (guess.boxOn) errors.push('"quests I could pick up" is ticked on a fresh start');
  const count = sel => page.$$eval(`#map ${sel}`, e => e.length);
  const counts = { bosses: await count('.bossgrp:not(.cult) .boss'), bossMarkers: await count('.bossgrp:not(.cult)'), doors: await count('.lkd'), questDoors: await count('.lk.quest'), switches: await count('.sw'), safes: await count('.loot.safe'), caches: await count('.loot.cache'), jackets: await count('.loot.jacket'), cabinets: await count('.loot.cabinet'), spawns: await count('.spawn') };
  const raw = await page.evaluate(() => { const sh = app.maps.find(m => m.normalizedName === 'shoreline'); return { spawnSpots: sh.pmcSpawns.length, bossEntries: sh.bosses.map(b => b.name) }; });
  console.log(`Shoreline markers: ${JSON.stringify(counts)}; PMC spawn spots ${raw.spawnSpots}; bosses listed: ${raw.bossEntries.join(', ')}; quest with a key: ${keyQuest || 'none found'}`);
  for (const k of ['bosses', 'doors', 'safes', 'caches', 'jackets', 'cabinets', 'spawns']) if (!counts[k]) errors.push(`no ${k} drawn on Shoreline`);
  if (counts.spawns * 2 > raw.spawnSpots) errors.push(`PMC spawns weren't merged into areas (${counts.spawns} dots for ${raw.spawnSpots} spots)`);
  // PMC spawns are a red X on a real spawn spot, and the box's label shows it.
  const xs = await page.evaluate(() => {
    const sh = app.maps.find(m => m.normalizedName === 'shoreline'), g = mapView.layers.spawns.getLayers().map(m => m.getLatLng());
    const el = document.querySelector('#map .spawn path + path');
    return { off: g.filter(p => !sh.pmcSpawns.some(s => Math.abs(s.position.z - p.lat) < 0.01 && Math.abs(s.position.x - p.lng) < 0.01)).length, color: el && getComputedStyle(el).stroke, label: !!document.querySelector('#layer-spawns').closest('label').querySelector('.spawn') };
  });
  console.log(`PMC spawn X: ${JSON.stringify(xs)}`);
  if (xs.off || xs.color !== 'rgb(255, 59, 59)' || !xs.label) errors.push('PMC spawns are not a red X on a real spawn spot');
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
  for (const k of ['doors', 'switches', 'safes', 'caches', 'jackets', 'cabinets']) await page.click(`#layer-${k}`);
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
            floors: b.floors.map(f => `${ls[f].name}: ${(mapView.svgEls || []).filter(e => e.key === b.key && e.floor === f).length} shapes${ls[f].tilePath ? ', tiles' : ''}, ${(ls[f].extents || []).flatMap(e => e.bounds || []).filter(x => b.whole || inBox({ x: (x[0][0] + x[1][0]) / 2, z: (x[0][1] + x[1][1]) / 2 }, b.box, 2)).length} outlines`), marks };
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
  // Battle pass documents (the user, Dec 18): Customs has Financial and Project documents; the picker filters.
  await page.select('#map-select', 'customs');
  if (!(await page.$eval('#layer-bpdocs', e => e.checked))) await page.click('#layer-bpdocs');
  // The running pass is picked first; season 1's has the known spots.
  await page.waitForFunction(() => document.querySelector('#bpdocs-type option[value="s1"]'), { timeout: 60000 }).catch(() => {});
  const first = await page.evaluate(() => ({ pick: document.querySelector('#bpdocs-type').value, note: document.querySelector('#bpdocs-note').textContent }));
  console.log(`Battle pass documents, picked first: ${JSON.stringify(first)}`);
  if (first.pick === 's1' || !/^s\d/.test(first.pick)) errors.push(`documents: ${first.pick} picked first, not the running pass`);
  await page.select('#bpdocs-type', 's1');
  await page.waitForFunction(() => document.querySelectorAll('#map .bpdoc').length > 0, { timeout: 60000 }).catch(() => {});
  const docs = await page.evaluate(() => ({
    markers: document.querySelectorAll('#map .bpdoc').length,
    types: [...document.querySelectorAll('#bpdocs-type option')].map(o => o.textContent),
  }));
  console.log(`Battle pass documents on Customs: ${JSON.stringify(docs)}`);
  if (!docs.markers) errors.push('no battle pass document markers on Customs');
  const fin = await page.$$eval('#bpdocs-type option', o => o.find(x => /^Financial/.test(x.textContent) && /Season 1/.test(x.parentElement.label))?.value);
  if (fin) {
    await page.select('#bpdocs-type', fin);
    await new Promise(r => setTimeout(r, 1000));
    const one = await page.$$eval('#map .bpdoc', e => e.length);
    console.log(`Financial documents only: ${one} markers`);
    if (!one || one > docs.markers) errors.push(`picker: Financial only gave ${one} of ${docs.markers}`);
    await page.select('#bpdocs-type', 's1');
  } else errors.push('no Financial documents in the battle pass picker on Customs');
  const boxLine = await page.$eval('#layer-bpdocs', e => { const l = e.closest('label'); return l.getBoundingClientRect().height < 26; });
  if (!boxLine) errors.push('battle pass documents label wraps');
  console.log('MAP_BPDOCS_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  await page.click('#layer-bpdocs');
  // Labyrinth puzzles (the user, Dec 18): keys, torch, handwheel, chamber doors and switches; the box shows only there.
  const hiddenElsewhere = await page.$eval('#puzzles-row', e => e.hidden);
  if (!hiddenElsewhere) errors.push('Labyrinth puzzles box shows on Customs');
  await page.select('#map-select', 'the-labyrinth');
  await page.waitForFunction(() => document.querySelectorAll('#map .puz').length > 0, { timeout: 60000 }).catch(() => {});
  const puz = await page.evaluate(() => {
    const kinds = {};
    for (const e of document.querySelectorAll('#map .puz')) { const k = [...e.classList].find(c => c.startsWith('puz-')); kinds[k] = (kinds[k] || 0) + 1; }
    return { shown: !document.querySelector('#puzzles-row').hidden, kinds };
  });
  console.log(`Labyrinth puzzles: ${JSON.stringify(puz)}`);
  if (!puz.shown) errors.push('Labyrinth puzzles box hidden on the Labyrinth');
  for (const k of ['puz-key', 'puz-door', 'puz-switch', 'puz-torch', 'puz-wheel']) if (!puz.kinds[k]) errors.push(`no ${k} markers on the Labyrinth`);
  await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
  await new Promise(r => setTimeout(r, 1500));
  console.log('MAP_PUZZLES_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  // Labs: sectors, room names and stair destinations on the drawn floors.
  await page.select('#map-select', 'the-lab');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => document.querySelectorAll('#map .room-name').length > 0, { timeout: 60000 }).catch(() => {});
  const labDraw = await page.evaluate(() => ({ names: document.querySelectorAll('#map .room-name').length, tags: document.querySelectorAll('#map .stair-to').length, legend: !!document.querySelector('.sector-legend') }));
  console.log(`Labs drawing: ${JSON.stringify(labDraw)}`);
  if (!labDraw.names || !labDraw.tags || !labDraw.legend) errors.push('Labs room names, stair tags or sector key missing');
  // Customs with its floor pickers, as the user sees it.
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
  // Lab: how Interchange's drawing paints escalators.
  await page.select('#map-select', 'interchange');
  if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  // Interchange floors carry the names players use: Parking, 1F, 2F.
  const icLabels = await page.$$eval('#map .fp button', e => e.map(x => x.textContent));
  console.log(`Interchange floor buttons: ${icLabels.join(' ')}`);
  if (!icLabels.includes('P') || icLabels.includes('3F')) errors.push(`Interchange floor buttons read ${icLabels.join(' ')}`);
  const ramps = await page.evaluate(() => [...mapView.svgInner.querySelectorAll('stop')].filter(s => /242, 212, 59|f2d43b/i.test(s.style.stopColor)).length);
  console.log(`Interchange ramp colours changed: ${ramps}`);
  if (!ramps) errors.push('Interchange escalators were not painted the stair yellow');
  await snap('ICESC', -330, -240, 230, 140);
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
  // A new screenshot position switches the building he's in to his floor (the user, Dec 18).
  for (const name of ['shoreline', 'customs', 'reserve', 'interchange', 'the-lab', 'factory']) {
    await page.select('#map-select', name);
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => { const m = metaFor(app.viewMap); return !freeSvgFloorsOf(m).size || mapView.svgEls; }, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 600));
    const ff = await page.evaluate(() => {
      const meta = metaFor(app.viewMap), ls = floorsOf(meta);
      const out = { tries: 0, right: 0, wrong: [], sky: null, ground: 0, groundRight: 0, ug: null };
      const reset = () => { mapView.buildings.forEach(b => mapView.floorSel.set(b.key, b.order.includes(-1) ? -1 : b.order[0])); applyFloorDrawing(); };
      const go = p => { mapView.followPending = { ...p, map: app.viewMap }; followMyFloor(); };
      for (const b of mapView.buildings) {
        for (const f of b.order.filter(i => i >= 0)) {
          for (const e of ls[f].extents || []) {
            const h = e.height || [];
            if (!Number.isFinite(h[0]) || !Number.isFinite(h[1])) continue;
            let r = e.bounds?.length ? rectOf(e.bounds[0]) : b.box;
            if (!b.whole && b.box) {
              const hit = (e.bounds || []).map(rectOf).find(q => boxesNear(q, b.box, 0)) || (e.bounds?.length ? null : b.box);
              if (!hit) continue;
              r = { x0: Math.max(hit.x0, b.box.x0), x1: Math.min(hit.x1, b.box.x1), z0: Math.max(hit.z0, b.box.z0), z1: Math.min(hit.z1, b.box.z1) };
            }
            if (!r) continue;
            const p = { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, y: (h[0] + h[1]) / 2 };
            reset(); go(p);
            out.tries++;
            if (mapView.floorSel.get(b.key) === f) out.right++;
            else if (out.wrong.length < 6) out.wrong.push(`${b.key} ${floorShort(meta, f, b)} -> ${floorShort(meta, mapView.floorSel.get(b.key), b)} (counted in ${floorAt(meta, p).b?.key})`);
            break;
          }
        }
        // Ground level: just below the building's lowest floor above ground.
        const above = b.floors.filter(i => !BELOW.test(ls[i].name)).flatMap(i => (ls[i].extents || []).map(e => (e.height || [])[0])).filter(Number.isFinite);
        if (!b.whole && b.box && above.length && b.order.includes(-1)) {
          const p = { x: (b.box.x0 + b.box.x1) / 2, z: (b.box.z0 + b.box.z1) / 2, y: Math.min(...above) - 1 };
          if (floorOf(meta, p) < 0) { reset(); mapView.floorSel.set(b.key, b.order.find(i => i >= 0)); go(p); out.ground++; if (mapView.floorSel.get(b.key) === -1) out.groundRight++; }
        }
      }
      // Above a building's top floor (on the roof) fits no floor: nothing changes. Only where the data
      // gives the top floor a ceiling; some top floors run up without limit.
      const tops = b => b.floors.flatMap(i => (ls[i].extents || []).map(e => (e.height || [0, Infinity])[1]));
      const b0 = mapView.buildings.find(b => !b.whole && b.box && tops(b).length && tops(b).every(Number.isFinite));
      if (b0) {
        reset(); const before = JSON.stringify([...mapView.floorSel]);
        const p = { x: (b0.box.x0 + b0.box.x1) / 2, z: (b0.box.z0 + b0.box.z1) / 2, y: Math.max(...tops(b0)) + 3 };
        if (floorOf(meta, p) < 0) { go(p); out.sky = before === JSON.stringify([...mapView.floorSel]); }
      }
      // Reserve: going under turns the Underground view on, coming up in the open turns it off.
      const ugB = mapView.buildings.find(x => x.whole && x.names?.includes('Underground'));
      if (ugB) {
        const fb = ugB.order.find(i => i >= 0), e = (ls[fb].extents || []).find(x => Number.isFinite((x.height || [])[0]) && x.bounds?.length);
        if (e) {
          reset();
          const r = rectOf(e.bounds[0]);
          go({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, y: (e.height[0] + e.height[1]) / 2 });
          const on = !!undergroundView();
          const mb = rectOf(meta.bounds);
          // An open spot: the map's middle, at a height under no building's floors.
          go({ x: (mb.x0 + mb.x1) / 2 + 3, z: (mb.z0 + mb.z1) / 2 + 3, y: e.height[1] + 0.5 });
          out.ug = { on, offAfter: !undergroundView() };
        }
      }
      reset();
      return out;
    });
    console.log(`Floor from screenshot height on ${name}: right ${ff.right}/${ff.tries}, ground ${ff.groundRight}/${ff.ground}, sky leaves floors alone ${ff.sky}${ff.ug ? `, Reserve underground on ${ff.ug.on} off ${ff.ug.offAfter}` : ''}${ff.wrong.length ? `; e.g. ${ff.wrong.join('; ')}` : ''}`);
    if (ff.tries && ff.right < ff.tries * 0.7) errors.push(`${name}: screenshot height picked the right floor ${ff.right}/${ff.tries}`);
    if (ff.ground && ff.groundRight < ff.ground * 0.7) errors.push(`${name}: screenshot at ground level picked ground ${ff.groundRight}/${ff.ground}`);
    if (ff.sky === false) errors.push(`${name}: a height that fits no floor still switched a floor`);
    if (ff.ug && !ff.ug.on) errors.push('Reserve: a screenshot in a bunker did not turn the Underground view on');
  }

  // Drawn floors everywhere in the Drawing style: no floor pictures on Customs or Reserve.
  for (const name of ['customs', 'reserve']) {
    await page.select('#map-select', name);
    await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1200));
    const res = await page.evaluate(() => {
      const out = { floors: 0, pictured: [], drawn: 0 };
      const ls = floorsOf(metaFor(app.viewMap));
      for (const b of mapView.buildings) {
        for (const f of b.order.filter(i => i >= 0)) {
          setBuildingFloor(b.key, f); out.floors++;
          if (mapView.floorTiles.length) out.pictured.push(`${b.key} ${ls[f].name}`);
          if (handFloorOf(b, f)) out.drawn++;
        }
        setBuildingFloor(b.key, -1);
      }
      for (const b of mapView.buildings) setBuildingFloor(b.key, -1);
      return out;
    });
    console.log(`${name}: ${res.floors} building floors, ${res.drawn} hand-drawn or traced, pictures: ${res.pictured.join(' | ') || 'none'}`);
    if (res.pictured.length) errors.push(`${name} still shows pictures for ${res.pictured.join(', ')}`);
    if (name === 'customs') {
      console.log('Customs extracts: ' + JSON.stringify(await page.evaluate(() => { const m = apiMapFor('customs'); return { extracts: (m.extracts || []).map(e => `${e.name} [${e.faction}]`), transits: (m.transits || []).map(t => t.description || t.name) }; })));
      await page.evaluate(() => { const b = mapView.buildings.find(x => x.names.includes('boiler')); const ls = floorsOf(metaFor('customs')); if (b) setBuildingFloor(b.key, b.floors.find(f => /under/i.test(ls[f].name))); });
      await snap('BOILERUG', -80, 70, -20, 140);
    } else {
      const rb = await page.evaluate(() => { const ls = floorsOf(metaFor('reserve')); return mapView.buildings.map(b => `${b.key}${b.label ? ' (labelled)' : ''}: ${b.order.map(i => floorShort(metaFor('reserve'), i)).join('/')}`); });
      console.log('Reserve buildings: ' + rb.join(' | '));
      for (const n of ['White King', 'White Bishop', 'Black Bishop', 'White Pawn', 'Black Pawn', 'White Knight', 'Black Knight', 'Dome', 'Underground']) if (!rb.some(r => r.startsWith(n + ' ') || r.startsWith(n + ':'))) errors.push(`Reserve has no ${n} picker`);
      await page.evaluate(() => { const b = mapView.buildings.find(x => x.key === 'Underground'); const ls = floorsOf(metaFor('reserve')); if (b) setBuildingFloor(b.key, b.floors.find(f => /bunker/i.test(ls[f].name))); });
      await snap('RESTUNNELS', -60, -190, 140, -10);
      await page.evaluate(() => { for (const b of mapView.buildings) setBuildingFloor(b.key, -1); for (const k of ['White King', 'White Bishop', 'Black Bishop', 'White Pawn', 'Black Pawn', 'White Knight', 'Black Knight']) { const b = mapView.buildings.find(x => x.key === k); if (b) setBuildingFloor(b.key, b.order[b.order.length > 2 ? 1 : 0]); } });
      await snap('RESCHESS', -60, -190, 110, 105);
    }
  }
  // Lab: Woods bunker loot, to fit the bunker drawing around it.
  await page.select('#map-select', 'woods');
  await new Promise(r => setTimeout(r, 1500));
  console.log('Woods bunker loot: ' + JSON.stringify(await page.evaluate(async () => {
    const m = apiMapFor('woods'), near = p => p && Math.hypot(p.x + 276, p.z + 415) < 45;
    const r = v => Math.round(v * 10) / 10;
    const v = await fetch(`/api/maps/valuables?mode=${app.mode || 'regular'}&map=woods&min=1`).then(x => x.json()).catch(() => null);
    return {
      containers: (m.loot || []).filter(c => near(c.position)).map(c => [c.name || c.kind, r(c.position.x), r(c.position.y), r(c.position.z)]),
      loose: (v?.spots || []).filter(s => near(s.position)).map(s => [r(s.position.x), r(s.position.y), r(s.position.z), s.items[0]?.shortName]),
      doors: (m.locks || []).filter(l => near(l.position)).map(l => [l.key?.name, r(l.position.x), r(l.position.z)]),
      extracts: (m.extracts || []).filter(e => near(e.position)).map(e => e.name),
    };
  })));
  await page.evaluate(() => mapView.map.fitBounds(L.latLngBounds([-450, -310], [-380, -240])));
  await new Promise(r => setTimeout(r, 2000));
  console.log('MAP_WOODSBUNKER_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  // Streets: every block its own picker (the user, Dec 15). Picture the blocks by Stylobate and Pinewood.
  await page.select('#map-select', 'streets-of-tarkov');
  await page.select('#map-style', 'svg');
  await page.waitForFunction(() => mapView.svgEls, { timeout: 20000 }).catch(() => {});
  await new Promise(r => setTimeout(r, 1500));
  const st = await page.evaluate(() => {
    const m = apiMapFor('streets-of-tarkov');
    const big = mapView.buildings.filter(b => !b.whole && (b.box.x1 - b.box.x0 > 160 || b.box.z1 - b.box.z0 > 160)).map(b => b.key);
    const at = re => (m.extracts || []).find(e => re.test(e.name))?.position;
    return { count: mapView.buildings.length, big, stylobate: at(/stylobate/i), pinewood: at(/pinewood/i) };
  });
  console.log('Streets pickers: ' + JSON.stringify(st));
  if (st.big.length) errors.push(`Streets still has pickers over 160 m wide: ${st.big.join(', ')}`);
  for (const [label, p] of [['STYLOBATE', st.stylobate], ['PINEWOOD', st.pinewood]]) {
    if (!p) continue;
    await page.evaluate(p => { const b = buildingAt(p); if (b) setBuildingFloor(b.key, b.floors.find(f => /^2nd/.test(floorsOf(metaFor(app.viewMap))[f].name)) ?? b.floors[0]); }, p);
    await snap(label, p.z - 70, p.x - 90, p.z + 70, p.x + 90);
  }
  // Night Factory is shown as Factory, with Tagilla's night chance on his marker.
  const opts = await page.$$eval('#map-select option', o => o.map(x => x.value));
  if (opts.includes('night-factory')) errors.push('Night Factory is still its own map in the list');
  if (opts.includes('the-lab-dark')) errors.push('Labs Dark is still its own map in the list');
  // Labs in the app's own drawing: flat floors, stairs and doors on each level (the user, Dec 15).
  await page.select('#map-select', 'the-lab');
  await new Promise(r => setTimeout(r, 1000));
  if (await page.$eval('#style-field', e => e.hidden)) errors.push('Labs has no Drawing style');
  else await page.select('#map-style', 'svg');
  await new Promise(r => setTimeout(r, 1500));
  const labs = await page.evaluate(() => {
    const meta = metaFor(app.viewMap), ls = floorsOf(meta);
    const out = { buildings: mapView.buildings.map(b => `${b.key}${b.whole ? ' (whole)' : ''}: ${b.order.map(i => floorShort(meta, i)).join('/')}`), floors: [] };
    const count = () => ({ layers: mapView.drawnLayer?.getLayers().length || 0, tiles: document.querySelectorAll('#map .leaflet-tile').length, stairs: document.querySelectorAll('#map .stair-ic, #map .stair-ar').length, rooms: document.querySelectorAll('#map .room-no.area').length });
    out.floors.push({ floor: 'ground', ...count() });
    return out;
  });
  console.log(`Labs: ${JSON.stringify(labs)}`);
  if (!labs.floors[0].layers || labs.floors[0].tiles) errors.push(`Labs drawing: ${JSON.stringify(labs.floors[0])}`);
  await page.evaluate(() => mapView.map.fitBounds(toBounds(metaFor(app.viewMap).bounds)));
  await new Promise(r => setTimeout(r, 1500));
  console.log('MAP_LABS1_JPG ' + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 75, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  for (const [label, want] of [['LABS2', 'second'], ['LABSTECH', 'technical']]) {
    const got = await page.evaluate(want => {
      const meta = metaFor(app.viewMap), ls = floorsOf(meta);
      const re = new RegExp(want, 'i');
      const b = mapView.buildings.find(b => b.floors.some(f => re.test(ls[f].name)));
      if (!b) return null;
      setBuildingFloor(b.key, b.floors.find(f => re.test(ls[f].name)));
      return { b: b.key, layers: mapView.drawnLayer?.getLayers().length || 0, stairs: document.querySelectorAll('#map .stair-ic, #map .stair-ar').length, rooms: document.querySelectorAll('#map .room-no.area').length };
    }, want);
    console.log(`Labs ${label}: ${JSON.stringify(got)}`);
    if (!got?.stairs) errors.push(`Labs ${label} shows no stairs`);
    await snap(label, -470, -285, -200, -85);
  }
  await snap('LABSZOOM', -400, -270, -330, -220);
  await page.evaluate(() => mapView.buildings.forEach(b => setBuildingFloor(b.key, -1)));
  await snap('LABS1ZOOM', -370, -270, -280, -190);
  if (labs.buildings.length !== 1) errors.push(`Labs should have one floor picker: ${labs.buildings.join(' | ')}`);
  // Labyrinth: drawn, with its trap chambers and alarm zone.
  await page.select('#map-select', 'the-labyrinth');
  await new Promise(r => setTimeout(r, 1000));
  if (await page.$eval('#style-field', e => e.hidden)) errors.push('Labyrinth has no Drawing style');
  else await page.select('#map-style', 'svg');
  await new Promise(r => setTimeout(r, 1500));
  const laby = await page.evaluate(() => ({ layers: mapView.drawnLayer?.getLayers().length || 0, chambers: [...document.querySelectorAll('#map .hazard-ic')].map(e => e.textContent), tiles: document.querySelectorAll('#map .leaflet-tile').length }));
  console.log(`Labyrinth: ${JSON.stringify(laby)}`);
  if (laby.chambers.length !== 5 || laby.tiles) errors.push(`Labyrinth drawing: ${JSON.stringify(laby)}`);
  await snap('LABY', -40, -55, 79, 56);
  await page.evaluate(() => showMap('night-factory'));
  await new Promise(r => setTimeout(r, 1500));
  const nf = await page.evaluate(() => ({ view: app.viewMap, popups: [...mapView.layers.bosses?.getLayers() || []].map(m => { const c = m.getPopup?.()?.getContent?.(); return String((typeof c === 'function' ? c(m) : c) || ''); }).map(h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) }));
  console.log(`Night Factory shows as: ${nf.view}; boss popups: ${JSON.stringify(nf.popups)}`);
  if (nf.view !== 'factory') errors.push(`picking Night Factory showed ${nf.view}`);
  if (!nf.popups.some(t => /night raids/.test(t))) errors.push("Factory's boss popup has no night chance");
  // Factory's tunnels, as the user saw them.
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
  // The user, Dec 18: the yellow (up) and orange (down) flights with steps and an arrow are the stair look, but every
  // flight must line up with the walls around it, never diagonal. tarkov.dev draws its stairs square to the walls,
  // so each flight's turn must match the tightest box around tarkov.dev's own shape, and nothing gold is left.
  for (const name of ['streets-of-tarkov', 'factory', 'customs', 'shoreline', 'terminal', 'interchange', 'woods', 'lighthouse']) {
    if (!(await page.evaluate(n => app.maps.some(m => m.normalizedName === n), name))) continue;
    await page.select('#map-select', name);
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.svgInner, { timeout: 20000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1500));
    const st = await page.evaluate(() => {
      const svg = mapView.svgInner;
      if (!svg) return null;
      const list = mapView.svgStairList || [];
      const off = d => { const t = Math.abs(d) % 90; return Math.min(t, 90 - t); };
      const skew = list.filter(f => !f.shape && off(f.turn - f.tight) > 3);
      const fills = [...svg.querySelectorAll('.tf-stairs polygon')].map(e => e.getAttribute('fill'));
      const gold = [...svg.querySelectorAll('path, rect, polygon, use')].filter(e => getComputedStyle(e).fill === 'rgb(255, 215, 0)' && getComputedStyle(e).display !== 'none' && e.getBBox().width > 0).length;
      const groups = [...svg.querySelectorAll('g[id]')].filter(g => /^(stairs|ladders)/i.test(g.id)).length;
      return { groups, flights: list.length, shapes: list.filter(f => f.shape).length, up: fills.filter(f => f === '#f2d43b').length, down: fills.filter(f => f === '#e0892b').length,
        other: fills.filter(f => f !== '#f2d43b' && f !== '#e0892b').length, skew: skew.length, skewed: skew.slice(0, 4), gold, steps: svg.querySelectorAll('.tf-stairs path').length,
        hidden: svg.querySelectorAll('[data-tf-old-stair]').length };
    });
    console.log(`Drawing-style stairs on ${name}: ${JSON.stringify(st)}`);
    if (!st) { errors.push(`${name}: no drawing loaded`); continue; }
    if (st.groups && !st.flights) errors.push(`${name}: tarkov.dev's stairs weren't redrawn in the stair look`);
    if (st.skew) errors.push(`${name}: ${st.skew} stair flights don't line up with their walls: ${JSON.stringify(st.skewed)}`);
    if (st.other || st.gold) errors.push(`${name}: stairs not all yellow/orange: ${JSON.stringify(st)}`);
    // A close picture of a few flights, to look at by eye.
    if (st.flights) {
      const spots = await page.evaluate(() => {
        const r = document.getElementById('map').getBoundingClientRect();
        const polys = [...mapView.svgInner.querySelectorAll('.tf-stairs polygon')].filter(e => getComputedStyle(e.closest('g')).display !== 'none' && e.getBoundingClientRect().width > 0);
        const shapes = polys.filter(e => e.hasAttribute('data-tf-shape'));
        const pick = [polys[0], polys[Math.floor(polys.length / 2)], shapes[0], shapes[Math.floor(shapes.length / 2)]].filter(Boolean);
        return pick.map(e => { const b = e.getBoundingClientRect(); return mapView.map.containerPointToLatLng([b.x + b.width / 2 - r.left, b.y + b.height / 2 - r.top]); }).map(ll => [ll.lat, ll.lng]);
      });
      for (const [i, ll] of spots.entries()) {
        await page.evaluate(ll => mapView.map.setView(ll, mapView.map.getMaxZoom() - 2.5, { animate: false }), ll);
        await new Promise(r => setTimeout(r, 1200));
        console.log(`STAIRS_${name.toUpperCase().replace(/-/g, '_')}${i}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: { x: 300, y: 60, width: 1100, height: 800 } }));
      }
    }
    if (name !== 'streets-of-tarkov') continue;
    // Pictures of Streets' buildings with a floor above the ground picked, to compare with tarkov.dev's drawing.
    const blds = await page.evaluate(() => mapView.buildings.filter(b => !b.whole && b.box && (b.order?.length || 0) > 1)
      .map(b => ({ key: b.key, box: b.box, area: (b.box.x1 - b.box.x0) * (b.box.z1 - b.box.z0), fl: b.order[1] }))
      .sort((a, b) => b.area - a.area).slice(0, 6));
    for (const [i, b] of blds.entries()) {
      await page.evaluate(b => {
        mapView.map.fitBounds(L.latLngBounds([b.box.z0 - 12, b.box.x0 - 12], [b.box.z1 + 12, b.box.x1 + 12]), { animate: false });
        [...document.querySelectorAll('button[data-bld]')].find(e => e.dataset.bld === b.key && e.dataset.fl === String(b.fl))?.click();
      }, b);
      await new Promise(r => setTimeout(r, 1800));
      console.log(`MAP_STREETS${i}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 70, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
    }
  }
  // The user, Dec 18: "just copy 1 of the maps". The tarkov.dev map style shows tarkov.dev's map untouched: no
  // drawing of the app's, its stairs and doors as drawn, its own floor pictures on Reserve's upper floors.
  for (const [name, floorName] of [['factory', null], ['reserve', '2nd Floor']]) {
    await page.select('#map-select', name);
    await page.select('#map-style', 'plain');
    await page.waitForFunction(() => !!mapView.svgInner, { timeout: 30000 });
    await new Promise(r => setTimeout(r, 1500));
    if (floorName) {
      const key = await page.evaluate(f => { const meta = metaFor(app.viewMap); const fi = floorsOf(meta).findIndex(l => l.name === f); const b = mapView.buildings.find(x => !x.whole && x.floors.includes(fi)); if (!b) return null; setBuildingFloor(b.key, fi); return b.key; }, floorName);
      if (!key) errors.push(`tarkov.dev map: no building on Reserve has a ${floorName}`);
      await new Promise(r => setTimeout(r, 2500));
    }
    const plain = await page.evaluate(() => ({
      style: $('#map-style').value, plain: mapView.plain, restyled: mapView.svgInner.querySelectorAll('.tf-stairs').length,
      hidden: mapView.svgInner.querySelectorAll('[data-tf-old-stair]').length, hand: mapView.handLayer ? mapView.handLayer.getLayers().length : 0,
      pictures: (mapView.floorTiles || []).length, pickers: document.querySelectorAll('#map .floor-picker, #map .fp').length,
    }));
    console.log(`tarkov.dev map on ${name}: ${JSON.stringify(plain)}`);
    if (plain.restyled || plain.hidden || plain.hand) errors.push(`tarkov.dev map on ${name} still has the app's drawing: ${JSON.stringify(plain)}`);
    if (floorName && !plain.pictures) errors.push(`tarkov.dev map on ${name}: the picked floor's picture isn't shown`);
    console.log(`MAP_PLAIN_${name.toUpperCase()}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: { x: 300, y: 60, width: 1300, height: 900 } }));
  }
  if (pictures404.length) console.log(`Missing pictures (${pictures404.length}): ${pictures404.slice(0, 5).join(' | ')}`);
  await browser.close();
  if (errors.length) { console.log(`FAIL ${errors.join(' | ')}`); process.exit(1); }
  console.log('Map layers OK');
})().catch(e => { console.error(e); process.exit(1); });
