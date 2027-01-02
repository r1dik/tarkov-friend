'use strict';
// The ammo chart: every round of one caliber with its damage, penetration and price.

const { analyzeItem, canBuy } = require('./flea');

// tarkov.dev's caliber ids, as players say them. Anything not listed is tidied up from the id.
const CALIBERS = {
  Caliber556x45NATO: '5.56x45 NATO', Caliber545x39: '5.45x39', Caliber762x39: '7.62x39', Caliber762x51: '7.62x51 NATO',
  Caliber762x54R: '7.62x54R', Caliber762x35: '.300 Blackout', Caliber366TKM: '.366 TKM', Caliber9x39: '9x39',
  Caliber9x19PARA: '9x19 Parabellum', Caliber9x18PM: '9x18 Makarov', Caliber9x21: '9x21 Gyurza', Caliber762x25TT: '7.62x25 Tokarev',
  Caliber46x30: '4.6x30 HK', Caliber57x28: '5.7x28 FN', Caliber1143x23ACP: '.45 ACP', Caliber9x33R: '.357 Magnum',
  Caliber127x55: '12.7x55', Caliber127x33: '.50 AE', Caliber86x70: '.338 Lapua Magnum', Caliber68x51: '6.8x51',
  Caliber127x99: '.50 BMG', Caliber127x108: '12.7x108', Caliber12g: '12 gauge', Caliber20g: '20 gauge', Caliber23x75: '23x75 (KS-23)',
  Caliber40x46: '40x46 grenade', Caliber40mmRU: '40 mm VOG', Caliber30x29: '30x29 grenade', Caliber26x75: '26x75 flare',
  Caliber58x42: '5.8x42', Caliber20x1mm: '20x1 mm (Blicky)', Caliber93x64: '9.3x64', Caliber725: '7.25 mm',
};

function caliberName(id) {
  if (!id) return 'Other';
  if (CALIBERS[id]) return CALIBERS[id];
  return String(id).replace(/^Caliber/, '').replace(/^(\d)(\d{2})x/, '$1.$2x');
}

// The ammo properties the chart uses, or null for anything that isn't a round you shoot at armor
// (grenades, flares and the like have no penetration).
function ammoFromProps(p) {
  const kind = p?.propertiesType || p?.__typename;
  if (!p || (kind && kind !== 'ItemPropertiesAmmo') || !p.caliber) return null;
  if (!(Number(p.penetrationPower) > 0) && !(Number(p.damage) > 0)) return null;
  return {
    caliber: p.caliber,
    damage: Number(p.damage) || 0,
    projectiles: Number(p.projectileCount) || 1,
    pen: Number(p.penetrationPower) || 0,
    armorDamage: Number(p.armorDamage) || 0,
    frag: Number(p.fragmentationChance) || 0,
    speed: Number(p.initialSpeed) || null,
    tracer: !!p.tracer,
    ammoType: p.ammoType || null,
  };
}

// A rough guide to which armor classes a round gets through: penetration against 10 × the class.
// 'good' at or above it, 'some' within 6 points below, 'poor' further down.
function classRatings(pen) {
  return [1, 2, 3, 4, 5, 6].map(c => (pen >= c * 10 ? 'good' : pen >= c * 10 - 6 ? 'some' : 'poor'));
}
function bestClass(pen) { return Math.max(0, Math.min(6, Math.floor(pen / 10))); }

// Where to buy one round most cheaply for this character: the flea once it's open, or a trader at a
// loyalty level he has (traderLevels: trader name -> level; unset counts as 1), once the quest that unlocks
// the offer is done (done: a set of quest ids; left out, quest offers count as open). `later` is the cheapest
// offer he can't use yet.
function cheapest(item, flea, profile, traderLevels = {}, done = null) {
  const a = analyzeItem(item, flea, profile);
  const options = [];
  if (a.fleaPrice && !item.noFlea && flea.enabled !== false && !a.fleaLocked) options.push({ price: a.fleaPrice, where: 'Flea', ok: true });
  for (const o of item.traderBuy || []) if (o.priceRUB > 0) options.push({ price: o.priceRUB, where: o.trader, level: o.level ?? null, quest: o.quest || null, ok: canBuy(o, traderLevels, done) });
  options.sort((x, y) => x.price - y.price);
  const strip = o => (o ? { price: o.price, where: o.where, level: o.level ?? null, ...(o.quest && done && !done.has(o.quest) ? { quest: true } : {}) } : null);
  const buy = options.find(o => o.ok);
  const later = buy ? null : options[0];
  return { buy: strip(buy), later: strip(later), fleaPrice: a.fleaPrice || null, fleaLocked: a.fleaLocked, noFlea: !!item.noFlea };
}

function ammoTable(items, flea, profile = {}, traderLevels = {}, done = null) {
  const rows = [];
  for (const it of items || []) {
    if (!it.ammo) continue;
    const c = cheapest(it, flea || {}, profile, traderLevels, done);
    rows.push({
      id: it.id, name: it.name, shortName: it.shortName, icon: it.icon || null, wiki: it.wiki || null,
      caliber: it.ammo.caliber, ...it.ammo, classes: classRatings(it.ammo.pen), beats: bestClass(it.ammo.pen), ...c,
    });
  }
  const counts = {};
  for (const r of rows) counts[r.caliber] = (counts[r.caliber] || 0) + 1;
  const calibers = Object.entries(counts).map(([id, count]) => ({ id, name: caliberName(id), count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return { calibers, rows };
}

module.exports = { ammoFromProps, ammoTable, caliberName, classRatings, bestClass };
