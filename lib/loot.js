'use strict';
// In-raid loot checks: which unfinished quests and which hideout upgrades still want an item.

const DONE = new Set(['done', 'failed']);

// Builds itemId -> [{ kind: 'quest', task, taskId, count, fir, active } | { kind: 'hideout', station, level, count }].
function needsIndex(tasks = [], progress = {}, hideout = []) {
  const idx = new Map();
  const add = (id, need) => { if (!idx.has(id)) idx.set(id, []); idx.get(id).push(need); };
  for (const t of tasks) {
    if (!t?.id || DONE.has(progress[t.id])) continue;
    const handIn = new Set();
    const objs = t.objectives || [];
    for (const o of objs) {
      if (o.type !== 'giveItem' && o.type !== 'plantItem') continue;
      for (const it of o.items || []) {
        if (!it?.id || handIn.has(it.id)) continue;
        handIn.add(it.id);
        add(it.id, { kind: 'quest', task: t.name, taskId: t.id, count: Number(o.count) || 1, fir: !!o.foundInRaid, active: progress[t.id] === 'active', what: o.type === 'plantItem' ? 'plant' : 'hand in' });
      }
    }
    // "Find" objectives that have no matching hand-in still need the item found.
    for (const o of objs) {
      if (o.type !== 'findItem') continue;
      for (const it of o.items || []) {
        if (!it?.id || handIn.has(it.id)) continue;
        handIn.add(it.id);
        add(it.id, { kind: 'quest', task: t.name, taskId: t.id, count: Number(o.count) || 1, fir: !!o.foundInRaid, active: progress[t.id] === 'active', what: 'find' });
      }
    }
  }
  for (const lv of hideout || []) {
    for (const it of lv.items || []) add(it.id, { kind: 'hideout', station: lv.station, level: lv.level, count: it.count });
  }
  // Quests you have running first, then the rest; hideout after quests.
  for (const list of idx.values()) list.sort((a, b) => (a.kind === b.kind ? (b.active ? 1 : 0) - (a.active ? 1 : 0) : a.kind === 'quest' ? -1 : 1));
  return idx;
}

// Adds price per slot and the quest/hideout needs to stash.value() results.
function withNeeds(results, items, idx) {
  const byId = new Map(items.map(it => [it.id, it]));
  return results.map(r => {
    const it = byId.get(r.id);
    const slots = Math.max(1, (it?.w || 1) * (it?.h || 1));
    const needs = (idx.get(r.id) || []).slice(0, 8);
    return { ...r, w: it?.w || 1, h: it?.h || 1, slots, perSlot: Math.round(r.total / slots), needs, needTotal: (idx.get(r.id) || []).length };
  });
}

// One short line per item for the popup next to the mouse.
function popupText(r) {
  const fmt = n => `₽${Math.round(n).toLocaleString('en-US')}`;
  const parts = [r.name || 'Unknown item', `${fmt(r.total)}${r.slots > 1 ? ` (${fmt(r.perSlot)} a slot)` : ''}`];
  const q = r.needs.filter(n => n.kind === 'quest');
  const h = r.needs.filter(n => n.kind === 'hideout');
  if (q.length) parts.push(`Quest: ${q[0].task}${q[0].fir ? ' (FIR)' : ''}${q.length > 1 ? ` +${q.length - 1}` : ''}`);
  if (h.length) parts.push(`Hideout: ${h[0].station} ${h[0].level}${h.length > 1 ? ` +${h.length - 1}` : ''}`);
  return parts.join('|');
}

module.exports = { needsIndex, withNeeds, popupText };
