'use strict';
// Turns text from the game's own log files into events. Pure functions, no I/O.
//
// A log entry starts with a header line like
//   2026-12-14 21:03:11.123 -05:00|0.16.1.0.36000|Info|application|TRACE-NetworkGameCreate ...
// and may be followed by a JSON block (notifications log) that starts with "{" at the start of a line.

const HEADER = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})(?: [+-]\d{2}:\d{2})?\|(.*)$/;

// Splits text into entries. Returns { entries, rest } where rest is an unfinished entry to keep
// until more text arrives.
function splitEntries(text, { final = false, keepBody = false } = {}) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const entries = [];
  let cur = null;
  let lastLineComplete = /\n$/.test(text);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = HEADER.exec(line);
    if (m) {
      if (cur) entries.push(cur);
      const parts = m[2].split('|');
      cur = { time: m[1], header: line, level: parts[1] || '', category: parts[2] || '', message: parts.slice(3).join('|').trim(), body: [] };
    } else if (cur) {
      cur.body.push(line);
    }
  }
  let rest = '';
  if (cur) {
    if (final || isComplete(cur, lastLineComplete)) entries.push(cur);
    else rest = [cur.header, ...cur.body].join('\n');
  }
  for (const e of entries) {
    e.json = parseJsonBody(e.body);
    // Some builds may write the JSON on the header line itself.
    if (!e.json) { const at = e.message.indexOf('{'); if (at >= 0) { try { e.json = JSON.parse(e.message.slice(at)); } catch { /* not JSON */ } } }
    if (keepBody) e.bodyHead = e.body.filter(l => l.trim()).slice(0, 4);
    delete e.body;
  }
  return { entries, rest };
}

function isComplete(entry, lastLineComplete) {
  const bodyText = entry.body.join('\n').trim();
  if (!bodyText) return lastLineComplete;
  if (!bodyText.startsWith('{')) return lastLineComplete;
  try { JSON.parse(bodyText); return true; } catch { return false; }
}

function parseJsonBody(body) {
  const start = body.findIndex(l => l.trimStart().startsWith('{'));
  if (start < 0) return null;
  const text = body.slice(start).join('\n').trim();
  try { return JSON.parse(text); } catch { return null; }
}

const TASK_STATUS = { 10: 'started', 11: 'failed', 12: 'finished' };
const FLEA_SOLD_TEMPLATE = '5bdabfb886f7743e152e867e 0';

function eventsFromEntry(e) {
  const out = [];
  const msg = e.message || '';
  const at = e.time;

  let m = /Session mode: ([A-Za-z0-9_-]+)/.exec(msg);
  if (m) out.push({ type: 'sessionMode', mode: sessionModeToGameMode(m[1]), raw: m[1], at });

  if (msg.includes('scene preset path:')) {
    m = /scene preset path:\s*(maps\/[A-Za-z0-9_]+\.bundle)/.exec(msg);
    if (m) out.push({ type: 'mapLoading', scene: m[1], at });
  }

  if (msg.includes('TRACE-NetworkGameCreate')) {
    const loc = /Location: ([^,\s]+)/.exec(msg);
    const raid = /shortId: ([A-Z0-9]{6})/.exec(msg);
    // Whose raid it is: a Scav has a profile of his own, so its number isn't the PMC's one from the menu.
    const who = /Profileid: ([0-9a-z]+)/i.exec(loc ? msg : '');
    if (loc) out.push({ type: 'raidStart', mapNameId: loc[1], raidId: raid ? raid[1] : null, profileId: who ? who[1] : null, online: /RaidMode: Online/.test(msg), at });
  }

  if (/^GameStarted\b/.test(msg)) out.push({ type: 'raidLive', at });
  if (/Network game matching (aborted|cancelled)/.test(msg)) out.push({ type: 'matchCancelled', at });

  // The game picks the character again when it's back in the menu, so a raid that was running isn't any more
  // (it may still be rejoined). Many raids end with this alone: other apps' authors found "UserMatchOver" missing
  // from most of their logs. The line's name has changed with the game's versions; "Init" is written there too.
  m = /\b(?:(?:Complete)?Select(?:ed)?Profile|PrepareSelectedProfileLocally) ProfileId:(\w*)/.exec(msg);
  if (m || /^Init: pstrGameVersion/.test(msg)) out.push({ type: 'inMenu', ...(m?.[1] ? { profileId: m[1] } : {}), at });

  if (msg.includes('Got notification | UserMatchOver')) {
    out.push({ type: 'raidEnd', mapNameId: e.json?.location ?? null, raidId: e.json?.shortId ?? null, at });
  }

  // Every chat notification is counted, so the app can tell "no quest messages" from "messages it can't read".
  // The game logs each one twice: "Got notification | ChatMessageReceived" with the message, then a
  // "NotificationMessageProcessor ... Received notification: Type: ChatMessageReceived" echo with none.
  // Only the first is counted, so the echo doesn't read as a message the app couldn't read.
  if (msg.includes('ChatMessageReceived') && !msg.includes('NotificationMessageProcessor')) out.push({ type: 'chat', readable: !!e.json?.message, messageType: e.json?.message?.type ?? null, at });

  if (msg.includes('Got notification | ChatMessageReceived') && e.json?.message) {
    const message = e.json.message;
    const status = TASK_STATUS[message.type];
    if (status && typeof message.templateId === 'string') {
      out.push({ type: 'task', status, templateId: message.templateId, taskId: message.templateId.split(' ')[0], ...(/^[0-9a-f]{24}$/.test(e.json.dialogId || '') ? { trader: e.json.dialogId } : {}), at }); // the chat is the trader's
    }
    if (message.type === 4 && message.templateId === FLEA_SOLD_TEMPLATE) {
      const sd = message.systemData || {};
      out.push({ type: 'fleaSold', itemId: sd.soldItem ?? null, buyer: sd.buyerNickname ?? null, count: sd.itemCount ?? null, at });
    }
  }
  return out;
}

// The game's name for its mode -> 'regular' | 'pve' | 'pvp-season', or null when it's a name the app
// doesn't know. Any name that mentions a season counts as the PvP season, whatever its number or
// spelling ("PvpSeason", "Seasonal", "PvP_Season2"), so a new season is never taken for regular PvP.
// A name the app doesn't know is never guessed to be regular PvP: quest updates under it are held.
function sessionModeToGameMode(raw) {
  const r = String(raw).toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!r) return null;
  if (/season|szn/.test(r)) return 'pvp-season';
  if (r === 'pve' || r === 'pvecoop' || r === 'coop') return 'pve';
  if (r === 'regular' || r === 'pvp') return 'regular';
  return null;
}

// Parser with a carry-over buffer for one file.
class LogStream {
  constructor() { this.rest = ''; }
  push(text) {
    const { entries, rest } = splitEntries(this.rest + text);
    this.rest = rest;
    return entries.flatMap(eventsFromEntry);
  }
  flush() {
    const { entries } = splitEntries(this.rest, { final: true });
    this.rest = '';
    return entries.flatMap(eventsFromEntry);
  }
}

module.exports = { splitEntries, eventsFromEntry, sessionModeToGameMode, LogStream, TASK_STATUS };
