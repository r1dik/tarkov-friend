'use strict';
// One list of every item the open quests and the hideout levels not built yet still want, with
// found-in-raid marked, and the count you said you already have set aside.
// The user, Dec 18, picked "Items you still need" from the list of ideas.
const { MONEY } = require('./hideout');

// idx: loot.needsIndex(); items: the item list; have: { itemId: n }.
function neededList(idx, items, have = {}) {
  const byId = new Map(items.map(it => [it.id, it]));
  const out = [];
  const groups = new Map();
  const questUse = u => ({ kind: 'quest', task: u.task, taskId: u.taskId, count: u.count, fir: !!u.fir, active: !!u.active, what: u.what });
  const row = (id, it, uses, extra = {}) => {
    const sum = f => uses.filter(f).reduce((a, u) => a + (Number(u.count) || 1), 0);
    const total = sum(() => true);
    const h = Math.max(0, Number(have[id]) || 0);
    return {
      id, name: it.name || id, shortName: it.shortName || '', icon: it.icon || null,
      total, fir: sum(u => u.kind === 'quest' && u.fir), have: h, need: Math.max(0, total - h),
      uses: uses.map(u => (u.kind === 'quest' ? questUse(u) : { kind: 'hideout', station: u.station, level: u.level, count: u.count })),
      ...extra,
    };
  };
  for (const [id, all] of idx) {
    if (MONEY[id]) continue;
    const it = byId.get(id) || {};
    // "Any of these" needs are listed once as their own row, not under every item that fits.
    for (const u of all) {
      if (!u.group) continue;
      const g = groups.get(u.group.key) || { use: u, items: [] };
      if (u.group.size) g.items.push(it.name || id); // 0: only told in words which ones do
      if (!g.icon && it.icon) g.icon = it.icon;
      groups.set(u.group.key, g);
    }
    const uses = all.filter(u => !u.group);
    if (uses.length) out.push(row(id, it, uses));
  }
  for (const [key, g] of groups) {
    const id = `any:${key}`;
    const n = g.items.length;
    const label = String(g.use.group.label || '').trim();
    const name = label || `Any of ${n} items`;
    out.push(row(id, { name, icon: g.icon }, [g.use], { group: true, anyOf: g.items.slice().sort().slice(0, 6), anyCount: n }));
  }
  return out.sort((a, b) => b.need - a.need || a.name.localeCompare(b.name));
}

module.exports = { neededList };
