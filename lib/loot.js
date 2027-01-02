'use strict';
// In-raid loot checks: which unfinished quests and which hideout upgrades still want an item.

const DONE = new Set(['done', 'failed']);

// Builds itemId -> [{ kind: 'quest', task, taskId, count, fir, active } | { kind: 'hideout', station, level, count }].
// Some quests exist once for BEAR and once for USEC under the same name. Keep one of each pair:
// none if either is done, else the one you have started, else the first. keepDone: the done one stays, for a list that
// shows finished quests too.
function oneFactionEach(tasks, progress = {}, { keepDone = false } = {}) {
  const twins = new Map();
  for (const t of tasks) {
    if (!t?.name || !t.factionName || t.factionName === 'Any') continue;
    if (!twins.has(t.name)) twins.set(t.name, []);
    twins.get(t.name).push(t);
  }
  const skip = new Set();
  for (const list of twins.values()) {
    if (list.length < 2) continue;
    const done = list.find(t => DONE.has(progress[t.id]));
    const keep = done ? (keepDone ? done : null) : (list.find(t => progress[t.id] === 'active') || list[0]);
    for (const t of list) if (t !== keep) skip.add(t);
  }
  return tasks.filter(t => !skip.has(t));
}

// all: quests already done or failed count too, and each need carries its step (o). The Item uses tab shows those.
function needsIndex(tasks = [], progress = {}, hideout = [], { all = false } = {}) {
  const idx = new Map();
  const add = (id, need) => { if (!idx.has(id)) idx.set(id, []); idx.get(id).push(need); };
  for (const t of oneFactionEach(tasks, progress, { keepDone: all })) {
    if (!t?.id || (!all && DONE.has(progress[t.id]))) continue;
    const handIn = new Set();
    const mine = new Map(); // this quest's needs by item, found in raid or not, and what for
    const objs = t.objectives || [];
    // A step that's only there to finish faster asks for the same item again, not for another one.
    const wants = o => o.type === 'giveItem' || o.type === 'plantItem';
    const extra = o => o.optional && (o.items || []).some(it => objs.some(x => x !== o && wants(x) && !x.optional && (x.items || []).some(y => y?.id === it?.id)));
    // An objective that lists several items wants any of them (any rig, any backpack), so its count is
    // shared: each item carries the same group, and the Needed items tab shows the group once.
    const need = (o, oi, what) => {
      const list = (o.items || []).filter(it => it?.id);
      const group = list.length > 1 ? { key: `${t.name}#${oi}`, size: list.length, label: o.description || '' } : null;
      for (const it of list) {
        const n = Number(o.count) || 1, k = `${it.id} ${!!o.foundInRaid} ${what}`;
        if (!group) {
          // Three cameras at three places are three steps of one each: the quest needs three.
          if (mine.has(k)) { if (what !== 'find') mine.get(k).count += n; continue; }
          handIn.add(it.id);
        }
        const x = { kind: 'quest', task: t.name, taskId: t.id, count: n, fir: !!o.foundInRaid, active: progress[t.id] === 'active', what, ...(group ? { group } : {}), ...(all ? { o } : {}) };
        if (!group) mine.set(k, x);
        add(it.id, x);
      }
      if (group) for (const it of list) handIn.add(it.id);
    };
    // "Any Electronics item": no list of which ones, so it's a line of its own on Needed items and no single item's need.
    const loose = new Map();
    for (const o of objs) if (wants(o) && o.itemsText && !(o.items || []).length) loose.set(o.itemsText, [...(loose.get(o.itemsText) || []), o]);
    for (const [text, l] of loose) {
      const key = `${t.name}#${text}`;
      add(`text:${key}`, { kind: 'quest', task: t.name, taskId: t.id, count: l.reduce((n, o) => n + (Number(o.count) || 1), 0), fir: l.some(o => o.foundInRaid), active: progress[t.id] === 'active', what: l[0].type === 'plantItem' ? 'plant' : 'hand in', group: { key, size: 0, label: text } });
    }
    objs.forEach((o, oi) => { if (wants(o) && !extra(o)) need(o, oi, o.type === 'plantItem' ? 'plant' : 'hand in'); });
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
  // Quests you have running first, then the rest, ones that want this very item before "any of these"; hideout after quests.
  for (const list of idx.values()) list.sort((a, b) => (a.kind === b.kind ? (b.active ? 1 : 0) - (a.active ? 1 : 0) || (a.group ? 1 : 0) - (b.group ? 1 : 0) : a.kind === 'quest' ? -1 : 1));
  return idx;
}

// How many of one item are wanted in all, from its whole list of needs. "Any of these" steps share their count
// with other items, so they are only counted as quests (any), never added to the number. have: how many he said
// he has set aside (Needed items tab); the game's log doesn't tell what he has handed in already.
function wanted(list = [], have = 0) {
  const own = list.filter(n => n.kind === 'quest' && !n.group), shared = list.filter(n => n.kind === 'quest' && n.group);
  const sum = l => l.reduce((a, n) => a + n.count, 0);
  const ids = new Set(own.map(n => n.taskId));
  // The quest named on the line: every step of it, found in raid or not.
  const top = list.find(n => n.kind === 'quest');
  const steps = top ? (top.group ? shared : own).filter(n => n.taskId === top.taskId && n.group?.size === top.group?.size) : [];
  const hideout = sum(list.filter(n => n.kind === 'hideout')), quest = sum(own);
  return {
    first: top ? { task: top.task, count: sum(steps), fir: sum(steps.filter(n => n.fir)), any: !!top.group } : null,
    quests: ids.size, quest, fir: sum(own.filter(n => n.fir)),
    any: new Set(shared.map(n => n.taskId).filter(id => !ids.has(id))).size,
    hideout, have, left: Math.max(0, quest + hideout - have),
  };
}

// Adds price per slot, the quest/hideout needs and the character's allergies to stash.value() results.
function withNeeds(results, items, idx, allergic = new Set(), have = {}) {
  const byId = new Map(items.map(it => [it.id, it]));
  return results.map(r => {
    const it = byId.get(r.id);
    const slots = Math.max(1, (it?.w || 1) * (it?.h || 1));
    const all = idx.get(r.id) || [], needs = [...all.filter(n => n.kind === 'quest').slice(0, 8), ...all.filter(n => n.kind === 'hideout').slice(0, 4)];
    return { ...r, w: it?.w || 1, h: it?.h || 1, slots, perSlot: Math.round(r.total / slots), needs, needTotal: (idx.get(r.id) || []).length, want: wanted(idx.get(r.id), Math.max(0, Number(have[r.id]) || 0)), ...(allergic.has(r.id) ? { allergic: true } : {}) };
  });
}

// The traders this character can't sell to yet: ones a quest opens (tarkov.dev lists it among the quest's rewards),
// while that quest isn't done and nothing else shows he has them, like a level set or a quest of theirs. With no
// quests known at all there's nothing to go by, and every trader counts as open.
function lockedTraders(tasks = [], progress = {}, levels = {}) {
  const locked = new Set();
  if (!Object.keys(progress).length) return locked;
  const openers = new Map();
  for (const t of tasks) for (const name of t?.rewards?.traders || []) openers.set(name, [...(openers.get(name) || []), t]);
  for (const [name, list] of openers) {
    const own = tasks.filter(t => t?.trader?.name === name);
    if (list.some(t => progress[t.id] === 'done') || own.some(t => progress[t.id]) || own.some(t => (levels[t.trader.id] || 1) > 1)) continue;
    locked.add(name);
  }
  return locked;
}

// A few short lines for the popup next to the mouse: name, who pays the most and how much, what still needs it.
function popupText(r) {
  const fmt = n => `₽${Math.round(n).toLocaleString('en-US')}`;
  const who = w => (w === 'flea' ? 'Flea market' : w);
  const price = `${fmt(r.total)}${r.slots > 1 ? ` (${fmt(r.perSlot)} a slot)` : ''}`;
  const parts = [r.name || 'Unknown item'];
  if (r.sellTo === 'flea' || r.sellTo === 'trader') parts.push(`${r.sellTo === 'flea' ? 'Flea market' : [r.trader, ...(r.also || [])].join(' or ')}: ${price}`);
  else if (r.sellTo === 'none') parts.push('Nobody buys it now');
  else parts.push(price);
  if (r.later) parts.push(`${who(r.later.who)}: ${fmt(r.later.each * r.count)} ${r.later.level ? `from level ${r.later.level}` : 'once unlocked'}`);
  if (r.allergic) parts.unshift("ALLERGIC: don't use it");
  const h = r.needs.filter(n => n.kind === 'hideout');
  const w = r.want, some = (n, fir) => (!fir ? `${n}` : fir === n ? `${n} FIR` : `${n} (${fir} FIR)`);
  if (w?.first) {
    parts.push(`Quest: ${w.first.any ? 'counts toward ' : ''}${some(w.first.count, w.first.fir)} for ${w.first.task}`);
    const any = w.any - (w.first.any ? 1 : 0), more = any > 0 ? `${any} that take${any === 1 ? 's' : ''} other items too` : '';
    if (w.quests > 1) parts.push(`All ${w.quests} quests: ${some(w.quest, w.fir)}${more ? `, +${more}` : ''}`);
    else if (more) parts.push(`+${any === 1 ? '1 quest' : `${any} quests`} that take${any === 1 ? 's' : ''} other items too`);
  }
  if (h.length) parts.push(`Hideout: ${h[0].count} for ${h[0].station} ${h[0].level}${w && w.hideout > h[0].count ? `, ${w.hideout} in all` : ''}`);
  if (w?.have && (w.quest || w.hideout)) parts.push(`Set aside: ${w.have}, ${w.left ? `${w.left} to go` : 'enough'}`);
  return parts.join('|');
}

module.exports = { oneFactionEach, needsIndex, wanted, withNeeds, lockedTraders, popupText };
