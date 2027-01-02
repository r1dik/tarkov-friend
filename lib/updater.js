'use strict';
// Keeps TarkovFriend.exe up to date from the repo's GitHub releases.
// Checks on start and every few hours. Installing downloads the new exe next to the
// running one, checks its SHA-256 against the release, swaps the files (Windows lets
// a running exe be renamed, not deleted), starts the new one and closes this one.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const REPO = 'r1dik/tarkov-friend';
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
const ASSET = 'TarkovFriend.exe';
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1).map(Number) : null;
}
function isNewer(latest, current) {
  const a = parseVersion(latest), b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

class Updater extends EventEmitter {
  constructor({
    current, fetchImpl = globalThis.fetch, log = console,
    apiUrl = process.env.TF_UPDATE_API || RELEASES_API,
    exePath = process.pkg ? process.execPath : null,
    platform = process.platform, spawnFn = spawn,
  }) {
    super();
    this.fetch = fetchImpl;
    this.log = log;
    this.apiUrl = apiUrl;
    // A test server (TF_UPDATE_API) may serve its own files; the real one only GitHub's.
    this.trustedPrefix = apiUrl === RELEASES_API ? DOWNLOAD_PREFIX : new URL('/', apiUrl).href;
    this.exePath = exePath;
    this.platform = platform;
    this.spawnFn = spawnFn;
    this.state = { current, latest: null, available: false, status: 'idle', checkedAt: null, error: null, notes: '', page: null, progress: 0, canInstall: this.canInstall() };
    this.timer = null;
  }
  canInstall() { return !!this.exePath && this.platform === 'win32'; }
  set(patch) { Object.assign(this.state, patch); this.emit('state', this.get()); }
  get() { return { ...this.state }; }

  start(delayMs = 15000) {
    this.cleanupOld();
    const run = () => this.check().catch(() => {});
    this.first = setTimeout(run, delayMs);
    this.timer = setInterval(run, CHECK_EVERY_MS);
    this.first.unref?.(); this.timer.unref?.();
  }
  stop() { clearTimeout(this.first); clearInterval(this.timer); }

  // Left behind by the last update; it can be deleted once that process has closed.
  cleanupOld(tries = 10) {
    if (!this.exePath) return;
    const old = this.exePath.replace(/\.exe$/i, '.old.exe');
    if (!fs.existsSync(old)) return;
    try { fs.unlinkSync(old); }
    catch { if (tries > 0) setTimeout(() => this.cleanupOld(tries - 1), 2000).unref?.(); }
  }

  async check() {
    if (this.state.status === 'downloading' || this.state.status === 'installing') return this.get();
    try {
      const res = await this.fetch(this.apiUrl, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'TarkovFriend-updater' } });
      if (res.status === 404) throw new Error('no public release found');
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const rel = await res.json();
      const latest = String(rel.tag_name || '').replace(/^v/, '');
      const exe = (rel.assets || []).find(a => a.name === ASSET);
      const sum = (rel.assets || []).find(a => a.name === `${ASSET}.sha256`);
      const ok = exe && this.trusted(exe.browser_download_url);
      this.release = ok ? { latest, url: exe.browser_download_url, size: exe.size, sumUrl: sum && this.trusted(sum.browser_download_url) ? sum.browser_download_url : null } : null;
      this.set({
        latest, available: !!ok && isNewer(latest, this.state.current),
        notes: String(rel.body || '').slice(0, 2000), page: typeof rel.html_url === 'string' && rel.html_url.startsWith(`https://github.com/${REPO}/`) ? rel.html_url : null,
        checkedAt: new Date().toISOString(), error: null,
        status: this.state.status === 'error' ? 'idle' : this.state.status,
      });
      if (this.state.available) this.emit('available', this.get());
    } catch (err) {
      this.set({ checkedAt: new Date().toISOString(), error: `Couldn't check for updates: ${err.message}` });
    }
    return this.get();
  }
  trusted(url) { return typeof url === 'string' && url.startsWith(this.trustedPrefix); }

  async download() {
    const r = this.release;
    const dir = path.dirname(this.exePath);
    const tmp = path.join(dir, `${ASSET.replace(/\.exe$/, '')}.download`);
    this.set({ status: 'downloading', progress: 0, error: null });
    let expected = null;
    if (r.sumUrl) {
      const s = await this.fetch(r.sumUrl, { headers: { 'User-Agent': 'TarkovFriend-updater' } });
      if (!s.ok) throw new Error(`couldn't get the checksum (${s.status})`);
      expected = (/^[0-9a-f]{64}/i.exec((await s.text()).trim()) || [])[0]?.toLowerCase();
      if (!expected) throw new Error('the release checksum is unreadable');
    }
    const res = await this.fetch(r.url, { headers: { 'User-Agent': 'TarkovFriend-updater' } });
    if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || r.size || 0;
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(tmp);
    let got = 0, lastPct = -1;
    try {
      for await (const chunk of res.body) {
        hash.update(chunk); got += chunk.length;
        if (!out.write(chunk)) await new Promise(ok => out.once('drain', ok));
        const pct = total ? Math.floor((got / total) * 100) : 0;
        if (pct !== lastPct && pct % 5 === 0) { lastPct = pct; this.set({ progress: pct }); }
      }
      await new Promise((ok, bad) => out.end(err => (err ? bad(err) : ok())));
    } catch (err) { out.destroy(); try { fs.unlinkSync(tmp); } catch {} throw err; }
    if (r.size && got !== r.size) { fs.unlinkSync(tmp); throw new Error('the download was incomplete'); }
    if (expected && hash.digest('hex') !== expected) { fs.unlinkSync(tmp); throw new Error("the download didn't match the release checksum"); }
    return tmp;
  }

  // closeServer: stops this app so the new one can take the port. keepWindow: the
  // app window is open and will reload itself, so the new one shouldn't open another.
  async install({ closeServer, keepWindow = false, exit = code => process.exit(code) } = {}) {
    if (!this.canInstall()) throw new Error('Updating itself works in TarkovFriend.exe on Windows. Download the new version from the release page.');
    if (!this.state.available || !this.release) throw new Error('No update to install.');
    if (this.state.status === 'downloading' || this.state.status === 'installing') throw new Error('An update is already being installed.');
    let tmp;
    try { tmp = await this.download(); }
    catch (err) { this.set({ status: 'error', error: `Couldn't download the update: ${err.message}` }); throw err; }
    const exe = this.exePath;
    const old = exe.replace(/\.exe$/i, '.old.exe');
    this.set({ status: 'installing', progress: 100 });
    try {
      try { fs.unlinkSync(old); } catch { /* none */ }
      fs.renameSync(exe, old);
      try { fs.renameSync(tmp, exe); }
      catch (err) { fs.renameSync(old, exe); throw err; }
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch {}
      this.set({ status: 'error', error: `Couldn't replace the app file: ${err.message}` });
      throw err;
    }
    this.log.log?.(`Updated to ${this.state.latest}. Restarting...`);
    if (closeServer) await closeServer();
    const args = ['--updated'];
    if (keepWindow) args.push('--no-open');
    // The packaged exe passes PKG_EXECPATH to children, which would make the new exe
    // start as plain Node. An empty value is left alone by pkg and ignored by the child.
    const env = { ...process.env, PKG_EXECPATH: '' };
    const child = this.spawnFn(exe, args, { detached: true, stdio: 'ignore', cwd: path.dirname(exe), env });
    child.unref?.();
    setTimeout(() => exit(0), 300);
    return { restarting: true, version: this.state.latest };
  }
}

module.exports = { Updater, parseVersion, isNewer, RELEASES_API, DOWNLOAD_PREFIX };
