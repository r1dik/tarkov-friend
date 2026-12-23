'use strict';
// Deletes the game's own screenshots that arrived while the app was running, once the app closes
// (the user, Dec 18: "autodelete screenshots when we turn off the app"). Only files the app saw arrive in
// the screenshots folder, with the game's position-style name, are listed; screenshots that were
// already there, and anything else in the folder, are never touched. The list is kept in a file, so
// pictures left behind when the app was killed are deleted at the next start.
const fs = require('fs');
const path = require('path');
const { parseScreenshotName } = require('./screens');

class GameShotCleaner {
  constructor(listFile) {
    this.file = listFile;
    this.items = [];
    try { this.items = JSON.parse(fs.readFileSync(listFile, 'utf8')).filter(x => x && typeof x.folder === 'string' && typeof x.name === 'string'); } catch { /* none yet */ }
  }
  // Only a bare file name with the game's screenshot pattern can be listed.
  static okName(name) {
    return typeof name === 'string' && name === path.basename(name) && /\.png$/i.test(name) && !!parseScreenshotName(name);
  }
  add(folder, name) {
    if (!GameShotCleaner.okName(name) || this.items.some(x => x.folder === folder && x.name === name)) return false;
    this.items.push({ folder, name });
    this.save();
    return true;
  }
  save() {
    try {
      if (this.items.length) fs.writeFileSync(this.file, JSON.stringify(this.items));
      else fs.rmSync(this.file, { force: true });
    } catch { /* best effort */ }
  }
  // Deletes every listed picture still there. Answers how many went.
  clean() {
    let removed = 0;
    const left = [];
    for (const it of this.items) {
      if (!GameShotCleaner.okName(it.name)) continue;
      const file = path.join(it.folder, it.name);
      try { fs.unlinkSync(file); removed++; } catch (err) { if (err.code !== 'ENOENT') left.push(it); }
    }
    this.items = left;
    this.save();
    return removed;
  }
  // Forget the list without deleting (the switch was turned off).
  forget() { this.items = []; this.save(); }
}

module.exports = { GameShotCleaner };
