'use strict';
// The extracts the game lists for this raid, read off a picture of the list (the user, Dec 27 2026: "we hit o in raid
// to bring up our extracts and you snap a pic and match the extracts").
//
// While a raid is on, the capture helper says when the list's green bar comes up. Then this takes a picture of the
// list, the page reads it, and it goes on until two pictures in a row say the same (the rows may still be sliding in,
// and one press of O shows the bar and the clock without the rows). The list belongs to its raid only.
const EVERY_MS = 400;        // how often the helper looks for the bar
const SETTLE_MS = 250;       // from the bar to the first picture
const AGAIN_MS = 450;        // from one picture's reading to the next picture
const READ_MS = 6000;        // a page that hasn't answered by then isn't going to
const MAX_SHOTS = 12;        // for each time the list comes up

const KINDS = ['exit', 'transit'], LABELS = ['EXIT', 'EXFIL', 'TRANSIT'];
const STATES = ['none', 'unknown', 'time', 'unread'];
const text = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// What a page read, checked: rows of { kind, label, number, name, raw, state, time, at, red, reason }. label is the game's
// own word (EXFIL01 on a PMC's list, EXIT01 on a Scav's); at is when a clock was seen, so the map can run it on; reason
// is the line under a red row ("Hostile to UN Force").
function cleanRows(rows, at = Date.now()) {
  return (Array.isArray(rows) ? rows : []).slice(0, 30).map(r => ({
    kind: KINDS.includes(r?.kind) ? r.kind : null, label: LABELS.includes(r?.label) ? r.label : null,
    number: Number.isInteger(r?.number) && r.number > 0 && r.number < 100 ? r.number : null,
    name: text(r?.name, 80), raw: text(r?.raw, 120),
    state: STATES.includes(r?.state) ? r.state : 'unread', time: r?.state === 'time' ? text(r.time, 10) : null, at: r?.state === 'time' ? at : null,
    red: r?.red === true, reason: text(r?.reason, 60) || null,
  }));
}
const sameName = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// Two readings that say the same. A clock counts down, so its time isn't compared.
const listKey = rows => rows.map(r => `${r.kind}:${sameName(r.name)}:${r.state === 'time' ? 'time' : r.state}${r.red ? ':red' : ''}`).join('|');

// The clocks of two readings run out at the same moment, give or take; a misread digit would send one off.
const secs = t => { const [h, m, s] = String(t).split(':').map(Number); return h * 3600 + m * 60 + s; };
const clocksAgree = (a, b) => a.every((r, i) => r.state !== 'time' || (b[i]?.state === 'time' && Math.abs(r.at + secs(r.time) * 1000 - b[i].at - secs(b[i].time) * 1000) <= 3000));

// A new reading over the one from before: a row it couldn't read keeps what was read there earlier in this raid.
function mergeRows(rows, before) {
  if (!before) return rows;
  // A reason missed this time, on a row that is still red, is the one from before.
  rows = rows.map(r => (r.kind && r.red && !r.reason ? { ...r, reason: before.find(o => o.red && o.reason && o.kind === r.kind && sameName(o.name) === sameName(r.name))?.reason || null } : r));
  if (!rows.some(r => !r.kind)) return rows;
  const used = new Set(rows.filter(r => r.kind).map(r => `${r.kind}:${sameName(r.name)}`));
  return rows.map((r, i) => {
    const old = before[i];
    return !r.kind && old?.kind && !used.has(`${old.kind}:${sameName(old.name)}`) ? old : r;
  });
}

class RaidExtracts {
  // capturer: takes the pictures. raidOn(): is he in a raid now. enabled(): the setting. changed(): tell the pages.
  constructor({ capturer, raidOn, enabled, changed = () => {}, log = console, times = {} }) {
    Object.assign(this, { capturer, raidOn, enabled, changed, log });
    this.t = { every: EVERY_MS, settle: SETTLE_MS, again: AGAIN_MS, read: READ_MS, ...times };
    this.list = null;       // { at, rows }
    this.held = null;       // the list of a raid he left for the menu and may go back into
    this.watch = { status: 'off', error: null };
    this.shown = false;
    this.chain = Promise.resolve();
    capturer.on('list', shown => this.onList(shown));
  }
  view() { return { watch: this.watch, ...(this.list || { at: null, rows: null }) }; }

  // Turns the looking on or off to fit the raid and the setting. Called after every change of either.
  update() {
    this.chain = this.chain.then(async () => {
      const want = this.enabled() && this.raidOn() ? this.t.every : 0;
      if (want === (this.capturer.watching || 0) && !(want && this.watch.status !== 'on')) return;
      const before = JSON.stringify(this.watch);
      try {
        const r = await this.capturer.watchList(want);
        this.watch = { status: r.status, error: null };
        if (!want && r.looks) this.log.log?.(`extract list: ${r.looks} looks, ${r.cost} ms each`);
      } catch (err) { this.watch = { status: 'error', error: err.message }; }
      if (!want) this.onList(false);
      if (JSON.stringify(this.watch) !== before) this.changed();
    }).catch(err => this.log.warn?.(`extract list: ${err.message}`));
    return this.chain;
  }

  // A raid is loading. back: the same one again, after a crash or a lost connection.
  raidStarts(back) { this.set(back ? this.list || this.held : null); this.held = null; }
  // Back in the menu without the game saying the raid is over: he may still return to it.
  raidLeft() { if (this.list) { this.held = this.list; this.set(null); } }
  raidOver() { this.held = null; this.set(null); }
  set(list) { if (list === this.list) return; this.list = list; this.changed(); }

  // ---- while the list is up
  onList(shown) {
    this.shown = !!shown;
    clearTimeout(this.timer);
    if (!this.shown) return; // a picture already taken is still read
    this.shots = 0; this.lastKey = null;
    this.timer = setTimeout(() => this.shoot(), this.t.settle);
  }
  async shoot() {
    if (!this.shown || !this.raidOn()) return;
    if (this.busy) { this.timer = setTimeout(() => this.shoot(), this.t.again); return; }
    this.busy = true;
    let done = false, id = null;
    try {
      this.shots++;
      const answer = new Promise(resolve => {
        const t = setTimeout(() => resolve(null), this.t.read);
        this.waiting = r => { clearTimeout(t); this.waiting = null; resolve(r); };
      });
      const item = await this.capturer.capture({ which: 'extracts', source: 'list', purpose: 'extracts' });
      id = item?.id;
      this.shotAt = item?.at || Date.now();
      if (!id) this.waiting?.(null); else this.waitingFor = id;
      done = !!(await answer)?.same;
    } catch (err) {
      this.waiting?.(null);
      this.log.warn?.(`extract list: ${err.message}`);
    } finally {
      this.busy = false;
      if (id) this.capturer.store?.clear([id]); // read or not, the picture has done its work
    }
    clearTimeout(this.timer);
    if (this.shown && !done && this.shots < MAX_SHOTS) this.timer = setTimeout(() => this.shoot(), this.t.again);
  }
  // What a page read off picture `id`. With several pages open the first answer counts.
  read({ id, rows, atExtract }) {
    if (!id || id !== this.waitingFor) return false;
    this.waitingFor = null;
    rows = cleanRows(rows, this.shotAt);
    // Standing in an extract, the game lists that one alone, so the raid's list stays as it was.
    if (!this.raidOn() || atExtract || !rows.some(r => r.kind)) { this.waiting?.({ same: !!atExtract }); return false; }
    const key = listKey(rows), same = key === this.lastKey && clocksAgree(rows, this.lastRows);
    this.lastKey = key; this.lastRows = rows;
    // The first picture may catch the rows still coming in: fewer than before only counts once it's seen twice.
    const now = this.list?.rows;
    if (same || !now || rows.filter(r => r.kind).length >= now.filter(r => r.kind).length) this.set({ at: Date.now(), rows: mergeRows(rows, now) });
    this.waiting?.({ same });
    return true;
  }
  stop() { clearTimeout(this.timer); this.shown = false; this.waiting?.(null); }
}

module.exports = { RaidExtracts, cleanRows, mergeRows, listKey };
