'use strict';
// What tarkov.dev's open data says stands where, to check the names on the map: the soldiers' and bosses' zones,
// extracts, locks and switches of the maps named. Usage: node tools/places-probe.js map,map
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-places-probe', log: { warn() {} } });
  const want = (process.argv[2] || '').split(',').filter(Boolean);
  const { data: maps } = await td.getMaps(process.env.PLACES_MODE || 'pvp-season');
  const r = Math.round;
  for (const m of maps) {
    if (want.length && !want.includes(m.normalizedName)) continue;
    console.log(`P== ${m.normalizedName}`);
    for (const b of m.bosses || []) for (const l of b.locations) if (l.positions.length) console.log(`PB ${b.key} | ${l.name} ${r(l.chance * 100)}% | ${l.positions.slice(0, 5).map(p => `${r(p.x)},${r(p.y)},${r(p.z)}`).join(' ')}`);
    for (const e of m.extracts || []) if (e.position) console.log(`PE ${e.name} (${e.faction}) ${r(e.position.x)},${r(e.position.y)},${r(e.position.z)}`);
    for (const e of m.transits || []) if (e.position) console.log(`PT ${e.description} ${r(e.position.x)},${r(e.position.y)},${r(e.position.z)}`);
    const locks = new Map(); for (const l of m.locks || []) if (l.position) locks.set(l.keyName, [...(locks.get(l.keyName) || []), `${r(l.position.x)},${r(l.position.y)},${r(l.position.z)}`]);
    for (const [k, v] of locks) console.log(`PL ${k} ${v.slice(0, 4).join(' ')}`);
    for (const s of m.switches || []) if (s.position) console.log(`PS ${s.name} ${r(s.position.x)},${r(s.position.y)},${r(s.position.z)}`);
  }
  // Quest zones that name a place, on the maps without a list of names.
  const { data } = await td.getTasks(process.env.PLACES_MODE || 'pvp-season');
  const ids = new Map(maps.map(m => [m.id, m.normalizedName]));
  for (const t of data.tasks || data) for (const o of t.objectives || []) for (const z of o.zones || []) {
    const n = z.map?.normalizedName || ids.get(z.map?.id);
    if (z.position && want.includes(n)) console.log(`PQ ${n} ${r(z.position.x)},${r(z.position.y)},${r(z.position.z)} ${o.description}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
