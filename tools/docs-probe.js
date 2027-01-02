'use strict';
// Battle pass document spots in tarkov.dev's open data: how many each season has per map, and (for the maps named)
// where each is. Usage: node tools/docs-probe.js [map,map] ; DOCS_MODE=pvp-season by default.
const { TarkovDev } = require('../lib/tarkovdev');
const { docTypes, SEASONS } = require('../lib/bpdocs');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-docs-probe', log: { warn() {} } });
  const mode = process.env.DOCS_MODE || 'pvp-season', want = (process.argv[2] || '').split(',').filter(Boolean);
  // What tarkov.dev says about the season itself, such as its battle pass, if anything.
  const season = await td.getJsonSet('pvp-season/season');
  for (const [k, v] of Object.entries(season || {})) console.log(`SEASON ${k}: ${JSON.stringify(v).slice(0, k === 'perks' ? 80 : 6000)}`);
  const { data: maps } = await td.getMaps(mode);
  const { data } = await td.getItems(mode);
  const types = new Map(docTypes(data.items || data).map(t => [t.id, t]));
  console.log(`TYPES ${[...types.values()].map(t => `${t.name}=${t.season}`).join('; ')}`);
  for (const m of maps) {
    const spots = (m.looseLoot || []).map(s => ({ p: s.position, t: s.items.map(i => types.get(i)).filter(Boolean) })).filter(s => s.t.length);
    const n = SEASONS.map(s => `S${s.season}=${spots.filter(x => x.t.some(t => t.season === s.season)).length}`).join(' ');
    console.log(`DOCS ${m.normalizedName} ${n} pmcSpawns=${m.pmcSpawns.length} extracts=${m.extracts.length}`);
    if (!want.includes(m.normalizedName)) continue;
    for (const s of spots) console.log(`D ${m.normalizedName} ${[s.p.x, s.p.y, s.p.z].map(v => v.toFixed(1)).join(',')} ${s.t.map(t => `${t.shortName}/S${t.season}`).join('+')}`);
    for (const e of [...(m.extracts || []), ...(m.transits || [])]) if (e.position) console.log(`E ${m.normalizedName} ${[e.position.x, e.position.y, e.position.z].map(v => v.toFixed(1)).join(',')} ${e.code || 'transit'} ${e.name || e.map || ''} ${e.faction || ''}`);
    for (const b of (m.bosses || []).filter(b => /untar|un_|peacekeeper|un soldier/i.test(`${b.key} ${b.name}`))) for (const l of b.locations) for (const q of l.positions.slice(0, 6)) console.log(`UN ${m.normalizedName} ${[q.x, q.y, q.z].map(v => v.toFixed(0)).join(',')} ${l.name}`);
    for (const l of m.locks || []) if (l.position) console.log(`LOCK ${m.normalizedName} ${[l.position.x, l.position.y, l.position.z].map(v => v.toFixed(1)).join(',')} ${l.keyName}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
