'use strict';
// Prints how many players tarkov.dev lists for each map, mode by mode, so the number in the side panel can be checked
// against current guides. Usage: node tools/players-probe.js
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-players', log: { warn() {} } });
  for (const mode of ['regular', 'pve', 'regular_season', 'pvp-season', 'season', 'seasonal']) {
    const raw = await td.getJsonSet(`${mode}/maps`).catch(e => console.log(`MODE ${mode}: ${e.message}`));
    if (raw) for (const m of Object.values(raw.maps || raw)) if (m?.normalizedName) console.log(`PLAYERS ${mode} ${m.normalizedName} players=${JSON.stringify(m.players)} minutes=${m.raidDuration} levels=${m.minPlayerLevel}-${m.maxPlayerLevel} keys=${Object.keys(m).filter(k => /player|max|min|pmc|scav/i.test(k))}`);
  }
})();
