'use strict';
// In-raid loot checks: which unfinished quests and which hideout upgrades still want an item.

const DONE = new Set(['done', 'failed']);

// Builds itemId -> [{ kind: 'quest', task, taskId, count, fir, active } | { kind: 'hideout', station, level, count }].
// Some quests exist once for BEAR and once for USEC under the same name. Keep one of each pair:
// none if either is done, else the one you have started, else the first.
function oneFactionEach(tasks, progress = {}) {
  const twins = new Map();
  for (const t of tasks) {
    if (!t?.name || !t.factionName || t.factionName === 'Any') continue;
    if (!twins.has(t.name)) twins.set(t.name, []);
    twins.get(t.name).push(t);
  }
  const skip = new Set();
  for (const list of twins.values()) {
    if (list.length < 2) continue;
    const done = list.some(t => DONE.has(progress[t.id]));
    const keep = done ? null : (list.find(t => progress[t.id] === 'active') || list[0]);
    for (const t of list) if (t !== keep) skip.add(t);
  }
  return tasks.filter(t => !skip.has(t));
}

function needsIndex(tasks = [], progress = {}, hideout = []) {
  const idx = new Map();
  const add = (id, need) => { if (!idx.has(id)) idx.set(id, []); idx.get(id).push(need); };
  for (const t of oneFactionEach(tasks, progress)) {
    if (!t?.id || DONE.has(progress[t.id])) continue;
    const handIn = new Set();
    const objs = t.objectives || [];
    // An objective that lists several items wants any of them (any rig, any backpack), so its count is
    // shared: each item carries the same group, and the Needed items tab shows the group once.
    const need = (o, oi, what) => {
      const list = (o.items || []).filter(it => it?.id);
      const group = list.length > 1 ? { key: `${t.name}#${oi}`, size: list.length, label: o.description || '' } : null;
      for (const it of list) {
        if (handIn.has(it.id) && !group) continue;
        if (!group) handIn.add(it.id);
        add(it.id, { kind: 'quest', task: t.name, taskId: t.id, count: Number(o.count) || 1, fir: !!o.foundInRaid, active: progress[t.id] === 'active', what, ...(group ? { group } : {}) });
      }
      if (group) for (const it of list) handIn.add(it.id);
    };
    objs.forEach((o, oi) => { if (o.type === 'giveItem' || o.type === 'plantItem') need(o, oi, o.type === 'plantItem' ? 'plant' : 'hand in'); });
    // "Find" objectives that have no matching hand-in still need the item found.
    objs.forEach((o, oi) => {
      if (o.type !== 'findItem') return;
      const rest = { ...o, items: (o.items || []).filter(it => it?.id && !handIn.has(it.id)) };
      if (rest.items.length) need(rest, oi, 'find');
    });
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

module.exports = { oneFactionEach, needsIndex, withNeeds, popupText };
