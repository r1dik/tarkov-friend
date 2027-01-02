'use strict';
// Every craft and barter the app shows, for each game mode, against tarkov.dev's own files read a second time here:
// inputs, counts, tools, dogtag levels, quest items, result, place, level, time, limit, and the cost, value and saving
// worked out again. Also lists quests the app adds or isn't sure of. Needs internet, no browser:
//   node tools/trades-check.js        (or the trace workflow: capture=test, maps=tools/trades-check.js)
const os = require('os'), path = require('path'), fs = require('fs');
const { TarkovDev } = require('../lib/tarkovdev');
const { analyzeItem, fleaFee } = require('../lib/flea');
const { tradeTable } = require('../lib/trades');
const J = u => fetch(`https://json.tarkov.dev/${u}`).then(r => { if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); }).then(r => r.data ?? r);
const list = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
const GP = '5d235b4d86f7742e017bc88a';
(async () => {
  const td = new TarkovDev({ cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-trades-')) });
  let bad = 0;
  for (const mode of ['pvp-season', 'regular', 'pve']) {
    const [crafts, barters, items, tasks, { data: it }, { data: tr }] = await Promise.all([J(`${mode}/crafts`), J(`${mode}/barters`), J(`${mode}/items`), J(`${mode}/tasks`), td.getItems(mode), td.getTrades(mode)]);
    const raw = new Map([...list(crafts.crafts ?? crafts), ...list(barters.barters ?? barters)].map(t => [t.id, t])), known = new Set(list(tasks.tasks).map(t => t.id));
    const mine = new Map(it.items.map(i => [i.id, i])), name = id => mine.get(id)?.name || id, rawItem = new Map(list(items.items).map(i => [i.id, i]));
    const four = Object.fromEntries(tr.traders.flatMap(t => [[t.id, 4], [t.name, 4]])), built = Object.fromEntries(tr.crafts.map(c => [c.stationId, 9]));
    const view = done => tradeTable({ crafts: tr.crafts, barters: tr.barters, items: it.items, flea: it.flea, profile: { playerLevel: 40 }, built, traderLevels: four, buyLevels: four, done });
    const rows = view(known), off = [];
    const same = (a, b, what, t) => { if (JSON.stringify(a) !== JSON.stringify(b)) off.push(`${t}: ${what} is ${JSON.stringify(a)}, tarkov.dev has ${JSON.stringify(b)}`); };
    // The cheapest way to buy one and the best way to sell one, from the raw files. Season prices are partly filled in by the app.
    const buy = id => { const i = rawItem.get(id), m = mine.get(id), a = analyzeItem(m, it.flea, { playerLevel: 40 }); const l = m.traderBuy.filter(o => o.priceRUB > 0).map(o => o.priceRUB); if (!(i.types || []).includes('noFlea') && !a.fleaLocked && a.fleaPrice) l.push(a.fleaPrice); return l.length ? Math.min(...l) : null; };
    const sell = id => { const i = rawItem.get(id), m = mine.get(id); let v = Math.max(0, ...m.traderSell.map(o => o.priceRUB)); const ask = Math.min(...[i.lastLowPrice, i.avg24hPrice].filter(x => x > 0)); if (!it.flea.shut && !(i.types || []).includes('noFlea') && Number.isFinite(ask)) v = Math.max(v, ask - fleaFee(i.basePrice, ask, { Ti: it.flea.Ti, Tr: it.flea.Tr, intelCenter: 0, hideoutManagement: 0 })); return v || null; };
    for (const r of rows) {
      const t = raw.get(r.id), label = `${r.kind} ${r.where} ${r.level} ${r.out.name}`, res = t && (t.productItem || t.offeredItem);
      if (!t) { off.push(`${label}: not at tarkov.dev`); continue; }
      const whole = (id, n) => (id === GP ? Math.ceil(n) : n);
      same([r.out.id, r.out.count], [res.item, res.count], 'the result', label);
      same(r.inputs.filter(i => !i.quest).map(i => [i.id, i.count, !!i.tool, i.minLevel || 0]), t.requiredItems.map(i => [i.item, whole(i.item, i.count), !!i.attributes?.tool, i.attributes?.minLevel || 0]), 'an input', label);
      same(r.inputs.filter(i => i.quest).map(i => [i.id, !!i.tool]), (t.requiredQuestItems || []).map(i => [i.item, !i.consumed]), 'a quest item', label);
      same([r.whereId, r.level, r.seconds, r.buyLimit], [t.station || t.trader, t.level ?? t.minTraderLevel, t.duration || null, t.buyLimit ?? null], 'place, level, time or limit', label);
      const spent = t.requiredItems.filter(i => !i.attributes?.tool && i.item !== res.item), prices = spent.map(i => buy(i.item));
      if (!prices.includes(null)) {
        const cost = spent.reduce((s, i, k) => s + prices[k] * whole(i.item, i.count), 0);
        if (Math.abs(cost - r.cost) > 2) off.push(`${label}: cost ${r.cost}, again ${cost}`);
        const v = sell(res.item);
        if (v != null && Math.abs(v * res.count - r.value) > 2) off.push(`${label}: value ${r.value}, again ${v * res.count}`);
        if (r.profit != null && Math.abs(v * res.count - cost - r.profit) > 4) off.push(`${label}: profit ${r.profit}, again ${v * res.count - cost}`);
      } else if (r.profit != null) off.push(`${label}: has a profit though an input has no price`);
      if ([r.out, ...r.inputs].some(i => !i.name || /^[0-9a-f]{24}/.test(i.name) || i.name === 'a quest item')) off.push(`${label}: something without a name`);
    }
    const waiting = view(new Set()).filter(r => r.needs.length), q = [...tr.crafts, ...tr.barters];
    for (const r of waiting) if (r.needs.some(n => /a quest$/.test(n))) off.push(`${r.out.name}: a quest without a name`);
    const lost = [...raw.values()].filter(t => t.taskUnlock && !q.find(x => x.id === t.id)?.quests.some(x => x.id === t.taskUnlock)).length;
    if (lost) off.push(`${lost} trades lost their quest`);
    bad += off.length;
    console.log(`TRADES ${mode}: ${tr.crafts.length} of ${list(crafts.crafts ?? crafts).length} crafts, ${tr.barters.length} of ${list(barters.barters ?? barters).length} barters, ${rows.length} shown, ${rows.filter(r => r.profit != null).length} with a profit, ${waiting.length} behind a quest; off ${off.length}`);
    for (const l of off.slice(0, 20)) console.log(`  OFF ${l}`);
    const added = q.filter(t => !t.taskId && t.quests.length), unsure = q.filter(t => t.maybeQuest);
    console.log(`  quest added: ${added.map(t => `${name(t.out.id)} (${t.quests.map(x => x.name).join(' / ')})`).join(', ') || 'none'}`);
    console.log(`  not sure of the quest: ${unsure.map(t => `${name(t.out.id)} (${t.maybeQuest.name || '?'})`).join(', ') || 'none'}`);
  }
  if (bad) process.exit(1);
  console.log('TRADES ok');
})().catch(e => { console.log('TRADES failed', e.stack); process.exit(1); });
