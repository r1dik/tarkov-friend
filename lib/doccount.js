'use strict';
// Battle pass documents found, tapped in by hand: by type, today and in all, next to the daily limit.
// The user, Dec 27 2026: "add all 3" (raid planner, document counter, allergy warning).
//
// None of the rules below are the developer's own words; they come from players:
// - PvP, PvE and the PvP season share one count, each with its own ceiling (three guides, Dec 2026).
// - The count starts over 24 hours after the day's first document (a guide of Dec 26 and a Steam thread; they
//   differ on whether finding it or bringing it out of the raid starts the clock).
// - The ceilings: one guide's numbers for season 2. Another still has 30, 20 and 15 from season 1, so they can be changed.
const fs = require('fs');
const path = require('path');

const DAY = 24 * 3600e3;
const LIMITS = { 'pvp-season': 25, regular: 10, pve: 10 };

class DocCount {
  constructor(dir) {
    this.file = path.join(dir, 'documents.json');
    this.data = { start: null, today: {}, all: {}, limits: {} };
    try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; } catch { /* none yet */ }
  }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2)); }
  // Clears the count once its 24 hours are up.
  roll(now) {
    if (this.data.start && now - this.data.start >= DAY) this.newDay();
  }
  newDay() {
    this.data.start = null;
    this.data.today = {};
    this.save();
  }
  // One more (or one less, for a wrong tap) of a type. Taking one off never goes below what was tapped today.
  add(id, delta, now = Date.now()) {
    this.roll(now);
    const d = this.data, had = d.today[id] || 0;
    if (delta < 0 && !had) return;
    const step = delta < 0 ? -1 : 1;
    const put = (o, n) => { if (n > 0) o[id] = n; else delete o[id]; };
    put(d.today, had + step);
    put(d.all, (d.all[id] || 0) + step);
    if (!Object.keys(d.today).length) d.start = null; // the only tap was a mistake, so no day has begun
    else if (!d.start) d.start = now;
    this.save();
  }
  // The last season seen running, so the tab can tell that it ended when tarkov.dev has moved on or can't be reached.
  season() { return this.data.season || null; }
  setSeason(id, end) {
    if (this.data.season?.id === id && this.data.season.end === end) return;
    this.data.season = { id, end };
    this.save();
  }
  // null goes back to the guide's number.
  setLimit(mode, n) {
    if (!(mode in LIMITS)) throw new Error(`unknown mode ${mode}`);
    const v = Math.round(Number(n));
    if (n == null || !Number.isFinite(v) || v < 1) delete this.data.limits[mode];
    else this.data.limits[mode] = Math.min(v, 999);
    this.save();
  }
  view(mode, now = Date.now()) {
    this.roll(now);
    const d = this.data;
    return { today: { ...d.today }, all: { ...d.all }, count: Object.values(d.today).reduce((a, n) => a + n, 0),
      limit: d.limits[mode] ?? LIMITS[mode], limitSet: mode in d.limits, guideLimit: LIMITS[mode], endsAt: d.start ? d.start + DAY : null };
  }
}

module.exports = { DocCount, LIMITS, DAY };
