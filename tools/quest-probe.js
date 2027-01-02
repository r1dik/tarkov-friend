'use strict';
// Season 2's own quests in tarkov.dev's data, if it has them yet: how many quests each mode has, the ones only one mode
// has, and every quest whose name or id matches the words given. Also the maps, traders and season it lists.
// Usage: node tools/quest-probe.js [words split by |]
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-quest-probe', log: { warn() {} } });
  const want = new RegExp(process.argv[2] || 'guiding hand|retreat|untar|peace begins|lay the cable|rerouting|reshaping', 'i');
  const by = {};
  for (const mode of ['regular', 'pve', 'pvp-season']) by[mode] = (await td.getTasks(mode)).data;
  for (const [mode, l] of Object.entries(by)) {
    console.log(`QUESTS ${mode} ${l.length}`);
    const others = new Set(Object.entries(by).filter(([m]) => m !== mode).flatMap(([, x]) => x.map(t => t.id)));
    const only = l.filter(t => !others.has(t.id));
    console.log(`ONLY ${mode} ${only.length}: ${only.map(t => `${t.name} (${t.trader?.name})`).join('; ')}`);
  }
  for (const mode of ['pvp-season', 'regular']) for (const t of by[mode].filter(t => want.test(t.name) || want.test(t.normalizedName || '')))
    console.log(`T ${mode} ${JSON.stringify(t)}`);
  // One quest in full, so quests added by hand get the same fields.
  for (const n of ['Introduction', 'Signal - Part 1', 'Pathfinder']) { const t = by['pvp-season'].find(x => x.name === n); if (t) console.log(`SAMPLE ${JSON.stringify(t)}`); }
  console.log(`TRADERS ${[...new Map(by['pvp-season'].map(t => [t.trader?.id, t.trader?.name]))].map(x => x.join('=')).join(' ')}`);
  console.log(`NEWEST ${by['pvp-season'].map(t => [t.id, t.name]).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 25).map(x => x.join(' ')).join('; ')}`);
  console.log(`SEASON ${JSON.stringify(await td.getSeason?.().catch(e => String(e)))}`);
})().catch(e => { console.error(e); process.exit(1); });
