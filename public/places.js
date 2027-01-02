'use strict';
// Names of the camps, outposts and other big places on each map (the user, Dec 28: "label all big outposts as well
// with a ticker to hide them"). Big: what a player would say to tell a friend where he is. Rooms and shops aren't here.
// Spots are game metres (x, z): the ones tarkov.dev's own maps name, except where a line says otherwise.
// main: the map's best known places, in bigger letters. season: only on the character of that PvP season.
const BIG_PLACES = {
  customs: [
    { name: 'Big Red', x: -215, z: -119, main: true }, { name: 'Dorms', x: 200, z: 150, main: true }, { name: 'Fortress', x: 201, z: -127, main: true },
    { name: 'New Gas Station', x: 404, z: 31, main: true }, { name: 'Construction', x: 200, z: -13, main: true },
    { name: 'Storage Units', x: -288, z: -134 }, { name: 'Old Gas Station', x: 331, z: -173 }, { name: 'Crackhouse', x: 83, z: -153 },
    { name: 'Boiler Room', x: 119, z: -68 }, // the app's own outline of it (BUILDING_PLAN)
    { name: 'Bus Station', x: 238, z: 53 }, { name: 'Warehouse 4', x: 333, z: -67 }, { name: 'Warehouse 7', x: 555, z: -118 },
    { name: 'Military Checkpoint', x: 572, z: 0 }, { name: 'Main Bridge', x: -69, z: 9 }],
  woods: [
    { name: 'Sawmill', x: 10, z: -3, main: true }, { name: 'USEC Camp', x: 290, z: -475, main: true }, { name: 'Scav Town', x: -485, z: -390, main: true },
    { name: 'Cultist Village', x: -80, z: -680, main: true }, { name: 'Military Camp', x: -188, z: 235, main: true },
    { name: 'Old Sawmill', x: -517, z: -210 }, { name: 'Sniper Rock', x: 85, z: -147 }, { name: 'Crash Site', x: -252, z: -37 },
    { name: 'Checkpoint', x: 239, z: -65 }, { name: 'Convoy', x: 200, z: -606 }, { name: "Jaeger's Camp", x: -327, z: 19 }],
  shoreline: [
    { name: 'Resort', x: -258, z: -71, main: true }, { name: 'Power Station', x: -216, z: 178, main: true }, { name: 'Weather Station', x: -496, z: 257, main: true },
    { name: 'Village', x: 418, z: 118, main: true }, { name: 'Pier', x: -339, z: 525, main: true },
    { name: 'Gas Station', x: -189, z: 420 }, { name: 'Radio Tower', x: -709, z: 94 }, { name: 'Swamp Village', x: 326, z: -118 },
    { name: 'Cottages', x: 128, z: 93 }, { name: 'Scav Island', x: 216, z: 424 }, { name: 'Bus Station', x: -96, z: -6 },
    { name: 'Construction', x: 52, z: 134 }, { name: 'Bunker', x: -153, z: -290 }, { name: 'Scav Farm', x: -622, z: -202 }],
  lighthouse: [
    { name: 'Water Treatment Plant', x: -65, z: -600, main: true }, { name: 'Lightkeeper Island', x: 382, z: 496, main: true }, { name: 'Train Yard', x: -30, z: -882, main: true },
    { name: 'Village', x: -110, z: -255, main: true }, // the middle of the houses tarkov.dev names one by one
    { name: 'Grand Chalet', x: -133, z: 100, main: true },
    { name: 'Drug Lab', x: -120, z: -841 }, { name: 'Cabins', x: -278, z: -323 }, { name: 'Pikes Peak Resort', x: -107, z: -53 },
    { name: 'Construction', x: 0, z: -188 }, { name: 'Crash Site', x: -125, z: 296 }],
  // The chess buildings have their names from the floor pickers; Dome and Train depot only in the Drawing style.
  reserve: [
    { name: 'Dome', x: -8, z: 175, main: true }, { name: 'Train depot', x: 149, z: -124, main: true },
    { name: 'K Buildings', x: 28, z: -102, main: true }, { name: 'Barracks', x: 167, z: -222 },
    { name: 'Helicopter', x: -120, z: 37 }, { name: 'Garages', x: 80, z: 44 }],
  interchange: [
    { name: 'Power Station', x: -222, z: -312, main: true }, { name: 'Go Kart Track', x: 155, z: -253 }, { name: 'Container Yard', x: 68, z: 313 },
    { name: 'Highway Construction', x: 374, z: -391 },
    { name: 'BEAR Camp', x: 440, z: 150 }, // the huts inside the game's own guard zone of that name
    { name: 'UN Camp', x: -138, z: 233, season: 2 }], // as the document spot in lib/bpdocs.js, within about 20 m
  'streets-of-tarkov': [
    { name: 'Klimov Mall', x: -128, z: -35, main: true }, { name: 'LexOs', x: 66, z: 305, main: true }, { name: 'Pinewood Hotel', x: -35, z: 64, main: true },
    { name: 'Concordia', x: 140, z: 362, main: true }, { name: 'Construction', x: 230, z: 295, main: true },
    { name: 'Cardinal', x: 99, z: -71, main: true },
    { name: 'Beluga', x: -45, z: -52 }, { name: 'Cinema', x: -175, z: 400 }, { name: 'Expo', x: 239, z: -60 },
    { name: 'Abandoned Factory', x: -119, z: 287 }, { name: 'School', x: 211, z: 129 }, { name: 'Sparja Grocery', x: 140, z: 300 }],
  'ground-zero': [
    { name: 'TerraGroup', x: -50, z: 0, main: true }, { name: 'Nakatani', x: 2, z: 324, main: true }, { name: 'Empire', x: 14, z: 201, main: true },
    { name: 'Fusion', x: 141, z: 142, main: true }, { name: 'Capital Insight', x: 115, z: 285, main: true }, { name: 'Skyside', x: 150, z: 1, main: true },
    { name: 'TarBank', x: 43, z: 150 }],
  factory: [
    { name: 'Offices', x: 21, z: 39, main: true }, { name: 'Silos', x: 5, z: 11, main: true }, { name: 'Forklifts', x: 66, z: -42 },
    { name: 'Glass Hall', x: 68, z: -20 }, { name: 'Boilers', x: 56, z: 5 }, { name: 'Pumping Station', x: 41, z: -11 },
    { name: 'Med Tent', x: -18, z: -29 }, { name: 'Blue Containers', x: -18, z: 50 }, { name: 'Wood Room', x: -45, z: 61 }],
  // tarkov.dev names nothing here. These stand where the game's own zones of the same name are, and where the
  // drawing shows the round tanks and the pier.
  terminal: [
    { name: 'Hangar', x: 272, z: -205, main: true }, { name: 'Warehouses', x: 120, z: -42, main: true }, { name: 'Fuel Tanks', x: 125, z: 150, main: true },
    { name: 'Containers', x: -150, z: 40 }, { name: 'Pier', x: -330, z: 200, main: true }],
};
const placesOf = view => BIG_PLACES[String(view || '').replace(/-21$/, '')] || [];
const namesOn = () => !!document.getElementById('layer-names')?.checked;

// Under every mark, so a name never covers an extract, a boss or a quest.
function placesPane(map) {
  if (!map.getPane('tf-places')) { const p = map.createPane('tf-places'); p.style.zIndex = 590; p.style.pointerEvents = 'none'; }
  return 'tf-places';
}
function drawPlaceNames(map) {
  const stores = STORES[app.viewMap] || [];
  mapView.layers.names?.remove();
  delete mapView.layers.names;
  queuePlaceNames();
  // Nothing to hide on a map without such names (Labs and Icebreaker have rooms only).
  document.getElementById('names-row').hidden = !placesOf(app.viewMap).length;
  if (!namesOn() || undergroundView() || tunnelsOnly()) return;
  const g = L.layerGroup();
  const put = (x, z, html) => L.marker([z, x], { pane: placesPane(map), interactive: false, keyboard: false, icon: L.divIcon({ className: '', html, iconSize: [0, 0] }) }).addTo(g);
  const has = new Set(mapView.buildings.filter(b => b.label).map(b => b.name));
  for (const p of placesOf(app.viewMap)) {
    if (has.has(p.name) || (p.season && !(app.mode === 'pvp-season' && app.season?.number === p.season))) continue;
    put(p.x, p.z, MARK.place(p.name, p.main));
  }
  // The mall's three big stores keep their colours, readable on every floor.
  for (const s of stores) put(s.at.x, s.at.z, `<span class="store-name" data-place style="--c:${s.color}">${esc(s.name)}</span>`);
  g.addTo(map); mapView.layers.names = g;
}
// Factory's tunnels: a floor under the whole map, where none of the places above are.
function tunnelsOnly() {
  if (app.viewMap !== 'factory') return false;
  const ls = floorsOf(metaFor('factory'));
  return mapView.buildings.some(b => /tunnel|basement/i.test(ls[mapView.floorSel.get(b.key)]?.name || ''));
}

// Moves each name a little so it can be read: off extracts, floor pickers, bosses and the other names, and never so
// far that it names something else (px). A name that would still print over another one, or be mostly covered, waits
// until he zooms in. So does one that a mark right there already says ("Old Gas Station" is an extract too).
const NAME_SHIFTS = [0, -14, 14, -26, 26].flatMap(y => [0, -22, 22, -42, 42].map(x => [x, y])).concat([[0, -40], [0, 40]]);
function layoutPlaceNames() {
  const root = mapView.map?.getContainer();
  const els = root ? [...root.querySelectorAll('[data-place]')] : [];
  if (!els.length) return;
  for (const el of els) { el.style.translate = ''; el.classList.remove('place-hid'); }
  const box = (el, pad = 0) => { const r = el.getBoundingClientRect(); return { l: r.left - pad, r: r.right + pad, t: r.top - pad, b: r.bottom + pad, w: r.width, h: r.height }; };
  const faint = el => { const o = el.closest('.leaflet-marker-icon')?.style.opacity; return o !== '' && o != null && Number(o) < 0.5; }; // on another floor
  const marks = [['.ex', 2], ['.ex-dot', 2], ['.fp', 3], ['.boss', 1.5], ['.qm', 1], ['.bpdoc', 1], ['.me', 1], ['.room-name, .shop-name, .store-name:not([data-place])', 2]]
    .flatMap(([q, cost]) => [...root.querySelectorAll(q)].filter(el => !faint(el) && getComputedStyle(el).visibility !== 'hidden').map(el => ({ ...box(el, 1), cost, says: el.matches('.ex') ? el.firstChild?.textContent : null })).filter(b => b.w > 2));
  const over = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  const rank = el => (el.matches('.main, .store-name') ? 0 : 1);
  const names = els.map(el => ({ el, at: box(el, 1) })).filter(n => n.at.w > 2).sort((a, b) => rank(a.el) - rank(b.el));
  const done = [];
  for (const n of names) {
    const said = marks.some(m => m.says === n.el.textContent && Math.abs(m.l + m.r - n.at.l - n.at.r) < 400 && Math.abs(m.t + m.b - n.at.t - n.at.b) < 400);
    let best = null;
    for (const [x, y] of NAME_SHIFTS) {
      const at = { l: n.at.l + x, r: n.at.r + x, t: n.at.t + y, b: n.at.b + y };
      const clash = done.reduce((s, d) => s + over(at, d), 0), covered = marks.map(m => over(at, m)), cost = clash * 20 + marks.reduce((s, m, i) => s + covered[i] * m.cost, 0) + (Math.abs(x) + Math.abs(y)) * 2;
      if (!best || cost < best.cost) best = { cost, clash, most: Math.max(0, ...covered), at, x, y };
    }
    if (best.x || best.y) n.el.style.translate = `${best.x}px ${best.y}px`;
    if (said || best.clash > 0 || best.most > n.at.w * n.at.h * 0.5) n.el.classList.add('place-hid'); else done.push(best.at);
  }
}
let namesQueued = false;
function queuePlaceNames() {
  if (namesQueued) return;
  namesQueued = true;
  requestAnimationFrame(() => { namesQueued = false; layoutPlaceNames(); });
}
