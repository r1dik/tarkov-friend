'use strict';
// Prints tarkov.dev's raw extract and switch data per map (names, the switches each extract lists, what each switch
// opens), so how the app links them can be checked against the source. Usage: node tools/data-probe.js [mode]
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-probe', log: { warn() {} } });
  for (const mode of (process.argv[2] || 'regular').split(',')) {
    const raw = await td.getJsonSet(`${mode}/maps`);
    for (const m of Object.values(raw?.maps || raw || {})) {
      if (!m?.extracts) continue;
      const sw = Object.fromEntries((m.switches || []).map(s => [s.id, s]));
      console.log(`MAP ${mode} ${m.normalizedName || m.name}`);
      for (const e of m.extracts) {
        const keys = Object.keys(e).filter(k => !['position', 'outline', 'top', 'bottom', 'id', 'name'].includes(k));
        const ex = {}; for (const k of keys) ex[k] = e[k];
        console.log(`  EXTRACT ${JSON.stringify(e.name)} ${JSON.stringify(ex).slice(0, 600)}`);
      }
      for (const s of m.switches || []) {
        const keys = Object.keys(s).filter(k => !['position'].includes(k));
        const ex = {}; for (const k of keys) ex[k] = s[k];
        console.log(`  SWITCH ${JSON.stringify(ex).slice(0, 600)}`);
      }
    }
    // What the app shows for each extract after its own fixes.
    const { data: maps } = await td.getMaps(mode);
    for (const m of maps) for (const e of m.extracts || []) if (e.switches || e.pay) console.log(`SHOWN ${mode} ${m.normalizedName} ${JSON.stringify(e.name)} ${e.faction} switches=${JSON.stringify(e.switches || [])} pay=${e.pay ? `${e.pay.count} ${e.pay.name || e.pay.id}` : '-'}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
