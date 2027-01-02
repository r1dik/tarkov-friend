'use strict';
// Checks the Item uses tab's lists against tarkov.dev's own files, item by item, with code that shares nothing with the
// app's: every quest step, key, hideout level, craft, barter, door and paid extract that names an item has to be there.
// Usage: node tools/uses-check.js [mode ...]. Exits 1 when something is missing.
const os = require('os'), path = require('path');
const { TarkovDev } = require('../lib/tarkovdev');
const { tradeTable } = require('../lib/trades');
const { makeWorld, itemUses, findItems, JOBS } = require('../lib/itemuses');
const { EXTRACT_NEEDS, SEASON_NEEDS } = require('../public/extractneeds');

const raw = async f => { const r = await fetch(`https://json.tarkov.dev/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); const j = await r.json(); return j.data ?? j; };
const vals = x => (Array.isArray(x) ? x : Object.values(x || {})).filter(Boolean);
const ids = x => (x == null ? [] : typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(ids) : x.id ? [x.id] : []);

async function check(mode) {
  const td = new TarkovDev({ cacheDir: path.join(os.tmpdir(), 'uses-check'), log: { warn: m => console.log(m) } });
  const [it, tasks, st, tr, maps, guns, T, H, C, B, M, season] = await Promise.all([td.getItems(mode), td.getTasks(mode), td.getHideoutStations(mode), td.getTrades(mode), td.getMaps(mode), td.getGuns(mode),
    raw(`${mode}/tasks`), raw(`${mode}/hideout`), raw(`${mode}/crafts`), raw(`${mode}/barters`), raw(`${mode}/maps`), td.getSeason().catch(() => null)]);
  const items = it.data.items, flea = it.data.flea;
  const t0 = Date.now();
  const rows = tradeTable({ crafts: tr.data.crafts, barters: tr.data.barters, items, flea, profile: { playerLevel: 1 }, done: new Set() });
  const world = makeWorld({ items, flea, profile: { playerLevel: 1 }, tasks: tasks.data, progress: {}, have: {}, stations: st.data, built: {}, rows, ticked: {}, maps: maps.data, season: mode === 'pvp-season' ? season?.data?.number ?? null : null, guns: guns.data, lockedTraders: new Set(), levels: {}, done: new Set(), allergic: new Set() }, []);
  const t1 = Date.now();
  findItems(world, 'key'); const t2 = Date.now();
  // What tarkov.dev's files say: item id -> Set of uses.
  const want = new Map(), add = (id, what) => { if (!want.has(id)) want.set(id, new Set()); want.get(id).add(what); };
  const quests = vals(T.tasks ?? T), name = new Map(tasks.data.map(t => [t.id, t.name]));
  for (const t of quests) {
    for (const o of vals(t.objectives)) for (const k of ['items', 'item', 'markerItem', 'useAny', 'usingWeapon', 'usingWeaponMods', 'wearing', 'containsAll', 'requiredKeys']) for (const id of ids(o[k])) add(id, `quest ${name.get(t.id)}`);
    for (const n of vals(t.neededKeys)) for (const id of ids(n.keys)) add(id, `quest ${name.get(t.id)}`);
  }
  const station = new Map(st.data.map(s => [s.id, s.name])), trader = new Map(tr.data.traders.map(x => [x.id, x.name]));
  for (const s of vals(H.hideoutStations ?? H.stations ?? H.hideout ?? H)) for (const lv of vals(s.levels)) for (const r of vals(lv.itemRequirements)) for (const id of ids(r.item)) add(id, `level ${station.get(s.id)} ${lv.level}`);
  for (const c of vals(C.crafts ?? C)) for (const r of vals(c.requiredItems)) for (const id of ids(r.item)) add(id, `craft ${station.get(ids(c.station)[0])} ${c.level} ${ids((c.productItem || c.rewardItems?.[0])?.item)[0]}`);
  for (const b of vals(B.barters ?? B)) for (const r of vals(b.requiredItems)) for (const id of ids(r.item)) add(id, `barter ${trader.get(ids(b.trader)[0])} ${b.minTraderLevel ?? b.level} ${ids((b.offeredItem || b.rewardItems?.[0])?.item)[0]}`);
  const mapName = new Map(maps.data.map(m => [m.id, m.name])), same = { 'Night Factory': 'Factory', 'Ground Zero 21+': 'Ground Zero' };
  for (const m of vals(M.maps ?? M)) for (const l of vals(m.locks)) for (const id of ids(l.key)) { const n = mapName.get(m.id); if (!/tutorial|dark/i.test(n)) add(id, `door ${same[n] || n}`); }
  let missing = 0, extra = 0, checked = 0;
  const known = new Set(items.map(i => i.id)), lines = [];
  for (const i of items) {
    const u = itemUses(world, i.id), mine = new Set();
    for (const q of u.quests) if (!q.byHand) mine.add(`quest ${q.task}`);
    for (const q of u.broad) mine.add(`quest ${q}`);
    for (const h of u.hideout) mine.add(`level ${h.station} ${h.level}`);
    for (const r of [...u.crafts, ...u.barters]) mine.add(`${r.kind} ${r.where} ${r.level} ${r.out.id}`);
    for (const p of u.places) if (p.spots) mine.add(`door ${p.map}`);
    // Items of one name share a page, so the files' uses of all of them count.
    const group = world.groups.get(i.id).ids, theirs = new Set(group.flatMap(id => [...(want.get(id) || [])]));
    checked++;
    for (const w of theirs) if (!mine.has(w)) { missing++; if (lines.length < 25) lines.push(`  missing on ${i.name}: ${w}`); }
    for (const w of mine) if (!theirs.has(w)) { extra++; if (lines.length < 25) lines.push(`  not in the files, on ${i.name}: ${w}`); }
  }
  const lost = [...want.keys()].filter(id => !known.has(id));
  console.log(`USES ${mode}: ${checked} items, ${[...want.values()].reduce((n, s) => n + s.size, 0)} uses in tarkov.dev's files; ${missing} missing, ${extra} extra, ${lost.length} ids with no item; made in ${t1 - t0} ms, a search ${t2 - t1} ms`);
  for (const l of lines) console.log(l);
  // The items written in by hand have to be there under those names and ids.
  const names = new Set(items.map(i => i.name)), hand = [EXTRACT_NEEDS, SEASON_NEEDS].flatMap(t => Object.values(t)).flatMap(m => Object.values(m)).flat().flatMap(x => x.items || []);
  const gone = [...new Set(hand)].filter(n => !names.has(n)).concat(JOBS.flatMap(j => j.ids).filter(id => !known.has(id)));
  const places = JOBS.filter(j => !st.data.some(s => j.station.test(s.name))).map(j => j.text);
  if (gone.length || places.length) { console.log(`  by hand but not at tarkov.dev: ${[...gone, ...places].join(', ')}`); missing += gone.length + places.length; }
  const scav = rows.filter(r => /scav case/i.test(r.where)).length, extracts = [...world.places.entries()].flatMap(([id, l]) => l.filter(p => p.kind === 'extract' || p.kind === 'entry' || p.kind === 'puzzle').map(p => `${world.itemOf.get(id)?.name} > ${p.map} ${p.extract || p.kind}${p.pay ? ` x${p.count}` : ''}${p.ask ? ' ?' : ''}`));
  console.log(`  Scav Case crafts at tarkov.dev: ${scav}; extracts and ways in: ${extracts.join(' | ')}`);
  // Car trunks and the keys tarkov.dev gives them.
  const trunks = {}; for (const m of maps.data) for (const l of m.locks) if (l.type === 'trunk') { const k = `${l.keyName} @ ${m.name}`; trunks[k] = (trunks[k] || 0) + 1; }
  console.log(`  trunks: ${JSON.stringify(trunks)}`);
  const none = items.filter(i => !(i.types || []).includes('preset') && (i.types || []).includes('barter')).filter(i => { const u = itemUses(world, i.id); return !(u.quests.length + u.hideout.length + u.crafts.length + u.barters.length + u.circle.length + u.places.length + u.jobs.length); });
  console.log(`  barter items in no list: ${none.length}: ${none.map(i => i.name).slice(0, 40).join(', ')}`);
  return missing;
}
(async () => {
  let bad = 0;
  for (const m of process.argv.length > 2 ? process.argv.slice(2) : ['regular', 'pvp-season', 'pve']) bad += await check(m);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
