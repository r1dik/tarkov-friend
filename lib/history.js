'use strict';
// Reads every log folder the game has kept (not only the newest) and collects quest events,
// so quests started or finished before Tarkov Friend was installed can be brought in.
// Read-only: it only opens the game's own log files.
const fs = require('fs');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { LogStream } = require('./logparse');

const LOG_FILE = /(application|notifications)(_\d+)?\.log$/i;
const CHUNK = 4 * 1024 * 1024;

function logTime(at) {
  const t = Date.parse(String(at).replace(' ', 'T'));
  return Number.isFinite(t) ? t : null;
}

// Returns { folders, events } where events are quest events in time order, each with the
// game mode that was active when it happened (from the "Session mode" lines), or null if unknown.
function scanLogHistory(logsFolder) {
  let names = [];
  try { names = fs.readdirSync(logsFolder).filter(n => n.startsWith('log_')); } catch { return { folders: 0, events: [], chats: 0, unreadable: 0 }; }
  const sessions = [];
  let chats = 0, unreadable = 0;
  for (const name of names) {
    const full = path.join(logsFolder, name);
    try { if (!fs.statSync(full).isDirectory()) continue; } catch { continue; }
    const evs = [];
    let files = [];
    try { files = fs.readdirSync(full).filter(f => LOG_FILE.test(f)); } catch { /* skip */ }
    for (const f of files) {
      const stream = new LogStream();
      let fd;
      try {
        fd = fs.openSync(path.join(full, f), 'r');
        const buf = Buffer.alloc(CHUNK);
        const decoder = new StringDecoder('utf8'); // keeps a character split across chunks
        const keep = ev => {
          if (ev.type === 'chat') { chats++; if (!ev.readable) unreadable++; return; }
          if (ev.type === 'task' || ev.type === 'sessionMode') evs.push(ev);
        };
        let n;
        while ((n = fs.readSync(fd, buf, 0, CHUNK, null)) > 0) stream.push(decoder.write(buf.subarray(0, n))).forEach(keep);
        stream.push(decoder.end()).forEach(keep);
        stream.flush().forEach(keep);
      } catch { /* unreadable file: skip */ } finally { if (fd !== undefined) fs.closeSync(fd); }
    }
    evs.forEach((ev, i) => { ev.t = logTime(ev.at) ?? 0; ev.i = i; });
    evs.sort((a, b) => a.t - b.t || a.i - b.i);
    sessions.push({ name, events: evs, start: evs[0]?.t ?? 0 });
  }
  sessions.sort((a, b) => a.start - b.start || (a.name < b.name ? -1 : 1));
  const events = [];
  // What the game itself called its mode, per game launch: { raw: { sessions, quests, first, last } }.
  const rawModes = {};
  for (const s of sessions) {
    let mode = null; // each game launch writes its own folder and says its mode
    let unknownRaw = null; // the newest mode name the app doesn't know, if the game said one
    const said = new Set();
    let quests = 0;
    for (const ev of s.events) {
      if (ev.type === 'sessionMode') {
        said.add(ev.raw);
        // A name the app doesn't know: what follows is held, never put on whichever mode came before.
        if (ev.mode) { mode = ev.mode; unknownRaw = null; } else { mode = null; unknownRaw = ev.raw; }
        continue;
      }
      quests++;
      events.push({ status: ev.status, taskId: ev.taskId, at: ev.at, t: ev.t, mode, unknownRaw, folder: s.name });
    }
    for (const raw of said.size ? said : ['(none)']) {
      const r = rawModes[raw] || (rawModes[raw] = { sessions: 0, quests: 0, first: s.name, last: s.name });
      r.sessions++; r.quests += quests; r.last = s.name;
    }
  }
  return { folders: sessions.length, events, chats, unreadable, rawModes };
}

module.exports = { scanLogHistory, logTime };
