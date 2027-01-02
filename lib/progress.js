'use strict';
const fs = require('fs');
const path = require('path');
const { STATES: ALLERGY_STATES } = require('./allergies');

// Quest progress, kept per game mode so a PvE profile and a PvP season profile don't mix.
const STATUSES = ['active', 'done', 'failed'];

class Progress {
  constructor(dir) {
    this.dir = dir;
    this.cache = new Map();
  }
  file(mode) { return path.join(this.dir, `progress-${mode}.json`); }
  load(mode) {
    if (this.cache.has(mode)) return this.cache.get(mode);
    let data = { tasks: {}, history: [] };
    try { data = { ...data, ...JSON.parse(fs.readFileSync(this.file(mode), 'utf8')) }; } catch { /* none yet */ }
    this.cache.set(mode, data);
    return data;
  }
  save(mode) {
    const data = this.load(mode);
    data.updatedAt = new Date().toISOString();
    fs.writeFileSync(this.file(mode), JSON.stringify(data, null, 2));
  }
  get(mode) { return this.load(mode).tasks; }
  set(mode, taskId, status, source = 'manual') {
    const data = this.load(mode);
    if (status === null || status === 'none') delete data.tasks[taskId];
    else if (STATUSES.includes(status)) data.tasks[taskId] = status;
    else throw new Error(`bad status ${status}`);
    data.history.push({ taskId, status: status || 'none', source, at: new Date().toISOString() });
    if (data.history.length > 500) data.history.splice(0, data.history.length - 500);
    this.save(mode);
    return data.tasks;
  }
  // Several changes, saved once. changes: [{ taskId, status }]
  setMany(mode, changes, source = 'manual') {
    const data = this.load(mode);
    const at = new Date().toISOString();
    for (const { taskId, status } of changes) {
      if (status === null || status === 'none') delete data.tasks[taskId];
      else if (STATUSES.includes(status)) data.tasks[taskId] = status;
      else throw new Error(`bad status ${status}`);
      data.history.push({ taskId, status: status || 'none', source, at });
    }
    if (data.history.length > 500) data.history.splice(0, data.history.length - 500);
    if (changes.length) this.save(mode);
    return data.tasks;
  }
  // tarkov.dev has quests now that the app had by hand (lib/newquests.js). moved: { ours: theirs }. What he marked on ours
  // goes over, unless theirs has a mark already. Returns the ids of theirs that are new to this character, once each.
  takeOver(mode, moved) {
    const data = this.load(mode), known = new Set(data.tookOver || []);
    const fresh = Object.entries(moved || {}).filter(([, id]) => !known.has(id));
    if (!fresh.length) return [];
    for (const [ours, id] of fresh) {
      if (data.tasks[ours] && !data.tasks[id]) data.tasks[id] = data.tasks[ours];
      delete data.tasks[ours];
      for (const h of data.history || []) if (h.taskId === ours) h.taskId = id; // when and how it was marked stays known
    }
    data.tookOver = [...known, ...fresh.map(([, id]) => id)];
    this.save(mode);
    return fresh.map(([, id]) => id);
  }
  // Hideout levels built: { stationId: level }. Level 0 (or none) is not kept.
  hideout(mode) { return this.load(mode).hideout || {}; }
  setHideout(mode, levels, source = 'manual') {
    const data = this.load(mode);
    const built = { ...(data.hideout || {}) };
    const at = new Date().toISOString();
    for (const [id, lv] of Object.entries(levels || {})) {
      const n = Math.max(0, Math.min(10, Math.round(Number(lv) || 0)));
      if ((built[id] || 0) === n) continue;
      if (n) built[id] = n; else delete built[id];
      data.history.push({ station: id, level: n, source, at });
    }
    if (data.history.length > 500) data.history.splice(0, data.history.length - 500);
    data.hideout = built;
    this.save(mode);
    return built;
  }
  // Items set aside for quests and the hideout: { itemId: count }.
  have(mode) { return this.load(mode).have || {}; }
  // Trader loyalty levels, by trader id (1-4). Unset means not known yet.
  traders(mode) { return this.load(mode).traders || {}; }
  setTraders(mode, levels) {
    const data = this.load(mode);
    const out = { ...(data.traders || {}) };
    for (const [id, lv] of Object.entries(levels || {})) {
      const n = Math.max(0, Math.min(4, Math.round(Number(lv) || 0)));
      if (n) out[id] = n; else delete out[id];
    }
    data.traders = out;
    this.save(mode);
    return out;
  }
  // itemId: one, or a list of ids that are the same item to him.
  setHave(mode, itemId, count) {
    const data = this.load(mode);
    const have = { ...(data.have || {}) };
    const n = Math.max(0, Math.min(1e6, Math.round(Number(count) || 0)));
    for (const id of [itemId].flat()) { if (n) have[id] = n; else delete have[id]; }
    data.have = have;
    this.save(mode);
    return have;
  }
  // The Allergic trait: { itemId: { state: 'allergic' | 'safe', at } }. Items not tried yet aren't kept.
  allergies(mode) { return this.load(mode).allergies || {}; }
  setAllergy(mode, itemId, state) {
    const data = this.load(mode);
    const marks = { ...(data.allergies || {}) };
    if (!state) delete marks[itemId];
    else if (ALLERGY_STATES.includes(state)) marks[itemId] = { state, at: new Date().toISOString() };
    else throw new Error(`bad state ${state}`);
    data.allergies = marks;
    this.save(mode);
    return marks;
  }
  // One-time cultist circle recipes already used: { recipe key: when it was ticked }.
  circle(mode) { return this.load(mode).circle || {}; }
  setCircle(mode, key, done) {
    const data = this.load(mode);
    const ticks = { ...(data.circle || {}) };
    if (done) ticks[key] ||= new Date().toISOString(); else delete ticks[key];
    data.circle = ticks;
    this.save(mode);
    return ticks;
  }
  // Where a quest's status last came from ('manual', 'screenshot', 'log-history', 'game-log', ...).
  lastSource(mode, taskId) {
    const h = this.load(mode).history || [];
    for (let i = h.length - 1; i >= 0; i--) if (h[i].taskId === taskId) return h[i].source;
    return null;
  }
  resetAt(mode) { return this.load(mode).resetAt || null; }
  // A completed task is never set back to active by a replayed "started" log line.
  applyLogEvent(mode, taskId, status) {
    const current = this.get(mode)[taskId];
    if (status === 'active' && current === 'done') return false;
    if (current === status) return false;
    this.set(mode, taskId, status, 'game-log');
    return true;
  }
  // Game-log updates from before this time are ignored for this character.
  logsFrom(mode) { return this.load(mode).logsFrom || null; }
  // Takes off the quests that only the game logs put on this character (manual and picture
  // changes stay), and ignores logs older than `since` from now on. Returns how many came off.
  clearFromLogs(mode, since = new Date().toISOString()) {
    const data = this.load(mode);
    const last = new Map();
    for (const h of data.history || []) if (h.taskId) last.set(h.taskId, h.source);
    const removed = [];
    for (const taskId of Object.keys(data.tasks)) {
      const src = last.get(taskId);
      // No record left means the history was trimmed by a big log import.
      if (src === undefined || src === 'log-history' || src === 'game-log') { delete data.tasks[taskId]; removed.push(taskId); }
    }
    const at = new Date().toISOString();
    for (const taskId of removed) data.history.push({ taskId, status: 'none', source: 'old-logs-cleared', at });
    if (data.history.length > 500) data.history.splice(0, data.history.length - 500);
    data.logsFrom = since;
    data.clearedFromLogs = { removed: removed.length, at, since };
    this.save(mode);
    return removed.length;
  }
  reset(mode) {
    const season = this.load(mode).season;
    this.cache.set(mode, { tasks: {}, history: [], resetAt: new Date().toISOString(), ...(season ? { season } : {}) });
    this.save(mode);
  }
  // Which season this character's progress belongs to: { id, name, start } or null.
  season(mode) { return this.load(mode).season || null; }
  // Splits a character's progress at the moment a season began: what was set from then on is that season's.
  // Quests the log import set say nothing about when they were done, so they go with the old ones and the
  // import reads them again. Trader levels and set-aside items have no dates: they stay only when nothing here is older.
  static since(data, start) {
    const at = h => Date.parse(h.at || '') || 0;
    const last = new Map();
    let older = false;
    for (const h of data.history || []) {
      if (at(h) < start) older = true;
      if (h.taskId) last.set(h.taskId, h); else if (h.station) last.set(h.station, h);
    }
    const dated = id => { const h = last.get(id); return !!h && at(h) >= start; };
    const mine = id => dated(id) && last.get(id).source !== 'log-history';
    const pick = o => Object.fromEntries(Object.entries(o || {}).filter(([id]) => mine(id)));
    const tasks = pick(data.tasks), hideout = pick(data.hideout);
    const all = [...Object.keys(data.tasks || {}), ...Object.keys(data.hideout || {})];
    const marks = Object.entries(data.allergies || {}), allergies = Object.fromEntries(marks.filter(([, m]) => at(m) >= start));
    const ticks = Object.entries(data.circle || {}), circle = Object.fromEntries(ticks.filter(([, when]) => at({ at: when }) >= start));
    const mixed = older || all.some(id => !dated(id)) || marks.length > Object.keys(allergies).length || ticks.length > Object.keys(circle).length;
    const imported = all.some(id => dated(id) && !mine(id));
    return { mixed, imported, tasks, hideout, allergies, circle, history: (data.history || []).filter(h => at(h) >= start && h.source !== 'log-history') };
  }
  // A new PvP season is a new character. season: { id, name, start, end } (start/end in ms or ISO).
  // When a season has begun that this character's progress doesn't belong to, the old progress
  // (quests, hideout, trader levels, set-aside items and the saved profile passed in) is kept in
  // its own file and the character starts with only what was set since the season began, with game logs
  // from before it ignored. The same goes for progress an older version stamped with too early a start.
  // Returns { started: true, archived: file|null } when that happened, else { started: false }.
  startSeasonIfNew(mode, season, { profile = null, now = Date.now() } = {}) {
    const ms = v => (typeof v === 'number' ? v : Date.parse(v || '') || 0);
    const start = ms(season?.start);
    if (!start || start > now) return { started: false };
    const end = ms(season?.end);
    if (end && end < now) return { started: false }; // that season is over; wait for the next one
    const id = season.id != null ? String(season.id) : new Date(start).toISOString().slice(0, 10);
    const data = this.load(mode);
    const mine = data.season;
    const same = mine && String(mine.id) === id;
    if (same && !(ms(mine.start) < start)) return { started: false };
    const has = Object.keys(data.tasks || {}).length || Object.keys(data.hideout || {}).length
      || Object.keys(data.traders || {}).length || Object.keys(data.have || {}).length || Object.keys(data.allergies || {}).length || Object.keys(data.circle || {}).length || (data.history || []).length;
    const madeAt = ms(data.updatedAt);
    const startIso = new Date(start).toISOString();
    // Progress with no season, or this one's with too early a start: whatever was set since it began is this season's.
    const split = !mine || same ? Progress.since(data, start) : null;
    if (!has || (split && !split.mixed && (same ? !split.imported : madeAt >= start))) {
      data.season = { id, name: season.name || null, start: startIso };
      if (same && ms(data.logsFrom) < start) data.logsFrom = startIso;
      this.save(mode);
      return { started: false, stamped: true };
    }
    let archived = null;
    if (has) {
      const tag = String((same ? null : mine?.id) ?? (madeAt && madeAt < start ? new Date(madeAt).toISOString().slice(0, 10) : 'before')).replace(/[^A-Za-z0-9_-]+/g, '-');
      let file = path.join(this.dir, `progress-${mode}-season-${tag}.json`);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(this.dir, `progress-${mode}-season-${tag}-${i}.json`);
      fs.writeFileSync(file, JSON.stringify({ ...data, profile, archivedAt: new Date(now).toISOString() }, null, 2));
      archived = path.basename(file);
    }
    const keep = split && madeAt >= start ? split : { tasks: {}, hideout: {}, allergies: {}, circle: {}, history: [] };
    this.cache.set(mode, { tasks: keep.tasks, ...(Object.keys(keep.hideout).length ? { hideout: keep.hideout } : {}),
      ...(Object.keys(keep.allergies).length ? { allergies: keep.allergies } : {}), ...(Object.keys(keep.circle).length ? { circle: keep.circle } : {}), history: keep.history,
      resetAt: startIso, logsFrom: startIso, season: { id, name: season.name || null, start: startIso }, newSeasonFrom: archived });
    this.save(mode);
    return { started: true, archived, kept: Object.keys(keep.tasks).length };
  }
}

module.exports = { Progress, STATUSES };
