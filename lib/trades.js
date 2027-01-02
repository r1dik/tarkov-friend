'use strict';
// Hideout crafts and trader barters, and what each one earns at today's prices for one character.

const { analyzeItem, fleaFee, canBuy } = require('./flea');
const { questsMissing } = require('./tradequests');

const idOf = x => (typeof x === 'string' ? x : x?.id || null);

// One input or output: { id, count, tool }. Takes the prebuilt files' { item, count, attributes }
// and GraphQL's { item: { id }, count, attributes: [{ type/name, value }] }. minLevel: the lowest level a dogtag may have.
// Ref's prices come as fractions of a GP coin (155.1 for a graphics card); the game takes whole coins, rounded up.
const GP_COIN = '5d235b4d86f7742e017bc88a';
function part(r) {
  const id = idOf(r?.item);
  if (!id) return null;
  const attrs = r.attributes;
  const tool = Array.isArray(attrs) ? attrs.some(a => (a.type || a.name) === 'tool' && a.value !== 'false') : !!attrs?.tool;
  const minLevel = Number(Array.isArray(attrs) ? attrs.find(a => (a.type || a.name) === 'minLevel')?.value : attrs?.minLevel) || 0;
  const count = Number(r.count) || 1;
  return { id, count: id === GP_COIN ? Math.ceil(count - 1e-6) : count, tool, ...(minLevel > 1 ? { minLevel } : {}) };
}
const parts = list => (list || []).map(part).filter(Boolean);
const output = r => part(r.productItem || r.offeredItem || r.rewardItems?.[0] || r.rewardItem);

// questItems: quest items by id, with their names (some crafts use one up, or need one as a tool).
function normalizeCrafts(raw, stations = [], questItems = {}) {
  const list = Array.isArray(raw) ? raw : raw?.crafts || Object.values(raw || {});
  const nameOf = id => stations.find(s => s.id === id)?.name || id;
  return list.filter(Boolean).map(c => {
    const stationId = idOf(c.station);
    return {
      id: c.id, kind: 'craft', stationId, station: c.station?.name || nameOf(stationId), level: Number(c.level) || 1,
      seconds: Number(c.duration) || 0, inputs: parts(c.requiredItems), out: output(c),
      taskId: idOf(c.taskUnlock), taskName: c.taskUnlock?.name || null,
      ...(c.gameEditions?.length ? { editions: c.gameEditions } : {}),
      ...(c.requiredQuestItems?.length ? { questItems: c.requiredQuestItems.map(r => { const q = questItems[idOf(r.item)]; return { id: idOf(r.item), name: q?.name || 'a quest item', icon: q?.iconLink || null, count: Number(r.count) || 1, tool: !r.consumed }; }) } : {}),
    };
  }).filter(c => c.out && c.stationId);
}

function normalizeBarters(raw, traders = {}) {
  const list = Array.isArray(raw) ? raw : raw?.barters || Object.values(raw || {});
  const byId = traders?.traders || traders;
  return list.filter(Boolean).map(b => {
    const traderId = idOf(b.trader);
    return {
      id: b.id, kind: 'barter', traderId, trader: b.trader?.name || byId?.[traderId]?.name || traderId,
      level: Number(b.minTraderLevel ?? b.level) || 1, inputs: parts(b.requiredItems), out: output(b),
      taskId: idOf(b.taskUnlock), taskName: b.taskUnlock?.name || null, buyLimit: b.buyLimit ?? null,
    };
  }).filter(b => b.out && b.traderId);
}

// What one of an item sells for (best trader, or the flea after the fee once it's open), and what it
// costs to buy (the flea once open, or a trader at a loyalty level he has; levels: trader name -> level).
// Something only sold at a level or after a quest he hasn't reached is priced there, and marked (buyLocked).
function pricer(items, flea, profile, levels = {}, done = null) {
  const byId = new Map(items.map(i => [i.id, i]));
  const memo = new Map();
  return id => {
    if (memo.has(id)) return memo.get(id);
    const it = byId.get(id);
    let p = { id, name: id, shortName: null, icon: null, sell: null, sellTo: null, buy: null, buyAt: null, buyLocked: null, thin: false };
    if (it) {
      const a = analyzeItem(it, flea, profile);
      const fleaOpen = !a.fleaLocked && a.fleaNet != null && !it.noFlea;
      const trader = a.bestTrader?.priceRUB || 0;
      // Selling, take the lower of the lowest offer and the 24 h average: one cheap or one silly listing
      // shouldn't make a trade look better than it is.
      const sellAt = Math.min(...[it.lastLow, it.avg24h].filter(v => v > 0));
      const fleaNet = fleaOpen && Number.isFinite(sellAt)
        ? sellAt - fleaFee(it.basePrice, sellAt, { Ti: flea.Ti, Tr: flea.Tr, intelCenter: profile.intelCenter ?? 0, hideoutManagement: profile.hideoutManagement ?? 0 }) : 0;
      const sell = Math.max(trader, fleaNet) || null;
      const buys = [];
      if (fleaOpen && a.fleaPrice) buys.push([a.fleaPrice, 'Flea']);
      const locked = [];
      for (const o of it.traderBuy || []) {
        if (!(o.priceRUB > 0)) continue;
        if (canBuy(o, levels, done)) buys.push([o.priceRUB, o.trader]);
        else locked.push([o.priceRUB, o.trader, (o.level || 1) > (levels[o.trader] || 1) ? `${o.trader} ${o.level}` : `a quest for ${o.trader}`]);
      }
      if (!buys.length) buys.push(...locked);
      buys.sort((x, y) => x[0] - y[0]);
      p = { id, name: it.name, shortName: it.shortName, icon: it.icon || null, sell, sellTo: sell ? (fleaNet > trader ? 'Flea' : a.bestTrader.trader) : null,
        buy: buys[0]?.[0] ?? null, buyAt: buys[0]?.[1] ?? null, buyLocked: buys[0]?.[2] ?? null,
        // Few flea offers: the price may not hold when you go to sell.
        thin: fleaOpen && fleaNet >= trader && it.offers != null && it.offers < 10 };
    }
    memo.set(id, p);
    return p;
  };
}

// Every craft and barter with its cost, value and profit, and whether this character can do it now.
// built: station id -> level. traderLevels: trader id -> level (unset counts as 1, where every season starts).
// buyLevels: the same by trader name, for what inputs cost. done: task ids finished; taken: those and the active ones.
function tradeTable({ crafts = [], barters = [], items = [], flea = {}, profile = {}, built = {}, traderLevels = {}, buyLevels = {}, done = new Set(), taken = done }) {
  const price = pricer(items, flea, profile, buyLevels, done);
  const trades = [];
  const seen = new Map();
  for (const t of [...crafts, ...barters]) {
    // tarkov.dev sometimes lists the same trade twice: once per side's own quest (either opens it), or once more for
    // owners of one game edition.
    const sig = [t.kind, t.stationId || t.traderId, t.level, t.out.id, t.out.count, ...t.inputs.map(i => `${i.id}x${i.count}`).sort()].join('|');
    const first = seen.get(sig);
    if (!first) { const row = { ...t }; seen.set(sig, row); trades.push(row); continue; }
    if (t.editions) continue;
    if (first.editions) { Object.assign(first, t, { editions: undefined }); continue; }
    if (first.quests && t.quests) first.quests = first.quests.length && t.quests.length ? [...first.quests, ...t.quests.filter(q => !first.quests.some(x => x.id === q.id))] : [];
  }
  // Items that share a short name (the three ornaments) go by their full one.
  const short = new Map();
  for (const t of trades) for (const i of t.inputs) { const p = price(i.id); if (p.shortName) short.set(p.shortName, (short.get(p.shortName) || new Set()).add(i.id)); }
  const label = p => (p.shortName && !(short.get(p.shortName)?.size > 1) ? p.shortName : p.name);
  const rows = [];
  for (const t of trades) {
    // An input that is also the result is one that's partly used up (a repair kit, a CALOK-B): the craft fills it up again.
    const refill = !t.questItems && t.inputs.some(i => !i.tool && i.id === t.out.id);
    const ins = t.inputs.map(i => ({ ...i, ...price(i.id), id: i.id, count: i.count, tool: i.tool, used: refill && !i.tool && i.id === t.out.id }));
    const consumed = ins.filter(i => !i.tool && !i.used);
    const unpriced = [...new Set(consumed.filter(i => i.buy == null).map(label))];
    const cost = consumed.reduce((s, i) => s + (i.buy || 0) * i.count, 0);
    const o = price(t.out.id);
    const value = o.sell != null ? o.sell * t.out.count : null;
    const buyOut = o.buy != null && !o.buyLocked ? o.buy * t.out.count : null;
    // What the used one was worth isn't known, so a refill has no profit, only what it saves next to a new one.
    const profit = value != null && !unpriced.length && !refill ? value - cost : null;
    const why = [];
    if (t.kind === 'craft' && (built[t.stationId] || 0) < t.level) why.push(`${t.station} ${t.level}`);
    if (t.kind === 'barter' && (traderLevels[t.traderId] || 1) < t.level) why.push(`${t.trader} ${t.level}`);
    const wait = questsMissing(t, done, taken);
    if (wait.length) why.push([...new Set(wait.map(q => (q.name ? `quest ${q.name}${q.start ? ' taken' : ''}` : 'a quest')))].join(' or ') + (t.questNote ? ` (${t.questNote})` : ''));
    if (t.editions) why.push('a special game edition');
    rows.push({
      id: t.id, kind: t.kind, where: t.kind === 'craft' ? t.station : t.trader, whereId: t.kind === 'craft' ? t.stationId : t.traderId,
      level: t.level, seconds: t.seconds || null, buyLimit: t.buyLimit ?? null,
      out: { ...o, count: t.out.count },
      inputs: [...ins.map(i => ({ id: i.id, name: i.name, shortName: i.shortName, label: label(i), icon: i.icon, count: i.count, tool: i.tool, buy: i.used ? null : i.buy, buyAt: i.buyAt, buyLocked: i.tool || i.used ? null : i.buyLocked, ...(i.minLevel ? { minLevel: i.minLevel } : {}), ...(i.used ? { used: true } : {}) })),
        ...(t.questItems || []).map(i => ({ id: i.id, name: i.name, shortName: null, label: i.name, icon: i.icon, count: i.count, tool: i.tool, quest: true, buy: null, buyAt: null, buyLocked: null }))],
      cost, value, profit, unpriced, ...(refill ? { refill: true } : {}), ...(t.maybeQuest ? { maybeQuest: t.maybeQuest } : {}),
      perHour: profit != null && t.seconds ? Math.round(profit / (t.seconds / 3600)) : null,
      // What a barter saves next to buying the item outright (a refill: next to a new one).
      saves: (t.kind === 'barter' || refill) && buyOut != null && !unpriced.length ? buyOut - cost : null,
      available: !why.length, needs: why,
    });
  }
  return rows;
}

module.exports = { normalizeCrafts, normalizeBarters, tradeTable, pricer };
