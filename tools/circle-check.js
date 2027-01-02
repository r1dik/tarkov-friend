'use strict';
// The Cultist Circle tab's answers with tarkov.dev's live data: recipe items it doesn't know, what the rule for guns makes of
// the ones players tested, and the cheapest sets for a few characters. Usage: node tools/circle-check.js [mode,mode]
const { TarkovDev } = require('../lib/tarkovdev');
const { circleView, gunValues } = require('../lib/circle');
const { RECIPES, REFUSED, TRIED, TRIED_BASE } = require('../lib/circle-recipes');
(async () => {
  const modes = (process.argv[2] && !/^http/.test(process.argv[2]) ? process.argv[2] : 'pvp-season,regular,pve').split(',');
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-probe', log: { warn() {} } });
  let bad = 0;
  for (const mode of modes) {
    const [{ data: items }, { data: guns }, { data: trades }, { data: tasks }] = await Promise.all([td.getItems(mode), td.getGuns(mode), td.getTrades(mode), td.getTasks(mode)]);
    const by = new Map(items.items.map(i => [i.id, i])), name = id => by.get(id)?.name || `UNKNOWN ${id}`;
    if (mode === modes[0]) {
      for (const i of items.items) if (/vaccine|TG-Vi/i.test(i.name)) console.log(`VACCINE ${i.id} ${i.name}${REFUSED.has(i.id) ? ', refused' : ''}`);
      for (const r of RECIPES) {
        const l = p => p.map(([id, n]) => `${n}x ${name(id)}`).join(' + ');
        const line = `${l(r.in)} -> ${r.pool ? `${r.pool.pick} of ${r.pool.of.map(name).join(', ')}` : r.text || l(r.out)}${r.or ? ` or ${r.or.map(l).join(' or ')}` : ''} | ${r.min} min${r.repeat ? ' | repeat' : ''}${r.unsure ? ' | ?' : ''}`;
        if (/UNKNOWN/.test(line)) bad++;
        console.log(`RECIPE ${line}`);
      }
      const v = gunValues(guns, items.items), g = id => v.get(id);
      for (const id of Object.keys(TRIED_BASE)) console.log(`TRIED ${name(id)} listed ${by.get(id)?.basePrice}${by.get(id)?.basePrice === TRIED_BASE[id] ? '' : ` (was ${TRIED_BASE[id]})`}, by the rule ${g(id)?.guess ?? '-'}`);
      for (const t of TRIED) console.log(`TRIEDSET ${t.items.map(([id, n]) => `${n}x ${by.get(id)?.shortName}`).join(' + ')} reached ${t.reaches}, the rule says ${t.items.reduce((s, [id, n]) => s + n * (g(id)?.guess || by.get(id)?.basePrice), 0)}`);
      // Ranges the lab measured (cultistcircle.com, Dec 22 2026).
      for (const [n, lo, hi] of [['Glock 17 9x19 pistol Default', 22111, 22300], ['Lebedev PL-15 9x19 pistol Default', 27670, 28040]]) { const i = items.items.find(x => x.name === n), x = g(i?.id)?.guess; console.log(`LAB ${n} ${x} in ${lo}-${hi}: ${x >= lo && x <= hi}`); }
      const placed = [...v.values()].filter(Boolean); console.log(`GUNS ${placed.length}, with a value by the rule ${placed.filter(x => x.guess).length}, listed isn't the sum of parts ${guns.kits.filter(k => k.game && Math.abs((by.get(k.id)?.basePrice || 0) - [k.gun, ...k.parts].reduce((s, n) => s + (by.get(guns.items[n].id)?.basePrice || 0), 0)) > 1).length}`);
    }
    for (const [who, lv, level] of [['traders 4', 4, 60], ['traders 2', 2, 20], ['traders 1', 1, 16]]) for (const flea of [false, true]) for (const target of [400, 350]) {
      if (flea && items.flea.shut) { if (target === 400 && lv === 4) console.log(`SETS ${mode}: flea shut`); continue; }
      const t0 = Date.now();
      const d = circleView({ items, guns, trades, tasks, profile: { playerLevel: level }, levels: Object.fromEntries(trades.traders.map(t => [t.name, lv])), done: new Set(lv === 4 ? tasks.map(t => t.id) : []), sw: { target, flea, now: true, barter: false, restock: true, amulet: false } });
      console.log(`SETS ${mode} ${who} ${flea ? 'flea' : 'no flea'} ${target}k, ${Date.now() - t0} ms, recipes with a price ${d.recipes.filter(r => r.cost != null).length}`);
      if (target === 400 && lv === 4) for (const r of d.recipes.filter(r => r.worth).sort((a, b) => b.worth - a.worth).slice(0, 14)) console.log(`WORTH ${mode} ${flea ? 'flea' : 'traders'} ${r.worth}${r.more ? '+' : ''} gain ${r.gain}: ${r.in.map(i => `${i.count}x ${i.name}`).join(' + ')} -> ${r.pool ? 'pool' : r.out.map(i => `${i.count}x ${i.name}`).join(' + ')}`);
      for (const s of d.sets) console.log(`   ${s.kind} ${s.cost} for ${s.value}: ${s.parts.map(p => `${p.count}x ${p.shortName} (${p.value}${p.guess ? `/${p.guess}` : ''}, ${p.buys.map(b => `${b.count} at ${b.where} ${b.level || ''} ${b.cost}`).join(' + ')})`).join(' + ')}`);
      if (!d.sets.length) console.log('   none');
    }
  }
  console.log(bad ? `CIRCLE ${bad} recipes with unknown items` : 'CIRCLE ok');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
