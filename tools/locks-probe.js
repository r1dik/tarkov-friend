'use strict';
// Prints each locked door on the maps named (key short name and position), to place locked rooms on drawn floors.
// Usage: node tools/locks-probe.js reserve[,customs]
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-probe', log: { warn() {} } });
  const want = (process.argv[2] || 'reserve').split(',');
  const { data: maps } = await td.getMaps('regular');
  for (const m of maps) if (want.includes(m.normalizedName)) for (const l of m.locks || []) console.log(`LOCK ${m.normalizedName} ${l.key?.shortName || l.key?.name || '-'} ${JSON.stringify(l.position)}`);
})().catch(e => { console.error(e); process.exit(1); });
