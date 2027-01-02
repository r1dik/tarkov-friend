'use strict';
// Where each kind of part sits on every gun picture, for the Gunsmith tab's picture of a gun (public/gunpoints.js).
// The spots on each gun's standard build are read off by eye (tools/gun-marks.json); this carries them over to the gun's other
// ready-made builds by finding the same receiver in their pictures. Prints numbers only. Run in the trace workflow
// (capture=test, maps="tools/gun-points.js", boxes empty). Usage: node tools/gun-points.js [gun name filter]
const fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const { TarkovDev } = require('../lib/tarkovdev');
(async () => {
  const only = process.argv.slice(2).find(a => !/^http|chrom/.test(a)) || '';
  const td = new TarkovDev({ cacheDir: os.tmpdir() + '/tf-probe', log: { warn() {} } });
  const raw = await td.getJsonSet('regular/items'), all = Object.values(raw.items);
  const type = i => i.properties?.propertiesType, base = k => (typeof k.properties.baseItem === 'string' ? k.properties.baseItem : k.properties.baseItem?.id);
  const guns = all.filter(i => type(i) === 'ItemPropertiesWeapon' && i.properties.slots?.length).sort((a, b) => a.shortName.localeCompare(b.shortName, 'en'));
  const kits = all.filter(i => type(i) === 'ItemPropertiesPreset');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guns-')), list = [];
  guns.forEach((g, n) => { if (!g.shortName.includes(only)) return; const mine = kits.filter(k => base(k) === g.id), std = mine.find(k => k.id === g.properties.defaultPreset) || g;
    for (const k of [std, ...mine.filter(k => k !== std)]) list.push({ gun: g.id, n, id: k.id, name: k === std ? g.shortName : `${g.shortName} ${k.name.replace(g.name, '').trim()}`, std: k === std, cells: k.width, url: k.image512pxLink }); });
  for (let i = 0; i < list.length; i += 12) await Promise.all(list.slice(i, i + 12).map(async x => { fs.writeFileSync(path.join(dir, `${x.id}.webp`), Buffer.from(await (await fetch(x.url)).arrayBuffer())); }));
  fs.writeFileSync(path.join(dir, 'list.json'), JSON.stringify(list));
  spawnSync('pip', ['install', '-q', 'opencv-python-headless', 'numpy'], { stdio: 'inherit' });
  process.exitCode = spawnSync('python3', [path.join(__dirname, 'gun-points.py'), dir], { stdio: 'inherit' }).status;
})().catch(e => { console.error(e); process.exit(1); });
