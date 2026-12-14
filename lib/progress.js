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
  resetAt(mode) { return this.load(mode).resetAt || null; }
  // A completed task is never set back to active by a replayed "started" log line.
  applyLogEvent(mode, taskId, status) {
    const current = this.get(mode)[taskId];
    if (status === 'active' && current === 'done') return false;
    if (current === status) return false;
    this.set(mode, taskId, status, 'game-log');
    return true;
  }
  reset(mode) {
    this.cache.set(mode, { tasks: {}, history: [], resetAt: new Date().toISOString() });
    this.save(mode);
  }
}

module.exports = { Progress, STATUSES };
