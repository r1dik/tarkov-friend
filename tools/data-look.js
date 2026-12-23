'use strict';
// A look at tarkov.dev's raw files for the questions a check runs into. Run by hand in the trace workflow.
const J = u => fetch(`https://json.tarkov.dev/${u}`).then(r => { if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); }).then(r => r.data ?? r);
const list = v => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);
const cnt = (a, f) => a.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
const log = (...a) => console.log('LOOK', ...a);
(async () => {
  const d = {};
  for (const m of ['regular', 'pvp-season', 'pve']) for (const f of ['items', 'tasks', 'maps', 'items_en', 'tasks_en', 'crafts']) d[`${m}/${f}`] = await J(`${m}/${f}`);
  // Season trader prices against regular ones, offer by offer.
  for (const m of ['pvp-season', 'pve']) {
    const ref = new Map(list(d['regular/items'].items).map(i => [i.id, i])), rat = { buy: [], sell: [] };
    for (const i of list(d[`${m}/items`].items)) for (const [k, f] of [['buy', 'buyFromTrader'], ['sell', 'sellToTrader']]) for (const o of i[f] || []) {
      const r = (ref.get(i.id)?.[f] || []).find(x => x.trader === o.trader && (x.minTraderLevel ?? 0) === (o.minTraderLevel ?? 0)); if (r?.priceRUB >= 500) rat[k].push({ r: o.priceRUB / r.priceRUB, o, was: r });
    }
    for (const k of ['buy', 'sell']) log(m, k, rat[k].length, JSON.stringify(cnt(rat[k], x => (x.r < 0.008 ? '<0.8%' : x.r < 0.012 ? '~1%' : x.r < 0.5 ? '1-50%' : x.r < 0.98 ? '50-98%' : x.r < 1.02 ? 'same' : 'more'))));
    log(m, 'examples', JSON.stringify(rat.buy.filter((_, i) => i % 211 === 0).map(x => [x.o.price, x.o.currency, x.o.priceRUB, x.was.price, x.was.priceRUB])));
  }
  for (const m of ['regular', 'pvp-season']) {
    const T = list(d[`${m}/tasks`].tasks), en = d[`${m}/tasks_en`];
    log(m, 'task keys', JSON.stringify(cnt(T.flatMap(t => Object.keys(t)), x => x)));
    log(m, 'levels', JSON.stringify(cnt(T, t => t.minPlayerLevel)));
    const t0 = T.find(t => /Shortage/.test(en[t.name] || t.name)) || T[0];
    log(m, 'one quest', JSON.stringify(t0).slice(0, 2500));
    const facs = T.filter(t => t.factionName && t.factionName !== 'Any').map(t => `${en[t.name] || t.name} ${t.factionName}`);
    log(m, 'faction quests', facs.join('; '));
    const kinds = {}; for (const t of T) for (const o of t.objectives || []) if (['sellItem', 'buildWeapon', 'globalVariable', 'taskStatus', 'traderLevel', 'useItem', 'plantItem', 'giveItem'].includes(o.type)) (kinds[o.type] ||= []).push(o);
    if (m === 'regular') for (const [k, v] of Object.entries(kinds)) log('objective', k, v.length, JSON.stringify(v[0]).slice(0, 400));
    log(m, 'giveItem optional', (kinds.giveItem || []).filter(o => o.optional).length);
  }
  // Maps: extracts with no faction, spare switch data.
  for (const mp of list(d['regular/maps'].maps)) { const x = (mp.extracts || []).filter(e => !e.faction); if (x.length) log('no faction', mp.normalizedName, x.map(e => e.name).join(', ')); }
  // Items that share a full name: how do they differ?
  const en = d['regular/items_en'], items = list(d['regular/items'].items);
  const by = {}; for (const i of items) if (i.gridImageLink) (by[en[`${i.id} Name`] || en[i.name]] ||= []).push(i);
  for (const [n, g] of Object.entries(by)) if (g.length > 1 && !/ammo pack/.test(n)) log('same name', n, g.map(i => `${i.id} ${i.width}x${i.height} [${(i.types || []).join(',')}] base ${i.basePrice} low ${i.lastLowPrice} avg ${i.avg24hPrice} sell ${Math.max(0, ...(i.sellToTrader || []).map(o => o.priceRUB))}`).join(' | '));
  // Names one misread letter away from another item's name: how often would a tooltip misread name the wrong item?
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const names = [...new Set(Object.keys(by).map(norm))].filter(n => n.length >= 4);
  const pat = new Map(); for (const n of names) for (let i = 0; i < n.length; i++) { const k = `${n.slice(0, i)}*${n.slice(i + 1)}`; (pat.get(k) || pat.set(k, []).get(k)).push(n); }
  const pairs = [...pat.values()].filter(v => v.length > 1);
  log('names one letter apart', new Set(pairs.flat()).size, 'of', names.length, pairs.slice(0, 40).map(p => p.slice(0, 4).join('/')).join('; '));
  log('weapon presets', items.filter(i => (i.types || []).includes('preset')).length, 'types', JSON.stringify(cnt(items.flatMap(i => i.types || []), x => x)));
})().catch(e => { console.log('LOOK failed', e.stack); process.exit(1); });
