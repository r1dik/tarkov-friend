'use strict';
// Deletes old game log folders, only when he presses the button in Settings and confirms the list.
// Only direct children of the Logs folder named like the game's own session folders
// (log_2026.12.18_2-03-55_...), holding nothing but files, are ever touched. The running
// session's folder, the newest one and any folder written to in the last few minutes stay.
const fs = require('fs');
const path = require('path');

const NAME = /^log_(\d{4})\.(\d{2})\.(\d{2})_(\d{1,2})-(\d{2})-(\d{2})_[\w.-]*$/;
const RECENT_MS = 10 * 60e3;

function folderDate(name) {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const t = new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isFinite(t) ? t : null;
}

// What a cleanup would delete. keep: folder names never to delete (the session being watched).
function previewLogCleanup(logsDir, { keep = [], recentMs = RECENT_MS, now = Date.now() } = {}) {
  let root;
  try { root = fs.realpathSync(logsDir); } catch { return { found: false }; }
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return { found: false }; }
  const named = entries.filter(e => NAME.test(e.name)).sort((a, b) => folderDate(a.name) - folderDate(b.name) || a.name.localeCompare(b.name));
  const newest = named.length ? named[named.length - 1].name : null;
  const folders = [], skipped = [];
  for (const e of named) {
    const full = path.join(root, e.name);
    let st;
    try { st = fs.lstatSync(full); } catch { continue; }
    if (st.isSymbolicLink() || !st.isDirectory()) { skipped.push({ name: e.name, reason: 'not a plain folder' }); continue; }
    if (keep.includes(e.name)) { skipped.push({ name: e.name, reason: 'the game session being watched now' }); continue; }
    if (e.name === newest) { skipped.push({ name: e.name, reason: 'the newest session' }); continue; }
    let inside;
    try { inside = fs.readdirSync(full, { withFileTypes: true }); } catch { skipped.push({ name: e.name, reason: "couldn't be read" }); continue; }
    let size = 0, latest = st.mtimeMs, odd = false, logs = 0;
    for (const f of inside) {
      if (!f.isFile()) { odd = true; break; }
      let fst;
      try { fst = fs.lstatSync(path.join(full, f.name)); } catch { odd = true; break; }
      if (!fst.isFile()) { odd = true; break; }
      size += fst.size;
      latest = Math.max(latest, fst.mtimeMs);
      if (/\.log$/i.test(f.name)) logs++;
    }
    if (odd) { skipped.push({ name: e.name, reason: 'holds something other than log files' }); continue; }
    if (inside.length && !logs) { skipped.push({ name: e.name, reason: 'holds no log files' }); continue; }
    if (now - latest < recentMs) { skipped.push({ name: e.name, reason: 'written to in the last few minutes' }); continue; }
    folders.push({ name: e.name, date: folderDate(e.name), size, files: inside.length });
  }
  return {
    found: true,
    folder: root,
    folders,
    count: folders.length,
    size: folders.reduce((n, f) => n + f.size, 0),
    first: folders.length ? folders[0].date : null,
    last: folders.length ? folders[folders.length - 1].date : null,
    skipped,
  };
}

// Deletes exactly the named folders, each checked again first; anything that changed is left.
function runLogCleanup(logsDir, names, opts = {}) {
  const now = previewLogCleanup(logsDir, opts);
  if (!now.found) return { found: false, removed: [], size: 0, left: names.map(name => ({ name, reason: 'Logs folder not found' })) };
  const ok = new Map(now.folders.map(f => [f.name, f]));
  const removed = [], left = [];
  let size = 0;
  for (const name of names) {
    const f = ok.get(name);
    if (!f) { left.push({ name, reason: 'changed since the list was made' }); continue; }
    const full = path.join(now.folder, name);
    try {
      for (const file of fs.readdirSync(full)) fs.unlinkSync(path.join(full, file));
      fs.rmdirSync(full);
      removed.push(name);
      size += f.size;
    } catch (err) {
      left.push({ name, reason: err.code === 'EBUSY' || err.code === 'EPERM' ? 'in use' : err.message });
    }
  }
  return { found: true, folder: now.folder, removed, size, left };
}

module.exports = { previewLogCleanup, runLogCleanup, folderDate };
