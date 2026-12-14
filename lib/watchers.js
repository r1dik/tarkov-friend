'use strict';
// Watches the game's log folder and screenshot folder. Read-only: files are opened for reading
// only (Node opens them with sharing enabled, so the game keeps writing normally).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { EventEmitter } = require('events');
const { execFile } = require('child_process');
const { LogStream } = require('./logparse');
const { parseScreenshotName } = require('./screens');

const LOG_FILE = /(application|notifications)(_\d+)?\.log$/i;
const REPLAY_WINDOW_MS = 12 * 3600e3;

async function findLogsFolder(custom) {
  if (custom) return fs.existsSync(custom) ? custom : null;
  const installs = new Set();
  for (const p of await registryInstallLocations()) installs.add(p);
  for (const drive of ['C:', 'D:', 'E:']) {
    installs.add(`${drive}\\Battlestate Games\\EFT`);
    installs.add(`${drive}\\Battlestate Games\\Escape from Tarkov`);
    installs.add(`${drive}\\Program Files (x86)\\Steam\\steamapps\\common\\Escape from Tarkov`);
    installs.add(`${drive}\\SteamLibrary\\steamapps\\common\\Escape from Tarkov`);
  }
  for (const inst of installs) {
    for (const sub of ['Logs', path.join('build', 'Logs')]) {
      const p = path.join(inst, sub);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

// Reads the game's install folder from the Windows uninstall entry (read-only registry query).
function registryInstallLocations() {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const keys = [
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EscapeFromTarkov',
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 3932890',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Steam App 3932890',
  ];
  return Promise.all(keys.map(k => new Promise(resolve => {
    execFile('reg', ['query', k, '/v', 'InstallLocation'], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const m = /InstallLocation\s+REG_SZ\s+(.+)/i.exec(stdout);
      resolve(m ? m[1].trim() : null);
    });
  }))).then(list => list.filter(Boolean));
}

function defaultScreenshotsFolder() {
  const docs = process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Documents') : path.join(os.homedir(), 'Documents');
  return path.join(docs, 'Escape From Tarkov', 'Screenshots');
}

class LogWatcher extends EventEmitter {
  constructor({ logsPath = '', pollMs = 1000 } = {}) {
    super();
    this.customPath = logsPath;
    this.pollMs = pollMs;
    this.folder = null;
    this.session = null;
    this.files = new Map(); // path -> { offset, stream }
    this.status = 'starting';
  }

  async start() {
    this.folder = await findLogsFolder(this.customPath);
    if (!this.folder) {
      this.setStatus('not-found');
      // Keep looking now and then (the game may be installed after, or the path set later).
      this.retry = setTimeout(() => this.start(), 30e3);
      return;
    }
    this.setStatus('watching');
    this.tick();
    this.timer = setInterval(() => this.tick(), this.pollMs);
  }

  stop() { clearInterval(this.timer); clearTimeout(this.retry); }

  setStatus(s) { this.status = s; this.emit('status', { status: s, folder: this.folder, session: this.session }); }

  newestSession() {
    let best = null;
    for (const name of safeReaddir(this.folder)) {
      if (!name.startsWith('log_')) continue;
      const full = path.join(this.folder, name);
      let st; try { st = fs.statSync(full); } catch { continue; }
      if (!st.isDirectory()) continue;
      if (!best || st.mtimeMs > best.mtime || (st.mtimeMs === best.mtime && name > best.name)) best = { name, full, mtime: st.mtimeMs };
    }
    return best;
  }

  tick() {
    try {
      const sess = this.newestSession();
      if (!sess) return;
      if (!this.session || this.session.full !== sess.full) {
        const first = !this.session;
        this.session = sess;
        this.files.clear();
        // On startup, catch up on a recent session (the game may already be running).
        // An old session is skipped so last week's raid doesn't show as current.
        this.replay = !first || Date.now() - sess.mtime < REPLAY_WINDOW_MS;
        this.emit('status', { status: this.status, folder: this.folder, session: sess.name });
      }
      for (const name of safeReaddir(sess.full)) {
        if (!LOG_FILE.test(name)) continue;
        const full = path.join(sess.full, name);
        let st; try { st = fs.statSync(full); } catch { continue; }
        let f = this.files.get(full);
        if (!f) {
          f = { offset: this.replay ? 0 : st.size, stream: new LogStream(), replaying: this.replay };
          this.files.set(full, f);
        }
        if (st.size < f.offset) { f.offset = 0; f.stream = new LogStream(); }
        if (st.size > f.offset) {
          const text = readRange(full, f.offset, st.size);
          f.offset = st.size;
          for (const ev of f.stream.push(text)) this.emit('event', { ...ev, replay: f.replaying });
        }
        f.replaying = false;
      }
    } catch (err) {
      this.emit('error', err);
    }
  }
}

class ScreenshotWatcher extends EventEmitter {
  constructor({ folder = '', pollMs = 1500 } = {}) {
    super();
    this.folder = folder || defaultScreenshotsFolder();
    this.pollMs = pollMs;
    this.seen = null;
    this.status = 'starting';
  }
  start() {
    this.tick();
    this.timer = setInterval(() => this.tick(), this.pollMs);
  }
  stop() { clearInterval(this.timer); }
  tick() {
    if (!fs.existsSync(this.folder)) {
      if (this.status !== 'not-found') { this.status = 'not-found'; this.emit('status', { status: this.status, folder: this.folder }); }
      return;
    }
    if (this.status !== 'watching') { this.status = 'watching'; this.emit('status', { status: this.status, folder: this.folder }); }
    const names = safeReaddir(this.folder).filter(n => n.toLowerCase().endsWith('.png'));
    if (!this.seen) { this.seen = new Set(names); return; } // existing screenshots are history
    for (const n of names) {
      if (this.seen.has(n)) continue;
      this.seen.add(n);
      const pos = parseScreenshotName(n);
      if (pos) this.emit('position', { ...pos, file: n, at: new Date().toISOString() });
    }
  }
}

function safeReaddir(dir) { try { return fs.readdirSync(dir); } catch { return []; } }

function readRange(file, start, end) {
  const fd = fs.openSync(file, 'r');
  try {
    const len = end - start;
    const buf = Buffer.alloc(len);
    let read = 0;
    while (read < len) {
      const n = fs.readSync(fd, buf, read, len - read, start + read);
      if (n <= 0) break;
      read += n;
    }
    return buf.subarray(0, read).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

module.exports = { LogWatcher, ScreenshotWatcher, findLogsFolder, defaultScreenshotsFolder };
