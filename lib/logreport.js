'use strict';
// A short, shareable report of how the game writes its logs, so a quest-tracking problem can be pinned down
// without anyone opening the log files. Read-only. Anything that could identify the player (account and
// profile numbers, nicknames, message and dialog ids) is masked; quest template ids stay, as they are the
// same for every player.
const fs = require('fs');
const path = require('path');
const { splitEntries, eventsFromEntry } = require('./logparse');

const LOG_FILE = /(application|notifications)(_\d+)?\.log$/i;
const MAX_READ = 64 * 1024 * 1024;

function mask(text) {
  return String(text)
    .replace(/("(?:[A-Za-z]*[Nn]ickname|[Nn]ame|aid|uid|accountId|AccountId|profileId|ProfileId|_id|dialogId|member|sid|token)"\s*:\s*)("[^"]*"|\d+)/g, '$1"…"')
    .replace(/(ProfileId|AccountId|profileid|accountid|Nickname|nickname)[:=]\s*\S+/g, '$1:…')
    .replace(/\b[0-9a-f]{24}\b/g, '<id>')
    .replace(/\b\d{6,}\b/g, '<n>')
    .slice(0, 400);
}

// Quest template ids: the first 24-hex word of templateId ("<quest id> <message>").
function templateQuest(t) { const m = /^([0-9a-f]{24})\b/.exec(String(t || '')); return m ? m[1] : null; }

function readHead(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, MAX_READ);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return { text: buf.toString('utf8'), size };
  } catch { return { text: '', size: 0 }; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// How the game logged each raid: the lines the app goes by, with their times. Raid IDs become "raid 1", "raid 2", so
// going back into one still shows. Nothing else of those lines is copied, as they hold the server's address and more.
const RAID_WORDS = { raidStart: 'loading', raidLive: 'live', inMenu: 'menu', raidEnd: 'over', matchCancelled: 'matching cancelled' };
const MAX_RAID_LINES = 40;
// What a line is called, without what it says: its first word, as a player's name may come after it.
const lineName = msg => /^\[?[A-Za-z][A-Za-z\-]{2,40}\]?/.exec(msg)?.[0] || '';
function raidLines(entries, raids) {
  const out = [];
  let live = false, others = null;
  const said = o => (o?.size ? [`      other lines in that raid: ${[...o].slice(0, 15).join(', ')}`] : []);
  for (const e of entries) {
    const evs = eventsFromEntry(e).filter(x => RAID_WORDS[x.type]);
    if (!evs.length && live && e.category === 'application') { const n = lineName(e.message); if (n) others.add(n); }
    for (const ev of evs) {
      // The menu lines come in threes, and at every start of the game: only the first after a raid says anything.
      if (ev.type === 'inMenu' && !live) continue;
      if (ev.type !== 'raidLive') { out.push(...said(live && others)); live = false; } else { live = true; others = new Set(); }
      if (ev.raidId && !raids.has(ev.raidId)) raids.set(ev.raidId, raids.size + 1);
      const what = [ev.raidId ? `raid ${raids.get(ev.raidId)}` : ev.type === 'raidStart' || ev.type === 'raidEnd' ? 'no raid ID' : '', ev.mapNameId ? mask(ev.mapNameId) : '', ev.type === 'raidStart' ? (ev.online ? 'online' : 'local') : '', ev.type === 'inMenu' ? lineName(e.message) : ''].filter(Boolean);
      out.push(`    ${ev.at.slice(11, 19)} ${RAID_WORDS[ev.type]}${what.length ? ` (${what.join(', ')})` : ''}`);
    }
  }
  if (live) out.push('    nothing after that in this file says the raid ended', ...said(others));
  return out.slice(-MAX_RAID_LINES);
}

// taskLists: { mode: Set of known quest ids and message ids }.
function buildLogReport(logsFolder, { sessions = 6, taskLists = {}, version = '' } = {}) {
  const lines = [`Tarkov Friend ${version} log report`, `Logs folder found: ${logsFolder ? 'yes' : 'no'}`];
  if (!logsFolder) return lines.join('\n');
  let names = [];
  try { names = fs.readdirSync(logsFolder).filter(n => n.startsWith('log_')); } catch { lines.push('Could not list the folder.'); return lines.join('\n'); }
  const dirs = names.map(n => { const full = path.join(logsFolder, n); try { const st = fs.statSync(full); return st.isDirectory() ? { n, full, t: st.mtimeMs } : null; } catch { return null; } }).filter(Boolean)
    .sort((a, b) => b.t - a.t);
  lines.push(`Game launches kept: ${dirs.length}`);
  const raids = new Map();
  for (const d of dirs.slice(0, sessions)) {
    lines.push('', `== ${d.n}`);
    let files = [];
    try { files = fs.readdirSync(d.full).filter(f => LOG_FILE.test(f)).sort(); } catch { /* none */ }
    if (!files.length) { lines.push('  no application or notifications log in it'); continue; }
    for (const f of files) {
      const { text, size } = readHead(path.join(d.full, f));
      const { entries } = splitEntries(text, { final: true, keepBody: true });
      lines.push(`  ${f}: ${Math.round(size / 1024)} KB, ${entries.length} entries${entries[0] ? `, first header: ${mask(entries[0].header).slice(0, 120)}` : ''}`);
      const modes = [...new Set(entries.map(e => /Session mode: ([^\s|]+)/.exec(e.message)?.[1]).filter(Boolean))];
      if (modes.length) lines.push(`    Session mode lines: ${modes.join(', ')}`);
      const raid = raidLines(entries, raids);
      if (raid.length) lines.push('    Raid lines:', ...raid.map(l => `  ${l}`));
      const chats = entries.filter(e => e.message.includes('ChatMessageReceived') && !e.message.includes('NotificationMessageProcessor'));
      if (!chats.length) continue;
      const types = {};
      const quests = [];
      const odd = [];
      for (const e of chats) {
        const m = e.json?.message;
        const key = m ? `type ${m.type}` : 'no readable message';
        types[key] = (types[key] || 0) + 1;
        if (m && [10, 11, 12].includes(m.type)) {
          const q = templateQuest(m.templateId);
          const known = Object.entries(taskLists).filter(([, set]) => set.has(q)).map(([k]) => k);
          quests.push(`${{ 10: 'started', 11: 'failed', 12: 'finished' }[m.type]} ${q || mask(m.templateId)} [${known.join('/') || 'in no list'}]`);
        }
        if (!m && odd.length < 3) odd.push(`    unreadable: ${mask(e.message)} | ${e.json ? `JSON keys: ${Object.keys(e.json).join(', ')}` : `next lines: ${(e.bodyHead || []).map(l => mask(l.trim())).join(' / ') || '(none)'}`}`);
      }
      lines.push(`    Chat notifications: ${chats.length} (${Object.entries(types).map(([k, v]) => `${k}: ${v}`).join(', ')})`);
      // The last few, plus every one that no quest list has, so an unknown quest can be looked up.
      const shown = new Set(quests.slice(-12));
      for (const q of quests) if (q.endsWith('[in no list]')) shown.add(q);
      for (const q of quests.filter(x => shown.has(x))) lines.push(`    quest ${q}`);
      lines.push(...odd);
    }
  }
  return lines.join('\n');
}

module.exports = { buildLogReport, mask };
