'use strict';
const fs = require('fs');
const path = require('path');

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
  setHave(mode, itemId, count) {
    const data = this.load(mode);
    const have = { ...(data.have || {}) };
    const n = Math.max(0, Math.min(1e6, Math.round(Number(count) || 0)));
    if (n) have[itemId] = n; else delete have[itemId];
    data.have = have;
    this.save(mode);
    return have;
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
  // A new PvP season is a new character. season: { id, name, start, end } (start/end in ms or ISO).
  // When a season has begun that this character's progress doesn't belong to, the old progress
  // (quests, hideout, trader levels, set-aside items and the saved profile passed in) is kept in
  // its own file and the character starts empty, with game logs from before the season ignored.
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
    if (mine && String(mine.id) === id) return { started: false };
    const has = Object.keys(data.tasks || {}).length || Object.keys(data.hideout || {}).length
      || Object.keys(data.traders || {}).length || Object.keys(data.have || {}).length || (data.history || []).length;
    // Unstamped progress made after this season began is this season's (made by an older version).
    const madeAt = ms(data.updatedAt);
    if (!mine && (!has || madeAt >= start)) {
      data.season = { id, name: season.name || null, start: new Date(start).toISOString() };
      this.save(mode);
      return { started: false, stamped: true };
    }
    let archived = null;
    if (has) {
      const tag = String(mine?.id ?? (madeAt ? new Date(madeAt).toISOString().slice(0, 10) : 'before')).replace(/[^A-Za-z0-9_-]+/g, '-');
      let file = path.join(this.dir, `progress-${mode}-season-${tag}.json`);
      for (let i = 2; fs.existsSync(file); i++) file = path.join(this.dir, `progress-${mode}-season-${tag}-${i}.json`);
      fs.writeFileSync(file, JSON.stringify({ ...data, profile, archivedAt: new Date(now).toISOString() }, null, 2));
      archived = path.basename(file);
    }
    const startIso = new Date(start).toISOString();
    this.cache.set(mode, { tasks: {}, history: [], resetAt: startIso, logsFrom: startIso, season: { id, name: season.name || null, start: startIso }, newSeasonFrom: archived });
    this.save(mode);
    return { started: true, archived };
  }
}

module.exports = { Progress, STATUSES };
