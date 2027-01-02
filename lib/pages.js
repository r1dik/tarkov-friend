'use strict';
// Ends the app when its window is closed, and only then.
//
// The app is a small server and a browser window. Each page tells the server when it opens, holds an event
// stream while it's there, and says so when it closes or reloads (public/page.js). A page that said it closed
// is closed. A stream that just drops says nothing: the browser may have put the page to sleep, or crashed.
// So then Windows is asked whether the app's window is still there, and while it is, or while that can't be
// told, the app stays: through any raid, and for half an hour outside one, since there's no console window to
// end it with. Ending late costs nothing; ending in the middle of a raid loses his tracking.
const TICK_MS = 1000;
const TIMES = {
  closedMs: 4000, // after the last page closed: long enough for a reload
  closedRaidMs: 20000, // the same during a raid
  lostMs: 8000, // a dropped stream, before asking Windows
  expectMs: 60000, // a window that was just asked for, or that reloads after an update
  againMs: 30000, // Windows said the window is there: ask again after this
  phoneMs: 10 * 60e3, // a phone that dropped off without a word (never counted as gone during a raid)
  giveUpMs: 30 * 60e3, // a browser tab, or a window Windows can't be asked about, lost for this long (not during a raid)
  gapMs: 20000, // ticks this far apart mean the PC slept: every wait starts over
};
const EXPECTED = 'expected';

class PageTracker {
  // windowOpen: async () => true, false or null (can't tell). quit: called once.
  constructor({ inRaid = () => false, windowOpen = async () => null, quit, now = Date.now, times = {}, log = console }) {
    Object.assign(this, { inRaid, windowOpen, quit, now, log, times: { ...TIMES, ...times } });
    this.pages = new Map(); // id -> { local, app, streams, closed, at }
    this.closedAt = null; // when the last page that closed did so; null until there was one
    this.rev = 0; // goes up with every change, so an answer from Windows that comes too late is dropped
    this.misses = 0; this.askAt = 0; this.asking = false; this.done = false;
    this.lastTick = now();
  }
  start() { this.timer = setInterval(() => this.tick().catch(() => {}), TICK_MS); this.timer.unref?.(); return this; }
  stop() { clearInterval(this.timer); this.done = true; }

  touch() { this.rev++; this.misses = 0; this.askAt = 0; }
  // A window was asked for, or one that is open will come back by itself.
  expect() { this.pages.set(EXPECTED, { local: true, app: true, streams: 0, closed: false, at: this.now() }); this.touch(); }
  opened(id, { local = true, app = false } = {}) {
    let p = this.pages.get(id);
    if (!p) { p = { local, app, streams: 0 }; this.pages.set(id, p); }
    p.closed = false; p.at = this.now(); if (app) p.app = true;
    if (local) this.pages.delete(EXPECTED);
    this.touch();
    return p;
  }
  // An event stream opened. Answers what to call when it ends. A page from an older version has no id: it
  // counts while its stream is open and is forgotten after.
  connected(id, info) {
    const key = id || Symbol('old page');
    const p = id ? this.opened(id, info) : { local: true, app: false, streams: 0, closed: false, at: this.now() };
    if (!id) { this.pages.set(key, p); this.touch(); }
    p.streams++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true; p.streams--; p.at = this.now();
      if (!id) { this.pages.delete(key); this.closedAt = this.now(); }
      this.touch();
    };
  }
  closed(id) {
    const p = this.pages.get(id);
    if (!p) return false;
    p.closed = true; p.at = this.now(); this.closedAt = this.now();
    this.touch();
    return true;
  }
  // Is a page on this PC open, as far as is known?
  anyLocal() { return [...this.pages].some(([k, p]) => k !== EXPECTED && p.local && !p.closed); }
  list() { return [...this.pages].map(([k, p]) => ({ expected: k === EXPECTED, local: p.local, app: p.app, live: p.streams > 0, closed: p.closed })); }

  async tick() {
    if (this.done || this.asking) return;
    const t = this.now(), T = this.times, raid = this.inRaid();
    const slept = t - this.lastTick > T.gapMs || t < this.lastTick;
    this.lastTick = t;
    if (slept) { for (const p of this.pages.values()) p.at = t; if (this.closedAt != null) this.closedAt = t; this.touch(); return; }
    let lostWindow = false, lostAt = Infinity;
    for (const [id, p] of this.pages) {
      if (p.closed) {
        // It said goodbye but its stream is still open well after: it's still there.
        if (t - p.at >= T.closedMs) { if (p.streams > 0) p.closed = false; else this.pages.delete(id); }
        continue;
      }
      if (p.streams > 0) return;
      if (!p.local) { if (raid || t - p.at < T.phoneMs) return; this.pages.delete(id); this.closedAt = t; continue; }
      if (!p.app) { // an ordinary browser tab: Windows can't say whether it's still there
        if (raid || t - p.at < T.giveUpMs) return;
        this.pages.delete(id); this.closedAt = t; continue;
      }
      if (t - p.at < (id === EXPECTED ? T.expectMs : T.lostMs)) return;
      lostWindow = true; lostAt = Math.min(lostAt, p.at);
    }
    if ([...this.pages.values()].some(p => p.closed && p.streams > 0)) return;
    if (!lostWindow) {
      if (this.closedAt == null || t - this.closedAt < (raid ? T.closedRaidMs : T.closedMs)) return;
      if (!raid) return this.end('its window was closed');
    }
    // Lost from sight, or closed during a raid: ask Windows first. In a raid it has to say so twice.
    if (t < this.askAt) return;
    this.asking = true;
    const rev = this.rev;
    let open = null;
    try { open = await this.windowOpen(); } catch { /* can't tell */ }
    this.asking = false;
    this.lastTick = this.now();
    if (this.done || rev !== this.rev) return;
    if (open === null && lostWindow && !this.inRaid() && t - lostAt >= T.giveUpMs) return this.end('its window has been out of sight for long');
    if (open !== false) { this.misses = 0; this.askAt = this.now() + T.againMs; return; }
    this.misses++;
    if (this.inRaid() && this.misses < 2) { this.askAt = this.now() + T.lostMs; return; }
    return this.end('its window is gone');
  }
  end(why) {
    if (this.done) return;
    this.stop();
    this.log.log?.(`Closing Tarkov Friend: ${why}.`);
    this.quit?.();
  }
}

module.exports = { PageTracker, TIMES };
