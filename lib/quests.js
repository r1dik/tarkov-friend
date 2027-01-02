'use strict';
// Quest helpers: earlier required quests, and matching quest names in text read from a picture.

// Earlier quests a quest needs, walking back through the whole chain.
// A requirement that needs the earlier quest completed means it is done; one that only needs it
// started (or allows either) means it is at least active. Requirements that only allow "failed" are left alone,
// and one that takes a finished or a failed quest is met by a failed one.
// Returns [{ id, name, status }] for those not already at that status (done counts for active).
function missingPrerequisites(tasks, taskId, progress = {}) {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const want = new Map(); // id -> 'done' | 'active'
  const visit = (id, depth) => {
    const t = byId.get(id);
    if (!t || depth > 60) return;
    for (const req of t.taskRequirements || []) {
      const rid = req.task?.id;
      if (!rid || !byId.has(rid)) continue;
      const st = (req.status || []).map(s => String(s).toLowerCase());
      let need = null;
      if (st.includes('active')) need = 'active';
      else if (st.includes('complete') || st.length === 0) need = 'done';
      if (!need) continue;
      if (st.includes('failed') && progress[rid] === 'failed') continue;
      const prev = want.get(rid);
      if (prev === 'done' || prev === need) continue;
      want.set(rid, need);
      visit(rid, depth + 1);
    }
  };
  visit(taskId, 0);
  const out = [];
  for (const [id, status] of want) {
    const cur = progress[id];
    if (cur === 'done') continue;
    if (status === 'active' && cur === 'active') continue;
    out.push({ id, name: byId.get(id).name, status });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’'`´]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Best similarity (0..1) of a quest name to any run of words in a line of text.
function bestWindowScore(nameTokens, lineTokens) {
  const name = nameTokens.join(' ');
  // Numbers must match exactly, so "Part 1" never passes for "Part 10".
  const nums = toks => toks.filter(t => /^\d+$/.test(t)).join(',');
  const nameNums = nums(nameTokens);
  let best = 0;
  const n = nameTokens.length;
  for (const len of [n - 1, n, n + 1]) {
    if (len < 1 || len > lineTokens.length) continue;
    for (let i = 0; i + len <= lineTokens.length; i++) {
      const winTokens = lineTokens.slice(i, i + len);
      const win = winTokens.join(' ');
      if (win === name) return 1;
      if (nums(winTokens) !== nameNums) continue;
      // A one-word name may have a misread letter, but not an extra or missing one ("Shortages").
      if (n === 1 && (len !== 1 || win.length !== name.length)) continue;
      const d = levenshtein(win, name);
      best = Math.max(best, 1 - d / Math.max(win.length, name.length));
    }
  }
  return best;
}

// Finds quest names in OCR text. Short names must match exactly; longer ones may have a few
// misread letters. Returns [{ taskId, name, trader, score, line }], best first.
function matchQuestNames(text, tasks) {
  const lines = String(text || '').split(/\r?\n/).map(l => ({ raw: l.trim(), tokens: normalize(l).split(' ').filter(Boolean) })).filter(l => l.tokens.length);
  // One entry per distinct name (some quests exist once per faction under the same name).
  const byName = new Map();
  for (const t of tasks) {
    const key = normalize(t.name);
    if (key.length < 3) continue;
    const cur = byName.get(key);
    if (!cur || (cur.factionName && cur.factionName !== 'Any' && t.factionName === 'Any')) byName.set(key, t);
  }
  const found = [];
  for (const [key, t] of byName) {
    const tokens = key.split(' ');
    const minScore = key.length <= 6 ? 1 : key.length <= 12 ? 0.86 : 0.82;
    let best = { score: 0, line: '' };
    for (const l of lines) {
      const s = bestWindowScore(tokens, l.tokens);
      if (s > best.score) best = { score: s, line: l.raw, lineKey: l.tokens.join(' ') };
      if (s === 1) break;
    }
    if (best.score >= minScore) found.push({ taskId: t.id, name: t.name, trader: t.trader?.name || '', score: Math.round(best.score * 100) / 100, line: best.line, key, lineKey: best.lineKey });
  }
  // Drop a name that is only part of a longer matched name on the same line
  // (for example "Shortage" when the line says "Shortage - Part 2" ... or similar).
  const kept = found.filter(f => !found.some(o => o !== f && o.key.length > f.key.length && o.lineKey === f.lineKey && o.score >= f.score && ` ${o.key} `.includes(` ${f.key} `)));
  return kept.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map(({ key, lineKey, ...rest }) => rest);
}

module.exports = { missingPrerequisites, matchQuestNames, normalize, levenshtein };
