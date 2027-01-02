'use strict';
// Hideout stations: every level with what it needs, which levels this character has built, the
// items still to keep, and reading station levels from a picture of the game's Hideout screen.
// The user, Dec 18: "can it track things when we upgrade parts of the hideout" -> "Do both" (a tick
// list and a screenshot reader).
const { normalize, levenshtein } = require('./quests');

// Roubles, dollars and euros: money, not loot to keep.
const MONEY = { '5449016a4bdc2d6f028b456f': '₽', '5696686a4bdc2da3298b456a': '$', '569668774bdc2da2298b4568': '€' };

const refId = r => (typeof r === 'string' ? r : r?.id ?? null);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : null);

// Accepts the prebuilt file and the GraphQL answer. traders: the traders file (id -> { name }).
// Returns [{ id, name, key, levels: [{ level, seconds, items: [{ id, count }], traders: [{ name, level }],
//   skills: [{ name, level }], stations: [{ id, name, level }] }] }], sorted by name.
function normalizeStations(raw, traders) {
  const d = raw?.data ?? raw;
  let stations = d?.hideoutStations ?? d?.stations ?? d?.hideout ?? d;
  if (stations && !Array.isArray(stations)) stations = Object.entries(stations).map(([id, s]) => (s && typeof s === 'object' ? { id, ...s } : null));
  const tlist = traders?.traders ?? traders?.data?.traders ?? traders ?? {};
  const traderName = t => {
    if (t && typeof t === 'object' && t.name) return t.name;
    const id = refId(t);
    if (!id) return null;
    if (Array.isArray(tlist)) return tlist.find(x => x?.id === id)?.name || id;
    return tlist[id]?.name || id;
  };
  const list = (stations || []).filter(st => st && typeof st === 'object' && Array.isArray(st.levels));
  const nameOf = new Map(list.map(st => [st.id, st.name || st.normalizedName]));
  const out = list.map(st => {
    const name = st.name || st.normalizedName || 'Station';
    return {
      id: String(st.id || st.normalizedName || name),
      name,
      key: st.normalizedName || normalize(name).replace(/ /g, '-'),
      levels: st.levels.filter(lv => num(lv?.level) != null).map(lv => ({
        level: num(lv.level),
        seconds: num(lv.constructionTime) ?? 0,
        items: (lv.itemRequirements || []).map(r => ({ id: refId(r.item), count: num(r.count ?? r.quantity) || 1 })).filter(r => r.id),
        traders: (lv.traderRequirements || []).map(r => ({ name: traderName(r.trader), level: num(r.value ?? r.level) })).filter(r => r.name && r.level),
        skills: (lv.skillRequirements || []).map(r => ({ name: r.skill?.name || r.name || refId(r.skill), level: num(r.level ?? r.value) })).filter(r => r.name && r.level),
        stations: (lv.stationLevelRequirements || []).map(r => {
          const id = refId(r.station);
          return { id, name: (typeof r.station === 'object' && r.station?.name) || nameOf.get(id) || id, level: num(r.level) };
        }).filter(r => r.id && r.level && r.id !== st.id), // its own earlier level goes without saying
      })).sort((a, b) => a.level - b.level),
    };
  }).filter(st => st.levels.length);
  if (!out.length) throw new Error('the hideout file had no stations');
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// The flat list the loot check uses: [{ station, level, items }] for levels not built yet.
function levelsStillNeeded(stations, built = {}) {
  const out = [];
  for (const st of stations) {
    const have = built[st.id] || 0;
    for (const lv of st.levels) {
      const items = lv.items.filter(i => !MONEY[i.id]);
      if (lv.level > have && items.length) out.push({ station: st.name, stationId: st.id, level: lv.level, items });
    }
  }
  return out;
}

// Items to keep for the levels not built yet. nextOnly: only the next level of each station.
// Returns [{ id, count, uses: [{ station, level, count }] }], biggest count first.
function itemsToKeep(stations, built = {}, { nextOnly = false } = {}) {
  const byId = new Map();
  for (const st of stations) {
    const have = built[st.id] || 0;
    const todo = st.levels.filter(lv => lv.level > have);
    for (const lv of nextOnly ? todo.slice(0, 1) : todo) {
      for (const it of lv.items) {
        if (MONEY[it.id]) continue;
        if (!byId.has(it.id)) byId.set(it.id, { id: it.id, count: 0, uses: [] });
        const e = byId.get(it.id);
        e.count += it.count;
        e.uses.push({ station: st.name, level: lv.level, count: it.count });
      }
    }
  }
  return [...byId.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
}

// Money the levels not built yet cost: { '₽': n, '$': n, '€': n } (only those needed).
function moneyNeeded(stations, built = {}, { nextOnly = false } = {}) {
  const out = {};
  for (const st of stations) {
    const todo = st.levels.filter(lv => lv.level > (built[st.id] || 0));
    for (const lv of nextOnly ? todo.slice(0, 1) : todo) for (const it of lv.items) if (MONEY[it.id]) out[MONEY[it.id]] = (out[MONEY[it.id]] || 0) + it.count;
  }
  return out;
}

function maxLevel(st) { return st.levels.reduce((m, lv) => Math.max(m, lv.level), 0); }

// --------------------------------------------------------------- reading a Hideout screenshot
// words: [{ text, x0, y0, x1, y1 }] from the OCR, in picture pixels. Finds station names, and the level
// written next to each ("LEVEL 2", "Lvl. 2", "02", or a lone digit close by). Returns
// [{ stationId, name, level|null, score, box, cap }] (box: where the name is; cap: its capital letter height), plus pmcLevel when the picture looks like the character screen.
const LEVEL_WORD = /^(level|lvl|lv|lev|levei|ievel|1evel|уровень|ур)\.?:?$/i;

function readHideoutWords(words, stations) {
  const ws = (words || []).map(w => ({ ...w, key: normalize(w.text) })).filter(w => w.key && Number.isFinite(w.x0) && Number.isFinite(w.y0));
  // Reading order: rows by height, then left to right.
  ws.sort((a, b) => (Math.abs(a.y0 - b.y0) < Math.max(6, (a.y1 - a.y0) / 2) ? a.x0 - b.x0 : a.y0 - b.y0));
  const hits = [];
  for (const st of stations) {
    const target = normalize(st.name);
    if (target.length < 3) continue;
    const n = target.split(' ').length;
    let best = null;
    for (let i = 0; i < ws.length; i++) {
      for (let len = Math.max(1, n - 1); len <= n + 1 && i + len <= ws.length; len++) {
        const group = ws.slice(i, i + len);
        // Words of one name sit on one line, close together.
        const h = Math.max(...group.map(w => w.y1 - w.y0));
        if (group.some((w, k) => k && (Math.abs(w.y0 - group[0].y0) > h || w.x0 - group[k - 1].x1 > h * 3))) continue;
        const text = group.map(w => w.key).join(' ');
        const score = 1 - levenshtein(text, target) / Math.max(text.length, target.length);
        if (!best || score > best.score) best = { score, group, h };
      }
    }
    const need = target.length <= 5 ? 1 : target.length <= 10 ? 0.84 : 0.8;
    if (best && best.score >= need) {
      const g = best.group;
      hits.push({ st, score: best.score, box: { x0: Math.min(...g.map(w => w.x0)), y0: Math.min(...g.map(w => w.y0)), x1: Math.max(...g.map(w => w.x1)), y1: Math.max(...g.map(w => w.y1)) }, h: best.h, used: new Set(g) });
    }
  }
  // A name that sits inside a longer matched name on the same spot is the same text ("Stash" in "Stash ...").
  const kept = hits.filter(a => !hits.some(b => b !== a && normalize(b.st.name).length > normalize(a.st.name).length && [...a.used].every(w => b.used.has(w))));
  const levelOf = hit => {
    const { box, h } = hit;
    let best = null;
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i];
      if (hit.used.has(w)) continue;
      let digit = null, tagged = false;
      const glued = /^(?:level|lvl|lv)\.?:?(\d)$/i.exec(w.text.trim());
      if (glued) { digit = Number(glued[1]); tagged = true; }
      else if (/^0?\d$/.test(w.text.trim())) { digit = Number(w.text.trim()); tagged = i > 0 && LEVEL_WORD.test(ws[i - 1].text.trim()) && Math.abs(ws[i - 1].y0 - w.y0) < h; }
      if (digit == null || digit > maxLevel(hit.st)) continue;
      const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2;
      // Close to the name: on its line to the right, or just under or over it.
      if (cx < box.x0 - h * 3 || cx > box.x1 + h * 10 || cy < box.y0 - h * 3 || cy > box.y1 + h * 4) continue;
      const dist = Math.hypot(Math.max(0, box.x0 - cx, cx - box.x1), Math.max(0, box.y0 - cy, cy - box.y1)) / h - (tagged ? 4 : 0);
      if (!best || dist < best.dist) best = { digit, dist };
    }
    return best ? best.digit : null;
  };
  // Height of the name's capital letters: a word with a letter that hangs below the line is that much taller.
  const capOf = hit => Math.min(...[...hit.used].map(w => (w.y1 - w.y0) * (/[gjpqy,]/.test(w.text) ? 0.8 : 1)));
  const found = kept.map(hit => ({ stationId: hit.st.id, name: hit.st.name, level: levelOf(hit), score: Math.round(hit.score * 100) / 100, box: hit.box, cap: Math.round(capOf(hit) * 10) / 10 }));
  const out = { stations: found.sort((a, b) => a.name.localeCompare(b.name)), pmcLevel: null };
  // Character screen: "LEVEL 42" (or "LEVEL" then "42") with no station names around.
  if (!found.length) {
    for (let i = 0; i < ws.length; i++) {
      const t = ws[i].text.trim();
      const glued = /^(?:level|lvl)\.?:?(\d{1,2})$/i.exec(t);
      const next = ws[i + 1]?.text.trim();
      const n = glued ? Number(glued[1]) : (LEVEL_WORD.test(t) && /^\d{1,2}$/.test(next || '') ? Number(next) : null);
      if (n && n >= 1 && n <= 79) { out.pmcLevel = n; break; }
    }
  }
  return out;
}

module.exports = { normalizeStations, levelsStillNeeded, itemsToKeep, moneyNeeded, readHideoutWords, maxLevel, MONEY };
