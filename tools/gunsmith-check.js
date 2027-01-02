'use strict';
// Finds a build for every "build a weapon" quest step with tarkov.dev's live data and checks it, for characters with
// different traders, with and without the flea. Prints a line per step. Usage: node tools/gunsmith-check.js [mode] [quest filter]
const { TarkovDev } = require('../lib/tarkovdev');
const { orderSteps, gunOffers } = require('../lib/gunsmith');
const G = require('../public/gunsmith-core');
const P = require('../public/gunsmith-prices');
(async () => {
  const [mode = 'regular', only = ''] = process.argv.slice(2).filter(a => !/^http|chrom/.test(a));
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-probe', log: { warn() {} } });
  const [{ data: db }, { data: it }, { data: tr }, { data: tasks }] = await Promise.all([td.getGuns(mode), td.getItems(mode), td.getTrades(mode), td.getTasks(mode)]);
  const steps = orderSteps(db.steps, tasks).filter(s => s.name.includes(only));
  const nm = n => db.items[n].short;
  if (!only) {
    let same = 0; const wrong = [];
    const raw = await td.getJsonSet(`${mode}/items`), rounds = new Set(it.items.filter(i => i.ammo).map(i => i.id));
    const loaded = new Set(Object.values(raw.items).filter(i => (i.containsItems || []).some(c => rounds.has(c.item))).map(i => i.id));
    for (const k of db.kits.filter(k => k.game)) {
      const { build, left } = G.fromParts(db, k.gun, k.parts); if (left.length) continue;
      const s = G.stats(db, build);
      if (Math.abs(s.weight - k.game.weight) < 0.006) same++; else wrong.push(`${k.name} ${s.weight} ${k.game.weight}${loaded.has(k.id) ? ' (has rounds in it)' : ''}`);
    }
    console.log(`WEIGHT same ${same}, off ${wrong.length}, of those with rounds in them ${wrong.filter(w => /rounds/.test(w)).length}: ${wrong.filter(w => !/rounds/.test(w)).slice(0, 8).join(' | ')}`);
    // Builds from a player guide (lfcarry.com, read Dec 27 2026): the MP5SD for "HK MP5", said to come to 32 + 92 recoil, 49 to 52 ergonomics, 3.46 kg, 200 m;
    // the MP-133 with the custom forestock, pistol grip and blue laser.
    const known = [['Gunsmith - HK MP5', ['HK MP5 Drum Rear Sight', /MP5SD 9x19 upper/i, /MP5SD polymer handguard/i, /MP5SD 9x19 sound suppressor/i, /MP5SD B&T Tri-?Rail/i, /NcSTAR Tactical blue/i, /X Products X-5/i]],
      ['Gunsmith - MP-133', [/MP-133.*custom plastic forestock/i, /MP-133\/153 plastic pistol grip/i, /NcSTAR Tactical blue/i]]];
    for (const [quest, names] of known) {
      const step = steps.find(s => s.name === quest), req = G.questRules(db, step), std = db.kits.find(k => k.gun === req.gun && k.std && k.game);
      const picks = names.map(x => db.items.findIndex(i => (typeof x === 'string' ? i.name.toLowerCase().includes(x.toLowerCase()) : x.test(i.name))));
      const { build, left } = G.fromParts(db, req.gun, [...picks.filter(n => n >= 0), ...std.parts]);
      const c = G.check(db, build, req);
      console.log(`KNOWN ${quest}: ${c.ok ? 'passes' : 'DOES NOT PASS'}; not found ${names.filter((x, i) => picks[i] < 0)}; built ${G.walk(build).slice(1).map(p => nm(p.n)).join(', ')}; left ${left.map(nm)}; ${JSON.stringify(c.stats)}; fails ${c.rows.filter(r => !r.ok).map(r => r.label)} ${c.clashes.length} ${c.gaps.map(g => g.slot.name)}`);
    }
    console.log(`GIFTS ${steps.map(s => `${s.name}: ${s.gifts.map(g => it.items.find(i => i.id === g)?.shortName || g).join('+') || '-'}`).join('; ')}`);
  }
  const ids = [...db.items.map(i => i.id), ...db.kits.map(k => k.id)];
  const fleaLevels = Object.fromEntries(db.items.filter(i => i.fleaLevel).map(i => [i.id, i.fleaLevel]));
  let failed = 0;
  const who = { 'all traders 4, flea': [4, 60, true], 'all traders 4, no flea': [4, 60, false], 'traders 2, no flea': [2, 20, false], 'traders 1, no flea': [1, 5, false],
    'mixed traders, no flea': [{ Prapor: 1, Therapist: 1, Skier: 1, Peacekeeper: 2, Mechanic: 1, Ragman: 1, Jaeger: 2, Ref: 1 }, 16, false], 'traders 3, no flea': [3, 30, false] };
  for (const [label, [lv, level, flea]] of Object.entries(who)) {
    const offers = gunOffers({ ids, items: it.items, flea: it.flea, profile: { playerLevel: level }, levels: Object.fromEntries(tr.traders.map(t => [t.name, lv[t.name] || (lv > 0 ? lv : 1)])), done: new Set(tasks.map(t => t.id)), barters: tr.barters, crafts: tr.crafts, fleaLevels });
    const sw = { now: true, flea, barter: true };
    const price = P.price(db, offers, sw);
    let pass = 0, full = 0, slow = 0, least = 0, fold = 0; const t0 = Date.now();
    for (const s of steps) {
      const req = G.questRules(db, s), kits = P.kits(db, offers, sw, req.gun, s.gifts), t1 = Date.now();
      const r = G.find(db, req, { price, kits });
      if (only && !r.build) G.solve(db, req, { price, kits, trace: t => console.log('TRACE', t.i, JSON.stringify(t.charge), JSON.stringify(t.s)) });
      const ms = Date.now() - t1; slow = Math.max(slow, ms);
      const c = r.build && G.check(db, r.build, req);
      if (r.build && !c.ok) { failed++; console.log(`BAD ${s.name}: a build that doesn't pass`); };
      if (!r.build && r.why !== 'nogun' && r.why !== 'unknownpart') failed++;
      if (r.build) { pass++; if (!r.missing) full++; else if (r.fewest) least++; if (c.rows.some(x => x.fold)) fold++; }
      if (r.missing && !r.close && kits.some(k => k.cost < P.MISSING)) { failed++; console.log(`BAD ${s.name}: no closest build`); }
      const st = r.build ? c.stats : r.near ? G.stats(db, r.near) : null;
      if (!only && r.build && !r.missing && ms < 1500) continue;
      const lack = r.build ? r.buy.filter(n => price(n) >= P.MISSING).map(n => `${nm(n)}${offers[db.items[n].id]?.length ? '' : '(never sold)'}`) : [];
      console.log(`${label} | ${r.build ? (r.missing ? `MISSING ${r.missing}${r.proven ? ' proven' : ' NOT PROVEN'}${r.fewest ? ', fewest' : ', FEWEST NOT SURE'}` : 'OK') : `NONE ${r.why}`} | ${s.name} ${nm(req.gun)} | ${ms} ms | ₽${r.build ? Math.round(r.cost % P.MISSING) : '-'} from ${r.kit?.name || '-'}${r.kit?.gift ? ' (gift)' : ''}${r.kit?.cost >= P.MISSING ? ' (NOT SOLD)' : ''} | ${st ? `ergo ${st.ergo} recoil ${st.recoil} ${st.weight}kg cap ${st.cap} range ${st.range} ${st.w}x${st.h}` : ''} | want ${req.rules.map(x => `${x.key}${x.op}${x.value}`).join(' ')} | ${lack.length ? 'lacks ' + lack.join(', ') : ''}${r.close ? ` | closest now ₽${Math.round(r.close.cost)} short on ${r.close.fails.map(x => (x.key ? `${x.key} ${x.have}` : x.label)).join(', ')}` : ''}${only && r.build ? ' parts ' + G.walk(r.build).slice(1).map(p => nm(p.n)).join(', ') : ''}`);
    }
    console.log(`TOTAL ${mode} ${label}: ${full} of ${steps.length} with only what he can get, ${pass} with any part, of the ${pass - full} that can't ${least} surely lack the fewest parts, ${fold} handed in folded, ${Date.now() - t0} ms, slowest ${slow} ms`);
  }
  // A quest nothing in the game can pass means the data or the search is wrong.
  if (failed) { console.log(`FAILED ${failed}`); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
