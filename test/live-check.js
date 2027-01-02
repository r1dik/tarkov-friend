'use strict';
// Checks the real tarkov.dev data with the app's own queries. Run by CI (needs internet):
//   node test/live-check.js
const os = require('os');
const path = require('path');
const fs = require('fs');
const { TarkovDev } = require('../lib/tarkovdev');
const { analyzeItem, searchItems } = require('../lib/flea');

(async () => {
  const td = new TarkovDev({ cacheDir: fs.mkdtempSync(path.join(os.tmpdir(), 'tf-live-')) });
  let failed = 0;
  const check = async (name, fn) => {
    try { console.log(`ok   ${name}: ${await fn()}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
  };
  for (const mode of ['regular', 'pvp-season']) {
    await check(`tasks (${mode})`, async () => {
      const { data } = await td.getTasks(mode);
      const withSpots = data.filter(t => t.objectives.some(o => (o.zones || []).some(z => z.position) || (o.possibleLocations || []).length));
      if (data.length < 100) throw new Error(`only ${data.length} tasks`);
      const raw = data.filter(t => / name$/.test(t.name) || /^[0-9a-f]{24}$/.test(t.trader?.name || ''));
      if (raw.length) throw new Error(`${raw.length} quests without real names, e.g. ${raw[0].name} / ${raw[0].trader?.name}`);
      const d = data.find(t => t.name === 'Debut') || data[0];
      const keyed = data.filter(t => (t.neededKeys || []).some(k => k.keys?.length) || t.objectives.some(o => o.requiredKeys?.length));
      const kq = keyed[0];
      const kSample = kq ? `${kq.name}: ${JSON.stringify(kq.neededKeys?.[0]?.keys?.[0] || kq.objectives.find(o => o.requiredKeys?.length)?.requiredKeys).slice(0, 120)}` : 'none';
      return `${keyed.length} quests need keys (e.g. ${kSample}); ${data.length} quests, ${withSpots.length} with map spots; e.g. ${d.name} from ${d.trader.name}: ${d.objectives[0]?.description}`;
    });
  }
  for (const mode of ['regular', 'pvp-season']) {
    await check(`loot needs: quests and hideout (${mode})`, async () => {
      const { needsIndex } = require('../lib/loot');
      const [tasks, hideout] = await Promise.all([td.getTasks(mode), td.getHideout(mode)]);
      if (hideout.data.length < 20) throw new Error(`only ${hideout.data.length} hideout upgrades`);
      const types = {};
      for (const t of tasks.data) for (const o of t.objectives) types[o.type] = (types[o.type] || 0) + 1;
      const idx = needsIndex(tasks.data, {}, hideout.data);
      const gp = [...idx.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      const st = new Set(hideout.data.map(h => h.station));
      const { neededList } = require('../lib/needed');
      const items = await td.getItems(mode);
      const list = neededList(idx, items.data.items, {});
      const groups = list.filter(r => r.group);
      const drip = tasks.data.filter(t => /drip-out/i.test(t.name)).map(t => `${t.name} [${t.factionName}] ${t.objectives.filter(o => o.items?.length).map(o => `${o.type} x${o.count} of ${o.items.length}`).join('; ')}`);
      console.log(`  needed list: ${list.length} rows, ${groups.length} "any of" groups (${groups.slice(0, 4).map(g => `${g.name}: ${g.total} from ${g.anyCount}`).join(' | ')}); Drip-Out: ${drip.join(' / ')}`);
      return `${hideout.data.length} hideout upgrades over ${st.size} stations (e.g. ${[...st].slice(0, 3).join(', ')}); ${idx.size} items wanted; most wanted ${gp[0]} by ${gp[1].length}; objective types ${JSON.stringify(types)}`;
    });
  }
  for (const mode of ['regular', 'pvp-season']) {
    await check(`hideout stations with every requirement (${mode})`, async () => {
      const { data } = await td.getHideoutStations(mode);
      if (data.length < 15) throw new Error(`only ${data.length} stations`);
      const lv = data.flatMap(s => s.levels);
      const tr = lv.filter(l => l.traders.length).length, sk = lv.filter(l => l.skills.length).length, sn = lv.filter(l => l.stations.length).length;
      if (!tr || !sn) throw new Error(`requirements missing: traders ${tr}, stations ${sn}`);
      const ex = lv.find(l => l.traders.length && l.stations.length);
      const named = lv.flatMap(l => l.stations).filter(s => s.name === s.id).length;
      return `${data.length} stations, ${lv.length} levels; with traders ${tr}, skills ${sk}, stations ${sn}; station ids without a name ${named}; e.g. ${JSON.stringify({ traders: ex?.traders, stations: ex?.stations?.map(s => s.name), skills: ex?.skills, seconds: ex?.seconds })}`;
    });
  }
  for (const mode of ['regular', 'pvp-season']) {
    await check(`crafts and barters with prices (${mode})`, async () => {
      const { tradeTable } = require('../lib/trades');
      const [{ data: tr }, { data: it }] = await Promise.all([td.getTrades(mode), td.getItems(mode)]);
      if (tr.crafts.length < 100 || tr.barters.length < 300) throw new Error(`crafts ${tr.crafts.length}, barters ${tr.barters.length}`);
      const rows = tradeTable({ crafts: tr.crafts, barters: tr.barters, items: it.items, flea: it.flea, profile: { playerLevel: 40 }, built: {}, traderLevels: {}, done: new Set() });
      const priced = rows.filter(r => r.profit != null);
      const named = rows.filter(r => r.where && r.where.length > 0 && !/^[0-9a-f]{24}$/.test(r.where)).length;
      const top = priced.filter(r => r.kind === 'craft').sort((a, b) => b.perHour - a.perHour).slice(0, 3).map(r => `${r.out.shortName} at ${r.where} ${r.level}: ${r.perHour}/h`);
      const tools = rows.filter(r => r.inputs.some(i => i.tool)).length;
      return `${tr.crafts.length} crafts, ${tr.barters.length} barters, ${tr.traders.length} traders; priced ${priced.length}; named places ${named}/${rows.length}; with tools ${tools}; best per hour ${top.join('; ')}`;
    });
  }
  for (const mode of ['regular', 'pvp-season']) {
    await check(`ammo stats and extract conditions (${mode})`, async () => {
      const { data } = await td.getItems(mode);
      const ammo = data.items.filter(i => i.ammo);
      if (ammo.length < 100) throw new Error(`only ${ammo.length} rounds with stats`);
      const maps = (await td.getMaps(mode)).data;
      const paid = maps.flatMap(m => m.extracts.filter(e => e.pay).map(e => `${m.name}: ${e.name} ${e.pay.count}× ${e.pay.name}`));
      const sw = maps.flatMap(m => m.extracts.filter(e => e.switches).map(e => `${m.name}: ${e.name} (${e.switches.join(', ')})`));
      return `${ammo.length} rounds; paid extracts ${paid.length}: ${paid.slice(0, 8).join('; ')}; switch extracts ${sw.length}: ${sw.slice(0, 8).join('; ')}`;
    });
  }
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    await check(`map extras (${mode})`, async () => {
      const { data } = await td.getMaps(mode);
      const sh = data.find(m => m.normalizedName === 'shoreline');
      if (!sh?.bosses?.length) throw new Error('no bosses on Shoreline');
      const raw = data.flatMap(m => m.bosses).filter(b => /^(boss|follower)/.test(b.name));
      const noKeyName = data.flatMap(m => m.locks).filter(l => l.keyId && !l.keyName);
      const loot = [...new Set(data.flatMap(m => m.loot).map(l => `${l.kind}=${l.name}`))];
      return `Shoreline bosses ${sh.bosses.map(b => `${b.name} ${Math.round(b.chance * 100)}% at ${b.locations.reduce((a, l) => a + l.positions.length, 0)} spots${b.image ? '' : ' (no picture)'}`).join(', ')}; `
        + `${sh.locks.length} locks (${sh.locks.filter(l => l.keyName).length} with key names, e.g. ${sh.locks[0]?.keyName}), ${sh.switches.length} switches, ${sh.loot.length} loot spots, ${sh.pmcSpawns.length} PMC spawns; `
        + `untranslated boss names: ${raw.length ? raw.map(b => b.name).slice(0, 5) : 'none'}; locks with no key name: ${noKeyName.length}; loot kinds: ${loot.join(', ')}`;
    });
  }
  await check('loose loot spots', async () => {
    const { data } = await td.getMaps('regular');
    const sh = data.find(m => m.normalizedName === 'shoreline');
    if (!sh?.looseLoot?.length) throw new Error('no loose loot spots on Shoreline');
    return data.filter(m => m.looseLoot?.length).map(m => `${m.normalizedName} ${m.looseLoot.length}`).join(', ');
  });
  await check('maps (PvP)', async () => {
    const { data } = await td.getMaps('regular');
    const meta = (await td.getMapsMeta()).data;
    const missing = data.filter(m => !meta.some(g => g.normalizedName === m.normalizedName || m.normalizedName.includes(g.normalizedName)));
    return `${data.length} maps, extracts on ${data.filter(m => m.extracts?.length).length}; no drawing for: ${missing.map(m => m.normalizedName).join(', ') || 'none'}; nameIds: ${data.map(m => m.nameId).join(', ')}`;
  });
  await check('the running season', async () => {
    const { data: s } = await td.getSeason();
    const it = (await td.getItems('pvp-season')).data;
    const offers = it.items.flatMap(i => i.traderBuy);
    const types = require('../lib/bpdocs').docTypes(it.items);
    const maps = (await td.getMaps('pvp-season')).data;
    const priced = it.items.filter(i => i.lastLow).length;
    const ex = maps.flatMap(m => m.bosses.map(b => b.name)).filter(n => /povod|\bUN\b|untar/i.test(n));
    return `${s.name} from ${new Date(s.start).toISOString()} to ${s.end ? new Date(s.end).toISOString() : '?'}; flea ${it.flea.shut ? 'shut' : 'open'}, ${priced} items with a player price, currencies ${it.flea.currencies}, a euro is ₽${it.flea.euroRate}; `
      + `${offers.length} trader offers, ${offers.filter(o => o.approx).length} worked out, cheapest ${Math.min(...offers.map(o => o.priceRUB))}; documents ${JSON.stringify(require('../lib/bpdocs').docSeasons(maps, types))}; mobs ${[...new Set(ex)].join(', ')}`;
  });
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    await check(`flea (${mode})`, async () => {
      const res = await td.getItems(mode);
      const sample = res.data.items[0];
      if (/ Name$/.test(sample.name)) throw new Error(`items without real names, e.g. ${sample.name}`);
      const ledx = searchItems(res.data.items, 'ledx')[0];
      const a = ledx && analyzeItem(ledx, res.data.flea, { playerLevel: 30 });
      return `${res.data.items.length} items from ${res.data.source}${res.error ? ` (NOTE: ${res.error})` : ''}; LEDX flea ₽${a?.fleaPrice}, fee ₽${a?.fee}, best trader ${a?.bestTrader?.trader} ₽${a?.bestTrader?.priceRUB}, sell to ${a?.verdict.sellTo}`;
    });
  }
  await check('map drawing reachable', async () => {
    const meta = (await td.getMapsMeta()).data;
    const customs = meta.find(g => g.normalizedName === 'customs').maps.find(m => m.projection === 'interactive');
    const res = await fetch(customs.svgPath);
    if (!res.ok) throw new Error(`${customs.svgPath} answered ${res.status}`);
    return `${customs.svgPath} (${(await res.text()).length} bytes)`;
  });
  process.exit(failed ? 1 : 0);
})();
