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
  if (name === 'map') setTimeout(() => { wakeMap(); measureFloors(); }, 50);
  if (name === 'flea') $('#flea-search').focus();
  if (name === 'uses' && matchMedia('(hover: hover)').matches) $('#uses-search').focus({ preventScroll: true });
  localStorage.setItem('tf-tab', name);
}

// The user, Dec 27: Allergies only shows while the PvP season character is picked, Documents on every character until
// the season ends. Marks and counts stay where they are. An open tab that goes gives way to the map.
const SEASON_TABS = { allergies: () => app.mode === 'pvp-season', documents: () => !app.state.seasonOver };
function showSeasonTabs() {
  for (const [t, shows] of Object.entries(SEASON_TABS)) {
    const on = shows();
    const b = document.querySelector(`.tabs button[data-tab="${t}"]`);
    b.hidden = !on;
    if (!on && b.classList.contains('active')) showTab('map');
  }
}

// ---------------------------------------------------------------- data loading
// quiet: the hourly look for newer data. Nothing is touched unless tarkov.dev sent something since.
async function loadModeData({ quiet = false } = {}) {
  const m = app.mode;
  const [maps, tasks] = await Promise.all([api(`/api/maps?mode=${m}`), api(`/api/tasks?mode=${m}`)]);
  if (app.mode !== m) return; // switched character while this was loading: the newer load fills the page
  const at = `${m}:${maps.fetchedAt}:${tasks.fetchedAt}`;
  if (quiet && (at === app.dataAt || maps.stale || tasks.stale)) return;
  app.dataAt = at;
  if (quiet) dropMapCaches();
  const before = app.viewMap && JSON.stringify(metaFor(app.viewMap));
  app.maps = maps.maps;
  app.season = maps.season || null;
  app.meta = maps.meta;
  app.tasks = tasks.tasks;
  app.progress = tasks.progress;
  if (maps.stale || tasks.stale) toast("Couldn't reach tarkov.dev, showing saved data.", 'warn');
  fillMapSelect();
  fillQuestFilters();
  renderQuests();
  if (typeof onUsesQuests === 'function') onUsesQuests();
  if (!app.viewMap) app.viewMap = viewOf(localStorage.getItem('tf-map') || 'customs');
  // A newer maps list can change the open map's floors: build its pickers and drawing again.
  showMap(app.viewMap, !!before && before !== JSON.stringify(metaFor(app.viewMap)));
}

function renderHeader() {
  showSeasonTabs();
  if ($('#reset-progress')) $('#reset-progress').textContent = `Start my ${MODE_LABEL[app.mode] || ''} character fresh`;
  const s = app.state;
  const sel = $('#mode-select');
  if (sel.value !== app.mode) sel.value = app.mode;
  const auto = app.settings.followGameMode && app.state.detectedMode;
  sel.title = auto === app.mode ? `${MODE_LABEL[app.mode]}: the mode the game is in right now` : 'Each mode is its own character, with its own quests, level and prices';
  const rb = $('#raid-badge');
  if (raidShown(s.raid)) {
    const name = mapName(s.currentMap) || s.mapNameId || 'raid';
    const left = raidSecondsLeft(s.raid);
    rb.textContent = s.raid.live ? `In raid: ${name}${left != null ? ` · ${left > 0 ? `${fmtClock(left)} left` : 'time is up'}` : ''}` : `Loading: ${name}`;
    rb.className = `badge live${left != null && left < 300 ? ' late' : ''}`;
    rb.title = s.raid.live && left != null ? `Raid time counted from when the game started the raid (${s.raid.minutes} minutes on this map). It can be off by a few seconds.` : '';
  } else {
    rb.textContent = s.logs?.status === 'watching' ? 'Watching game logs' : (s.logs?.status === 'not-found' ? 'Game logs not found' : '');
    rb.className = 'badge muted';
  }
}

// Seconds of raid time left, or null when the clock or the map's raid length isn't known.
function raidSecondsLeft(raid) {
  if (!raid?.live || !raid.liveAt || !raid.minutes) return null;
  return Math.round((raid.liveAt + raid.minutes * 60000 - Date.now()) / 1000);
}
// Is there a raid to show? Not once he's out of it, and not for long after its clock ran out: the game ends every raid
// at zero, whether or not its log says so. The server waits longer, in case the map's raid length is out of date.
const TIME_UP_SHOWS = 120;
function raidShown(raid) {
  const left = raidSecondsLeft(raid);
  return !!raid && !raid.ended && (left == null || left > -TIME_UP_SHOWS);
}
function fmtClock(sec) { const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; }
setInterval(() => { if (app.state?.raid?.live && !app.state.raid.ended) { renderHeader(); if (typeof renderRaidPanel === 'function') renderRaidPanel(); } }, 1000);

// ---------------------------------------------------------------- map
const mapView = { map: null, layers: {}, metaKey: null, markersByTask: {}, placed: [], svgInner: null, floorTiles: [], floorSel: new Map(), buildings: [], svgEls: null, veils: [], pickers: null, wholePicker: null, ghost: null, ghostSvg: null };

function metaFor(normalizedName) {
  const groups = app.meta || [];
  let g = groups.find(x => x.normalizedName === normalizedName);
  // Night Factory and other variants share a drawing with their base map.
  if (!g) g = groups.find(x => normalizedName && normalizedName.includes(x.normalizedName) && x.maps?.some(m => m.projection === 'interactive'));
  return g?.maps?.find(m => m.projection === 'interactive') || blankMeta(normalizedName);
}
function apiMapFor(normalizedName) { return app.maps.find(m => m.normalizedName === normalizedName); }
// Maps shown as another map (the user, Dec 15: Night Factory is Factory, with Tagilla's night chance on his marker).
const SAME_MAP = { 'night-factory': 'factory', 'the-lab-dark': 'the-lab' };
// What each kind of raid is called on a merged map, for boss odds: [the map's own, the other's].
const RAID_WORDS = { factory: ['day', 'night'], 'the-lab': ['regular', 'Labs Dark'] };
const viewOf = n => SAME_MAP[n] || n;
// The map itself plus the maps shown as it.
const mapsOf = n => [apiMapFor(n), ...Object.keys(SAME_MAP).filter(k => SAME_MAP[k] === n).map(apiMapFor)].filter(Boolean);
function mapName(n) { return apiMapFor(n)?.name; }
// For quests, every map name the game uses for one playable map counts as that map: Night Factory is
// Factory, Lab (Dark) is The Lab and Ground Zero's tutorial is Ground Zero (the user, Dec 18: "we still
// have ground zero tutorial and night factory and labs dark" in the quest lists).
function questMapKey(n) { return SAME_MAP[n] || (/tutorial/i.test(n || '') ? String(n).replace(/-?tutorial/i, '') : n); }
function questMap(m) {
  if (!m) return m;
  const key = questMapKey(m.normalizedName);
  return key === m.normalizedName ? m : (apiMapFor(key) || m);
}
// Every playable map a quest names, once each.
function questMaps(t) {
  const seen = new Map();
  for (const m of [t.map, ...(t.objectives || []).flatMap(o => o.maps || [])]) {
    const q = questMap(m);
    if (q?.id && !seen.has(q.id)) seen.set(q.id, q);
  }
  return [...seen.values()];
}

function fillMapSelect() {
  const sel = $('#map-select');
  // Ground Zero's tutorial isn't a map he plays (the user, Dec 15).
  const usable = app.maps.filter(m => metaFor(m.normalizedName) && !/tutorial/i.test(m.normalizedName) && !SAME_MAP[m.normalizedName]).sort((a, b) => a.name.localeCompare(b.name));
  sel.innerHTML = usable.map(m => `<option value="${esc(m.normalizedName)}">${esc(m.name)}</option>`).join('');
  sel.value = app.viewMap || '';
}
$('#map-select').addEventListener('change', e => showMap(e.target.value));
// The map style picked stays picked next time the app opens.
// The user, Dec 18: Drawing is the default map style. Once, a remembered tarkov.dev pick (the old default) goes back to
// Drawing; after that his own picks are remembered as before.
try { if (!localStorage.getItem('tf-map-style-drawing-default')) { if (localStorage.getItem('tf-map-style') === 'plain') localStorage.setItem('tf-map-style', 'svg'); localStorage.setItem('tf-map-style-drawing-default', '1'); } } catch {}
$('#map-style').value = 'svg';
try { const st = localStorage.getItem('tf-map-style'); if (st && [...$('#map-style').options].some(o => o.value === st)) $('#map-style').value = st; } catch {}
$('#map-style').addEventListener('change', e => { try { localStorage.setItem('tf-map-style', e.target.value); } catch {} showMap(app.viewMap, true); });
const LAYER_KEYS = ['quests', 'available', 'pmc', 'scav', 'transits', 'bosses', 'cultists', 'untar', 'doors', 'switches', 'safes', 'caches', 'jackets', 'cabinets', 'valuables', 'bpdocs', 'puzzles', 'spawns', 'me', 'path', 'names'];
$('#follow-raid').addEventListener('change', e => saveSetting({ followRaidMap: e.target.checked }));
LAYER_KEYS.forEach(k => $(`#layer-${k}`).addEventListener('change', () => { localStorage.setItem(`tf-layer-${k}`, $(`#layer-${k}`).checked); drawOverlays(); }));
// v0.26.1: "quests I could take" starts off again once, since it listed quests the user didn't have (Dec 18).
if (!localStorage.getItem('tf-layer-available-reset')) { localStorage.removeItem('tf-layer-available'); localStorage.setItem('tf-layer-available-reset', '1'); }
// Each kind of loot has its own box since v0.72 (the user, Dec 31). Before, one box held them all: each starts as that one was.
const LOOT_LAYERS = { safes: 'safe', caches: 'cache', jackets: 'jacket', cabinets: 'cabinet' };
for (const k of Object.keys(LOOT_LAYERS)) if (localStorage.getItem(`tf-layer-${k}`) == null && localStorage.getItem('tf-layer-loot') != null) localStorage.setItem(`tf-layer-${k}`, localStorage.getItem('tf-layer-loot'));
LAYER_KEYS.forEach(k => { const v = localStorage.getItem(`tf-layer-${k}`); if (v != null) $(`#layer-${k}`).checked = v === 'true'; });
if (localStorage.getItem('tf-valuables-min')) $('#valuables-min').value = localStorage.getItem('tf-valuables-min');
$('#valuables-min').addEventListener('change', () => { localStorage.setItem('tf-valuables-min', $('#valuables-min').value); drawOverlays(); });
$('#bpdocs-type').addEventListener('change', () => { localStorage.setItem('tf-bpdocs-type', $('#bpdocs-type').value); drawOverlays(); });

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

// On a phone the sidebar (map picker, layers, extracts, quests) opens over the map with this button.
function showMapOptions(on) {
  $('#tab-map').classList.toggle('options-open', on);
  $('#map-options').textContent = on ? 'Close' : 'Map options';
}
$('#map-options').addEventListener('click', () => showMapOptions(!$('#tab-map').classList.contains('options-open')));

// ---------------------------------------------------------------- floors
// tarkov.dev's map drawings come with floors (layers). Each floor covers a height range, sometimes only
// inside named building outlines. Where a floor has no outlines (Shoreline's Resort, Streets), the
// outlines come from where that floor is drawn. Every building gets its own floor picker on the map,
// next to it, so picking the Resort's 2nd floor leaves the rest of the map alone.
const floorsOf = meta => meta?.layers || [];
const rectOf = b => ({ x0: Math.min(b[0][0], b[1][0]), x1: Math.max(b[0][0], b[1][0]), z0: Math.min(b[0][1], b[1][1]), z1: Math.max(b[0][1], b[1][1]) });
const inBox = (p, r, pad = 0) => p.x >= r.x0 - pad && p.x <= r.x1 + pad && p.z >= r.z0 - pad && p.z <= r.z1 + pad;
const boxesNear = (a, b, gap) => a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 && a.z0 - gap <= b.z1 && b.z0 - gap <= a.z1;
const joinBox = (a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) });
const inArea = (p, e) => !e.bounds?.length || e.bounds.some(b => inBox(p, rectOf(b)));
const BELOW = /under|basement|tunnel|garage|technical|bunker|sewer/i;
// The floor a spot is on, among the given floors: the first whose height range holds it, or -1 (ground).
function floorOf(meta, p, among) {
  if (!p || !Number.isFinite(p.y)) return -1;
  const ls = floorsOf(meta);
  for (const i of among ?? ls.keys()) {
    if ((ls[i]?.extents || []).some(e => { const h = e.height || [-Infinity, Infinity]; return p.y >= h[0] && p.y < h[1] && inArea(p, e); })) return i;
  }
  return -1;
}
// Floors named the way players name them where tarkov.dev counts differently (the user's community maps,
// Dec 15): Interchange's ground level is the parking garage, and the mall's floors above it are 1F and 2F.
const FLOOR_NAMES = {
  interchange: { '': ['Parking', 'P'], '2nd Floor': ['1st Floor', '1F'], '3rd Floor': ['2nd Floor', '2F'] },
  'the-lab': { '': ['1st Level', '1F'], 'Second Level': ['2nd Level', '2F'], Technical: ['Technical Level', 'Tech'] },
  // Icebreaker's decks numbered and named as on re3mr's deck map that the user uses (Dec 23); tarkov.dev counts one lower.
  icebreaker: { '': ['1 · Infirmary', '1'], 'Helipad (1)': ['2 · Helipad', '2'], 'Gym/Canteen (2)': ['3 · Gym and canteen', '3'],
    'Archives (3)': ['4 · Accommodation (archives)', '4'], 'Conference Room (4)': ['5 · Accommodation (conference room)', '5'],
    'Cabins (5)': ['6 · Accommodation (cabins)', '6'], "Officers' Deck (6)": ['7 · Officers deck', '7'],
    'Stairs (blocked) (7)': ['8 · Stairs (blocked)', '8'], 'Bridge (8)': ['9 · Bridge', '9'], 'Bridge Roof (9)': ['10 · Bridge roof', '10'],
    'Storage/Security (-1)': ['0 · Storage and security', '0'], 'Fuel Pumps (-2)': ['-1 · Fuel pumps', '-1'], 'Engine Room (-3)': ['-2 · Engine room', '-2'] },
  // End of the Line: the levels as the signs in the bunker number them, which count down on the way up (Dec 29).
  'end-of-the-line': { '': ['Depot · Railway and truck halls', 'Dep'], Catwalks: ['Catwalks over the railway', 'Cat'], TerraGroup: ['TerraGroup · Laboratories', 'TG'],
    'Level 03': ['Level 03 · Living quarters', 'L3'], 'Ramps 03-02': ['Ramps between 03 and 02', '3-2'], 'Level 02': ['Level 02 · Medical and archive', 'L2'],
    'Ramps 02-01': ['Ramps between 02 and 01', '2-1'], 'Level 01': ['Level 01 · Upper tunnels', 'L1'] },
};
const renamed = (meta, i, b) => (meta === metaFor(app.viewMap) ? (b?.floorNames || FLOOR_NAMES[app.viewMap])?.[i < 0 ? '' : floorsOf(meta)[i]?.name] : null);
const floorName = (meta, i, b) => renamed(meta, i, b)?.[0] || (i < 0 ? groundName(meta) : floorsOf(meta)[i]?.name || 'Ground level');
const groundName = meta => (floorsOf(meta).some(l => /^2nd/i.test(l.name)) ? '1st Floor' : 'Ground level');
function floorShort(meta, i, b) {
  if (renamed(meta, i, b)) return renamed(meta, i, b)[1];
  if (i < 0) return floorsOf(meta).some(l => /^2nd/i.test(l.name)) ? '1F' : 'G';
  const n = floorsOf(meta)[i]?.name || '';
  const d = n.match(/^(\d+)/);
  return d ? `${d[1]}F` : BELOW.test(n) && /under/i.test(n) ? 'UG' : n.slice(0, 3);
}
// Top floor first, ground, then floors below ground.
function floorOrder(meta, floors) {
  const ls = floorsOf(meta);
  const low = i => Math.min(...(ls[i].extents || []).map(e => (e.height || [0])[0]));
  // A floor lower than the ground floor's own heights goes below it, whatever its name (Icebreaker's engine room).
  const g0 = meta?.heightRange?.[0], under = i => BELOW.test(ls[i].name) || (Number.isFinite(g0) && low(i) < g0);
  const up = floors.filter(i => !under(i)).sort((a, b) => low(b) - low(a));
  const down = floors.filter(under).sort((a, b) => low(b) - low(a));
  return [...up, -1, ...down];
}

// Buildings from outlines tarkov.dev names, plus parts of floor drawings (svgParts: { floor, box }).
// Floors with no outline and no drawing cover the whole map, with one picker in the map's corner.
//  1. Shapes of floors with no outline join when less than 20 m apart (the Resort, Factory). Outlines join
//     a building they mostly overlap, or one with the same name nearby; outlines that only sit close
//     stay apart, so a 4-floor building next to a 1-floor bunker gets its own picker.
//  2. Shapes of outlined floors go to the building around them. An outline that holds several
//     separate drawn buildings (Streets' blocks) splits into one building each.
//  3. A building whose floors show nothing of their own (no drawing for it and no picture either) loses
//     its picker; its markers count as ground level. So do places on the map's FLOOR_FIXES list.
//     In the Drawing style, a floor with no drawing for that building shows its picture instead.
//  4. Buildings less than 12 m apart with the same floors share one picker.
const GAP = 20, NEAR = 12, SPLIT_GAP = 8, FLOOR_MIN_AREA = 20, HUGE = 160;
// Places whose floors tarkov.dev outlines but that have no real upstairs or downstairs (the user, Dec 15).
// Extracts tarkov.dev lists that aren't extracts in the game (the user, Dec 15: Factory's Gate 2 is only a door).
// move: an extract's label put where players find it (the user, Dec 15: Customs' ZB-1011 at its stairs, in the
// small hut east of the pump station, not on an underground floor of its own).
// switches: ones to pull that tarkov.dev has under another name. What else an extract needs is in extractneeds.js.
// old: ones tarkov.dev still has at the very spot of a newer one, where they covered it (Dec 27: four lists of Shoreline's
// extracts have Climber's Trail and neither of these). They show only when the game's own list names them.
const EXTRACT_FIXES = { factory: { drop: ['gate 2'] }, shoreline: { old: ['cliff descent', 'rock passage'] }, customs: { move: { 'zb-1011': [633, -133.3] },
  // tarkov.dev spells this switch ZB-013 and its data hangs it on every Customs extract, so it is set here.
  switches: { 'zb-1013': ['ZB-013 Power Switch'] } },
  // Interchange's saferoom: the mall's power must be on before its panel works.
  interchange: { switches: { 'saferoom exfil': ['Mall Main Power Switch'] } } };
const isOldExtract = e => (EXTRACT_FIXES[app.viewMap]?.old || []).includes((e.name || '').toLowerCase());
// A drop is a tarkov.dev outline name, or { name, at: [x, z] } for just the outline of that name near there.
// Customs, the user Dec 15: the scav checkpoint, the small building west of the boiler, the old construction
// annex and the long building by the skeleton have too little upstairs to need a picker.
const FLOOR_FIXES = {
  customs: { drop: ['zb-1012', 'chemical warehouse sniper scav', 'old gas', 'scav checkpoint', 'construction 2nd',
    { name: 'mechanic', at: [108, -86] }, { name: 'skeleton', at: [202, -14] },
    // The user, Dec 15: the pump station by ZB-1011 and the long warehouse west of it need no floors, nor the extract.
    'pump 2nd', 'zb-1011', 'dead scav warehouse'] },
  // Reserve (the user, Dec 15): the sniper towers, the checkpoint fence tower and the scav lands building.
  reserve: { drop: ['towers', 'checkpoint fence tower', 'scav lands'] },
};
// Buildings set by hand, each with its own picker and name on the map (the user, Dec 15: Reserve by chess
// piece, as on Jindouz's community map). from: tarkov.dev outline names whose floors it takes;
// box (game metres x0, z0, x1, z1) where one outline holds two buildings, from where tarkov.dev's floor
// pictures draw each. A floor stays only where the traced drawing shows something inside the box.
// floorNames: what players call each floor of that building, where tarkov.dev counts differently. Reserve
// (the user, Dec 15): the ground level is 1F, US style, with a drawn ground-floor plan, and tarkov.dev's
// "2nd Floor" is 2F. whole: one picker in the map's corner for the whole map.
const CHESS_FLOORS = { '': ['1st Floor (ground)', '1F'], '2nd Floor': ['2nd Floor', '2F'], '3rd Floor': ['3rd Floor', '3F'], '4th Floor': ['4th Floor', '4F'], '5th Floor': ['5th Floor', '5F'] };
const BUILDING_PLAN = {
  reserve: [
    { name: 'White King', from: ['white king'], box: [-81, -16, -22, 39], floorNames: CHESS_FLOORS },
    { name: 'White Bishop', from: ['white bishop'], box: [-91, -49, -48, -17], floorNames: CHESS_FLOORS },
    { name: 'Black Bishop', from: ['black bishop'], box: [-177, -38, -104, 5], floorNames: CHESS_FLOORS },
    { name: 'White Pawn', from: ['pawns'], box: [-132, 73, -78, 104], floorNames: CHESS_FLOORS },
    { name: 'Black Pawn', from: ['pawns'], box: [-180, 24, -149, 79], floorNames: CHESS_FLOORS },
    { name: 'White Knight', from: ['knights'], box: [64, -52, 98, -11], floorNames: CHESS_FLOORS },
    { name: 'Black Knight', from: ['knights'], box: [-2, -34, 31, 13], floorNames: CHESS_FLOORS },
    // The Dome's 5th floor (the radar deck, the user's map Dec 23) and the train depot's 3rd are the app's own drawing.
    { name: 'Dome', from: ['dome'], floorNames: CHESS_FLOORS, layers: ['2nd Floor', '3rd Floor', '4th Floor', '5th Floor'] },
    { name: 'Train depot', from: ['train depot'], floorNames: CHESS_FLOORS, layers: ['2nd Floor', '3rd Floor'] },
    // Every tunnel and bunker under the map in one view (the user, Dec 15: only some bunkers showed).
    { name: 'Underground', from: ['storage bunker', 'command bunkers', 'D2', 'dome tunnels', 'bunker hermetic door bunkers', 'E1 bunkers', 'bunkers'],
      label: false, under: true, check: false, whole: true, floorNames: { '': ['Surface', 'Surface'], Bunkers: ['Underground (all tunnels and bunkers)', 'UG'] } },
  ],
  // Customs (the user, Dec 15): the boiler and warehouse 17 drawn from his community plan of both; warehouse 17's
  // picker covers only that building, so the small building south of it has no upstairs.
  // Streets (the user, Dec 23: "streets every building"): buildings whose upper floors tarkov.dev doesn't draw;
  // their floors are the app's own (tools/streets-floors.py), placed from his map by eye on tarkov.dev's outlines.
  'streets-of-tarkov': [
    { name: 'Cardinal B5', from: [], box: [40, -81, 71, -39], layers: ['2nd Floor', '3rd Floor'] },
    { name: 'D3', from: [], box: [33, 382, 56, 409], layers: ['2nd Floor'] },
  ],
  customs: [
    { name: 'Boiler', from: ['boiler', 'boiler room'], box: [84, -102, 154, -33], label: false },
    { name: 'Warehouse 17', from: ['warehouse 17'], box: [19, -95, 76, -35], label: false },
  ],
};
const shapeCentre = sh => { const o = Array.isArray(sh[0][0]) ? sh[0] : sh; return { x: o.reduce((t, q) => t + q[0], 0) / o.length, z: o.reduce((t, q) => t + q[1], 0) / o.length }; };
const ringArea = o => Math.abs(o.reduce((t, q, i) => { const r = o[(i + 1) % o.length]; return t + q[0] * r[1] - r[0] * q[1]; }, 0) / 2);
// Whether a traced floor draws anything inside a box (true when that floor was never traced).
function tracedShows(floor, box) {
  const list = (window.TRACED_FLOORS || []).filter(t => t.map === app.viewMap && t.floor === floor);
  if (!list.length) return true;
  return list.flatMap(t => t.shapes).filter(sh => inBox(shapeCentre(sh), box, 4)).reduce((t, sh) => t + ringArea(sh[0]), 0) >= FLOOR_MIN_AREA;
}
function plannedBuildings(meta, svgParts = []) {
  const ls = floorsOf(meta), out = [];
  for (const p of BUILDING_PLAN[app.viewMap] || []) {
    const bounds = [];
    ls.forEach((l, i) => { for (const e of l.extents || []) for (const b of e.bounds || []) if (p.from.includes(b[2])) bounds.push({ i, r: rectOf(b) }); });
    // A building tarkov.dev draws no upper floor for (Streets, Dec 23) names its floors itself (layers).
    if (!bounds.length && !p.layers) continue;
    // Those floors are the app's own drawing, so the tarkov.dev map style has nothing to show for them: no picker.
    if (p.layers && mapView.plain) continue;
    const box = p.box ? { x0: p.box[0], z0: p.box[1], x1: p.box[2], z1: p.box[3] } : bounds.map(b => b.r).reduce(joinBox);
    const floors = p.layers ? new Set(ls.map((l, i) => (p.layers.includes(l.name) ? i : -1)).filter(i => i >= 0))
      : new Set(bounds.filter(b => overlapArea(b.r, box) > 0 && (p.check === false || tracedShows(ls[b.i].name, box))).map(b => b.i));
    const parts = svgParts.map((sp, i) => [sp, i]).filter(([sp]) => floors.has(sp.floor) && inBox({ x: (sp.box.x0 + sp.box.x1) / 2, z: (sp.box.z0 + sp.box.z1) / 2 }, box, 2)).map(([, i]) => i);
    if (floors.size) out.push({ box, floors, names: [p.name], parts, outline: true, label: p.label !== false, under: !!p.under, whole: !!p.whole, floorNames: p.floorNames });
  }
  return out;
}
const boxArea = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.z1 - b.z0);
const overlapArea = (a, b) => boxArea({ x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), z0: Math.max(a.z0, b.z0), z1: Math.min(a.z1, b.z1) });
const mostlyOver = (a, b) => { const small = Math.min(boxArea(a), boxArea(b)); return small > 0 && overlapArea(a, b) >= 0.3 * small; };
// Maps whose floors all cover most of the map: one floor picker for the whole map (Labs: 2F, 1F, Tech).
const ONE_PICKER = new Set(['the-lab']);
// Maps where the floor picker shows one floor's markers only and hides the rest, so the floor picked reads
// on its own: Labs (the user, Dec 15), and Icebreaker, whose 13 decks stack on one hull (the user, Dec 23: the
// picker didn't change the layers, every deck's marks still showed faded on top of each other).
const ONE_FLOOR_MARKERS = new Set(['the-lab', 'icebreaker', 'end-of-the-line']);
// Maps whose sprawling groups split into blocks, with garages below not tying blocks together.
const SPLIT_BY_LEVEL = new Set(['streets-of-tarkov']);
function buildBuildings(meta, svgParts = [], svgPending = new Set()) {
  const ls = floorsOf(meta);
  const free = freeSvgFloorsOf(meta);
  const wide = new Set();
  const planned = new Set((BUILDING_PLAN[app.viewMap] || []).flatMap(p => p.from));
  const drawnFloors = new Set(svgParts.map(s => s.floor));
  const mk = (box, floor, name, part) => ({ box: { ...box }, floors: new Set([floor]), names: name ? [name] : [], parts: part != null ? [part] : [], outline: part == null });
  const join = (a, g) => { a.box = joinBox(a.box, g.box); g.floors.forEach(f => a.floors.add(f)); a.names.push(...g.names); a.parts.push(...g.parts); a.outline = a.outline && g.outline; };
  const settle = (groups, fits) => {
    for (let changed = true; changed;) {
      changed = false;
      const out = [];
      for (const g of groups) { const hit = out.find(o => fits(o, g)); if (hit) { join(hit, g); changed = true; } else out.push(g); }
      groups = out;
    }
    return groups;
  };
  // 1. Drawn floors with no outline, then outlines.
  let groups = settle(svgParts.map((s, i) => [s, i]).filter(([s]) => free.has(s.floor)).map(([s, i]) => mk(s.box, s.floor, null, i)), (a, b) => boxesNear(a.box, b.box, GAP));
  const outlines = [];
  ls.forEach((l, i) => {
    for (const e of l.extents || []) {
      if (e.bounds?.length && !ONE_PICKER.has(app.viewMap)) { for (const b of e.bounds) if (!planned.has(b[2])) outlines.push(mk(rectOf(b), i, typeof b[2] === 'string' ? b[2] : null)); }
      else if (!drawnFloors.has(i) && !svgPending.has(i)) wide.add(i);
    }
  });
  const sameName = (a, b) => a.names.some(n => b.names.includes(n)) && boxesNear(a.box, b.box, GAP);
  groups = settle([...groups, ...outlines], (a, b) => mostlyOver(a.box, b.box) || (a.outline && b.outline && sameName(a, b)));
  // 2. Shapes of outlined floors: the smallest building around them that has that floor.
  const area = new Map(groups.map(g => [g, new Map()]));
  const add = (g, s) => area.get(g).set(s.floor, (area.get(g).get(s.floor) || 0) + boxArea(s.box));
  svgParts.forEach((s, i) => {
    if (free.has(s.floor)) { const g = groups.find(x => x.parts.includes(i)); if (g) add(g, s); return; }
    const c = { x: (s.box.x0 + s.box.x1) / 2, z: (s.box.z0 + s.box.z1) / 2 };
    const g = groups.filter(x => x.floors.has(s.floor) && inBox(c, x.box, 3)).sort((x, y) => boxArea(x.box) - boxArea(y.box))[0];
    if (g) { g.parts.push(i); add(g, s); }
  });
  // 2b. One outline around several separate drawn buildings splits into them; scraps join the nearest.
  groups = groups.flatMap(g => {
    // Free-floor groups split too when they sprawl (Streets' blocks chained into one, the user Dec 15).
    // Only Streets splits this way; elsewhere (Ground Zero, the Resort, Customs) a building's floors above
    // and below ground stay on one picker, as before v0.12.0 (the user, Dec 15).
    const streets = SPLIT_BY_LEVEL.has(app.viewMap);
    const huge = streets && (g.box.x1 - g.box.x0 > HUGE || g.box.z1 - g.box.z0 > HUGE);
    if (!(g.outline || huge) || g.parts.length < 2) return [g];
    const idx = g.parts;
    const root = idx.map((_, k) => k);
    const find = k => (root[k] === k ? k : (root[k] = find(root[k])));
    // Floors below ground (a parking garage under a block) don't tie the buildings above together.
    const low = k => streets && BELOW.test(ls[svgParts[idx[k]].floor]?.name || '');
    for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) if (low(a) === low(b) && boxesNear(svgParts[idx[a]].box, svgParts[idx[b]].box, SPLIT_GAP)) root[find(a)] = find(b);
    const byRoot = new Map();
    idx.forEach((i, k) => { const r = find(k); (byRoot.get(r) || byRoot.set(r, []).get(r)).push(i); });
    let clusters = [...byRoot.values()].map(list => ({ list, box: list.map(i => svgParts[i].box).reduce(joinBox), size: list.reduce((t, i) => t + boxArea(svgParts[i].box), 0) }));
    const big = clusters.filter(c => c.size >= FLOOR_MIN_AREA * 2);
    if (big.length < 2) return [g];
    const mid = b => ({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2 });
    for (const c of clusters.filter(c => !big.includes(c))) {
      const m = mid(c.box);
      const near = big.slice().sort((a, b) => { const p = mid(a.box), q = mid(b.box); return (p.x - m.x) ** 2 + (p.z - m.z) ** 2 - ((q.x - m.x) ** 2 + (q.z - m.z) ** 2); })[0];
      near.list.push(...c.list); near.box = joinBox(near.box, c.box);
    }
    // Floors with no drawing at all here (pictures only) stay with every piece.
    const drawnHere = new Set(idx.map(i => svgParts[i].floor));
    return big.map(c => {
      const ng = { box: c.box, floors: new Set([...c.list.map(i => svgParts[i].floor), ...[...g.floors].filter(f => !drawnHere.has(f))]), names: [...g.names], parts: c.list, outline: true };
      const a = new Map();
      for (const i of c.list) a.set(svgParts[i].floor, (a.get(svgParts[i].floor) || 0) + boxArea(svgParts[i].box));
      area.set(ng, a);
      return ng;
    });
  });
  // 3. Buildings that show nothing of their own lose their picker.
  const fix = FLOOR_FIXES[app.viewMap] || {};
  const dropped = [];
  groups = groups.filter(g => {
    const mid = { x: (g.box.x0 + g.box.x1) / 2, z: (g.box.z0 + g.box.z1) / 2 };
    const named = (fix.drop || []).find(n => typeof n === 'string' ? g.names.some(x => x.toLowerCase() === n)
      : g.names.some(x => x.toLowerCase() === n.name) && Math.hypot(mid.x - n.at[0], mid.z - n.at[1]) < 15);
    // A floor counts where the drawing draws it for this building, or where it has a picture of its own
    // (shown in both styles: Reserve's bunkers and Customs' oilrig & panda building have only pictures).
    const shows = !svgParts.length || [...g.floors].some(f => (area.get(g).get(f) || 0) >= FLOOR_MIN_AREA || ls[f].tilePath);
    if (named || !shows) { dropped.push({ names: [...new Set(g.names)], at: `${Math.round((g.box.x0 + g.box.x1) / 2)},${Math.round((g.box.z0 + g.box.z1) / 2)}`, why: named ? 'on the fix list' : 'nothing of its own drawn' }); return false; }
    return true;
  });
  // 4. Neighbours with the same floors share a picker.
  const sameFloors = (a, b) => a.floors.size === b.floors.size && [...a.floors].every(f => b.floors.has(f));
  const sprawls = b => b.x1 - b.x0 > HUGE || b.z1 - b.z0 > HUGE;
  groups = settle(groups, (a, b) => sameFloors(a, b) && boxesNear(a.box, b.box, NEAR) && !sprawls(joinBox(a.box, b.box)));
  groups = [...plannedBuildings(meta, svgParts), ...groups];
  mapView.droppedBuildings = dropped;
  // Every building gets its own key, even when two share a name, so each picker changes only its own.
  const used = new Set();
  const blds = groups.map(g => {
    const floors = [...g.floors];
    const base = g.names[0] || `${Math.round(g.box.x0)},${Math.round(g.box.z0)}`;
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base} #${n}`;
    used.add(key);
    const drawn = {};
    for (const i of g.parts) { const sp = svgParts[i]; if (sp) drawn[sp.floor] = (drawn[sp.floor] || 0) + boxArea(sp.box); }
    return { key, name: g.names[0] || null, names: [...new Set(g.names)], box: g.box, floors, order: floorOrder(meta, floors), parts: g.parts, drawn, label: !!g.label, planned: g.label != null, under: !!g.under, ...(g.whole ? { whole: true } : {}), floorNames: g.floorNames };
  });
  if (wide.size) { const floors = [...wide]; blds.push({ key: '*', whole: true, floors, order: floorOrder(meta, floors), parts: [] }); }
  // A building drawn by hand whose tarkov.dev picker box covers only part of it (Customs' big red): the box grows to
  // the whole drawing, so the shade over the other floors covers all of it.
  for (const b of blds) {
    if (b.whole) continue;
    for (const t of (window.TRACED_FLOORS || []).filter(t => t.map === app.viewMap && t.bare && !t.whole)) {
      if (inBox({ x: (t.box[0] + t.box[2]) / 2, z: (t.box[1] + t.box[3]) / 2 }, b.box)) b.box = joinBox(b.box, { x0: t.box[0], z0: t.box[1], x1: t.box[2], z1: t.box[3] });
    }
  }
  for (const b of blds) {
    if (!mapView.floorSel.has(b.key)) mapView.floorSel.set(b.key, b.floors.find(i => ls[i].show) ?? -1);
  }
  return blds;
}
// Several buildings' outlines can overlap: a point belongs to the one that has a floor at its height.
function buildingAt(p) {
  if (!p) return null;
  const meta = metaFor(app.viewMap);
  const around = mapView.buildings.filter(b => !b.whole && inBox(p, b.box, 2));
  return around.find(b => floorOf(meta, p, b.floors) >= 0) || mapView.buildings.find(b => b.whole && floorOf(meta, p, b.floors) >= 0) || around[0] || mapView.buildings.find(b => b.whole) || null;
}
function floorAt(meta, p) {
  const b = buildingAt(p);
  if (!b) return { b: null, f: -1 };
  // A loot spot right at the line between two floors, listed in marker-floors.js, goes on the floor its
  // drawing shows it on (the user, Dec 22: every spot in the right place).
  const fix = p && (window.MARKER_FLOORS?.[app.viewMap] || []).find(([x, z, y]) => Math.abs(x - p.x) < 0.05 && Math.abs(z - p.z) < 0.05 && Math.abs(y - p.y) < 0.05);
  if (fix) {
    const i = fix[3] === 'ground' ? -1 : floorsOf(meta).findIndex(l => l.name === fix[3]);
    if (i === -1 || b.floors.includes(i)) return { b, f: i };
  }
  return { b, f: floorOf(meta, p, b.floors) };
}
function offFloor(meta, p) {
  const { b, f } = floorAt(meta, p);
  return !!b && f !== mapView.floorSel.get(b.key);
}
// Reserve's Underground view (the user, Dec 15): with the map-wide Underground button on, only the tunnels,
// bunkers and what is in them show; every surface building, its picker, name and markers are hidden.
function undergroundView() {
  const b = mapView.buildings.find(x => x.whole && x.names?.includes('Underground'));
  const sel = b ? mapView.floorSel.get(b.key) : undefined;
  return b && sel != null && sel >= 0 ? { b, sel } : null;
}
// The floor a building shows: surface buildings show nothing of their own while the Underground view is on.
function shownFloor(b, ug = undergroundView()) { return ug && !b.whole ? -1 : mapView.floorSel.get(b.key); }
function setBuildingFloor(key, i) {
  mapView.floorSel.set(key, i);
  applyFloorDrawing();
  applyFloorDim();
  drawFloorPickers();
}

// Where each floor is drawn: the outline of every shape in that floor's drawing, in game metres.
// Needs the drawing on screen (it may be invisible); shapes bigger than 40% of the map are backdrops.
function measureSvgParts(meta, inner) {
  const map = mapView.map, ls = floorsOf(meta);
  const rect = map.getContainer().getBoundingClientRect();
  if (!rect.width || !inner.getScreenCTM()) return null;
  const toGame = (x, y) => { const ll = map.containerPointToLatLng([x - rect.left, y - rect.top]); return { x: ll.lng, z: ll.lat }; };
  const mapBox = rectOf(meta.svgBounds || meta.bounds);
  const maxW = (mapBox.x1 - mapBox.x0) * 0.4, maxH = (mapBox.z1 - mapBox.z0) * 0.4;
  const parts = [], els = [];
  const groups = [...inner.children].filter(c => c.nodeName === 'g' && c.id);
  ls.forEach((l, i) => {
    if (!l.svgLayer) return;
    for (const g of groups.filter(g => g.id === l.svgLayer || g.dataset.keepWithGroup === l.svgLayer)) {
      for (const el of g.querySelectorAll('path,rect,polygon,polyline,circle,ellipse,line,use,image,text')) {
        let bb, m;
        try { bb = el.getBBox(); m = el.getScreenCTM(); } catch { continue; }
        if (!m || (!bb.width && !bb.height)) { els.push({ el, floor: i, part: -1 }); continue; }
        const pts = [[bb.x, bb.y], [bb.x + bb.width, bb.y], [bb.x, bb.y + bb.height], [bb.x + bb.width, bb.y + bb.height]]
          .map(([x, y]) => toGame(m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f));
        const box = { x0: Math.min(...pts.map(q => q.x)), x1: Math.max(...pts.map(q => q.x)), z0: Math.min(...pts.map(q => q.z)), z1: Math.max(...pts.map(q => q.z)) };
        if (box.x1 - box.x0 > maxW || box.z1 - box.z0 > maxH) { els.push({ el, floor: i, part: -1, big: box }); continue; }
        els.push({ el, floor: i, part: parts.length });
        parts.push({ floor: i, box });
      }
    }
  });
  return { parts, els };
}
// Floors with a drawing of their own; those with no outline from tarkov.dev wait for it to be measured.
const svgFloorsOf = meta => new Set(meta?.svgPath ? floorsOf(meta).map((l, i) => (l.svgLayer ? i : -1)).filter(i => i >= 0) : []);
const freeSvgFloorsOf = meta => new Set([...svgFloorsOf(meta)].filter(i => (floorsOf(meta)[i].extents || []).some(e => !e.bounds?.length)));
function measureFloors() {
  const meta = metaFor(app.viewMap);
  const inner = mapView.svgInner || mapView.ghostSvg;
  if (!inner || mapView.svgEls || !svgFloorsOf(meta).size) return;
  // Hidden shapes can't be measured, so show them all for a moment.
  inner.querySelectorAll('.tf-hidden-layer').forEach(e => e.classList.remove('tf-hidden-layer'));
  const got = measureSvgParts(meta, inner);
  if (!got) { applyFloorDrawing(); return; }
  const partBld = new Map();
  mapView.buildings = buildBuildings(meta, got.parts);
  mapView.buildings.forEach(b => b.parts.forEach(i => partBld.set(i, b.key)));
  // A floor's big backdrop (Factory's tunnel floor) belongs to the building with that floor that covers
  // most of it; backdrops that no one building mostly covers stay hidden.
  const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.z1 - b.z0);
  const overlap = (a, b) => area({ x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), z0: Math.max(a.z0, b.z0), z1: Math.min(a.z1, b.z1) });
  const backdropOf = e => {
    const best = mapView.buildings.filter(b => !b.whole && b.floors.includes(e.floor)).map(b => [b, overlap(e.big, b.box)]).sort((x, y) => y[1] - x[1])[0];
    return best && best[1] >= area(e.big) * 0.5 ? best[0].key : null;
  };
  mapView.svgEls = got.els.map(e => ({ ...e, key: e.big ? backdropOf(e) : partBld.get(e.part) ?? null }));
  // In the picture style the drawing stays, showing only floors that have no pictures of their own.
  mapView.ghost?.getElement()?.classList.remove('tf-ghost');
  applyFloorDrawing();
  applyFloorDim();
  drawFloorPickers();
}

function applyFloorDrawing() {
  const meta = metaFor(app.viewMap);
  const ls = floorsOf(meta);
  const map = mapView.map;
  const inner = mapView.svgInner;
  const drawing = inner || mapView.ghostSvg;
  const drawnFloors = new Set();
  if (drawing) {
    for (const g of [...drawing.children].filter(c => c.nodeName === 'g' && c.id && c.id !== 'tf-veils')) {
      const keep = g.dataset.keepWithGroup;
      const fi = ls.findIndex(l => l.svgLayer && (g.id === l.svgLayer || keep === l.svgLayer));
      if (fi < 0) { g.classList.toggle('tf-hidden-layer', !inner || !(g.id === meta.svgLayer || keep === meta.svgLayer)); continue; }
      const measured = mapView.svgEls && svgFloorsOf(meta).has(fi);
      // Measured drawings show shape by shape; outlined floors show when any of their buildings picks them.
      const on = measured || mapView.buildings.some(b => b.floors.includes(fi) && shownFloor(b) === fi);
      g.classList.toggle('tf-hidden-layer', !on);
      if (on) drawnFloors.add(fi);
    }
    const pictured = key => { const b = mapView.buildings.find(x => x.key === key); return b && !b.whole && (b.drawn?.[mapView.floorSel.get(key)] || 0) < FLOOR_MIN_AREA; };
    const selOf = key => { const b = mapView.buildings.find(x => x.key === key); return b ? shownFloor(b) : mapView.floorSel.get(key); };
    for (const e of mapView.svgEls || []) e.el.classList.toggle('tf-hidden-layer', e.key == null || selOf(e.key) !== e.floor || ((!inner || pictured(e.key)) && !!ls[e.floor].tilePath));
    if (inner) drawSvgVeils(meta, inner);
  }
  // Floor pictures (tiles) for floors with no drawing, cut to the building's outline.
  for (const l of mapView.floorTiles || []) l.remove();
  mapView.floorTiles = [];
  if (!map) return;
  mapView.buildings.forEach((b, n) => {
    const sel = shownFloor(b);
    const layer = ls[sel];
    // In the Drawing style a floor's picture fills in where the drawing has nothing for this building.
    if (inner && handFloorOf(b, sel)) return;
    if (mapView.drawnOnly) return;
    if (!layer?.tilePath || (inner && drawnFloors.has(sel) && (b.whole || !svgFloorsOf(meta).has(sel) || (b.drawn?.[sel] || 0) >= FLOOR_MIN_AREA))) return;
    const pane = `tf-floor-${n}`;
    if (!map.getPane(pane)) map.createPane(pane).style.zIndex = 450;
    const bounds = b.whole || coversMap(b) ? toBounds(meta.bounds) : L.latLngBounds([b.box.z0 - 4, b.box.x0 - 4], [b.box.z1 + 4, b.box.x1 + 4]);
    mapView.floorTiles.push(L.tileLayer(layer.tilePath, { pane, tileSize: meta.tileSize || 256, bounds, maxNativeZoom: meta.maxZoom, maxZoom: map.getMaxZoom() }).addTo(map));
  });
  // In the picture style, the ground pictures under a building fade while one of its floors is shown.
  for (const v of mapView.veils || []) v.remove();
  mapView.veils = [];
  if (!inner && !mapView.drawnOnly) {
    if (!map.getPane('tf-veil')) map.createPane('tf-veil').style.zIndex = 420;
    for (const b of mapView.buildings) {
      if (shownFloor(b) === -1) continue;
      const bounds = b.whole || coversMap(b) ? toBounds(meta.bounds) : L.latLngBounds([b.box.z0 - 4, b.box.x0 - 4], [b.box.z1 + 4, b.box.x1 + 4]);
      mapView.veils.push(L.rectangle(bounds, { pane: 'tf-veil', stroke: false, fillColor: '#0b0c0d', fillOpacity: VEIL, interactive: false }).addTo(map));
    }
  }
  clipFloorTiles();
  drawHandFloors();
  drawDrawnMap();
  drawRoomLabels();
}
// The app's own drawing of a map tarkov.dev has only pictures for (drawn-maps.js): the ground floor,
// faded under a building while another floor is picked, that floor on top, and the shown floors'
// stairs (yellow up, orange down, see drawStair) and doors (orange).
const STAIR_ICON = { up: '▲', down: '▼', both: '<span class="u">▲</span><span class="d">▼</span>' };
// One look for every stair on every map (the user, Dec 15: "make them identical" in the style of the plans he
// liked): the flight drawn yellow going up or orange going down, its steps as lines across it, and a dark
// arrow in the middle. Stairs known only as a point get a flight of a set size.
const STAIR_FILL = { up: '#f2d43b', down: '#e0892b', both: '#f2d43b' };
function stairRing(x, z, half = 1.6) { return [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]]; }
function drawStair(g, ring, k = 'up', pane, title, arrow = true) {
  k = STAIR_FILL[k] ? k : 'up';
  const ll = r => r.map(([x, z]) => [z, x]);
  L.polygon(ll(ring), { pane, interactive: false, color: '#1c242c', weight: 1, fillColor: STAIR_FILL[k], fillOpacity: 1 }).addTo(g);
  // Steps: lines across the flight's long side.
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], len = Math.hypot(bx - ax, bz - az);
    if (!best || len > best.len) best = { len, ux: (bx - ax) / len, uz: (bz - az) / len };
  }
  if (best && best.len > 0) {
    const { ux, uz } = best, vx = -uz, vz = ux;
    const us = ring.map(([x, z]) => x * ux + z * uz), vs = ring.map(([x, z]) => x * vx + z * vz);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
    const n = Math.max(3, Math.min(12, Math.round((u1 - u0) / 0.6)));
    const lines = [];
    for (let i = 1; i < n; i++) {
      const u = u0 + (u1 - u0) * i / n;
      lines.push([[u * ux + v0 * vx, u * uz + v0 * vz], [u * ux + v1 * vx, u * uz + v1 * vz]].map(([x, z]) => [z, x]));
    }
    L.polyline(lines, { pane, interactive: false, color: '#1c242c', weight: 1, opacity: 0.55 }).addTo(g);
  }
  const cx = ring.reduce((t, p) => t + p[0], 0) / ring.length, cz = ring.reduce((t, p) => t + p[1], 0) / ring.length;
  if (arrow) L.marker([cz, cx], { pane, keyboard: false, interactive: !!title, title: title || '', icon: L.divIcon({ className: '', html: `<span class="stair-ar ${k}">${STAIR_ICON[k]}</span>`, iconSize: [0, 0] }) }).addTo(g);
}
function drawnFloorsShown() {
  const meta = metaFor(app.viewMap), ls = floorsOf(meta);
  const D = window.DRAWN_MAPS?.[app.viewMap];
  const out = [{ name: 'ground', b: null }];
  for (const b of mapView.buildings) {
    const sel = mapView.floorSel.get(b.key);
    const name = sel >= 0 ? ls[sel]?.name : null;
    if (!name || !D?.floors[name]) continue;
    if (b.whole || coversMap(b)) out.splice(0, out.length, { name, b });
    else out.push({ name, b });
  }
  return out;
}
function drawDrawnMap() {
  const map = mapView.map;
  mapView.drawnLayer?.remove();
  mapView.drawnLayer = null;
  mapView.sectorLegend?.remove();
  mapView.sectorLegend = null;
  const D = mapView.drawnOnly && window.DRAWN_MAPS?.[app.viewMap];
  if (!map || !D) return;
  const meta = metaFor(app.viewMap), ls = floorsOf(meta);
  if (!map.getPane('tf-drawn')) map.createPane('tf-drawn').style.zIndex = 250;
  if (!map.getPane('tf-drawn-top')) map.createPane('tf-drawn-top').style.zIndex = 450;
  const g = L.layerGroup();
  const ll = r => r.map(([x, z]) => [z, x]);
  const o = { pane: 'tf-drawn', interactive: false };
  // Labs' sectors (the user, Dec 18: Labs still confusing): each sector's corridors lightly tinted and its rooms
  // filled in the sector's colour; rooms outside every sector keep the plain room colour.
  const SC = Object.fromEntries((D.sectors || []).map(([k, , c]) => [k, c]));
  const floor = (f, name) => {
    // A light edge round the floor so its outer walls stand out from the dark around it, and rooms filled
    // a warmer colour than the corridors (the user, Dec 15: Labs hard to read).
    const sf = D.sectorFloors?.[name];
    for (const r of f.rocks || []) L.polygon(ll(r), { ...o, stroke: false, fillColor: '#4b4a50', fillOpacity: 0.7 }).addTo(g);
    for (const sh of f.slabs || []) L.polygon(sh.map(ll), { ...o, color: '#d7dde2', weight: 2, fillColor: '#8b929a', fillOpacity: 1 }).addTo(g);
    // A redrawn floor (bare: Labs, Dec 21) has its walls straight from tarkov.dev's pictures and no room fills
    // laid over it, so the sector tint stays light and the walls get a firm edge even where they are thin.
    for (const [k, rs] of sf?.areas || []) for (const sh of rs) L.polygon(sh.map(ll), { ...o, stroke: false, fillColor: SC[k], fillOpacity: f.bare ? 0.2 : 0.35 }).addTo(g);
    if (!f.bare) for (const sh of f.rooms || []) L.polygon(sh.map(ll), { ...o, stroke: false, fillColor: '#b5a47a', fillOpacity: 1 }).addTo(g);
    if (!f.bare) for (const [k, rs] of sf?.roomFills || []) for (const sh of rs) L.polygon(sh.map(ll), { ...o, stroke: false, fillColor: SC[k], fillOpacity: 0.95 }).addTo(g);
    for (const sh of f.walls || []) L.polygon(sh.map(ll), { ...o, color: '#1c242c', weight: f.bare ? 1.5 : 0.5, fillColor: '#1c242c', fillOpacity: 1 }).addTo(g);
    // Walls redrawn as straight lines of one width (Dec 22), like the chess buildings' plans.
    for (const r of f.rails || []) L.polyline(ll(r), { ...o, color: '#8a5a44', weight: 3, dashArray: '2 3', lineCap: 'butt' }).addTo(g);
    for (const w of f.lines || []) L.polyline(ll(w), { ...o, color: '#1c242c', weight: 3 }).addTo(g);
  };
  const shown = drawnFloorsShown();
  floor(D.floors.ground, 'ground');
  for (const s of shown) {
    if (s.name === 'ground') continue;
    const bounds = s.b.whole || coversMap(s.b) ? toBounds(meta.bounds).pad(0.5) : L.latLngBounds([s.b.box.z0 - 4, s.b.box.x0 - 4], [s.b.box.z1 + 4, s.b.box.x1 + 4]);
    // A floor that covers the whole map (Labs) hides the one below almost fully, so only one floor reads.
    L.rectangle(bounds, { ...o, stroke: false, fillColor: '#0b0c0d', fillOpacity: s.b.whole || coversMap(s.b) ? 0.94 : VEIL }).addTo(g);
    floor(D.floors[s.name], s.name);
  }
  const top = { pane: 'tf-drawn-top', interactive: false };
  const words = { up: 'Stairs up', down: 'Stairs down', both: 'Stairs up and down' };
  for (const s of shown) {
    const inside = (x, z) => !s.b || s.b.whole || coversMap(s.b) || inBox({ x, z }, s.b.box, 4);
    const fl = D.floors[s.name] || {};
    // On a redrawn floor the doorways are the gaps in its walls, so no door marks are laid over them.
    if (!fl.bare) for (const [x1, z1, x2, z2] of D.doors?.[s.name] || []) if (inside(x1, z1)) L.polyline([[z1, x1], [z2, x2]], { ...top, color: '#ff9f1c', weight: 5, lineCap: 'butt' }).addTo(g);
    // Where each flight leads (the user, Dec 18), as a small tag beside it and in its tooltip.
    // A flight can name its own ends (to) where one floor's stairs lead to different floors (End of the Line's depot).
    const titleOf = (k, to = D.stairTo?.[s.name] || {}) => {
      const where = k === 'both' ? [to.up, to.down].filter(Boolean).join(' / ') : to[k];
      return [where, k === 'both' && to.up && to.down ? `Stairs up to ${to.up} and down to ${to.down}` : `${words[k]}${where ? ` to ${where}` : ''}`];
    };
    // Measured flights (each run its own box, square to its walls): one tag per stair, on its biggest run.
    const tagged = new Set();
    for (const f of fl.flights || []) {
      const c = f.ring.reduce((a, [x, z]) => [a[0] + x / f.ring.length, a[1] + z / f.ring.length], [0, 0]);
      if (!inside(c[0], c[1])) continue;
      const [where, title] = titleOf(f.kind, f.to);
      // The arrow goes on a stair's longest run only, so a U-shaped stair reads as one stair.
      const runs = fl.flights.filter(o => o.name === f.name), len = o => { const xs = o.ring.map(p => p[0]), zs = o.ring.map(p => p[1]); return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)); };
      drawStair(g, f.ring, f.kind, 'tf-drawn-top', title, runs.reduce((b, o) => (len(o) > len(b) ? o : b), runs[0]) === f);
      if (where && !tagged.has(f.name)) {
        tagged.add(f.name);
        const xs = f.ring.map(p => p[0]);
        L.marker([c[1], Math.max(...xs) + 1.2], { pane: 'tf-drawn-top', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<span class="stair-to">${esc(where)}</span>`, iconSize: [0, 0] }) }).addTo(g);
      }
    }
    const to = D.stairTo?.[s.name] || {};
    for (const [x, z, k] of fl.flights ? [] : [...D.stairs?.[s.name] || [], ...D.extraStairs?.[s.name] || []]) {
      if (!inside(x, z)) continue;
      const where = k === 'both' ? [to.up, to.down].filter(Boolean).join(' / ') : to[k];
      const title = k === 'both' && to.up && to.down ? `Stairs up to ${to.up} and down to ${to.down}` : `${words[k]}${where ? ` to ${where}` : ''}`;
      drawStair(g, stairRing(x, z), k, 'tf-drawn-top', title);
      if (where) L.marker([z, x + 2.2], { pane: 'tf-drawn-top', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<span class="stair-to">${esc(where)}</span>`, iconSize: [0, 0] }) }).addTo(g);
    }
    for (const [t, x, z, k] of D.names?.[s.name] || []) {
      if (!inside(x, z)) continue;
      L.marker([z, x], { pane: 'tf-drawn-top', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<span class="store-name place-name small room-name" style="--c:${SC[k] || '#d7dde2'}">${esc(t).replace(/^([A-Z]\d) (.+)$/, '<b>$1</b><i> $2</i>')}</span>`, iconSize: [0, 0] }) }).addTo(g);
    }
  }
  // Labyrinth's trap chambers and alarm zone.
  if (shown.some(s => s.name === 'ground')) {
    for (const z of D.zones || []) {
      L.polygon(ll(z.ring), { pane: 'tf-drawn-top', color: '#e5302b', weight: 2, dashArray: '6 5', fillColor: '#e5302b', fillOpacity: 0.08, interactive: false }).addTo(g);
      const c = z.ring.reduce((a, [x, zz]) => [a[0] + x / z.ring.length, a[1] + zz / z.ring.length], [0, 0]);
      L.marker([c[1], c[0]], { pane: 'tf-drawn-top', keyboard: false, icon: L.divIcon({ className: '', html: `<span class="store-name place-name small" style="--c:#e5302b">${esc(z.name)}</span>`, iconSize: [0, 0] }) })
        .bindPopup(`<h4>${esc(z.name)}</h4><p>${esc(z.note || '')}</p>`).addTo(g);
    }
    for (const h of D.hazards || []) {
      L.polygon(ll(h.ring), { pane: 'tf-drawn-top', color: '#e5302b', weight: 1, fillColor: '#e5302b', fillOpacity: 0.6, interactive: false }).addTo(g);
      L.marker([h.at[1], h.at[0]], { pane: 'tf-drawn-top', keyboard: false, title: `Chamber ${h.n}: ${h.name}`, icon: L.divIcon({ className: '', html: `<span class="hazard-ic"><b>${h.n}</b>${esc(h.name)}</span>`, iconSize: [0, 0] }) })
        .bindPopup(() => `<h4>Chamber ${h.n}: ${esc(h.name)}</h4>${chamberSteps(h.n) || '<p>Trap room. Turn on Labyrinth puzzles for its steps.</p>'}`).addTo(g);
    }
  }
  g.addTo(map);
  mapView.drawnLayer = g;
  sizeRoomLabels();
  if (D.sectors && shown.some(s => D.sectorFloors?.[s.name])) {
    const c = L.control({ position: 'bottomleft' });
    c.onAdd = () => {
      const d = L.DomUtil.create('div', 'sector-legend');
      d.innerHTML = `<b>Sectors</b>${D.sectors.map(([k, n, col]) => `<div><i style="background:${col}"></i>${esc(k)} · ${esc(n)}</div>`).join('')}`;
      return d;
    };
    c.addTo(map);
    mapView.sectorLegend = c;
    renderRaidInfo(); // keeps beside it on a phone
  }
}
// A building that fills most of the map (Factory) fades the whole map, not just its own box.
function coversMap(b) {
  const meta = metaFor(app.viewMap), m = rectOf(meta.svgBounds || meta.bounds);
  return (b.box.x1 - b.box.x0) * (b.box.z1 - b.box.z0) >= 0.4 * (m.x1 - m.x0) * (m.z1 - m.z0);
}
// How much the ground level fades under a building while one of its other floors is picked.
const VEIL = 0.75;
// A building's outline in the drawing's own coordinates (needs the map on screen once).
function svgBoxOf(inner, b) {
  if (b.svgBox) return b.svgBox;
  if (b.whole || coversMap(b)) { const v = inner.viewBox?.baseVal; return v?.width ? (b.svgBox = { x: v.x, y: v.y, w: v.width, h: v.height }) : null; }
  const map = mapView.map, rect = map.getContainer().getBoundingClientRect(), ctm = inner.getScreenCTM();
  if (!rect.width || !ctm) return null;
  const inv = ctm.inverse();
  const pts = [[b.box.z0 - 4, b.box.x0 - 4], [b.box.z1 + 4, b.box.x1 + 4]].map(ll => { const c = map.latLngToContainerPoint(ll); return new DOMPoint(c.x + rect.left, c.y + rect.top).matrixTransform(inv); });
  return (b.svgBox = { x: Math.min(pts[0].x, pts[1].x), y: Math.min(pts[0].y, pts[1].y), w: Math.abs(pts[0].x - pts[1].x), h: Math.abs(pts[0].y - pts[1].y) });
}
// Floors are drawn above the ground level, with a dark veil between them over each building that
// shows another floor, so a floor below ground (Factory's tunnels) isn't hidden under the ground.
function drawSvgVeils(meta, inner) {
  const ls = floorsOf(meta);
  const floorGroups = [...inner.children].filter(c => c.nodeName === 'g' && c.id && ls.some(l => l.svgLayer && (c.id === l.svgLayer || c.dataset.keepWithGroup === l.svgLayer)));
  let veils = inner.querySelector(':scope > g#tf-veils');
  if (!veils) {
    for (const g of floorGroups) inner.appendChild(g);
    veils = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    veils.id = 'tf-veils';
    inner.insertBefore(veils, floorGroups[0] || null);
  }
  veils.replaceChildren();
  for (const b of mapView.buildings) {
    if (shownFloor(b) === -1) continue;
    const r = svgBoxOf(inner, b);
    if (!r) continue;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h, fill: '#0b0c0d', 'fill-opacity': VEIL })) el.setAttribute(k, v);
    veils.appendChild(el);
  }
}
function clipFloorTiles() {
  const map = mapView.map;
  if (!map) return;
  mapView.buildings.forEach((b, n) => {
    const pane = map.getPane(`tf-floor-${n}`);
    if (!pane) return;
    if (b.whole || coversMap(b)) { pane.style.clipPath = ''; return; }
    const pts = [[b.box.z0, b.box.x0], [b.box.z0, b.box.x1], [b.box.z1, b.box.x1], [b.box.z1, b.box.x0]].map(c => map.latLngToLayerPoint(c));
    pane.style.clipPath = `polygon(${pts.map(p => `${p.x}px ${p.y}px`).join(',')})`;
  });
}
// Floors tarkov.dev doesn't draw, drawn by hand (game metres, [x, z]) from tarkov.dev's floor pictures for
// where things are, with a community floor plan only as a guide to rooms and stairs (the user, Dec 15).
// Shown in the Drawing style when that building's picker is on the floor. They are rough: walls and
// stairs may need nudging. Keys: 'ground' or a floor's name. Parts: slabs (floor areas, with holes),
// walls (lines), tanks ([x, z, radius]) and stairs.
const OR_N = [[270.5, -79.2], [252.8, -76.0], [257.8, -52.5], [275.2, -55.8]];
const OR_A = [[278.5, -44.5], [259.6, -40.8], [267.0, -4.8], [285.5, -8.6]];
const OR_B = [[260.0, -40.0], [246.7, -37.7], [253.8, -2.6], [266.3, -5.0]];
const OR_TANKS_A = [[274.4, -34.8, 2.4], [276.3, -27.3, 4.0], [279.3, -17.8, 3.7], [265.0, -31.5, 2.7]];
const OR_TANKS_B = [[253.6, -33.6, 2.5], [255.3, -25.9, 2.5], [257.1, -17.8, 2.5]];
const OR_STAIRS_B = [[261.5, -8.0], [257.5, -7.3], [258.2, -3.8], [262.2, -4.5]];
const OR_STAIRS_N = [[274.8, -58.6], [270.8, -57.9], [271.4, -54.9], [275.4, -55.6]];
const OR_STAIRS_AB = [[264.2, -31.0], [261.0, -30.4], [261.6, -27.4], [264.8, -28.0]];
const HAND_FLOORS = {
  customs: [{
    building: 'oilrig & panda',
    floors: {
      ground: {
        slabs: [OR_N, OR_A, OR_B],
        walls: [[[262.5, -77.8], [267.4, -54.3]], [[265.1, -64.5], [255.2, -64.5]], [[279.0, -37.1], [261.3, -34.1]]],
        tanks: [...OR_TANKS_A, ...OR_TANKS_B],
        stairs: [OR_STAIRS_B, OR_STAIRS_N, OR_STAIRS_AB],
      },
      '2nd Floor': {
        slabs: [OR_N, OR_B,
          [[278.6, -44.2], [260.3, -41.0], [261.3, -34.1], [279.0, -37.1]],
          [[269.5, -28.2], [264.0, -27.4], [264.8, -22.4], [270.3, -23.2]],
          [[273.5, -55.0], [268.6, -54.2], [270.5, -43.5], [275.4, -44.3]]],
        walls: [[[262.5, -77.8], [267.4, -54.3]]],
        tanks: OR_TANKS_B,
        stairs: [OR_STAIRS_B, OR_STAIRS_N, OR_STAIRS_AB],
      },
      '3rd Floor': {
        slabs: [OR_B,
          [[270.9, -35.1], [268.0, -34.8], [269.6, -22.4], [272.4, -22.7]],
          [[[279.0, -22.4], [264.6, -22.0], [265.7, -10.6], [279.9, -12.9]], [[273.4, -21.0], [267.8, -20.8], [268.5, -13.2], [273.7, -13.5]]],
          [[275.7, -9.3], [266.9, -8.6], [267.2, -6.7], [276.0, -7.3]]],
        tanks: OR_TANKS_B,
        stairs: [OR_STAIRS_B, OR_STAIRS_N],
      },
      '4th Floor': {
        slabs: [OR_N, OR_B],
        tanks: OR_TANKS_B,
        stairs: [OR_STAIRS_B, OR_STAIRS_N],
      },
    },
  }],
};
const handFloorOf = (b, sel) => {
  if (mapView.plain) return null;
  const meta = metaFor(app.viewMap);
  const entry = (HAND_FLOORS[app.viewMap] || []).find(h => b.names?.includes(h.building));
  const hand = entry?.floors[sel < 0 ? 'ground' : floorsOf(meta)[sel]?.name];
  if (hand) return hand;
  // Ground floors drawn from a community map where tarkov.dev has no picture (Reserve, the user Dec 15).
  return tracedFloorOf(b, sel < 0 ? 'Ground' : floorsOf(meta)[sel]?.name);
};
// Floors tarkov.dev has only pictures for, traced into flat shapes (tools/trace-floors.js) so the Drawing
// style stays drawn (the user, Dec 15).
const tracedFloorOf = (b, floor) => {
  const list = (window.TRACED_FLOORS || []).filter(t => t.map === app.viewMap && t.floor === floor);
  const whole = b.whole || coversMap(b);
  // Shapes go to the building around their centre, so one traced picture can serve several buildings.
  const mine = list.filter(t => !t.always && (t.whole ? whole : !whole));
  if (!mine.length) return null;
  // A building drawn by hand (bare) goes whole to the picker its middle is in, though tarkov.dev's picker box may
  // cover only part of it (Customs' big red, Dec 23); everything else goes piece by piece.
  const own = t => t.bare && !whole && inBox({ x: (t.box[0] + t.box[2]) / 2, z: (t.box[1] + t.box[3]) / 2 }, b.box);
  const ins = t => (own(t) ? () => true : sh => whole || inBox(shapeCentre(sh), b.box, 4));
  const at = t => (own(t) ? () => true : ([x, z]) => whole || inBox({ x, z }, b.box, 4));
  const slabs = mine.flatMap(t => t.shapes.filter(ins(t)));
  const marks = mine.flatMap(t => (t.stairs || []).filter(at(t)));
  const flights = mine.flatMap(t => (t.flights || []).filter(([r]) => ins(t)([r])));
  const shopNames = mine.flatMap(t => (t.shopNames || []).filter(([, x, z]) => at(t)([x, z])));
  return slabs.length || mine.some(t => !t.shapes.length && inBox({ x: (t.box[0] + t.box[2]) / 2, z: (t.box[1] + t.box[3]) / 2 }, b.box, 4)) ? {
    slabs, fills: mine.flatMap(t => (t.walls || []).filter(ins(t))), walls: mine.flatMap(t => (t.lines || []).filter(l => ins(t)([l]))), dark: mine.flatMap(t => (t.dark || []).filter(ins(t))), flights, marks,
    things: mine.flatMap(t => (t.things || []).filter(([, p]) => ins(t)(p))),
    wells: mine.flatMap(t => (t.wells || []).filter(sh => ins(t)([sh]))),
    shops: mine.flatMap(t => (t.shops || []).filter(ins(t))), stores: mine.flatMap(t => (t.stores || []).filter(([, p]) => ins(t)(p))), shopNames,
    walkway: mine.some(t => t.walkway), bare: mine.some(t => t.bare && t.shapes.some(ins(t))),
    outlines: mine.filter(t => t.outline?.length && own(t)).map(t => t.outline),
  } : null;
};
const THING_NAMES = { table: 'Table', rack: 'Server rack', box: 'Box', lockers: 'Lockers', truck: 'Truck', boards: 'Under the floor', closet: 'Closet' };
function drawHandFloors() {
  const map = mapView.map;
  mapView.handLayer?.remove();
  mapView.handLayer = null;
  if (!map || !mapView.svgInner) return;
  if (!map.getPane('tf-hand')) map.createPane('tf-hand').style.zIndex = 455;
  const g = L.layerGroup();
  const ll = pts => pts.map(([x, z]) => [z, x]);
  const ring = ([x, z, r]) => Array.from({ length: 24 }, (_, i) => [z + r * Math.sin(i * Math.PI / 12), x + r * Math.cos(i * Math.PI / 12)]);
  const o = { pane: 'tf-hand', interactive: false };
  // One-floor buildings drawn from a community map, shown without a picker (Reserve, the user Dec 15).
  const always = (mapView.plain ? [] : window.TRACED_FLOORS || []).filter(t => t.map === app.viewMap && t.always)
    .map(t => ({ slabs: t.shapes, fills: t.walls || [], walls: t.lines || [], dark: t.dark || [], things: t.things || [], flights: t.flights || [], marks: t.stairs || [], bare: t.bare }));
  const ug = undergroundView();
  const shown = ug ? mapView.buildings.filter(b => b.whole).map(b => handFloorOf(b, mapView.floorSel.get(b.key)))
    : [...always, ...mapView.buildings.map(b => handFloorOf(b, mapView.floorSel.get(b.key)))];
  for (const f of shown) {
    if (!f) continue;
    // bare: plans whose outer walls are drawn as walls, so their door gaps show (no outline around the floor).
    for (const sl of f.slabs || []) L.polygon(Array.isArray(sl[0][0]) ? sl.map(ll) : ll(sl), { ...o, stroke: !f.bare, color: '#1c242c', weight: 2, fillColor: '#8b929a', fillOpacity: 1 }).addTo(g);
    // Interchange's mall (the user, Dec 15): IDEA, Goshan and OLI filled in their colours, every shop a colour of
    // its own apart from the walkway outside it.
    for (const [c, p] of f.stores || []) L.polygon(p.map(ll), { ...o, stroke: false, fillColor: c, fillOpacity: 1 }).addTo(g);
    for (const p of f.shops || []) L.polygon(p.map(ll), { ...o, stroke: false, fillColor: '#9fcfa8', fillOpacity: 1 }).addTo(g);
    // Rooms the community map shades dark (closed off, or open to another level).
    for (const d of f.dark || []) L.polygon(d.map(ll), { ...o, stroke: false, fillColor: '#4a535d', fillOpacity: 1 }).addTo(g);
    // Big things loot lies on, in or under (the user, Dec 23: a table, a server rack, lockers, trucks), so they don't read
    // as rooms with no door; the low space under floor boards is a darker floor with a dashed edge.
    for (const [k, p] of f.things || []) L.polygon(p.map(ll), { ...o, color: '#1c242c', weight: 1.5, ...(k === 'boards' ? { fillColor: '#6d757e', dashArray: '5 4' } : k === 'closet' ? { fillColor: '#6d757e' } : { fillColor: '#b7a07a' }), fillOpacity: 1 }).addTo(g);
    // Stairwells (the user, Dec 18: Reserve's stairwells read as open rooms): the well's floor a lighter grey.
    for (const w of f.wells || []) L.polygon(ll(w), { ...o, stroke: false, fillColor: '#a9b0b7', fillOpacity: 1 }).addTo(g);
    // Thin inner walls, drawn as lines along their middle (Reserve's redraw, the user Dec 18), so door gaps stay open.
    for (const w of f.walls || []) L.polyline(ll(w), { ...o, color: '#1c242c', weight: 3 }).addTo(g);
    // Walls traced from tarkov.dev's pictures can be a hand's width thin, so a bare floor gives them a firm edge.
    for (const w of f.fills || []) L.polygon(w.map(ll), { ...o, color: '#1c242c', weight: f.bare ? 1.2 : 0.5, fillColor: '#1c242c', fillOpacity: 1 }).addTo(g);
    for (const t of f.tanks || []) L.polygon(ring(t), { ...o, stroke: false, fillColor: '#1c242c', fillOpacity: 1 }).addTo(g);
    for (const st of f.stairs || []) drawStair(g, st, 'up', 'tf-hand');
    // Stair flights: yellow going up, orange going down, each with its steps and arrow (the user, Dec 15).
    for (const [r, k] of f.flights || []) drawStair(g, r, k, 'tf-hand');
    // Shop names, shown once the shops are big enough on screen to read them.
    if ((f.shopNames?.length || f.things?.length) && !map.getPane('tf-rooms')) { const p = map.createPane('tf-rooms'); p.style.zIndex = 610; p.style.pointerEvents = 'none'; }
    for (const [name, x, z, turned] of f.shopNames || []) L.marker([z, x], { pane: 'tf-rooms', keyboard: false, interactive: false, icon: L.divIcon({ className: '', html: `<span class="shop-name${turned ? ' turned' : ''}">${esc(name).replace(/\n/g, '<br>')}</span>`, iconSize: [0, 0] }) }).addTo(g);
    for (const [k, [r]] of f.things || []) {
      const xs = r.map(p => p[0]), zs = r.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs);
      // The name stands at the middle of the thing's area, so it lies on the lockers and not in a stall between them.
      let A = 0, X = 0, Z = 0;
      r.forEach(([ax, az], i) => { const [bx, bz] = r[(i + 1) % r.length], c = ax * bz - bx * az; A += c; X += (ax + bx) * c; Z += (az + bz) * c; });
      L.marker([Z / (3 * A), X / (3 * A)], { pane: 'tf-rooms', keyboard: false, interactive: false, icon: L.divIcon({ className: '', html: `<span class="shop-name thing-name${h > 1.5 * w ? ' turned' : ''}">${THING_NAMES[k]}</span>`, iconSize: [0, 0] }) }).addTo(g);
    }
    // Stairs found in the traced pictures, drawn like every other stair.
    for (const [x, z, k] of f.marks || []) drawStair(g, stairRing(x, z), k, 'tf-hand');
  }
  g.addTo(map);
  mapView.handLayer = g;
  hideSvgStairsUnder(shown.filter(f => f?.bare));
}
// A floor drawn by hand from the user's plans has its own stairs, so tarkov.dev's stairs under it would show twice
// (Customs, Dec 23): those inside a hand-drawn building, or under its floor, are hidden while it shows.
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if ((zi > p.z) !== (zj > p.z) && p.x < (xj - xi) * (p.z - zi) / (zj - zi) + xi) c = !c; } return c; };
function hideSvgStairsUnder(floors) {
  const inner = mapView.svgInner, map = mapView.map;
  if (!inner || !map) return;
  for (const el of inner.querySelectorAll('[data-tf-under]')) { el.style.display = el.dataset.tfUnder; delete el.dataset.tfUnder; }
  const rings = floors.flatMap(f => [...(f.slabs || []).map(sl => (Array.isArray(sl[0][0]) ? sl[0] : sl)), ...(f.outlines || [])]);
  if (!rings.length) return;
  const rect = map.getContainer().getBoundingClientRect();
  for (const el of inner.querySelectorAll('g.tf-stairs [data-tf-flight]')) {
    const ctm = el.getScreenCTM(), bb = ctm && el.getBBox();
    if (!bb?.width) continue;                                   // on a floor that isn't shown
    const c = new DOMPoint(bb.x + bb.width / 2, bb.y + bb.height / 2).matrixTransform(ctm);
    const ll = map.containerPointToLatLng([c.x - rect.left, c.y - rect.top]);
    if (!rings.some(r => inRing({ x: ll.lng, z: ll.lat }, r))) continue;
    // the flight, then its steps and arrow, up to the next flight
    for (let e = el; e && (e === el || !e.hasAttribute('data-tf-flight')); e = e.nextElementSibling) { e.dataset.tfUnder = e.style.display || ''; e.style.display = 'none'; }
  }
}
// Room numbers for buildings, placed by hand on tarkov.dev's drawing, with a community floor plan
// as the guide to which room is which (the user, Dec 15). Game metres: [name, x, z]. Each set belongs to
// the building whose box holds `at` ([x, z]) and shows on the floor that building's picker is on.
const ROOMS = {
  customs: [
    { building: 'dorms', at: [230, 150], floors: {
      'ground': [['WC', 233.1, 129.0], ['102', 233.5, 132.0], ['104', 233.7, 135.1], ['106', 234.3, 138.0], ['114', 237.1, 159.7], ['113', 237.5, 162.8], ['101', 224.1, 129.9], ['103', 224.5, 133.2], ['105', 224.9, 136.3], ['107', 226.0, 145.1], ['108', 226.4, 148.4], ['109', 226.8, 151.7], ['110', 227.9, 160.9], ['111', 228.3, 164.0], ['112', 228.7, 167.2]],
      '2nd Floor': [['WC', 233.1, 128.8], ['202', 233.5, 131.8], ['204', 233.9, 134.9], ['206', 234.3, 138.0], ['218', 236.6, 153.6], ['217', 236.9, 156.7], ['216', 237.1, 159.7], ['215', 237.5, 162.8], ['WC', 237.9, 165.9], ['201', 223.9, 129.7], ['203', 224.3, 132.8], ['205', 224.7, 136.0], ['207', 225.0, 139.2], ['208', 225.4, 142.2], ['209', 225.7, 145.3], ['210', 226.1, 148.5], ['211', 226.5, 151.5], ['212', 227.5, 161.0], ['213', 227.9, 164.1], ['214', 228.3, 167.4]],
    } },
    { building: 'dorms', at: [183, 165], floors: {
      'ground': [['101', 179.1, 146.3], ['103', 179.5, 149.6], ['105', 180.0, 152.7], ['WC', 181.2, 161.6], ['107', 182.0, 167.8], ['102', 170.0, 147.7], ['104', 170.5, 150.8], ['106', 170.7, 153.9], ['108', 172.9, 169.2], ['109', 173.3, 172.5], ['110', 173.4, 175.6], ['WC', 196.5, 170.7], ['118', 193.4, 171.1], ['116', 190.3, 171.9], ['114', 187.4, 172.3], ['119', 198.1, 179.8], ['117', 195.0, 180.2], ['115', 191.9, 180.6], ['113', 188.8, 181.2], ['112', 182.8, 182.2], ['111', 179.7, 182.6]],
      '2nd Floor': [['201', 179.1, 146.3], ['203', 179.5, 149.6], ['205', 180.0, 152.7], ['207', 180.6, 155.6], ['209', 181.0, 158.5], ['Overseer', 181.2, 163.2], ['211', 182.0, 167.8], ['202', 170.0, 147.5], ['204', 170.3, 150.8], ['206', 170.7, 153.9], ['208', 171.1, 156.8], ['210', 173.1, 173.8], ['212', 174.6, 181.8], ['214', 175.0, 184.9], ['WC', 196.5, 170.7], ['220', 193.4, 171.3], ['218', 190.3, 171.9], ['216', 187.2, 172.5], ['223', 198.1, 180.0], ['221', 194.8, 180.4], ['219', 191.7, 180.8], ['217', 188.6, 181.4], ['215', 185.5, 181.8], ['213', 182.4, 182.2]],
      '3rd Floor': [['301', 179.1, 146.3], ['303', 179.5, 149.6], ['305', 180.0, 152.7], ['307', 180.6, 155.6], ['309', 181.6, 164.7], ['311', 182.0, 167.8], ['313', 182.6, 170.9], ['315', 182.9, 174.2], ['316', 183.3, 177.1], ['Marked', 184.3, 183.3], ['WC', 170.0, 147.5], ['302', 170.3, 150.6], ['304', 170.7, 153.7], ['306', 171.1, 156.8], ['308', 173.8, 178.7], ['310', 174.6, 182.0], ['WC', 175.0, 184.9]],
    } },
  ],
};

function drawRoomLabels() {
  const map = mapView.map;
  mapView.roomLayer?.remove();
  mapView.roomLayer = null;
  if (!map) return;
  if (!map.getPane('tf-rooms')) { const p = map.createPane('tf-rooms'); p.style.zIndex = 610; p.style.pointerEvents = 'none'; }
  const meta = metaFor(app.viewMap);
  const g = L.layerGroup();
  for (const set of ROOMS[app.viewMap] || []) {
    const [ax, az] = set.at;
    const b = mapView.buildings.find(b => b.names?.includes(set.building) && ax >= b.box.x0 && ax <= b.box.x1 && az >= b.box.z0 && az <= b.box.z1);
    if (!b) continue;
    const sel = mapView.floorSel.get(b.key);
    for (const [name, x, z] of set.floors[sel < 0 ? 'ground' : floorsOf(meta)[sel]?.name] || []) {
      const cls = /^\d+$/.test(name) ? 'room-no' : 'room-no word';
      L.marker([z, x], { pane: 'tf-rooms', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<span class="${cls}">${esc(name)}</span>`, iconSize: [0, 0] }) }).addTo(g);
    }
  }
  // tarkov.dev's room names on maps with the app's own drawing, on the floor their height belongs to.
  // Skipped where the drawing names its own rooms (Labs), so names don't print twice.
  if (mapView.drawnOnly && !window.DRAWN_MAPS?.[app.viewMap]?.names) {
    const shown = new Set(drawnFloorsShown().map(s => s.name));
    for (const l of meta.labels || []) {
      const y = (Math.max(l.bottom ?? -50, -50) + Math.min(l.top ?? 50, 50)) / 2;
      const f = floorOf(meta, { x: l.position[0], y, z: l.position[1] });
      if (!shown.has(f < 0 ? 'ground' : floorsOf(meta)[f]?.name)) continue;
      L.marker([l.position[1], l.position[0]], { pane: 'tf-rooms', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<span class="room-no word area">${esc(l.text)}</span>`, iconSize: [0, 0] }) }).addTo(g);
    }
  }
  g.addTo(map);
  mapView.roomLayer = g;
  sizeRoomLabels();
}
// Room numbers show once the rooms are big enough on screen to read them.
function sizeRoomLabels() {
  const map = mapView.map;
  if (!map) return;
  const a = map.latLngToContainerPoint([0, 0]), b = map.latLngToContainerPoint([0, 10]);
  map.getContainer().classList.toggle('tf-rooms-small', Math.hypot(a.x - b.x, a.y - b.y) / 10 < 6);
  // Rooms with a number of their own (End of the Line's T1, B2...) show just that where the whole name would lie over
  // another room's; zoomed in, the names come back.
  const coded = [...map.getContainer().querySelectorAll('.room-name')];
  for (const el of coded) el.classList.toggle('code', !!el.querySelector('i'));
  const rects = new Map(coded.map(el => [el, el.getBoundingClientRect()]));
  const hit = (r, s) => r.left < s.right + 2 && s.left < r.right + 2 && r.top < s.bottom + 1 && s.top < r.bottom + 1;
  for (const el of coded.filter(e => e.querySelector('i'))) {
    el.classList.remove('code');
    const r = el.getBoundingClientRect();
    if (coded.some(o => o !== el && hit(r, rects.get(o)))) el.classList.add('code'); else rects.set(el, r);
  }
}
// Key labels give way (the user, Dec 22: on Labs' whole-level view they covered Security office, Infirmary and each
// other): a key's name that would sit over a room, shop, place or extract name, a floor picker, or another key's name, is
// hidden and its door mark stays; zoom in, or point at the mark, to read it. Quest keys keep their names first.
function declutterKeyLabels() {
  const map = mapView.map;
  if (!map) return;
  const box = map.getContainer().getBoundingClientRect();
  const seen = el => { const r = el.getBoundingClientRect(); return r.width && r.height && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom ? r : null; };
  const hits = (a, b) => a.left < b.right + 2 && b.left < a.right + 2 && a.top < b.bottom + 2 && b.top < a.bottom + 2;
  const keys = [...map.getContainer().querySelectorAll('.lkw .lk')];
  keys.forEach(el => el.classList.remove('lk-hid'));
  const pickers = []; mapView.pickers?.eachLayer(m => { const el = m.getElement?.(); if (el) pickers.push(...el.querySelectorAll('button[data-bld]')); });
  const taken = [...map.getContainer().querySelectorAll('.room-name, .shop-name, .store-name, .room-no, .ex, .ex-dot'), ...pickers].map(seen).filter(Boolean);
  keys.sort((a, b) => b.classList.contains('quest') - a.classList.contains('quest'));
  for (const el of keys) {
    const r = seen(el);
    if (!r) continue;
    if (taken.some(t => hits(r, t))) el.classList.add('lk-hid'); else taken.push(r);
  }
}
// Ramps and escalators in tarkov.dev's drawings are faint fades; paint them the stair yellow, keeping
// a lighter end that shows which way they go.
function yellowRamps(svg) {
  const byId = id => svg.querySelector(`[id="${CSS.escape(id)}"]`);
  const done = new Set();
  const paint = grad => {
    for (let i = 0; grad && i < 5 && !done.has(grad); i++) {
      done.add(grad);
      for (const st of grad.querySelectorAll('stop')) {
        const o = parseFloat(getComputedStyle(st).stopOpacity ?? st.getAttribute('stop-opacity') ?? '1');
        st.style.stopColor = STAIR_FILL.up;
        st.style.stopOpacity = String(Math.max(0.75, isNaN(o) ? 1 : o));
      }
      const href = grad.getAttribute('href') || grad.getAttribute('xlink:href');
      grad = href ? byId(href.slice(1)) : null;
    }
  };
  for (const g of svg.querySelectorAll('g[id]')) {
    if (!/^(big_)?ramps?(-\d+)?$|escalator/i.test(g.id)) continue;
    for (const e of g.querySelectorAll('path, rect, line, polyline, polygon')) {
      const st = e.style.stroke || e.getAttribute('stroke') || '';
      const ref = st.match(/url\(["']?#([^"')]+)/);
      if (ref) paint(byId(ref[1]));
      else if (st && st !== 'none') e.style.stroke = STAIR_FILL.up;
      e.style.strokeOpacity = '1';
      e.style.opacity = '1';
    }
  }
}
// Every staircase in one look (the user, Dec 18: the yellow and orange flights with steps and an arrow are the
// look he wants, but they must line up with the walls, never diagonal). tarkov.dev draws each flight as its own
// shape, already square to the walls around it. Each flight is redrawn as the app's stair turned exactly as
// tarkov.dev's shape is turned (read from the shape's own edges), in the same floor group so it shows and hides
// with its floor. Shapes that aren't plain boxes (an L, a landing) keep their outline and get the stair colour.
const SVG_NS = 'http://www.w3.org/2000/svg';
// The way a shape's edges run (degrees, 0 to 90): the angle most of its outline follows.
function edgeTurn(ps) {
  const bins = new Float64Array(90);
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i], q = ps[(i + 1) % ps.length], len = Math.hypot(q.x - p.x, q.y - p.y);
    if (!len) continue;
    let a = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
    a = ((a % 90) + 90) % 90;
    bins[Math.round(a) % 90] += len;
  }
  let best = 0, bestW = -1;
  for (let a = 0; a < 90; a++) {
    const w = bins[(a + 89) % 90] * 0.5 + bins[a] + bins[(a + 1) % 90] * 0.5;
    if (w > bestW) { bestW = w; best = a; }
  }
  // Refine to the weighted middle of the peak.
  let t = 0, wsum = 0;
  for (const d of [-1, 0, 1]) { const k = (best + d + 90) % 90; t += (best + d) * bins[k]; wsum += bins[k]; }
  return wsum ? t / wsum : best;
}
function boxAt(ps, turn) {
  const r = turn * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const us = ps.map(p => p.x * c + p.y * s), vs = ps.map(p => -p.x * s + p.y * c);
  const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
  const pt = (u, v) => ({ x: u * c - v * s, y: u * s + v * c });
  return { ring: [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)], w: u1 - u0, h: v1 - v0, c, s, u0, u1, v0, v1 };
}
const ptArea = ps => Math.abs(ps.reduce((t, p, i) => { const q = ps[(i + 1) % ps.length]; return t + p.x * q.y - q.x * p.y; }, 0) / 2);
function restyleSvgStairs(inner, meta) {
  if (!inner) return 0;
  const vb = inner.viewBox?.baseVal, b = meta.svgBounds || meta.bounds;
  if (!vb?.width || !b) return 0;
  const perM = Math.sqrt((vb.width * vb.height) / Math.abs((b[1][0] - b[0][0]) * (b[1][1] - b[0][1])));
  const groups = [...inner.querySelectorAll('g[id]')].filter(g => /^(stairs|ladders)/i.test(g.id) && !g.closest('g.tf-stairs'));
  let made = 0, flightNo = 0;
  const partsOf = new Map(), done = new Map();
  const list = [];
  for (const grp of groups) {
    const k = /down/i.test(grp.id) ? 'down' : 'up';
    // Hidden floors measure as empty, so show the group's floor for a moment while measuring.
    const hidden = [];
    for (let e = grp; e && e !== inner; e = e.parentElement) if (getComputedStyle(e).display === 'none') { hidden.push([e, e.style.display]); e.style.display = 'inline'; }
    const toGroup = grp.getCTM()?.inverse();
    const pieces = [];
    for (const el of grp.querySelectorAll('path, rect, polyline, polygon, use')) {
      if (el.closest('g.tf-stairs')) continue;
      const m = toGroup && el.getCTM() ? toGroup.multiply(el.getCTM()) : null;
      if (!m) continue;
      // A <use> draws a path kept elsewhere; measure that path.
      let src = el, mm = m;
      if (el.nodeName === 'use') {
        const href = el.getAttribute('href') || el.getAttribute('xlink:href');
        src = href ? inner.querySelector(`[id="${CSS.escape(href.slice(1))}"]`) || inner.ownerDocument.getElementById(href.slice(1)) : null;
        if (!src || src.nodeName !== 'path') continue;
        const ux = parseFloat(el.getAttribute('x')) || 0, uy = parseFloat(el.getAttribute('y')) || 0;
        mm = m.translate(ux, uy);
        const own = src.transform?.baseVal?.consolidate?.();
        if (own) mm = mm.multiply(own.matrix);
      }
      // A path may hold several flights; measure each of its parts on its own.
      const parts = src.nodeName === 'path' ? (src.getAttribute('d') || '').split(/(?=[Mm])/).filter(t => t.trim()) : [null];
      let pen = null;
      for (const d of parts) {
        let probe = src;
        if (d != null) {
          probe = document.createElementNS(SVG_NS, 'path');
          probe.setAttribute('d', /^m/.test(d.trim()) && pen ? `M${pen.x},${pen.y}${d}` : d);
          grp.appendChild(probe);
        }
        const pts = [];
        try {
          const len = probe.getTotalLength?.() || 0;
          if (len > 0) for (let i = 0; i < 64; i++) pts.push(probe.getPointAtLength(len * i / 64));
          else { const bb = probe.getBBox(); pts.push({ x: bb.x, y: bb.y }, { x: bb.x + bb.width, y: bb.y }, { x: bb.x + bb.width, y: bb.y + bb.height }, { x: bb.x, y: bb.y + bb.height }); }
        } catch { /* not measurable */ }
        if (d != null) { pen = pts[pts.length - 1] || pen; probe.remove(); }
        const tp = pts.map(p => new DOMPoint(p.x, p.y).matrixTransform(src === el ? m : mm)).map(p => ({ x: p.x, y: p.y }));
        if (tp.length >= 3) { pieces.push({ ps: tp, el, turn: edgeTurn(tp), area: ptArea(tp) }); partsOf.set(el, (partsOf.get(el) || 0) + 1); }
      }
    }
    for (const [e, v] of hidden) e.style.display = v;
    // Pieces that touch and run the same way are one flight; pieces turned differently never join.
    const gap = 0.3 * perM;
    const parent = pieces.map((_, i) => i), root = i => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
      const a = pieces[i], c = pieces[j], dt = Math.abs(a.turn - c.turn), same = Math.min(dt, 90 - dt) < 3;
      if (!same) continue;
      const A = boxAt(a.ps, a.turn), C = boxAt(c.ps, a.turn);
      if (A.u0 - gap <= C.u1 && C.u0 - gap <= A.u1 && A.v0 - gap <= C.v1 && C.v0 - gap <= A.v1) parent[root(i)] = root(j);
    }
    const flights = new Map();
    pieces.forEach((p, i) => { const r = root(i), f = flights.get(r) || []; f.push(p); flights.set(r, f); });
    const out = document.createElementNS(SVG_NS, 'g');
    out.setAttribute('class', 'tf-stairs');
    for (const fl of flights.values()) {
      const big = fl.reduce((x, p) => (p.area > x.area ? p : x), fl[0]);
      const box = boxAt(fl.flatMap(p => p.ps), big.turn);
      const long = Math.max(box.w, box.h);
      // Too small to be a flight, or so long it is something else drawn with the stairs (a rail, a hall): left as drawn.
      if (long < 0.8 * perM || long > 14 * perM) continue;
      const n = ++flightNo;
      for (const p of fl) { p.el.setAttribute('data-tf-old-stair', String(n)); done.set(p.el, (done.get(p.el) || 0) + 1); }
      const area = fl.reduce((t, p) => t + p.area, 0), boxArea = box.w * box.h;
      const isShape = !(area >= 0.8 * boxArea || Math.min(box.w, box.h) < 1.0 * perM);
      if (!isShape) {
        // A plain box (or a flight drawn as a thin line, given a stair's width).
        if (Math.min(box.w, box.h) < 1.0 * perM) widenBox(box, 1.0 * perM);
        appendSvgStair(out, box, k, perM, n, big.turn);
      } else {
        // An L or a landing: its own outline in the stair colour, with the arrow on its middle.
        // An L or a landing: its own outline in the stair colour, steps on each straight run, the arrow on the biggest.
        for (const p of fl) appendSvgShape(out, p.ps, k, n, big.turn);
        const runs = stairRuns(fl, big.turn, perM);
        for (const r of runs) appendSvgSteps(out, r, perM);
        appendSvgArrow(out, runs[0] || box, k, perM);
      }
      // For the check: the turn of the tightest box around the flight, found by trying every half degree.
      const all = fl.flatMap(p => p.ps);
      let tight = 0, tightA = Infinity;
      for (let a = 0; a < 90; a += 0.5) { const bx = boxAt(all, a); if (bx.w * bx.h < tightA) { tightA = bx.w * bx.h; tight = a; } }
      list.push({ n, k, turn: big.turn, tight, fill: area / boxArea, shape: isShape });
      made++;
    }
    grp.appendChild(out);
  }
  // An old shape is hidden once all of it is redrawn; a part too small or too long to be a flight keeps its place,
  // in the stair yellow so nothing gold is left.
  for (const [el, n] of partsOf) {
    if ((done.get(el) || 0) >= n) el.style.display = 'none';
    else { el.removeAttribute('data-tf-old-stair'); el.style.fill = STAIR_FILL.up; }
  }
  for (const g of groups) g.style.fill = STAIR_FILL.up;
  mapView.svgStairs = made;
  mapView.svgStairList = list;
  return made;
}
function widenBox(box, minW) {
  if (box.w < minW) { const g = (minW - box.w) / 2; box.u0 -= g; box.u1 += g; box.w = minW; }
  if (box.h < minW) { const g = (minW - box.h) / 2; box.v0 -= g; box.v1 += g; box.h = minW; }
  const { c, s } = box, pt = (u, v) => ({ x: u * c - v * s, y: u * s + v * c });
  box.ring = [pt(box.u0, box.v0), pt(box.u1, box.v0), pt(box.u1, box.v1), pt(box.u0, box.v1)];
}
function svgAdd(g, name, attrs) { const e = document.createElementNS(SVG_NS, name); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); g.appendChild(e); return e; }
function appendSvgStair(g, box, k, perM, n, turn) {
  const ring = box.ring;
  svgAdd(g, 'polygon', { points: ring.map(p => `${p.x},${p.y}`).join(' '), fill: STAIR_FILL[k], stroke: '#1c242c', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'data-tf-flight': n, 'data-tf-turn': turn.toFixed(2) });
  appendSvgSteps(g, box, perM);
  appendSvgArrow(g, box, k, perM);
}
// The straight runs inside an L-shaped flight: the shape is laid on a fine grid square to its own walls and the
// biggest boxes that fit are taken one by one, so each run gets steps across it and nothing goes diagonal.
function stairRuns(fl, turn, perM) {
  const all = fl.flatMap(p => p.ps), box = boxAt(all, turn), { c, s } = box;
  const cell = Math.max(0.2 * perM, Math.max(box.w, box.h) / 150);
  const nu = Math.max(1, Math.ceil(box.w / cell)), nv = Math.max(1, Math.ceil(box.h / cell));
  const polys = fl.map(p => p.ps.map(q => [q.x * c + q.y * s, -q.x * s + q.y * c]));
  const inside = (u, v) => polys.some(pl => { let ins = false; for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) { const [ui, vi] = pl[i], [uj, vj] = pl[j]; if ((vi > v) !== (vj > v) && u < (uj - ui) * (v - vi) / (vj - vi) + ui) ins = !ins; } return ins; });
  const grid = Array.from({ length: nv }, (_, j) => Array.from({ length: nu }, (_, i) => inside(box.u0 + (i + 0.5) * cell, box.v0 + (j + 0.5) * cell)));
  const runs = [], minSide = Math.ceil((0.8 * perM) / cell);
  for (let guard = 0; guard < 8; guard++) {
    // Biggest all-filled box, row by row with column heights.
    const hgt = new Array(nu).fill(0);
    let best = null;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) hgt[i] = grid[j][i] ? hgt[i] + 1 : 0;
      for (let i = 0; i < nu; i++) {
        let h = Infinity;
        for (let i2 = i; i2 < nu && hgt[i2]; i2++) {
          h = Math.min(h, hgt[i2]);
          const w = i2 - i + 1;
          if (w >= minSide && h >= minSide && (!best || w * h > best.a)) best = { a: w * h, i0: i, i1: i2 + 1, j0: j - h + 1, j1: j + 1 };
        }
      }
    }
    if (!best) break;
    for (let j = best.j0; j < best.j1; j++) for (let i = best.i0; i < best.i1; i++) grid[j][i] = false;
    const u0 = box.u0 + best.i0 * cell, u1 = box.u0 + best.i1 * cell, v0 = box.v0 + best.j0 * cell, v1 = box.v0 + best.j1 * cell;
    const pt = (u, v) => ({ x: u * c - v * s, y: u * s + v * c });
    runs.push({ ring: [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)], w: u1 - u0, h: v1 - v0, c, s, u0, u1, v0, v1 });
  }
  return runs;
}
function appendSvgSteps(g, box, perM) {
  const ring = box.ring;
  const [a, b2, c, d] = box.w >= box.h ? ring : [ring[1], ring[2], ring[3], ring[0]];
  const long = Math.max(box.w, box.h), steps = Math.max(3, Math.min(12, Math.round(long / perM / 0.6)));
  const lines = [];
  for (let i = 1; i < steps; i++) { const t = i / steps; lines.push(`M${a.x + (b2.x - a.x) * t},${a.y + (b2.y - a.y) * t}L${d.x + (c.x - d.x) * t},${d.y + (c.y - d.y) * t}`); }
  svgAdd(g, 'path', { d: lines.join(''), stroke: '#1c242c', 'stroke-opacity': 0.55, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', fill: 'none' });
}
function appendSvgShape(g, ps, k, n, turn) {
  svgAdd(g, 'polygon', { points: ps.map(p => `${p.x},${p.y}`).join(' '), fill: STAIR_FILL[k], stroke: '#1c242c', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'data-tf-flight': n, 'data-tf-turn': turn.toFixed(2), 'data-tf-shape': '1' });
}
function appendSvgArrow(g, box, k, perM) {
  const cx = box.ring.reduce((t, p) => t + p.x, 0) / 4, cy = box.ring.reduce((t, p) => t + p.y, 0) / 4;
  const size = Math.min(1.6 * perM, 0.9 * Math.min(box.w, box.h));
  const t = svgAdd(g, 'text', { x: cx, y: cy, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, 'font-weight': 900, fill: '#1c242c', 'font-family': 'system-ui, sans-serif' });
  t.textContent = k === 'down' ? '▼' : '▲';
}
// Places tarkov.dev's map leaves out, placed by hand from the user's screenshots (game metres, [x, z]).
const HAND_PLACES = {
  woods: [{
    name: 'Bunker', at: { x: -273, y: 0, z: -412.8 },
    note: 'Bunker built into the rock, east of the middle road. Its stairs go up to the entrance on the north-east side. Rooms drawn from the wiki\'s Woods map and fitted around the loot tarkov.dev lists inside; may need nudging.',
    outline: [[-264.5, -422.8], [-269.8, -422.8], [-269.8, -420.4], [-275.2, -420.4], [-275.2, -422.6], [-281.5, -422.6], [-281.5, -412.2], [-285.0, -411.8], [-286.8, -408.6], [-285.9, -407.9], [-281.5, -408.6], [-281.5, -402.7], [-264.5, -402.7]],
    walls: [[[-264.5, -414.0], [-266.6, -414.0]], [[-267.5, -414.0], [-272.1, -414.0]], [[-273.0, -414.0], [-276.4, -414.0]], [[-277.3, -414.0], [-281.5, -414.0]], [[-269.8, -422.8], [-269.8, -414.0]], [[-275.2, -422.6], [-275.2, -414.0]], [[-264.5, -407.7], [-267.4, -407.7]], [[-268.3, -407.7], [-281.5, -407.7]], [[-270.8, -413.6], [-270.8, -410.4]], [[-272.8, -411.6], [-274.9, -411.6]], [[-274.9, -411.6], [-274.9, -407.7]], [[-279.1, -413.6], [-279.1, -407.7]], [[-267.8, -407.7], [-267.8, -402.9]], [[-278.0, -405.0], [-281.0, -405.0]], [[-278.9, -405.0], [-278.9, -402.7]], [[-280.0, -405.0], [-280.0, -402.7]]],
    stairs: [[[-284.4, -411.0], [-285.6, -410.6], [-288.7, -417.5], [-287.5, -418.0]]],
    rooms: [[[-284.7, -420.3], [-290.6, -418.6], [-290.1, -416.7], [-284.1, -418.3]]],
  }],
};
// Store outlines, as the mall's 1F is drawn (game metres, x and z); they sit on the 2nd floor.
const STORES = {
  interchange: [
    { name: 'IDEA', color: '#3d8bff', at: { x: -34, y: 27, z: -235 }, outline: [[29.4, -305.3], [-94, -305.3], [-94, -280.9], [-105, -280.9], [-105, -202.3], [-94, -202.3], [-94, -179.7], [9, -179.7], [9, -199.9], [23.4, -199.9], [29.4, -205.9]] },
    { name: 'Goshan', color: '#ff4d4d', at: { x: -125, y: 27, z: -60 }, outline: [[-82, -179.7], [-132.1, -179.7], [-132.1, -138.7], [-164.9, -138.7], [-164.9, -76.1], [-148.4, -76.1], [-148.4, -34], [-164.9, -34], [-164.9, 28.6], [-132.1, 28.6], [-132.1, 68.6], [-82, 68.6]] },
    { name: 'OLI', color: '#3ddc6b', at: { x: -28, y: 27, z: 140 }, outline: [[63.1, 108.9], [49.6, 95.5], [-72.3, 95.5], [-72.3, 136.8], [-104.3, 136.8], [-104.3, 175], [-72.3, 175], [-72.3, 190.6], [69.7, 190.6], [69.7, 149.9], [63.1, 149.9]] },
  ],
};
// Prices and spots the map asked for: dropped when the character, its level or tarkov.dev's data changes.
function dropMapCaches() { valuablesCache.clear(); bpDocsCache.clear(); puzzleCache.clear(); }
// How visible markers on another floor of their building stay (the user: fainter, Dec 15).
const OFF_FLOOR = 0.12;
// The user, Dec 28: quest marks are the map's top layer. They have a pane of their own over every other mark and the
// names of rooms and shops; only the floor buttons are above it, so those always take a click. A quest mark on a
// floor that isn't shown is faint and goes back down among the ordinary marks, so it never takes their clicks.
const TOP_PANES = { 'tf-quests': 620, 'tf-pickers': 640 };
function topPane(map, name) {
  if (!map.getPane(name)) map.createPane(name).style.zIndex = TOP_PANES[name];
  return name;
}
function questToTop(m, top) {
  const el = m.getElement(), pane = mapView.map?.getPane(top ? 'tf-quests' : 'markerPane');
  if (el && pane && el.parentNode !== pane) pane.appendChild(el);
}
// Standing on a quest mark, his arrow is drawn larger, so it shows all round the mark.
function sizeMyArrow() {
  const map = mapView.map, me = mapView.layers.me, el = me?.getElement();
  if (!map || !el) return;
  const at = map.latLngToLayerPoint(me.getLatLng());
  el.classList.toggle('wide', mapView.placed.some(({ m }) => m.options.quest && m.getElement()?.closest('.leaflet-tf-quests-pane') && at.distanceTo(map.latLngToLayerPoint(m.getLatLng())) < 18));
}
function applyFloorDim() {
  dimMarks();
  sizeMyArrow();
  queueExtractNames();
}
function dimMarks() {
  if (typeof dimRaidPath === 'function') dimRaidPath();
  const meta = metaFor(app.viewMap);
  if (!floorsOf(meta).length) return;
  const ug = undergroundView();
  for (const { m, p } of mapView.placed) {
    const off = offFloor(meta, p);
    // An extract on this raid's list shows on every floor. So does every way out of End of the Line, with its floor named.
    if (m.options.mine || m.options.everyFloor) { m.setOpacity(off ? 0.75 : 1); m.setZIndexOffset(m.options.baseZ || 0); continue; }
    // In the Underground view, markers above ground are hidden, not just faded.
    // On a map with one floor picker for everything (Labs), markers on other floors are hidden too, so the
    // floor shown reads on its own (the user, Dec 15); a quest's click still switches to its floor.
    let gone = off && ONE_FLOOR_MARKERS.has(app.viewMap);
    if (ug) { const { b, f } = floorAt(meta, p); gone = !(b && b.key === ug.b.key && f === ug.sel); }
    m.setOpacity(gone ? 0 : off ? OFF_FLOOR : 1);
    m.getElement()?.classList.toggle('tf-gone', gone);
    m.setZIndexOffset(off || gone ? -500 : m.options.baseZ || 0);
    if (m.options.quest) questToTop(m, !off && !gone);
  }
  for (const { shape, p } of mapView.storeShapes || []) {
    const off = offFloor(meta, p);
    // On its own drawn floor a store is coloured already, and an outline there would run over its walls and doorways.
    const drawn = !off && mapView.handLayer && !mapView.plain;
    shape.setStyle({ opacity: drawn ? 0 : off ? OFF_FLOOR : 1, fillOpacity: drawn ? 0 : off ? 0.02 : 0.1 });
  }
}

// One small column of floor buttons beside each building; the whole-map floors sit in the corner.
function pickerHtml(meta, b) {
  const sel = mapView.floorSel.get(b.key);
  return b.order.map(i => `<button type="button" data-bld="${esc(b.key)}" data-fl="${i}" class="${i === sel ? 'on' : ''}" title="${esc(floorName(meta, i, b))}">${esc(b.whole ? floorName(meta, i, b) : floorShort(meta, i, b))}</button>`).join('');
}
function drawFloorPickers() {
  const map = mapView.map, meta = metaFor(app.viewMap);
  if (mapView.pickers) { mapView.pickers.remove(); mapView.pickers = null; }
  if (mapView.wholePicker) { mapView.wholePicker.remove(); mapView.wholePicker = null; }
  if (!map) return;
  const g = L.layerGroup();
  const ug = undergroundView();
  for (const b of mapView.buildings) {
    if (ug && !b.whole) continue;
    if (b.whole) {
      const c = L.control({ position: 'topright' });
      c.onAdd = () => { const d = L.DomUtil.create('div', 'fp fp-whole leaflet-bar'); d.innerHTML = pickerHtml(meta, b); L.DomEvent.disableClickPropagation(d); return d; };
      mapView.wholePicker = c.addTo(map);
      continue;
    }
    const icon = L.divIcon({ className: 'fp-pin', html: `<div class="fp" data-for="${esc(b.key)}"${b.planned ? ` title="${esc(b.name)}"` : ''}>${pickerHtml(meta, b)}</div>`, iconSize: [0, 0] });
    if (b.label && namesOn()) L.marker([(b.box.z0 + b.box.z1) / 2, (b.box.x0 + b.box.x1) / 2], { icon: L.divIcon({ className: '', html: `<span class="store-name place-name small bld-name" data-place style="--c:#8b929a">${esc(b.name)}</span>`, iconSize: [0, 0] }), interactive: false, keyboard: false, pane: placesPane(map) }).addTo(g);
    const m = L.marker([0, 0], { icon, pane: topPane(map, 'tf-pickers'), keyboard: false });
    m.tfBuilding = b;
    m.addTo(g);
  }
  mapView.pickers = g.addTo(map);
  placeFloorPickers();
  drawPlaceNames(map);
}
// Beside the building's top-right corner on screen; hidden while the building is only a few pixels.
function placeFloorPickers() {
  const map = mapView.map;
  if (!map || !mapView.pickers) return;
  mapView.pickers.eachLayer(m => {
    const b = m.tfBuilding;
    if (!b) return;
    const pts = [[b.box.z0, b.box.x0], [b.box.z1, b.box.x1]].map(c => map.latLngToLayerPoint(c));
    // Underground areas that hold buildings above them (Reserve) keep their picker at the far corner.
    const x = b.under ? Math.min(pts[0].x, pts[1].x) - 30 : Math.max(pts[0].x, pts[1].x), y = b.under ? Math.max(pts[0].y, pts[1].y) : Math.min(pts[0].y, pts[1].y);
    const wide = Math.abs(pts[0].x - pts[1].x), tall = Math.abs(pts[0].y - pts[1].y);
    m.setLatLng(map.layerPointToLatLng([x, y]));
    m.getElement()?.classList.toggle('fp-tiny', Math.max(wide, tall) < 24);
  });
}
document.addEventListener('click', e => {
  const btn = e.target.closest('button[data-bld]');
  if (btn) { e.preventDefault(); e.stopPropagation(); setBuildingFloor(btn.dataset.bld, Number(btn.dataset.fl)); return; }
  const a = e.target.closest('a[data-floor]');
  if (!a) return;
  e.preventDefault();
  setBuildingFloor(a.dataset.bld, Number(a.dataset.floor));
  mapView.map?.closePopup();
});

function floorPopup(m, p, html) {
  m.bindPopup(() => {
    const meta = metaFor(app.viewMap), { b, f } = floorAt(meta, p);
    if (!b) return html;
    const sel = mapView.floorSel.get(b.key);
    return html + `<div class="muted popup-floor">${esc(floorName(meta, f, b))}${f !== sel ? ` · <a href="#" data-bld="${esc(b.key)}" data-floor="${f}">Show this floor</a>` : ''}</div>`;
  });
}
// Adds a marker that knows its floor; popups say which floor and offer to switch that building to it.
function place(group, p, icon, popupHtml, opts = {}) {
  const m = L.marker(pos(p), { icon, ...opts });
  m.options.baseZ = opts.zIndexOffset || 0;
  if (popupHtml != null) floorPopup(m, p, popupHtml);
  m.addTo(group);
  mapView.placed.push({ m, p });
  return m;
}

async function showMap(normalizedName, force = false) {
  normalizedName = viewOf(normalizedName);
  if (!normalizedName) return;
  const meta = metaFor(normalizedName);
  if (!meta) return;
  app.viewMap = normalizedName;
  localStorage.setItem('tf-map', normalizedName);
  $('#map-select').value = normalizedName;
  // Maps tarkov.dev has only pictures for may have a drawing of the app's own (drawn-maps.js).
  const drawnOnly = !meta.svgPath && !!window.DRAWN_MAPS?.[normalizedName];
  // Styles (the user, Dec 18: "just copy 1 of the maps"): "tarkov.dev map" shows tarkov.dev's own map as it is,
  // with its own floors (drawing or floor pictures) and no drawing of the app's; Drawing adds the app's
  // drawn floors; Satellite uses the picture map.
  const wanted = $('#map-style').value;
  // A map only the app has drawn (End of the Line) has one look, whatever style is picked.
  $('#style-field').hidden = !(meta.svgPath || meta.tilePath);
  mapView.plain = wanted === 'plain' && !!(meta.svgPath || meta.tilePath);
  const style = wanted === 'tile' ? (meta.tilePath ? 'tile' : 'svg')
    : mapView.plain ? (meta.svgPath ? 'svg' : 'tile')
    : (meta.svgPath || drawnOnly ? 'svg' : 'tile');
  mapView.drawnOnly = drawnOnly && style === 'svg' && !mapView.plain;
  const key = `${normalizedName}:${wanted}`;
  if (mapView.metaKey === key && !force) { drawOverlays(); return; }
  const newMap = !mapView.metaKey?.startsWith(`${normalizedName}:`);
  mapView.metaKey = key;
  if (newMap) mapView.floorSel = new Map();

  if (mapView.map) { mapView.map.remove(); mapView.map = null; }
  mapView.svgInner = null; mapView.floorTiles = []; mapView.veils = []; mapView.svgEls = null; mapView.ghost = null; mapView.ghostSvg = null;
  mapView.pickers = null; mapView.wholePicker = null;
  // Floors drawn with no outline wait for the drawing to be measured; the rest are ready now.
  const pending = freeSvgFloorsOf(meta);
  mapView.buildings = buildBuildings(meta, [], pending);
  const bounds = toBounds(meta.bounds);
  const maxZoom = Math.max(7, meta.maxZoom || 5);
  // Drawings can zoom out until the whole map fits: on Woods the south edge, with two extracts, was below the window.
  const minZoom = meta.minZoom ?? 1;
  const map = L.map('map', { crs: makeCRS(meta), minZoom: style === 'svg' ? minZoom - 2 : minZoom, maxZoom, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, attributionControl: true });
  mapView.map = map;
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution(`${meta.own ? 'Walls: drawn for Tarkov Friend. Marks' : 'Map'}: <a href="https://tarkov.dev/map/${esc(normalizedName)}" target="_blank" rel="noopener">tarkov.dev</a>${meta.author ? ` / ${esc(meta.author)}` : ''}`);
  addRaidInfo(map);
  addShotZoom(map); // before the names, which keep clear of it
  fitWithNames(map, bounds);
  if (style === 'svg') map.setMinZoom(Math.min(minZoom, map.getZoom()));
  const c = bounds.getCenter(), sw = bounds.getSouthWest(), ne = bounds.getNorthEast();
  map.setMaxBounds(L.latLngBounds([c.lat + (sw.lat - c.lat) * 1.5, c.lng + (sw.lng - c.lng) * 1.5], [c.lat + (ne.lat - c.lat) * 1.5, c.lng + (ne.lng - c.lng) * 1.5]));
  mapView.callouts = []; mapView.names = null;
  watchExtractNames(map); // before the other names, which move out of the extract names' way
  map.on('zoomend viewreset', () => { sizeMyArrow(); clipFloorTiles(); placeFloorPickers(); sizeRoomLabels(); queuePlaceNames(); requestAnimationFrame(declutterKeyLabels); });
  map.on('moveend', () => { queuePlaceNames(); requestAnimationFrame(declutterKeyLabels); });

  renderMapNote();
  if (meta.blank) L.rectangle(bounds, { color: '#3a4046', weight: 1, fill: false, interactive: false }).addTo(map);
  else if (style === 'tile' || (!meta.svgPath && !mapView.drawnOnly)) L.tileLayer(meta.tilePath, { tileSize: meta.tileSize || 256, bounds, maxNativeZoom: meta.maxZoom, maxZoom }).addTo(map);
  // The drawing: shown in the drawing style. In the picture style it is measured invisibly, then
  // shows only the floors that have no pictures of their own (above the faded ground, below floor pictures).
  if (meta.svgPath && (style !== 'tile' || svgFloorsOf(meta).size)) {
    if (style === 'tile' && !map.getPane('tf-floorsvg')) map.createPane('tf-floorsvg').style.zIndex = 440;
    const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const overlay = L.svgOverlay(svgEl, toBounds(meta.svgBounds) || bounds, { interactive: false, ...(style === 'tile' ? { className: 'tf-ghost', pane: 'tf-floorsvg' } : {}) }).addTo(map);
    if (style === 'tile') mapView.ghost = overlay;
    fetch(meta.svgPath).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); }).then(text => {
      if (map !== mapView.map) return;
      svgEl.innerHTML = text.replace(/<\?xml[^>]*\?>/, '');
      if (!mapView.plain) yellowRamps(svgEl);
      const inner = svgEl.querySelector('svg');
      if (inner?.getAttribute('viewBox')) svgEl.setAttribute('viewBox', inner.getAttribute('viewBox'));
      if (!mapView.plain) try { restyleSvgStairs(inner, meta); } catch (e) { console.warn('stairs', e); }
      if (style === 'tile') mapView.ghostSvg = inner || null; else mapView.svgInner = inner || null;
      measureFloors();
      applyFloorDrawing();
      followMyFloor();
    }).catch(() => {
      if (map !== mapView.map) return;
      if (style !== 'tile') toast("Couldn't load the map drawing.", 'warn');
      // Without the drawing, those floors cover the whole map.
      if (mapView.ghost) { mapView.ghost.remove(); mapView.ghost = null; mapView.ghostSvg = null; }
      mapView.buildings = buildBuildings(meta, []);
      applyFloorDrawing(); applyFloorDim(); drawFloorPickers();
      if (mapView.followPending) { followMyFloor(); mapView.followPending = null; }
    });
  }
  mapView.layers = {};
  applyFloorDrawing();
  drawOverlays();
}

function profile(mode = app.mode) { return app.settings.profiles?.[mode] || {}; }
function taskStatus(id) { return app.progress[id] || null; }
// Trader loyalty levels the app has evidence for on this character: a quest he has started or finished
// that needed loyalty level N with a trader means he has at least N there. Nothing else tells us.
function loyaltySeen() {
  const seen = {};
  for (const t of app.tasks) {
    const st = taskStatus(t.id);
    if (st !== 'active' && st !== 'done') continue;
    for (const r of t.traderRequirements || []) if (r.type === 'level' && r.value > (seen[r.trader] || 1)) seen[r.trader] = r.value;
  }
  return seen;
}
// "Could take" is a guess from what the app knows of this character: earlier quests marked done, his level
// and the loyalty levels it has seen. A quest needing a loyalty level it hasn't seen doesn't count.
// tarkov.dev has a hidden unlock for some quests that it can't name (hiddenUnlock). Those never count, or the
// list fills with quests he doesn't have; the log or a tap still marks them active (the user, Dec 18 and 23).
function isAvailable(t, seen) { return !t.hiddenUnlock && couldTake(t, seen); }
function couldTake(t, seen) {
  if (taskStatus(t.id)) return false;
  if ((t.minPlayerLevel || 0) > (profile().playerLevel || 1)) return false;
  const loyal = seen || loyaltySeen();
  if ((t.traderRequirements || []).some(r => r.type === 'level' && r.value > (loyal[r.trader] || 1))) return false;
  return (t.taskRequirements || []).every(r => needMet(r));
}
// Is one earlier-quest requirement met? It lists every state it takes: "active or complete" means started,
// "complete or failed" means over either way. Done counts as started.
function needMet(r) {
  const st = taskStatus(r.task?.id);
  const want = (r.status || []).map(s => String(s).toLowerCase());
  if (!want.length) return st === 'done';
  return (st === 'done' && (want.includes('complete') || want.includes('active')))
    || (st === 'active' && want.includes('active')) || (st === 'failed' && want.includes('failed'))
    || !want.some(w => ['complete', 'active', 'failed'].includes(w));
}

const PALETTE = ['#e6b35a', '#6ac2e6', '#e67a6a', '#8ee67a', '#c28ee6', '#e6e06a', '#6ae6c2', '#e68ec8', '#a3b8e6', '#e6a36a'];
function colorFor(id) { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }

// All objective markers for one map: [{ task, obj, latlng, kind }]
function objectivePoints(mapNorm, tasks) {
  const maps = mapsOf(mapNorm);
  if (!maps.length) return [];
  const onMap = m => m && maps.some(x => m.id === x.id || m.normalizedName === x.normalizedName);
  const out = [];
  for (const t of tasks) {
    for (const obj of t.objectives || []) {
      for (const z of obj.zones || []) if (z?.position && onMap(z.map)) out.push({ task: t, obj, p: z.position, kind: 'zone', near: z.near, unsure: z.sure === false });
      for (const loc of obj.possibleLocations || []) if (onMap(loc.map)) for (const p of loc.positions || []) out.push({ task: t, obj, p, kind: 'item' });
    }
  }
  return out;
}

function objectiveText(obj) {
  let s = obj.description || obj.type;
  if (obj.count > 1 && !/\d/.test(s)) s += ` (x${obj.count})`;
  if (obj.foundInRaid) s += ' (found in raid)';
  if (obj.sure === false) s += ' (?)';
  return s;
}
// Season 2's new quests, written in from player guides until tarkov.dev has them (lib/newquests.js).
const byHandTag = t => (t.byHand ? '<span class="tag by-hand" title="From player guides. The game\'s log can\'t mark it yet, so mark it yourself.">from guides</span>' : '');
const unlockText = t => t.unlock || "an unlock tarkov.dev doesn't name";

function drawOverlays() {
  const map = mapView.map;
  if (!map) return;
  for (const l of Object.values(mapView.layers)) l.remove();
  mapView.layers = {};
  mapView.markersByTask = {};
  mapView.placed = [];
  mapView.callouts = [];
  const meta = metaFor(app.viewMap);
  const apiMap = apiMapFor(app.viewMap);

  // Quests
  const showAvail = $('#layer-available').checked;
  const seen = showAvail ? loyaltySeen() : null;
  const tasks = app.tasks.filter(t => taskStatus(t.id) === 'active' || (showAvail && isAvailable(t, seen)));
  const pts = objectivePoints(app.viewMap, tasks);
  if ($('#layer-quests').checked) {
    const g = L.layerGroup();
    for (const pt of pts) {
      const color = colorFor(pt.task.id);
      const icon = L.divIcon({ className: '', html: MARK.quest(pt.kind, color, pt), iconSize: [14, 14], iconAnchor: [7, 7] });
      const m = place(g, pt.p, icon, `<h4>${esc(pt.task.name)}</h4><div class="muted">${esc(pt.task.trader?.name)}${taskStatus(pt.task.id) ? '' : ' · not started'}</div><p>${esc(objectiveText(pt.obj))}</p>${pt.kind === 'item' ? '<div class="muted">Possible item spot</div>' : ''}${pt.near ? `<div class="muted">${pt.unsure ? 'Not confirmed: guides don\'t agree, or only one has it. ' : ''}From player guides, within about ${pt.near} metres.</div>` : ''}${pt.task.note ? `<p class="muted">${esc(pt.task.note)}</p>` : ''}${pt.task.wikiLink ? `<a href="${esc(pt.task.wikiLink)}" target="_blank" rel="noopener">Wiki</a>` : ''}`, { title: pt.task.name, quest: true, pane: topPane(map, 'tf-quests') });
      (mapView.markersByTask[pt.task.id] ||= []).push(m);
    }
    g.addTo(map); mapView.layers.quests = g;
  }

  // Extracts and transits: a sign on the spot, the name beside the map with a line to it (callouts.js)
  const ex = L.layerGroup();
  // The ones on this raid's own list stand out and show whatever is ticked; the rest are faint.
  const mine = raidExtractMarks();
  const mineClass = r => (r ? ` mine${r.red ? ' red' : r.state === 'none' ? '' : ' ask'}` : mine?.size ? ' not-mine' : '');
  const mineOpts = r => (r ? { mine: true, zIndexOffset: r.red ? 500 : 550 } : {});
  const mineTag = r => (r ? raidExtractTagHtml(r) : '');
  // Red with the game's reason: that is what it needs, so the reason takes the needs' place on the mark.
  // End of the Line has two ways out and a transit on eight stacked floors: each shows on all of them, with its floor's name.
  const floorTag = p => (app.viewMap === 'end-of-the-line' ? `<span class="ex-floor">${esc(floorName(meta, floorOf(meta, p)).split(' · ')[0])}</span>` : '');
  const allFloors = app.viewMap === 'end-of-the-line' ? { everyFloor: true } : {};
  const under = (r, needs) => (r?.red && r.reason ? `<span class="ex-why">${esc(r.reason)}</span>` : needChipsHtml(needs));
  for (const e of extractsHere(apiMap)) {
    if (!e.position || (EXTRACT_FIXES[app.viewMap]?.drop || []).includes((e.name || '').toLowerCase())) continue;
    const f = e.faction || 'shared', row = mine?.get(extractKey(e));
    if (row) { /* on his list: always shown */ }
    else if (isOldExtract(e)) continue;
    else if (f === 'pmc' && !$('#layer-pmc').checked) continue;
    else if (f === 'scav' && !$('#layer-scav').checked) continue;
    else if (f === 'shared' && !$('#layer-pmc').checked && !$('#layer-scav').checked) continue;
    const to = EXTRACT_FIXES[app.viewMap]?.move?.[(e.name || '').toLowerCase()];
    const needs = extractNeeds(e), cond = needs.map(needText);
    const cls = `${esc(f)}${mineClass(row)}`;
    exCallout(ex, place(ex, to ? { ...e.position, x: to[0], z: to[1] } : e.position, exIcon(cls, `${esc(e.name)}${mineTag(row)}${floorTag(e.position)}${under(row, needs)}`),
      `<h4>${esc(e.name)}</h4>${row ? `<p>${esc(raidExtractSays(row))}</p>` : ''}${cond.length ? `<ul class="ex-conds">${cond.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}`, { zIndexOffset: 450, ...allFloors, ...mineOpts(row) }), cls); // over the bosses, so it can be read
  }
  for (const t of apiMap?.transits || []) {
    const row = mine?.get(transitKey(t));
    if (!t.position || (!row && !$('#layer-transits').checked)) continue;
    const cls = `transit${mineClass(row)}`;
    exCallout(ex, place(ex, t.position, exIcon(cls, `${esc(t.description || 'Transit')}${mineTag(row)}${floorTag(t.position)}${under(row, [])}`), `<h4>${esc(t.description || 'Transit')}</h4>${row ? `<p>${esc(raidExtractSays(row))}</p>` : ''}`, { zIndexOffset: 440, ...allFloors, ...mineOpts(row) }), cls);
  }
  ex.addTo(map); mapView.layers.extracts = ex;
  renderRaidPanel();

  // Big stores, outlined in their own colours; their names are with the other big places (places.js).
  mapView.storeShapes = [];
  const stores = STORES[app.viewMap] || [];
  if (stores.length) {
    const sg = L.layerGroup();
    // Above the app's own floor drawing, so the outlines stay on the mall's drawn floors.
    if (!map.getPane('tf-stores')) map.createPane('tf-stores').style.zIndex = 460;
    for (const st of stores) {
      const shape = L.polygon(st.outline.map(([x, z]) => [z, x]), { pane: 'tf-stores', color: st.color, weight: 3, fillColor: st.color, fillOpacity: 0.1, interactive: false }).addTo(sg);
      mapView.storeShapes.push({ shape, p: st.at });
    }
    sg.addTo(map); mapView.layers.stores = sg;
  }

  const places = HAND_PLACES[app.viewMap] || [], names = namesOn();
  if (places.length) {
    const pg = L.layerGroup();
    const ll = pts => pts.map(([x, z]) => [z, x]);
    for (const pl of places) {
      if (mapView.plain) { if (names) place(pg, pl.at, L.divIcon({ className: '', html: `<span class="store-name place-name${pl.small ? ' small' : ''}" style="--c:#e5484d">${esc(pl.name)}</span>`, iconSize: [0, 0] }), `<h4>${esc(pl.name)}</h4><p>${esc(pl.note || '')}</p>`); continue; }
      if (pl.outline) L.polygon(ll(pl.outline), { color: '#1c242c', weight: 2, fillColor: '#8b929a', fillOpacity: 0.9, interactive: false }).addTo(pg);
      for (const w of pl.walls || []) L.polyline(ll(w), { color: pl.outline ? '#1c242c' : '#e5484d', weight: pl.outline ? 2 : 4, interactive: false }).addTo(pg);
      for (const r of pl.rooms || []) L.polygon(ll(r), { color: '#1c242c', weight: 2, fillColor: '#8b929a', fillOpacity: 0.9, interactive: false }).addTo(pg);
      for (const st of pl.stairs || []) drawStair(pg, st, 'up', 'overlayPane');
      if (names) place(pg, pl.at, L.divIcon({ className: '', html: `<span class="store-name place-name${pl.small ? ' small' : ''}" style="--c:${pl.outline ? '#8b929a' : '#e5484d'}">${esc(pl.name)}</span>`, iconSize: [0, 0] }), `<h4>${esc(pl.name)}</h4><p>${esc(pl.note || '')}</p>`);
    }
    pg.addTo(map); mapView.layers.places = pg;
  }

  drawMapExtras(map, apiMap, tasks);

  // Me
  const p = app.state.position;
  if ($('#layer-me').checked && p && (!p.map || viewOf(p.map) === app.viewMap)) {
    let add = meta?.coordinateRotation || 0;
    if (add === 90 || add === 270) add += 180;
    const deg = (p.yaw || 0) + add;
    const icon = L.divIcon({ className: 'me', html: MARK.me(deg), iconSize: [28, 28], iconAnchor: [14, 14] });
    const me = L.marker(pos(p), { icon, zIndexOffset: 1000, title: 'You (last screenshot)' }).bindTooltip(`You, from screenshot at ${new Date(p.at).toLocaleTimeString()}${floorAt(meta, p).b ? `, ${floorName(meta, floorAt(meta, p).f, floorAt(meta, p).b)}` : ''}`);
    me.addTo(map); mapView.layers.me = me;
  }
  mapView.path = null;
  if (typeof drawRaidPath === 'function') drawRaidPath(map);

  applyFloorDim();
  drawFloorPickers();
  renderMapQuestList(tasks, pts);
  renderLegend();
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
const LOCK_KIND = { door: 'Locked door', container: 'Locked container', trunk: 'Locked car trunk' };

// Groups spots into areas: same zone name (digits dropped) within `dist` metres, then any two areas
// closer than `join` metres. Each area gets the middle of its spots.
function areasOf(items, dist, join) {
  const d2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
  const mid = list => ({ x: list.reduce((s, i) => s + i.p.x, 0) / list.length, y: list.reduce((s, i) => s + (i.p.y ?? 0), 0) / list.length, z: list.reduce((s, i) => s + i.p.z, 0) / list.length });
  const byZone = new Map();
  for (const it of items) { const k = String(it.zone || '').replace(/[\d_\s]+$/, '').toLowerCase(); (byZone.get(k) || byZone.set(k, []).get(k)).push(it); }
  let areas = [];
  for (const list of byZone.values()) {
    const left = [...list];
    while (left.length) {
      const area = [left.shift()];
      for (let grew = true; grew;) {
        grew = false;
        for (let i = left.length - 1; i >= 0; i--) if (area.some(a => d2(a.p, left[i].p) <= dist * dist)) { area.push(left.splice(i, 1)[0]); grew = true; }
      }
      areas.push(area);
    }
  }
  for (let merged = true; merged;) {
    merged = false;
    for (let i = 0; i < areas.length && !merged; i++) for (let j = i + 1; j < areas.length && !merged; j++) {
      if (d2(mid(areas[i]), mid(areas[j])) <= join * join) { areas[i] = areas[i].concat(areas[j]); areas.splice(j, 1); merged = true; }
    }
  }
  return areas.map(list => ({ p: mid(list), items: list }));
}
const isCultist = b => /sectant|cultist/i.test(`${b.key} ${b.name}`);
// A spawn zone's name in words. tarkov.dev has the game's own code for some ("GateTowerLeft").
function zoneLabel(n) {
  const s = String(n || '');
  if (!s || /\s/.test(s)) return s || 'This area';
  const words = s.replace(/^(Bot)?Zone_?/i, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([A-Z0-9])([A-Z][a-z])/g, '$1 $2')
    .split(' ').filter(w => w && !/\d/.test(w)).join(' ').trim();
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : 'This area';
}
// Bosses (or cultists): one marker per area, with every boss that can spawn there.
function drawBosses(map, entries, layerKey) {
  if (!entries.length) return;
  const g = L.layerGroup();
  const byBoss = new Map();
  for (const b of entries) (byBoss.get(b.key) || byBoss.set(b.key, []).get(b.key)).push(b);
  const spots = [];
  for (const list of byBoss.values()) {
    const b = list[0];
    // Night Factory's entries count as that boss's night chance (the user, Dec 15).
    const odds = l => (l.length ? 1 - l.reduce((a, e) => a * (1 - Math.min(1, e.chance)), 1) : null);
    const day = odds(list.filter(e => !e.night)), night = odds(list.filter(e => e.night));
    const chance = day ?? night;
    const escorts = list.flatMap(e => e.escorts).filter((x, i, a) => a.findIndex(y => y.name === x.name) === i);
    const items = [];
    for (const e of list) for (const loc of e.locations) for (const p of loc.positions) items.push({ p, zone: loc.name, chance: loc.chance });
    for (const a of areasOf(items, 120, 60)) {
      const zones = new Map();
      for (const it of a.items) { const n = zoneLabel(it.zone); zones.set(n, Math.max(zones.get(n) || 0, it.chance)); }
      spots.push({ p: a.p, boss: b, chance, day, night, escorts, zones });
    }
  }
  // Different bosses that share an area become one marker.
  for (const a of areasOf(spots.map(s => ({ p: s.p, zone: '', s })), 45, 45)) {
    const here = a.items.map(i => i.s).filter((s, i, arr) => arr.findIndex(o => o.boss.key === s.boss.key) === i).sort((x, y) => y.chance - x.chance);
    const icon = L.divIcon({ className: '', html: MARK.bosses(layerKey, here.map(s => ({ name: s.boss.name, image: s.boss.image, chance: s.chance }))), iconSize: [0, 0] });
    const popup = here.map(s => {
      const zones = [...s.zones].map(([n, c]) => `${esc(n)} (${pct(c)} of the time when ${esc(s.boss.name)} spawns)`).join('<br>');
      const guards = s.escorts.length ? `<p>Guards: ${s.escorts.map(x => `${x.min === x.max ? x.min : `${x.min} to ${x.max}`} ${esc(x.name)}`).join(', ')}</p>` : '';
      const rw = RAID_WORDS[app.viewMap] || ['day', 'night'];
      const when = s.night == null ? `Spawns in ${pct(s.chance)} of raids${layerKey === 'cultists' ? ', at night only' : ''}.`
        : s.day == null ? `Spawns in ${pct(s.night)} of ${rw[1]} raids only.` : `Spawns in ${pct(s.day)} of ${rw[0]} raids and ${pct(s.night)} of ${rw[1]} raids.`;
      const un = layerKey === 'untar' ? '<p>They leave PMCs alone unless you hit one, ignore a warning, enter a sealed area, open their cache or kill without cause. After that they\'re hostile for the raid.</p>' : '';
      return `<h4>${esc(s.boss.name)}</h4>${un}<p>${when}</p><p class="muted">${zones}</p>${guards}`;
    }).join('');
    place(g, a.p, icon, popup, { title: here.map(s => `${s.boss.name} ${pct(s.chance)}`).join(', '), zIndexOffset: 400 });
  }
  g.addTo(map); mapView.layers[layerKey] = g;
}

// The named room nearest a spot on its own floor, on maps the app draws itself (Labs' room names).
function roomNear(p) {
  const D = window.DRAWN_MAPS?.[app.viewMap];
  if (!D?.names || !p) return null;
  const meta = metaFor(app.viewMap), { f } = floorAt(meta, p);
  const key = f < 0 ? 'ground' : floorsOf(meta)[f]?.name;
  let best = null, bd = 14;
  for (const [t, x, z] of D.names[key] || []) { const d = Math.hypot(x - p.x, z - p.z); if (d < bd) { bd = d; best = t; } }
  return best;
}
// A key's name as players say it: "Black keycard", "Arsenal room key", not the game's short code.
function keyLabel(l) {
  const n = l.keyName || '';
  const card = /keycard\s*\(([^)]+)\)/i.exec(n) || /^([A-Za-z]+) keycard/i.exec(n) || /keycard with an? ([A-Za-z]+) marking/i.exec(n);
  if (card && /with an? \w+ marking/i.test(n)) return `${card[1][0].toUpperCase()}${card[1].slice(1)}-marked keycard`;
  if (card) return `${card[1].trim()} keycard`;
  if (/arsenal storage/i.test(n)) return 'Arsenal room key';
  if (/manager'?s office/i.test(n)) return "Manager's office key";
  if (/weapon testing/i.test(n)) return 'Weapon testing key';
  if (/residential unit/i.test(n)) return 'Residential unit keycard';
  if (/admin'?s? (office )?key|administrator/i.test(n)) return "Admin's key";
  return l.keyShort || (n ? n.split(' ').slice(0, 2).join(' ') : '?');
}

const lootKind = c => (/safe/.test(c.kind) ? 'safe' : /cache/.test(c.kind) ? 'cache' : /cabinet/.test(c.kind) ? 'cabinet' : 'jacket');
const bossesOn = view => mapsOf(view).flatMap((m, i) => (m.bosses || []).map(b => (i ? { ...b, night: true } : b)));
// Bosses, locked doors, switches, loot spots and PMC spawns, all from tarkov.dev for the picked game mode.
function drawMapExtras(map, apiMap, tasks) {
  if (!apiMap) return;
  // Bosses and cultists: one marker per area. Cultists only come out at night, so they have their own box.
  const bosses = bossesOn(app.viewMap);
  showUntarRow(bosses);
  if ($('#layer-bosses').checked) drawBosses(map, bosses.filter(b => !isCultist(b) && !isUntar(b)), 'bosses');
  if ($('#layer-untar').checked) drawBosses(map, bosses.filter(isUntar), 'untar');
  if ($('#layer-cultists').checked) drawBosses(map, bosses.filter(isCultist), 'cultists');
  // Locked doors: quest keys always show with the quests; the rest when "Locked doors" is ticked.
  const needed = questKeys();
  const showDoors = $('#layer-doors').checked, showQuests = $('#layer-quests').checked;
  if ((showDoors || showQuests) && apiMap.locks?.length) {
    const g = L.layerGroup(), named = [];
    for (const l of apiMap.locks) {
      const quests = l.keyId ? needed.get(l.keyId) : null;
      if (!(showDoors || (quests && showQuests))) continue;
      const label = keyLabel(l), p = l.position;
      // Two leaves of one door (or two doors side by side) for the same key: one name, a mark on each.
      const twin = p && named.some(n => n.label === label && Math.hypot(n.p.x - p.x, n.p.z - p.z) < 9 && Math.abs((n.p.y || 0) - (p.y || 0)) < 2);
      if (p && !twin) named.push({ label, p });
      const icon = L.divIcon({ className: '', html: MARK.lock(twin ? null : label, quests), iconSize: [0, 0] });
      place(g, l.position, icon, `<h4>${esc(LOCK_KIND[l.type] || 'Locked')}</h4><p>${l.keyName ? `Key: ${esc(l.keyName)}` : "Key isn't known."}</p>${roomNear(l.position) ? `<p>Opens a door at ${esc(roomNear(l.position))}.</p>` : ''}${l.needsPower ? '<p class="muted">Needs the power on.</p>' : ''}${quests ? `<p>Your quests need it: ${[...quests].map(esc).join(', ')}</p>` : ''}`, { zIndexOffset: quests ? 650 : 0 }); // a door his quests need: over everything but his own arrow and the quest marks
    }
    g.addTo(map); mapView.layers.doors = g;
    requestAnimationFrame(() => requestAnimationFrame(declutterKeyLabels));
  }
  if ($('#layer-switches').checked && apiMap.switches?.length) {
    const g = L.layerGroup();
    for (const x of apiMap.switches) {
      place(g, x.position, L.divIcon({ className: '', html: MARK.switch(), iconSize: [0, 0] }), `<h4>${esc(x.name || 'Switch or lever')}</h4>${x.type ? `<p class="muted">${esc(x.type)}</p>` : ''}`, { title: x.name || 'Switch or lever' });
    }
    g.addTo(map); mapView.layers.switches = g;
  }
  for (const [layer, kind] of Object.entries(LOOT_LAYERS)) {
    const here = (apiMap.loot || []).filter(c => lootKind(c) === kind);
    // A box tarkov.dev lists nothing for on this map says so, or a tick would seem to do nothing.
    $(`#layer-${layer}`).closest('label').classList.toggle('none-here', !here.length);
    if (!$(`#layer-${layer}`).checked || !here.length) continue;
    const g = L.layerGroup();
    for (const c of here) {
      const n = c.cabinets || 1, name = n > 1 ? `${n} filing cabinets side by side` : c.name;
      // Filing cabinets lie under the other loot: there are many of them.
      place(g, c.position, L.divIcon({ className: '', html: MARK.loot(kind, n), iconSize: [0, 0] }), `<h4>${esc(name)}</h4>${c.drawers ? `<p class="muted">${c.drawers} drawer${c.drawers > 1 ? 's' : ''} to search.</p>` : ''}`, { title: name, zIndexOffset: kind === 'cabinet' ? -30 : 0 });
    }
    g.addTo(map); mapView.layers[layer] = g;
  }
  if ($('#layer-spawns').checked && apiMap.pmcSpawns?.length) {
    const g = L.layerGroup();
    // tarkov.dev lists every spot in a spawn area: one X per area is enough, on the real
    // spot nearest the area's middle. Its popup says how many spots the area has.
    for (const a of areasOf(apiMap.pmcSpawns.map(sp => ({ p: sp.position, zone: sp.zone })), 40, 25)) {
      const n = a.items.length, far = i => Math.hypot(i.p.x - a.p.x, i.p.z - a.p.z);
      const p = a.items.reduce((b, i) => (far(i) < far(b) ? i : b)).p;
      place(g, p, L.divIcon({ className: '', html: MARK.spawn(), iconSize: [0, 0] }), `<h4>PMC spawn</h4><p class="muted">${n > 1 ? `${n} spawn spots around here.` : 'One spawn spot.'}</p>`, { title: n > 1 ? `PMC spawn area, ${n} spots` : 'PMC spawn', zIndexOffset: -50 });
    }
    g.addTo(map); mapView.layers.spawns = g;
  }
  if ($('#layer-valuables').checked) drawValuables(map);
  if ($('#layer-bpdocs').checked) drawBpDocs(map);
  $('#puzzles-row').hidden = app.viewMap !== 'the-labyrinth';
  if (app.viewMap === 'the-labyrinth' && $('#layer-puzzles').checked) drawPuzzles(map);
}

// Labyrinth puzzles (the user, Dec 18): what each trap chamber needs and where it lies. Keys are colored by
// the chamber they open; the chamber's own steps are in its popup and in the trap room's popup.
const puzzleCache = new Map();
const CHAMBER_COLOR = { 1: '#7bd389', 2: '#7cc7ff', 3: '#ff9a4d', 4: '#ffd84d', 5: '#d39bff' };
let puzzleChambers = [];
function chamberSteps(n) {
  const c = puzzleChambers.find(x => x.n === n);
  return c ? `<ol class="steps">${c.steps.map(t => `<li>${esc(t)}</li>`).join('')}</ol>` : '';
}
function drawPuzzles(map) {
  const key = `${app.mode}:${app.viewMap}`;
  const got = puzzleCache.get(key);
  if (!got) {
    puzzleCache.set(key, 'loading');
    api(`/api/maps/puzzles?mode=${encodeURIComponent(app.mode)}&map=${encodeURIComponent(app.viewMap)}`)
      .then(r => { puzzleCache.set(key, r); puzzleChambers = r.chambers || []; if (map === mapView.map) drawOverlays(); })
      .catch(() => { puzzleCache.delete(key); toast("Couldn't load the Labyrinth puzzle spots.", 'warn'); });
    return;
  }
  if (got === 'loading' || !got.spots) return;
  puzzleChambers = got.chambers || [];
  const g = L.layerGroup();
  for (const s of got.spots) {
    const up = s.upstairs ? '<p class="muted">Upstairs.</p>' : '';
    const steps = s.chamber && (s.kind === 'door' || s.kind === 'switch') ? `<p class="muted">Chamber ${s.chamber} steps:</p>${chamberSteps(s.chamber)}` : '';
    const m = place(g, s.position, L.divIcon({ className: '', html: MARK.puzzle(s.kind, s.chamber, s.upstairs), iconSize: [0, 0] }),
      `<h4>${esc(s.label)}</h4><p>${esc(s.tip)}</p>${up}${steps}`, { zIndexOffset: 150 });
    m.bindTooltip(`${esc(s.label)}${s.upstairs ? ' (upstairs)' : ''}`, { direction: 'top', offset: [0, -8] });
  }
  g.addTo(map); mapView.layers.puzzles = g;
  mapView.puzzlesShown = got.spots.length;
}

// Battle pass documents (the user, Dec 18): spots where tarkov.dev's map data says a document type can lie as
// loose loot. The picker shows one type, or all; types with no spot on this map say so.
const bpDocsCache = new Map();
function fillBpDocTypes(types, seasons, reported) {
  const sel = $('#bpdocs-type');
  const latest = seasons[seasons.length - 1];
  const saved = localStorage.getItem('tf-bpdocs-type');
  const want = saved && saved !== 'all' ? saved : latest ? `s${latest.season}` : 'all';
  // Grouped by battle pass season, the running pass first.
  const known = n => seasons.find(s => s.season === n)?.spots;
  const opt = t => `<option value="${esc(t.id)}">${esc(t.name)}${t.here ? '' : reported?.ids.includes(t.id) ? ' (reported here)' : t.season && !known(t.season) ? ' (no spots known)' : ' (none here)'}</option>`;
  const order = [...seasons].reverse();
  sel.innerHTML = order.map(s => `<optgroup label="${esc(s.name)}${s === latest ? '' : ' (archived pass)'}"><option value="s${s.season}">All ${esc(s.name.toLowerCase())} documents</option>${types.filter(t => t.season === s.season).map(opt).join('')}</optgroup>`).join('')
    + (types.some(t => !order.some(s => s.season === t.season)) ? `<optgroup label="Any season">${types.filter(t => !order.some(s => s.season === t.season)).map(opt).join('')}</optgroup>` : '');
  sel.value = [...sel.options].some(o => o.value === want) ? want : sel.options[0]?.value;
  const picked = types.find(t => t.id === sel.value)?.season ?? Number(/^s(\d+)$/.exec(sel.value)?.[1]);
  const s = seasons.find(x => x.season === picked);
  const note = $('#bpdocs-note');
  note.hidden = !s || (s.spots && s === latest);
  note.textContent = !s ? '' : !s.spots ? `tarkov.dev has no spots for ${s.name.toLowerCase()}'s documents yet. They show here by themselves once it does.${reported?.season === s.season ? ` ${reported.text}` : ''}`
    : `These are ${s.name.toLowerCase()}'s spots. Only the pass you have active puts its documents in your raids.`;
}
function drawBpDocs(map) {
  const key = `${app.mode}:${app.viewMap}`;
  const got = bpDocsCache.get(key);
  if (!got) {
    bpDocsCache.set(key, 'loading');
    api(`/api/maps/bpdocs?mode=${encodeURIComponent(app.mode)}&map=${encodeURIComponent(app.viewMap)}`)
      .then(r => { bpDocsCache.set(key, r); if (map === mapView.map) drawOverlays(); })
      .catch(() => { bpDocsCache.delete(key); toast("Couldn't load the battle pass document spots.", 'warn'); });
    return;
  }
  if (got === 'loading' || !got.spots) return;
  fillBpDocTypes(got.types || [], got.seasons || [], got.reported);
  const pick = $('#bpdocs-type').value;
  const all = /^s\d+$/.test(pick) ? new Set((got.types || []).filter(t => `s${t.season}` === pick).map(t => t.id)) : null;
  const name = new Map((got.types || []).map(t => [t.id, t]));
  const g = L.layerGroup();
  let shown = 0;
  for (const s of got.spots) {
    const ids = s.ids.filter(id => (all ? all.has(id) : id === pick));
    if (!ids.length) continue;
    shown++;
    const label = ids.length > 1 ? ids.length : (name.get(ids[0])?.shortName || '?').slice(0, 1);
    const list = ids.map(id => `<li>${esc(name.get(id)?.name || id)}</li>`).join('');
    const m = place(g, s.position, L.divIcon({ className: '', html: MARK.doc(label, ids.length > 1 ? ' many' : ''), iconSize: [0, 0] }),
      `<h4>Battle pass documents</h4><p class="muted">Can spawn here (not every raid):</p><ul class="val-list">${list}</ul>`, { zIndexOffset: 140 });
    m.bindTooltip(ids.map(id => esc(name.get(id)?.shortName || id)).join(', '), { direction: 'top', offset: [0, -8] });
  }
  // Spots only players have reported: a dashed box, never mixed up with tarkov.dev's. One that only should be there is grey with a ?.
  for (const s of got.reported?.spots || []) {
    const ids = s.ids.filter(id => (all ? all.has(id) : id === pick));
    if (!ids.length) continue;
    shown++;
    const names = s.ids.map(id => name.get(id)?.name || 'Battle pass documents'), short = s.ids.map(id => esc(name.get(id)?.shortName || '')).join(' or ');
    const label = !s.sure ? '?' : s.ids.map(id => (name.get(id)?.shortName || '?').slice(0, 1)).join('/');
    const m = place(g, s.position, L.divIcon({ className: '', html: MARK.doc(label, ` reported${s.sure ? '' : ' unsure'}${s.ids.length > 1 && s.sure ? ' wide' : ''}`), iconSize: [0, 0] }),
      `<h4>${names.map(esc).join(' or ')}</h4><p>${esc(s.where)}</p><p class="muted">${s.sure ? 'Players found them here this season; tarkov.dev has no spots yet.' : s.found ? 'Not confirmed: one player guide says they were found here.' : 'Not confirmed: one player guide says they should be here.'} The mark is approximate.</p>`, { zIndexOffset: s.sure ? 142 : 141 });
    m.bindTooltip(`${short}, ${s.sure ? 'found by players' : 'not confirmed'}`, { direction: 'top', offset: [0, -8] });
  }
  g.addTo(map); mapView.layers.bpdocs = g;
  mapView.bpdocsShown = shown;
}

// Valuable loose loot: spots where an item worth more than the picked amount can lie (LEDX, GPU, ...).
// Prices come from the server (flea after the fee, or the best trader); fetched once per map and amount.
const valuablesCache = new Map();
function drawValuables(map) {
  const key = `${app.mode}:${app.viewMap}:${$('#valuables-min').value}:${Math.floor(Date.now() / 18e5)}`; // prices move: asked again after half an hour
  const got = valuablesCache.get(key);
  if (!got) {
    valuablesCache.set(key, 'loading');
    api(`/api/maps/valuables?mode=${encodeURIComponent(app.mode)}&map=${encodeURIComponent(app.viewMap)}&min=${encodeURIComponent($('#valuables-min').value)}`)
      .then(r => { valuablesCache.set(key, r); if (map === mapView.map) drawOverlays(); })
      .catch(() => { valuablesCache.delete(key); toast("Couldn't load the loose loot spots.", 'warn'); });
    return;
  }
  if (got === 'loading' || !got.spots) return;
  const g = L.layerGroup();
  for (const s of got.spots) {
    const top = s.items[0];
    const tier = VALUE_TIERS.find(([, from]) => top.each >= from)[0];
    const list = s.items.slice(0, 8).map(v => `<li>${esc(v.name)} <b>${rub(v.each)}</b> <span class="muted">${v.sellTo === 'flea' ? 'flea' : esc(v.trader || v.sellTo)}</span></li>`).join('');
    const more = (s.items.length > 8 ? s.items.length - 8 : 0) + (s.others || 0);
    const m = place(g, s.position, L.divIcon({ className: '', html: MARK.valuable(tier), iconSize: [0, 0] }),
      `<h4>Loose loot</h4><p class="muted">Can spawn here (not every raid):</p><ul class="val-list">${list}</ul>${more ? `<p class="muted">and ${more} cheaper item${more > 1 ? 's' : ''}</p>` : ''}`, { zIndexOffset: 150 });
    m.bindTooltip(s.items.slice(0, 3).map(v => `${esc(v.shortName || v.name)} ${rub(v.each)}`).join('<br>') + (s.items.length > 3 ? `<br>+${s.items.length - 3} more` : ''), { direction: 'top', offset: [0, -8] });
  }
  g.addTo(map); mapView.layers.valuables = g;
}

function renderMapQuestList(tasks, pts) {
  const byTask = new Map(), spots = new Map();
  for (const pt of pts) { byTask.set(pt.task.id, pt.task); spots.set(pt.task.id, (spots.get(pt.task.id) || 0) + 1); }
  // Also list active quests that name this map but have no fixed spot (kill X on Customs, etc.).
  const ids = new Set(mapsOf(app.viewMap).map(m => m.id));
  for (const t of tasks) {
    if (byTask.has(t.id)) continue;
    const mentions = questMaps(t).some(m => ids.has(m.id));
    if (mentions && taskStatus(t.id) === 'active') byTask.set(t.id, t);
  }
  const list = $('#map-quest-list');
  $('#map-quest-count').textContent = byTask.size ? `(${byTask.size})` : '';
  if (!byTask.size) {
    const anyActive = Object.values(app.progress).includes('active');
    list.innerHTML = `<p class="hint">${anyActive ? 'None of your active quests are on this map.' : 'No active quests yet. Mark them on the Quests tab, or play: quests you start are picked up from the game log.'}</p>`;
    return;
  }
  // His own active quests first; quests he could pick up (a guess) after them, under their own heading.
  const rows = [...byTask.values()].sort((a, b) => (taskStatus(b.id) === 'active') - (taskStatus(a.id) === 'active'));
  const firstGuess = rows.findIndex(t => !taskStatus(t.id));
  list.innerHTML = rows.map((t, i) => {
    const head = i === firstGuess ? `<p class="hint mq-guess">Quests you could pick up next (a guess from what the app knows of this character)</p>` : '';
    const objs = (t.objectives || []).filter(o => !o.optional).slice(0, 3).map(o => esc(objectiveText(o))).join('<br>');
    const n = spots.get(t.id) || 0; // counted from the data, so hiding the markers doesn't make it "no fixed spot"
    return `${head}<div class="mq" data-task="${esc(t.id)}" style="border-left-color:${colorFor(t.id)}"><b>${esc(t.name)}</b>${taskStatus(t.id) ? '' : ' <span class="tag">could take</span>'}<small>${esc(t.trader?.name)} · ${n ? `${n} spot${n > 1 ? 's' : ''}` : 'no fixed spot'}</small><small>${objs}</small></div>`;
  }).join('');
  list.querySelectorAll('.mq').forEach(el => el.addEventListener('click', () => {
    const ms = mapView.markersByTask[el.dataset.task] || [];
    if (!ms.length) return;
    showMapOptions(false);
    mapView.map.fitBounds(L.latLngBounds(ms.map(m => m.getLatLng())).pad(0.5), { maxZoom: 4 });
    showFloorsOf(ms);
    ms.forEach(m => { const d = m.getElement()?.firstChild; if (d) { d.classList.remove('flash'); void d.offsetWidth; d.classList.add('flash'); } });
    if (ms.length === 1) ms[0].openPopup();
  }));
}

// Each building with one of these markers switches to the floor of its first marker there.
function showFloorsOf(markers) {
  const meta = metaFor(app.viewMap);
  if (!floorsOf(meta).length) return;
  const want = new Map();
  for (const m of markers) {
    const p = mapView.placed.find(x => x.m === m)?.p;
    const { b, f } = floorAt(meta, p);
    if (b && !want.has(b.key) && b.order.includes(f)) want.set(b.key, f);
  }
  // A marker above ground leaves the Underground view.
  const ug = undergroundView();
  if (ug && !want.has(ug.b.key) && [...want.keys()].some(k => k !== ug.b.key)) want.set(ug.b.key, -1);
  let changed = false;
  for (const [k, f] of want) if (mapView.floorSel.get(k) !== f) { mapView.floorSel.set(k, f); changed = true; }
  if (!changed) return;
  applyFloorDrawing(); applyFloorDim(); drawFloorPickers();
}

// A new screenshot position switches the building he's in to the floor his height puts him on (the user,
// Dec 18). Other buildings keep their floors, except that stepping out above ground leaves Reserve's
// Underground view and going below ground turns it on. Nothing changes when his height fits no floor
// (on a roof, or a floor the game data doesn't have).
function myFloor(meta, p) {
  const { b, f } = floorAt(meta, p);
  if (!b) return null;
  if (f >= 0) return b.order.includes(f) ? { b, f } : null;
  if (!b.order.includes(-1) || (!b.whole && !inBox(p, b.box, 2))) return null;
  const ls = floorsOf(meta);
  const heights = list => list.flatMap(i => (ls[i].extents || []).filter(e => inArea(p, e)).map(e => e.height || [-Infinity, Infinity]));
  const above = heights(b.floors.filter(i => !BELOW.test(ls[i].name))), below = heights(b.floors.filter(i => BELOW.test(ls[i].name)));
  // Ground level is below every floor above ground and above every floor below it.
  if (above.length && p.y >= Math.min(...above.map(h => h[0]))) return null;
  if (below.length && p.y < Math.min(...below.map(h => h[0]))) return null;
  return { b, f: -1 };
}
function followMyFloor() {
  const p = mapView.followPending;
  if (!p || !Number.isFinite(p.y) || !mapView.map || (p.map && viewOf(p.map) !== app.viewMap)) return false;
  const meta = metaFor(app.viewMap);
  // Floors drawn with no outline of their own are placed once the drawing is measured: try again then.
  if (!freeSvgFloorsOf(meta).size || mapView.svgEls) mapView.followPending = null;
  if (!floorsOf(meta).length) return false;
  const want = new Map();
  const at = myFloor(meta, p);
  if (at) want.set(at.b.key, at.f);
  const ugB = mapView.buildings.find(x => x.whole && x.names?.includes('Underground'));
  if (ugB && at && at.b !== ugB) want.set(ugB.key, -1);
  let changed = false;
  for (const [k, f] of want) if (mapView.floorSel.get(k) !== f) { mapView.floorSel.set(k, f); changed = true; }
  if (changed) { applyFloorDrawing(); applyFloorDim(); drawFloorPickers(); }
  return changed;
}

// A screenshot taken in a raid opens the map on him, zoomed in some (the user, Dec 28); the app's window comes up at the
// same moment. The server sends this only while that's on in Settings. After it the map is his to move, until the next.
// How close: the slider on the map (shotzoom.js).
// The map may have been hidden, on another tab, or drawn while it was: then it had no size to fit itself to, and does so now.
// Without its edges for a moment: finding itself outside them at its new size, it would start sliding back in, and go
// on doing that from wherever it's put next.
function wakeMap(then) {
  const map = mapView.map, blind = map && !map.getSize().x;
  if (!map) return;
  const edges = map.options.maxBounds;
  map.setMaxBounds(null);
  map.invalidateSize({ animate: false });
  if (blind && map.getSize().x) fitWithNames(map, toBounds(metaFor(app.viewMap).bounds));
  then?.(map);
  map.setMaxBounds(edges);
}
function showMeOnMap(p) {
  if (!p || !app.maps?.length || !mapView.map) return;
  if (!$('#tab-map').classList.contains('active')) {
    // On this PC the map takes the place of another tab. A phone may be showing something else on purpose.
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
    showTab('map');
  }
  if (p.map && viewOf(p.map) !== app.viewMap) { showMap(p.map); mapView.followPending = p; followMyFloor(); }
  wakeMap(map => {
    const meta = metaFor(app.viewMap);
    if (!toBounds(meta.bounds).pad(0.1).contains(pos(p))) return; // no raid is known, and he isn't on this map
    map.closePopup();
    // No animation: a window that's only just coming up may not be drawing yet.
    map.setView(pos(p), zoomOnMe(map, meta, p.zoom), { animate: false });
  });
}

// ---------------------------------------------------------------- quests tab
function fillQuestFilters() {
  const keep = ['#quest-trader', '#quest-map'].map(s => [s, $(s).value]);
  const traders = [...new Map(app.tasks.map(t => [t.trader?.id, t.trader])).values()].filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  $('#quest-trader').innerHTML = '<option value="">All traders</option>' + traders.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  $('#quest-map').innerHTML = '<option value="">All maps</option>' + app.maps.filter(m => questMapKey(m.normalizedName) === m.normalizedName).sort((a, b) => a.name.localeCompare(b.name)).map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
  // What he had picked stays picked when the lists are filled again (a character switch, Refresh data).
  for (const [s, v] of keep) if ([...$(s).options].some(o => o.value === v)) $(s).value = v;
}
['#quest-search', '#quest-trader', '#quest-map', '#quest-status', '#quest-kappa'].forEach(s => $(s).addEventListener('input', renderQuests));

function renderQuests() {
  if (typeof onPlanChanged === 'function') onPlanChanged(); // the raid planner ranks from the same quests
  if ($('#quest-view')?.value === 'chain' && typeof renderQuestChain === 'function') return renderQuestChain();
  const q = $('#quest-search').value.trim();
  const trader = $('#quest-trader').value;
  const mapId = $('#quest-map').value;
  const status = $('#quest-status').value;
  const kappa = $('#quest-kappa').checked;
  const seen = loyaltySeen();
  const list = app.tasks.filter(t => {
    const st = taskStatus(t.id);
    if (status === 'active' && st !== 'active') return false;
    if (status === 'done' && st !== 'done') return false;
    if (status === 'available' && !isAvailable(t, seen)) return false;
    if (status === 'maybe' && !(t.hiddenUnlock && couldTake(t, seen))) return false;
    if (status === 'open' && !(st === 'active' || isAvailable(t, seen))) return false;
    if (trader && t.trader?.id !== trader) return false;
    if (mapId && !questMaps(t).some(m => m.id === mapId)) return false;
    if (kappa && !t.kappaRequired) return false;
    if (q) {
      const hay = [t.name, t.trader?.name, ...(t.objectives || []).flatMap(o => [o.description, o.questItem?.name, ...(o.items || []).map(i => i.name)])].join(' ');
      if (!TextFind.has(hay, q)) return false;
    }
    return true;
  }).sort((a, b) => (taskStatus(b.id) === 'active') - (taskStatus(a.id) === 'active') || (a.minPlayerLevel || 0) - (b.minPlayerLevel || 0) || a.name.localeCompare(b.name));

  // Quests that would be on offer but for an unlock tarkov.dev can't name.
  const hidden = status === 'available' || status === 'open' ? app.tasks.filter(t => t.hiddenUnlock && (!trader || t.trader?.id === trader) && couldTake(t, seen)).length : 0;
  $('#quest-count').textContent = `${list.length} quest${list.length === 1 ? '' : 's'}${hidden ? ` · ${hidden} more under "Maybe available" (tarkov.dev doesn't say what unlocks them)` : ''}`;
  const shown = list.slice(0, 300);
  const hand = list.filter(t => t.byHand).length;
  $('#quest-list').innerHTML = (hand ? `<p class="hint by-hand-note">${hand === 1 ? 'One quest here is' : `${hand} quests here are`} new with season 2 and written in from player guides, because tarkov.dev doesn't have ${hand === 1 ? 'it' : 'them'} yet. The game's log can't mark ${hand === 1 ? 'it' : 'them'} for you, so press Active and Done yourself. (?) means only one guide says so, or guides disagree. Once tarkov.dev has them, your marks carry over.</p>` : '') + shown.map(t => {
    const st = taskStatus(t.id);
    const qm = questMaps(t);
    const maps = [...new Set(qm.map(m => apiMapFor(m.normalizedName)?.name || m.name).filter(Boolean))];
    return `<div class="quest ${st || ''}" data-id="${esc(t.id)}">
      <h4><a href="${esc(t.wikiLink || '#')}" target="_blank" rel="noopener">${esc(t.name)}</a>${t.kappaRequired ? '<span class="tag kappa">Kappa</span>' : ''}${t.lightkeeperRequired ? '<span class="tag">LK</span>' : ''}${byHandTag(t)}</h4>
      <div class="meta">${esc(t.trader?.name)}${t.byHand ? '' : ` · level ${t.minPlayerLevel || 1}`}${maps.length ? ' · ' + esc(maps.join(', ')) : ''}${st ? ` · <b>${esc(st)}</b>` : (isAvailable(t, seen) ? ' · available' : t.hiddenUnlock && couldTake(t, seen) ? ` · needs ${esc(unlockText(t))}` : '')}</div>
      <ul>${(t.objectives || []).map(o => `<li class="${o.optional ? 'optional' : ''}">${esc(objectiveText(o))}</li>`).join('')}</ul>
      ${t.note ? `<p class="muted small">${esc(t.note)}</p>` : ''}
      <div class="actions">
        <button data-set="active" class="${st === 'active' ? 'on' : ''}">Active</button>
        <button data-set="done" class="${st === 'done' ? 'on' : ''}">Done</button>
        ${st ? '<button data-set="none">Clear</button>' : ''}
        ${maps.length ? `<button data-show="${esc(qm[0]?.normalizedName || '')}">Show on map</button>` : ''}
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
  dropMapCaches();
  if ($('#flea-search').value.trim().length >= 2) runFleaSearch();
  if (typeof renderOcrResults === 'function') renderOcrResults();
  if (typeof onStashModeChanged === 'function') onStashModeChanged();
  if (typeof onHideoutModeChanged === 'function') onHideoutModeChanged();
  if (typeof onNeededChanged === 'function') onNeededChanged(true);
  if (typeof onDocumentsChanged === 'function') onDocumentsChanged();
  if (typeof onAmmoChanged === 'function') onAmmoChanged();
  if (typeof onTradesChanged === 'function') onTradesChanged();
  if (typeof onGunsmithChanged === 'function') onGunsmithChanged();
  if (typeof onCircleChanged === 'function') onCircleChanged();
  if (typeof onUsesChanged === 'function') onUsesChanged(true);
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
  const euros = (data.flea.currencies || []).join() === 'EUR';
  // Season 2: the flea is shut until the whole player base has done Peacekeeper's task, then it trades in euros.
  const season = data.flea.shut ? "The season's flea market isn't open yet. It opens when players together finish Peacekeeper's fuel task, and then it trades in euros. Until then only trader prices count here."
    : euros ? `The season's flea trades in euros. Prices here are in roubles${data.flea.euroRate ? `, at ₽${data.flea.euroRate} a euro` : ''}.` : '';
  const trouble = data.error || (data.stale ? "Couldn't reach tarkov.dev, these prices are from the last update." : '');
  banner.hidden = !(trouble || season);
  banner.textContent = [trouble, season].filter(Boolean).join(' ');
  $('#flea-meta').textContent = `${MODE_LABEL[data.mode] || data.mode} prices · updated ${new Date(data.fetchedAt).toLocaleTimeString()}${data.flea.shut ? '' : ` · flea from level ${data.flea.minPlayerLevel}`}`;
  if (!data.results.length) { tbody.innerHTML = '<tr><td colspan="8" class="muted">No items match.</td></tr>'; return; }
  tbody.innerHTML = data.results.map(({ item, analysis: a, hideout: hk }) => {
    const keepTag = hk ? `<br><small class="hideout-tag" title="${esc(hk.uses.map(u => `${u.station} level ${u.level}: ${u.count}`).join('\n'))}">Hideout: ${esc(hideoutUsesText(hk))}</small>` : '';
    const ch = item.change48hPct;
    const v = a.verdict;
    const sell = v.sellTo === 'flea' ? `<span class="sell flea">Flea${v.locked ? ' (locked)' : ''}<small>${esc(v.reason)}</small></span>`
      : v.sellTo === 'trader' ? `<span class="sell trader">${esc(v.trader)}<small>${esc(v.reason)}</small></span>`
        : `<span class="muted">${esc(v.reason)}</span>`;
    const buy = a.cheapestBuy ? `${a.cheapestBuy.approx ? 'about ' : ''}${rub(a.cheapestBuy.priceRUB)}<br><small class="muted">${esc(a.cheapestBuy.trader)}${a.cheapestBuy.level ? ` LL${a.cheapestBuy.level}` : ''}</small>` : '<span class="muted">–</span>';
    return `<tr>
      <td><div class="item-cell">${item.icon ? `<img src="${esc(item.icon)}" alt="" loading="lazy">` : ''}<div><a href="${esc(item.wiki || '#')}" target="_blank" rel="noopener">${esc(item.name)}</a><br><small class="muted">${esc(item.shortName)} · ${item.slots} slot${item.slots > 1 ? 's' : ''}${item.offers != null && !data.flea.shut ? ` · ${item.offers} offers` : ''}</small>${keepTag}</div></div></td>
      <td class="num" data-label="Flea (lowest)">${item.noFlea ? '<span class="muted">Not on flea</span>' : rub(a.fleaPrice)}${ch != null && !item.noFlea && !data.flea.shut ? `<br><small class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${ch.toFixed(1)}% 48h</small>` : ''}${item.avg24h ? `<br><small class="muted">avg ${rub(item.avg24h)}</small>` : ''}${a.oddLow ? '<br><small class="warn">Asks far over the average, so the rest uses the average.</small>' : ''}</td>
      <td class="num" data-label="Flea fee">${a.fee != null ? rub(a.fee) : '–'}</td>
      <td class="num" data-label="You keep">${a.fleaNet != null ? rub(a.fleaNet) : '–'}</td>
      <td class="num" data-label="Best trader">${a.bestTrader ? `${rub(a.bestTrader.priceRUB)}<br><small class="muted">${esc(a.bestTrader.trader)}</small>` : '<span class="muted">none</span>'}</td>
      <td data-label="Sell to">${sell}</td>
      <td class="num" data-label="₽ per slot">${rub(a.perSlot)}</td>
      <td class="num" data-label="Buy cheapest">${buy}</td>
    </tr>`;
  }).join('');
}

// "keep 3 for Workbench 2, Lavatory 3" for a hideout need.
function hideoutUsesText(hk) {
  const first = hk.uses.slice(0, 2).map(u => `${u.station} ${u.level}`).join(', ');
  return `keep ${hk.count} for ${first}${hk.uses.length > 2 ? ` +${hk.uses.length - 2} more` : ''}`;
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
  const ic = $('#intel-from-hideout');
  if (ic) ic.textContent = p.intelCenter ?? 0;
  if (typeof renderRaidLevel === 'function') renderRaidLevel();
}
function renderTrackerStatus() {
  const s = app.state;
  $('#logs-status').textContent = s.logs?.status === 'watching' ? `Watching ${s.logs.folder}${s.logs.session ? ` (${s.logs.session})` : ''}`
    : s.logs?.status === 'not-found' ? "Couldn't find the game's Logs folder. Paste its path above." : '';
  const a = s.logActivity;
  const qel = $('#logs-quests');
  if (qel) {
    if (!a || s.logs?.status !== 'watching') qel.textContent = '';
    else if (a.last) {
      const what = { active: 'started', done: 'completed', failed: 'failed' }[a.last.status] || a.last.status;
      qel.textContent = `Last quest update read: ${a.last.name || 'a quest ID I don\'t know'} ${what} at ${String(a.last.at).slice(11, 16)}, put on your ${MODE_LABEL[a.last.mode] || a.last.mode} character. ${a.quests} quest update${a.quests === 1 ? '' : 's'} this game session.`;
    } else {
      qel.textContent = `No quest updates read from this game session yet (${a.chats} game chat message${a.chats === 1 ? '' : 's'} seen${a.unreadable ? `, ${a.unreadable} unreadable` : ''}${a.mode ? `, game mode ${MODE_LABEL[a.mode] || a.mode}${a.modeRaw ? ` ("${a.modeRaw}" in the log)` : ''}` : ''}).`;
    }
  }
  $('#shots-status').textContent = s.screenshots?.status === 'watching' ? `Watching ${s.screenshots.folder}`
    : s.screenshots?.status === 'not-found' ? `No screenshots folder yet at ${s.screenshots.folder}. It appears after your first in-game screenshot.` : '';
  $('#bring-up-status').textContent = (app.settings.shotBringsMap && BRING_UP_SAYS[s.bringUp]) || '';
}
// How bringing the app up went at the last screenshot, where there's something to say.
const BRING_UP_SAYS = {
  'over-game': 'At your last screenshot the app\'s window was on the same part of the screen as the game, so it stayed where it was. Drag it to another monitor.',
  none: 'At your last screenshot I couldn\'t find the app\'s own window. If you use it in a browser tab, that tab has to be the one showing.',
  hung: 'At your last screenshot the app\'s window wasn\'t answering, so it stayed where it was.',
  error: 'It didn\'t work at your last screenshot. The app.log file in the data folder says why.',
};
$('#logs-report').addEventListener('click', async e => {
  const btn = e.target, box = $('#logs-report-text');
  btn.disabled = true; btn.textContent = 'Reading the logs...';
  try {
    const { text } = await api('/api/logs/report');
    box.value = text; box.hidden = false;
    box.select();
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch { copied = document.execCommand?.('copy'); }
    btn.textContent = copied ? 'Copied. Paste it in a message' : 'Copy the text below';
  } catch (err) { btn.textContent = `Couldn't make it: ${err.message}`; }
  finally { btn.disabled = false; setTimeout(() => { btn.textContent = 'Copy a log report'; }, 6000); }
});

// Old game log folders: list them, then delete only after he confirms that list.
function logSize(n) { return n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`; }
$('#logs-clean').addEventListener('click', async e => {
  const btn = e.target, box = $('#logs-clean-box');
  btn.disabled = true;
  try {
    const pv = await api('/api/logs/cleanup');
    box.hidden = false;
    if (!pv.found) { box.innerHTML = "<p>I couldn't find the game's Logs folder.</p>"; return; }
    const kept = pv.skipped.length ? `<p class="muted">Staying: ${pv.skipped.map(s => `${esc(s.name)} (${esc(s.reason)})`).join(', ')}.</p>` : '';
    if (!pv.count) { box.innerHTML = `<p>No old log folders to delete in ${esc(pv.folder)}.</p>${kept}`; return; }
    const day = t => new Date(t).toLocaleDateString();
    box.innerHTML = `<p>This deletes <b>${pv.count} log folder${pv.count === 1 ? '' : 's'}</b> from ${day(pv.first)} to ${day(pv.last)} (${logSize(pv.size)}) in ${esc(pv.folder)}.</p>
      <p class="muted">Quests the app already read stay. These logs can't be read again afterward. Nothing outside the Logs folder is touched.</p>${kept}
      <p><button type="button" class="danger" data-clean-go="${esc(pv.token)}">Delete ${pv.count} folder${pv.count === 1 ? '' : 's'}</button> <button type="button" data-clean-cancel>Cancel</button></p>`;
  } catch (err) { box.hidden = false; box.textContent = `Couldn't list the logs: ${err.message}`; }
  finally { btn.disabled = false; }
});
$('#logs-clean-box').addEventListener('click', async e => {
  const box = $('#logs-clean-box');
  if (e.target.closest('[data-clean-cancel]')) { box.hidden = true; box.innerHTML = ''; return; }
  const go = e.target.closest('[data-clean-go]');
  if (!go) return;
  go.disabled = true; go.textContent = 'Deleting...';
  try {
    const r = await api('/api/logs/cleanup', { method: 'POST', body: JSON.stringify({ confirm: true, token: go.dataset.cleanGo }) });
    const left = r.left?.length ? ` ${r.left.length} stayed: ${r.left.map(l => `${l.name} (${l.reason})`).join(', ')}.` : '';
    box.innerHTML = `<p>Deleted ${r.removed} log folder${r.removed === 1 ? '' : 's'} (${logSize(r.size)}).${esc(left)}</p>`;
  } catch (err) { box.innerHTML = `<p>Nothing was deleted: ${esc(err.message)}</p>`; }
});

async function saveSetting(patch) {
  const res = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
  const oldMode = app.mode;
  app.settings = res.settings;
  if (res.mode) app.mode = res.mode;
  renderHeader();
  fillProfile();
  if (oldMode !== app.mode) { onModeChanged(); await loadModeData(); }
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
  // A new level or skill moves flea fees, what's for sale and which quests count.
  onModeChanged();
  renderQuests(); drawOverlays();
});
// "Couldn't get quests and item prices from tarkov.dev. ..."
function refreshFailText(failed) {
  const w = failed.map(f => f.what), last = w.pop();
  return `Couldn't get ${w.length ? `${w.join(', ')} and ${last}` : last} from tarkov.dev. The app keeps using what it had. Try again in a few minutes.`;
}
$('#refresh-data').addEventListener('click', async () => {
  toast('Refreshing from tarkov.dev…');
  let failed;
  try {
    failed = (await api('/api/refresh', { method: 'POST', body: '{}' })).failed || [];
    onModeChanged();
    await loadModeData();
  } catch (err) { toast(`Couldn't refresh: ${err.message}`, 'warn'); return; }
  if (failed.length) toast(refreshFailText(failed), 'warn');
  else toast('Data refreshed.', 'good');
});
$('#reset-progress').addEventListener('click', async () => {
  const name = MODE_LABEL[app.mode];
  if (!confirm(`Start your ${name} character fresh? This clears its quests, hideout levels, trader levels, set-aside items and PMC level, and skips its game logs from before now. Your other characters stay as they are. This can't be undone.`)) return;
  const res = await api('/api/progress/reset', { method: 'POST', body: JSON.stringify({ confirm: true, mode: app.mode }) });
  if (res.settings) app.settings = res.settings;
  app.progress = res.tasks;
  fillProfile();
  renderQuests(); drawOverlays();
  if (typeof onModeChanged === 'function') onModeChanged();
  toast(`Your ${name} character starts fresh. Good luck.`, 'good');
});

// ---------------------------------------------------------------- live updates
function connectEvents() {
  const es = new EventSource(`/api/events?${window.TF_PAGE?.query || ''}`);
  // The app has no window of its own to vanish, so the page says when it stops answering.
  let lost = null;
  const gone = () => { if (app.update?.status !== 'installing') toast('Tarkov Friend stopped answering, so nothing here is live. If the dot at the top stays gray, start it again.', 'warn'); };
  es.onopen = () => { $('#conn-dot').classList.add('on'); clearTimeout(lost); lost = null; };
  // Connected again to another version of the app (one was started in place of this one): load its page.
  es.addEventListener('version', e => { if (app.version && JSON.parse(e.data) !== app.version) location.reload(); });
  es.onerror = () => { $('#conn-dot').classList.remove('on'); lost ??= setTimeout(gone, 15000); };
  es.addEventListener('state', e => {
    const prev = app.state;
    app.state = JSON.parse(e.data);
    if (app.state.mode && app.state.mode !== app.mode) {
      app.mode = app.state.mode;
      fillProfile();
      onModeChanged();
      loadModeData().catch(err => toast(`Couldn't load your ${MODE_LABEL[app.mode]} character: ${err.message}`, 'warn'));
    }
    renderHeader();
    if (app.maps?.length && app.viewMap) renderRaidPanel(); // the raid's timer starts and goes with it
    renderTrackerStatus(); renderRaidLevel(); renderShotZoom();
    if (typeof renderCaptureHint === 'function') renderCaptureHint();
    if (typeof renderStashHint === 'function') renderStashHint();
    if (typeof lootHotkeyHint === 'function') lootHotkeyHint();
    const pathChanged = [typeof onRaidState === 'function' && onRaidState(prev), onRaidExtracts(prev)].some(Boolean);
    const follow = app.settings.followRaidMap && app.state.currentMap && app.state.currentMap !== prev.currentMap && viewOf(app.state.currentMap) !== app.viewMap;
    if (follow) showMap(app.state.currentMap);
    const p = app.state.position;
    if (p && JSON.stringify(p) !== JSON.stringify(prev.position)) {
      mapView.followPending = p;
      if (app.settings.followRaidMap && p.map && viewOf(p.map) !== app.viewMap) showMap(p.map); else drawOverlays();
      followMyFloor();
      if (mapView.layers.me) mapView.map.panTo(mapView.layers.me.getLatLng());
      $('#position-hint').hidden = true;
    } else if (!follow && (pathChanged || (!p && prev.position))) drawOverlays(); // a new raid: the last one's path and arrow go
  });
  es.addEventListener('shot', e => showMeOnMap(JSON.parse(e.data)));
  es.addEventListener('progress', e => {
    const d = JSON.parse(e.data);
    if (d.mode !== app.mode) return;
    app.progress = d.tasks;
    renderQuests(); drawOverlays();
  });
  es.addEventListener('hideout', e => { if (typeof onHideoutEvent === 'function') onHideoutEvent(JSON.parse(e.data)); });
  for (const ev of ['hideout', 'progress', 'needed']) es.addEventListener(ev, () => { if (typeof onNeededChanged === 'function') onNeededChanged(); });
  es.addEventListener('allergies', () => { if (typeof onAllergiesChanged === 'function') onAllergiesChanged(); });
  es.addEventListener('documents', () => { if (typeof onDocumentsChanged === 'function') onDocumentsChanged(); });
  for (const ev of ['hideout', 'progress', 'trades', 'circle', 'level', 'allergies']) es.addEventListener(ev, () => { if (typeof onUsesChanged === 'function') onUsesChanged(); });
  es.addEventListener('needed', e => { if (typeof onUsesCount === 'function') onUsesCount(JSON.parse(e.data)); });
  for (const ev of ['hideout', 'progress', 'trades']) es.addEventListener(ev, () => { if (typeof onTradesChanged === 'function') onTradesChanged(); });
  es.addEventListener('circle', () => { if (typeof onCircleChanged === 'function') onCircleChanged(); });
  for (const ev of ['progress', 'trades']) es.addEventListener(ev, () => { if (typeof onGunsmithChanged === 'function') onGunsmithChanged(); if (typeof onCircleChanged === 'function') onCircleChanged(); });
  es.addEventListener('level', e => onRaidLevel(JSON.parse(e.data)));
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
    if (boot.notice) toast(boot.notice, 'warn');
    const updatedFrom = sessionStorage.getItem('tf-updated-from');
    if (updatedFrom !== null) { sessionStorage.removeItem('tf-updated-from'); if (updatedFrom !== boot.version) toast(`Updated to Tarkov Friend ${boot.version}.`); }
    connectEvents();
    if (typeof onRaidState === 'function') onRaidState(boot.state);
    onRaidExtracts(null);
    // Opened again in the middle of a raid: the map comes up on the floor he was last seen on.
    if (app.state.position && app.state.raid && !app.state.raid.ended) mapView.followPending = app.state.position;
    // Open on the last tab the way a click does, so the tab loads its list too.
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    const last = [...document.querySelectorAll('.tabs button')].find(b => !b.hidden && b.dataset.tab === localStorage.getItem('tf-tab'));
    if (last) last.click(); else showTab('map');
    await loadModeData();
    if (app.settings.followRaidMap && app.state.currentMap) showMap(app.state.currentMap);
    // Left open all day, the app still picks up what tarkov.dev adds (the user, Dec 26: extracts missing on Interchange).
    setInterval(() => loadModeData({ quiet: true }).catch(() => {}), 10 * 60e3);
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
  if (raidShown(app.state?.raid) && !confirm('You are in a raid. Update now anyway? The app restarts for a few seconds.')) return;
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

// The raid timer and this map's extracts, in the map sidebar.
// The raid's timer stands at the top middle of the map window, however the map is moved (the user, Dec 28: "put the raid
// timer at the top middle of the map in a fixed position instead of in the side bar"). Only on the raid's own map. It
// takes no clicks: a drag or a click there goes to the map.
function renderRaidTimer() {
  const el = document.getElementById('raid-timer'), raid = app.state?.raid;
  if (!el) return;
  const here = raidShown(raid) && app.state.currentMap && viewOf(app.state.currentMap) === app.viewMap, left = raidSecondsLeft(raid);
  const words = !here ? '' : !raid.live ? 'Loading in…' : left == null ? 'Raid length unknown for this map' : left > 0 ? '' : 'Time is up';
  const cls = `raid-timer${words && words !== 'Time is up' ? ' words' : ''}${here && raid.live && left != null && left < 300 ? ' late' : ''}`;
  const html = !here ? '' : words ? `<b>${words}</b>` : `<b>${fmtClock(left)}</b> left`;
  const was = el.hidden ? '' : el.offsetWidth;
  if (el.shownHtml !== html) { el.shownHtml = html; el.innerHTML = html; }
  if (el.className !== cls) el.className = cls;
  el.hidden = !here;
  // Popups open below it, and so does the raid start reminder.
  const box = el.getBoundingClientRect(), tall = el.offsetHeight;
  L.Popup.prototype.options.autoPanPaddingTopLeft = tall ? L.point(5, el.offsetTop + tall + 6) : undefined;
  document.getElementById('shot-reminder').style.top = tall ? `${Math.max(56, Math.round(box.bottom + 10))}px` : '';
  // In a narrow window the floor list of a map that is all one building (Icebreaker, Labs) would reach it: that goes below.
  const map = el.parentElement, list = map.querySelector('.fp-whole')?.getBoundingClientRect(), tight = !!tall && !!list?.width && list.left < box.right + 8, move = tight !== map.classList.contains('timer-tight');
  if (move) map.classList.toggle('timer-tight', tight);
  if (move || was !== (here ? el.offsetWidth : '')) queueExtractNames(); // it came, went or changed size: names keep clear of it
}
// How long raids last, the players and this raid's own extracts are on the map, in its corner (raidinfo.js); what each
// extract needs is here.
function renderRaidPanel() {
  renderRaidTimer();
  renderRaidInfo();
  const box = document.getElementById('raid-panel');
  if (!box) return;
  const exits = extractsHere(apiMapFor(app.viewMap)).filter((e) => !isOldExtract(e) && !(EXTRACT_FIXES[app.viewMap]?.drop || []).includes((e.name || '').toLowerCase()));
  const groups = [['pmc', 'PMC'], ['shared', 'Shared'], ['scav', 'Scav']];
  const showScav = $('#layer-scav')?.checked;
  const list = groups.filter(([f]) => f !== 'scav' || showScav).map(([f, label]) => {
    const rows = exits.filter((e) => (e.faction || 'shared') === f).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (!rows.length) return '';
    return `<div class="ex-group"><b>${label}</b>${rows.map((e) => {
      const needs = extractNeeds(e), more = needRemarks(needs);
      return `<div class="ex-row" title="${esc(needs.map(needText).join('\n'))}"><span>${esc(e.name)}</span>${needChipsHtml(needs)}${more ? `<span class="muted">${esc(more)}</span>` : ''}</div>`;
    }).join('')}</div>`;
  }).join('');
  const mine = raidExtractPanel();
  const html = `${mine || list ? '<h3>Extracts</h3>' : ''}${mine}${list ? `${mine ? '<h4>All extracts here</h4>' : ''}${s2Extracts() ? '<p class="season-note">Season 2 changed the extracts here: some open late, some are for solo players, some need gear, a skill or good terms with the UN. Go by the list the game shows in raid (press O twice).</p>' : ''}${list}<p class="hint">Under each extract is what it needs. A "?" means players report it and it isn't confirmed. Nothing there means I found no rule for it, so the game's own list decides.</p>` : ''}`;
  if (box.shownHtml !== html) { box.shownHtml = html; box.innerHTML = html; } // the browser writes it back differently
}
