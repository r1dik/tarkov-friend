'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

function dataDir() {
  if (process.env.TF_DATA_DIR) return process.env.TF_DATA_DIR;
  if (process.env.APPDATA) return path.join(process.env.APPDATA, 'TarkovFriend');
  return path.join(os.homedir(), '.tarkov-friend');
}

const DEFAULTS = {
  // Price/data mode: 'regular' (PvP), 'pve', or 'pvp-season'.
  gameMode: 'regular',
  // Follow the mode the game reports in its log (Regular / Pve / PvpSeason).
  followGameMode: true,
  // Empty means auto-detect.
  logsPath: '',
  screenshotsPath: '',
  playerLevel: 1,
  intelCenter: 1,
  hideoutManagement: 0,
  // Bind to 0.0.0.0 so a phone on the home network can open the app. Needs a restart.
  lanAccess: false,
  port: 7270,
  followRaidMap: true,
  showExtracts: true,
  showTransits: true,
  // The app's own screenshot hotkey for reading the quest list, e.g. 'Ctrl+Shift+F9'. Empty is off.
  captureHotkey: '',
  // Which monitor to capture: 'game' (the one the game is on), 'primary', or '1'..'9'.
  captureScreen: 'game',
  // Install new versions by themselves (never during a raid). Off: the app only says one is ready.
  autoUpdate: false,
};

const VALID_MODES = ['regular', 'pve', 'pvp-season'];

class Settings {
  constructor(dir = dataDir()) {
    this.dir = dir;
    this.file = path.join(dir, 'settings.json');
    fs.mkdirSync(dir, { recursive: true });
    this.values = { ...DEFAULTS };
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      Object.assign(this.values, sanitize(saved));
    } catch { /* first run */ }
  }
  get(key) { return this.values[key]; }
  all() { return { ...this.values }; }
  update(patch) {
    Object.assign(this.values, sanitize(patch));
    fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2));
    return this.all();
  }
}

function sanitize(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input)) {
    if (!(k in DEFAULTS)) continue;
    const def = DEFAULTS[k];
    if (k === 'gameMode') { if (VALID_MODES.includes(v)) out[k] = v; continue; }
    if (k === 'captureScreen') { const c = String(v ?? '').trim(); if (/^(game|primary|[1-9])$/.test(c)) out[k] = c; continue; }
    if (k === 'captureHotkey') { out[k] = String(v ?? '').trim().slice(0, 40); continue; }
    if (typeof def === 'boolean') out[k] = Boolean(v);
    else if (typeof def === 'number') { const n = Number(v); if (Number.isFinite(n)) out[k] = Math.max(0, Math.round(n)); }
    else if (typeof def === 'string') out[k] = String(v ?? '').trim();
  }
  if ('intelCenter' in out) out.intelCenter = Math.min(out.intelCenter, 3);
  if ('hideoutManagement' in out) out.hideoutManagement = Math.min(out.hideoutManagement, 51);
  if ('playerLevel' in out) out.playerLevel = Math.min(Math.max(out.playerLevel, 1), 79);
  return out;
}

module.exports = { Settings, dataDir, DEFAULTS, VALID_MODES };
