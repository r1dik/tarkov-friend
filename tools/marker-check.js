'use strict';
// Checks every loot marker the map shows (safes, caches, jackets and filing cabinets; valuable loose loot; battle pass
// documents) against the Drawing style: the floor each one is put on by its height, and whether that floor's
// drawing is under it. Ground-level markers outside any drawn building floor are only counted.
// Prints "MARKERS <map> {json}" per map, "OFF <map> ..." per marker with nothing drawn under it, and
// "OFFSHOT <map> <n> <jpeg base64>" pictures of the first few, with the marker ringed.
// MARKER_LIST=1 also prints every spot (SPOTS lines).
// Usage: MARKER_MAPS=the-lab,reserve node tools/marker-check.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1400, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  const all = await page.evaluate(() => [...document.querySelectorAll('#map-select option')].map(o => o.value));
  const maps = process.env.MARKER_MAPS ? process.env.MARKER_MAPS.split(',') : all;
  const shotsLeft = Number(process.env.MARKER_SHOTS || 4);
  for (const name of maps) {
    await page.select('#map-select', name);
    await new Promise(r => setTimeout(r, 1500));
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', 'svg');
    await page.waitForFunction(() => (mapView.svgInner || !metaFor(app.viewMap).svgPath || mapView.drawnOnly) && mapView.buildings, { timeout: 30000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2500));
    // Every marker, with the building and floor its height puts it on.
    const groups = await page.evaluate(async name => {
      const meta = metaFor(app.viewMap), ls = floorsOf(meta);
      const m = app.maps.find(x => x.normalizedName === name) || {};
      const q = `mode=${encodeURIComponent(app.mode)}&map=${encodeURIComponent(name)}`;
      const [docs, vals] = await Promise.all([api(`/api/maps/bpdocs?${q}`).catch(() => ({ spots: [] })), api(`/api/maps/valuables?${q}&min=1`).catch(() => ({ spots: [] }))]);
      const names = new Map((docs.types || []).map(t => [t.id, t.shortName]));
      const pts = [
        ...(m.loot || []).map(c => ({ kind: 'container', label: c.name, p: c.position })),
        ...(vals.spots || []).map(s => ({ kind: 'loose', label: s.items[0]?.shortName || 'loot', p: s.position })),
        ...(docs.spots || []).map(s => ({ kind: 'doc', label: s.ids.map(id => names.get(id) || id).join('/'), p: s.position })),
      ].filter(x => x.p && Number.isFinite(x.p.x));
      const D = mapView.drawnOnly && window.DRAWN_MAPS?.[name];
      const out = new Map();
      for (const x of pts) {
        const { b, f } = floorAt(meta, x.p);
        // Floor boundaries: a marker within 0.3 m of one could belong to either floor.
        const edge = ls.some(l => (l.extents || []).some(e => (e.height || []).some(h => Number.isFinite(h) && Math.abs(x.p.y - h) < 0.3) && inArea(x.p, e)));
        const drawnHere = !!D || f >= 0 || (b && !!handFloorOf(b, -1));
        // A drawn map with no floor pickers (the Labyrinth) is checked as one floor.
        const key = drawnHere ? `${b?.key ?? ''}|${f}` : 'ground';
        if (!out.has(key)) out.set(key, { key: drawnHere ? b?.key ?? '' : null, f, floor: f < 0 ? 'ground' : ls[f]?.name, pts: [] });
        out.get(key).pts.push({ ...x, edge, y: x.p.y });
      }
      return [...out.values()];
    }, name);
    const counts = {};
    const bump = (kind, k) => { (counts[kind] ||= { total: 0, onFloor: 0, near: 0, off: 0, pictureOnly: 0, groundOnly: 0, nearFloorEdge: 0 })[k]++; };
    const offs = [], every = [];
    let groupShots = 0;
    for (const g of groups) {
      if (g.key == null) { for (const x of g.pts) { every.push([x, g, 'groundOnly']); bump(x.kind, 'total'); bump(x.kind, 'groundOnly'); if (x.edge) bump(x.kind, 'nearFloorEdge'); } continue; }
      const res = await page.evaluate(async g => {
        const meta = metaFor(app.viewMap);
        // Only this building on this floor; the others on their ground level.
        // Whole-map floors too: Reserve's Underground view hides every surface building while it is on.
        for (const b of mapView.buildings) if (b.key !== g.key && mapView.floorSel.get(b.key) !== -1) setBuildingFloor(b.key, -1);
        if (g.key !== '') setBuildingFloor(g.key, g.f);
        const map = mapView.map;
        const lls = g.pts.map(x => pos(x.p));
        const bld = mapView.buildings.find(b => b.key === g.key);
        const bounds = L.latLngBounds(lls);
        if (bld && !bld.whole) bounds.extend(L.latLngBounds([bld.box.z0, bld.box.x0], [bld.box.z1, bld.box.x1]));
        map.fitBounds(bounds.pad(0.1), { animate: false, maxZoom: map.getMaxZoom() });
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        // What is drawn for this floor: tarkov.dev's shapes of this building and floor, the app's own floor
        // shapes (traced and hand-drawn), and on a drawn map the floor on top (after the dark veil).
        const shapes = [];
        const geo = el => (el instanceof SVGGeometryElement ? [el] : [...el.querySelectorAll('path,rect,polygon,circle,ellipse')]);
        for (const e of mapView.svgEls || []) if (e.key === g.key && e.floor === g.f && e.el.isConnected && !e.el.classList.contains('tf-hidden-layer')) shapes.push(...geo(e.el));
        if (!mapView.svgEls && mapView.svgInner) {
          const l = floorsOf(meta)[g.f];
          for (const el of mapView.svgInner.querySelectorAll(':scope > g, :scope > g > g')) if (l?.svgLayer && el.id === l.svgLayer && !el.classList.contains('tf-hidden-layer')) shapes.push(...geo(el));
        }
        // On a building's ground level tarkov.dev's own drawing of the map counts too (Interchange's mall),
        // leaving out shapes that span most of the map (land, water), which would hold every spot.
        if (g.f < 0 && mapView.svgInner) {
          const inFloor = new Set((mapView.svgEls || []).map(e => e.el));
          const W = mapView.svgInner.getBBox?.() || { width: 1e9, height: 1e9 };
          for (const el of mapView.svgInner.querySelectorAll('path,rect,polygon,circle,ellipse')) {
            let up = el, mine = false;
            while (up && up !== mapView.svgInner) { if (inFloor.has(up)) { mine = true; break; } up = up.parentNode; }
            if (mine) continue;
            if (el.closest('.tf-hidden-layer')) continue;
            let bb; try { bb = el.getBBox(); } catch { continue; }
            if (bb.width * bb.height > 0.15 * W.width * W.height) {
              // A big shape still counts when it is about the building's own size (a mall's whole parking deck).
              if (!bld || bld.whole) continue;
              const r = el.getBoundingClientRect(), a = map.latLngToContainerPoint([bld.box.z0, bld.box.x0]), c = map.latLngToContainerPoint([bld.box.z1, bld.box.x1]);
              const bw = Math.abs(c.x - a.x), bh = Math.abs(c.y - a.y);
              if (r.width * r.height > 2 * bw * bh) continue;
            }
            shapes.push(el);
          }
        }
        mapView.handLayer?.eachLayer(l => { if (l instanceof L.Polygon && l._path && l.options.fillOpacity > 0) shapes.push(l._path); });
        if (mapView.drawnLayer) {
          let list = [];
          mapView.drawnLayer.eachLayer(l => { if (l instanceof L.Rectangle) list = []; else if (l instanceof L.Polygon && l._path && l.options.pane === 'tf-drawn') list.push(l._path); });
          shapes.push(...list);
        }
        if (!shapes.length) return { none: true };
        const rect = map.getContainer().getBoundingClientRect();
        const px = ll => { const c = map.latLngToContainerPoint(ll); return [c.x + rect.left, c.y + rect.top]; };
        // Pixels per metre, whichever way the map is turned (Labs lies on its side).
        const pa = px(L.latLng(1, 0)), pb = px(L.latLng(1, 1)), mPx = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
        const hit = (sx, sy) => shapes.some(el => { const m = el.getScreenCTM(); if (!m) return false; const p = new DOMPoint(sx, sy).matrixTransform(m.inverse()); try { return el.isPointInFill(p) || el.isPointInStroke(p); } catch { return false; } });
        const ring = r => Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6) * r * mPx, Math.sin(i * Math.PI / 6) * r * mPx]);
        return { mPx, res: g.pts.map(x => {
          const [sx, sy] = px(pos(x.p));
          if (hit(sx, sy) || ring(0.6).some(([dx, dy]) => hit(sx + dx, sy + dy))) return 'onFloor';
          if (ring(2).some(([dx, dy]) => hit(sx + dx, sy + dy))) return 'near';
          return 'off';
        }) };
      }, g);
      // A picture of each building floor that has markers off its drawing: green on the floor, red off it.
      if (!res.none && res.res.includes('off') && groupShots < Number(process.env.MARKER_GROUP_SHOTS || 12)) {
        groupShots++;
        await page.evaluate((g, r) => {
          mapView.dots?.remove();
          mapView.dots = L.layerGroup(g.pts.map((x, i) => L.circleMarker(pos(x.p), { radius: 4, color: r[i] === 'off' ? '#ff2020' : r[i] === 'near' ? '#ffb000' : '#20ff40', weight: 2, fillOpacity: 0.6 }))).addTo(mapView.map);
          document.querySelectorAll('.leaflet-marker-pane').forEach(e => { e.style.visibility = 'hidden'; });
        }, g, res.res);
        await new Promise(r => setTimeout(r, 700));
        const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
        console.log(`GROUPSHOT ${name} ${String(g.key).replace(/\s+/g, '_')}_${String(g.floor).replace(/\s+/g, '_')} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 55, clip: rect })}`);
        await page.evaluate(() => { mapView.dots?.remove(); mapView.dots = null; document.querySelectorAll('.leaflet-marker-pane').forEach(e => { e.style.visibility = ''; }); });
      }
      g.pts.forEach((x, i) => {
        every.push([x, g, res.none ? 'pictureOnly' : res.res[i]]);
        bump(x.kind, 'total');
        if (x.edge) bump(x.kind, 'nearFloorEdge');
        if (res.none) { bump(x.kind, 'pictureOnly'); return; }
        bump(x.kind, res.res[i]);
        if (res.res[i] === 'off') offs.push({ ...x, key: g.key, f: g.f, floor: g.floor });
      });
    }
    // MARKER_LIST=1: every spot with its building, floor and result (tools/shut-loot.js reads these lines).
    if (process.env.MARKER_LIST) {
      const r2 = v => Math.round(v * 100) / 100, rows = every.map(([x, g, r]) => [x.kind, x.label, r2(x.p.x), r2(x.p.y), r2(x.p.z), g.key, g.floor, r]);
      for (let i = 0; i < rows.length; i += 100) console.log(`SPOTS ${name} ${JSON.stringify(rows.slice(i, i + 100))}`);
    }
    console.log(`MARKERS ${name} ${JSON.stringify(counts)}`);
    if (process.env.MARKER_NEAR) await page.evaluate(v => { window.__near = v; }, process.env.MARKER_NEAR);
    if (process.env.MARKER_PROBE) console.log(`PROBE ${name} ${JSON.stringify(await page.evaluate(() => {
      const meta = metaFor(app.viewMap), m = app.maps.find(x => x.normalizedName === app.viewMap) || {};
      const at = p => { const { b, f } = floorAt(meta, p); return [Math.round(p.x), Math.round(p.z), Math.round(p.y * 10) / 10, b?.key || '-', f < 0 ? 'ground' : floorsOf(meta)[f]?.name]; };
      const quests = [];
      for (const t of app.tasks || []) for (const o of t.objectives || []) for (const z of o.zones || []) if (z.map?.normalizedName === app.viewMap || z.map?.id === m.id) quests.push([t.name, ...at(z.position)]);
      // MARKER_NEAR 'x0,z0,x1,z1': every loot container and loose loot spot in that box, with its floor.
      const nb = (window.__near || '').split(',').map(Number), inBox = p => nb.length === 4 && p.x >= Math.min(nb[0], nb[2]) && p.x <= Math.max(nb[0], nb[2]) && p.z >= Math.min(nb[1], nb[3]) && p.z <= Math.max(nb[1], nb[3]);
      const api = apiMapFor(app.viewMap) || {};
      const near = [...(api.loot || []).filter(c => inBox(c.position)).map(c => [c.name, ...at(c.position)]), ...(api.looseLoot || []).filter(c => inBox(c.position)).map(c => ['loose: ' + (c.items || []).slice(0, 3).map(i => i.shortName || i.name).join('/'), ...at(c.position)])];
      return { near, extracts: (m.extracts || []).map(e => [e.name, ...at(e.position)]), transits: (m.transits || []).map(e => [e.description, ...at(e.position)]), switches: (m.switches || []).map(e => [e.name, ...at(e.position)]), locks: (m.locks || []).map(e => [e.keyName, ...at(e.position)]), quests: quests.slice(0, 120) };
    }))}`);
    console.log(`LAYERS ${name} ${JSON.stringify(await page.evaluate(() => floorsOf(metaFor(app.viewMap)).map(l => ({ name: l.name, h: (l.extents || []).map(e => e.height) }))))}`);
    // Each spot with nothing under it: is it drawn on another floor of its building? Then it is on the wrong
    // floor in the app (FIX lines, with how far its height is from that floor's edge).
    for (const o of offs) {
      const alt = await page.evaluate(async o => {
        const meta = metaFor(app.viewMap), ls = floorsOf(meta);
        const b = mapView.buildings.find(x => x.key === o.key) || mapView.buildings.find(x => x.whole);
        const cands = b ? [-1, ...b.floors].filter(f => f !== o.f) : [];
        const out = [];
        for (const f of cands) {
          for (const x of mapView.buildings) if (x.key !== (b?.key) && mapView.floorSel.get(x.key) !== -1) setBuildingFloor(x.key, -1);
          if (b) setBuildingFloor(b.key, f);
          mapView.map.setView(pos(o.p), Math.min(mapView.map.getMaxZoom(), 5), { animate: false });
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const shapes = [];
          const geo = el => (el instanceof SVGGeometryElement ? [el] : [...el.querySelectorAll('path,rect,polygon,circle,ellipse')]);
          for (const e of mapView.svgEls || []) if (e.key === b?.key && e.floor === f && e.el.isConnected && !e.el.classList.contains('tf-hidden-layer')) shapes.push(...geo(e.el));
          mapView.handLayer?.eachLayer(l => { if (l instanceof L.Polygon && l._path && l.options.fillOpacity > 0) shapes.push(l._path); });
          if (mapView.drawnLayer) { let list = []; mapView.drawnLayer.eachLayer(l => { if (l instanceof L.Rectangle) list = []; else if (l instanceof L.Polygon && l._path && l.options.pane === 'tf-drawn') list.push(l._path); }); shapes.push(...list); }
          if (f < 0 && mapView.svgInner && !mapView.drawnLayer) {
            const W = mapView.svgInner.getBBox();
            for (const el of mapView.svgInner.querySelectorAll('path,rect,polygon')) { if (el.closest('.tf-hidden-layer')) continue; let bb; try { bb = el.getBBox(); } catch { continue; } if (bb.width * bb.height <= 0.15 * W.width * W.height) shapes.push(el); }
          }
          const rect = mapView.map.getContainer().getBoundingClientRect();
          const c = mapView.map.latLngToContainerPoint(pos(o.p));
          const sx = c.x + rect.left, sy = c.y + rect.top;
          const hit = shapes.some(el => { const m = el.getScreenCTM(); if (!m) return false; const q = new DOMPoint(sx, sy).matrixTransform(m.inverse()); try { return el.isPointInFill(q); } catch { return false; } });
          if (hit) {
            const hs = (f < 0 ? [] : ls[f].extents || []).flatMap(e => e.height || []).concat((ls[o.f]?.extents || []).flatMap(e => e.height || [])).filter(Number.isFinite);
            const gap = Math.min(...hs.map(h => Math.abs(o.p.y - h)));
            out.push({ f, name: f < 0 ? 'ground' : ls[f].name, gap: Math.round(gap * 100) / 100 });
          }
        }
        // The height range of the spot's own floor where it stands, and of each floor it is drawn on.
        const range = f => { if (f < 0) return null; const e = (ls[f].extents || []).find(e => inArea(o.p, e) && e.height); return e ? e.height : null; };
        return { own: range(o.f), alts: out.map(a => ({ ...a, range: range(a.f) })) };
      }, o);
      if (alt.alts.length) console.log(`FIX ${name} ${o.kind} "${o.label}" ${o.p.x.toFixed(2)} ${o.p.z.toFixed(2)} ${o.y.toFixed(2)} from ${o.floor} ${JSON.stringify(alt.own)} to ${JSON.stringify(alt.alts.map(a => [a.name, a.range]))}`);
      else console.log(`NOALT ${name} ${o.kind} "${o.label}" ${o.p.x.toFixed(2)} ${o.p.z.toFixed(2)} ${o.y.toFixed(2)} on ${o.floor}`);
    }
    for (const o of offs.slice(0, 0)) console.log(`OFF ${name} ${o.kind} "${o.label}" at ${o.p.x.toFixed(1)},${o.p.z.toFixed(1)} y ${o.y.toFixed(2)} on ${o.key} ${o.floor}${o.edge ? ' (near a floor edge)' : ''}`);
    for (const [n, o] of offs.slice(0, shotsLeft).entries()) {
      await page.evaluate(async o => {
        if (o.key !== '') setBuildingFloor(o.key, o.f);
        mapView.map.setView(pos(o.p), Math.min(mapView.map.getMaxZoom(), 4), { animate: false });
        mapView.ring?.remove();
        mapView.ring = L.circleMarker(pos(o.p), { radius: 14, color: '#ff00ff', weight: 3, fill: false }).addTo(mapView.map);
        await new Promise(r => setTimeout(r, 600));
      }, o);
      const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      console.log(`OFFSHOT ${name} ${n} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 50, clip: rect })}`);
    }
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
