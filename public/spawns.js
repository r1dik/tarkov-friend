'use strict';
// PMC spawns: one red X per spawn area, and a click on it shows every spot it stands for (the user, Jan 1: "click on the
// X for spawn point on the map and it shows the 5 spawns that it minimized into"). Another click folds them back.
const openSpawns = new Set(); // the areas he has open: they stay open when the map is drawn again during a raid
const SPAWN_APART = 7; // spots nearer than this on the screen would cover each other, so they share one X with their number

// tarkov.dev lists every spot in an area. The area's X is on the real spot nearest its middle, which comes first here.
function spawnAreas(list) {
  // A few are listed twice, on the very same place.
  const same = (a, b) => ['x', 'y', 'z'].every(k => Math.abs((a[k] || 0) - (b[k] || 0)) < 0.1);
  const once = list.filter((sp, i) => list.findIndex(o => same(o.position, sp.position)) === i);
  return areasOf(once.map(sp => ({ p: sp.position, zone: sp.zone })), 40, 25).map(a => {
    const far = i => Math.hypot(i.p.x - a.p.x, i.p.z - a.p.z);
    const main = a.items.reduce((b, i) => (far(i) < far(b) ? i : b));
    return { key: `${app.viewMap}:${main.p.x},${main.p.z}`, p: main.p, spots: [main, ...a.items.filter(i => i !== main)].map(i => i.p), layers: [] };
  });
}
// Spots on one floor that lie on top of each other at this zoom, together: [{ p, f, b, spots }].
function spawnHeaps(spots, at, floor) {
  const heaps = [];
  for (const p of spots) {
    const c = at(p), { b, f } = floor(p);
    const h = heaps.find(h => h.b === b && h.f === f && Math.hypot(h.c.x - c.x, h.c.y - c.y) < SPAWN_APART);
    if (h) h.spots.push(p); else heaps.push({ p, c, b, f, spots: [p] });
  }
  return heaps;
}

function drawSpawns(map, list) {
  const g = L.layerGroup();
  mapView.spawnAreas = spawnAreas(list);
  for (const a of mapView.spawnAreas) drawSpawnArea(map, g, a);
  g.addTo(map); mapView.layers.spawns = g;
}
function drawSpawnArea(map, g, a) {
  const n = a.spots.length;
  for (const l of a.layers) g.removeLayer(l);
  mapView.placed = mapView.placed.filter(x => !a.layers.includes(x.m));
  a.layers = []; a.marks = null; a.floors = mapView.buildings;
  // The second click of a double click doesn't count, or the spots would fold again at once.
  const onClick = m => m.on('click keypress', e => {
    const ev = e.originalEvent || {};
    if (e.type === 'keypress' ? ev.key !== 'Enter' : ev.detail > 1) return;
    if (!openSpawns.delete(a.key)) openSpawns.add(a.key);
    drawSpawnArea(map, g, a);
    applyFloorDim();
  });
  if (n === 1 || !openSpawns.has(a.key)) {
    const m = place(g, a.p, L.divIcon({ className: '', html: MARK.spawn(), iconSize: [0, 0] }), n > 1 ? null : '<h4>PMC spawn</h4><p class="muted">One spawn spot.</p>',
      { title: n > 1 ? `PMC spawn area, ${n} spots. Click to see each one.` : 'PMC spawn', zIndexOffset: -50 });
    a.layers.push(m);
    if (n > 1) onClick(m);
    return;
  }
  const meta = metaFor(app.viewMap);
  if (!map.getPane('tf-spawn-lines')) { const p = map.createPane('tf-spawn-lines'); p.style.zIndex = 580; p.style.pointerEvents = 'none'; }
  a.marks = spawnHeaps(a.spots, p => map.latLngToLayerPoint(pos(p)), p => floorAt(meta, p));
  for (const h of a.marks) {
    // A thin line to the area's own X, so it's plain which spots belong together.
    if (h !== a.marks[0]) a.layers.push(L.polyline([pos(a.p), pos(h.p)], { pane: 'tf-spawn-lines', className: 'spawn-line', color: '#ff3b3b', weight: 1.5, opacity: 0.8, dashArray: '3 4', interactive: false }).addTo(g));
    const k = h.spots.length, floor = h.b ? floorShort(meta, h.f, h.b) : '';
    const title = `${k > 1 ? `${k} of this area's ${n} PMC spawn spots, close together: zoom in to see them apart.` : `PMC spawn spot, one of ${n} here${h.b ? ` (${floorName(meta, h.f, h.b)})` : ''}.`} Click to fold them back into one X.`;
    h.m = L.marker(pos(h.p), { icon: L.divIcon({ className: 'spawn-open', html: MARK.spawn({ one: true, n: k, floor: esc(floor) }), iconSize: [0, 0] }), title, zIndexOffset: 350 }).addTo(g);
    a.layers.push(h.m);
    onClick(h.m);
  }
}
// Opened spots on a floor that isn't shown stay readable, with their floor's name. In a view that shows one floor by
// itself (Labs, Reserve's Underground), an area with nothing on that floor goes away like every other mark.
function dimSpawns() {
  const ug = undergroundView();
  for (const a of mapView.layers.spawns ? mapView.spawnAreas : []) {
    if (!a.marks) continue;
    // The buildings come with the map's drawing, which can arrive after the marks.
    if (a.floors !== mapView.buildings) drawSpawnArea(mapView.map, mapView.layers.spawns, a);
    const here = h => (ug ? h.b?.key === ug.b.key && h.f === ug.sel : !h.b || h.f === mapView.floorSel.get(h.b.key));
    const gone = (!!ug || ONE_FLOOR_MARKERS.has(app.viewMap)) && !a.marks.some(here);
    for (const l of a.layers) { const el = l.getElement(); if (el) el.style.display = gone ? 'none' : ''; }
    // Side by side on one floor, its name once: on the one furthest right, where it covers none of them.
    const x = h => mapView.map.latLngToLayerPoint(h.m.getLatLng()).x;
    for (const h of a.marks) {
      const off = !here(h), el = h.m.getElement();
      el?.classList.toggle('off', off);
      h.m.setZIndexOffset(off ? -100 : 350); // never over another area's X on the floor that's shown
      el?.classList.toggle('named', off && !a.marks.some(o => o !== h && o.b === h.b && o.f === h.f && (x(o) > x(h) || (x(o) === x(h) && a.marks.indexOf(o) < a.marks.indexOf(h)))));
    }
  }
}
// Closer in, spots that shared an X come apart, and the other way round.
function zoomSpawns() {
  const g = mapView.layers.spawns, open = g ? mapView.spawnAreas.filter(a => a.marks) : [];
  for (const a of open) drawSpawnArea(mapView.map, g, a);
  if (open.length) dimSpawns();
}
