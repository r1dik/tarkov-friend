'use strict';
// Quests that ask for one item in more than one hand-in or plant step, and the counts of the most wanted items,
// so the "how many" on the loot check can be checked against tarkov.dev. Usage: node tools/need-probe.js
const { TarkovDev } = require('../lib/tarkovdev');
const { needsIndex, withNeeds, popupText } = require('../lib/loot');
const { value } = require('../lib/stash');
(async () => {
  const td = new TarkovDev({ cacheDir: require('os').tmpdir() + '/tf-need-probe', log: { warn() {} } });
  for (const mode of ['pvp-season', 'regular']) {
    const { data: tasks } = await td.getTasks(mode);
    const { data: { items } } = await td.getItems(mode);
    const name = new Map(items.map(i => [i.id, i.shortName]));
    for (const t of tasks) {
      const by = new Map();
      for (const o of t.objectives || []) if (o.type === 'giveItem' || o.type === 'plantItem') for (const it of o.items || []) by.set(it.id, [...(by.get(it.id) || []), o]);
      const twice = [...by].filter(([, l]) => l.length > 1);
      if (twice.length) console.log(`TWICE ${mode} ${t.name}: ${twice.slice(0, 3).map(([id, l]) => `${name.get(id)} ${l.map(o => `${o.type} ${o.count}${o.foundInRaid ? ' FIR' : ''}${o.optional ? ' optional' : ''} of ${o.items.length} "${o.description}"`).join(' | ')}`).join(' ;; ')}${twice.length > 3 ? ` and ${twice.length - 3} more items` : ''}`);
    }
    const idx = needsIndex(tasks, {}, []);
    for (const s of ['LEDX', 'GPU', 'Salewa', 'Paracord', '0.2BTC', 'WI-FI', 'Flash drive', 'Gphone', 'GasAn']) for (const [id, l] of idx) if (name.get(id) === s) console.log(`NEED ${mode} ${s}: ${l.map(n => `${n.task} ${n.count}${n.fir ? ' FIR' : ''}${n.group ? ` any of ${n.group.size}` : ''}`).join(', ')}`);
    // What the popup by the mouse says for them.
    const { data: { flea } } = await td.getItems(mode), hideout = (await td.getHideout(mode)).data;
    const full = needsIndex(tasks, {}, hideout);
    for (const s of ['LEDX', 'GPU', 'Salewa', 'Paracord', '0.2BTC', 'Camera', 'Flash drive', 'GasAn', 'Bolts']) {
      const it = items.find(i => name.get(i.id) === s && full.has(i.id));
      if (it) console.log(`POPUP ${mode} ${popupText(withNeeds(value(items, flea, { playerLevel: 30 }, [{ id: it.id, count: 1 }]), items, full)[0])}`);
    }
    const longest = items.filter(i => full.has(i.id)).map(i => popupText(withNeeds(value([i], flea, { playerLevel: 1 }, [{ id: i.id, count: 1 }]), [i], full, new Set([i.id]), { [i.id]: 1 })[0])).sort((a, b) => b.length - a.length)[0];
    console.log(`LONGEST ${longest.length} ${longest}`);
  }
})().catch(e => { console.error(e); process.exit(1); });
