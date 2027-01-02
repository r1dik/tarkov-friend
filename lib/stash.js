'use strict';
// Stash value from a picture. The picture is read in the app window (stash.js); this side
// gives it the item list, the item pictures (cached from tarkov.dev), and the prices.
const fs = require('fs');
const path = require('path');
const { analyzeItem } = require('./flea');

const ICON_PREFIX = 'https://assets.tarkov.dev/';
const ID_RE = /^[0-9a-f]{24}$/i;
const ROUBLES = '5449016a4bdc2d6f028b456f';
const DOLLARS = '5696686a4bdc2da3298b456a';
const EUROS = '569668774bdc2da2298b4568';
const MONEY = new Set([ROUBLES, DOLLARS, EUROS]);

// What the picture reader needs to know about every item: its size in cells and its picture.
function catalog(items) {
  return items.filter(it => it.grid && ID_RE.test(it.id)).map(it => ({
    id: it.id, name: it.name, shortName: it.shortName, w: it.w || 1, h: it.h || 1,
    stack: MONEY.has(it.id) || (it.types || []).includes('ammo'),
    // For telling versions of one item apart (two Weapon cases, one of them never for sale).
    noFlea: !!it.noFlea, worth: Math.max(it.avg24h || 0, ...(it.traderSell || []).map(o => o.priceRUB || 0)),
  }));
}

const CLOSE = 0.9; // a trader this near the flea is worth naming

// Price for one of each item, at the better of the flea (after the fee) and the best trader,
// for this character's level and hideout. Also, where there is one:
//   also  traders paying exactly as much as the best one
//   next  the best trader, when the flea pays only a little more (a trader pays at once)
//   later a buyer that pays more but is closed to this character for now, and until when
//   kit   what a trader pays for the gun or armor with its standard parts in (its own price is for it bare)
function value(items, flea, profile, picks) {
  const byId = new Map(items.map(it => [it.id, it]));
  let byName = null;
  const kitOf = it => (byName ||= new Map(items.filter(x => (x.types || []).includes('preset')).map(x => [x.name, x]))).get(`${it.name} Default`);
  return picks.map(({ id, count }) => {
    const it = byId.get(id);
    const n = Math.max(1, Math.min(1e7, Math.round(Number(count) || 1)));
    if (!it) return { id, count: n, each: 0, total: 0, sellTo: 'none', reason: 'Unknown item.' };
    let each, sellTo, trader = null, reason;
    const extra = {};
    if (id === ROUBLES) { each = 1; sellTo = 'keep'; reason = 'Roubles.'; }
    else if (MONEY.has(id)) {
      const buy = (it.traderBuy || []).reduce((m, o) => (!m || o.priceRUB < m.priceRUB ? o : m), null);
      each = buy?.priceRUB || it.basePrice || 0; sellTo = 'keep'; reason = buy ? `Worth what ${buy.trader} charges for it.` : 'Base price.';
    } else {
      const a = analyzeItem(it, flea, profile);
      const fleaOk = a.fleaNet != null && !a.fleaLocked;
      const traderPrice = a.bestTrader?.priceRUB || 0;
      if (fleaOk && a.fleaNet >= traderPrice) { each = a.fleaNet; sellTo = 'flea'; reason = a.oddLow ? 'Flea 24 h average, after the fee. The only offers up now ask far more.' : 'Flea, after the fee.'; }
      else if (traderPrice) { each = traderPrice; sellTo = 'trader'; trader = a.bestTrader.trader; reason = a.fleaLocked && a.fleaNet > traderPrice ? `Flea pays more once it unlocks at level ${flea.minPlayerLevel}.` : ''; }
      else { each = 0; sellTo = 'none'; reason = a.verdict.reason; }
      if (sellTo === 'trader') {
        const same = a.traders.filter(o => o.trader !== trader && o.priceRUB === traderPrice).map(o => o.trader);
        if (same.length) extra.also = same;
      }
      if (sellTo === 'flea' && traderPrice >= each * CLOSE) extra.next = { who: a.bestTrader.trader, each: traderPrice };
      const later = [...(a.fleaLocked && a.fleaNet > each ? [{ who: 'flea', each: a.fleaNet, level: flea.minPlayerLevel }] : []), ...(a.lockedTrader && a.lockedTrader.priceRUB > each ? [{ who: a.lockedTrader.trader, each: a.lockedTrader.priceRUB }] : [])].sort((x, y) => y.each - x.each)[0];
      if (later) extra.later = { ...later, each: Math.round(later.each) };
      if (sellTo === 'trader') {
        const gun = (it.types || []).includes('gun'), k = kitOf(it);
        const kit = k ? analyzeItem(k, flea, profile).bestTrader?.priceRUB || 0 : 0;
        if (gun || kit > each) extra.kit = { what: gun ? 'gun' : (it.types || []).includes('armor') ? 'armor' : 'other', each: kit > each ? Math.round(kit) : null };
      }
    }
    return { id, name: it.name, shortName: it.shortName, count: n, each: Math.round(each), total: Math.round(each * n), sellTo, trader, reason, ...extra };
  });
}

// Item pictures are fetched once from tarkov.dev and kept on disk.
class IconCache {
  constructor(dir, fetchImpl = globalThis.fetch) { this.dir = dir; this.fetch = fetchImpl; this.inflight = new Map(); }
  file(id) { return path.join(this.dir, `${id}.webp`); }
  async get(id, url) {
    if (!ID_RE.test(id) || typeof url !== 'string' || !url.startsWith(ICON_PREFIX)) throw new Error('bad item');
    const f = this.file(id);
    try { return fs.readFileSync(f); } catch { /* not yet */ }
    if (this.inflight.has(id)) return this.inflight.get(id);
    const job = (async () => {
      const res = await this.fetch(url);
      if (!res.ok) throw new Error(`picture answered ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(f + '.tmp', buf);
      fs.renameSync(f + '.tmp', f);
      return buf;
    })().finally(() => this.inflight.delete(id));
    this.inflight.set(id, job);
    return job;
  }
}

// Small fingerprints of each item picture, worked out in the app window and kept here
// so the next picture is read without fetching every item again.
class Signatures {
  constructor(file) { this.file = file; this.data = null; }
  load() {
    if (!this.data) { try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; } }
    return this.data;
  }
  add(version, sigs) {
    const all = this.load();
    if (all.version !== version) { this.data = { version }; }
    let added = 0;
    for (const [id, sig] of Object.entries(sigs || {})) {
      if (!ID_RE.test(id) || typeof sig !== 'string' || sig.length > 6000 || !/^[A-Za-z0-9+/=]+$/.test(sig)) continue;
      this.data[id] = sig; added++;
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data));
    return added;
  }
}

module.exports = { catalog, value, IconCache, Signatures, ICON_PREFIX, MONEY };
