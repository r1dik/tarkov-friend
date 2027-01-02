'use strict';
const { normalizeStations } = require('./hideout');
const { ammoFromProps } = require('./ammo');
const { normalizeCrafts, normalizeBarters } = require('./trades');
const { linkTradeQuests } = require('./tradequests');
const { consumableKind } = require('./allergies');
const { normalizeGuns, buildSteps } = require('./gunsmith');
// Data from tarkov.dev. The main source is the prebuilt JSON files that tarkov.dev's own website loads
// (json.tarkov.dev/<regular|pve|pvp-season>/...), which also cover the PvP season. The GraphQL API is
// the backup when those files can't be read.
const fs = require('fs');
const path = require('path');

const GRAPHQL_URL = 'https://api.tarkov.dev/graphql';
const JSON_URL = 'https://json.tarkov.dev/';
const ownMaps = require('./own-maps');
const { withRealStart } = require('./seasons');
const MAPS_META_URL = 'https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json';

const HOUR = 3600e3;
// How long to wait before asking for the maps list again: after no answer, and after one that didn't match the drawings.
const META_RETRY = { failed: 60e3, mismatch: 15 * 60e3 };
// Quests and maps hourly (Dec 27): new extracts reached tarkov.dev during season 2's first night, and a copy kept 12 hours hid them.
const TTL = { tasks: HOUR, maps: HOUR, mapsMeta: 24 * HOUR, items: 10 * 60e3 };

const ZONE = 'zones { id map { id normalizedName } position { x y z } }';

const TASKS_QUERY = `query Tasks($mode: GameMode) {
  tasks(gameMode: $mode, lang: en) {
    id name normalizedName wikiLink minPlayerLevel experience kappaRequired lightkeeperRequired factionName
    startMessageId successMessageId failMessageId
    trader { id name normalizedName }
    map { id name normalizedName }
    taskRequirements { task { id } status }
    traderRequirements { trader { id name } requirementType compareMethod value }
    finishRewards {
      items { item { id name shortName } count }
      traderStanding { trader { id name } standing }
      offerUnlock { trader { id name } level item { id name shortName } }
      skillLevelReward { name level }
      traderUnlock { id name }
    }
    neededKeys { keys { id name shortName } map { id normalizedName } }
    objectives {
      id type description optional
      maps { id normalizedName }
      ... on TaskObjectiveBasic { ${ZONE} }
      ... on TaskObjectiveItem { count foundInRaid items { id name shortName } ${ZONE} }
      ... on TaskObjectiveQuestItem { count questItem { id name shortName } possibleLocations { map { id normalizedName } positions { x y z } } ${ZONE} }
      ... on TaskObjectiveMark { markerItem { id name shortName } ${ZONE} }
      ... on TaskObjectiveShoot { count targetNames zoneNames ${ZONE} }
      ... on TaskObjectiveExtract { count exitName }
      ... on TaskObjectiveUseItem { count zoneNames ${ZONE} }
    }
  }
}`;

const MAPS_QUERY = `query Maps($mode: GameMode) {
  maps(gameMode: $mode, lang: en) {
    id name normalizedName nameId raidDuration players
    extracts { id name faction position { x y z } }
    transits { id description position { x y z } }
    bosses { boss { id name normalizedName imagePortraitLink } spawnChance spawnLocations { spawnKey name chance }
      escorts { boss { name } amount { count chance } } }
    spawns { zoneName position { x y z } sides categories }
    locks { lockType needsPower key { id name shortName } position { x y z } }
    switches { id name switchType position { x y z } }
    lootContainers { lootContainer { id name normalizedName } position { x y z } }
  }
}`;

const ITEMS_QUERY = `query Items($mode: GameMode) {
  items(gameMode: $mode, lang: en) {
    id name shortName normalizedName basePrice width height types
    avg24hPrice lastLowPrice low24hPrice changeLast48hPercent lastOfferCount
    iconLink gridImageLink wikiLink categories { id }
    sellFor { price priceRUB currency vendor { name normalizedName } }
    buyFor { price priceRUB currency vendor { name normalizedName ... on TraderOffer { minTraderLevel taskUnlock { id } } } }
    properties { __typename ... on ItemPropertiesAmmo { caliber damage projectileCount penetrationPower armorDamage fragmentationChance initialSpeed tracer ammoType } }
  }
  fleaMarket(gameMode: $mode) { minPlayerLevel enabled sellOfferFeeRate sellRequirementFeeRate }
}`;

const TRADES_QUERY = `query TarkovFriendTrades($mode: GameMode) {
  crafts(gameMode: $mode, lang: en) { id level duration station { id name } taskUnlock { id name }
    requiredItems { item { id } count attributes { type name value } } rewardItems { item { id } count } }
  barters(gameMode: $mode, lang: en) { id level buyLimit trader { id name } taskUnlock { id name }
    requiredItems { item { id } count } rewardItems { item { id } count } }
  traders(gameMode: $mode, lang: en) { id name normalizedName levels { level } }
}`;

// The GraphQL API has only regular and pve; a PvP season falls back to the regular data there.
function apiMode(mode) { return mode === 'pve' ? 'pve' : 'regular'; }
// The prebuilt files have their own PvP season set of quests and maps.
function jsonMode(mode) { return ['pve', 'pvp-season'].includes(mode) ? mode : 'regular'; }

// Maps file -> GraphQL-shaped maps, plus a lookup by id.
// Loot spots worth a detour: safes, caches and jackets, and filing cabinets (the user, Dec 31).
const LOOT_SPOT = /safe|cache|jacket/;
// tarkov.dev calls a filing cabinet's drawer "Drawer" and lists each one, all at the cabinet's own spot. Here a
// cabinet is one spot, and cabinets side by side are one spot too, so an archive room isn't a pile of marks.
const CABINET_GAP = 0.9; // metres from one to the next in a row
function filingCabinets(drawers) {
  const all = [];
  for (const p of drawers) {
    const same = all.find(c => Math.abs(c.p.x - p.x) < 0.05 && Math.abs(c.p.y - p.y) < 0.05 && Math.abs(c.p.z - p.z) < 0.05);
    if (same) same.drawers++; else all.push({ p, drawers: 1 });
  }
  const rows = [], left = new Set(all);
  for (const c of all) {
    if (!left.delete(c)) continue;
    const row = [c];
    for (const a of row) for (const b of left) if (Math.abs(a.p.y - b.p.y) < 1 && Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) < CABINET_GAP) { left.delete(b); row.push(b); }
    const mid = k => Math.round(row.reduce((n, a) => n + a.p[k], 0) / row.length * 1000) / 1000;
    rows.push({ kind: 'filing-cabinet', name: 'Filing cabinet', position: { x: mid('x'), y: mid('y'), z: mid('z') }, cabinets: row.length, drawers: row.reduce((n, a) => n + a.drawers, 0) });
  }
  return rows;
}
const pretty = s => String(s || '').replace(/^(boss|follower)/, '').replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).trim();

// Names tarkov.dev still has as the game's own codes (Dec 26 2026). Its own name is used once it has one.
const MOB_NAMES = { untarPatrolman: 'UN patrol', untarQRF: 'UN quick reaction team', untarSecurity: 'UN guards', untarSniper: 'UN sniper',
  bossPovadyr: 'Povodyr', 'bossPovadyr Guard': "Povodyr's guard", 'bossPovadyrPhantom Guard': "Povodyr's phantom guard" };
const mobName = n => MOB_NAMES[n] || n;

// Map data -> what the app draws. Works for the prebuilt file (ids, with a name dictionary) and for
// GraphQL (objects), so the rest of the app doesn't care where it came from.
function normalizeMap(m, { mobs = {}, containers = {}, dict = {}, mapNames = {} } = {}) {
  const name = (id, fallback) => (id && dict[`${id} Name`]) || fallback;
  const spawns = (m.spawns || []).filter(s => s?.position);
  const bossZone = key => spawns.filter(s => s.zoneName === key && (s.categories || []).includes('boss')).map(s => s.position);
  const bosses = (m.bosses || []).map(b => {
    const mob = typeof b.mob === 'string' ? mobs[b.mob] || { id: b.mob, name: b.mob } : b.boss || {};
    const key = typeof b.mob === 'string' ? b.mob : mob.normalizedName || mob.name;
    return {
      key, name: mobName(dict[mob.name] || dict[key] || (mob.name && (mob.name !== key || MOB_NAMES[key]) ? mob.name : pretty(key))),
      image: mob.imagePortraitLink || null,
      chance: Number(b.spawnChance) || 0,
      locations: (b.spawnLocations || []).map(l => ({
        name: l.name || l.spawnKey, chance: Number(l.chance) || 0,
        positions: (l.positions?.length ? l.positions : bossZone(l.spawnKey)).filter(Boolean),
      })),
      escorts: (b.escorts || []).map(e => {
        const counts = (e.amount || []).map(a => a.count).filter(Number.isFinite);
        const em = typeof e.mob === 'string' ? mobs[e.mob] : e.boss;
        return { name: mobName(dict[em?.name] || dict[e.mob] || em?.name || pretty(e.mob)), min: Math.min(...counts), max: Math.max(...counts) };
      }).filter(e => Number.isFinite(e.min) && e.max > 0),
    };
  }).filter(b => b.locations.some(l => l.positions.length));
  const locks = (m.locks || []).filter(l => l?.position).map(l => {
    const key = typeof l.key === 'string' ? { id: l.key } : l.key || {};
    return { type: l.lockType || 'door', needsPower: !!l.needsPower, keyId: key.id || null, keyName: key.name || name(key.id, null), keyShort: key.shortName || dict[`${key.id} ShortName`] || null, position: l.position };
  });
  const switches = (m.switches || []).filter(x => x?.position).map(x => ({
    id: x.id, name: x.name && !/^switch_|_/.test(x.name) ? x.name : null, type: x.switchType || null, position: x.position,
  }));
  const boxes = (m.lootContainers || []).filter(c => c?.position).map(c => {
    const ref = typeof c.lootContainer === 'string' ? containers[c.lootContainer] || { id: c.lootContainer } : c.lootContainer || {};
    const nn = ref.normalizedName || '';
    return { kind: nn, name: name(ref.id, ref.name && !/ Name$/.test(ref.name) ? ref.name : pretty(nn)), position: c.position };
  });
  const loot = [...boxes.filter(c => LOOT_SPOT.test(c.kind)), ...filingCabinets(boxes.filter(c => c.kind === 'drawer').map(c => c.position))];
  const pmcSpawns = spawns.filter(s => (s.categories || []).includes('player') && (s.sides || []).some(x => x === 'pmc' || x === 'all'))
    .map(s => ({ zone: s.zoneName || null, position: s.position }));
  // Loose items: spots where items lie on the floor or shelves, with the items that can appear there.
  const looseLoot = (m.lootLoose || []).filter(x => x?.position && x.items?.length)
    .map(x => ({ position: x.position, items: x.items.map(i => (typeof i === 'string' ? i : i?.id)).filter(Boolean) }));
  return {
    id: m.id, name: m.name, normalizedName: m.normalizedName, nameId: m.nameId,
    raidDuration: m.raidDuration, players: m.players,
    // Any one of these gets you in (The Lab's keycard).
    accessKeys: (m.accessKeys || []).map(k => (typeof k === 'string' ? { id: k, name: name(k, null) } : { id: k?.id, name: k?.name || name(k?.id, null) })).filter(k => k.id && k.name),
    extracts: (m.extracts || []).map(e => {
      const out = { id: e.id, name: e.name, faction: e.faction, position: e.position };
      if (e.code) out.code = e.code; // the game's own name for it, see extractsHere in public/season2.js
      // Paid or item extracts: the car (roubles), a red flare, a paracord, and so on.
      const t = e.transferItem;
      const tid = typeof t?.item === 'string' ? t.item : t?.item?.id;
      if (tid) out.pay = { id: tid, count: Number(t.count) || 1, name: t.item?.name || name(tid, null), shortName: t.item?.shortName || dict[`${tid} ShortName`] || null };
      // Switches to flip first: see extractSwitches below.
      const sw = (Array.isArray(e.switches) ? e.switches : [e.switch]).map(x => (typeof x === 'string' ? x : x?.id)).filter(Boolean)
        .map(id => switches.find(x => x.id === id)?.name).filter(Boolean);
      if (sw.length) out.switches = [...new Set(sw)];
      return out;
    }).map((e, i, all) => extractSwitches(e, all, switches)),
    transits: (m.transits || []).map(t => {
      // One the game has no text for yet ("tr_woods_eol_01_DESC") goes by the map it leads to.
      const to = mapNames[typeof t.map === 'string' ? t.map : t.map?.id];
      return { id: t.id, description: /^tr_\w+$/i.test(t.description || '') ? (to ? `Transit to ${to}` : 'Transit') : t.description, position: t.position };
    }),
    bosses, locks, switches, loot, pmcSpawns, looseLoot,
  };
}

// Which switches an extract needs (the user, Dec 22: every Customs extract said "Pull first: ZB-013 Power Switch").
// tarkov.dev's data can give every extract on a map the same switch list (Customs, Labs); a list that every extract
// shares says nothing about any one of them, so it is dropped. Then a named switch goes on the extract whose
// whole name starts its own ("D-2 Power Switch" on D-2, "Saferoom Exfil Switch" on Saferoom Exfil).
const normName = s => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function extractSwitches(e, all, switches) {
  const key = x => (x.switches || []).slice().sort().join('|');
  const out = { ...e };
  if (all.length >= 3 && key(e) && all.every(x => key(x) === key(e))) {
    // The shared list often is one extract's own: kept on the one extract whose first word its names all
    // begin with, and only that one ("Med Elevator ..." buttons on Medical Block Elevator).
    const first = n => normName(n).split(' ')[0];
    const words = [...new Set(e.switches.map(first))];
    const fits = o => words.length === 1 && words[0].length >= 3 && first(o.name).startsWith(words[0]);
    if (!(fits(e) && all.filter(fits).length === 1)) delete out.switches;
  }
  const mine = normName(e.name);
  if (mine.length >= 3) {
    const named = switches.filter(x => x.name && (normName(x.name) === mine || normName(x.name).startsWith(mine + ' ')));
    // Not when a longer extract name matches better ("Cargo Elevator" vs "Cargo Elevator Extract Button" is fine).
    const own = named.filter(x => !all.some(o => o !== e && normName(o.name).length > mine.length && normName(x.name).startsWith(normName(o.name) + ' ')));
    if (own.length) out.switches = [...new Set([...(out.switches || []), ...own.map(x => x.name)])];
  }
  if (out.switches && !out.switches.length) delete out.switches;
  return out;
}

function tasksMapsFromJson(data, dict = {}) {
  const extra = { mobs: data?.mobs || {}, containers: data?.lootContainers || {}, dict,
    mapNames: Object.fromEntries(Object.values(data?.maps || {}).filter(Boolean).map(m => [m.id, m.name])) };
  const maps = Object.values(data?.maps || {}).filter(Boolean).map(m => normalizeMap(m, extra));
  if (!maps.length) throw new Error('the maps file had no maps');
  return { maps, byId: new Map(maps.map(m => [m.id, m])) };
}

// A skill's game key as a name: "StressResistance" -> "Stress Resistance".
const skillName = s => String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

// Quest rewards from either the prebuilt file (plain ids) or GraphQL (objects), in one shape:
// { items: [{ id, name, shortName, count }], standing: [{ trader, standing }], offers: [{ trader, level, item }],
//   skills: [{ name, level }], traders: [name], crafts: [{ station, level, item, count }] }.
function normalizeRewards(fr, { itemRef = id => ({ id, name: id, shortName: '' }), traderName = id => id, stationName = id => id } = {}) {
  const item = x => (typeof x === 'string' ? itemRef(x) : x ? { id: x.id, name: x.name || x.id, shortName: x.shortName || '' } : null);
  const trader = x => (typeof x === 'string' ? traderName(x) : x?.name || traderName(x?.id));
  const arr = v => (Array.isArray(v) ? v : []);
  const r = fr || {};
  return {
    items: arr(r.items).map(i => ({ ...item(i.item), count: Number(i.count ?? i.quantity) || 1 })).filter(i => i.id),
    standing: arr(r.traderStanding).map(s => ({ trader: trader(s.trader), standing: Number(s.standing) || 0 })).filter(s => s.trader && s.standing),
    offers: arr(r.offerUnlock).map(o => ({ trader: trader(o.trader), level: o.level, item: item(o.item) })).filter(o => o.item),
    skills: arr(r.skillLevelReward).map(k => ({ name: skillName(k.skill || k.name), level: k.level })).filter(k => k.name),
    traders: arr(r.traderUnlock).map(trader).filter(Boolean),
    crafts: arr(r.craftUnlock).map(c => ({ station: typeof c.station === 'string' ? stationName(c.station) : c.station?.name, level: c.level, item: item(c.item ?? c.rewardItems?.[0]?.item), count: Number(c.count ?? c.rewardItems?.[0]?.count) || 1 })).filter(c => c.item),
  };
}

// Trader level or reputation a quest needs: [{ trader, type: 'level' | 'reputation' | ..., compare, value }].
function normalizeTraderReqs(list, traderName = id => id) {
  return (Array.isArray(list) ? list : []).map(r => ({
    trader: typeof r.trader === 'string' ? traderName(r.trader) : r.trader?.name || traderName(r.trader?.id),
    type: r.requirementType || 'level', compare: r.compareMethod || '>=', value: r.value,
  })).filter(r => r.trader && r.value != null);
}

function stationNames(hideout) {
  const d = hideout?.data ?? hideout;
  let st = d?.hideoutStations ?? d?.stations ?? d?.hideout ?? d;
  if (st && !Array.isArray(st)) st = Object.values(st);
  return new Map((st || []).filter(x => x && x.id && x.name).map(x => [x.id, x.name]));
}

// Tasks file -> the same shape the GraphQL query returns, so the rest of the app doesn't care.
function normalizeJsonTasks(data, mapsById, traders, itemsDict, stations = new Map()) {
  const mapRef = id => {
    if (id == null) return null;
    const m = mapsById.get(id);
    return { id, name: m?.name || id, normalizedName: m?.normalizedName || '' };
  };
  const traderList = traders?.traders || traders || {};
  const traderRef = id => {
    const t = traderList[id];
    return { id, name: t?.name || id, normalizedName: t?.normalizedName || '' };
  };
  const itemRef = id => ({ id, name: itemsDict[`${id} Name`] || id, shortName: itemsDict[`${id} ShortName`] || '' });
  const questItems = data?.questItems || {};
  const zone = z => ({ id: z.id, map: mapRef(z.map), position: z.position });
  const tasks = Object.values(data?.tasks || {}).filter(Boolean).map(t => ({
    ...t,
    trader: traderRef(t.trader),
    map: mapRef(t.map),
    neededKeys: (t.neededKeys || []).map(k => ({
      keys: (k.keys || []).map(x => (typeof x === 'string' ? itemRef(x) : x)).filter(Boolean),
      map: k.map ? mapRef(typeof k.map === 'string' ? k.map : k.map.id) : null,
    })),
    taskRequirements: (t.taskRequirements || []).map(r => ({ task: { id: r.task }, status: r.status })),
    traderRequirements: normalizeTraderReqs(t.traderRequirements, id => traderRef(id).name),
    // About 180 quests open on something tarkov.dev only knows as a hidden counter or a talk with a trader:
    // it can't say what to do for them, so the app can't tell when they're on offer.
    hiddenUnlock: (t.otherRequirements || []).some(Boolean), otherRequirements: undefined,
    rewards: normalizeRewards(t.finishRewards, { itemRef, traderName: id => traderRef(id).name, stationName: id => stations.get(id) || 'Hideout' }),
    finishRewards: undefined, startRewards: undefined, failConditions: undefined, failureOutcome: undefined,
    objectives: (t.objectives || []).map(o => {
      const obj = { ...o, maps: (o.maps || []).map(mapRef).filter(Boolean) };
      if (o.zones) obj.zones = o.zones.map(zone);
      if (o.items) obj.items = o.items.map(itemRef);
      if (o.item && !o.items) obj.items = [itemRef(o.item)];
      if (o.markerItem) obj.markerItem = itemRef(o.markerItem);
      if (o.useAny) obj.useAny = o.useAny.map(x => itemRef(typeof x === 'string' ? x : x.id)); // flares to fire
      // Weapons, parts and clothes a kill has to be made with or without: how many fit, and the first few names.
      for (const [from, to] of [['usingWeapon', 'weapons'], ['usingWeaponMods', 'weaponParts'], ['wearing', 'wear'], ['notWearing', 'avoid']]) {
        delete obj[from];
        const ids = [...new Set((o[from] || []).flat(2).filter(Boolean).map(x => (typeof x === 'string' ? x : x.id)))];
        if (ids.length) obj[to] = { count: ids.length, names: ids.slice(0, 4).map(id => itemRef(id).name), ids };
      }
      // A gun to build, and the parts that have to be on it.
      if (o.type === 'buildWeapon' && o.containsAll?.length) obj.buildParts = o.containsAll.map(x => itemRef(typeof x === 'string' ? x : x.id));
      if (o.questItem) {
        const q = questItems[o.questItem];
        obj.questItem = { id: o.questItem, name: q?.name || o.questItem, shortName: q?.shortName || '' };
      }
      if (o.possibleLocations) obj.possibleLocations = o.possibleLocations.map(l => ({ map: mapRef(l.map), positions: l.positions }));
      return obj;
    }),
  }));
  if (!tasks.length) throw new Error('the tasks file had no quests');
  return tasks;
}

const HIDEOUT_QUERY = `query TarkovFriendHideout($mode: GameMode) {
  hideoutStations(gameMode: $mode) { id name normalizedName levels { level itemRequirements { item { id } count quantity } } }
}`;

// Accepts both the prebuilt file and the GraphQL answer, which name things a little differently.
function normalizeHideout(raw) {
  const d = raw?.data ?? raw;
  let stations = d?.hideoutStations ?? d?.stations ?? d?.hideout ?? d;
  if (stations && !Array.isArray(stations)) stations = Object.values(stations);
  const out = [];
  for (const st of stations || []) {
    if (!st || typeof st !== 'object' || !Array.isArray(st.levels)) continue;
    for (const lv of st.levels) {
      const items = (lv.itemRequirements || []).map(r => ({
        id: typeof r.item === 'string' ? r.item : r.item?.id,
        count: Number(r.count ?? r.quantity) || 1,
      })).filter(r => r.id);
      if (items.length) out.push({ station: st.name || st.normalizedName || 'Hideout', level: lv.level, items });
    }
  }
  if (!out.length) throw new Error('the hideout file had no upgrades');
  return out;
}

const STATIONS_QUERY = `query TarkovFriendStations($mode: GameMode) {
  hideoutStations(gameMode: $mode) { id name normalizedName levels { level constructionTime
    itemRequirements { item { id } count quantity }
    traderRequirements { trader { id name } value level }
    skillRequirements { skill { id name } name level }
    stationLevelRequirements { station { id name } level } } }
}`;

class TarkovDev {
  constructor({ cacheDir, fetchImpl = globalThis.fetch, log = console } = {}) {
    this.cacheDir = cacheDir;
    this.fetch = fetchImpl;
    this.log = log;
    this.mem = new Map();
    this.inflight = new Map();
    this.metaWaitUntil = 0;
    this.metaError = null;
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  async graphql(query, variables) {
    const res = await this.fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) {
      const detail = body?.errors?.length
        ? `: ${body.errors.slice(0, 3).map(e => e.message).join('; ')}`
        : text ? `: ${text.replace(/\s+/g, ' ').slice(0, 300)}` : '';
      throw new Error(`tarkov.dev answered ${res.status}${detail}`);
    }
    if (!body) throw new Error('tarkov.dev sent something that is not JSON');
    if (body.errors?.length && !body.data) throw new Error(body.errors.map(e => e.message).join('; '));
    if (body.errors?.length) this.log.warn?.(`tarkov.dev partial errors: ${body.errors.slice(0, 3).map(e => e.message).join('; ')}`);
    return body.data;
  }

  async getJson(url) {
    const res = await this.fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    return res.json();
  }

  // Disk + memory cache. Returns { data, fetchedAt, stale, error }.
  async cached(key, ttl, loader, { force = false } = {}) {
    const file = path.join(this.cacheDir, `${key}.json`);
    let entry = this.mem.get(key);
    if (!entry) {
      try { entry = JSON.parse(fs.readFileSync(file, 'utf8')); this.mem.set(key, entry); } catch { /* none */ }
    }
    const fresh = entry && Date.now() - entry.fetchedAt < ttl;
    if (fresh && !force) return { ...entry, stale: false };
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      try {
        const data = await loader();
        const next = { data, fetchedAt: Date.now() };
        this.mem.set(key, next);
        fs.writeFileSync(file, JSON.stringify(next));
        return { ...next, stale: false };
      } catch (err) {
        this.log.warn?.(`Could not refresh ${key}: ${err.message}`);
        if (entry) return { ...entry, stale: true, error: err.message };
        throw err;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  // Fetches a prebuilt file and its English translations, and returns the translated data.
  async getJsonSet(file) {
    const [raw, en] = await Promise.all([
      this.getJson(`${JSON_URL}${file}`),
      this.getJson(`${JSON_URL}${file}_en`).catch(() => null),
    ]);
    return applyTranslations(raw, en);
  }

  // Tries the prebuilt files first, then GraphQL. Returns whichever worked; throws if both failed.
  async jsonThenGraphql(jsonLoader, graphqlLoader) {
    try {
      return await jsonLoader();
    } catch (jsonErr) {
      try { return await graphqlLoader(); } catch (gqlErr) {
        throw new Error(`${jsonErr.message}; ${gqlErr.message}`);
      }
    }
  }

  getTasks(mode, opts) {
    const m = jsonMode(mode);
    // tasks5: which items fit a kill step, for the Item uses tab. tasks4: names of flares, weapons and gear for the raid planner. tasks3: quest rewards, trader requirements and hidden unlocks.
    return this.cached(`tasks5-${m}`, TTL.tasks, () => this.jsonThenGraphql(
      () => this.loadJsonTasks(m),
      async () => (await this.graphql(TASKS_QUERY, { mode: apiMode(m) })).tasks.filter(Boolean).map(t => ({
        ...t,
        traderRequirements: normalizeTraderReqs(t.traderRequirements),
        rewards: normalizeRewards(t.finishRewards),
        finishRewards: undefined,
      })),
    ), opts);
  }

  getMaps(mode, opts) {
    const m = jsonMode(mode);
    // maps9: filing cabinets (Dec 31). maps8: what a map asks for to get in (Dec 27). maps7: the game's own extract names (Dec 27). maps6: UN soldiers and Povodyr named (Dec 26). maps5: extract switches fixed (Dec 22); older cached copies hold the shared Customs switch on every extract.
    return this.cached(`maps9-${m}`, TTL.maps, () => this.jsonThenGraphql(
      async () => {
        const [raw, en, items] = await Promise.all([
          this.getJson(`${JSON_URL}${m}/maps`),
          this.getJson(`${JSON_URL}${m}/maps_en`).catch(() => null),
          this.getJson(`${JSON_URL}${m}/items_en`).catch(() => null),
        ]);
        const dict = { ...(items?.data ?? items ?? {}), ...(en?.data ?? en ?? {}) };
        for (const x of Object.values((raw?.data ?? raw)?.maps || {})) for (const e of x?.extracts || []) e.code = e.name;
        const data = applyTranslations(raw, en);
        return tasksMapsFromJson(data?.data ?? data, dict).maps;
      },
      async () => (await this.graphql(MAPS_QUERY, { mode: apiMode(m) })).maps.filter(Boolean).map(x => normalizeMap(x)),
    ), opts);
  }

  async loadJsonTasks(m) {
    const [tasksData, mapsData, traders, itemsEn, hideout] = await Promise.all([
      this.getJsonSet(`${m}/tasks`),
      this.getJsonSet(`${m}/maps`),
      this.getJsonSet(`${m}/traders`),
      this.getJson(`${JSON_URL}${m}/items_en`).catch(() => null),
      this.getJsonSet(`${m}/hideout`).catch(() => null),
    ]);
    return normalizeJsonTasks(tasksData, tasksMapsFromJson(mapsData).byId, traders, itemsEn?.data ?? itemsEn ?? {}, stationNames(hideout));
  }

  // Hideout upgrades and the items each level needs: [{ station, level, items: [{ id, count }] }].
  getHideout(mode, opts) {
    const m = jsonMode(mode);
    return this.cached(`hideout-${m}`, TTL.tasks, () => this.jsonThenGraphql(
      async () => normalizeHideout(await this.getJsonSet(`${m}/hideout`)),
      async () => normalizeHideout(await this.graphql(HIDEOUT_QUERY, { mode: apiMode(m) })),
    ), opts);
  }

  // Every station with each level's items, trader, skill and station needs (lib/hideout.js).
  getHideoutStations(mode, opts) {
    const m = jsonMode(mode);
    return this.cached(`stations-${m}`, TTL.tasks, () => this.jsonThenGraphql(
      async () => {
        const [h, t] = await Promise.all([this.getJsonSet(`${m}/hideout`), this.getJsonSet(`${m}/traders`).catch(() => ({}))]);
        return normalizeStations(h, t?.data ?? t);
      },
      async () => normalizeStations(await this.graphql(STATIONS_QUERY, { mode: apiMode(m) }), {}),
    ), opts);
  }

  // Hideout crafts and trader barters (lib/trades.js), with the traders and their top level.
  getTrades(mode, opts) {
    const m = jsonMode(mode);
    const traderList = t => Object.values(t?.traders || t || {}).filter(x => x?.id).map(x => ({ id: x.id, name: x.name, key: x.normalizedName, max: (x.levels || []).length || 4 }));
    // trades2: copies saved before Jan 2027 lack the quests' names, dogtag levels and quest items.
    return this.cached(`trades2-${m}`, TTL.tasks, () => this.jsonThenGraphql(
      async () => {
        const [c, b, t, st, q, it] = await Promise.all([this.getJsonSet(`${m}/crafts`), this.getJsonSet(`${m}/barters`), this.getJsonSet(`${m}/traders`),
          this.getHideoutStations(m).then(r => r.data).catch(() => []), this.getJsonSet(`${m}/tasks`).catch(() => ({})), this.getItems(m).then(r => r.data.items).catch(() => [])]);
        const traders = traderList(t);
        return { ...linkTradeQuests({ crafts: normalizeCrafts(c, st, q?.questItems), barters: normalizeBarters(b, t), tasks: q?.tasks, items: it, traders }), traders };
      },
      async () => {
        const d = await this.graphql(TRADES_QUERY, { mode: apiMode(m) });
        return { crafts: normalizeCrafts(d.crafts || []), barters: normalizeBarters(d.barters || []), traders: traderList(d.traders || []) };
      },
    ), opts);
  }

  // Guns, attachments and the quest steps that want a gun built (lib/gunsmith.js). Only the prebuilt files have all of it.
  getGuns(mode, opts) {
    const m = jsonMode(mode);
    // guns3: copies saved before the app knew which stocks fold lack it.
    return this.cached(`guns3-${m}`, TTL.tasks, async () => {
      const [items, tasks] = await Promise.all([this.getJsonSet(`${m}/items`), this.getJsonSet(`${m}/tasks`)]);
      return { ...normalizeGuns(items), steps: buildSteps(tasks, items) };
    }, opts);
  }

  // The current PvP season: { id, name, start, end, number } (start and end in ms), with the real start (lib/seasons.js).
  async getSeason(opts) {
    const r = await this.cached('season', TTL.tasks, async () => {
      const d = await this.getJsonSet('pvp-season/season');
      const before = this.mem.get('season')?.data;
      return withRealStart({ id: d?.id ?? null, name: d?.name ?? null, start: d?.start ?? null, end: d?.end ?? null }, before);
    }, opts);
    return r?.data ? { ...r, data: withRealStart(r.data) } : r;
  }

  // The maps list: floors, heights and scale. Maps whose floors in it don't match the app's drawings come
  // from the app's own copy (lib/own-maps.js), after one more try at a newer list.
  async getMapsMeta(opts = {}) {
    // maps-meta2: copies saved before Icebreaker's floors were renamed made its picker show one deck only.
    const load = o => this.cached('maps-meta2', TTL.mapsMeta, async () => {
      const d = await this.getJson(MAPS_META_URL);
      if (!Array.isArray(d)) throw new Error('the maps list came back in a form the app can\'t read');
      return d;
    }, o);
    const wait = !opts.force && Date.now() < this.metaWaitUntil;
    let res;
    if (wait && !this.mem.has('maps-meta2')) res = { data: null, fetchedAt: null, stale: true, error: this.metaError };
    else {
      try { res = await load(opts); } catch (err) {
        this.metaWaitUntil = Date.now() + META_RETRY.failed; this.metaError = err.message;
        res = { data: null, fetchedAt: null, stale: true, error: err.message };
      }
      if (res.data && !res.error && !opts.force && !wait && ownMaps.mismatched(res.data).length) {
        this.metaWaitUntil = Date.now() + META_RETRY.mismatch;
        res = await load({ force: true });
      }
    }
    const { list, own } = ownMaps.fit(res.data);
    return { ...res, data: list, ownFloors: own };
  }

  // Normalized flea data: { items: [...], flea: { minPlayerLevel, enabled, Ti, Tr }, source }
  async getItems(mode, opts) {
    if (mode === 'pvp-season') {
      try {
        const season = await this.cached('items-pvp-season2', TTL.items, () => this.loadSeasonItems(), opts);
        // Before a season's traders are priced, tarkov.dev lists their offers at 0 or 1 rouble. Trader
        // prices don't change between PvP and a season, so those come from the regular PvP file.
        const bad = o => !(o.priceRUB >= 5);
        const euros = (season.data?.flea?.currencies || []).join() === 'EUR';
        if (euros || season.data?.items?.some(i => (i.traderBuy || []).some(bad) || (i.traderSell || []).some(bad))) {
          const reg = await this.getItems('regular', opts).catch(() => null);
          if (euros) season.data = euroFlea(season.data, reg?.data?.items || []);
          if (reg?.data?.items) season.data = { ...season.data, items: fillTraderPrices(season.data.items, reg.data.items) };
        }
        return { ...season, mode: 'pvp-season' };
      } catch (err) {
        const fallback = await this.getItems('regular', opts);
        return { ...fallback, mode: 'regular', fallbackFrom: 'pvp-season', error: `Season prices aren't available yet (${err.message}). Showing regular PvP prices.` };
      }
    }
    const m = apiMode(mode);
    const res = await this.cached(`items-${m}`, TTL.items, () => this.jsonThenGraphql(
      () => this.loadJsonItems(m),
      async () => normalizeGraphqlItems(await this.graphql(ITEMS_QUERY, { mode: m })),
    ), opts);
    return { ...res, mode: m };
  }

  async loadJsonItems(m) {
    const [itemData, traderData] = await Promise.all([this.getJsonSet(`${m}/items`), this.getJsonSet(`${m}/traders`)]);
    const out = normalizeSeasonItems(itemData, traderData);
    out.source = m === 'pvp-season' ? out.source : `json.tarkov.dev (${m === 'pve' ? 'PvE' : 'PvP'})`;
    return out;
  }

  loadSeasonItems() { return this.loadJsonItems('pvp-season'); }
}

// --- normalizing ---------------------------------------------------------

// Are a mode's trader prices only placeholders? Outside a running season tarkov.dev has them at 1/100 of what
// traders charge (Dec 23 2026: every one of 2,500 season offers), so an AK cost ₽229 and crafts looked like
// gold mines. True when most offers that can be compared are under a twentieth of the regular price.
function tradersUnpriced(items, other) {
  const byId = new Map(other.map(i => [i.id, i]));
  let n = 0, tiny = 0;
  for (const i of items) for (const o of i.traderBuy || []) {
    const m = (byId.get(i.id)?.traderBuy || []).find(x => x.trader === o.trader && x.priceRUB >= 500);
    if (!m) continue;
    n++; if (o.priceRUB < m.priceRUB / 20) tiny++;
  }
  return n >= 5 && tiny > n / 2;
}

// How far each trader's placeholder prices are from what they charge: "trader currency" -> middle ratio, where
// enough offers can be compared (Dec 26 2026: 0.0100 for every rouble trader, 0.00095 for Peacekeeper).
function traderScales(items, byId) {
  const all = {};
  for (const i of items) for (const o of i.traderBuy || []) {
    const m = (byId.get(i.id)?.traderBuy || []).find(x => x.trader === o.trader && (x.level ?? null) === (o.level ?? null) && x.priceRUB >= 2000 && (o.currency === 'RUB') === (x.currency === 'RUB'));
    if (m && o.priceRUB > 0) (all[`${o.trader} ${o.currency}`] ||= []).push(o.priceRUB / m.priceRUB);
  }
  return Object.fromEntries(Object.entries(all).filter(([, l]) => l.length >= 20).map(([k, l]) => [k, l.sort((a, b) => a - b)[l.length >> 1]]));
}
const CASH = ['5449016a4bdc2d6f028b456f', '5696686a4bdc2da3298b456a', '569668774bdc2da2298b4568'];

// Trader offers listed at 0 or 1 rouble take the price of the same trader's offer in `other`;
// ones with no match are dropped rather than shown as nearly free. When the whole list is placeholders,
// every offer to buy takes the other list's price, and an offer only this list has is worked out from how far
// that trader's other placeholders are off (approx), where that comes out near the item's own value.
function fillTraderPrices(items, other) {
  const all = tradersUnpriced(items, other);
  const byId = new Map(other.map(i => [i.id, i]));
  const scales = all ? traderScales(items, byId) : {};
  const fix = (list, otherList, every, item) => (list || []).map(o => {
    if (o.priceRUB >= 5 && !every) return o;
    const same = (otherList || []).filter(x => x.trader === o.trader && x.priceRUB >= 5);
    const m = same.find(x => (x.level ?? null) === (o.level ?? null)) || same[0];
    if (m) return { ...o, priceRUB: m.priceRUB, price: m.price, currency: m.currency };
    if (!every) return null;
    if (CASH.includes(item.id)) { // euros and dollars cost about the same at any trader
      const c = (otherList || []).filter(x => x.priceRUB >= 5).sort((a, b) => a.priceRUB - b.priceRUB)[0];
      return c ? { ...o, priceRUB: c.priceRUB, price: c.priceRUB, currency: 'RUB', approx: true } : null;
    }
    const k = scales[`${o.trader} ${o.currency}`];
    const est = k && o.priceRUB >= 5 ? Math.round(o.priceRUB / k) : 0;
    const base = item.basePrice || 0;
    return est && base && est >= base * 0.3 && est <= base * 6 ? { ...o, priceRUB: est, price: est, currency: 'RUB', approx: true } : null;
  }).filter(Boolean);
  return items.map(i => {
    const bad = o => !(o.priceRUB >= 5);
    if (!(all && i.traderBuy?.length) && !(i.traderBuy || []).some(bad) && !(i.traderSell || []).some(bad)) return i;
    const r = byId.get(i.id);
    return { ...i, traderBuy: fix(i.traderBuy, r?.traderBuy, all, i), traderSell: fix(i.traderSell, r?.traderSell, false, i) };
  });
}

// Season 2's flea trades in euros and stays shut until everyone has done Peacekeeper's fuel task, and tarkov.dev
// gives its prices in euros (Dec 26 2026: a PEQ-15 at 205, which is Peacekeeper's own offer, €205, not ₽205).
// Prices become roubles, a trader's own offer isn't a player's, and with hardly any player offers left the flea
// counts as shut, whatever tarkov.dev's "enabled" says.
const FLEA_OPEN_ITEMS = 200;
function euroFlea(data, regular) {
  const mid = l => l.sort((a, b) => a - b)[l.length >> 1];
  const rates = [], ratios = [];
  const byId = new Map(regular.map(i => [i.id, i]));
  for (const i of regular) for (const o of i.traderBuy || []) if (o.currency === 'EUR' && o.price >= 50 && o.priceRUB > 0) rates.push(o.priceRUB / o.price);
  const rate = rates.length ? mid(rates) : byId.get(CASH[2])?.traderBuy?.find(o => o.currency === 'RUB')?.priceRUB || null;
  for (const i of data.items) { const r = byId.get(i.id); if (i.lastLow && r?.lastLow) ratios.push(i.lastLow / r.lastLow); }
  // Should tarkov.dev turn them into roubles itself one day, they're no longer a small part of PvP's prices.
  const inEuros = ratios.length < 20 || mid(ratios) < 0.1;
  const k = inEuros ? rate : 1;
  let players = 0;
  const items = data.items.map(i => {
    if (!i.lastLow && !i.avg24h) return i;
    const cost = k ? (byId.get(i.id)?.traderBuy || []).map(o => o.priceRUB / k) : [];
    const own = i.lastLow > 0 && cost.some(c => Math.abs(c - i.lastLow) <= Math.max(1, i.lastLow * 0.02));
    if (own || !k) return { ...i, lastLow: null, avg24h: null, low24h: null };
    players++;
    const rub = v => (v ? Math.round(v * k) : v);
    return { ...i, lastLow: rub(i.lastLow), avg24h: rub(i.avg24h), low24h: rub(i.low24h) };
  });
  const shut = players < FLEA_OPEN_ITEMS;
  return { ...data, items: shut ? items.map(i => (i.lastLow || i.avg24h ? { ...i, lastLow: null, avg24h: null, low24h: null } : i)) : items,
    flea: { ...data.flea, enabled: !shut && data.flea.enabled, shut, euroRate: rate ? Math.round(rate) : null } };
}

// The quest that unlocks a trader's offer, when there is one.
const questOf = q => { const id = typeof q === 'string' ? q : q?.id; return id ? { quest: id } : {}; };

function isFlea(vendor) { return vendor?.normalizedName === 'flea-market'; }

function normalizeGraphqlItems(data) {
  const flea = data.fleaMarket || {};
  const items = (data.items || []).filter(Boolean).map(it => ({
    id: it.id,
    name: it.name,
    shortName: it.shortName,
    normalizedName: it.normalizedName,
    basePrice: it.basePrice || 0,
    slots: Math.max(1, (it.width || 1) * (it.height || 1)),
    noFlea: (it.types || []).includes('noFlea'),
    avg24h: it.avg24hPrice || null,
    lastLow: it.lastLowPrice || null,
    low24h: it.low24hPrice || null,
    change48hPct: it.changeLast48hPercent ?? null,
    offers: it.lastOfferCount ?? null,
    icon: it.iconLink || null,
    grid: it.gridImageLink || null,
    w: it.width || 1,
    h: it.height || 1,
    types: Array.isArray(it.types) ? it.types : [],
    wiki: it.wikiLink || null,
    traderSell: (it.sellFor || []).filter(p => !isFlea(p.vendor)).map(p => ({
      trader: p.vendor.name, priceRUB: p.priceRUB, price: p.price, currency: p.currency,
    })),
    traderBuy: (it.buyFor || []).filter(p => !isFlea(p.vendor)).map(p => ({
      trader: p.vendor.name, priceRUB: p.priceRUB, price: p.price, currency: p.currency, level: p.vendor.minTraderLevel ?? null, ...questOf(p.vendor.taskUnlock),
    })),
    ...(ammoFromProps(it.properties) ? { ammo: ammoFromProps(it.properties) } : {}),
    ...(consumableKind(it) ? { kind: consumableKind(it) } : {}),
  }));
  return {
    items,
    flea: {
      minPlayerLevel: flea.minPlayerLevel ?? 15,
      enabled: flea.enabled ?? true,
      Ti: flea.sellOfferFeeRate ?? 0.03,
      Tr: flea.sellRequirementFeeRate ?? 0.03,
    },
    source: 'api.tarkov.dev (GraphQL)',
  };
}

function normalizeSeasonItems(itemData, traderData) {
  const flea = itemData.fleaMarket || {};
  const tradersById = traderData?.traders || traderData || {};
  const traderName = id => tradersById[id]?.name || id;
  const rawItems = Array.isArray(itemData.items) ? itemData.items : Object.values(itemData.items || {});
  const items = rawItems.filter(Boolean).map(it => ({
    id: it.id,
    name: it.name,
    shortName: it.shortName,
    normalizedName: it.normalizedName,
    basePrice: it.basePrice || 0,
    slots: Math.max(1, (it.width || 1) * (it.height || 1)),
    noFlea: (it.types || []).includes('noFlea'),
    avg24h: it.avg24hPrice || null,
    lastLow: it.lastLowPrice || null,
    low24h: it.low24hPrice || null,
    change48hPct: it.changeLast48hPercent ?? null,
    offers: it.lastOfferCount ?? null,
    icon: it.iconLink || null,
    grid: it.gridImageLink || null,
    w: it.width || 1,
    h: it.height || 1,
    types: Array.isArray(it.types) ? it.types : [],
    wiki: it.wikiLink || null,
    traderSell: (it.sellToTrader || []).map(o => ({ trader: traderName(o.trader), priceRUB: o.priceRUB, price: o.price, currency: o.currency })),
    traderBuy: (it.buyFromTrader || []).map(o => ({ trader: traderName(o.trader), priceRUB: o.priceRUB, price: o.price, currency: o.currency, level: o.minTraderLevel ?? null, ...(o.buyLimit > 0 ? { limit: o.buyLimit } : {}), ...questOf(o.taskUnlock) })),
    ...(it.minLevelForFlea > 0 ? { fleaLevel: it.minLevelForFlea } : {}),
    ...(ammoFromProps(it.properties) ? { ammo: ammoFromProps(it.properties) } : {}),
    ...(consumableKind(it) ? { kind: consumableKind(it) } : {}),
  }));
  return {
    items,
    flea: {
      minPlayerLevel: flea.minPlayerLevel ?? 15,
      enabled: flea.enabled ?? true,
      Ti: flea.sellOfferFeeRate ?? 0.03,
      Tr: flea.sellRequirementFeeRate ?? 0.03,
      ...(flea.allowedCurrencies?.length ? { currencies: flea.allowedCurrencies } : {}),
    },
    source: 'json.tarkov.dev (PvP season)',
  };
}

// tarkov.dev's prebuilt files hold translation keys at the JSON paths listed in
// `translations`; the `_en` file maps each key to text. Supports $.a.b, .*, [*] and ['key'].
function applyTranslations(response, langFile) {
  const data = response?.data ?? response;
  const dict = langFile?.data ?? langFile ?? {};
  const paths = response?.translations || [];
  for (const p of paths) {
    const steps = parsePath(p);
    if (!steps) continue;
    // tarkov.dev's paths start at the whole response ($.data...); older files started at the data itself.
    const root = steps[0] === 'data' && response?.data ? response : data;
    walk(root, steps, 0, (parent, key) => {
      const v = parent[key];
      if (typeof v === 'string' && dict[v] != null) parent[key] = dict[v];
      else if (Array.isArray(v)) parent[key] = v.map(s => (typeof s === 'string' && dict[s] != null ? dict[s] : s));
    });
  }
  return data;
}

function parsePath(p) {
  if (typeof p !== 'string' || !p.startsWith('$')) return null;
  const steps = [];
  const re = /\.(\*|[A-Za-z0-9_\-]+)|\[\*\]|\['([^']+)'\]|\[(\d+)\]/y;
  re.lastIndex = 1;
  while (re.lastIndex < p.length) {
    const m = re.exec(p);
    if (!m) return null; // unsupported syntax: skip this path
    steps.push(m[1] ?? m[2] ?? (m[3] !== undefined ? Number(m[3]) : '*'));
  }
  return steps;
}

function walk(node, steps, i, visit) {
  if (node == null || typeof node !== 'object') return;
  const step = steps[i];
  const keys = step === '*' ? Object.keys(node) : [step];
  for (const k of keys) {
    if (!(k in node)) continue;
    if (i === steps.length - 1) visit(node, k);
    else walk(node[k], steps, i + 1, visit);
  }
}

module.exports = { extractSwitches,
  normalizeHideout,
  TarkovDev, apiMode, jsonMode, fillTraderPrices, tradersUnpriced, euroFlea, normalizeGraphqlItems, normalizeJsonTasks, normalizeRewards, normalizeTraderReqs, tasksMapsFromJson, normalizeMap, normalizeSeasonItems, applyTranslations, parsePath,
  TASKS_QUERY, MAPS_QUERY, ITEMS_QUERY, STATIONS_QUERY, TRADES_QUERY,
};
