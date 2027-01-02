/* In-raid loot checker. Two hotkeys (set in Settings or here):
   - check: the app takes a small picture around the mouse, finds the item under the pointer
     and shows what it's worth, its price per slot, and which quests or hideout upgrades still want it;
   - scan: the app takes a picture of the whole screen, finds every open item grid (backpack, rig,
     pockets, the container or body being looted, the stash) and ranks what it sees by price per slot.
   Pictures are read here and deleted straight away. Nothing touches the game: the server only
   copies the screen like the Snipping Tool does. Items are matched with the stash reader's item
   pictures (stash.js), so the first use fetches them from tarkov.dev once. */
'use strict';

const lootUi = {
  busy: false, queue: [], last: null, scan: null, history: [],
  warming: null, ready: false,
};
const LOOT_STALE_MS = 60e3; // a loot picture older than this (left over from before a restart) is just deleted

// ------------------------------------------------------------ getting ready
// Item pictures for every size, so the first hotkey press in a raid doesn't wait on downloads.
function warmLoot() {
  if (lootUi.warming) return lootUi.warming;
  lootUi.warming = (async () => {
    setLootStatus('Getting the item list ready...');
    const items = await loadStashCatalog();
    await ensureSigs(items, (d, t) => setLootStatus(`Getting item pictures from tarkov.dev, first time only: ${d} of ${t}...`));
    getStashWorker().catch(() => {}); // start the text reader in the background
    lootUi.ready = true;
    setLootStatus(lootReadyText());
  })().catch(err => { lootUi.warming = null; setLootStatus(`Couldn't get the item list ready: ${err.message}`); throw err; });
  return lootUi.warming;
}

function lootReadyText() {
  const hk = app.state?.capture?.hotkeys || {};
  const on = k => hk[k]?.status === 'on' ? hk[k].label : null;
  const parts = [];
  if (on('lootCheck')) parts.push(`${on('lootCheck')} checks the item under your mouse`);
  if (on('lootScan')) parts.push(`${on('lootScan')} scans the whole screen`);
  const hv = app.state?.capture?.hover;
  if (hv?.status === 'on') parts.push(`resting the mouse on an item for ${(hv.ms / 1000).toLocaleString()} s checks it`);
  const first = parts.join('; ');
  return parts.length ? `Ready. ${first[0].toUpperCase()}${first.slice(1)}.` : 'Ready. Set the two hotkeys above to use this in a raid.';
}

function setLootStatus(text) { const el = $('#loot-status'); if (el) el.textContent = text; }

// ------------------------------------------------------------ pictures in
async function lootOnCapture(item) {
  if (!item?.id || stashUi.captures.has(item.id)) return;
  stashUi.captures.set(item.id, item); // keeps the quest and stash readers away from it
  const url = `/api/captures/file?id=${encodeURIComponent(item.id)}`;
  if (Date.now() - (item.at || 0) > LOOT_STALE_MS) { deleteLootCapture(item.id); return; }
  let img;
  try { img = await loadImage(url); } catch (err) { setLootStatus(`Couldn't open the picture: ${err.message}`); deleteLootCapture(item.id); return; }
  deleteLootCapture(item.id); // read from memory from here on
  lootUi.queue.push({ item, img });
  if (!lootUi.busy) runLootQueue();
}

function deleteLootCapture(id) {
  api('/api/captures/clear', { method: 'POST', body: JSON.stringify({ ids: [id] }) }).catch(() => {});
}

async function runLootQueue() {
  lootUi.busy = true;
  try {
    while (lootUi.queue.length) {
      // A check waiting behind another check is old news: only the newest of each kind is read.
      const job = lootUi.queue.shift();
      if (lootUi.queue.some(q => q.item.purpose === job.item.purpose)) continue;
      try {
        if (job.item.purpose === 'loot-check') await lootCheck(job.img, job.item);
        else await lootScan(job.img, job.item);
      } catch (err) {
        console.error(err);
        setLootStatus(`Couldn't read the picture: ${err.message}`);
      }
    }
  } finally { lootUi.busy = false; }
}

// ------------------------------------------------------------ finding item grids anywhere on screen
// The game draws inventory cells at 63 px on a 1080 px tall screen and scales them with the height.
function cellFor(screenH) { return 63 * screenH / 1080; }

// Light-weight picture analysis: grey levels and the thin-line ridges, no stash-wide grid fit.
function analyseLootPicture(img) { return analyseCells(lootPixels(img)); }
const analyseCells = p => ({ ...p, ...analyseLootPixels(p.px, p.W, p.H) });
function lootPixels(img) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { canvas, px: ctx.getImageData(0, 0, W, H).data, W, H };
}

function analyseLootPixels(px, W, H) {
  const N = W * H;
  const g = new Float32Array(N);
  for (let i = 0, j = 0; j < N; i += 4, j++) g[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  const rx = new Float32Array(N), ry = new Float32Array(N);
  const hx = new Uint8Array(N), hy = new Uint8Array(N);
  const W2 = 2 * W;
  for (let y = 2; y < H - 2; y++) {
    const row = y * W;
    for (let x = 2; x < W - 2; x++) {
      const i = row + x, gi = g[i];
      // A line pixel stands out from the pixels two away and from at least one right next to it,
      // so the plain pixels beside a thin line don't count as line too.
      let v = gi - (g[i - 2] + g[i + 2]) * 0.5;
      if (v < 0) v = -v;
      rx[i] = v;
      if (v > 6 && (Math.abs(gi - g[i - 1]) > 3 || Math.abs(gi - g[i + 1]) > 3)) hx[i] = 1;
      v = gi - (g[i - W2] + g[i + W2]) * 0.5;
      if (v < 0) v = -v;
      ry[i] = v;
      if (v > 6 && (Math.abs(gi - g[i - W]) > 3 || Math.abs(gi - g[i + W]) > 3)) hy[i] = 1;
    }
  }
  // Running counts of line pixels down each column (cx) and along each row (cy), for quick sums over any box.
  const cx = new Uint16Array((H + 1) * W);
  for (let y = 0; y < H; y++) { const r0 = y * W, r1 = r0 + W; for (let x = 0; x < W; x++) cx[r1 + x] = cx[r0 + x] + hx[r0 + x]; }
  const cy = new Uint16Array(H * (W + 1));
  for (let y = 0; y < H; y++) { const o = y * (W + 1), r = y * W; let acc = 0; for (let x = 0; x < W; x++) { acc += hy[r + x]; cy[o + x + 1] = acc; } }
  return { W, H, px, g, rx, ry, cx, cy };
}

// Share of a vertical line at column x between rows y0..y1 that is drawn, and the same for rows.
const vLine = (a, x, y0, y1) => (a.cx[y1 * a.W + x] - a.cx[y0 * a.W + x]) / Math.max(1, y1 - y0);
const hLine = (a, y, x0, x1) => (a.cy[y * (a.W + 1) + x1] - a.cy[y * (a.W + 1) + x0]) / Math.max(1, x1 - x0);

// Best phase of lines spaced L apart in a 1D profile f[0..n), with its score and how a phase
// well away from it typically scores.
const combScores = new Float32Array(512);
function combPhase(f, n, L) {
  const P = Math.floor(L);
  let best = 0, bestScore = -1;
  for (let ph = 0; ph < P; ph++) {
    let s = 0, k = 0;
    for (let t = ph; t < n; t += L, k++) {
      const r = (t + 0.5) | 0;
      let m = f[r];
      if (r > 0 && f[r - 1] > m) m = f[r - 1];
      if (r + 1 < n && f[r + 1] > m) m = f[r + 1];
      s += m;
    }
    const sc = k ? s / k : 0;
    combScores[ph] = sc;
    if (sc > bestScore) { bestScore = sc; best = ph; }
  }
  let sum = 0, cnt = 0;
  for (let ph = 0; ph < P; ph++) {
    const d = Math.abs(ph - best), dd = d < P - d ? d : P - d;
    if (dd > 4) { sum += combScores[ph]; cnt++; }
  }
  return { phase: best, score: bestScore, typical: cnt ? sum / cnt : 0 };
}

const circDiff = (p, q, L) => { const d = Math.abs(p - q) % L; return Math.min(d, L - d); };

// Pieces of the screen that hold item cells: 2x2-cell tiles whose lines repeat every cell,
// joined together where the lines carry on from one tile to the next.
function findGridRegions(a, L) {
  const T = Math.round(2 * L), step = Math.max(8, Math.round(L / 2));
  const nx = Math.floor((a.W - T) / step) + 1, ny = Math.floor((a.H - T) / step) + 1;
  const tiles = new Array(Math.max(0, nx * ny)).fill(null);
  const fx = new Float32Array(T + 2), fy = new Float32Array(T + 2);
  for (let tj = 0; tj < ny; tj++) for (let ti = 0; ti < nx; ti++) {
    const x0 = ti * step, y0 = tj * step;
    for (let t = 0; t <= T && x0 + t < a.W; t++) fx[t] = vLine(a, x0 + t, y0, Math.min(a.H, y0 + T));
    for (let t = 0; t <= T && y0 + t < a.H; t++) fy[t] = hLine(a, y0 + t, x0, Math.min(a.W, x0 + T));
    const px = combPhase(fx, T + 1, L), py = combPhase(fy, T + 1, L);
    const ok = q => q.score >= 0.45 && q.score - q.typical >= 0.3;
    if (ok(px) && ok(py)) tiles[tj * nx + ti] = { ti, tj, x0, y0, phx: (x0 + px.phase) % L, phy: (y0 + py.phase) % L, sx: px.score, sy: py.score };
  }
  // Join neighbouring tiles that agree on where the lines are.
  const parent = tiles.map((_, k) => k);
  const find = k => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  for (let tj = 0; tj < ny; tj++) for (let ti = 0; ti < nx; ti++) {
    const t = tiles[tj * nx + ti];
    if (!t) continue;
    for (const [di, dj] of [[1, 0], [0, 1]]) {
      const u = tiles[(tj + dj) * nx + ti + di];
      if (ti + di >= nx || tj + dj >= ny || !u) continue;
      if (circDiff(t.phx, u.phx, L) <= 2 && circDiff(t.phy, u.phy, L) <= 2) parent[find(tj * nx + ti)] = find((tj + dj) * nx + ti + di);
    }
  }
  const groups = new Map();
  tiles.forEach((t, k) => { if (!t) return; const r = find(k); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); });
  // A chain of small steps can join two grids whose lines don't agree; split each group by
  // where its lines are, the most common placement first.
  const clusters = [];
  for (const group of groups.values()) {
    const key = t => `${Math.round(t.phx)},${Math.round(t.phy)}`;
    const freq = new Map();
    for (const t of group) freq.set(key(t), (freq.get(key(t)) || 0) + 1);
    const seeds = [];
    for (const t of [...group].sort((p, q) => freq.get(key(q)) - freq.get(key(p)))) {
      let c = seeds.find(c => circDiff(c.phx, t.phx, L) <= 2 && circDiff(c.phy, t.phy, L) <= 2);
      if (!c) { c = { phx: t.phx, phy: t.phy, tiles: [] }; seeds.push(c); }
      c.tiles.push(t);
    }
    clusters.push(...seeds);
  }
  // Pieces of one grid that came out a pixel or two apart go back together.
  const box = c => [Math.min(...c.tiles.map(t => t.x0)), Math.min(...c.tiles.map(t => t.y0)), Math.max(...c.tiles.map(t => t.x0)) + T, Math.max(...c.tiles.map(t => t.y0)) + T];
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < clusters.length && !again; i++) for (let j = i + 1; j < clusters.length && !again; j++) {
      const p = clusters[i], q = clusters[j];
      if (circDiff(p.phx, q.phx, L) > 2 || circDiff(p.phy, q.phy, L) > 2) continue;
      const [a0, a1, a2, a3] = box(p), [b0, b1, b2, b3] = box(q);
      if (a0 > b2 + step || b0 > a2 + step || a1 > b3 + step || b1 > a3 + step) continue;
      p.tiles.push(...q.tiles); clusters.splice(j, 1); again = true;
    }
  }
  const regions = [];
  for (const { tiles: ts, phx, phy } of clusters) {
    const x0 = Math.min(...ts.map(t => t.x0)), y0 = Math.min(...ts.map(t => t.y0));
    const x1 = Math.min(a.W - 1, Math.max(...ts.map(t => t.x0)) + T), y1 = Math.min(a.H - 1, Math.max(...ts.map(t => t.y0)) + T);
    // Lines from the strongest one outwards, one cell apart, each settled on the strongest column
    // close to where it should be. Small gaps between pockets or rig slots are followed this way.
    const lines = (phase, from, to, prof) => {
      const near = (pos, reach) => {
        let bp = Math.round(pos), bv = prof(bp);
        for (let d = 1; d <= reach; d++) for (const q of [Math.round(pos) - d, Math.round(pos) + d]) { const v = prof(q); if (v > bv + 0.02) { bv = v; bp = q; } }
        return { at: bp, v: bv };
      };
      let anchor = null;
      for (let k = Math.ceil((from - phase - 3) / L), pos = phase + k * L; pos <= to + 3; k++, pos = phase + k * L) {
        const c = near(pos, 2);
        if (!anchor || c.v > anchor.v) anchor = c;
      }
      if (!anchor || anchor.v < 0.35) return [];
      const out = [anchor];
      for (const dir of [-1, 1]) {
        let last = anchor.at;
        for (;;) {
          const pos = last + dir * L;
          if (pos < from - 3 || pos > to + 3) break;
          // Close to where it should be first; a few pixels further only for a clear, full line (a gap between pockets).
          let c = near(pos, 2);
          if (c.v < 0.35) { const far = near(pos, 6); if (far.v >= 0.7) c = far; }
          if (dir < 0) out.unshift(c); else out.push(c);
          last = c.v >= 0.35 ? c.at : pos;
        }
      }
      // Drop weak lines at the ends; the grid starts and stops at drawn lines.
      while (out.length && out[0].v < 0.35) out.shift();
      while (out.length && out[out.length - 1].v < 0.35) out.pop();
      return out.map(o => o.at);
    };
    const xs = lines(phx, x0, x1, x => (x < 1 || x >= a.W - 1 ? 0 : vLine(a, x, y0, y1)));
    const ys = lines(phy, y0, y1, y => (y < 1 || y >= a.H - 1 ? 0 : hLine(a, y, x0, x1)));
    if (xs.length < 2 || ys.length < 2) continue;
    regions.push({ tiles: ts.length, gx: { size: L, lines: xs }, gy: { size: L, lines: ys } });
  }
  return regions;
}

// Moves each side of an item onto its own drawn frame, when a gap between pockets put it a few pixels off.
function snapItem(a, f, L) {
  const best = (from, score) => { let bp = from, bv = score(from); for (let d = 1; d <= 6; d++) for (const q of [from - d, from + d]) { const v = score(q); if (v > bv + 0.05) { bv = v; bp = q; } } return bp; };
  const inX = q => q >= 1 && q < a.W - 1, inY = q => q >= 1 && q < a.H - 1;
  const y0 = Math.round(f.y + L * 0.15), y1 = Math.round(f.y + f.ph - L * 0.15), x0 = Math.round(f.x + L * 0.15), x1 = Math.round(f.x + f.pw - L * 0.15);
  const left = best(Math.round(f.x), q => (inX(q) ? vLine(a, q, y0, y1) : 0));
  const right = best(Math.round(f.x + f.pw), q => (inX(q) ? vLine(a, q, y0, y1) : 0));
  const top = best(Math.round(f.y), q => (inY(q) ? hLine(a, q, x0, x1) : 0));
  const bottom = best(Math.round(f.y + f.ph), q => (inY(q) ? hLine(a, q, x0, x1) : 0));
  // Keep the size a whole number of cells, give or take a few pixels.
  if (Math.abs((right - left) - f.w * L) <= Math.max(4, L * 0.08) && Math.abs((bottom - top) - f.h * L) <= Math.max(4, L * 0.08)) {
    return { ...f, x: left, y: top, pw: right - left, ph: bottom - top };
  }
  return f;
}

// Every item in every grid on the picture. Items seen twice (overlapping pieces) count once.
function findLootItems(a, L) {
  const regions = findGridRegions(a, L).sort((p, q) => q.tiles - p.tiles);
  const found = [];
  const overlap = (p, q) => Math.max(0, Math.min(p.x + p.pw, q.x + q.pw) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.ph, q.y + q.ph) - Math.max(p.y, q.y));
  // Bigger pieces first; a smaller piece only adds items where nothing was found yet.
  for (const r of regions) {
    for (const f of findItems({ ...a, gx: r.gx, gy: r.gy }, { maxThr: 14 })) {
      if (f.framed < 0.5 || f.filled === false) continue; // not drawn like an item (other game UI), or empty cells
      if (found.some(o => overlap(o, f) > 0.3 * Math.min(o.pw * o.ph, f.pw * f.ph))) continue;
      found.push(snapItem(a, f, L));
    }
  }
  refitItems(a, found, L);
  growItems(a, found, L);
  keepBestDrawn(a, found, L);
  const before = found.length;
  fillGaps(a, regions, found, L);
  if (found.length > before) { growItems(a, found, L); keepBestDrawn(a, found, L); }
  return { regions, found };
}

// Grid cells with something in them that no item covers yet: look for a framed item there on its own.
function fillGaps(a, regions, found, L) {
  const inside = (o, x, y) => x >= o.x && x < o.x + o.pw && y >= o.y && y < o.y + o.ph;
  const overlap = (p, q) => Math.max(0, Math.min(p.x + p.pw, q.x + q.pw) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.ph, q.y + q.ph) - Math.max(p.y, q.y));
  const busy = (x0, y0, x1, y1, min = 10) => {
    let n = 0, s = 0, s2 = 0;
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(a.H, y1); y += 2) for (let x = Math.max(0, Math.round(x0)); x < Math.min(a.W, x1); x += 2) { const v = a.g[y * a.W + x]; s += v; s2 += v * v; n++; }
    return n && Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) > min;
  };
  let tries = 0;
  const tryAt = (cx, cy) => {
    if (found.some(o => inside(o, cx, cy))) return;
    if (!busy(cx - L * 0.35, cy - L * 0.35, cx + L * 0.35, cy + L * 0.35)) return;
    if (++tries > 60) return;
    const f = itemAround(a, { x: cx, y: cy }, L);
    if (!f) return;
    // Something must be drawn inside the frame itself, not just lines near the starting point.
    if (!busy(f.x + L * 0.18, f.y + L * 0.18, f.x + f.pw - L * 0.18, f.y + f.ph - L * 0.18, 6)) return;
    const pad = L * 0.15;
    const sides = [edgeStrength(a, true, f.y, f.x + pad, f.x + f.pw - pad), edgeStrength(a, true, f.y + f.ph, f.x + pad, f.x + f.pw - pad),
      edgeStrength(a, false, f.x, f.y + pad, f.y + f.ph - pad), edgeStrength(a, false, f.x + f.pw, f.y + pad, f.y + f.ph - pad)];
    const weakest = Math.min(...sides);
    if (weakest < 15) return;
    // A frame around several items has their frames running through it.
    for (let k = 1; k < f.w; k++) if (edgeStrength(a, false, f.x + k * L, f.y + pad, f.y + f.ph - pad) >= weakest * 0.6) return;
    for (let k = 1; k < f.h; k++) if (edgeStrength(a, true, f.y + k * L, f.x + pad, f.x + f.pw - pad) >= weakest * 0.6) return;
    // It may only push aside pieces whose own frame is drawn much less clearly.
    const hits = found.filter(o => overlap(o, f) > 0.1 * Math.min(o.pw * o.ph, f.pw * f.ph));
    if (hits.some(o => frameScore(a, o, L) >= weakest * 0.5)) return;
    for (const o of hits) found.splice(found.indexOf(o), 1);
    found.push(snapItem(a, f, L));
  };
  for (const r of regions) {
    const xs = r.gx.lines, ys = r.gy.lines;
    for (let j = 0; j + 1 < ys.length; j++) for (let i = 0; i + 1 < xs.length; i++) tryAt((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2);
  }
  // A small grid filled by one item (a rig slot holding a plate) shows no grid lines of its own; such
  // slots sit in a row beside other small grids, so look along that row too.
  for (const r of regions) {
    const xs = r.gx.lines, ys = r.gy.lines;
    if (xs.length > 4 || ys.length > 4) continue;
    const cy = (ys[0] + ys[1]) / 2;
    for (let d = 0.5; d <= 3; d += 0.5) { tryAt(xs[xs.length - 1] + d * L, cy); tryAt(xs[0] - d * L, cy); }
  }
}

// An item with a side much fainter than its others was likely cut wrong (a grid read from too few
// lines): take the strongest frame around its middle instead, if that one is clearly better drawn.
function refitItems(a, found, L) {
  const pad = L * 0.15;
  const sides = f => [edgeStrength(a, true, f.y, f.x + pad, f.x + f.pw - pad), edgeStrength(a, true, f.y + f.ph, f.x + pad, f.x + f.pw - pad),
    edgeStrength(a, false, f.x, f.y + pad, f.y + f.ph - pad), edgeStrength(a, false, f.x + f.pw, f.y + pad, f.y + f.ph - pad)];
  const overlap = (p, q) => Math.max(0, Math.min(p.x + p.pw, q.x + q.pw) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.ph, q.y + q.ph) - Math.max(p.y, q.y));
  for (let k = 0; k < found.length; k++) {
    const f = found[k], e = sides(f);
    if (Math.min(...e) >= Math.max(...e) * 0.4) continue;
    const g = itemAround(a, { x: f.x + f.pw / 2, y: f.y + f.ph / 2 }, L);
    if (!g || Math.min(...sides(g)) < Math.min(...e) * 1.5) continue;
    if (found.some(o => o !== f && overlap(o, g) > 0.25 * Math.min(o.pw * o.ph, g.pw * g.ph))) continue;
    found[k] = snapItem(a, { ...f, ...g, framed: Math.max(f.framed || 0, g.framed) }, L);
  }
}

// Where two found items overlap, keep the one whose frame is drawn most clearly all round.
function frameScore(a, f, L) {
  const pad = L * 0.15;
  return Math.min(edgeStrength(a, true, f.y, f.x + pad, f.x + f.pw - pad), edgeStrength(a, true, f.y + f.ph, f.x + pad, f.x + f.pw - pad),
    edgeStrength(a, false, f.x, f.y + pad, f.y + f.ph - pad), edgeStrength(a, false, f.x + f.pw, f.y + pad, f.y + f.ph - pad));
}
function keepBestDrawn(a, found, L) {
  const score = f => frameScore(a, f, L);
  const overlap = (p, q) => Math.max(0, Math.min(p.x + p.pw, q.x + q.pw) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.ph, q.y + q.ph) - Math.max(p.y, q.y));
  const ranked = found.map(f => ({ f, s: score(f) })).sort((p, q) => q.s - p.s);
  const kept = [];
  for (const { f } of ranked) if (!kept.some(o => overlap(o, f) > 0.1 * Math.min(o.pw * o.ph, f.pw * f.ph))) kept.push(f);
  found.length = 0;
  found.push(...kept);
}

// How strongly a line is drawn: the mean contrast along it, at its best spot within two pixels.
function edgeStrength(a, horiz, at, from, to) {
  let best = 0;
  for (let d = -2; d <= 2; d++) {
    const q = Math.round(at) + d;
    if (horiz ? q < 2 || q >= a.H - 2 : q < 2 || q >= a.W - 2) continue;
    let s = 0, n = 0;
    const lo = Math.max(2, Math.round(from)), hi = Math.min(horiz ? a.W - 2 : a.H - 2, Math.round(to));
    for (let k = lo; k < hi; k++) { s += horiz ? a.ry[q * a.W + k] : a.rx[k * a.W + q]; n++; }
    if (n && s / n > best) best = s / n;
  }
  return best;
}

// Some item pictures show faint cell lines inside them, which can cut a big item into a smaller one.
// Where an item's bottom or right side is much fainter than the rest of its frame, and its strong
// sides carry on to a strong line a whole number of cells further, the item is that much bigger.
function growItems(a, found, L) {
  const pad = L * 0.15;
  for (const f of found) {
    for (let round = 0; round < 2; round++) {
      const frame = Math.max(edgeStrength(a, true, f.y, f.x + pad, f.x + f.pw - pad), edgeStrength(a, false, f.x, f.y + pad, f.y + f.ph - pad));
      if (frame < 20) break;
      let grew = false;
      for (const down of [true, false]) {
        const edge = down ? edgeStrength(a, true, f.y + f.ph, f.x + pad, f.x + f.pw - pad) : edgeStrength(a, false, f.x + f.pw, f.y + pad, f.y + f.ph - pad);
        if (edge >= frame * 0.45) continue;
        for (let k = 1; k <= 3; k++) {
          const g = down ? { x: f.x, y: f.y, pw: f.pw, ph: f.ph + k * L } : { x: f.x, y: f.y, pw: f.pw + k * L, ph: f.ph };
          if (g.x + g.pw > a.W - 2 || g.y + g.ph > a.H - 2) break;
          const sideA = down ? edgeStrength(a, false, g.x, f.y + f.ph, g.y + g.ph - pad) : edgeStrength(a, true, g.y, f.x + f.pw, g.x + g.pw - pad);
          const sideB = down ? edgeStrength(a, false, g.x + g.pw, f.y + f.ph, g.y + g.ph - pad) : edgeStrength(a, true, g.y + g.ph, f.x + f.pw, g.x + g.pw - pad);
          if (sideA < frame * 0.6 || sideB < frame * 0.6) break;
          const end = down ? edgeStrength(a, true, g.y + g.ph, g.x + pad, g.x + g.pw - pad) : edgeStrength(a, false, g.x + g.pw, g.y + pad, g.y + g.ph - pad);
          if (end < frame * 0.6) continue;
          // Pieces found inside the new area were parts of this item.
          const inside = o => o !== f && o.x >= g.x - 4 && o.y >= g.y - 4 && o.x + o.pw <= g.x + g.pw + 4 && o.y + o.ph <= g.y + g.ph + 4;
          for (let i = found.length - 1; i >= 0; i--) if (inside(found[i])) found[i].gone = true;
          if (down) { f.ph = g.ph; f.h += k; } else { f.pw = g.pw; f.w += k; }
          grew = true;
          break;
        }
      }
      if (!grew) break;
    }
  }
  for (let i = found.length - 1; i >= 0; i--) if (found[i].gone) found.splice(i, 1);
}

// The item under the pointer found on its own: the nearest drawn frame around the pointer whose
// sides are a whole number of cells apart. Used when the pointer's item isn't in a grid found above
// (a single pocket, a gear slot's contents, a grid cut off at the picture's edge).
function itemAround(a, cur, L) {
  const cx = Math.round(cur.x), cy = Math.round(cur.y), reach = Math.round(10 * L), band = Math.round(0.3 * L);
  const peaks = (lo, hi, score) => {
    const v = [];
    for (let q = lo; q <= hi; q++) v.push(score(q));
    const out = [];
    for (let k = 0; k < v.length; k++) if (v[k] >= 12 && (k === 0 || v[k] >= v[k - 1]) && (k === v.length - 1 || v[k] > v[k + 1])) out.push(lo + k);
    return out;
  };
  // Contrast along a short piece of line through the pointer: sharpest at a line's middle pixel.
  const vStr = (x, y0, y1) => { let t = 0; for (let y = y0; y < y1; y++) t += a.rx[y * a.W + x]; return t / Math.max(1, y1 - y0); };
  const hStr = (y, x0, x1) => { let t = 0; const r = y * a.W; for (let x = x0; x < x1; x++) t += a.ry[r + x]; return t / Math.max(1, x1 - x0); };
  const xl = Math.max(1, cx - reach), xr = Math.min(a.W - 2, cx + reach), yt = Math.max(1, cy - reach), yb = Math.min(a.H - 2, cy + reach);
  const ya = Math.max(0, cy - band), yz = Math.min(a.H, cy + band), xa = Math.max(0, cx - band), xz = Math.min(a.W, cx + band);
  const vx = peaks(xl, xr, x => (vLine(a, x, ya, yz) >= 0.8 ? vStr(x, ya, yz) : 0)), hy = peaks(yt, yb, y => (hLine(a, y, xa, xz) >= 0.8 ? hStr(y, xa, xz) : 0));
  const lefts = vx.filter(x => x <= cx).reverse().slice(0, 14), rights = vx.filter(x => x > cx).slice(0, 14);
  const tops = hy.filter(y => y <= cy).reverse().slice(0, 14), bottoms = hy.filter(y => y > cy).slice(0, 14);
  const tol = Math.max(3, L * 0.06);
  const spans = (lo, hi) => { const out = []; for (const p of lo) for (const q of hi) { const n = Math.round((q - p) / L); if (n >= 1 && n <= 10 && Math.abs(q - p - n * L) <= tol) out.push({ p, q, n }); } return out; };
  const cand = [];
  for (const sx of spans(lefts, rights)) for (const sy of spans(tops, bottoms)) {
    const m = 3;
    const cover = Math.min(vLine(a, sx.p, sy.p + m, sy.q - m), vLine(a, sx.q, sy.p + m, sy.q - m), hLine(a, sy.p, sx.p + m, sx.q - m), hLine(a, sy.q, sx.p + m, sx.q - m));
    if (cover >= 0.6) cand.push({ x: sx.p, y: sy.p, pw: sx.q - sx.p, ph: sy.q - sy.p, w: sx.n, h: sy.n, cover });
  }
  if (!cand.length) return null;
  // An item's own frame is drawn brighter than the grid's lines and the faint lines inside some
  // item pictures: take the box whose weakest side is strongest, the smaller one when it's close.
  const pad = L * 0.15;
  for (const c of cand) c.edge = Math.min(edgeStrength(a, true, c.y, c.x + pad, c.x + c.pw - pad), edgeStrength(a, true, c.y + c.ph, c.x + pad, c.x + c.pw - pad),
    edgeStrength(a, false, c.x, c.y + pad, c.y + c.ph - pad), edgeStrength(a, false, c.x + c.pw, c.y + pad, c.y + c.ph - pad));
  const top = Math.max(...cand.map(c => c.edge));
  const c = cand.filter(c => c.edge >= top * 0.85).sort((p, q) => p.pw * p.ph - q.pw * q.ph)[0];
  return { i: 0, j: 0, w: c.w, h: c.h, x: c.x, y: c.y, pw: c.pw, ph: c.ph, filled: true, framed: c.cover, cell: L };
}

// ------------------------------------------------------------ naming items
// The item picture decides; the short name is read only when the picture leaves two or more close.
function iconCandidates(a, f) {
  const sig = makeSig(a.canvas, f.x, f.y, f.pw, f.ph, f.w, f.h);
  const scored = [];
  for (const it of stashUi.bySize.get(`${f.w}x${f.h}`) || []) {
    const s = stashUi.sigs.get(it.id);
    if (s) scored.push({ it, d: sigDist(sig, s) });
  }
  if (f.w !== f.h) for (const it of stashUi.bySize.get(`${f.h}x${f.w}`) || []) {
    const s = stashUi.sigs.get(it.id);
    if (s) scored.push({ it, d: Math.min(sigDist(sig, rotateSig(s, it.w, it.h, true)), sigDist(sig, rotateSig(s, it.w, it.h, false))) });
  }
  scored.sort((p, q) => p.d - q.d);
  return scored;
}

// needText: the picture alone isn't enough to be sure; the short name on the item has to say the same.
async function nameItem(a, f, { worker, allowText, needText = false }) {
  const byIcon = iconCandidates(a, f);
  const best = byIcon[0];
  if (!best) return { id: null, sure: false, why: 'No item of this size matched.' };
  const next = byIcon.find(s => s.it.name !== best.it.name);
  const margin = next ? next.d - best.d : 1;
  const clear = f.filled && f.framed >= 0.6 && best.d < 0.05 && margin > 0.006;
  if ((clear && !needText) || !allowText || !worker) {
    return { id: pickVersion(byIcon.filter(s => s.it.name === best.it.name), best.it).id, sure: clear, d: best.d, why: clear ? '' : 'The picture matched more than one item.', alternatives: byIcon.slice(0, 5).map(s => s.it.id) };
  }
  // Close call: read the short name (the stash reader's full check, name and picture together).
  const r = await identify(a, f, worker, -1);
  if (needText && r.sure && !(r.debug?.sim >= 0.85)) { r.sure = false; r.why = "The game's name for it didn't show, and the picture alone can be wrong."; }
  return { id: r.id, sure: r.sure, d: r.debug?.d, why: r.why, read: r.read, alternatives: r.alternatives, count: r.count };
}

async function readStackCount(a, f, worker) {
  try {
    await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
    const L = f.cell;
    const strip = textStrip(a.canvas, f.x + f.pw * 0.25, f.y + f.ph - L * 0.3, f.pw * 0.75 - 2, L * 0.28);
    const digits = strip.ink > 10 ? (await worker.recognize(strip)).data.text.replace(/\D/g, '') : '';
    return digits && Number(digits) > 0 ? Number(digits) : null;
  } catch { return null; } finally { await worker.setParameters({ tessedit_char_whitelist: '' }); }
}

// The game's name tooltip: a black box with a thin grey frame, above or below and to the right of
// the pointer (the user's 4K screenshot, Dec 18: it sat above the pointer and over the item's own
// short name, so a search only below the pointer missed it). Found by its frame: a top edge with
// black under it and a bottom edge with black over it, the same width, the inside mostly black.
function findTooltipBox(a, cur, L) {
  const x0 = Math.max(1, Math.round(cur.x - 3 * L)), x1 = Math.min(a.W - 2, Math.round(cur.x + 12 * L));
  const y0 = Math.max(1, Math.round(cur.y - 3 * L)), y1 = Math.min(a.H - 2, Math.round(cur.y + 3 * L));
  const p = a.px, W = a.W;
  const mx = i => Math.max(p[i], p[i + 1], p[i + 2]);
  const isEdge = (x, y) => { const i = (y * W + x) * 4, m = mx(i); return m >= 55 && m <= 150 && m - Math.min(p[i], p[i + 1], p[i + 2]) < 25; };
  const isDark = (x, y) => mx((y * W + x) * 4) <= 14;
  const minRun = 0.6 * L, tops = [], bots = [];
  for (let y = y0; y < y1; y++) {
    for (const [list, nb] of [[tops, y + 1], [bots, y - 1]]) {
      let s = -1;
      for (let x = x0; x <= x1; x++) {
        const on = x < x1 && isEdge(x, y) && isDark(x, nb);
        if (on) { if (s < 0) s = x; continue; }
        if (s >= 0 && x - s >= minRun) list.push({ y, a: s, b: x });
        s = -1;
      }
    }
  }
  const boxes = [];
  for (const t of tops) for (const b of bots) {
    const h = b.y - t.y;
    if (h < 0.25 * L || h > 3 * L || Math.abs(t.a - b.a) > 4 || Math.abs(t.b - b.b) > 4) continue;
    let dk = 0, n = 0;
    for (let y = t.y + 2; y < b.y - 1; y += 2) for (let x = t.a + 2; x < t.b - 2; x += 2) { n++; if (isDark(x, y)) dk++; }
    if (n && dk / n >= 0.7) boxes.push({ x: t.a, y: t.y, w: t.b - t.a, h, d: Math.hypot(Math.max(t.a - cur.x, 0, cur.x - t.b), Math.max(t.y - cur.y, 0, cur.y - b.y)) });
  }
  return boxes.sort((p, q) => p.d - q.d)[0] || null;
}

// The best full-name match for a line of tooltip text; items that share a name come back together.
function matchFullName(text) {
  const t = normName(text);
  if (t.length < 4) return null;
  let item = null, sim = 0;
  const near = new Map(); // name -> { it, wrong letters }
  for (const it of stashUi.catalog) {
    const n = normName(it.name);
    if (Math.abs(n.length - t.length) > Math.max(4, t.length * 0.4)) continue;
    const v = textSim(n, t);
    if (v > sim) { sim = v; item = it; }
    if (v >= 0.75 && !near.has(it.name)) near.set(it.name, { it, off: Math.round((1 - v) * Math.max(n.length, t.length)) });
  }
  if (!item) return null;
  // About one name in ten is a letter or digit away from another (Dorm room 108 and 118, M855 and M856). When the
  // text wasn't read letter for letter and another name fits about as well, the text alone can't settle it.
  const off = near.get(item.name)?.off ?? 99;
  const rivals = off ? [...near.values()].filter(r => r.it.name !== item.name && r.off <= off + 1).map(r => r.it) : [];
  return { text, item, sim, rivals, same: stashUi.catalog.filter(it => it.name === item.name) };
}

// The item a name box means, and whether that's sure. icons: iconCandidates for the outline, closest first.
function settleTooltip(tip, icons, fitsSize = () => true) {
  const version = name => {
    const all = stashUi.catalog.filter(it => it.name === name);
    const seen = icons.filter(c => c.it.name === name);
    const fit = all.filter(fitsSize);
    return pickVersion(seen.length ? seen : (fit.length ? fit : all).map(it => ({ it, d: 0 })), all[0]);
  };
  if (!tip.rivals.length) return { pick: version(tip.item.name), sure: tip.sim >= 0.85, close: [] };
  // Between names this close, the picture decides, if it clearly can.
  const names = new Set([tip.item.name, ...tip.rivals.map(it => it.name)]);
  const seen = icons.filter(c => names.has(c.it.name));
  const next = seen.find(c => c.it.name !== seen[0].it.name);
  const clear = seen.length && seen[0].d < 0.05 && (!next || next.d - seen[0].d > 0.006);
  return { pick: version(clear ? seen[0].it.name : tip.item.name), sure: !!clear, close: [...names].map(version) };
}

async function readTooltip(a, cur, L, worker) {
  // The framed box first: its first line of text is the item's full name.
  const box = findTooltipBox(a, cur, L);
  if (box) {
    const light = (x, y) => { const q = (y * a.W + x) * 4, m = Math.max(a.px[q], a.px[q + 1], a.px[q + 2]); return m > 120 && m - Math.min(a.px[q], a.px[q + 1], a.px[q + 2]) < 55; };
    let r0 = -1, r1 = -1;
    for (let y = box.y + 2; y < box.y + box.h - 1; y++) {
      let n = 0;
      for (let x = box.x + 2; x < box.x + box.w - 2; x++) if (light(x, y)) n++;
      if (n >= 2) { if (r0 < 0) r0 = y; r1 = y; } else if (r0 >= 0 && y - r1 > 2) break;
    }
    if (r0 >= 0) {
      const strip = textStrip(a.canvas, box.x + 2, Math.max(box.y + 1, r0 - 3), box.w - 4, Math.min(box.y + box.h - 1, r1 + 4) - Math.max(box.y + 1, r0 - 3), { fromLeft: true });
      if (strip.ink >= 20) {
        const m = matchFullName((await worker.recognize(strip)).data.text.trim());
        if (m) return { ...m, box };
      }
    }
  }
  return readTooltipLoose(a, cur, L, worker);
}

// No framed box found: the first line of light text just below and to the right of the pointer.
async function readTooltipLoose(a, cur, L, worker) {
  const x0 = Math.max(0, Math.round(cur.x + 2)), x1 = Math.min(a.W, Math.round(cur.x + 10 * L));
  const y0 = Math.max(0, Math.round(cur.y - 0.3 * L)), y1 = Math.min(a.H, Math.round(cur.y + 1.6 * L));
  if (x1 - x0 < L || y1 - y0 < L * 0.3) return null;
  const light = (x, y) => { const q = (y * a.W + x) * 4, mx = Math.max(a.px[q], a.px[q + 1], a.px[q + 2]); return mx > 150 && mx - Math.min(a.px[q], a.px[q + 1], a.px[q + 2]) < 55; };
  const rows = [];
  for (let y = y0; y < y1; y++) { let n = 0; for (let x = x0; x < x1; x++) if (light(x, y)) n++; rows.push(n); }
  // Runs of rows with light pixels about one line of text tall; the tooltip's is the widest.
  const bands = [];
  let r0 = -1, r1 = -1, ink = 0;
  for (let k = 0; k <= rows.length; k++) {
    if (k < rows.length && rows[k] >= 3) { if (r0 < 0) { r0 = k; ink = 0; } r1 = k; ink += rows[k]; continue; }
    if (r0 >= 0 && (k === rows.length || k - r1 > 2)) {
      if (r1 - r0 >= L * 0.08 && r1 - r0 <= L * 0.6) bands.push({ r0, r1, ink });
      r0 = -1;
    }
  }
  bands.sort((p, q) => q.ink - p.ink);
  let best = null;
  for (const band of bands.slice(0, 3)) {
    const sy = y0 + band.r0 - 3, sh = band.r1 - band.r0 + 7;
    const strip = textStrip(a.canvas, x0, sy, x1 - x0, sh, { fromLeft: true, widest: true });
    if (strip.ink < 30) continue;
    const m = matchFullName((await worker.recognize(strip)).data.text.trim());
    if (!m) continue;
    if (!best || m.sim > best.sim) best = m;
    if (m.sim >= 0.9) break;
  }
  return best;
}

// At rest, a name read without its box may be any light text beside the mouse (the short name on the next item over),
// so the picture has to agree with it.
function looseNameFits(tip, a, f) {
  return !!f && iconCandidates(a, f).slice(0, 5).some(c => c.it.name === tip.item.name);
}

// The check by itself asks for another picture while the game hasn't put up the item's name.
function lookAgain(info) {
  return api('/api/loot/again', { method: 'POST', body: JSON.stringify({ rest: info.rest, look: info.look }) }).catch(() => {});
}

// ------------------------------------------------------------ the item under the mouse
async function lootCheck(img, info) {
  const t0 = performance.now();
  const timing = {};
  let lapAt = t0;
  const lap = k => { const n = performance.now(); timing[k] = Math.round(n - lapAt); lapAt = n; };
  await warmLoot();
  const worker = await getStashWorker();
  lap('warm');
  const pic = lootPixels(img);
  const screenH = Number(String(info.screenSize || '').split('x')[1]) || pic.H;
  const L = cellFor(screenH);
  const cur = info.cursor || { x: pic.W / 2, y: pic.H / 2 };
  // When the mouse rests, only the game's own name box is trusted while there are looks left: at 0.4 s the box often
  // isn't up yet, and going by the picture alone mistook a lot of items (the user, Dec 28).
  const resting = info.source === 'hover';
  if (resting && info.more && !findTooltipBox(pic, cur, L)) return lookAgain(info);
  const a = analyseCells(pic);
  lap('picture');
  const { found } = findLootItems(a, L);
  // The item the pointer is on, or failing that the nearest one within half a cell.
  let f = found.find(o => cur.x >= o.x && cur.x < o.x + o.pw && cur.y >= o.y && cur.y < o.y + o.ph);
  if (!f) {
    const dist = o => Math.hypot(Math.max(o.x - cur.x, 0, cur.x - o.x - o.pw), Math.max(o.y - cur.y, 0, cur.y - o.y - o.ph));
    f = found.filter(o => dist(o) < L / 2).sort((p, q) => dist(p) - dist(q))[0] || itemAround(a, cur, L);
  }
  lap('find');
  // The game's name box first: when it reads cleanly it settles the item, whatever the picture says (the
  // box often covers part of the picture and its short name, the user, Dec 18), and the slower picture and
  // short-name reading is skipped.
  let tip = await readTooltip(a, cur, L, worker).catch(() => null);
  lap('tooltip');
  const fitsSize = it => !f || (it.w === f.w && it.h === f.h) || (it.w === f.h && it.h === f.w);
  if (resting && tip && !tip.box && !looseNameFits(tip, a, f)) tip = null;
  let named = null;
  let pick = null, told = null;
  if (tip?.item && tip.sim >= 0.8) {
    // Names close to this one, or items that share it (versions of one thing), are told apart by the picture.
    told = settleTooltip(tip, f && (tip.rivals.length || tip.same.length > 1) ? iconCandidates(a, f) : [], fitsSize);
    pick = told.pick;
  }
  if (resting && info.more) {
    // The box is there but doesn't read cleanly (it may still be coming up): look again. Names a letter apart won't
    // read better on the next picture.
    if (!tip?.box || !(told?.sure || (told?.close.length && tip.sim >= 0.85))) return lookAgain(info);
    // The last item's name over an item of another size, very early: its box may only just be going. Look twice.
    if (info.rested < 900 && !fitsSize(pick) && lootUi.last?.result?.name === pick.name && lootUi.twice !== info.rest) { lootUi.twice = info.rest; return lookAgain(info); }
  }
  if (told?.sure) {
    const worths = new Set(tip.same.map(it => Math.round(it.worth || 0)));
    const versions = tip.same.length > 1 && worths.size > 1 && pick.name === tip.item.name ? ` ${tip.same.length} items share this name at different prices; this is the one the picture fits best.` : '';
    named = { id: pick.id, sure: true, alternatives: [pick.id], why: (fitsSize(pick) ? 'Named from the tooltip.' : "Named from the tooltip; the item's outline didn't match its size.") + versions };
  } else if (told?.close.length) {
    named = { id: pick.id, sure: false, alternatives: told.close.slice(0, 5).map(it => it.id), why: `The tooltip read "${tip.text}", and more than one item is named almost like that.` };
  } else {
    named = f ? await nameItem(a, f, { worker, allowText: true, needText: resting }) : null;
    lap('match');
    // A name box that only partly reads still names the item when the picture isn't sure either.
    if (pick && named?.id === pick.id) { named.sure = true; named.why = ''; }
    else if (pick && !named?.sure) {
      named = { id: pick.id, sure: false, alternatives: [...new Set([pick.id, ...(named?.alternatives || [])])].slice(0, 5), why: `The tooltip read "${tip.text}", which only partly matches.` };
    }
  }
  // Named by the game's name box: show the item's own picture. The box covers part of what's on the screen, and
  // the outline can be wrong while the name is right (a black backpack beside a crop of empty cells, Dec 27).
  const crop = told?.sure ? `/api/stash/icon?id=${pick.id}` : f ? cropOf(a.canvas, f) : null;
  // A hover check that finds no item (the pointer resting on the game world or a menu) stays quiet.
  if (!named?.id && info.source === 'hover') return;
  if (!named?.id) {
    lootUi.last = { at: Date.now(), crop, none: true, ms: performance.now() - t0, why: f ? named?.why : "I couldn't find an item under the mouse. Hold the pointer still over the item, with nothing dragged." };
    renderLootLast();
    flashLoot();
    return;
  }
  let count = named.count || 1;
  const it = stashUi.byId.get(named.id);
  if (it?.stack && f && !named.count) count = (await readStackCount(a, f, worker)) || 1;
  // An unsure guess gets no price by the mouse: the tab says it's unsure and names the likely items.
  const res = await api('/api/loot/value', { method: 'POST', body: JSON.stringify({ mode: app.mode, items: [{ id: named.id, count }], popupAt: named.sure && info.screenCursor ? { ...info.screenCursor, rest: info.rest } : null }) });
  lap('price');
  const r = res.results[0];
  if (info.took != null) timing.grab = info.took;
  lootUi.last = { at: Date.now(), crop, result: r, sure: named.sure, why: named.why, alternatives: named.alternatives || [], ms: performance.now() - t0, timing, popup: res.popup, allergic: res.allergic || [], hideoutKnown: res.hideoutKnown, mode: res.mode, pricesFrom: res.pricesFrom, flea: res.flea, error: res.error };
  lootUi.history.unshift(lootUi.last);
  lootUi.history.length = Math.min(lootUi.history.length, 8);
  renderLootLast();
  flashLoot();
}

function cropOf(canvas, f) {
  const c = document.createElement('canvas');
  const s = Math.min(1, 120 / Math.max(f.pw, f.ph));
  c.width = Math.round(f.pw * s); c.height = Math.round(f.ph * s);
  c.getContext('2d').drawImage(canvas, f.x, f.y, f.pw, f.ph, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------ the whole screen
const SCAN_TEXT_BUDGET_MS = 2500; // name-reading for close calls stops after this; the rest stay "check"

async function lootScan(img, info) {
  const t0 = performance.now();
  await warmLoot();
  setLootStatus('Scanning the screen...');
  const a = analyseLootPicture(img);
  const screenH = Number(String(info?.size || '').split('x')[1]) || a.H;
  const L = cellFor(a.H || screenH);
  const { regions, found } = findLootItems(a, L);
  const tFind = performance.now();
  const worker = await getStashWorker();
  const rows = [];
  const textUntil = performance.now() + SCAN_TEXT_BUDGET_MS;
  const dropped = [];
  for (const f of found) {
    const n = await nameItem(a, f, { worker, allowText: performance.now() < textUntil });
    if (!n.id) continue;
    // A weak match is likely not an item at all (a gear slot, a picture on a poster): leave it out.
    if (!n.sure && n.d != null && n.d > 0.09) { dropped.push({ f, id: n.id, d: n.d }); continue; }
    rows.push({ f, ...n, count: n.count || 1 });
  }
  for (const r of rows) {
    const it = stashUi.byId.get(r.id);
    if (it?.stack && r.count === 1 && performance.now() < textUntil + 1000) r.count = (await readStackCount(a, r.f, worker)) || 1;
  }
  const res = rows.length ? await api('/api/loot/value', { method: 'POST', body: JSON.stringify({ mode: app.mode, items: rows.map(r => ({ id: r.id, count: r.count })) }) }) : { results: [] };
  rows.forEach((r, k) => { r.price = res.results[k]; r.crop = cropOf(a.canvas, r.f); });
  rows.sort((p, q) => (q.price?.perSlot || 0) - (p.price?.perSlot || 0));
  lootUi.scan = { at: Date.now(), rows, dropped, found: found.length, boxes: found.map(f => ({ x: Math.round(f.x), y: Math.round(f.y), w: f.w, h: f.h })), grids: regions.length, ms: performance.now() - t0, findMs: tFind - t0, W: a.W, H: a.H, hideoutKnown: res.hideoutKnown, mode: res.mode, pricesFrom: res.pricesFrom, flea: res.flea, error: res.error };
  setLootStatus(rows.length
    ? `Found ${rows.length} item${rows.length === 1 ? '' : 's'} in ${regions.length} grid${regions.length === 1 ? '' : 's'} in ${(lootUi.scan.ms / 1000).toFixed(1)} s.`
    : "I didn't find any items on that screen. Open the backpack or container so its grid shows, and keep menus off it.");
  renderLootScan();
  flashLoot();
}

// ------------------------------------------------------------ showing it
const lootRub = n => `₽${Math.round(n || 0).toLocaleString('en-US')}`;

function needsHtml(r) {
  if (!r?.needs?.length) return '';
  const q = r.needs.filter(n => n.kind === 'quest'), h = r.needs.filter(n => n.kind === 'hideout');
  const parts = [], w = r.want || {};
  // Steps of one quest that take any of the same few items are one need.
  const rows = [];
  for (const n of q) { const same = n.group && rows.find(x => x.group && x.taskId === n.taskId && x.fir === n.fir && x.group.size === n.group.size); if (same) same.count += n.count; else rows.push({ ...n }); }
  for (const n of rows.slice(0, 3)) parts.push(`<span class="need quest${n.active ? ' active' : ''}">${esc(n.task)}: ${n.group ? `counts toward ${n.count}` : `${n.what} ${n.count}`}${n.fir ? ' found in raid' : ''}</span>`);
  const left = (w.quests || 0) + (w.any || 0) - new Set(rows.slice(0, 3).map(n => n.taskId)).size;
  if (left > 0) parts.push(`<span class="need quest">+${left} more quest${left === 1 ? '' : 's'}</span>`);
  for (const n of h.slice(0, 3)) parts.push(`<span class="need hideout">${esc(n.station)} level ${n.level}: ${n.count}</span>`);
  if (h.length > 3) parts.push(`<span class="need hideout">+${h.length - 3} more upgrades</span>`);
  // How many in all, over every quest and upgrade that wants this very item, less what he has set aside.
  const sums = [];
  if (w.quests > 1) sums.push(`${w.quest} for ${w.quests} quests${w.fir ? ` (${w.fir === w.quest ? 'all' : w.fir} found in raid)` : ''}`);
  if (w.hideout && (w.quests || h.length > 1)) sums.push(`${w.hideout} for the hideout`);
  const need = w.quest + w.hideout;
  const total = [sums.length ? `You need ${sums.join(' and ')}` : '', w.have && need ? `${w.have} set aside, ${w.left ? `${w.left} to go` : 'enough'}` : ''].filter(Boolean).join('. ');
  return `${total ? `<div class="need-total">${total}.</div>` : ''}<div class="needs">${parts.join('')}</div>`;
}

// The season character's own allergies, as marked on the Allergies tab.
const allergyHtml = r => (r?.allergic ? '<div class="allergy-warn"><b>You\'re allergic to this.</b> Don\'t eat, drink or use it.</div>' : '');

// Who pays the most for it, and how much; under it what could change that.
const buyerName = who => (who === 'flea' ? 'Flea market' : esc(who));
function buyerHtml(r, says = '') {
  if (!r) return '';
  if (r.sellTo === 'keep') return `<div class="buyer"><b>${lootRub(r.total)}</b></div><div class="muted small">${esc(r.reason || 'Money')}</div>`;
  const n = r.count || 1, notes = [];
  if (n > 1 && r.each) notes.push(`${lootRub(r.each)} each`);
  if (r.sellTo === 'flea') notes.push(/after the fee/.test(r.reason || '') ? esc(r.reason.replace(/^Flea,? ?/, '').replace(/^./, c => c.toUpperCase())) : 'After the fee.');
  if (r.next) notes.push(`${buyerName(r.next.who)} pays ${lootRub(r.next.each * n)} right away`);
  if (r.later) notes.push(`${buyerName(r.later.who)} pays ${lootRub(r.later.each * n)} ${r.later.level ? `from level ${r.later.level}` : 'once unlocked'}`);
  if (r.kit) {
    const w = { gun: ['Bare gun', 'with its standard parts'], armor: ['Without plates', 'with its standard ones'], other: ['On its own', 'with its standard parts'] }[r.kit.what];
    notes.push(`${w[0]}${r.kit.each ? `; ${lootRub(r.kit.each)} ${w[1]}` : ''}`);
  }
  const head = r.sellTo === 'flea' ? '<span class="sell flea">Flea market</span>'
    : r.sellTo === 'trader' ? `<span class="sell trader">${[r.trader, ...(r.also || [])].map(esc).join(' or ')}</span>` : null;
  return `<div class="buyer">${head ? `${head}${says} <b>${lootRub(r.total)}</b>` : 'Nobody buys it now'}</div>${head ? '' : `<div class="muted small">${esc(r.reason || '')}</div>`}${notes.map(t => `<div class="muted small">${t}</div>`).join('')}`;
}

// What the prices rest on, when that isn't the character's own open flea.
function priceNote(S) {
  if (S.pricesFrom && S.mode && S.pricesFrom !== S.mode) return S.error || "Your character's own prices aren't in yet. These are regular PvP's.";
  return S.flea?.shut ? "The season's flea isn't open yet, so these are trader prices." : '';
}
const priceNoteHtml = S => (priceNote(S) ? `<p class="muted small price-note">${esc(priceNote(S))}</p>` : '');

function renderLootLast() {
  const el = $('#loot-last');
  const L = lootUi.last;
  if (!L) { el.innerHTML = '<p class="muted">Nothing checked yet.</p>'; return; }
  if (L.none) {
    el.innerHTML = `<div class="loot-card">${L.crop ? `<img src="${L.crop}" alt="">` : ''}<div><b>No item found</b><p class="muted">${esc(L.why || '')}</p></div></div>`;
    return;
  }
  const r = L.result;
  // Not sure which item it is: no price, the likely items instead (the user, Dec 18: a wrong item with a
  // price looks like an answer).
  if (!L.sure) {
    const names = [...new Set((L.alternatives?.length ? L.alternatives : [r.id]).map(id => stashUi.byId.get(id)?.name).filter(Boolean))].slice(0, 3);
    const allergies = [...new Set([r.id, ...(L.alternatives || [])].filter(id => L.allergic?.includes(id)).map(id => stashUi.byId.get(id)?.name).filter(Boolean))];
    el.innerHTML = `<div class="loot-card unsure${allergies.length ? ' allergic' : ''}">
      ${L.crop ? `<img src="${L.crop}" alt="">` : ''}
      <div>
        <div class="loot-name">Not sure which item this is <span class="badge warn">unsure</span></div>
        ${names.length ? `<div class="muted">Maybe ${names.map(esc).join(', ')}</div>` : ''}
        ${allergies.length ? `<div class="allergy-warn">It could be ${allergies.map(esc).join(' or ')}, which <b>you're allergic to</b>.</div>` : ''}
        ${L.why ? `<div class="muted small">${esc(L.why)}</div>` : ''}
        <div class="muted small">Hold the mouse still on the item until the game shows its name, then it checks again. Read in ${(L.ms / 1000).toFixed(1)} s</div>
      </div></div>`;
    return;
  }
  el.innerHTML = `<div class="loot-card${L.sure ? '' : ' unsure'}${r.allergic ? ' allergic' : ''}">
    ${L.crop ? `<img src="${L.crop}" alt="">` : ''}
    <div>
      <div class="loot-name">${esc(r.name || 'Unknown item')}${r.count > 1 ? ` x${r.count}` : ''}${L.sure ? '' : ' <span class="badge warn">check</span>'}</div>
      ${allergyHtml(r)}
      ${buyerHtml(r, ' pays the most:')}
      ${r.slots > 1 ? `<div class="loot-price"><b>${lootRub(r.perSlot)}</b> a slot <span class="muted">· ${r.w}x${r.h}</span></div>` : ''}
      ${priceNoteHtml(L)}
      ${needsHtml(r)}
      ${L.why ? `<div class="muted small">${esc(L.why)}</div>` : ''}
      <div class="muted small" title="${esc(Object.entries(L.timing || {}).map(([k, v]) => `${k} ${v} ms`).join(', '))}">Read in ${(L.ms / 1000).toFixed(1)} s${L.timing?.grab != null ? ` after a ${(L.timing.grab / 1000).toFixed(1)} s screen grab` : ''}${L.popup && L.popup !== 'shown' ? ` · popup ${esc(L.popup)}` : ''}</div>
    </div></div>`;
}

function renderLootScan() {
  const el = $('#loot-scan');
  const S = lootUi.scan;
  if (!S) { el.innerHTML = ''; return; }
  if (!S.rows.length) { el.innerHTML = ''; return; }
  el.innerHTML = `${priceNoteHtml(S)}<table class="flea-table loot-table"><thead><tr><th></th><th>Item</th><th>₽ a slot</th><th>Pays the most</th><th>Wanted for</th></tr></thead><tbody>${
    S.rows.map(r => `<tr class="${r.sure ? '' : 'unsure'}${r.price?.allergic ? ' allergic' : ''}">
      <td><img src="${r.crop}" alt="" class="loot-thumb"></td>
      <td>${esc(r.price?.name || '?')}${r.count > 1 ? ` x${r.count}` : ''}${r.sure ? '' : ' <span class="badge warn">check</span>'}</td>
      <td class="slot"><b>${lootRub(r.price?.perSlot)}</b></td>
      <td>${buyerHtml(r.price)}</td>
      <td>${allergyHtml(r.price)}${needsHtml(r.price)}</td></tr>`).join('')
  }</tbody></table>`;
}

// A short flash on the tab so a glance at the second monitor shows something new arrived.
function flashLoot() {
  const btn = document.querySelector('.tabs button[data-tab="loot"]');
  if (!btn) return;
  btn.classList.remove('flash'); void btn.offsetWidth; btn.classList.add('flash');
  if (!$('#tab-loot').classList.contains('active') && localStorage.getItem('tf-loot-follow') !== '0') showTab('loot');
}

// ------------------------------------------------------------ the panel's own controls
function lootHotkeyHint() {
  const hk = app.state?.capture?.hotkeys || {};
  for (const [k, sel] of [['lootCheck', '#loot-check-status'], ['lootScan', '#loot-scan-status']]) {
    const s = hk[k];
    const el = $(sel);
    if (!el) continue;
    el.textContent = !s || s.status === 'off' ? 'Off' : s.status === 'on' ? 'On' : s.error || s.status;
    el.className = `muted small ${s?.status === 'on' ? 'ok' : s && s.status !== 'off' ? 'warn' : ''}`;
  }
  const hv = app.state?.capture?.hover, hs = $('#loot-hover-status');
  if (hs) {
    hs.textContent = !hv || hv.status === 'off' ? '' : hv.status === 'on' ? 'On' : hv.error || hv.status;
    hs.className = `muted small ${hv?.status === 'on' ? 'ok' : hv && hv.status !== 'off' ? 'warn' : ''}`;
  }
  if (lootUi.ready) setLootStatus(lootReadyText());
}

$('#loot-scan-now')?.addEventListener('click', async () => {
  const btn = $('#loot-scan-now');
  btn.disabled = true;
  try {
    const item = await api('/api/capture', { method: 'POST', body: JSON.stringify({ purpose: 'loot-scan' }) });
    await lootOnCapture(item);
  } catch (err) { setLootStatus(err.message); } finally { btn.disabled = false; }
});

const ldz = $('#loot-drop');
ldz?.addEventListener('dragover', e => { e.preventDefault(); ldz.classList.add('over'); });
ldz?.addEventListener('dragleave', () => ldz.classList.remove('over'));
ldz?.addEventListener('drop', async e => {
  e.preventDefault(); ldz.classList.remove('over');
  const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
  if (f) { lootUi.queue.push({ item: { purpose: 'loot-scan', size: '' }, img: await fileToImage(f) }); if (!lootUi.busy) runLootQueue(); }
});
$('#loot-file')?.addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) { lootUi.queue.push({ item: { purpose: 'loot-scan', size: '' }, img: await fileToImage(f) }); if (!lootUi.busy) runLootQueue(); }
});
$('#loot-follow')?.addEventListener('change', e => localStorage.setItem('tf-loot-follow', e.target.checked ? '1' : '0'));
if ($('#loot-follow')) $('#loot-follow').checked = localStorage.getItem('tf-loot-follow') !== '0';

// Hotkeys and the popup are ordinary settings; this panel just shows and edits them. One save at a time, in the
// order they were made, so a key pressed right after another isn't undone by the first one's answer.
let lootSaves = Promise.resolve();
document.querySelectorAll('#tab-loot [data-setting]').forEach(el => {
  el.addEventListener('change', () => {
    const patch = { [el.dataset.setting]: el.type === 'checkbox' ? el.checked : el.value.trim() };
    const says = { lootCheckHotkey: '#loot-check-status', lootScanHotkey: '#loot-scan-status' }[el.dataset.setting];
    if (says) { $(says).textContent = el.value ? 'Turning it on...' : 'Turning it off...'; $(says).className = 'muted small'; }
    lootSaves = lootSaves.then(async () => {
      try {
        const res = await api('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
        if (res.hotkeys) { app.state.capture = { ...(app.state.capture || {}), hotkeys: res.hotkeys, hover: res.hover }; }
        const other = document.querySelector(`#settings-form [name="${el.dataset.setting}"]`);
        if (other) { if (other.type === 'checkbox') other.checked = el.checked; else other.value = el.value; }
        lootHotkeyHint();
      } catch (err) { lootHotkeyHint(); setLootStatus(`That wasn't saved: ${err.message}`); }
    });
  });
});

function fillLootSettings(s) {
  for (const el of document.querySelectorAll('#tab-loot [data-setting]')) {
    const v = s?.[el.dataset.setting];
    if (el.type === 'checkbox') el.checked = !!v; else if (document.activeElement !== el) el.value = v == null ? '' : String(v);
  }
}

document.querySelector('.tabs button[data-tab="loot"]')?.addEventListener('click', () => {
  api('/api/settings').then(fillLootSettings).catch(() => {});
  lootHotkeyHint();
  warmLoot().catch(() => {});
});
renderLootLast();
