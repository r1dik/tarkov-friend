'use strict';
// Item uses tab: everything one item is for. Quests, hideout levels, crafts, barters, the cultist circle, doors,
// extracts, guns and the few jobs in the hideout that tarkov.dev has no list of. Done quests, built levels and trades
// this character can't do yet are in it too, each marked.
// The user, Jan 1 2027: "can we add a tab that you can search an item and it tells you everything its for, hideout,
// quests, crafts, barters everything".
const loot = require('./loot');
const stash = require('./stash');
const { searchItems, canBuy, analyzeItem } = require('./flea');
const { MONEY } = require('./hideout');
const { RECIPES, keyOf } = require('./circle-recipes');
const { caliberName } = require('./ammo');
const { docTypes } = require('./bpdocs');
const { puzzleItem } = require('./labyrinth');
const { EXTRACT_NEEDS, SEASON_NEEDS } = require('../public/extractneeds');
const TextFind = require('../public/textfind');

const ROUBLES = '5449016a4bdc2d6f028b456f';
// Jobs in the hideout that aren't a craft or an upgrade in tarkov.dev's data. From player guides (Jan 1 2027: skycoach.gg of
// Dec 23 2026 for the first three; gameslikefinder.com and timesaver.gg, both older than update 1.4, for the Scav case).
const JOBS = [
  { ids: ['5d1b371186f774253763a656', '5d1b36a186f7742523398433'], station: /^generator$/i, text: 'Fuel for the Generator' },
  { ids: ['5d1b2f3f86f774252167a52c'], station: /^air filtering/i, text: 'Keeps the Air Filtering Unit running' },
  { ids: ['57347ca924597744596b4e71'], station: /^bitcoin farm$/i, text: 'Goes in the Bitcoin Farm, up to 50 at level 3. More cards make bitcoins faster' },
  { ids: [ROUBLES], station: /^scav case$/i, text: 'Send Scavs out with ₽2,500, ₽15,000 or ₽95,000 in the Scav Case' },
  { ids: ['5d1b376e86f774252519444e', '5c12613b86f7743bbe2c3f76'], station: /^scav case$/i, text: 'Send Scavs out with one in the Scav Case' },
];
// tarkov.dev gives six locked trunks on Streets and Ground Zero the Factory key, which no guide mentions: shown with a "?".
const FACTORY_KEY = '5448ba0b4bdc2d02308b456c';
const AMULET = '64d0b40fbe2eed70e254e2d4', UN_RADIO = '6b1ee1fec5f32a044908fe95';

const idsIn = list => [...new Set([list || []].flat(3).map(x => (typeof x === 'string' ? x : x?.id)).filter(Boolean))];

// Items the game calls the same are one thing to look up: the two Weapon cases, every kind of dogtag, a gun and its
// standard build. Returns Map id -> { id, ids, name, item }, the same object for every id of one name.
function sameName(items) {
  const byName = new Map(), out = new Map();
  for (const it of items) {
    if (!it?.id || !it.name) continue;
    const name = (it.types || []).includes('preset') ? it.name.replace(/ Default$/, '') : it.name;
    let g = byName.get(name);
    if (!g) byName.set(name, g = { ids: [], name, all: [] });
    g.ids.push(it.id); g.all.push(it); out.set(it.id, g);
  }
  // The one to show: not a build, not the kind that can't be sold, with a price.
  const rank = i => ((i.types || []).includes('preset') ? 4 : 0) + ((i.types || []).includes('markedOnly') ? 2 : 0) + (i.noFlea ? 1 : 0);
  for (const g of byName.values()) { g.item = g.all.slice().sort((a, b) => rank(a) - rank(b))[0]; g.id = g.item.id; delete g.all; }
  return out;
}

// Every id that goes by this item's name, itself among them.
const nameCache = new WeakMap();
function sameAs(items, id) {
  if (!nameCache.has(items)) nameCache.set(items, sameName(items));
  return nameCache.get(items).get(id)?.ids || [id];
}

// What kind of thing it is, in a word or two.
const TYPES = [['preset', 'Gun'], ['keys', 'Key'], ['ammoBox', 'Ammo pack'], ['ammo', 'Ammo'], ['grenade', 'Grenade'], ['gun', 'Gun'], ['mods', 'Gun part'], ['armorPlate', 'Armor plate'], ['injectors', 'Injector'], ['meds', 'Medical item'],
  ['provisions', 'Food or drink'], ['backpack', 'Backpack'], ['rig', 'Chest rig'], ['armor', 'Body armor'], ['helmet', 'Helmet'], ['headphones', 'Headset'], ['glasses', 'Eyewear'], ['container', 'Case'], ['poster', 'Hideout poster'], ['wearable', 'Gear'], ['barter', 'Barter item']];
const typeName = it => (MONEY[it?.id] ? 'Money' : TYPES.find(([t]) => (it?.types || []).includes(t))?.[1] || null);

// Night Factory goes as Factory, and so on, when the other is there too.
const SAME_MAP = { 'night-factory': 'factory', 'the-lab-dark': 'the-lab', 'ground-zero-21': 'ground-zero' };
function mapNames(maps) {
  const on = (maps || []).filter(m => m?.name), has = new Set(on.map(m => m.normalizedName));
  return [...new Set(on.filter(m => !(SAME_MAP[m.normalizedName] && has.has(SAME_MAP[m.normalizedName]))).map(m => m.name))];
}

// A quest that takes nearly anything ("Sell any items to Prapor" goes for 3,254 of them) says nothing about one item.
const BROAD = 1000;
const broad = q => q.steps.every(s => s.any?.count > BROAD);

// ---- quests: itemId -> [{ taskId, task, ..., steps }], every quest once per item
// what: hand in, plant, find (as on Needed items), sell, mark, use, build, part (of a gun to build), gun, mod, wear, key.
function questUses(tasks, progress, nameOf) {
  const out = new Map();
  const add = (t, id, step) => {
    if (!out.has(id)) out.set(id, new Map());
    const mine = out.get(id);
    if (!mine.has(t.id)) mine.set(t.id, { taskId: t.id, task: t.name, trader: t.trader?.name || null, status: progress[t.id] || null, ...(t.byHand ? { byHand: true } : {}), steps: [] });
    mine.get(t.id).steps.push(step);
  };
  // "Any of these": the other names that count too. One name only (47 kinds of dogtag) is no choice.
  // Lists are shared between thousands of items ("Sell any items to Prapor"), so each is worked out once.
  const lists = new Map();
  const anyOf = ids => {
    const k = `${ids.length} ${ids[0]} ${ids[ids.length - 1]} ${ids[ids.length >> 1]}`;
    let l = lists.get(k);
    if (!l || l.ids.some((x, i) => x !== ids[i])) { const names = [...new Set(ids.map(nameOf).filter(Boolean))].sort(); lists.set(k, l = { ids, any: names.length > 1 ? { any: { count: names.length, names: names.slice(0, 5) } } : {} }); }
    return l.any;
  };
  const limits = o => ({ ...(o.dogTagLevel > 1 ? { level: o.dogTagLevel } : {}), ...(o.minDurability > 0 ? { minDur: o.minDurability } : {}), ...(o.maxDurability > 0 && o.maxDurability < 100 ? { maxDur: o.maxDurability } : {}), ...(o.sure === false ? { ask: true } : {}) });
  const byId = new Map(tasks.map(t => [t.id, t]));
  // What Needed items counts, by the same code, so the numbers agree.
  for (const [id, list] of loot.needsIndex(tasks, progress, [], { all: true })) {
    if (id.startsWith('text:')) continue;
    for (const n of list) add(byId.get(n.taskId), id, { what: n.what, count: n.count, fir: n.fir, ...(n.group ? anyOf(idsIn(n.o.items)) : {}), ...limits(n.o), ...(n.group ? { text: n.o.description || null } : {}) });
  }
  const words = [];
  for (const t of loot.oneFactionEach(tasks, progress, { keepDone: true })) {
    if (!t?.id) continue;
    const keys = new Set();
    const key = (ids, maps) => { for (const id of ids) { if (keys.has(id)) continue; keys.add(id); add(t, id, { what: 'key', maps, ...anyOf(ids) }); } };
    for (const o of t.objectives || []) {
      const count = Number(o.count) || 1, each = (ids, step) => { for (const id of ids) add(t, id, { ...step, ...(o.optional ? { optional: true } : {}), ...limits(o) }); };
      const maps = mapNames(o.maps).slice(0, 3);
      if (o.type === 'sellItem') each(idsIn(o.items), { what: 'sell', count: o.count ? count : null, text: o.description || null, ...anyOf(idsIn(o.items)) });
      if (o.type === 'mark' && o.markerItem) each([o.markerItem.id], { what: 'mark', count, maps });
      if (o.type === 'useItem') each(idsIn(o.useAny), { what: 'use', count, text: o.description || null, ...anyOf(idsIn(o.useAny)) });
      if (o.type === 'buildWeapon') { each(idsIn(o.items), { what: 'build', count, text: o.description || null }); each(idsIn(o.buildParts), { what: 'part', count, text: o.description || null }); }
      for (const [k, what] of [['weapons', 'gun'], ['weaponParts', 'mod'], ['wear', 'wear']]) if (o[k]?.ids) each(o[k].ids, { what, text: o.description || null, ...anyOf(o[k].ids) });
      for (const door of o.requiredKeys || []) key(idsIn(door), maps);
      if (o.itemsText && !(o.items || []).length) words.push({ t, o, count });
    }
    for (const n of t.neededKeys || []) key(idsIn(n.keys), mapNames([n.map]));
  }
  return { byItem: out, words };
}

// Steps that only say in words what counts ("Any Electronics item"): which sorts of items the words can mean.
// The app has no list of face masks or electronics: a gear or barter item is told that it may count.
const WORDS = [[/^weapons/i, ['gun']], [/^body armors/i, ['armor']], [/^backpacks/i, ['backpack']], [/^chest rigs/i, ['rig']]];
const PLAIN_GEAR = t => t.includes('wearable') && !['armor', 'backpack', 'rig', 'helmet', 'headphones', 'glasses'].some(x => t.includes(x));
const mayCount = (text, it) => (/face masks/i.test(text) ? PLAIN_GEAR(it.types || []) : typeName(it) === 'Barter item');

// ---- doors, extracts and ways in: itemId -> [{ kind, map, ... }]
const extractKey = s => String(s || '').toLowerCase().replace(/[‘’]/g, "'").trim();
function placeUses(maps, { idOf, itemOf, season }) {
  const out = new Map(), add = (id, x) => { if (id) out.set(id, [...(out.get(id) || []), x]); };
  const names = new Map(maps.map(m => [m.normalizedName, m.name]));
  const seen = new Set(), once = k => !seen.has(k) && seen.add(k);
  for (const m of maps) {
    const key = names.has(SAME_MAP[m.normalizedName]) ? SAME_MAP[m.normalizedName] : m.normalizedName;
    if (/tutorial/i.test(key)) continue;
    const at = { map: names.get(key), mapKey: key };
    const doors = new Map();
    for (const l of m.locks || []) if (l.keyId) doors.set(`${l.keyId} ${l.type}`, [...(doors.get(`${l.keyId} ${l.type}`) || []), l]);
    for (const [k, ls] of doors) if (once(`${key} ${k}`)) add(ls[0].keyId, { kind: ls[0].type === 'trunk' ? 'trunk' : 'door', ...at, spots: ls.map(l => l.position), ...(ls.some(l => l.needsPower) ? { power: true } : {}), ...(ls[0].type === 'trunk' && ls[0].keyId === FACTORY_KEY ? { ask: true } : {}) });
    for (const a of m.accessKeys || []) if (once(`${key} in ${a.id}`)) add(a.id, { kind: 'entry', ...at, others: m.accessKeys.filter(x => x.id !== a.id).map(x => x.name) });
    for (const e of m.extracts || []) {
      // Season 2 put a UN car in the place of each old one; the old one is for the other characters (public/season2.js).
      const un = /_UN$/.test(e.code || ''), twin = (m.extracts || []).some(o => o !== e && /_UN$/.test(o.code || '') && o.position && e.position && Math.hypot(o.position.x - e.position.x, o.position.z - e.position.z) < 3);
      if (season ? !un && twin : un) continue;
      const name = extractKey(e.name), put = (id, x) => { if (once(`${key} ${name} ${id}`)) add(id, { kind: 'extract', ...at, extract: e.name, scav: e.faction === 'scav', ...x }); };
      if (e.pay) put(e.pay.id, { count: Number(e.pay.count) || 1, pay: true });
      if (/\(flare\)/.test(name)) put(idOf('RSP-30 reactive signal cartridge (Green)'), { text: 'Fire a green flare of your own at the exit first.' });
      if (e.faction === 'scav') continue;
      for (const table of [EXTRACT_NEEDS, ...(season === 2 ? [SEASON_NEEDS] : [])]) for (const need of table[key]?.[name] || []) for (const i of need.items || []) put(idOf(i), { text: need.text, ...(need.ask ? { ask: true } : {}) });
    }
  }
  const lab = names.get('the-labyrinth');
  if (lab) for (const it of itemOf.values()) { const p = puzzleItem(it); if (p) add(it.id, { kind: 'puzzle', map: lab, mapKey: 'the-labyrinth', text: p }); }
  return out;
}

// ---- guns: which ones a part fits (itself, or on another part), and which ones shoot a round
const gunCache = new WeakMap();
function gunUses(db) {
  if (!db?.items) return null;
  if (gunCache.has(db)) return gunCache.get(db);
  const at = new Map(db.items.map((i, n) => [i.id, n])), inLists = db.items.map(() => []), holders = db.lists.map(() => []);
  db.lists.forEach((l, k) => l.forEach(n => inLists[n].push(k)));
  db.items.forEach((i, n) => i.slots.forEach(s => holders[s.list].push(n)));
  const view = {
    part(id) {
      const from = at.get(id);
      if (from === undefined || db.items[from].gun) return null;
      const seen = new Set([from]), todo = [from], guns = new Set(), direct = new Set();
      while (todo.length) { const n = todo.pop(); for (const l of inLists[n]) for (const h of holders[l]) { if (db.items[h].gun) { guns.add(h); if (n === from) direct.add(h); } else if (!seen.has(h)) { seen.add(h); todo.push(h); } } }
      const names = s => [...new Set([...s].map(n => db.items[n].short || db.items[n].name))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      return guns.size ? { guns: names(guns), straight: names(direct) } : null;
    },
    caliber: c => [...new Set(db.items.filter(i => i.gun && i.caliber === c).map(i => i.short || i.name))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
  };
  gunCache.set(db, view);
  return view;
}

const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

// Everything worked out once for one character. d: { items, flea, profile, tasks, progress, have, stations, built, rows
// (tradeTable's), ticked (circle recipes done), maps, season (number of the PvP season running on this character, or null),
// guns (getGuns' data), lockedTraders, levels (by trader name), done, allergic }.
function useWorld(d) {
  const groups = sameName(d.items), itemOf = new Map(d.items.map(i => [i.id, i]));
  const byName = new Map(d.items.map(i => [i.name, i.id])), idOf = n => byName.get(n) || null;
  const quests = questUses(d.tasks, d.progress, id => groups.get(id)?.name || null);
  const hideout = new Map(), crafts = new Map(), barters = new Map(), gives = new Map(), circle = new Map(), ritual = new Map(), rewards = new Map();
  for (const st of d.stations || []) for (const lv of st.levels) for (const i of lv.items) push(hideout, i.id, { station: st.name, level: lv.level, count: i.count, has: d.built[st.id] || 0 });
  for (const r of d.rows || []) {
    for (const id of new Set(r.inputs.filter(i => !i.quest).map(i => i.id))) push(r.kind === 'craft' ? crafts : barters, id, r);
    push(gives, r.out.id, r);
  }
  for (const r of RECIPES) {
    for (const [id] of r.in) push(circle, id, r);
    for (const id of new Set([...r.out, ...(r.or || []).flat()].map(x => x[0]).concat(r.pool?.of || []))) push(ritual, id, r);
  }
  for (const t of loot.oneFactionEach(d.tasks, d.progress, { keepDone: true })) for (const i of t.rewards?.items || []) if (i.id) push(rewards, i.id, { task: t.name, trader: t.trader?.name || null, count: i.count, status: d.progress[t.id] || null });
  const places = placeUses(d.maps || [], { idOf, itemOf, season: d.season });
  const docs = new Map(docTypes(d.items).map(t => [t.id, t]));
  return { d, groups, itemOf, quests, hideout, crafts, barters, gives, circle, ritual, rewards, places, docs, guns: gunUses(d.guns), sizes: new Map() };
}

const gather = (map, ids) => [...new Set(ids.flatMap(id => map.get(id) || []))];

function jobsOf(w, g) {
  const out = [], has = id => g.ids.includes(id), st = re => (w.d.stations || []).find(s => re.test(s.name));
  for (const j of JOBS) {
    if (!j.ids.some(has)) continue;
    const s = st(j.station);
    // Once tarkov.dev has the Scav Case's own list among the crafts, that one counts.
    if (j.station.test('Scav Case') && (w.d.rows || []).some(r => r.where === 'Scav Case')) continue;
    out.push({ text: j.text, station: s?.name || null, built: s ? (w.d.built[s.id] || 0) > 0 : null, guide: true });
  }
  if (has(AMULET)) out.push({ text: "In the cultist circle's own slot it adds 15% to what you put in", station: 'Cultist Circle', built: (b => (b ? (w.d.built[b.id] || 0) > 0 : null))(st(/^cultist circle$/i)), guide: true });
  if (has(UN_RADIO)) out.push({ text: "In a special slot it keeps UN soldiers from shooting you, as long as you don't attack them", guide: true });
  const doc = g.ids.map(id => w.docs.get(id)).find(Boolean);
  if (doc) out.push({ text: doc.season ? `Moves season ${doc.season}'s battle pass along` : "Counts as any season's battle pass document" });
  return out;
}

// How many uses of each kind, for the list of matches.
function counts(w, g) {
  if (w.sizes.has(g)) return w.sizes.get(g);
  const quests = new Set(g.ids.flatMap(id => [...(w.quests.byItem.get(id)?.values() || [])].filter(q => !broad(q)).map(q => q.taskId))).size;
  const c = { quests, hideout: gather(w.hideout, g.ids).length, crafts: gather(w.crafts, g.ids).length, barters: gather(w.barters, g.ids).length, circle: gather(w.circle, g.ids).length,
    places: gather(w.places, g.ids).length, jobs: jobsOf(w, g).length };
  c.total = Object.values(c).reduce((a, b) => a + b, 0);
  w.sizes.set(g, c);
  return c;
}

// The items a search finds: what fits best first, and of the rest the ones with a use before the ones without.
function findItems(w, q, limit = 30) {
  const text = String(q || '').trim(), low = text.toLowerCase(), seen = new Set(), list = [];
  for (const it of searchItems(w.d.items, text, 400)) {
    const g = w.groups.get(it.id);
    if (!g || seen.has(g)) continue;
    seen.add(g);
    const c = counts(w, g);
    if ((it.types || []).includes('preset') && !c.total) continue; // a ready-made build: the gun itself is listed
    const n = g.name.toLowerCase(), s = (g.item.shortName || '').toLowerCase();
    const fit = n === low || s === low ? 3 : TextFind.has(text, g.name) || TextFind.has(text, g.item.shortName || ' ') ? 2 : n.startsWith(low) || s.startsWith(low) ? 1 : 0;
    list.push({ g, c, fit });
  }
  list.sort((a, b) => b.fit - a.fit || (b.c.total > 0) - (a.c.total > 0));
  return { total: list.length, items: list.slice(0, limit).map(({ g, c }) => ({ id: g.id, name: g.name, shortName: g.item.shortName || '', icon: g.item.icon || null, type: typeName(g.item), uses: c })) };
}

// A craft or barter as the tab shows it: what this item does in it, what else goes in, and what keeps him from it.
function tradeOf(r, ids) {
  const mine = r.inputs.filter(i => !i.quest && ids.includes(i.id));
  const ref = i => ({ id: i.id, name: i.name, icon: i.icon || null, count: i.count, ...(i.tool ? { tool: true } : {}), ...(i.used ? { used: true } : {}), ...(i.minLevel ? { minLevel: i.minLevel } : {}), ...(i.quest ? { quest: true } : {}) });
  return { id: r.id, kind: r.kind, where: r.where, level: r.level, seconds: r.seconds || null, out: { id: r.out.id, name: r.out.name, icon: r.out.icon || null, count: r.out.count }, mine: mine.map(ref), others: r.inputs.filter(i => !mine.includes(i)).map(ref),
    available: r.available, needs: r.needs, buyLimit: r.buyLimit ?? null, profit: r.profit ?? null, ...(r.refill ? { refill: true } : {}), ...(r.maybeQuest ? { maybeQuest: r.maybeQuest } : {}) };
}
const openFirst = (a, b) => b.available - a.available || a.needs.length - b.needs.length || (b.profit ?? -Infinity) - (a.profit ?? -Infinity);

// Everything about one item, or null when there's no such item.
function itemUses(w, id) {
  const g = w.groups.get(id);
  if (!g) return null;
  const { d } = w, it = g.item, name = x => w.itemOf.get(x)?.name || 'an item tarkov.dev has no data for';
  const quests = new Map();
  for (const x of g.ids) for (const [taskId, q] of w.quests.byItem.get(x) || []) {
    const row = quests.get(taskId) || { ...q, steps: [] };
    for (const s of q.steps) if (!row.steps.some(o => JSON.stringify(o) === JSON.stringify(s))) row.steps.push(s);
    quests.set(taskId, row);
  }
  const types = it.types || [], maybe = [];
  for (const { t, o, count } of w.quests.words) {
    const sort = WORDS.find(([re]) => re.test(o.itemsText))?.[1];
    if (sort ? !sort.some(x => types.includes(x)) : !mayCount(o.itemsText, it)) continue;
    if (sort) { if (!quests.has(t.id)) quests.set(t.id, { taskId: t.id, task: t.name, trader: t.trader?.name || null, status: d.progress[t.id] || null, ...(t.byHand ? { byHand: true } : {}), steps: [{ what: o.type === 'plantItem' ? 'plant' : 'hand in', count, fir: !!o.foundInRaid, text: o.description || null, words: o.itemsText }] }); }
    else if (!maybe.some(m => m.task === t.name)) maybe.push({ task: t.name, text: o.itemsText, status: d.progress[t.id] || null });
  }
  // What he still needs, added up as on Needed items and in the loot check's popup.
  const open = [], groupsSeen = new Set();
  for (const x of g.ids) for (const n of w.open.get(x) || []) { if (n.group && groupsSeen.has(n.group.key)) continue; if (n.group) groupsSeen.add(n.group.key); open.push(n); }
  const have = Math.max(0, ...g.ids.map(x => Number(d.have[x]) || 0));
  // "Any of these" steps have a count of their own, shared by all the items that go for it: the same row and number as on Needed items.
  const shared = open.filter(n => n.group && n.group.size <= BROAD).map(n => w.groupUse.get(n.group.key)).map(({ n, names }) => ({ id: `any:${n.group.key}`, task: n.task, taskId: n.taskId, total: n.count, fir: n.fir, of: names.size, have: Math.max(0, Number(d.have[`any:${n.group.key}`]) || 0) }));
  const seller = { ...d.profile, lockedTraders: d.lockedTraders };
  const sale = stash.value(d.items, d.flea, seller, [{ id: it.id, count: 1 }])[0];
  const ammo = it.ammo?.caliber, fits = w.guns?.part(it.id);
  const circleRow = r => ({ key: keyOf(r), in: r.in.map(([x, n]) => ({ id: x, name: r.names?.[x] || name(x), icon: w.itemOf.get(x)?.icon || null, count: n, mine: g.ids.includes(x) })),
    out: r.text ? [] : r.out.map(([x, n]) => ({ id: x, name: r.names?.[x] || name(x), icon: w.itemOf.get(x)?.icon || null, count: n })), ...(r.pool ? { pool: { pick: r.pool.pick, names: r.pool.of.map(name) } } : {}), ...(r.text ? { text: r.text } : {}),
    min: r.min, repeat: !!r.repeat, unsure: r.unsure || null, done: !r.repeat && !!d.ticked[keyOf(r)] });
  return {
    item: { id: it.id, ids: g.ids, name: g.name, shortName: it.shortName || '', icon: it.icon || null, grid: it.grid || null, type: typeName(it), w: it.w || 1, h: it.h || 1, allergic: g.ids.some(x => d.allergic.has(x)) },
    want: { ...loot.wanted(open, have), shared, ...(MONEY[it.id] ? { money: true } : {}) }, sale: { each: sale.each, sellTo: sale.sellTo, trader: sale.trader || null, also: sale.also || null, later: sale.later || null },
    quests: [...quests.values()].filter(q => !broad(q)), broad: [...quests.values()].filter(broad).map(q => q.task), maybe,
    hideout: gather(w.hideout, g.ids).map(h => ({ ...h, built: h.has >= h.level, next: h.level === h.has + 1 })).sort((a, b) => a.built - b.built || a.level - a.has - (b.level - b.has) || a.station.localeCompare(b.station) || a.level - b.level),
    crafts: gather(w.crafts, g.ids).map(r => tradeOf(r, g.ids)).sort(openFirst), barters: gather(w.barters, g.ids).map(r => tradeOf(r, g.ids)).sort(openFirst),
    circle: gather(w.circle, g.ids).map(circleRow).sort((a, b) => a.done - b.done), places: gather(w.places, g.ids), jobs: jobsOf(w, g),
    guns: ammo ? { ammo: caliberName(ammo), guns: w.guns?.caliber(ammo) || [] } : fits ? { part: true, ...fits } : null,
    get: getIt(w, g, circleRow),
  };
}

// Where it comes from, kept short: it stands second on the page.
function getIt(w, g, circleRow) {
  const { d } = w, questName = id => d.tasks.find(t => t.id === id)?.name || null, traders = [];
  for (const id of g.ids) for (const o of w.itemOf.get(id).traderBuy || []) if (o.priceRUB >= 1) traders.push({ trader: o.trader, level: o.level || 1, price: Math.round(o.priceRUB), ok: canBuy(o, d.levels, d.done), ...(o.quest && !d.done.has(o.quest) ? { quest: questName(o.quest) || 'a quest' } : {}) });
  const a = analyzeItem(g.item, d.flea, d.profile);
  const flea = g.item.noFlea ? { never: true } : d.flea?.shut ? { shut: true } : a.fleaPrice ? { price: a.fleaPrice, ...(a.fleaLocked ? { level: d.flea.minPlayerLevel } : {}) } : null;
  return { traders: traders.sort((x, y) => y.ok - x.ok || x.price - y.price), flea, trades: gather(w.gives, g.ids).map(r => tradeOf(r, [])).sort(openFirst), quests: gather(w.rewards, g.ids), circle: gather(w.ritual, g.ids).map(circleRow) };
}

// The whole of it for one character, with the open needs the Needed items tab adds up. stillNeeded: hideout levels not built yet.
function makeWorld(d, stillNeeded) {
  const w = useWorld(d);
  w.open = loot.needsIndex(d.tasks, d.progress, stillNeeded || []);
  // Quests of one name (New Beginning, one for each prestige) share a row on Needed items, with the numbers of the first.
  w.groupUse = new Map();
  for (const list of w.open.values()) for (const n of list) if (n.group && !w.groupUse.has(n.group.key)) w.groupUse.set(n.group.key, { n, names: new Set() });
  for (const [id, list] of w.open) for (const n of list) if (n.group) w.groupUse.get(n.group.key).names.add(w.groups.get(id)?.name || id);
  return w;
}

module.exports = { makeWorld, findItems, itemUses, counts, sameName, sameAs, gunUses, placeUses, JOBS };
