'use strict';
// The path of one raid: where each screenshot of it was taken, in time order. The first one marks the spawn,
// the page draws the rest as a dotted line. Fed by the log events (raid start, live, over) and the positions
// in screenshot names; nothing here reads or touches the game.
//
// A shot belongs to the raid by the time it was taken, so one read late still lands in the right raid, and one
// taken in the hideout or the menu lands in none. The path is kept in a file: closing the app or a crash in
// the middle of a raid doesn't lose it, and coming back to the same raid (same raid ID) carries it on.
const fs = require('fs');

const KEEP_MS = 12 * 3600e3;   // an older path isn't shown again when the app starts
const MAX_POINTS = 1000;
const GRACE_MIN = 15;          // past the raid's own length by this much, it's over even if the log never said so

class RaidTrail {
  constructor(file) {
    this.file = file;
    this.cur = null;
    this.saved = null;
    this.replaying = false;
    try {
      const t = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (t && Array.isArray(t.points) && Number.isFinite(t.startMs) && Date.now() - t.startMs < KEEP_MS) {
        t.points = t.points.filter(p => [p?.x, p?.y, p?.z, p?.at].every(Number.isFinite));
        this.cur = t;
      }
    } catch { /* none yet */ }
  }
  save() {
    if (this.replaying) return;
    try { fs.writeFileSync(this.file, JSON.stringify(this.cur)); } catch { /* best effort */ }
  }
  // The log is about to be read from its start again (the app starts, or its folder was changed): earlier raids
  // in it go by before the one this path is from, so that path is put aside until its own raid comes.
  beginReplay() { this.saved = this.cur; this.replaying = true; }
  endReplay() { this.saved = null; this.replaying = false; this.save(); }

  // A raid is loading. Answers true when it's the raid this path is already from: a reconnect, or the log read again.
  start({ raidId, startedAt, startMs, mapNameId, map, minutes, scav = null }) {
    const same = t => !!t && (t.startedAt === startedAt || (!!raidId && t.raidId === raidId && !t.over));
    const t = same(this.cur) ? this.cur : same(this.saved) ? this.saved : null;
    if (t) { t.closedMs = null; t.over = false; }
    this.cur = t || { raidId: raidId || null, startedAt, startMs, mapNameId, map, minutes: minutes || null, scav, liveAt: null, closedMs: null, over: false, points: [] };
    if (map) this.cur.map = map;
    if (scav != null) this.cur.scav = scav; // whether he's in it as a Scav, when the log tells
    this.save();
    return !!t;
  }
  // Answers when this raid went live: for a reconnect that's the first time, not now.
  live(ms) {
    if (!this.cur) return ms;
    if (!this.cur.liveAt) { this.cur.liveAt = ms; this.save(); }
    return this.cur.liveAt;
  }
  // over: the game said the raid is over. Without it he may still come back to it (a crash, a lost connection).
  close(ms, { over = false, raidId = null } = {}) {
    const t = this.cur;
    if (!t || (raidId && t.raidId && raidId !== t.raidId)) return;
    if (!t.closedMs) t.closedMs = ms;
    if (over) t.over = true;
    this.save();
  }
  // Answers true when the shot was taken in this raid and is new.
  add(p, atMs) {
    const t = this.cur;
    if (!t || !Number.isFinite(atMs) || (!p.x && !p.y && !p.z)) return false;
    const last = Math.min(t.closedMs || Infinity, (t.liveAt || t.startMs) + ((t.minutes || 60) + GRACE_MIN) * 60e3);
    if (atMs < t.startMs || atMs > last) return false;
    if (t.points.length >= MAX_POINTS || t.points.some(q => q.file === p.file)) return false;
    t.points.push({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, at: atMs, file: p.file });
    t.points.sort((a, b) => a.at - b.at);
    this.save();
    return true;
  }
  // The last shot, shaped like the app's position.
  position() {
    const p = this.cur?.points.at(-1);
    return p ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw, file: p.file, at: new Date(p.at).toISOString(), map: this.cur.map } : null;
  }
  // What the page needs.
  view() {
    const t = this.cur;
    return t && { map: t.map, startMs: t.startMs, liveAt: t.liveAt, closed: !!t.closedMs, scav: t.scav ?? null, points: t.points.map(({ file, ...p }) => p) };
  }
}

module.exports = { RaidTrail };
