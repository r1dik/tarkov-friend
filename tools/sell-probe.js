'use strict';
// Who buys what, per game mode: how many items each trader pays the most for, in which money, how a season's
// raw prices compare with regular PvP's, and which quest unlocks a trader. Usage: node tools/sell-probe.js
const { TarkovDev } = require('../lib/tarkovdev');
const { analyzeItem } = require('../lib/flea');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-sell-probe', log: { warn() {} } });
  const mid = l => l.sort((a, b) => a - b)[l.length >> 1];
  const raw = {}, out = {};
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    raw[mode] = await td.loadJsonItems(mode === 'pvp-season' ? mode : mode);
    out[mode] = (await td.getItems(mode)).data;
    const { items, flea } = out[mode];
    const t = {};
    for (const i of items) for (const o of i.traderSell) { const k = `${o.trader}/${o.currency}`; (t[k] ||= { n: 0, best: 0, rate: [] }).n++; if (o.price) t[k].rate.push(o.priceRUB / o.price); }
    let flea1 = 0, none = 0, close = 0, tie = 0, small = 0;
    const lead = {};
    for (const i of items) {
      const a = analyzeItem(i, flea, { playerLevel: 40, intelCenter: 1 });
      if (!a.bestTrader) { none++; continue; }
      const s = i.traderSell.filter(o => o.priceRUB >= 1).sort((x, y) => y.priceRUB - x.priceRUB);
      t[`${s[0].trader}/${s[0].currency}`].best++;
      if (s[0].priceRUB < 5) small++;
      if (s[1]) { if (s[1].priceRUB === s[0].priceRUB) tie++; else if (s[1].priceRUB > s[0].priceRUB * 0.95) { close++; lead[`${s[0].trader}>${s[1].trader}`] = (lead[`${s[0].trader}>${s[1].trader}`] || 0) + 1; } }
      if (a.verdict.sellTo === 'flea') flea1++;
    }
    console.log(`SELL ${mode} items ${items.length} flea ${JSON.stringify(flea)} fleaBest ${flea1} noTrader ${none} tied ${tie} within5% ${close} under5rub ${small}`);
    for (const [k, v] of Object.entries(t)) console.log(`   ${k}: buys ${v.n}, pays most for ${v.best}, roubles per unit ${mid(v.rate)}`);
    console.log(`   close pairs ${JSON.stringify(lead)}`);
    const { data: tasks } = await td.getTasks(mode);
    for (const q of tasks) if (q.rewards?.traders?.length) console.log(`   UNLOCK ${JSON.stringify(q.rewards.traders)} by "${q.name}" (${q.trader?.name}) ${q.id} ${q.factionName}`);
  }
  const reg = new Map(raw.regular.items.map(i => [i.id, i]));
  const ratio = {}; let missing = 0, extra = 0, bad = 0;
  for (const i of raw['pvp-season'].items) for (const o of i.traderSell) {
    const m = reg.get(i.id)?.traderSell.find(x => x.trader === o.trader);
    if (!m) { extra++; continue; }
    if (!(o.priceRUB >= 5)) bad++;
    if (m.priceRUB >= 500) (ratio[o.trader] ||= []).push(o.priceRUB / m.priceRUB);
  }
  for (const i of raw.regular.items) { const s = raw['pvp-season'].items.find(x => x.id === i.id); if (s) for (const o of i.traderSell) if (!s.traderSell.some(x => x.trader === o.trader)) missing++; }
  console.log(`SEASON raw sell offers vs PvP: missing ${missing}, extra ${extra}, under 5 roubles ${bad}`);
  for (const [k, l] of Object.entries(ratio)) { l.sort((a, b) => a - b); console.log(`   ${k}: n ${l.length} min ${l[0].toFixed(4)} median ${mid(l).toFixed(4)} max ${l[l.length - 1].toFixed(4)}`); }
  for (const n of ['LEDX Skin Transilluminator', 'Graphics card', 'Paracord', 'Golden neck chain', 'Roler Submariner gold wrist watch', 'Ophthalmoscope', 'MP-133 12ga pump-action shotgun', 'Colt M4A1 5.56x45 assault rifle', 'Dogtag BEAR', 'Physical Bitcoin', 'Tetriz portable game console']) for (const m of ['regular', 'pvp-season']) {
    const i = out[m].items.find(x => x.name === n); if (i) console.log(`ITEM ${m} ${n} low ${i.lastLow} avg ${i.avg24h} noFlea ${i.noFlea} ${i.traderSell.map(o => `${o.trader} ${o.price}${o.currency}=${o.priceRUB}${o.approx ? '~' : ''}`).join(', ')}`);
  }
  for (const n of ['Colt M4A1', 'MP-133 12ga', 'Kalashnikov AK-74N', 'Glock 17']) for (const i of out['pvp-season'].items.filter(x => x.name.startsWith(n) && (x.types.includes('gun') || x.types.includes('preset')))) console.log(`GUN ${i.id} "${i.name}" [${i.shortName}] ${i.w}x${i.h} ${i.types} grid ${!!i.grid} base ${i.basePrice} ${i.traderSell.map(o => `${o.trader} ${o.priceRUB}`).join(', ')}`);
  for (const n of ['6B13', '6B43', 'LBT-6094A', 'Hazard 4 Pillbox']) for (const i of out['pvp-season'].items.filter(x => x.name.includes(n)).slice(0, 4)) console.log(`ARMOR ${i.id} "${i.name}" ${i.w}x${i.h} ${i.types} base ${i.basePrice} ${i.traderSell.map(o => `${o.trader} ${o.priceRUB}`).join(', ')}`);
  const names = new Map(); for (const i of out['pvp-season'].items) if (i.types.includes('gun') || i.types.includes('preset')) names.set(i.name, (names.get(i.name) || 0) + 1);
  console.log(`GUNNAMES guns ${out['pvp-season'].items.filter(i => i.types.includes('gun')).length} presets ${out['pvp-season'].items.filter(i => i.types.includes('preset')).length} shared names ${[...names].filter(([, n]) => n > 1).length}`);
  const none = out['pvp-season'].items.filter(i => !i.traderSell.some(o => o.priceRUB >= 1)); console.log(`NOBUYER ${none.length}: ${none.filter(i => !i.noFlea).slice(0, 25).map(i => i.shortName).join(', ')} | noFlea ${none.filter(i => i.noFlea).slice(0, 25).map(i => i.shortName).join(', ')}`);
})().catch(e => { console.error(e); process.exit(1); });
