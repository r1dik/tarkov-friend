'use strict';
// What tarkov.dev's open data has around a spot, to place something a guide only describes: containers, loose loot,
// locks, extracts, transits, quest zones and old document spots, by game metres. Also items by name.
// Usage: NEAR='map:x,z,metres;map:...' ITEMS='word|word' node tools/near-probe.js
const { TarkovDev } = require('../lib/tarkovdev');
const { docTypes } = require('../lib/bpdocs');
(async () => {
  const [spots, words] = (process.env.SHOTS || '').split('#');
  const near = process.env.NEAR || spots || '', names = process.env.ITEMS || words || '';
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-near-probe', log: { warn() {} } });
  const { data: maps } = await td.getMaps('pvp-season'), { data: { items } } = await td.getItems('pvp-season'), { data: tasks } = await td.getTasks('pvp-season');
  const set = await td.getJsonSet('pvp-season/maps'), raw = set.data ?? set, rawMaps = Object.values(raw.maps || {}); // every container, not only the safes the app keeps
  const name = new Map(items.map(i => [i.id, i.shortName])), docs = new Set(docTypes(items).map(t => t.id));
  const p3 = p => `${p.x.toFixed(1)},${(p.y ?? 0).toFixed(1)},${p.z.toFixed(1)}`;
  for (const n of near.split(';').filter(Boolean)) {
    const [mapName, at] = n.split(':'), [x, z, r] = at.split(',').map(Number), m = maps.find(y => y.normalizedName === mapName);
    const here = p => p && Math.hypot(p.x - x, p.z - z) <= r;
    console.log(`N== ${n}`);
    const say = (k, p, t) => { if (here(p)) console.log(`N ${k} ${p3(p)} ${t}`); };
    for (const l of rawMaps.find(y => y.normalizedName === mapName)?.lootContainers || []) say('BOX', l.position, raw.lootContainers?.[l.lootContainer]?.normalizedName || l.lootContainer);
    for (const s of m.looseLoot || []) { const d = s.items.filter(i => docs.has(i)).length; say(d ? 'DOC' : 'LOOSE', s.position, d ? `${s.items.length} kinds` : `${s.items.length}: ${s.items.slice(0, 4).map(i => name.get(i)).join(', ')}`); }
    for (const l of m.locks || []) say('LOCK', l.position, l.keyName);
    for (const e of m.extracts || []) say('EXIT', e.position, `${e.name} ${e.code || ''} ${e.faction || ''}`);
    for (const e of m.transits || []) say('TRANSIT', e.position, e.description);
    for (const b of m.bosses || []) for (const l of b.locations) for (const p of l.positions) say('BOSS', p, `${b.name} ${l.name}`);
    for (const t of tasks) for (const o of t.objectives || []) {
      for (const q of o.zones || []) if (q.map?.normalizedName === mapName) say('QUEST', q.position, `${o.description} ${q.id}`);
      for (const q of o.possibleLocations || []) if (q.map?.normalizedName === mapName) for (const p of q.positions) say('QITEM', p, o.description);
    }
  }
  if (names) for (const i of items) if (new RegExp(names, 'i').test(i.name)) console.log(`ITEM ${i.id} ${i.name} | ${i.shortName}`);
  for (const m of maps) for (const t of m.transits || []) if (t.position && /woods|end of/i.test(t.description || '')) console.log(`TR ${m.normalizedName} ${t.description} ${p3(t.position)}`);
  const eol = maps.find(m => m.normalizedName === 'end-of-the-line');
  console.log(`EOL ${JSON.stringify({ ...eol, pmcSpawns: eol?.pmcSpawns?.length, looseLoot: eol?.looseLoot?.length }).slice(0, 6000)}`);
})().catch(e => { console.error(e); process.exit(1); });
