'use strict';
// Data from tarkov.dev: the documented GraphQL API for quests, maps and PvP/PvE prices,
// and tarkov.dev's own prebuilt files for PvP season prices (the GraphQL API has no season mode).
const fs = require('fs');
const path = require('path');

const GRAPHQL_URL = 'https://api.tarkov.dev/graphql';
const JSON_URL = 'https://json.tarkov.dev/';
const MAPS_META_URL = 'https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json';

const HOUR = 3600e3;
const TTL = { tasks: 6 * HOUR, maps: 12 * HOUR, mapsMeta: 24 * HOUR, items: 10 * 60e3 };

const ZONE = 'zones { id map { id normalizedName } position { x y z } }';

const TASKS_QUERY = `query Tasks($mode: GameMode) {
  tasks(gameMode: $mode, lang: en) {
    id name normalizedName wikiLink minPlayerLevel experience kappaRequired lightkeeperRequired factionName
    startMessageId successMessageId failMessageId
    trader { id name normalizedName }
    map { id name normalizedName }
    taskRequirements { task { id } status }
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
  }
}`;

const ITEMS_QUERY = `query Items($mode: GameMode) {
  items(gameMode: $mode, lang: en) {
    id name shortName normalizedName basePrice width height types
    avg24hPrice lastLowPrice low24hPrice changeLast48hPercent lastOfferCount
    iconLink wikiLink
    sellFor { price priceRUB currency vendor { name normalizedName } }
    buyFor { price priceRUB currency vendor { name normalizedName ... on TraderOffer { minTraderLevel } } }
  }
  fleaMarket(gameMode: $mode) { minPlayerLevel enabled sellOfferFeeRate sellRequirementFeeRate }
}`;

// Quests and maps exist only as regular and pve in the API; a PvP season uses the regular quests.
function apiMode(mode) { return mode === 'pve' ? 'pve' : 'regular'; }

class TarkovDev {
  constructor({ cacheDir, fetchImpl = globalThis.fetch, log = console } = {}) {
    this.cacheDir = cacheDir;
    this.fetch = fetchImpl;
    this.log = log;
    this.mem = new Map();
    this.inflight = new Map();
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

  getTasks(mode, opts) {
    const m = apiMode(mode);
    return this.cached(`tasks-${m}`, TTL.tasks, async () => (await this.graphql(TASKS_QUERY, { mode: m })).tasks.filter(Boolean), opts);
  }

  getMaps(mode, opts) {
    const m = apiMode(mode);
    return this.cached(`maps-${m}`, TTL.maps, async () => (await this.graphql(MAPS_QUERY, { mode: m })).maps.filter(Boolean), opts);
  }

  getMapsMeta(opts) {
    return this.cached('maps-meta', TTL.mapsMeta, () => this.getJson(MAPS_META_URL), opts);
  }

  // Normalized flea data: { items: [...], flea: { minPlayerLevel, enabled, Ti, Tr }, source }
  async getItems(mode, opts) {
    if (mode === 'pvp-season') {
      try {
        return { ...(await this.cached('items-pvp-season', TTL.items, () => this.loadSeasonItems(), opts)), mode: 'pvp-season' };
      } catch (err) {
        const fallback = await this.getItems('regular', opts);
        return { ...fallback, mode: 'regular', fallbackFrom: 'pvp-season', error: `Season prices aren't available yet (${err.message}). Showing regular PvP prices.` };
      }
    }
    const m = apiMode(mode);
    const res = await this.cached(`items-${m}`, TTL.items, async () => {
      const data = await this.graphql(ITEMS_QUERY, { mode: m });
      return normalizeGraphqlItems(data);
    }, opts);
    return { ...res, mode: m };
  }

  async loadSeasonItems() {
    const [items, itemsEn, traders, tradersEn] = await Promise.all([
      this.getJson(`${JSON_URL}pvp-season/items`),
      this.getJson(`${JSON_URL}pvp-season/items_en`).catch(() => null),
      this.getJson(`${JSON_URL}pvp-season/traders`),
      this.getJson(`${JSON_URL}pvp-season/traders_en`).catch(() => null),
    ]);
    const itemData = applyTranslations(items, itemsEn);
    const traderData = applyTranslations(traders, tradersEn);
    return normalizeSeasonItems(itemData, traderData);
  }
}

// --- normalizing ---------------------------------------------------------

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
    wiki: it.wikiLink || null,
    traderSell: (it.sellFor || []).filter(p => !isFlea(p.vendor)).map(p => ({
      trader: p.vendor.name, priceRUB: p.priceRUB, price: p.price, currency: p.currency,
    })),
    traderBuy: (it.buyFor || []).filter(p => !isFlea(p.vendor)).map(p => ({
      trader: p.vendor.name, priceRUB: p.priceRUB, price: p.price, currency: p.currency, level: p.vendor.minTraderLevel ?? null,
    })),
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
    wiki: it.wikiLink || null,
    traderSell: (it.sellToTrader || []).map(o => ({ trader: traderName(o.trader), priceRUB: o.priceRUB, price: o.price, currency: o.currency })),
    traderBuy: (it.buyFromTrader || []).map(o => ({ trader: traderName(o.trader), priceRUB: o.priceRUB, price: o.price, currency: o.currency, level: o.minTraderLevel ?? null })),
  }));
  return {
    items,
    flea: {
      minPlayerLevel: flea.minPlayerLevel ?? 15,
      enabled: flea.enabled ?? true,
      Ti: flea.sellOfferFeeRate ?? 0.03,
      Tr: flea.sellRequirementFeeRate ?? 0.03,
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

module.exports = {
  TarkovDev, apiMode, normalizeGraphqlItems, normalizeSeasonItems, applyTranslations, parsePath,
  TASKS_QUERY, MAPS_QUERY, ITEMS_QUERY,
};
