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
  // One character per game mode: level and hideout, used for quests and flea prices.
  profiles: null, // filled in by the constructor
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
  // Loot checker hotkeys: price the item under the mouse, and price every item on screen. Empty is off.
  lootCheckHotkey: '',
  lootScanHotkey: '',
  // Show a small price note next to the mouse in its own always-on-top window (Borderless game only).
  lootPopup: false,
  // Check the item under the mouse by itself when the pointer rests on it over the game, after this many ms.
  lootHover: false,
  lootHoverMs: 700,
  // Delete the game's screenshots taken while the app was open, when the app closes (only those).
  deleteGameShots: true,
  // Say so on the page when a raid starts, so he presses the game's screenshot key and his spawn is marked,
  // and, if he turns it on, play a short sound with it.
  shotReminder: true,
  shotReminderSound: false,
  // The user, Dec 26: "turn off the loud beep". Saved settings from before that hold it as on, so it's switched
  // off once on those; a settings file with this in it has been through that, and turning it on again sticks.
  raidSoundOffOnce: true,
  // A screenshot taken in a raid brings the app's window up (not over the game, and the game keeps the mouse and
  // keyboard), on the raid's map, zoomed in on him.
  shotBringsMap: true,
  // How close it zooms then, from the slider on the map (public/shotzoom.js): 1 (far) to 17 (close), 0 for no zoom.
  shotZoom: 8,
  // While a raid is on, look for the game's extract list on the screen (O twice) and mark those extracts on the map.
  extractList: true,
  // Keep the PMC level up to date by reading it off the game's end-of-raid screens.
  raidLevel: true,
  // Install new versions by themselves (never during a raid). Off: the app only says one is ready.
  autoUpdate: false,
};

const VALID_MODES = ['regular', 'pve', 'pvp-season'];
const PROFILE_DEFAULTS = { playerLevel: 1, intelCenter: 1, hideoutManagement: 0 };
const defaultProfiles = () => Object.fromEntries(VALID_MODES.map(m => [m, { ...PROFILE_DEFAULTS }]));

class Settings {
  constructor(dir = dataDir()) {
    this.dir = dir;
    this.file = path.join(dir, 'settings.json');
    fs.mkdirSync(dir, { recursive: true });
    this.values = { ...DEFAULTS, profiles: defaultProfiles() };
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { /* first run */ }
    if (saved) {
      // Before 0.5.0 there was one character for every mode. It was the PvP one.
      if (!saved.profiles && ['playerLevel', 'intelCenter', 'hideoutManagement'].some(k => k in saved)) {
        saved.profiles = { regular: { playerLevel: saved.playerLevel, intelCenter: saved.intelCenter, hideoutManagement: saved.hideoutManagement } };
        this.migrated = true;
      }
      const soundOff = !('raidSoundOffOnce' in saved);
      if (soundOff) saved.shotReminderSound = false;
      this.apply(sanitize(saved));
      if (this.migrated || soundOff) this.write();
    }
  }
  apply(clean) {
    const { profiles, ...rest } = clean;
    Object.assign(this.values, rest);
    if (profiles) for (const [m, p] of Object.entries(profiles)) Object.assign(this.values.profiles[m], p);
  }
  write() { fs.writeFileSync(this.file, JSON.stringify(this.values, null, 2)); }
  get(key) { return this.values[key]; }
  profile(mode) { return { ...(this.values.profiles[mode] || this.values.profiles.regular) }; }
  all() { return { ...this.values, profiles: JSON.parse(JSON.stringify(this.values.profiles)) }; }
  update(patch) {
    this.apply(sanitize(patch));
    this.write();
    return this.all();
  }
}

function sanitizeProfile(p) {
  const out = {};
  if (!p || typeof p !== 'object') return out;
  for (const k of Object.keys(PROFILE_DEFAULTS)) {
    if (!(k in p)) continue;
    const n = Math.round(Number(p[k]));
    if (!Number.isFinite(n)) continue;
    if (k === 'playerLevel') out[k] = Math.min(Math.max(n, 1), 79);
    if (k === 'intelCenter') out[k] = Math.min(Math.max(n, 0), 3);
    if (k === 'hideoutManagement') out[k] = Math.min(Math.max(n, 0), 51);
  }
  return out;
}

function sanitize(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const [k, v] of Object.entries(input)) {
    if (!(k in DEFAULTS)) continue;
    const def = DEFAULTS[k];
    if (k === 'gameMode') { if (VALID_MODES.includes(v)) out[k] = v; continue; }
    if (k === 'profiles') {
      if (v && typeof v === 'object') {
        out.profiles = {};
        for (const m of VALID_MODES) if (v[m]) out.profiles[m] = sanitizeProfile(v[m]);
      }
      continue;
    }
    if (k === 'shotZoom') {
      // Until 0.68 this was one of four words, picked from a list in Settings.
      const n = { close: 12, medium: 8, wide: 4, keep: 0 }[v] ?? (typeof v === 'number' ? v : NaN);
      if (Number.isFinite(n)) out[k] = Math.min(17, Math.max(0, Math.round(n)));
      continue;
    }
    if (k === 'captureScreen') { const c = String(v ?? '').trim(); if (/^(game|primary|[1-9])$/.test(c)) out[k] = c; continue; }
    if (k === 'captureHotkey' || k === 'lootCheckHotkey' || k === 'lootScanHotkey') { out[k] = String(v ?? '').trim().slice(0, 40); continue; }
    if (k === 'lootHoverMs') { const n = Number(v); if (Number.isFinite(n)) out[k] = Math.min(3000, Math.max(300, Math.round(n))); continue; }
    if (typeof def === 'boolean') out[k] = Boolean(v);
    else if (typeof def === 'number') { const n = Number(v); if (Number.isFinite(n)) out[k] = Math.max(0, Math.round(n)); }
    else if (typeof def === 'string') out[k] = String(v ?? '').trim();
  }
  return out;
}

module.exports = { Settings, dataDir, DEFAULTS, VALID_MODES, PROFILE_DEFAULTS };
