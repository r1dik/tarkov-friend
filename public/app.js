/* Tarkov Friend UI. Plain JS, no build step. */
'use strict';

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rub = n => (n == null ? '–' : '₽' + Math.round(n).toLocaleString('en-US'));
const MODE_LABEL = { regular: 'PvP', pve: 'PvE', 'pvp-season': 'PvP season' };
const apiMode = m => (m === 'pve' ? 'pve' : 'regular');

const app = {
  settings: {},
  state: {},
  mode: 'regular',
  maps: [], meta: [],
  tasks: [], progress: {},
  viewMap: null, // normalizedName of the map being shown
};

async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function toast(text, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('#toasts').prepend(el);
  setTimeout(() => el.remove(), 6000);
}

// ---------------------------------------------------------------- tabs
document.querySelectorAll('.tabs button').forEach(btn => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
function showTab(name) {
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === `tab-${name}`));
  if (name === 'map') setTimeout(() => mapView.map?.invalidateSize(), 50);
  if (name === 'flea') $('#flea-search').focus();
  localStorage.setItem('tf-tab', name);
}

// ---------------------------------------------------------------- data loading
async function loadModeData() {
  const m = app.mode;
  const [maps, tasks] = await Promise.all([api(`/api/maps?mode=${m}`), api(`/api/tasks?mode=${m}`)]);
  app.maps = maps.maps;
  app.meta = maps.meta;
  app.tasks = tasks.tasks;
  app.progress = tasks.progress;
  if (maps.stale || tasks.stale) toast("Couldn't reach tarkov.dev, showing saved data.", 'warn');
  fillMapSelect();
  fillQuestFilters();
  renderQuests();
  if (!app.viewMap) app.viewMap = localStorage.getItem('tf-map') || 'customs';
  showMap(app.viewMap);
}

function renderHeader() {
  const s = app.state;
  const sel = $('#mode-select');
  if (sel.value !== app.mode) sel.value = app.mode;
  const auto = app.settings.followGameMode && app.state.detectedMode;
  sel.title = auto === app.mode ? `${MODE_LABEL[app.mode]}: the mode the game is in right now` : 'Each mode is its own character, with its own quests, level and prices';
  const rb = $('#raid-badge');
  if (s.raid && !s.raid.ended) {
    const name = mapName(s.currentMap) || s.mapNameId || 'raid';
    rb.textContent = s.raid.live ? `In raid: ${name}` : `Loading: ${name}`;
    rb.className = 'badge live';
  } else {
    rb.textContent = s.logs?.status === 'watching' ? 'Watching game logs' : (s.logs?.status === 'not-found' ? 'Game logs not found' : '');
    rb.className = 'badge muted';
  }
}

// ---------------------------------------------------------------- map
const mapView = { map: null, layers: {}, metaKey: null, markersByTask: {}, floor: -1, placed: [], svgInner: null, floorTiles: null };

function metaFor(normalizedName) {
  const groups = app.meta || [];
  let g = groups.find(x => x.normalizedName === normalizedName);
  // Night Factory and other variants share a drawing with their base map.
  if (!g) g = groups.find(x => normalizedName && normalizedName.includes(x.normalizedName) && x.maps?.some(m => m.projection === 'interactive'));
  return g?.maps?.find(m => m.projection === 'interactive') || null;
}
function apiMapFor(normalizedName) { return app.maps.find(m => m.normalizedName === normalizedName); }
function mapName(n) { return apiMapFor(n)?.name; }

function fillMapSelect() {
  const sel = $('#map-select');
  const usable = app.maps.filter(m => metaFor(m.normalizedName)).sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = usable.map(m => `<option value="${esc(m.normalizedName)}">${esc(m.name)}</option>`).join('');
  sel.value = app.viewMap || '';
}
$('#map-select').addEventListener('change', e => showMap(e.target.value));
$('#map-style').addEventListener('change', () => showMap(app.viewMap, true));
const LAYER_KEYS = ['quests', 'available', 'pmc', 'scav', 'transits', 'bosses', 'doors', 'switches', 'loot', 'spawns', 'me'];
$('#floor-select').addEventListener('change', e => setFloor(Number(e.target.value)));
$('#follow-raid').addEventListener('change', e => saveSetting({ followRaidMap: e.target.checked }));
LAYER_KEYS.forEach(k => $(`#layer-${k}`).addEventListener('change', () => { localStorage.setItem(`tf-layer-${k}`, $(`#layer-${k}`).checked); drawOverlays(); }));
LAYER_KEYS.forEach(k => { const v = localStorage.getItem(`tf-layer-${k}`); if (v != null) $(`#layer-${k}`).checked = v === 'true'; });

// Same coordinate system tarkov.dev uses: game (x, z) -> [lat=z, lng=x], scaled and rotated.
function makeCRS(meta) {
  const t = meta.transform || [1, 0, 1, 0];
  const rot = meta.coordinateRotation || 0;
  const rotate = (ll, deg) => {
    if (!deg) return ll;
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return L.latLng(ll.lng * s + ll.lat * c, ll.lng * c - ll.lat * s);
  };
  return L.extend({}, L.CRS.Simple, {
    transformation: new L.Transformation(t[0], t[1], t[2] * -1, t[3]),
    projection: L.extend({}, L.Projection.LonLat, {
      project: ll => L.Projection.LonLat.project(rotate(ll, rot)),
      unproject: p => rotate(L.Projection.LonLat.unproject(p), -rot),
    }),
  });
}
const toBounds = b => b && L.latLngBounds([b[0][1], b[0][0]], [b[1][1], b[1][0]]);
const pos = p => L.latLng(p.z, p.x);

// ---------------------------------------------------------------- floors
// tarkov.dev's map drawings come with floors (layers). Each floor covers a height range, sometimes only
// inside given building outlines. A spot belongs to the first floor whose range holds its height.
const floorsOf = meta => meta?.layers || [];
const inRect = (p, b) => p.x >= Math.min(b[0][0], b[1][0]) && p.x <= Math.max(b[0][0], b[1][0]) && p.z >= Math.min(b[0][1], b[1][1]) && p.z <= Math.max(b[0][1], b[1][1]);
const inArea = (p, e) => !e.bounds?.length || e.bounds.some(b => inRect(p, b));
function floorOf(meta, p) {
  if (!p || !Number.isFinite(p.y)) return -1;
  const ls = floorsOf(meta);
  for (let i = 0; i < ls.length; i++) {
    if ((ls[i].extents || []).some(e => { const h = e.height || [-Infinity, Infinity]; return p.y >= h[0] && p.y < h[1] && inArea(p, e); })) return i;
  }
  return -1;
}
const floorName = (meta, i) => (i < 0 ? 'Ground level' : floorsOf(meta)[i]?.name || 'Ground level');
// Dimmed: spots on another floor. Ground spots stay bright while an upper floor is shown, unless they
// sit inside that floor's building.
function offFloor(meta, p, sel) {
  const f = floorOf(meta, p);
  if (f === sel) return false;
  if (f === -1 && sel >= 0) return (floorsOf(meta)[sel]?.extents || []).some(e => inArea(p, e) && e.bounds?.length) || !(floorsOf(meta)[sel]?.extents || []).some(e => e.bounds?.length);
  return true;
}
function fillFloorSelect(meta) {
  const ls = floorsOf(meta);
  $('#floor-field').hidden = !ls.length;
  $('#floor-select').innerHTML = `<option value="-1">Ground level</option>` + ls.map((l, i) => `<option value="${i}">${esc(l.name)}</option>`).join('');
  $('#floor-select').value = String(mapView.floor);
}
function setFloor(i) {
  mapView.floor = i;
  $('#floor-select').value = String(i);
  applyFloorDrawing();
  applyFloorDim();
}
function applyFloorDrawing() {
  const meta = metaFor(app.viewMap);
  const layer = floorsOf(meta)[mapView.floor];
  const inner = mapView.svgInner;
  let drawn = false;
  if (inner) {
    for (const g of [...inner.children].filter(c => c.nodeName === 'g' && c.id)) {
      const keep = g.dataset.keepWithGroup;
      const show = g.id === meta.svgLayer || keep === meta.svgLayer || (layer?.svgLayer && (g.id === layer.svgLayer || keep === layer.svgLayer));
      g.classList.toggle('tf-hidden-layer', !show);
      if (show && layer?.svgLayer && (g.id === layer.svgLayer || keep === layer.svgLayer)) drawn = true;
    }
  }
  if (mapView.floorTiles) { mapView.floorTiles.remove(); mapView.floorTiles = null; }
  const tileStyle = !mapView.svgInner;
  if (layer?.tilePath && (tileStyle || !drawn) && mapView.map) {
    mapView.floorTiles = L.tileLayer(layer.tilePath, { tileSize: meta.tileSize || 256, bounds: toBounds(meta.bounds), maxNativeZoom: meta.maxZoom, maxZoom: mapView.map.getMaxZoom() }).addTo(mapView.map);
  }
}
function applyFloorDim() {
  const meta = metaFor(app.viewMap);
  if (!floorsOf(meta).length) return;
  for (const { m, p } of mapView.placed) {
    const off = offFloor(meta, p, mapView.floor);
    m.setOpacity(off ? 0.3 : 1);
    m.setZIndexOffset(off ? -500 : m.options.baseZ || 0);
  }
}
// Adds a marker that knows its floor; popups say which floor and offer to switch to it.
function place(group, p, icon, popupHtml, opts = {}) {
  const meta = metaFor(app.viewMap);
  const m = L.marker(pos(p), { icon, ...opts });
  m.options.baseZ = opts.zIndexOffset || 0;
  if (popupHtml != null) {
    const ls = floorsOf(meta);
    const f = floorOf(meta, p);
    m.bindPopup(() => popupHtml + (ls.length ? `<div class="muted popup-floor">${esc(floorName(meta, f))}${f !== mapView.floor ? ` · <a href="#" data-floor="${f}">Show this floor</a>` : ''}</div>` : ''));
  }
  m.addTo(group);
  mapView.placed.push({ m, p });
  return m;
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-floor]');
  if (!a) return;
  e.preventDefault();
  setFloor(Number(a.dataset.floor));
  mapView.map?.closePopup();
});

async function showMap(normalizedName, force = false) {
  if (!normalizedName) return;
  const meta = metaFor(normalizedName);
  if (!meta) return;
  app.viewMap = normalizedName;
  localStorage.setItem('tf-map', normalizedName);
  $('#map-select').value = normalizedName;
  const both = meta.svgPath && meta.tilePath;
  $('#style-field').hidden = !both;
  const style = both ? $('#map-style').value : (meta.svgPath ? 'svg' : 'tile');
  const key = `${normalizedName}:${style}`;
  if (mapView.metaKey === key && !force) { drawOverlays(); return; }
  const newMap = !mapView.metaKey?.startsWith(`${normalizedName}:`);
  mapView.metaKey = key;
  if (newMap) {
    const shown = floorsOf(meta).findIndex(l => l.show);
    mapView.floor = shown;
  }
  fillFloorSelect(meta);

  if (mapView.map) { mapView.map.remove(); mapView.map = null; }
  mapView.svgInner = null; mapView.floorTiles = null;
  const bounds = toBounds(meta.bounds);
  const maxZoom = Math.max(7, meta.maxZoom || 5);
  const map = L.map('map', { crs: makeCRS(meta), minZoom: meta.minZoom ?? 1, maxZoom, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, attributionControl: true });
  mapView.map = map;
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution(`Map: <a href="https://tarkov.dev/map/${esc(normalizedName)}" target="_blank" rel="noopener">tarkov.dev</a>${meta.author ? ` / ${esc(meta.author)}` : ''}`);
  map.fitBounds(bounds);
  const c = bounds.getCenter(), sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
  map.setMaxBounds(L.latLngBounds([c.lat + (sw.lat - c.lat) * 1.5, c.lng + (sw.lng - c.lng) * 1.5], [c.lat + (ne.lat - c.lat) * 1.5, c.lng + (ne.lng - c.lng) * 1.5]));

  if (style === 'tile') {
    L.tileLayer(meta.tilePath, { tileSize: meta.tileSize || 256, bounds, maxNativeZoom: meta.maxZoom, maxZoom }).addTo(map);
  } else {
    const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    L.svgOverlay(svgEl, toBounds(meta.svgBounds) || bounds, { interactive: false }).addTo(map);
    fetch(meta.svgPath).then(r => r.text()).then(text => {
      svgEl.innerHTML = text.replace(/<\?xml[^>]*\?>/, '');
      const inner = svgEl.querySelector('svg');
      if (inner?.getAttribute('viewBox')) svgEl.setAttribute('viewBox', inner.getAttribute('viewBox'));
      // Ground level plus the picked floor; other floors stay hidden.
      if (map === mapView.map) { mapView.svgInner = inner || null; applyFloorDrawing(); }
    }).catch(() => toast("Couldn't load the map drawing.", 'warn'));
  }
  mapView.layers = {};
  if (style === 'tile') applyFloorDrawing();
  drawOverlays();
}

function profile(mode = app.mode) { return app.settings.profiles?.[mode] || {}; }
function taskStatus(id) { return app.progress[id] || null; }
function isAvailable(t) {
  if (taskStatus(t.id)) return false;
  if ((t.minPlayerLevel || 0) > (profile().playerLevel || 1)) return false;
  return (t.taskRequirements || []).every(r => {
    const st = taskStatus(r.task?.id);
    const want = r.status || [];
    if (want.includes('complete')) return st === 'done';
    if (want.includes('active')) return st === 'active' || st === 'done';
    if (want.includes('failed')) return st === 'failed';
    return true;
  });
}

const PALETTE = ['#e6b35a', '#6ac2e6', '#e67a6a', '#8ee67a', '#c28ee6', '#e6e06a', '#6ae6c2', '#e68ec8', '#a3b8e6', '#e6a36a'];
function colorFor(id) { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }

// All objective markers for one map: [{ task, obj, latlng, kind }]
function objectivePoints(mapNorm, tasks) {
  const map = apiMapFor(mapNorm);
  if (!map) return [];
  const onMap = m => m && (m.id === map.id || m.normalizedName === mapNorm);
  const out = [];
  for (const t of tasks) {
    for (const obj of t.objectives || []) {
      for (const z of obj.zones || []) if (z?.position && onMap(z.map)) out.push({ task: t, obj, p: z.position, kind: 'zone' });
      for (const loc of obj.possibleLocations || []) if (onMap(loc.map)) for (const p of loc.positions || []) out.push({ task: t, obj, p, kind: 'item' });
    }
  }
  return out;
}

function objectiveText(obj) {
  let s = obj.description || obj.type;
  if (obj.count > 1 && !/\d/.test(s)) s += ` (x${obj.count})`;
  if (obj.foundInRaid) s += ' (found in raid)';
  return s;
}

function drawOverlays() {
  const map = mapView.map;
  if (!map) return;
  for (const l of Object.values(mapView.layers)) l.remove();
  mapView.layers = {};
  mapView.markersByTask = {};
  mapView.placed = [];
  const meta = metaFor(app.viewMap);
  const apiMap = apiMapFor(app.viewMap);

  // Quests
  const showAvail = $('#layer-available').checked;
  const tasks = app.tasks.filter(t => taskStatus(t.id) === 'active' || (showAvail && isAvailable(t)));
  const pts = objectivePoints(app.viewMap, tasks);
  if ($('#layer-quests').checked) {
    const g = L.layerGroup();
    for (const pt of pts) {
      const color = colorFor(pt.task.id);
      const icon = L.divIcon({ className: '', html: `<div class="qm ${pt.kind}" style="background:${color}"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] });
      const m = place(g, pt.p, icon, `<h4>${esc(pt.task.name)}</h4><div class="muted">${esc(pt.task.trader?.name)}${taskStatus(pt.task.id) ? '' : ' · not started'}</div><p>${esc(objectiveText(pt.obj))}</p>${pt.kind === 'item' ? '<div class="muted">Possible item spot</div>' : ''}${pt.task.wikiLink ? `<a href="${esc(pt.task.wikiLink)}" target="_blank" rel="noopener">Wiki</a>` : ''}`, { title: pt.task.name });
      (mapView.markersByTask[pt.task.id] ||= []).push(m);
    }
    g.addTo(map); mapView.layers.quests = g;
  }

  // Extracts and transits
  const ex = L.layerGroup();
  for (const e of apiMap?.extracts || []) {
    if (!e.position) continue;
    const f = e.faction || 'shared';
    if (f === 'pmc' && !$('#layer-pmc').checked) continue;
    if (f === 'scav' && !$('#layer-scav').checked) continue;
    if (f === 'shared' && !$('#layer-pmc').checked && !$('#layer-scav').checked) continue;
    place(ex, e.position, L.divIcon({ className: '', html: `<span class="ex ${esc(f)}">${esc(e.name)}</span>`, iconSize: [0, 0] }), null);
  }
  if ($('#layer-transits').checked) {
    for (const t of apiMap?.transits || []) {
      if (!t.position) continue;
      place(ex, t.position, L.divIcon({ className: '', html: `<span class="ex transit">${esc(t.description || 'Transit')}</span>`, iconSize: [0, 0] }), null);
    }
  }
  ex.addTo(map); mapView.layers.extracts = ex;

  drawMapExtras(map, apiMap, tasks);

  // Me
  const p = app.state.position;
  if ($('#layer-me').checked && p && (!p.map || p.map === app.viewMap)) {
    let add = meta?.coordinateRotation || 0;
    if (add === 90 || add === 270) add += 180;
    const deg = (p.yaw || 0) + add;
    const icon = L.divIcon({ className: 'me', html: `<svg width="28" height="28" viewBox="0 0 28 28" style="transform:rotate(${deg}deg)"><path d="M14 2 L24 24 L14 18 L4 24 Z" fill="#5be36b" stroke="#0b0c0d" stroke-width="2"/></svg>`, iconSize: [28, 28], iconAnchor: [14, 14] });
    const me = L.marker(pos(p), { icon, zIndexOffset: 1000, title: 'You (last screenshot)' }).bindTooltip(`You, from screenshot at ${new Date(p.at).toLocaleTimeString()}${floorsOf(meta).length ? `, ${floorName(meta, floorOf(meta, p))}` : ''}`);
    me.addTo(map); mapView.layers.me = me;
  }

  applyFloorDim();
  renderMapQuestList(tasks, pts);
}

// Keys that his active quests need, by item id -> quest names.
function questKeys() {
  const out = new Map();
  const add = (k, t) => { const id = typeof k === 'string' ? k : k?.id; if (id) (out.get(id) || out.set(id, new Set()).get(id)).add(t.name); };
  for (const t of app.tasks) {
    if (taskStatus(t.id) !== 'active') continue;
    for (const n of t.neededKeys || []) for (const k of n.keys || []) add(k, t);
    for (const o of t.objectives || []) for (const k of (o.requiredKeys || []).flat(2)) add(k, t);
  }
  return out;
}

const pct = c => `${Math.round(c * 100)}%`;
const KEY_SVG = '<svg viewBox="0 0 16 16"><circle cx="5" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 8h7M12 8v3M14.5 8v2.5" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
const LOCK_KIND = { door: 'Locked door', container: 'Locked container', trunk: 'Locked car trunk' };

// Bosses, locked doors, switches, loot spots and PMC spawns, all from tarkov.dev for the picked game mode.
function drawMapExtras(map, apiMap, tasks) {
  if (!apiMap) return;
  // Bosses: one marker per boss and spot; a boss listed more than once gets the chance of any of them.
  if ($('#layer-bosses').checked && apiMap.bosses?.length) {
    const g = L.layerGroup();
    const byBoss = new Map();
    for (const b of apiMap.bosses) (byBoss.get(b.key) || byBoss.set(b.key, []).get(b.key)).push(b);
    for (const entries of byBoss.values()) {
      const b = entries[0];
      const chance = 1 - entries.reduce((a, e) => a * (1 - Math.min(1, e.chance)), 1);
      const spots = new Map();
      for (const e of entries) for (const loc of e.locations) for (const p of loc.positions) {
        const k = `${Math.round(p.x)},${Math.round(p.z)}`;
        const s = spots.get(k) || spots.set(k, { p, zones: new Map() }).get(k);
        s.zones.set(loc.name, Math.max(s.zones.get(loc.name) || 0, loc.chance));
      }
      const esc1 = entries.flatMap(e => e.escorts).filter((x, i, a) => a.findIndex(y => y.name === x.name) === i);
      const guards = esc1.length ? `<p>Guards: ${esc1.map(x => `${x.min === x.max ? x.min : `${x.min} to ${x.max}`} ${esc(x.name)}`).join(', ')}</p>` : '';
      const face = b.image ? `<img src="${esc(b.image)}" alt="">` : `<div class="bi">${esc(b.name.slice(0, 2))}</div>`;
      const icon = L.divIcon({ className: '', html: `<div class="boss">${face}<span class="bc">${pct(chance)}</span></div>`, iconSize: [0, 0] });
      for (const s of spots.values()) {
        const zones = [...s.zones].map(([n, c]) => `${esc(n)} (${pct(c)} of the time when ${esc(b.name)} spawns)`).join('<br>');
        place(g, s.p, icon, `<h4>${esc(b.name)}</h4><p>Spawns in ${pct(chance)} of raids.</p><p class="muted">${zones}</p>${guards}`, { title: `${b.name} ${pct(chance)}`, zIndexOffset: 400 });
      }
    }
    g.addTo(map); mapView.layers.bosses = g;
  }
  // Locked doors: quest keys always show with the quests; the rest when "Locked doors" is ticked.
  const needed = questKeys();
  const showDoors = $('#layer-doors').checked, showQuests = $('#layer-quests').checked;
  if ((showDoors || showQuests) && apiMap.locks?.length) {
    const g = L.layerGroup();
    for (const l of apiMap.locks) {
      const quests = l.keyId ? needed.get(l.keyId) : null;
      if (!(showDoors || (quests && showQuests))) continue;
      const label = l.keyShort || (l.keyName ? l.keyName.split(' ').slice(0, 2).join(' ') : '?');
      const icon = L.divIcon({ className: '', html: `<span class="lk${quests ? ' quest' : ''}">${KEY_SVG}${esc(label)}</span>`, iconSize: [0, 0] });
      place(g, l.position, icon, `<h4>${esc(LOCK_KIND[l.type] || 'Locked')}</h4><p>${l.keyName ? `Key: ${esc(l.keyName)}` : "Key isn't known."}</p>${l.needsPower ? '<p class="muted">Needs the power on.</p>' : ''}${quests ? `<p>Your quests need it: ${[...quests].map(esc).join(', ')}</p>` : ''}`, { zIndexOffset: quests ? 300 : 0 });
    }
    g.addTo(map); mapView.layers.doors = g;
  }
  if ($('#layer-switches').checked && apiMap.switches?.length) {
    const g = L.layerGroup();
    for (const x of apiMap.switches) {
      place(g, x.position, L.divIcon({ className: '', html: '<div class="sw"></div>', iconSize: [0, 0] }), `<h4>${esc(x.name || 'Switch or lever')}</h4>${x.type ? `<p class="muted">${esc(x.type)}</p>` : ''}`, { title: x.name || 'Switch or lever' });
    }
    g.addTo(map); mapView.layers.switches = g;
  }
  if ($('#layer-loot').checked && apiMap.loot?.length) {
    const g = L.layerGroup();
    for (const c of apiMap.loot) {
      const kind = /safe/.test(c.kind) ? 'safe' : /cache/.test(c.kind) ? 'cache' : 'jacket';
      place(g, c.position, L.divIcon({ className: '', html: `<div class="loot ${kind}">${kind[0].toUpperCase()}</div>`, iconSize: [0, 0] }), `<h4>${esc(c.name)}</h4>`, { title: c.name });
    }
    g.addTo(map); mapView.layers.loot = g;
  }
  if ($('#layer-spawns').checked && apiMap.pmcSpawns?.length) {
    const g = L.layerGroup();
    for (const sp of apiMap.pmcSpawns) place(g, sp.position, L.divIcon({ className: '', html: '<div class="spawn"></div>', iconSize: [0, 0] }), '<h4>PMC spawn</h4>', { title: 'PMC spawn' });
    g.addTo(map); mapView.layers.spawns = g;
  }
}

function renderMapQuestList(tasks, pts) {
  const byTask = new Map();
  for (const pt of pts) byTask.set(pt.task.id, pt.task);
  // Also list active quests that name this map but have no fixed spot (kill X on Customs, etc.).
  const apiMap = apiMapFor(app.viewMap);
  for (const t of tasks) {
    if (byTask.has(t.id)) continue;
    const mentions = t.map?.id === apiMap?.id || (t.objectives || []).some(o => (o.maps || []).some(m => m.id === apiMap?.id));
    if (mentions && taskStatus(t.id) === 'active') byTask.set(t.id, t);
  }
  const list = $('#map-quest-list');
  if (!byTask.size) {
    const anyActive = Object.values(app.progress).includes('active');
    list.innerHTML = `<p class="hint">${anyActive ? 'None of your active quests are on this map.' : 'No active quests yet. Mark them on the Quests tab, or play: quests you start are picked up from the game log.'}</p>`;
    return;
  }
  list.innerHTML = [...byTask.values()].map(t => {
    const objs = (t.objectives || []).filter(o => !o.optional).slice(0, 3).map(o => esc(objectiveText(o))).join('<br>');
    const n = (mapView.markersByTask[t.id] || []).length;
    return `<div class="mq" data-task="${esc(t.id)}" style="border-left-color:${colorFor(t.id)}"><b>${esc(t.name)}</b>${taskStatus(t.id) ? '' : ' <span class="tag">available</span>'}<small>${esc(t.trader?.name)} · ${n ? `${n} spot${n > 1 ? 's' : ''}` : 'no fixed spot'}</small><small>${objs}</small></div>`;
  }).join('');
  list.querySelectorAll('.mq').forEach(el => el.addEventListener('click', () => {
    const ms = mapView.markersByTask[el.dataset.task] || [];
    if (!ms.length) return;
    mapView.map.fitBounds(L.latLngBounds(ms.map(m => m.getLatLng())).pad(0.5), { maxZoom: 4 });
    ms.forEach(m => { const d = m.getElement()?.firstChild; if (d) { d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash'); } });
    if (ms.length === 1) ms[0].openPopup();
  }));
}

// ---------------------------------------------------------------- quests tab
function fillQuestFilters() {
  const traders = [...new Map(app.tasks.map(t => [t.trader?.id, t.trader])).values()].filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  $('#quest-trader').innerHTML = '<option value="">All traders</option>' + traders.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  $('#quest-map').innerHTML = '<option value="">All maps</option>' + app.maps.slice().sort((a, b) => a.name.localeCompare(b.name)).map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
}
['#quest-search', '#quest-trader', '#quest-map', '#quest-status', '#quest-kappa'].forEach(s => $(s).addEventListener('input', renderQuests));

function renderQuests() {
  const q = $('#quest-search').value.toLowerCase().trim();
  const trader = $('#quest-trader').value;
  const mapId = $('#quest-map').value;
  const status = $('#quest-status').value;
  const kappa = $('#quest-kappa').checked;
  const list = app.tasks.filter(t => {
    const st = taskStatus(t.id);
    if (status === 'active' && st !== 'active') return false;
    if (status === 'done' && st !== 'done') return false;
    if (status === 'available' && !isAvailable(t)) return false;
    if (status === 'open' && !(st === 'active' || isAvailable(t))) return false;
    if (trader && t.trader?.id !== trader) return false;
    if (mapId && t.map?.id !== mapId && !(t.objectives || []).some(o => (o.maps || []).some(m => m.id === mapId))) return false;
    if (kappa && !t.kappaRequired) return false;
    if (q) {
      const hay = [t.name, t.trader?.name, ...(t.objectives || []).flatMap(o => [o.description, o.questItem?.name, ...(o.items || []).map(i => i.name)])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).sort((a, b) => (taskStatus(b.id) === 'active') - (taskStatus(a.id) === 'active') || (a.minPlayerLevel || 0) - (b.minPlayerLevel || 0) || a.name.localeCompare(b.name));

  $('#quest-count').textContent = `${list.length} quest${list.length === 1 ? '' : 's'}`;
  const shown = list.slice(0, 300);
  $('#quest-list').innerHTML = shown.map(t => {
    const st = taskStatus(t.id);
    const maps = [...new Set([t.map?.name, ...(t.objectives || []).flatMap(o => (o.maps || []).map(m => apiMapFor(m.normalizedName)?.name))].filter(Boolean))];
    return `<div class="quest ${st || ''}" data-id="${esc(t.id)}">
      <h4><a href="${esc(t.wikiLink || '#')}" target="_blank" rel="noopener">${esc(t.name)}</a>${t.kappaRequired ? '<span class="tag kappa">Kappa</span>' : ''}${t.lightkeeperRequired ? '<span class="tag">LK</span>' : ''}</h4>
      <div class="meta">${esc(t.trader?.name)} · level ${t.minPlayerLevel || 1}${maps.length ? ' · ' + esc(maps.join(', ')) : ''}${st ? ` · <b>${esc(st)}</b>` : (isAvailable(t) ? ' · available' : '')}</div>
      <ul>${(t.objectives || []).map(o => `<li class="${o.optional ? 'optional' : ''}">${esc(objectiveText(o))}</li>`).join('')}</ul>
      <div class="actions">
        <button data-set="active" class="${st === 'active' ? 'on' : ''}">Active</button>
        <button data-set="done" class="${st === 'done' ? 'on' : ''}">Done</button>
        ${st ? '<button data-set="none">Clear</button>' : ''}
        ${maps.length ? `<button data-show="${esc(t.map?.normalizedName || (t.objectives || []).flatMap(o => o.maps || [])[0]?.normalizedName || '')}">Show on map</button>` : ''}
      </div>
    </div>`;
  }).join('') + (list.length > shown.length ? `<p class="muted">Showing the first ${shown.length}. Narrow the search to see more.</p>` : '');
}

$('#quest-list').addEventListener('click', async e => {
  const card = e.target.closest('.quest');
  if (!card) return;
  if (e.target.dataset.set) {
    const status = e.target.dataset.set;
    let withPrereqs = false;
    if (status === 'active' || status === 'done') {
      // Offer to mark the earlier quests this one needs, since you can't have it without them.
      const { missing } = await api(`/api/prereqs?mode=${app.mode}&taskId=${encodeURIComponent(card.dataset.id)}`).catch(() => ({ missing: [] }));
      if (missing.length) {
        const names = missing.slice(0, 12).map(m => `- ${m.name}${m.status === 'active' ? ' (started)' : ''}`).join('\n');
        withPrereqs = confirm(`This quest needs ${missing.length} earlier quest${missing.length === 1 ? '' : 's'} you haven't marked:\n\n${names}${missing.length > 12 ? `\n...and ${missing.length - 12} more` : ''}\n\nMark ${missing.length === 1 ? 'it' : 'them'} done too?`);
      }
    }
    const res = await api('/api/progress', { method: 'POST', body: JSON.stringify({ mode: app.mode, taskId: card.dataset.id, status, withPrereqs }) });
    app.progress = res.tasks;
    if (res.prereqsMarked) toast(`Also marked ${res.prereqsMarked} earlier quest${res.prereqsMarked === 1 ? '' : 's'}.`, 'good');
    renderQuests(); drawOverlays();
  } else if (e.target.dataset.show !== undefined) {
    showTab('map');
    if (e.target.dataset.show) showMap(e.target.dataset.show);
  }
});

// After a switch to another character: prices follow the mode.
function onModeChanged() {
  if ($('#flea-search').value.trim().length >= 2) runFleaSearch();
  if (typeof renderOcrResults === 'function') renderOcrResults();
  if (typeof onStashModeChanged === 'function') onStashModeChanged();
}

// ---------------------------------------------------------------- flea tab
let fleaTimer = null, fleaSeq = 0;
$('#flea-search').addEventListener('input', () => { clearTimeout(fleaTimer); fleaTimer = setTimeout(runFleaSearch, 250); });

async function runFleaSearch() {
  const q = $('#flea-search').value.trim();
  const tbody = $('#flea-results');
  if (q.length < 2) { tbody.innerHTML = '<tr><td colspan="8" class="muted">Type at least 2 letters.</td></tr>'; return; }
  const seq = ++fleaSeq;
  tbody.innerHTML = '<tr><td colspan="8" class="muted">Loading prices…</td></tr>';
  let data;
  try { data = await api(`/api/flea/search?mode=${encodeURIComponent(app.mode)}&q=${encodeURIComponent(q)}`); }
  catch (err) { if (seq === fleaSeq) tbody.innerHTML = `<tr><td colspan="8" class="muted">Couldn't load prices: ${esc(err.message)}</td></tr>`; return; }
  if (seq !== fleaSeq) return;
  const banner = $('#flea-banner');
  banner.hidden = !(data.error || data.stale);
  banner.textContent = data.error || (data.stale ? "Couldn't reach tarkov.dev, these prices are from the last update." : '');
  $('#flea-meta').textContent = `${MODE_LABEL[data.mode] || data.mode} prices · updated ${new Date(data.fetchedAt).toLocaleTimeString()} · flea from level ${data.flea.minPlayerLevel}`;
  if (!data.results.length) { tbody.innerHTML = '<tr><td colspan="8" class="muted">No items match.</td></tr>'; return; }
  tbody.innerHTML = data.results.map(({ item, analysis: a }) => {
    const ch = item.change48hPct;
    const v = a.verdict;
    const sell = v.sellTo === 'flea' ? `<span class="sell flea">Flea${v.locked ? ' (locked)' : ''}<small>${esc(v.reason)}</small></span>`
      : v.sellTo === 'trader' ? `<span class="sell trader">${esc(v.trader)}<small>${esc(v.reason)}</small></span>`
        : `<span class="muted">${esc(v.reason)}</span>`;
    const buy = a.cheapestBuy ? `${rub(a.cheapestBuy.priceRUB)}<br><small class="muted">${esc(a.cheapestBuy.trader)}${a.cheapestBuy.level ? ` LL${a.cheapestBuy.level}` : ''}</small>` : '<span class="muted">–</span>';
    return `<tr>
      <td><div class="item-cell">${item.icon ? `<img src="${esc(item.icon)}" alt="" loading="lazy">` : ''}<div><a href="${esc(item.wiki || '#')}" target="_blank" rel="noopener">${esc(item.name)}</a><br><small class="muted">${esc(item.shortName)} · ${item.slots} slot${item.slots > 1 ? 's' : ''}${item.offers != null ? ` · ${item.offers} offers` : ''}</small></div></div></td>
      <td class="num">${item.noFlea ? '<span class="muted">Not on flea</span>' : rub(a.fleaPrice)}${ch != null && !item.noFlea ? `<br><small class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${ch.toFixed(1)}% 48h</small>` : ''}${item.avg24h ? `<br><small class="muted">avg ${rub(item.avg24h)}</small>` : ''}</td>
      <td class="num">${a.fee != null ? rub(a.fee) : '–'}</td>
      <td class="num">${a.fleaNet != null ? rub(a.fleaNet) : '–'}</td>
      <td class="num">${a.bestTrader ? `${rub(a.bestTrader.priceRUB)}<br><small class="muted">${esc(a.bestTrader.trader)}</small>` : '<span class="muted">none</span>'}</td>
      <td>${sell}</td>
      <td class="num">${rub(a.perSlot)}</td>
      <td class="num">${buy}</td>
    </tr>`;
  }).join('');
}

// ---------------------------------------------------------------- settings tab
function fillSettings() {
  const f = $('#settings-form');
  for (const [k, v] of Object.entries(app.settings)) {
    const el = f.elements[k];
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
  }
  $('#follow-raid').checked = !!app.settings.followRaidMap;
  fillProfile();
}
function fillProfile() {
  const p = profile();
  $('#profile-mode').textContent = MODE_LABEL[app.mode] || app.mode;
  for (const el of document.querySelectorAll('#settings-form [data-profile]')) el.value = p[el.dataset.profile] ?? '';
}
function renderTrackerStatus() {
  const s = app.state;
  $('#logs-status').textContent = s.logs?.status === 'watching' ? `Watching ${s.logs.folder}${s.logs.session ? ` (${s.logs.session})` : ''}`
    : s.logs?.status === 'not-found' ? "Couldn't find the game's Logs folder. Paste its path above." : '';
  $('#shots-status').textContent = s.screenshots?.status === 'watching' ? `Watching ${s.screenshots.folder}`
    : s.screenshots?.status === 'not-found' ? `No screenshots folder yet at ${s.screenshots.folder}. It appears after your first in-game screenshot.` : '';
}
async function saveSetting(patch) {
  const res = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
  const oldMode = app.mode;
  app.settings = res.settings;
  if (res.mode) app.mode = res.mode;
  if (oldMode !== app.mode) await loadModeData();
  renderHeader();
  fillProfile();
  return res;
}
// Each mode is its own character. Picking one here switches everything to it.
async function switchMode(mode) {
  if (mode === app.mode) return;
  const res = await api('/api/mode', { method: 'POST', body: JSON.stringify({ mode }) });
  app.settings = res.settings;
  app.mode = res.mode;
  renderHeader();
  fillProfile();
  await loadModeData();
  if (typeof onModeChanged === 'function') onModeChanged();
  toast(`Switched to your ${MODE_LABEL[app.mode]} character.`);
}
$('#mode-select').addEventListener('change', e => switchMode(e.target.value).catch(err => { toast(`Couldn't switch: ${err.message}`, 'warn'); renderHeader(); }));
$('#settings-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const patch = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    patch[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  }
  const mine = {};
  for (const el of f.querySelectorAll('[data-profile]')) mine[el.dataset.profile] = el.value;
  patch.profiles = { [app.mode]: mine };
  const res = await saveSetting(patch);
  $('#settings-saved').textContent = res.restartNeeded ? 'Saved. Restart the app for phone access to change.' : 'Saved.';
  if (res.hotkey && typeof renderCaptureHint === 'function') { app.state.capture = { ...(app.state.capture || {}), hotkey: res.hotkey }; renderCaptureHint(); }
  setTimeout(() => ($('#settings-saved').textContent = ''), 4000);
  renderQuests(); drawOverlays();
});
$('#refresh-data').addEventListener('click', async () => {
  toast('Refreshing from tarkov.dev…');
  await api('/api/refresh', { method: 'POST', body: '{}' });
  await loadModeData();
  toast('Data refreshed.', 'good');
});
$('#reset-progress').addEventListener('click', async () => {
  if (!confirm(`Clear all quest progress for ${MODE_LABEL[app.mode]}? This can't be undone.`)) return;
  const res = await api('/api/progress/reset', { method: 'POST', body: JSON.stringify({ confirm: true, mode: app.mode }) });
  app.progress = res.tasks;
  renderQuests(); drawOverlays();
  toast('Quest progress cleared. Good luck this season.', 'good');
});

// ---------------------------------------------------------------- live updates
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onopen = () => $('#conn-dot').classList.add('on');
  es.onerror = () => $('#conn-dot').classList.remove('on');
  es.addEventListener('state', e => {
    const prev = app.state;
    app.state = JSON.parse(e.data);
    if (app.state.mode && app.state.mode !== app.mode) {
      app.mode = app.state.mode;
      fillProfile();
      loadModeData().then(() => { if (typeof onModeChanged === 'function') onModeChanged(); });
    }
    renderHeader();
    renderTrackerStatus();
    if (typeof renderCaptureHint === 'function') renderCaptureHint();
    if (typeof renderStashHint === 'function') renderStashHint();
    if (typeof lootHotkeyHint === 'function') lootHotkeyHint();
    if (app.settings.followRaidMap && app.state.currentMap && app.state.currentMap !== prev.currentMap && app.state.currentMap !== app.viewMap) showMap(app.state.currentMap);
    const p = app.state.position;
    if (p && JSON.stringify(p) !== JSON.stringify(prev.position)) {
      if (app.settings.followRaidMap && p.map && p.map !== app.viewMap) showMap(p.map); else drawOverlays();
      if (mapView.layers.me) mapView.map.panTo(mapView.layers.me.getLatLng());
      $('#position-hint').hidden = true;
    }
  });
  es.addEventListener('progress', e => {
    const d = JSON.parse(e.data);
    if (d.mode !== app.mode) return;
    app.progress = d.tasks;
    renderQuests(); drawOverlays();
  });
  es.addEventListener('toast', e => { const d = JSON.parse(e.data); toast(d.text, d.kind); });
  es.addEventListener('update', e => { app.update = JSON.parse(e.data); renderUpdate(); });
  es.addEventListener('capture', e => { if (typeof onCapture === 'function') onCapture(JSON.parse(e.data)); });
  es.addEventListener('captures-cleared', e => { if (typeof onCapturesCleared === 'function') onCapturesCleared(JSON.parse(e.data)); });
}

// ---------------------------------------------------------------- start
(async function init() {
  try {
    const boot = await api('/api/bootstrap');
    app.settings = boot.settings;
    app.state = boot.state;
    app.mode = boot.state.mode || boot.settings.gameMode;
    fillSettings();
    renderHeader();
    renderTrackerStatus();
    app.update = boot.update; app.version = boot.version; renderUpdate();
    const updatedFrom = sessionStorage.getItem('tf-updated-from');
    if (updatedFrom !== null) { sessionStorage.removeItem('tf-updated-from'); if (updatedFrom !== boot.version) toast(`Updated to Tarkov Friend ${boot.version}.`); }
    connectEvents();
    showTab(localStorage.getItem('tf-tab') || 'map');
    await loadModeData();
    if (app.settings.followRaidMap && app.state.currentMap) showMap(app.state.currentMap);
  } catch (err) {
    toast(/fetch failed|502/.test(err.message) ? "Couldn't reach tarkov.dev. Check your internet, then use Refresh data in Settings." : `Couldn't start: ${err.message}`, 'warn');
    console.error(err);
  }
})();

// ---------------------------------------------------------------- updates
function renderUpdate() {
  const u = app.update;
  if (!u) return;
  const badge = $('#update-badge');
  const busy = u.status === 'downloading' || u.status === 'installing';
  badge.hidden = !u.available && !busy;
  badge.disabled = busy;
  badge.textContent = u.status === 'downloading' ? `Downloading ${u.latest}... ${u.progress || 0}%`
    : u.status === 'installing' ? 'Restarting...'
    : `Update to ${u.latest}`;
  badge.title = u.canInstall ? 'Download and install the new version' : 'Open the download page';
  let text = `You have version ${u.current}.`;
  if (busy) text += ` Installing ${u.latest}; the app restarts in a moment.`;
  else if (u.available) text += ` Version ${u.latest} is ready.`;
  else if (u.latest) text += ' That is the newest one.';
  if (u.error) text += ` ${u.error}`;
  else if (u.checkedAt) text += ` Last checked ${new Date(u.checkedAt).toLocaleString()}.`;
  $('#update-status').textContent = text;
  $('#update-install').hidden = !u.available || busy;
  if (u.status === 'installing') waitForRestart();
}

async function startUpdate() {
  const u = app.update;
  if (!u?.available) return;
  if (!u.canInstall) { if (u.page) window.open(u.page, '_blank', 'noopener'); return; }
  if (app.state?.raid && !app.state.raid.ended && !confirm('You are in a raid. Update now anyway? The app restarts for a few seconds.')) return;
  try { await api('/api/update/install', { method: 'POST', body: '{}' }); toast(`Downloading Tarkov Friend ${u.latest}...`); }
  catch (err) { toast(err.message, 'warn'); }
}
$('#update-badge').addEventListener('click', startUpdate);
$('#update-install').addEventListener('click', startUpdate);
$('#update-check').addEventListener('click', async () => {
  $('#update-check').disabled = true;
  try { app.update = await api('/api/update/check', { method: 'POST', body: '{}' }); renderUpdate(); }
  finally { $('#update-check').disabled = false; }
});

// The new version takes over the same address; reload once it answers.
let restartWait = null;
function waitForRestart() {
  if (restartWait) return;
  const from = app.update?.current;
  sessionStorage.setItem('tf-updated-from', from || '');
  restartWait = setInterval(async () => {
    try {
      const r = await fetch('/api/version', { cache: 'no-store' });
      if (r.ok && (await r.json()).version !== from) { clearInterval(restartWait); location.reload(); }
    } catch { /* still restarting */ }
  }, 1500);
}
