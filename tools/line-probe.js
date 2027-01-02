'use strict';
// Prints every spot tarkov.dev has on one map (extracts, spawns, bosses, locks, switches, loot), raw, so a drawing can be
// lined up with them. Usage: node tools/line-probe.js (MAP=end-of-the-line)
const { TarkovDev } = require('../lib/tarkovdev');
const want = process.env.MAP || 'end-of-the-line';
const r = v => Math.round(v * 10) / 10, at = p => (p ? [r(p.x), r(p.y), r(p.z)] : null);
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-line', log: { warn() {} } });
  for (const mode of ['regular', 'pvp-season']) {
    const raw = await td.getJsonSet(`${mode}/maps`);
    const m = Object.values(raw?.maps || raw || {}).find(x => x?.normalizedName === want);
    if (!m) { console.log('NO MAP', mode); continue; }
    console.log('KEYS', mode, Object.keys(m).join(','));
    for (const k of Object.keys(m)) {
      if (!Array.isArray(m[k])) { console.log('FIELD', k, JSON.stringify(m[k]).slice(0, 300)); continue; }
      console.log('LIST', k, m[k].length);
      if (mode === 'pvp-season' && k !== 'extracts' && k !== 'transits') continue;
      for (const o of m[k]) console.log('  ' + k, JSON.stringify(o, (key, v) => (typeof v === 'number' ? r(v) : v)).slice(0, 1500));
    }
  }
  const { data: tasks } = await td.getTasks('regular').catch(e => ({ data: [] }));
  for (const t of tasks || []) for (const o of t.objectives || []) if ((o.maps || []).some(x => x.normalizedName === want)) console.log('TASK', t.name, '|', o.description, JSON.stringify(o.zones || o.possibleLocations || []).slice(0, 600));
})().catch(e => { console.error(e); process.exit(1); });
