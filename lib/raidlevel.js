'use strict';
// The PMC level, read off the game's own end-of-raid screens (the user, Dec 28 2026: "can we automate it by having it read
// the end of raid report screen?").
//
// When a raid is on or just over, the capture helper says when the game's "RAID ENDED" title comes up. Then this takes
// pictures of the top of the screen and the page reads them: the first screen has the level beside the character, the one
// with the experience has it at the left of the bar and the next level at the right. Two pictures have to say the
// same, or one that shows both levels. The level goes to the character the raid was on. A Scav's raid is left alone.
//
// A number that fits (the same, or up to MAX_STEP higher) is saved at once. One that doesn't, lower or far higher, is
// a misread or a level the app never heard about: it waits until he says so or the next raid says the same.
const fs = require('fs');
const path = require('path');

const RAID_MS = 2000;            // how often the helper looks while the raid is still on
const OVER_MS = 400;             // and once it's over: he may press Next at once
const WINDOW_MS = 15 * 60e3;     // how long after the raid the screens may still be up
const SETTLE_MS = 100;           // from the screen coming up to the first picture
const AGAIN_MS = 150;            // from one picture's reading to the next picture
const SLOW_MS = 1000;            // the same once the level is read, or while the screens without one are up
const READ_MS = 6000;            // a page that hasn't answered by then isn't going to
const MAX_SHOTS = 150;           // for each time the screens come up
const ENOUGH = 3;                // pictures in a row with the same level, or with none: slower from here
const MAX_STEP = 3;              // levels one raid can bring
const isLevel = n => Number.isInteger(n) && n >= 1 && n <= 79;

class RaidLevel {
  // level(mode): what the app has now. save(mode, level): set it. say(text, kind): a note on the page.
  constructor({ dir, capturer, enabled, level, save, say = () => {}, changed = () => {}, label = m => m, log = console, times = {} }) {
    Object.assign(this, { capturer, enabled, level, save, say, changed, label, log });
    this.t = { raid: RAID_MS, over: OVER_MS, window: WINDOW_MS, settle: SETTLE_MS, again: AGAIN_MS, slow: SLOW_MS, read: READ_MS, ...times };
    this.file = path.join(dir, 'raid-level.json');
    this.book = {};              // mode -> { level, from, at, pending: { level, at, raid } }
    try { const b = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (b && typeof b === 'object') this.book = b; } catch { /* none yet */ }
    this.raid = null;            // { key, mode, scav, live, endedAt }
    this.watch = { status: 'off', error: null };
    this.shown = false;
    this.chain = Promise.resolve();
    capturer.on('endscreen', shown => this.onScreen(shown));
  }
  view() {
    return { watch: this.watch, levels: Object.fromEntries(Object.entries(this.book).map(([m, { level, from, at, pending }]) => [m, { level, from, at, pending: pending ? { level: pending.level, at: pending.at } : null }])) };
  }
  write() { try { fs.writeFileSync(this.file, JSON.stringify(this.book)); } catch { /* best effort */ } this.changed(); }

  // ---- the raid
  // mode: the character it's on, null when the app can't tell. scav: true, false, or null when the log didn't say.
  raidStarts({ key, mode, scav }) { this.raid = { key, mode, scav, live: false, endedAt: null }; }
  raidLive() { if (this.raid) Object.assign(this.raid, { live: true, endedAt: null }); }
  raidOver(at = Date.now()) { if (this.raid?.live) { this.raid.live = false; this.raid.endedAt = at; } }
  forget() { this.raid = null; }

  // Turns the looking on or off to fit the raid and the setting. Called after every change of either, and by the clock.
  update() {
    this.chain = this.chain.then(async () => {
      const r = this.raid, on = this.enabled() && r && !r.scav;
      const want = !on ? 0 : r.live ? this.t.raid : r.endedAt && Date.now() - r.endedAt < this.t.window ? this.t.over : 0;
      if (want === (this.capturer.watchingEnd || 0) && !(want && this.watch.status !== 'on')) return;
      const before = JSON.stringify(this.watch);
      try {
        const a = await this.capturer.watchEnd(want);
        this.watch = { status: a.status, error: null };
        if (a.looks) this.log.log?.(`end of raid screen: ${a.looks} looks, ${a.cost} ms each`);
      } catch (err) { this.watch = { status: 'error', error: err.message }; }
      if (!want) this.onScreen(false);
      if (JSON.stringify(this.watch) !== before) this.changed();
    }).catch(err => this.log.warn?.(`end of raid screen: ${err.message}`));
    return this.chain;
  }

  // ---- while the screen is up
  onScreen(shown) {
    this.shown = !!shown;
    clearTimeout(this.timer);
    if (!this.shown) { this.untold?.(); this.untold = null; return; } // a picture already taken is still read
    this.shots = 0; this.last = null; this.same = 0; this.empty = 0;
    this.timer = setTimeout(() => this.shoot(), this.t.settle);
  }
  async shoot() {
    if (!this.shown || !this.raid || this.raid.scav) return;
    if (this.busy) { this.timer = setTimeout(() => this.shoot(), this.t.again); return; }
    this.busy = true;
    let id = null;
    try {
      this.shots++;
      const answer = new Promise(resolve => {
        const t = setTimeout(() => resolve(), this.t.read);
        this.waiting = () => { clearTimeout(t); this.waiting = null; resolve(); };
      });
      const item = await this.capturer.capture({ which: 'endscreen', source: 'endscreen', purpose: 'raid-level' });
      id = item?.id;
      if (!id) this.waiting?.(); else this.waitingFor = { id, raid: this.raid };
      await answer;
    } catch (err) {
      this.waiting?.();
      this.log.warn?.(`end of raid screen: ${err.message}`);
    } finally {
      this.busy = false;
      if (id) this.capturer.store?.clear([id]); // read or not, the picture has done its work
    }
    clearTimeout(this.timer);
    // It goes on while the title is up: the first screen comes before the bar fills, and a level-up may show only after.
    if (this.shown && this.shots < MAX_SHOTS) this.timer = setTimeout(() => this.shoot(), this.same >= ENOUGH || this.empty >= ENOUGH ? this.t.slow : this.t.again);
  }
  // What a page read off picture `id`: the level, or null. sure: the next level on the same screen vouches for it.
  // With several pages open the first answer counts.
  read({ id, level, sure }) {
    if (!id || id !== this.waitingFor?.id) return false;
    const { raid } = this.waitingFor;
    this.waitingFor = null;
    const n = isLevel(level) ? level : null;
    this.same = n && n === this.last ? this.same + 1 : n ? 1 : this.same;
    this.empty = n ? 0 : this.empty + 1;
    if (n) this.last = n;
    if (n && raid === this.raid && (sure === true || this.same >= 2)) this.take(raid, n, { sure: sure === true, twice: this.same >= 2 });
    this.waiting?.();
    return !!n;
  }

  // A level two pictures agree on, or one picture that shows the next level too (sure).
  take(raid, n, { sure, twice }) {
    // The bar may start again at the level from before the raid: once a higher one is read, that's the raid's.
    if (raid.taken && n < raid.taken && n >= raid.from) return;
    if (raid.got === n && !(sure && twice && this.book[raid.mode]?.pending)) return;
    if (!raid.mode) {
      raid.got = n;
      this.say(`Your raid's end screen says level ${n}, but I can't tell which character that raid was on, so I left the levels alone.`, 'warn');
      return;
    }
    const cur = this.level(raid.mode), old = this.book[raid.mode], p = old?.pending;
    if (n === cur) { raid.got = n; if (p) { delete old.pending; this.write(); } return; }
    const fits = from => n > from && n - from <= MAX_STEP;
    const never = cur === 1 && !old; // nobody has told the app a level yet
    const again = p && p.raid !== raid.key && (n === p.level || fits(p.level));
    if ((sure && twice) || never || fits(cur) || again) { raid.got = n; return this.set(raid, n, cur); }
    if (!twice) return; // odd, and seen only once
    raid.got = n;
    this.book[raid.mode] = { ...old, pending: { level: n, at: Date.now(), raid: raid.key } };
    this.write();
    // Said when the screens are gone: the one with both levels may still settle it.
    this.untold = () => this.book[raid.mode]?.pending?.level === n && this.say(`Your raid's end screen seems to say level ${n}, but your ${this.label(raid.mode)} character is at ${cur} here. I've left it. You can switch in Settings, and if your next raid says the same I'll do it by myself.`, 'warn');
  }
  set(raid, n, cur) {
    raid.taken = n;
    raid.from ??= cur; // a second level-up on the same screen still goes back to where the raid began
    this.book[raid.mode] = { level: n, from: raid.from, at: Date.now() };
    this.save(raid.mode, n);
    this.write();
    this.say(`Your ${this.label(raid.mode)} character is level ${n} now (it was ${raid.from}), read off your raid's end screen.`, 'good');
  }

  // ---- by hand, in Settings
  use(mode) {
    const p = this.book[mode]?.pending;
    if (!p) return false;
    const from = this.level(mode);
    this.book[mode] = { level: p.level, from, at: p.at };
    this.save(mode, p.level);
    this.write();
    return true;
  }
  undo(mode) {
    const b = this.book[mode];
    if (!b || !isLevel(b.from) || b.level !== this.level(mode)) return false;
    const { from } = b;
    this.book[mode] = {}; // known, so the next odd number isn't taken for a first one
    this.save(mode, from);
    this.write();
    return true;
  }
  // He typed a level, or the character starts over (fresh: nothing is known about it any more).
  typed(mode, { fresh = false } = {}) {
    if (fresh) delete this.book[mode]; else this.book[mode] = {};
    this.write();
  }
  stop() { clearTimeout(this.timer); this.shown = false; this.waiting?.(); }
}

module.exports = { RaidLevel, MAX_STEP };
