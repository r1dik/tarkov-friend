'use strict';
// How many of each loot container tarkov.dev's open data has per map, the kinds the app keeps and the ones it leaves
// out, and how close together the filing cabinets stand. Usage: node tools/loot-probe.js [; runs for all modes]
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-loot-probe', log: { warn() {} } });
  for (const mode of ['regular', 'pve', 'pvp-season']) {
    const { data: maps } = await td.getMaps(mode), set = await td.getJsonSet(`${mode}/maps`), raw = set.data ?? set;
    for (const m of Object.values(raw.maps || {})) {
      const n = {}, cab = [];
      for (const c of m.lootContainers || []) { const k = raw.lootContainers?.[c.lootContainer]?.normalizedName || String(c.lootContainer); n[k] = (n[k] || 0) + 1; if (/fil|cabinet|drawer/.test(k)) cab.push(c.position); }
      console.log(`KINDS ${mode} ${m.normalizedName} app=${maps.find(x => x.id === m.id)?.loot.length} ${JSON.stringify(n)}`);
      if (mode === 'regular' && cab.length) for (let i = 0; i < cab.length; i += 200) console.log(`CAB ${m.normalizedName} ${JSON.stringify(cab.slice(i, i + 200).map(p => [p.x, p.y, p.z].map(v => Math.round(v * 100) / 100)))}`);
      const gap = cab.map((p, i) => Math.min(...cab.filter((q, j) => j !== i && Math.abs(q.y - p.y) < 2).map(q => Math.hypot(q.x - p.x, q.z - p.z)))).sort((a, b) => a - b);
      if (cab.length) console.log(`GAPS ${mode} ${m.normalizedName} ${cab.length}: under 0.3 m ${gap.filter(g => g < 0.3).length}, under 1 m ${gap.filter(g => g < 1).length}, under 2 m ${gap.filter(g => g < 2).length}, under 4 m ${gap.filter(g => g < 4).length}`);
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
