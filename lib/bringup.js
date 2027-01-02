'use strict';
// A screenshot taken in a raid brings the app up (the user, Dec 28: "if we hit screen shot in game it automatically
// brings tarkov friend to the front if it is not with the map zoomed in some to where our character is").
// The pages are told where he is and zoom in on it; the Windows helper puts the app's window above the others. The
// game's window is only asked for its place on the screen: it stays the active one, and the app never covers it.
class BringUp {
  // show: tells the open pages. changed: what Settings says about it is different now.
  constructor({ capturer, enabled, show, changed = () => {}, log = console }) {
    Object.assign(this, { capturer, enabled, show, changed, log });
    this.last = null; // how the last one went: up, front, over-game, none, hung, unsupported or error
    this.file = null; // the picture the window last came up for
  }
  // A raid is loading: have the helper ready, so the first screenshot doesn't wait for it to start.
  warm() { if (this.enabled()) Promise.resolve(this.capturer.warm()).catch(err => this.log.warn?.(`window: ${err.message}`)); }
  // file: the picture's name. The same one can come twice, when its raid was still being looked up the first time: the
  // pages then get the better place, and the window, which he may have covered again, stays.
  async shot(file, position) {
    if (!this.enabled() || !position) return;
    this.show(position);
    if (file === this.file) return;
    this.file = file;
    let how;
    try { how = await this.capturer.raise(); }
    catch (err) { how = 'error'; this.log.warn?.(`Couldn't bring the window up: ${err.message}`); }
    if (how === this.last) return;
    this.last = how;
    this.changed();
  }
  view() { return this.last; }
}

module.exports = { BringUp };
