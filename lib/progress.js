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
    this.cache.set(mode, { tasks: {}, history: [], resetAt: new Date().toISOString() });
    this.save(mode);
  }
}

module.exports = { Progress, STATUSES };
