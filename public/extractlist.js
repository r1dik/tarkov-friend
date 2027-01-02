'use strict';
// The raid's own extracts (the user, Dec 27 2026): he brings up the game's extract list with O, the app's helper sees
// the green bar over it and takes a picture of just that list, and this reads the names and lights them up on the map.
//
// The first part is plain picture and text work on pixels, so the tests run it without a browser.
// A picture here is { data: RGBA bytes, width, height }.

// The bar over the list is one flat green: today (94, 184, 114), lime in older versions of the game.
const barGreen = (r, g, b) => g >= 90 && g - r >= 30 && g - b >= 25;
const EX_LINES_MAX = 40;

// Finds the green bar: { left, right, top, bottom } (right and bottom are the first pixels past it), or null.
// It goes by the look alone: one flat color, about eight times as wide as it is tall, dark right under it.
function findExtractBar({ data, width, height }) {
  const runs = [], at = (x, y) => (y * width + x) * 4;
  let most = 40;
  for (let y = 0; y < height; y++) {
    let from = -1, r = 0, g = 0, b = 0;
    for (let x = 0; x <= width; x++) {
      const o = at(x, y);
      const same = x < width && from >= 0 && Math.abs(data[o] - r) <= 18 && Math.abs(data[o + 1] - g) <= 18 && Math.abs(data[o + 2] - b) <= 18;
      if (same) continue;
      if (from >= 0 && x - from > most * 0.95) { runs.push({ left: from, right: x, y }); most = Math.max(most, x - from); }
      from = x < width && barGreen(data[o], data[o + 1], data[o + 2]) ? x : -1;
      if (from >= 0) { r = data[o]; g = data[o + 1]; b = data[o + 2]; }
    }
  }
  // Up and down along its left edge, which has no writing on it. The bar's very first line may be half mixed with
  // what's above it, so of the full-width lines the one with the most of its own color around it counts.
  let bar = null;
  for (const run of runs.filter(r => r.right - r.left > most * 0.95)) {
    if (bar && run.y < bar.bottom && run.left <= bar.left + 2) continue;
    const x = Math.min(run.left + Math.max(2, Math.round((run.right - run.left) * 0.008)), width - 1), c = at(x, run.y);
    const same = y => { const o = at(x, y); return [0, 1, 2].every(i => Math.abs(data[o + i] - data[c + i]) <= 24); };
    let top = run.y, bottom = run.y + 1;
    while (top > 0 && same(top - 1)) top--;
    while (bottom < height && same(bottom)) bottom++;
    if (!bar || bottom - top > bar.bottom - bar.top) bar = { left: run.left, right: run.right, top, bottom };
  }
  if (!bar) return null;
  const w = bar.right - bar.left, h = bar.bottom - bar.top;
  return h < 10 || w / h < 5 || w / h > 12 ? null : bar;
}

// One part of the picture as dark writing on white, made `tall` pixels high: { data: grey bytes, width, height, ink }.
// ink: how much of it is writing, 0 to 1. dark: the writing is darker than what's behind it (the green bar). The list is see-through, so what's darker than the writing is the game behind it.
function extractInk(px, [x0, y0, x1, y1], tall, dark = false) {
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(px.width, Math.round(x1)); y1 = Math.min(px.height, Math.round(y1));
  const w = x1 - x0, h = y1 - y0;
  if (w < 4 || h < 4) return null;
  const lum = (x, y) => { const o = (y * px.width + x) * 4; const v = Math.max(px.data[o], px.data[o + 1], px.data[o + 2]); return dark ? 255 - v : v; };
  const seen = new Uint32Array(256);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) seen[lum(x, y)]++;
  const share = p => { let n = 0; for (let v = 0; v < 256; v++) { n += seen[v]; if (n >= p * w * h) return v; } return 255; };
  const back = share(0.5), peak = share(0.995);
  const s = tall / h, W = Math.max(1, Math.round(w * s)), out = new Uint8ClampedArray(W * tall);
  const lo = back + (peak - back) * 0.25, span = Math.max(1, (peak - back) * 0.6);
  let ink = 0;
  for (let y = 0; y < tall; y++) {
    const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / s - 0.5)), ya = Math.floor(sy), yb = Math.min(h - 1, ya + 1), fy = sy - ya;
    for (let x = 0; x < W; x++) {
      const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / s - 0.5)), xa = Math.floor(sx), xb = Math.min(w - 1, xa + 1), fx = sx - xa;
      const v = (lum(x0 + xa, y0 + ya) * (1 - fx) + lum(x0 + xb, y0 + ya) * fx) * (1 - fy) + (lum(x0 + xa, y0 + yb) * (1 - fx) + lum(x0 + xb, y0 + yb) * fx) * fy;
      const d = Math.min(1, Math.max(0, (v - lo) / span));
      out[y * W + x] = 255 - Math.round(255 * d);
      ink += d;
    }
  }
  return { data: out, width: W, height: tall, ink: peak - back < 45 ? 0 : ink / (W * tall) };
}

// Is this part of the row red? The game turns an extract red when it isn't available (the user, Dec 27). A transit's
// own label is orange, with about two thirds as much green as red in it; a red has far less, dark or light. It counts
// whether the writing is red or what's behind it.
function rowIsRed(px, [x0, y0, x1, y1]) {
  x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(px.width, Math.round(x1)); y1 = Math.min(px.height, Math.round(y1));
  const vals = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = (y * px.width + x) * 4; vals.push([px.data[o], px.data[o + 1], px.data[o + 2]]); }
  if (vals.length < 50) return false;
  const lum = v => Math.max(v[0], v[1], v[2]), sorted = vals.map(lum).sort((a, b) => a - b);
  const back = sorted[Math.floor(sorted.length / 2)], peak = sorted[Math.floor(sorted.length * 0.995)];
  const red = v => v[0] >= 60 && v[1] < v[0] * 0.55 && v[2] < v[0] * 0.6;
  if (vals.filter(red).length > vals.length * 0.5) return true;
  if (peak - back < 45) return false;
  const ink = vals.filter(v => lum(v) >= back + (peak - back) * 0.55);
  return ink.filter(red).length > ink.length * 0.3;
}

// Every line of writing under the bar, top to bottom: { mid, label: box, name: box, time: box, step, gap }. Rows aren't all as tall: a
// closed extract has its reason on a second line ("Hostile to UN Force", the user's pictures, Dec 27), so the lines
// are looked for one by one, by the start they share at the panel's left. gap: from the line before, in row steps.
function extractLines(px, bar) {
  const w = bar.right - bar.left, step = (bar.bottom - bar.top) * 1.0435;
  const x0 = Math.round(bar.left + w * 0.03), x1 = Math.min(px.width, Math.round(bar.left + w * 0.22)), across = new Uint8Array(x1 - x0), found = [];
  let from = null;
  for (let y = Math.round(bar.bottom + step * 0.08); y <= px.height; y++) {
    let n = 0;
    if (y < px.height) {
      for (let x = x0; x < x1; x++) { const o = (y * px.width + x) * 4; across[x - x0] = Math.max(px.data[o], px.data[o + 1], px.data[o + 2]); }
      const back = Uint8Array.from(across).sort()[Math.floor(across.length * 0.3)]; // what is behind the writing on this line
      for (const v of across) if (v > back + 40) n++;
    }
    if (n >= (x1 - x0) * 0.08 && n <= (x1 - x0) * 0.9) { from ??= y; continue; }
    // Thinner: the gap between two rows, where the game shows through. Taller: the game itself, under the list.
    if (from != null && y - from >= step * 0.14 && y - from <= step * 0.62) found.push({ top: from, bottom: y });
    from = null;
    if (found.length >= EX_LINES_MAX) break;
  }
  const out = [];
  let before = bar.bottom - step / 2;
  found.forEach((l, i) => {
    const mid = (l.top + l.bottom) / 2, gap = (mid - before) / step;
    before = mid;
    // As much room around the writing as there is, without the next line's.
    const up = Math.min(step * 0.34, i ? mid - found[i - 1].bottom - 1 : step), down = Math.min(step * 0.34, found[i + 1] ? found[i + 1].top - mid - 1 : step);
    // Only the label is red on a closed row, its name stays grey. A clock can be red on an open one.
    out.push({ mid, gap, label: [bar.left + w * 0.02, mid - up, bar.left + w * 0.24, mid + down], name: [bar.left + w * 0.02, mid - up, bar.right - w * 0.005, mid + down], time: [bar.right + w * 0.03, mid - step * 0.34, bar.right + w * 0.32, mid + step * 0.34] });
  });
  return { lines: out, step, head: [bar.left + w * 0.12, bar.top + step * 0.14, bar.right - w * 0.01, bar.top + step * 0.82] };
}
// Writing at the size the reader likes, whatever room the line has: a little white is added over and under.
function lineInk(px, box, step) {
  const tall = Math.min(56, Math.max(20, Math.round((box[3] - box[1]) * 56 / (step * 0.68)))), ink = extractInk(px, box, tall);
  if (!ink || tall === 56) return ink;
  const data = new Uint8ClampedArray(ink.width * 56).fill(255);
  data.set(ink.data, ink.width * Math.floor((56 - tall) / 2));
  return { ...ink, data, height: 56 };
}

// "EXIT04 Boiler Room Basement (Co-op)" -> { kind: 'exit', label: 'EXIT', number: 4, name: 'Boiler Room Basement (Co-op)' }, or
// null when the line doesn't start the way the game's rows do. The reader takes the slashed 0 for all sorts of signs.
function parseExtractRow(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const m = /^[^A-Za-z]{0,3}(EX[I1l|]T|EXF[I1l|]L|TRANS[I1l|]T)\s?([^\sA-Za-z]{1,2}[OIlSBZ](?=\s)|[^\sA-Za-z]{1,4}|[OQDGU][^\sA-Za-z]|[OQDGUIlSBZ]{2})[\s.,:;-]*(.*)$/i.exec(t);
  if (!m) return null;
  const no = m[2].replace(/[.,:;-]+$/, '') || m[2], last = no.at(-1).replace(/[Il|\]]/, '1').replace(/S/i, '5').replace(/B/i, '8').replace(/Z/i, '2').replace(/[OQDGU@®]/i, '0');
  const tens = /[1-3]/.test(no.at(-2) || '') ? Number(no.at(-2)) : 0;
  return { kind: /^T/i.test(m[1]) ? 'transit' : 'exit', label: /^T/i.test(m[1]) ? 'TRANSIT' : /^EXF/i.test(m[1]) ? 'EXFIL' : 'EXIT', number: /\d/.test(last) ? tens * 10 + Number(last) || null : null, name: m[3].trim().replace(/^[Z7][B8&](?=-\d)/i, 'ZB') }; // the game's thin ZB reads as zB or 78
}

// The time side of a row: 'none' (nothing there), 'unknown' (??:??:??), 'time' (a clock) or 'unread'.
function parseExtractTime(text, ink) {
  if (!ink) return { state: 'none' };
  const t = String(text || '').replace(/\s+/g, '');
  const m = /(\d{1,2})[:.;]?(\d{2})[:.;]?(\d{2})$/.exec(t);
  // No raid lasts an hour, so the first digit is always 0 (it can read as 2).
  if (m && !t.includes('?') && m[2] < 60 && m[3] < 60) return { state: 'time', time: `0:${m[2]}:${m[3]}` };
  if (/\?/.test(t)) return { state: 'unknown' };
  return { state: 'unread' };
}

const exNorm = s => String(s || '').toLowerCase().replace(/[’'`´]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
// Letters the reader mixes up count as the same one.
const exLoose = s => exNorm(s).replace(/ /g, '').replace(/[oq]/g, '0').replace(/[il|]/g, '1').replace(/s/g, '5').replace(/rn/g, 'm');
// Signs that look alike count half (5 stands for s too): "Gates" is nearer to Gate 3 than to Gate 0.
const EX_NEAR = new Set(['53', '35', '83', '38', '80', '08']);
function exDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) { const up = row[j]; row[j] = Math.min(up + 1, row[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : EX_NEAR.has(a[i - 1] + b[j - 1]) ? 0.5 : 1)); diag = up; }
  }
  return row[b.length];
}
const exAlike = (a, b) => { const p = exLoose(a), q = exLoose(b); return p && q ? 1 - exDistance(p, q) / Math.max(p.length, q.length) : 0; };

// Puts the rows on the map's marks. marks: [{ key, kind: 'exit' | 'transit', names: [...], faction }].
// A row goes on a name only when it's close to it and clearly closer than to any other; else it stays unplaced and
// the app says so. Returns the rows with keys: [...] and place: the name on the map, or keys: [] and place: null.
function matchExtractRows(rows, marks) {
  const out = rows.map(r => {
    const byName = new Map();
    for (const m of marks) {
      if (m.kind !== r.kind) continue;
      for (const n of m.names) {
        const k = exNorm(n), cur = byName.get(k) || { name: n, score: exAlike(r.name, n), marks: [] };
        cur.marks.push(m);
        byName.set(k, cur);
      }
    }
    const found = [...byName.values()].sort((a, b) => b.score - a.score), [first] = found;
    // A name that is on the very same marks is the same place under another name.
    const next = found.find(f => f !== first && f.marks.some(m => !first.marks.includes(m)));
    const ok = first && first.score >= 0.72 && first.score - (next?.score || 0) >= 0.08;
    return { ...r, place: ok ? first.name : null, found: ok ? first.marks : [] };
  });
  // PMC and Scav extracts can share a name in different places: the rows that fit only one side say which list this is.
  const side = f => out.filter(r => r.found.length && r.found.every(m => m.faction === f)).length;
  const pmc = side('pmc'), scav = side('scav');
  // When the names don't say, the label does: his PMC's list had EXFIL01, his Scav's EXIT01 (Dec 27).
  const labels = out.filter(r => r.kind === 'exit').map(r => r.label), said = labels.length && labels.every(l => l === labels[0]) ? { EXFIL: 'pmc', EXIT: 'scav' }[labels[0]] : null;
  const mine = pmc > scav ? 'pmc' : scav > pmc ? 'scav' : said || null;
  return out.map(({ found, ...r }) => {
    const own = mine && found.some(m => m.faction === mine) ? found.filter(m => m.faction === mine || m.faction === 'shared') : found;
    return { ...r, keys: own.map(m => m.key) };
  });
}

// Reads one picture. read(ink, kind) -> the text on it (kind: 'line' or 'time').
// Returns null when there's no list bar on it, or { rows, atExtract }: atExtract is the bar an extract shows while
// you stand in it ("Stay in the extraction point"), which lists that one alone.
async function readExtractPicture(px, read) {
  const bar = findExtractBar(px);
  if (!bar) return null;
  const { lines, step, head } = extractLines(px, bar), rows = [];
  let missed = 0, last = null;
  for (const l of lines) {
    if (l.gap > 2.6) break; // the list has ended; this is the game under it
    const ink = lineInk(px, l.name, step), text = (ink?.ink ? await read(ink, 'line') : '').replace(/\s+/g, ' ').trim();
    const row = parseExtractRow(text);
    if (row) {
      missed = 0;
      // A tall row may have its time beside its second line.
      let end = { state: 'none' };
      const time = extractInk(px, l.time, 56);
      if (time?.ink) end = parseExtractTime(await read(time, 'time'), time.ink);
      rows.push(last = { ...row, raw: text, ...end, red: rowIsRed(px, l.label), reason: null, sure: true });
      continue;
    }
    // Closer than a row could be: the reason under the row before. Under the last row it only counts in red, since
    // the game itself starts there.
    if (last && l.gap < 0.8) {
      const words = text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).!?%]+$/g, ''), red = rowIsRed(px, l.label);
      if (/[A-Za-z]{3}/.test(words)) { last.reason = last.reason ? `${last.reason} ${words}` : words; last.sure = last.sure && red; }
      continue;
    }
    // One row the reader couldn't make out may still have others under it; two in a row is the end of the list.
    if (++missed > 1) break;
    rows.push({ kind: null, number: null, name: '', raw: text });
    last = null;
  }
  while (rows.length && !rows.at(-1).kind) rows.pop();
  if (rows.length && !rows.at(-1).sure) rows.at(-1).reason = null;
  rows.forEach((r, i) => { if (r.kind && !r.number) r.number = (rows[i - 1]?.kind === r.kind && rows[i - 1].number || (i ? NaN : 0)) + 1 || null; }); // the game counts them up
  const top = extractInk(px, head, 56, true);
  return { rows: rows.map(({ sure, ...r }) => r), atExtract: /stay|sta[vy] in/i.test(top?.ink ? await read(top, 'line') : '') };
}

// ---------------------------------------------------------------- the page
const extractsUi = { worker: null, queue: Promise.resolve(), said: null };

const extractKey = e => `exit|${e.code || e.id || e.name}|${Math.round(e.position?.x)}|${Math.round(e.position?.z)}`;
const transitKey = t => `transit|${t.id || t.description}|${Math.round(t.position?.x)}|${Math.round(t.position?.z)}`;

// Every place on one map that the game's list can name.
function extractMarksOf(view) {
  const apiMap = apiMapFor(view);
  const drop = EXTRACT_FIXES[view]?.drop || [];
  return [
    ...extractsHere(apiMap, view).filter(e => !drop.includes((e.name || '').toLowerCase())).map(e => ({ key: extractKey(e), kind: 'exit', names: e.names || [e.name || ''], faction: e.faction || 'shared', onMap: !!e.position, needs: extractNeeds(e, view) })),
    ...(apiMap?.transits || []).map(t => ({ key: transitKey(t), kind: 'transit', names: [t.description || 'Transit'], faction: 'shared', onMap: !!t.position })),
  ];
}
// This raid's rows, each with the places it was matched to; null when there's no list or another map is on screen.
function raidExtractRows() {
  const x = app.state?.extracts, map = app.state?.currentMap && viewOf(app.state.currentMap);
  if (!x?.rows || map !== app.viewMap) return null;
  const marks = extractMarksOf(map), needs = new Map(marks.map(m => [m.key, m.needs || []]));
  return matchExtractRows(x.rows, marks).map(r => ({ ...r, opens: clockOpens(r, r.keys.flatMap(k => needs.get(k) || []), app.state.raid?.liveAt) }));
}
function raidExtractMarks() {
  const rows = raidExtractRows();
  return rows && new Map(rows.flatMap(r => r.keys.map(k => [k, r])));
}

// What the game shows at the end of the row. ??:??:?? says nothing about whether an extract is open, so neither does the app.
const raidExtractTag = r => ({ unknown: '??:??:??', time: r.time || 'clock', unread: '?' }[r.state] || '');
// A clock goes on running after the list is gone, so the app runs it on from when the picture was taken.
const clockSeconds = t => { const m = /^(\d+):(\d\d):(\d\d)$/.exec(t || ''); return m ? m[1] * 3600 + m[2] * 60 + Number(m[3]) : null; };
const clockEnds = r => (r.state === 'time' && r.at && clockSeconds(r.time) != null ? r.at + clockSeconds(r.time) * 1000 : null);
// The game doesn't say what its clock runs to. On the user's picture (Dec 27, Railroad to Reserve) it ran out 10:03 into
// the raid, and players say that one opens 10 minutes in: only when the two agree like that does the app say so.
const clockOpens = (r, needs, liveAt) => { const end = clockEnds(r); return (end && liveAt && needs.find(n => n.opensAt && Math.abs(end - liveAt - n.opensAt * 60000) <= 60000)?.opensAt) || null; };
const clockText = (ends, opens, now = Date.now()) => { const s = Math.round((ends - now) / 1000); return s <= 0 ? (opens ? 'open now?' : '0:00') : `${opens ? 'opens in ' : ''}${s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const raidExtractTagHtml = r => { const ends = clockEnds(r), tag = ends ? clockText(ends, r.opens) : raidExtractTag(r); return tag ? ` <b class="ex-ask"${ends ? ` data-ends="${ends}"${r.opens ? ` data-opens="${r.opens}"` : ''}` : ''}>${esc(tag)}</b>` : ''; };
const raidExtractLabel = r => `${r.label || (r.kind === 'transit' ? 'TRANSIT' : 'EXIT')}${r.number ? String(r.number).padStart(2, '0') : ''}`;
function raidExtractSays(r) {
  const on = `On this raid's list as ${raidExtractLabel(r)}.${r.red ? ' The game had it in red when you last brought up the list, so it wasn\'t available then.' : ''}${r.reason ? ` It says: ${r.reason}.` : ''}`;
  if (r.state === 'unknown') return `${on} The game shows ??:??:?? next to it, so it may need something first or not be open.`;
  if (r.state === 'time') return `${on} The game showed a clock next to it, ${r.time}, and it's running on here. ${r.opens ? `It ends ${r.opens} minutes into the raid, which is when players say it opens.` : 'The game doesn\'t say what happens when it ends.'}`;
  if (r.state === 'unread') return `${on} The game shows something next to it that I couldn't read.`;
  return on;
}

// The raid's list in the map's sidebar.
function raidExtractPanel() {
  const s = app.state, raid = s?.raid, x = s?.extracts;
  if (!raidShown(raid) || !s.currentMap || viewOf(s.currentMap) !== app.viewMap) return '';
  const rows = raidExtractRows();
  if (!rows) {
    if (x?.watch?.status !== 'on') return '';
    return '<p class="hint ex-hint">Bring up the extract list in the game (O twice) and your extracts light up here.</p>';
  }
  const needsOf = new Map(extractMarksOf(app.viewMap).map(m => [m.key, m.needs || []]));
  const row = r => {
    if (!r.kind) return `<div class="ex-row bad"><span>A row I couldn't read</span>${r.raw ? `<span class="muted">Read as "${esc(r.raw)}"</span>` : ''}</div>`;
    return `<div class="ex-row${r.place ? '' : ' bad'}${r.red ? ' red' : ''}"><span><i>${esc(raidExtractLabel(r))}</i> ${esc(r.place || r.name)}${raidExtractTagHtml(r)}</span>${needChipsHtml(needsOf.get(r.keys[0]) || [])}${r.red ? `<span class="muted">${r.reason ? `Red in the game: ${esc(r.reason)}` : 'Red in the game: not available when you last looked'}</span>` : ''}${r.place ? '' : '<span class="muted">Couldn\'t place this name on the map</span>'}</div>`;
  };
  const placed = rows.filter(r => r.place).length;
  return `<div class="ex-mine"><h4>Your extracts this raid</h4>${rows.map(row).join('')}
    <p class="hint">${placed < rows.length ? `${placed} of ${rows.length} are on the map. ` : ''}Read at ${esc(new Date(x.at).toLocaleTimeString())}. If something is off, bring the list up again and I read it again. ??:??:?? is what the game shows; it doesn't say which ones are open.</p>
    <button type="button" data-clear-extracts>Clear</button></div>`;
}

// Its own reader, so a quest list or stash being read at the same time doesn't change its settings.
function extractWorker() {
  return (extractsUi.worker ||= (async () => {
    const base = new URL('vendor/tesseract/', location.href).href;
    const w = await Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base + 'tesseract-core-simd-lstm.wasm.js', langPath: base + 'lang', workerBlobURL: false });
    return w;
  })().catch(err => { extractsUi.worker = null; throw err; }));
}
function dropExtractWorker() {
  const w = extractsUi.worker;
  extractsUi.worker = null;
  w?.then(x => x.terminate()).catch(() => {});
}
async function readInk(ink, kind) {
  const c = document.createElement('canvas');
  c.width = ink.width; c.height = ink.height;
  const ctx = c.getContext('2d'), d = ctx.createImageData(ink.width, ink.height);
  for (let i = 0; i < ink.data.length; i++) { d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = ink.data[i]; d.data[i * 4 + 3] = 255; }
  ctx.putImageData(d, 0, 0);
  const w = await extractWorker();
  await w.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: kind === 'time' ? '0123456789:?' : '' });
  return (await w.recognize(c)).data.text;
}
async function readExtractImage(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth || img.width; c.height = img.naturalHeight || img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return readExtractPicture(ctx.getImageData(0, 0, c.width, c.height), readInk);
}

// A picture of the list, just taken. The app waits for the answer before it takes the next one.
function extractsOnCapture(item) {
  if (Date.now() - (item.at || 0) > 10e3) return; // left from before the page was opened
  extractsUi.queue = extractsUi.queue.then(async () => {
    let r = null;
    try { r = await readExtractImage(await loadImage(`/api/captures/file?id=${encodeURIComponent(item.id)}`)); }
    catch (err) { if (!/could not open/.test(err.message)) console.warn('extract list', err); } // another page of the app was quicker
    await api('/api/raid/extracts', { method: 'POST', body: JSON.stringify({ id: item.id, rows: r?.rows || [], atExtract: !!r?.atExtract }) }).catch(() => {});
  });
  return extractsUi.queue;
}

// Called with every update from the app. Answers true when the marks have to be drawn again.
function onRaidExtracts(prev) {
  const x = app.state.extracts, was = prev?.extracts;
  renderExtractStatus();
  if (x?.watch?.status === 'on' && was?.watch?.status !== 'on') extractWorker().catch(() => {}); // ready before he needs it
  if (x?.watch?.status !== 'on' && was?.watch?.status === 'on') dropExtractWorker();
  return JSON.stringify(x?.rows || null) !== JSON.stringify(was?.rows || null);
}
function renderExtractStatus() {
  const el = document.getElementById('extracts-status'), w = app.state?.extracts?.watch;
  if (!el) return;
  el.textContent = !app.settings?.extractList || !w ? '' : w.status === 'on' ? 'Looking for the list now.' : w.status === 'unsupported' ? 'Works when Tarkov Friend runs on Windows.' : w.status === 'error' ? `It isn't working: ${w.error}` : 'Starts by itself when a raid does.';
}
if (typeof document !== 'undefined') {
  setInterval(() => { for (const el of document.querySelectorAll('[data-ends]')) { const t = clockText(Number(el.dataset.ends), Number(el.dataset.opens)); if (el.textContent !== t) el.textContent = t; } }, 500);
  document.getElementById('raid-panel').addEventListener('click', e => {
    if (e.target.closest('[data-clear-extracts]')) api('/api/raid/extracts', { method: 'POST', body: '{"clear":true}' }).catch(err => toast(err.message, 'warn'));
  });
}
if (typeof module === 'object') module.exports = { findExtractBar, extractInk, extractLines, parseExtractRow, parseExtractTime, matchExtractRows, readExtractPicture, exAlike, rowIsRed, raidExtractSays, raidExtractLabel, clockOpens, clockText };
