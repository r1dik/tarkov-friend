'use strict';
// Checks the app's numbers against tarkov.dev's own files, worked out a second time from the raw data:
// prices, fees, best trader, ammo, crafts and barters, hideout costs and quest needs, for every game mode.
// Run by hand in the trace workflow (capture=test, maps=tools/numbers-check.js); needs internet, no browser.
const os = require('os'), path = require('path'), fs = require('fs');
const { TarkovDev } = require('../lib/tarkovdev');
const { analyzeItem } = require('../lib/flea');
const { ammoTable } = require('../lib/ammo');
const { tradeTable } = require('../lib/trades');
const hideoutLib = require('../lib/hideout');
const { needsIndex } = require('../lib/loot');
const { neededList } = require('../lib/needed');
const J = u => fetch(`https://json.tarkov.dev/${u}`).then(r => { if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); });
const list = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
const cnt = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const near = (a, b, tol = 1) => Math.abs((a ?? 0) - (b ?? 0)) <= tol;
// The wiki's fee formula, written out again.
function fee(base, ask, ti, tr) {
  const po = Math.log10(base / ask), pr = Math.log10(ask / base);
  const PO = ask < base ? po ** 1.08 : po, PR = ask >= base ? pr ** 1.08 : pr;
  return Math.ceil(base * ti * 4 ** PO + ask * tr * 4 ** PR);
}
const log = (...a) => console.log('NUM', ...a);
(async () => {
  const td = new TarkovDev({ cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-num-')) });
  const season = await J('pvp-season/season').catch(e => e.message);
  log('season', JSON.stringify(season).slice(0, 300));
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    log(`==== ${mode}`);
    const raw = {};
    for (const f of ['items', 'traders', 'crafts', 'barters', 'hideout', 'tasks']) raw[f] = await J(`${mode}/${f}`).then(r => r.data ?? r);
    const en = await J(`${mode}/items_en`).then(r => r.data ?? r);
    const rItems = new Map(list(raw.items.items).map(i => [i.id, i]));
    const nm = id => en[`${id} ShortName`] || id;
    const { data: it } = await td.getItems(mode), { data: tasks } = await td.getTasks(mode), { data: st } = await td.getHideoutStations(mode), { data: tr } = await td.getTrades(mode);
    const byId = new Map(it.items.map(i => [i.id, i]));
    log('raw item keys', Object.keys(list(raw.items.items)[0]).join(','));
    const sampleBuy = list(raw.items.items).find(i => i.buyFromTrader?.length)?.buyFromTrader[0];
    log('raw buyFromTrader', JSON.stringify(sampleBuy), 'offer keys', JSON.stringify(cnt(list(raw.items.items).flatMap(i => i.buyFromTrader || []), o => Object.keys(o).join('+'))));
    log('offers needing a quest', list(raw.items.items).flatMap(i => i.buyFromTrader || []).filter(o => o.taskUnlock).length);
    log('flea', JSON.stringify(raw.items.fleaMarket), 'app', JSON.stringify(it.flea));
    // --- fees, best trader, verdict
    let n = 0, badFee = [], badTrader = [], badVerdict = [];
    for (const i of it.items) {
      const r = rItems.get(i.id); if (!r) continue;
      const a = analyzeItem(i, it.flea, { playerLevel: 40, intelCenter: 1 });
      n++;
      const odd = r.lastLowPrice && r.avg24hPrice && r.lastLowPrice > r.avg24hPrice * 3; // sold at the average then
      const ask = odd ? r.avg24hPrice : r.lastLowPrice || r.avg24hPrice || null, no = (r.types || []).includes('noFlea');
      const f = ask && !no && r.basePrice ? fee(r.basePrice, ask, it.flea.Ti, it.flea.Tr) : null;
      if (f != null && !near(f, a.fee, 2)) badFee.push(`${nm(i.id)} ${f} vs ${a.fee}`);
      const best = Math.max(0, ...(r.sellToTrader || []).map(o => o.priceRUB));
      if (!near(best, a.bestTrader?.priceRUB)) badTrader.push(`${nm(i.id)} raw ${best} app ${a.bestTrader?.priceRUB} ${a.bestTrader?.trader}`);
      const want = f != null && ask - f > best ? 'flea' : best ? 'trader' : f != null ? 'flea' : 'none';
      if (want !== a.verdict.sellTo) badVerdict.push(`${nm(i.id)} want ${want} got ${a.verdict.sellTo}`);
    }
    log(`prices: ${n} items; fee off ${badFee.length} ${badFee.slice(0, 5).join('; ')} | trader off ${badTrader.length} ${badTrader.slice(0, 5).join('; ')} | verdict off ${badVerdict.length} ${badVerdict.slice(0, 5).join('; ')}`);
    const low = it.items.filter(i => i.traderSell.some(o => !(o.priceRUB >= 2)) || i.traderBuy.some(o => !(o.priceRUB >= 2)));
    log(`trader prices under 2 roubles: ${low.length} ${low.slice(0, 8).map(i => `${i.shortName} ${JSON.stringify([...i.traderSell, ...i.traderBuy].filter(o => !(o.priceRUB >= 2))[0])}`).join('; ')}`);
    const lowFlea = it.items.filter(i => i.lastLow && i.lastLow < 100 && !i.noFlea && !i.ammo);
    log(`flea prices under 100: ${lowFlea.length} ${lowFlea.slice(0, 8).map(i => `${i.shortName} ${i.lastLow}`).join('; ')}`);
    // An asking price many times the average: one silly listing.
    const wild = it.items.filter(i => i.lastLow && i.avg24h && (i.lastLow > i.avg24h * 5));
    log(`lowest offer over 5x the average: ${wild.length} ${wild.slice(0, 8).map(i => `${i.shortName} ${i.lastLow} avg ${i.avg24h} offers ${i.offers}`).join('; ')}`);
    log('no name', it.items.filter(i => !i.name || / Name$/.test(i.name)).length, 'no picture', it.items.filter(i => !i.icon).length, 'names with id', it.items.filter(i => /^[0-9a-f]{24}/.test(i.name || '')).length);
    for (const q of ['LEDX', 'GPU', 'Bitcoin', 'Salewa', 'M995', 'Tetriz']) {
      const i = it.items.find(x => x.shortName?.toLowerCase() === q.toLowerCase() || x.shortName === q) || it.items.find(x => x.name?.includes(q)); if (!i) { log('sample', q, 'not found'); continue; }
      const a = analyzeItem(i, it.flea, { playerLevel: 40 }), r = rItems.get(i.id);
      log(`sample ${i.shortName}: app flea ${a.fleaPrice} fee ${a.fee} keep ${a.fleaNet} trader ${a.bestTrader?.trader} ${a.bestTrader?.priceRUB} -> ${a.verdict.sellTo} | raw low ${r.lastLowPrice} avg ${r.avg24hPrice} base ${r.basePrice} fee again ${fee(r.basePrice, r.lastLowPrice || r.avg24hPrice || 1, it.flea.Ti, it.flea.Tr)} traders ${JSON.stringify((r.sellToTrader || []).map(o => o.priceRUB))}`);
    }
    // --- short names several items share (the item check)
    const groups = {};
    for (const i of it.items) if (i.grid) (groups[`${(i.shortName || '').toUpperCase()}|${[i.w, i.h].sort().join('x')}`] ||= []).push(i);
    const shared = Object.values(groups).filter(g => g.length > 1);
    const worth = i => Math.max(analyzeItem(i, it.flea, { playerLevel: 40 }).fleaNet || 0, analyzeItem(i, it.flea, { playerLevel: 40 }).bestTrader?.priceRUB || 0);
    const costly = shared.map(g => ({ g, lo: Math.min(...g.map(worth)), hi: Math.max(...g.map(worth)) })).filter(x => x.hi - x.lo > 10000).sort((a, b) => (b.hi - b.lo) - (a.hi - a.lo));
    log(`shared short names of one size: ${shared.length} names over ${shared.reduce((a, g) => a + g.length, 0)} items; with prices more than 10k apart ${costly.length}: ${costly.slice(0, 25).map(x => `${x.g[0].shortName} [${x.g.map(i => `${i.name}=${Math.round(worth(i))}`).join(' / ').slice(0, 220)}]`).join(' || ')}`);
    const sameFull = Object.values(it.items.reduce((m, i) => { if (i.grid) (m[i.name] ||= []).push(i); return m; }, {})).filter(g => g.length > 1);
    log(`shared full names: ${sameFull.length}; e.g. ${sameFull.slice(0, 10).map(g => `${g[0].name} x${g.length} ${g.map(i => Math.round(worth(i))).join('/')}`).join('; ')}`);
    // --- ammo
    const at = ammoTable(it.items, it.flea, { playerLevel: 40 }, {});
    const offAmmo = at.rows.filter(r => { const p = rItems.get(r.id)?.properties || {}; return p.damage !== r.damage || p.penetrationPower !== r.pen || p.armorDamage !== r.armorDamage || !near(p.fragmentationChance, r.frag, 0.001); });
    log(`ammo: ${at.rows.length} rounds, off ${offAmmo.length}; calibers with a raw name ${at.calibers.filter(c => /^Caliber|^\d+x\d+[A-Z]*$/.test(c.name)).map(c => c.name + '=' + c.id).join(', ')}; no price at all ${at.rows.filter(r => !r.buy && !r.later && !r.fleaPrice).length}`);
    // --- hideout
    const rs = list(raw.hideout.hideoutStations ?? raw.hideout.stations ?? raw.hideout);
    const sumRaw = {}, sumApp = {};
    for (const s of rs) for (const l of s.levels || []) for (const q of l.itemRequirements || []) { const id = q.item?.id || q.item; sumRaw[id] = (sumRaw[id] || 0) + Number(q.count ?? q.quantity ?? 1); }
    for (const k of hideoutLib.itemsToKeep(st, {})) sumApp[k.id] = k.count;
    const offH = Object.keys(sumRaw).filter(id => !hideoutLib.MONEY[id] && sumRaw[id] !== sumApp[id]);
    log(`hideout: ${st.length} stations of ${rs.length}, ${Object.keys(sumRaw).length} items, off ${offH.length}; money ${JSON.stringify(hideoutLib.moneyNeeded(st, {}))}; levels by station ${st.map(s => `${s.name} ${s.levels.map(l => l.level).join('')}`).join(', ')}`);
    log('hideout reqs sample', JSON.stringify(rs.flatMap(s => s.levels).find(l => l.traderRequirements?.length)).slice(0, 700));
    // --- crafts and barters
    const names = Object.fromEntries(tr.traders.map(t => [t.id, t.name]));
    log('traders', tr.traders.map(t => `${t.name} max ${t.max}`).join(', '));
    log('barters by trader and level', JSON.stringify(cnt(tr.barters, b => `${b.trader} ${b.level}`)));
    log('raw craft', JSON.stringify(list(raw.crafts.crafts ?? raw.crafts)[0]).slice(0, 600));
    log('raw barter', JSON.stringify(list(raw.barters.barters ?? raw.barters)[0]).slice(0, 600));
    const lv1 = tradeTable({ crafts: tr.crafts, barters: tr.barters, items: it.items, flea: it.flea, profile: { playerLevel: 40 }, built: {}, traderLevels: {}, done: new Set() });
    // Inputs priced at a trader level the character doesn't have (all levels 1 here).
    const locked = lv1.filter(r => r.inputs.some(i => !i.tool && i.buyAt && i.buyAt !== 'Flea' && !byId.get(i.id).traderBuy.some(o => o.trader === i.buyAt && o.priceRUB === i.buy && (o.level || 1) <= 1)));
    log(`trades: ${lv1.length} rows; inputs priced at a trader level not reached ${locked.length}; e.g. ${locked.slice(0, 4).map(r => `${r.out.shortName} at ${r.where} ${r.level}: ${r.inputs.map(i => `${i.shortName} ${i.buy} ${i.buyAt}`).join(', ')}`).join(' | ')}`);
    const un = lv1.filter(r => r.profit == null);
    log(`no profit ${un.length}: by input ${JSON.stringify(Object.entries(cnt(un.flatMap(r => r.unpriced), x => x)).sort((a, b) => b[1] - a[1]).slice(0, 15))}; no value for the result ${un.filter(r => !r.unpriced.length).length} ${un.filter(r => !r.unpriced.length).slice(0, 6).map(r => r.out.name).join(', ')}`);
    log(`crafts with no inputs ${tr.crafts.filter(c => !c.inputs.filter(i => !i.tool).length).map(c => `${nm(c.out.id)} at ${c.station}`).join(', ')}`);
    let offT = [];
    for (const r of lv1.filter(r => r.profit != null)) {
      const cost = r.inputs.filter(i => !i.tool).reduce((s, i) => { const x = rItems.get(i.id); const now = (x.buyFromTrader || []).filter(o => (o.minTraderLevel || 1) <= 1 && !o.taskUnlock).map(o => o.priceRUB); if (!(x.types || []).includes('noFlea') && (x.lastLowPrice || x.avg24hPrice)) now.push(x.lastLowPrice || x.avg24hPrice); const opts = now.length ? now : (x.buyFromTrader || []).map(o => o.priceRUB); return s + Math.min(...opts) * i.count; }, 0);
      if (!near(cost, r.cost, 5)) offT.push(`${r.out.shortName} ${cost} vs ${r.cost}`);
    }
    log(`trade costs worked out again: off ${offT.length} ${offT.slice(0, 5).join('; ')}`);
    log('best trades', lv1.filter(r => r.profit != null && !r.out.thin).sort((a, b) => b.profit - a.profit).slice(0, 10).map(r => `${r.kind} ${r.out.count}x ${r.out.shortName} ${r.where}${r.level} cost ${r.cost} value ${r.value} (${r.out.sellTo}) profit ${r.profit}`).join(' | '));
    // --- quests
    log('quests', tasks.length, 'factions', JSON.stringify(cnt(tasks, t => t.factionName)), 'traders', JSON.stringify(cnt(tasks, t => t.trader?.name)));
    log('requirement states', JSON.stringify(cnt(tasks.flatMap(t => (t.taskRequirements || []).map(r => (r.status || []).join('+'))), x => x)));
    log('mixed requirements', tasks.flatMap(t => (t.taskRequirements || []).filter(r => (r.status || []).length > 1).map(r => `${t.name} needs ${tasks.find(x => x.id === r.task.id)?.name} ${r.status.join('+')}`)).slice(0, 25).join('; '));
    log('requirements on unknown quests', tasks.flatMap(t => (t.taskRequirements || []).filter(r => !tasks.some(x => x.id === r.task.id))).length);
    log('trader requirement kinds', JSON.stringify(cnt(tasks.flatMap(t => t.traderRequirements || []), r => `${r.type} ${r.compare}`)));
    log('objective types', JSON.stringify(cnt(tasks.flatMap(t => t.objectives), o => o.type)));
    log('same name twice', Object.entries(cnt(tasks, t => t.name)).filter(([, c]) => c > 1).map(([k, c]) => `${k} x${c} ${tasks.filter(t => t.name === k).map(t => t.factionName).join('/')}`).join('; '));
    const dup = tasks.filter(t => { const g = t.objectives.filter(o => o.type === 'giveItem' && o.items?.length === 1).map(o => o.items[0].id); return new Set(g).size !== g.length; });
    log('one quest, same item handed in twice', dup.length, dup.slice(0, 10).map(t => `${t.name}: ${t.objectives.filter(o => o.type === 'giveItem').map(o => `${o.count}x ${o.items?.[0]?.shortName}${o.foundInRaid ? ' FIR' : ''}`).join(', ')}`).join('; '));
    const idx = needsIndex(tasks, {}, hideoutLib.levelsStillNeeded(st, {}));
    const need = neededList(idx, it.items, {});
    log(`needed list ${need.length} rows; no name ${need.filter(r => /^[0-9a-f]{24}$/.test(r.name)).length}; top ${need.slice(0, 6).map(r => `${r.name} ${r.total}`).join('; ')}`);
    for (const q of ['Salewa first aid kit', 'Gas analyzer', 'Graphics card', 'Bolts']) {
      const i = it.items.find(x => x.name === q); if (!i) continue;
      const h = sumRaw[i.id] || 0;
      const quests = tasks.filter(t => t.objectives.some(o => o.type === 'giveItem' && (o.items || []).some(x => x.id === i.id) && o.items.length === 1));
      const row = need.find(r => r.id === i.id);
      log(`need ${q}: app ${row?.total} (FIR ${row?.fir}); raw hideout ${h}, quests ${quests.map(t => `${t.name}[${t.factionName}] ${t.objectives.filter(o => o.type === 'giveItem' && o.items?.[0]?.id === i.id).map(o => o.count).join('+')}`).join(', ')}`);
    }
    // --- maps
    const maps = (await td.getMaps(mode)).data;
    log('maps', maps.map(m => `${m.normalizedName}(${m.nameId}) ${m.raidDuration}min ex${m.extracts.length} tr${m.transits.length} b${m.bosses.length} l${m.locks.length} s${m.switches.length}`).join('; '));
    log('extract factions', JSON.stringify(cnt(maps.flatMap(m => m.extracts), e => e.faction)), 'no name', maps.flatMap(m => m.extracts.filter(e => !e.name || /^[a-z0-9_]+$/.test(e.name)).map(e => `${m.normalizedName}:${e.name}`)).join(', '));
    log('transits odd', maps.flatMap(m => m.transits.filter(t => !t.description || / Desc|_/.test(t.description)).map(t => `${m.normalizedName}:${t.description}`)).join(', '));
    log('switch names missing', maps.map(m => `${m.normalizedName} ${m.switches.filter(s => !s.name).length}/${m.switches.length}`).join(', '), 'types', JSON.stringify(cnt(maps.flatMap(m => m.switches), s => s.type)));
    log('boss chance', maps.filter(m => m.bosses.length).map(m => `${m.normalizedName}: ${m.bosses.map(b => `${b.name} ${Math.round(b.chance * 100)}%`).join(', ')}`).join(' | '));
    log('boss zones', JSON.stringify([...new Set(maps.flatMap(m => m.bosses).flatMap(b => b.locations.map(l => l.name)))].slice(0, 60)));
  }
})().catch(e => { console.log('NUM failed', e.stack); process.exit(1); });
