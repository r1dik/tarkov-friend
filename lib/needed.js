'use strict';
// One list of every item the open quests and the hideout levels not built yet still want, with
// found-in-raid marked, and the count you said you already have set aside.
// Bryan, Dec 18, picked "Items you still need" from the list of ideas.
const { MONEY } = require('./hideout');

// idx: loot.needsIndex(); items: the item list; have: { itemId: n }.
function neededList(idx, items, have = {}) {
  const byId = new Map(items.map(it => [it.id, it]));
  const out = [];
  for (const [id, uses] of idx) {
    if (MONEY[id]) continue;
    const it = byId.get(id) || {};
    const sum = f => uses.filter(f).reduce((a, u) => a + (Number(u.count) || 1), 0);
    const fir = sum(u => u.kind === 'quest' && u.fir);
    const total = sum(() => true);
    const h = Math.max(0, Number(have[id]) || 0);
    out.push({
      id, name: it.name || id, shortName: it.shortName || '', icon: it.icon || null,
      total, fir, have: h, need: Math.max(0, total - h),
      uses: uses.map(u => (u.kind === 'quest'
        ? { kind: 'quest', task: u.task, taskId: u.taskId, count: u.count, fir: !!u.fir, active: !!u.active, what: u.what }
        : { kind: 'hideout', station: u.station, level: u.level, count: u.count })),
    });
  }
  return out.sort((a, b) => b.need - a.need || a.name.localeCompare(b.name));
}

module.exports = { neededList };
