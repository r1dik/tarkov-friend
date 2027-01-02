'use strict';
// What PvP season 2 (UNTAR Control, from Dec 26 2026) changes on the maps. tarkov.dev lists the extracts, not
// their season rules: those are in extractneeds.js.
const S2 = {
  // The maps whose extracts the patch notes say changed.
  maps: ['ground-zero', 'ground-zero-21', 'interchange', 'customs', 'woods', 'shoreline', 'lighthouse', 'streets-of-tarkov'],
};
const seasonTwo = () => app.mode === 'pvp-season' && app.season?.number === 2;
const s2Extracts = () => seasonTwo() && S2.maps.includes(app.viewMap);

// The season's rules for one extract, for his PMC. Scav extracts keep their own rules.
function seasonNeeds(e, view = app.viewMap) {
  if (app.mode !== 'pvp-season' && NEW_EXTRACTS.includes(e.code)) return [need('?', 'New with season 2\'s update. Not confirmed outside the PvP season yet')];
  if (!seasonTwo() || e.faction === 'scav') return [];
  const car = /v-ex/i.test((e.names || [e.name])[0] || '') && S2.maps.includes(view);
  return [...(car ? [e.pay ? need(null, 'Doesn\'t raise Fence\'s reputation this season') : need('Euros', 'Costs euros this season, and doesn\'t raise Fence\'s reputation')] : []), ...needsFrom(SEASON_NEEDS, view, e)];
}

// Extracts tarkov.dev added on Dec 26-27 2026 at spots that had none before, by the game's own names.
const NEW_EXTRACTS = ['woods_swimmer_exit', 'ex_interchange_pmc_southwest', 'ex_interchange_pmc_north_vent', 'ex_interchange_scav_powerstation', 'ex_groundzero_pmc_underground_vent'];

// Season 2 also gave some old extracts a second version in the same place: "..._UN" cars paid in euros, and
// "..._vent" passages. The season shows the UN car instead of the old one, which has no price there; a passage and
// the old extract share one mark with both names. PvP and PvE keep the old ones only.
function seasonVersions(list) {
  const isNew = e => /_UN$|_vent$/.test(e.code || '') && !NEW_EXTRACTS.includes(e.code) && e.code !== 'EXFIL_vent';
  const near = (a, b) => a.position && b.position && Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) < 3;
  const old = e => list.find(o => o !== e && !isNew(o) && o.faction !== 'scav' && near(o, e));
  if (app.mode !== 'pvp-season') return list.filter(e => !isNew(e) || (!/_UN$/.test(e.code) && !old(e)));
  const gone = new Set(), out = new Map(list.map(e => [e, e]));
  for (const e of list.filter(isNew)) {
    const o = old(e);
    if (!o) continue;
    gone.add(o);
    if (/_vent$/.test(e.code) && o.name !== e.name) out.set(e, { ...e, faction: o.faction, name: `${o.name} / ${e.name}`, names: [o.name, e.name] });
  }
  return list.filter(e => !gone.has(e)).map(e => out.get(e));
}

// Ground Zero for level 21 and up has its own list, which tarkov.dev fills in later and without sides: what the same
// place's other list has is added, matched by the game's own names.
function withGroundZero(apiMap) {
  const list = apiMap.extracts || [];
  if (apiMap.normalizedName !== 'ground-zero-21') return list;
  const low = (app.maps.find(m => m.normalizedName === 'ground-zero')?.extracts || []).filter(e => e.code);
  return [...list.map(e => (e.faction ? e : { ...e, faction: low.find(o => o.code === e.code)?.faction })), ...low.filter(o => o.faction !== 'scav' && !list.some(e => e.code === o.code))];
}

// tarkov.dev lists some extracts of other maps under Ground Zero (Dec 26 2026: Woods' Scav Bunker and UN Roadblock
// South, Streets' Pinewood Basement). One that lies off the map and stands within 20 m of the same extract on another map isn't here.
function extractsHere(apiMap, view = app.viewMap) {
  const b = metaFor(view)?.bounds;
  if (!apiMap || !b) return apiMap?.extracts || [];
  const [x0, x1] = [b[0][0], b[1][0]].sort((p, q) => p - q), [z0, z1] = [b[0][1], b[1][1]].sort((p, q) => p - q);
  const off = p => p && (p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1);
  const base = viewOf(view).replace(/-21$/, '');
  const elsewhere = e => app.maps.some(m => m.id !== apiMap.id && !m.normalizedName.startsWith(base)
    && (m.extracts || []).some(o => o.name === e.name && o.position && Math.hypot(o.position.x - e.position.x, o.position.z - e.position.z) < 20));
  return seasonVersions(withGroundZero(apiMap).filter(e => !(off(e.position) && elsewhere(e))));
}

// A map tarkov.dev knows but nobody has drawn yet (End of the Line, Dec 26 2026): an empty sheet as big as the
// spots that are known, so his own screenshots, his path and those spots still show. No layout is made up.
const blankMetas = new Map();
function blankMeta(normalizedName) {
  const m = app.maps?.find(x => x.normalizedName === normalizedName);
  if (!m) return null;
  if (blankMetas.get(normalizedName)?.from === m) return blankMetas.get(normalizedName).meta;
  const pts = [...(m.bosses || []).flatMap(b => b.locations.flatMap(l => l.positions)), ...(m.pmcSpawns || []).map(s => s.position), ...(m.extracts || []).map(e => e.position)].filter(p => p && Number.isFinite(p.x));
  let meta = null;
  if (pts.length >= 3) {
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z), pad = 60;
    meta = { projection: 'interactive', blank: true, minZoom: 0, maxZoom: 5, bounds: [[Math.max(...xs) + pad, Math.min(...zs) - pad], [Math.min(...xs) - pad, Math.max(...zs) + pad]] };
  }
  blankMetas.set(normalizedName, { from: m, meta });
  return meta;
}

// The line over the map: no drawing yet, or the season's extracts.
function renderMapNote() {
  const el = document.getElementById('map-note');
  if (!el) return;
  const exits = apiMapFor(app.viewMap)?.extracts?.length;
  const text = metaFor(app.viewMap)?.blank ? `Nobody has drawn ${mapName(app.viewMap) || 'this map'} yet, so there are no walls${exits ? '' : ', extracts'} or loot here. The marks are where tarkov.dev says ${exits ? 'the extracts are and ' : ''}bosses and guards can spawn. Your screenshots still show where you are.` : (mapView.drawnOnly && window.DRAWN_MAPS?.[app.viewMap]?.note) || '';
  el.hidden = !text;
  el.textContent = text;
  // The note on a map the app drew itself can be put away; it stays away on this PC until its words change.
  const own = !!text && !metaFor(app.viewMap)?.blank;
  if (own && localStorage.getItem('tf-map-note') === text) { el.hidden = true; return; }
  if (own) {
    const x = Object.assign(document.createElement('button'), { type: 'button', className: 'note-x', textContent: '×', title: 'Hide this note' });
    x.addEventListener('click', () => { localStorage.setItem('tf-map-note', text); el.hidden = true; });
    el.prepend(x);
  }
}

// UN soldiers: on the season's maps they stand at nearly every landmark, so they have their own box.
const isUntar = b => /^untar/i.test(b.key || '');
function showUntarRow(bosses) { const row = document.getElementById('untar-row'); if (row) row.hidden = !bosses.some(isUntar); }
