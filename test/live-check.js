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
      return `${data.length} quests, ${withSpots.length} with map spots; e.g. ${d.name} from ${d.trader.name}: ${d.objectives[0]?.description}`;
    });
  }
  await check('maps (PvP)', async () => {
    const { data } = await td.getMaps('regular');
    const meta = (await td.getMapsMeta()).data;
    const missing = data.filter(m => !meta.some(g => g.normalizedName === m.normalizedName || m.normalizedName.includes(g.normalizedName)));
    return `${data.length} maps, extracts on ${data.filter(m => m.extracts?.length).length}; no drawing for: ${missing.map(m => m.normalizedName).join(', ') || 'none'}; nameIds: ${data.map(m => m.nameId).join(', ')}`;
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
