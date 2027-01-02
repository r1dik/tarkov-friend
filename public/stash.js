/* Stash value from a picture. Everything is read here in the app window: the stash grid is
   found in the picture, each item is matched against tarkov.dev's item pictures (cached by the
   app) and its short name is read with the bundled OCR. Prices come from the app for the
   character you're on. Screenshots the app took are deleted when you clear the list. */
'use strict';

const SIG_CELL = 10; // fingerprint pixels per stash cell
const SIG_VERSION = 'v1-10';
const stashUi = {
  catalog: null, byId: new Map(), bySize: new Map(),
  sigs: new Map(), sigsLoaded: false,
  worker: null, workerLoading: null,
  rows: [], // { key, picture, rect, crop, candidates, id, count, sure, why, price }
  pictures: [], // { img, canvas, grid }
  captures: new Map(), // app screenshots used here: id -> url
  busy: false, pending: [], mode: null, nextKey: 1,
};

function stashWants() { return !$('#stash-panel').hidden && $('#tab-flea').classList.contains('active'); }
function setStashStatus(text) { $('#stash-status').textContent = text; }

$('#stash-toggle').addEventListener('click', () => {
  const panel = $('#stash-panel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) { renderStashHint(); loadStashCatalog().catch(err => setStashStatus(`Couldn't load the item list: ${err.message}`)); }
});

// ------------------------------------------------------------ pictures in
const sdz = $('#stash-drop');
sdz.addEventListener('dragover', e => { e.preventDefault(); sdz.classList.add('over'); });
sdz.addEventListener('dragleave', () => sdz.classList.remove('over'));
sdz.addEventListener('drop', async e => {
  e.preventDefault(); sdz.classList.remove('over');
  const files = [...e.dataTransfer.files].filter(f => f.type.startsWith('image/'));
  if (files.length) readStashPictures(await Promise.all(files.map(fileToImage)));
});
$('#stash-file').addEventListener('change', async e => {
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) readStashPictures(await Promise.all(files.map(fileToImage)));
});
document.addEventListener('paste', async e => {
  if (!stashWants()) return;
  const files = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/')).map(i => i.getAsFile()).filter(Boolean);
  if (files.length) readStashPictures(await Promise.all(files.map(fileToImage)));
});

$('#stash-capture').addEventListener('click', async () => {
  const btn = $('#stash-capture');
  const delay = Number($('#stash-delay').value) || 0;
  btn.disabled = true;
  try {
    for (let s = delay; s > 0; s--) { btn.textContent = `Taking it in ${s}...`; await new Promise(r => setTimeout(r, 1000)); }
    btn.textContent = 'Taking it...';
    const item = await api('/api/capture', { method: 'POST', body: JSON.stringify({ purpose: 'stash' }) });
    await stashOnCapture(item);
  } catch (err) {
    setStashStatus(err.message);
  } finally {
    btn.textContent = 'Take a screenshot';
    btn.disabled = app.state?.capture?.supported === false;
  }
});

function renderStashHint() {
  const c = app.state?.capture || {};
  const hk = c.hotkey || {};
  $('#stash-capture').disabled = c.supported === false;
  $('#stash-capture-hint').textContent = c.supported === false
    ? 'Taking screenshots works when Tarkov Friend runs on Windows. You can still drop or paste a picture.'
    : hk.status === 'on' ? `With this panel open, your hotkey ${hk.label} takes a stash picture.`
      : 'With one monitor, pick "in 5 seconds" and switch to your stash in the game.';
}

async function stashOnCapture(item) {
  if (!item?.id || stashUi.captures.has(item.id)) return;
  const url = `/api/captures/file?id=${encodeURIComponent(item.id)}`;
  stashUi.captures.set(item.id, url);
  if (item.source === 'hotkey') toast('Screenshot taken. Reading your stash...');
  try { readStashPictures([await loadImage(url)]); }
  catch (err) { setStashStatus(`Couldn't open the screenshot: ${err.message}`); }
}

function deleteStashCaptures() {
  const ids = [...stashUi.captures.keys()];
  stashUi.captures.clear();
  if (ids.length) api('/api/captures/clear', { method: 'POST', body: JSON.stringify({ ids }) }).catch(() => {});
}

$('#stash-clear').addEventListener('click', () => {
  stashUi.rows = []; stashUi.pictures = [];
  deleteStashCaptures();
  renderStash();
  setStashStatus('Cleared. The screenshots the app took are deleted.');
});

// ------------------------------------------------------------ item list and fingerprints
async function loadStashCatalog() {
  if (stashUi.catalog) return stashUi.catalog;
  const { items } = await api(`/api/stash/items?mode=${encodeURIComponent(app.mode)}`);
  stashUi.catalog = items;
  stashUi.byId = new Map(items.map(it => [it.id, it]));
  stashUi.bySize = new Map();
  for (const it of items) {
    const k = `${it.w}x${it.h}`;
    if (!stashUi.bySize.has(k)) stashUi.bySize.set(k, []);
    stashUi.bySize.get(k).push(it);
  }
  const names = [...new Set(items.map(it => it.name))].sort();
  $('#stash-names').innerHTML = names.map(n => `<option value="${esc(n)}"></option>`).join('');
  if (!stashUi.sigsLoaded) {
    try {
      const { sigs } = await api(`/api/stash/signatures?version=${SIG_VERSION}`);
      for (const [id, b64] of Object.entries(sigs || {})) stashUi.sigs.set(id, b64ToBytes(b64));
    } catch { /* start fresh */ }
    stashUi.sigsLoaded = true;
  }
  return items;
}

function b64ToBytes(b64) { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
function bytesToB64(a) { let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode.apply(null, a.subarray(i, i + 8192)); return btoa(s); }

// A fingerprint is the picture shrunk to SIG_CELL pixels per cell, as RGB bytes.
// A thin border is left out, since the game draws its own frame around each item.
function makeSig(src, sx, sy, sw, sh, w, h) {
  const c = document.createElement('canvas');
  c.width = w * SIG_CELL; c.height = h * SIG_CELL;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const ix = sw * 0.04 / w, iy = sh * 0.04 / h;
  // Shrink in steps, so every pixel of the picture counts.
  let cur = src, cx = sx + ix, cy = sy + iy, cw = sw - 2 * ix, ch = sh - 2 * iy;
  while (cw > c.width * 2.5) {
    const t = document.createElement('canvas');
    t.width = Math.max(c.width, Math.round(cw / 2)); t.height = Math.max(c.height, Math.round(ch / 2));
    const tc = t.getContext('2d'); tc.imageSmoothingQuality = 'high';
    tc.drawImage(cur, cx, cy, cw, ch, 0, 0, t.width, t.height);
    cur = t; cx = 0; cy = 0; cw = t.width; ch = t.height;
  }
  ctx.drawImage(cur, cx, cy, cw, ch, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const out = new Uint8Array(c.width * c.height * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) { out[j++] = d[i]; out[j++] = d[i + 1]; out[j++] = d[i + 2]; }
  return out;
}

// The fingerprint of an item lying on its side (w and h swapped), either way round.
function rotateSig(sig, w, h, clockwise) {
  const W = w * SIG_CELL, H = h * SIG_CELL; // source size
  const out = new Uint8Array(sig.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = clockwise ? H - 1 - y : y, ny = clockwise ? x : W - 1 - x; // new size H x W
    const s = (y * W + x) * 3, t = (ny * H + nx) * 3;
    out[t] = sig[s]; out[t + 1] = sig[s + 1]; out[t + 2] = sig[s + 2];
  }
  return out;
}

// How different two fingerprints look, 0 (same) to about 1. Half is the plain difference,
// half ignores an overall brightness or tint change, since the game's lighting differs a little.
function sigDist(a, b) {
  const n = a.length / 3;
  const ma = [0, 0, 0], mb = [0, 0, 0];
  for (let i = 0; i < a.length; i += 3) for (let c = 0; c < 3; c++) { ma[c] += a[i + c]; mb[c] += b[i + c]; }
  for (let c = 0; c < 3; c++) { ma[c] /= n; mb[c] /= n; }
  let raw = 0, cen = 0;
  for (let i = 0; i < a.length; i += 3) for (let c = 0; c < 3; c++) {
    const da = a[i + c], db = b[i + c];
    raw += Math.abs(da - db);
    cen += Math.abs((da - ma[c]) - (db - mb[c]));
  }
  return (raw + cen) / (2 * a.length * 255);
}

async function ensureSigs(items, onProgress) {
  const missing = items.filter(it => !stashUi.sigs.has(it.id));
  if (!missing.length) return;
  const fresh = {};
  let done = 0, next = 0, failed = 0;
  async function worker() {
    while (next < missing.length) {
      const it = missing[next++];
      try {
        const img = await loadImage(`/api/stash/icon?id=${it.id}`);
        const sig = makeSig(img, 0, 0, img.naturalWidth, img.naturalHeight, it.w, it.h);
        stashUi.sigs.set(it.id, sig);
        fresh[it.id] = bytesToB64(sig);
      } catch { failed++; }
      done++;
      if (done % 25 === 0) onProgress?.(done, missing.length);
    }
  }
  await Promise.all(Array.from({ length: 12 }, worker));
  onProgress?.(done, missing.length);
  const ids = Object.keys(fresh);
  for (let i = 0; i < ids.length; i += 600) {
    const sigs = Object.fromEntries(ids.slice(i, i + 600).map(id => [id, fresh[id]]));
    await api('/api/stash/signatures', { method: 'POST', body: JSON.stringify({ version: SIG_VERSION, sigs }) }).catch(() => {});
  }
  if (failed) console.warn(`${failed} item pictures could not be loaded`);
}

// ------------------------------------------------------------ finding the stash grid
// Lines of the grid show up as thin ridges: a pixel unlike the pixels two to each side.
function analysePicture(img) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data;
  const g = new Float32Array(W * H);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  const rx = new Float32Array(W * H), ry = new Float32Array(W * H); // vertical-line and horizontal-line ridges
  const col = new Float64Array(W), row = new Float64Array(H);
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      const vx = Math.abs(g[i] - (g[i - 2] + g[i + 2]) / 2);
      const vy = Math.abs(g[i] - (g[i - 2 * W] + g[i + 2 * W]) / 2);
      rx[i] = vx; ry[i] = vy;
      if (vx > 6) col[x] += vx;
      if (vy > 6) row[y] += vy;
    }
  }
  const gx = fitLines(col, W, H), gy = fitLines(row, H, W);
  return { W, H, canvas, px, g, rx, ry, gx, gy };
}

// Finds the spacing and position of evenly spaced lines in a profile, and the run of
// lines that belongs to the stash (the longest run of strong, evenly spaced lines).
function fitLines(prof, n, across) {
  let mean = 0;
  for (let i = 0; i < n; i++) mean += prof[i];
  mean /= n;
  const p = Float64Array.from(prof, v => v - mean);
  const lo = 24, hi = Math.min(220, Math.floor(n / 3));
  const r = new Float64Array(hi + 1);
  let best = 0;
  for (let L = lo; L <= hi; L++) {
    let s = 0, c = 0;
    for (let i = 0; i + L < n; i++) { s += p[i] * p[i + L]; c++; }
    r[L] = s / c;
    if (!best || r[L] > r[best]) best = L;
  }
  if (!best || r[best] <= 0) return null;
  // A spacing twice the real one also lines up; take the smallest that lines up nearly as well.
  for (let k = 4; k >= 2; k--) {
    const L = Math.round(best / k);
    if (L >= lo && Math.max(r[L - 1] || 0, r[L], r[L + 1] || 0) > 0.55 * r[best]) { best = L; break; }
  }
  let phase = 0, phaseScore = -Infinity;
  for (let ph = 0; ph < best; ph++) {
    let s = 0;
    for (let x = ph; x < n; x += best) s += Math.max(prof[x - 1] || 0, prof[x], prof[x + 1] || 0);
    if (s > phaseScore) { phaseScore = s; phase = ph; }
  }
  const peaks = [];
  for (let k = 0, x = phase; x < n; k++, x = phase + k * best) {
    let bx = Math.round(x), bv = -1;
    for (let d = -2; d <= 2; d++) { const xx = Math.round(x) + d; if (xx >= 0 && xx < n && prof[xx] > bv) { bv = prof[xx]; bx = xx; } }
    peaks.push({ k, x: bx, v: bv });
  }
  const sorted = peaks.map(q => q.v).sort((a, b) => b - a);
  const ref = sorted[Math.floor(sorted.length * 0.2)] || 0;
  const strong = peaks.map(q => q.v >= Math.max(ref * 0.35, across * 0.5));
  // Longest run of strong lines, allowing one weak line in between.
  let bestRun = null;
  for (let i = 0; i < peaks.length; i++) {
    if (!strong[i]) continue;
    let j = i, gap = 0;
    while (j + 1 < peaks.length && (strong[j + 1] || (gap < 1 && strong[j + 2]))) { if (!strong[j + 1]) gap++; j++; }
    if (!bestRun || j - i > bestRun[1] - bestRun[0]) bestRun = [i, j];
  }
  if (!bestRun || bestRun[1] - bestRun[0] < 2) return null;
  // Fit a straight line through the strong peaks so a spacing like 63.4 px is followed exactly.
  const pts = peaks.slice(bestRun[0], bestRun[1] + 1).filter((q, i) => strong[bestRun[0] + i]);
  const mk = pts.reduce((a, q) => a + q.k, 0) / pts.length, mx = pts.reduce((a, q) => a + q.x, 0) / pts.length;
  let num = 0, den = 0;
  for (const q of pts) { num += (q.k - mk) * (q.x - mx); den += (q.k - mk) ** 2; }
  const size = den ? num / den : best;
  const origin = mx - size * mk;
  const lines = [];
  for (let k = peaks[bestRun[0]].k; k <= peaks[bestRun[1]].k; k++) lines.push(origin + k * size);
  return { size, lines };
}

// How much a stretch of image looks like one straight line: the share of points along it
// that stand out from their sides, at the best of three neighbouring pixel columns.
function lineCover(a, vertical, at, from, to) {
  const { W, H, rx, ry, g } = a;
  let best = 0;
  for (let d = -1; d <= 1; d++) {
    const c = Math.round(at) + d;
    if (c < 2 || c >= (vertical ? W : H) - 2) continue;
    let hit = 0, n = 0, sum = 0, sum2 = 0;
    for (let t = Math.round(from); t < Math.round(to); t++) {
      const i = vertical ? t * W + c : c * W + t;
      const v = vertical ? rx[i] : ry[i];
      if (v > 5) hit++;
      sum += g[i]; sum2 += g[i] * g[i]; n++;
    }
    if (!n) continue;
    const sd = Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2));
    const cover = (hit / n) * (sd < 24 ? 1 : 0.6); // a real line is even along its length
    if (cover > best) best = cover;
  }
  return best;
}

// Splits the stash into items: cells join into one item where no line runs between them.
function findItems(a, opts = {}) {
  const { gx, gy, W, px, rx, ry } = a;
  if (!gx || !gy) return [];
  const xs = gx.lines, ys = gy.lines, nx = xs.length - 1, ny = ys.length - 1;
  const L = (gx.size + gy.size) / 2;
  const cell = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x0 = Math.round(xs[i] + L * 0.18), x1 = Math.round(xs[i + 1] - L * 0.18);
    const y0 = Math.round(ys[j] + L * 0.18), y1 = Math.round(ys[j + 1] - L * 0.18);
    let n = 0, s = 0, s2 = 0, sat = 0, en = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = y * W + x, q = k * 4;
      const l = 0.299 * px[q] + 0.587 * px[q + 1] + 0.114 * px[q + 2];
      s += l; s2 += l * l; n++;
      sat += Math.max(px[q], px[q + 1], px[q + 2]) - Math.min(px[q], px[q + 1], px[q + 2]);
      en += rx[k] + ry[k];
    }
    const mean = s / n, sd = Math.sqrt(Math.max(0, s2 / n - mean * mean));
    // Every item shows its short name in light grey along its top edge; empty cells show nothing there.
    const lums = [];
    for (let y = Math.round(ys[j] + 2); y < Math.round(ys[j] + L * 0.25); y++) for (let x = Math.round(xs[i] + 2); x < Math.round(xs[i + 1] - 2); x++) {
      const q = (y * W + x) * 4, mx = Math.max(px[q], px[q + 1], px[q + 2]);
      lums.push(mx - Math.min(px[q], px[q + 1], px[q + 2]) < 50 ? mx : 0);
    }
    const bg = [...lums].sort((p, q) => p - q)[Math.floor(lums.length / 2)] || 0;
    let ink = 0;
    for (const v of lums) if (v > bg + 60 && v > 110) ink++;
    const tn = lums.length || 1;
    cell.push({ i, j, mean, busy: sd + 0.5 * (sat / n) + en / n, ink: ink / tn });
  }
  // Lines between neighbouring cells.
  const vEdge = (i, j) => lineCover(a, true, xs[i], ys[j] + L * 0.1, ys[j + 1] - L * 0.1); // left side of cell i
  const hEdge = (i, j) => lineCover(a, false, ys[j], xs[i] + L * 0.1, xs[i + 1] - L * 0.1); // top side of row j
  const LINE = 0.7;
  // Empty cells are the plain, dark ones; split the cells into two groups by how busy they look.
  // Compare with the plainest cells, which are empty in any stash that has room left.
  const busyVals = cell.map(c => c.busy).sort((p, q) => p - q);
  const plain = busyVals[Math.floor(busyVals.length * 0.05)] || 0;
  const thr = Math.min(opts.maxThr ?? Infinity, Math.max(6, plain * 2 + 4));
  const filled = c => c.busy > thr || c.ink > 0.03;
  const parent = cell.map((_, k) => k);
  const find = k => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const id = (i, j) => j * nx + i;
  const edgeV = new Map(), edgeH = new Map();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (i + 1 < nx) { const v = vEdge(i + 1, j); edgeV.set(id(i, j), v); if (v < LINE) parent[find(id(i, j))] = find(id(i + 1, j)); }
    if (j + 1 < ny) { const v = hEdge(i, j + 1); edgeH.set(id(i, j), v); if (v < LINE) parent[find(id(i, j))] = find(id(i, j + 1)); }
  }
  // Every item shows its name in its top right cell. A filled part with no name there is the
  // left or lower part of a bigger item whose dividing line was misread: join it to that item.
  const byCell = (i, j) => cell[id(i, j)];
  for (let round = 0; round < 3; round++) {
    const groupsNow = new Map();
    for (const c of cell) { const r = find(id(c.i, c.j)); if (!groupsNow.has(r)) groupsNow.set(r, []); groupsNow.get(r).push(c); }
    let joined = 0;
    for (const [r, cells] of groupsNow) {
      if (!cells.some(filled)) continue;
      const i1 = Math.max(...cells.map(c => c.i)), j0 = Math.min(...cells.map(c => c.j));
      const top = byCell(i1, j0);
      if (top.ink > 0.03) continue;
      const right = i1 + 1 < nx ? byCell(i1 + 1, j0) : null, up = j0 > 0 ? byCell(i1, j0 - 1) : null;
      const target = [right, up].find(c => c && filled(c) && find(id(c.i, c.j)) !== r);
      if (target) { parent[find(r)] = find(id(target.i, target.j)); joined++; }
    }
    if (!joined) break;
  }
  const groups = new Map();
  for (const c of cell) { const r = find(id(c.i, c.j)); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(c); }
  const items = [];
  for (const cells of groups.values()) {
    if (!cells.some(filled)) continue; // empty stash cells
    const i0 = Math.min(...cells.map(c => c.i)), i1 = Math.max(...cells.map(c => c.i));
    const j0 = Math.min(...cells.map(c => c.j)), j1 = Math.max(...cells.map(c => c.j));
    const w = i1 - i0 + 1, h = j1 - j0 + 1;
    if (w > 10 || h > 10) continue; // not an item: a big area without grid lines
    // How much of its outline is drawn: real items have a frame all round.
    let edges = 0, framed = 0;
    for (let j = j0; j <= j1; j++) {
      edges += 2;
      framed += (lineCover(a, true, xs[i0], ys[j] + L * 0.1, ys[j + 1] - L * 0.1) >= LINE) + (lineCover(a, true, xs[i1 + 1], ys[j] + L * 0.1, ys[j + 1] - L * 0.1) >= LINE);
    }
    for (let i = i0; i <= i1; i++) {
      edges += 2;
      framed += (lineCover(a, false, ys[j0], xs[i] + L * 0.1, xs[i + 1] - L * 0.1) >= LINE) + (lineCover(a, false, ys[j1 + 1], xs[i] + L * 0.1, xs[i + 1] - L * 0.1) >= LINE);
    }
    items.push({
      i: i0, j: j0, w, h,
      x: xs[i0], y: ys[j0], pw: xs[i1 + 1] - xs[i0], ph: ys[j1 + 1] - ys[j0],
      filled: cells.length === w * h, framed: framed / edges, cell: L,
    });
  }
  items.sort((p, q) => p.j - q.j || p.i - q.i);
  return items;
}

function otsu(vals) {
  if (vals.length < 2) return 0;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-6) return hi;
  const bins = 64, hist = new Array(bins).fill(0);
  for (const v of vals) hist[Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo)) * bins))]++;
  let total = vals.length, sum = 0;
  for (let b = 0; b < bins; b++) sum += b * hist[b];
  let sumB = 0, wB = 0, best = 0, at = 0;
  for (let b = 0; b < bins; b++) {
    wB += hist[b]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += b * hist[b];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; at = b; }
  }
  return lo + ((at + 1) / bins) * (hi - lo);
}

// ------------------------------------------------------------ reading text on items
function getStashWorker() {
  if (stashUi.worker) return Promise.resolve(stashUi.worker);
  if (!stashUi.workerLoading) {
    const base = new URL('vendor/tesseract/', location.href).href;
    stashUi.workerLoading = Tesseract.createWorker('eng', 1, {
      workerPath: base + 'worker.min.js', corePath: base + 'tesseract-core-simd-lstm.wasm.js', langPath: base + 'lang', workerBlobURL: false,
    }).then(async w => { await w.setParameters({ tessedit_pageseg_mode: '7' }); stashUi.worker = w; return w; })
      .catch(err => { stashUi.workerLoading = null; throw err; });
  }
  return stashUi.workerLoading;
}

// A strip of the picture, enlarged and turned into dark text on white for the OCR.
// Names and stack counts are light grey and right-aligned, so only the light, colourless
// pixels of the rightmost run of text are kept; bits of the item's picture to the left go.
function textStrip(canvas, x, y, w, h, opts = {}) {
  const scale = Math.max(2, Math.min(6, 64 / h));
  const pad = 14;
  const iw = Math.round(w * scale), ih = Math.round(h * scale);
  const c = document.createElement('canvas');
  c.width = iw + pad * 2; c.height = ih + pad * 2;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, x, y, w, h, pad, pad, iw, ih);
  const d = ctx.getImageData(0, 0, c.width, c.height);
  const p = d.data, n = c.width * c.height;
  const lum = new Float32Array(n);
  const vals = [];
  for (let k = 0, i = 0; k < n; k++, i += 4) {
    const mx = Math.max(p[i], p[i + 1], p[i + 2]), mn = Math.min(p[i], p[i + 1], p[i + 2]);
    lum[k] = mx - mn < 55 ? mx : 0;
    const xx = k % c.width, yy = (k / c.width) | 0;
    if (xx >= pad && xx < pad + iw && yy >= pad && yy < pad + ih) vals.push(lum[k]);
  }
  vals.sort((a, b) => a - b);
  const bg = vals[Math.floor(vals.length / 2)] || 0;
  const cut = Math.max(105, bg + 55);
  const colInk = new Int32Array(c.width);
  for (let k = 0; k < n; k++) if (lum[k] > cut) colInk[k % c.width]++;
  // From the right: the first column with text, then left while gaps stay shorter than a letter space or two.
  // Text that starts on the left (a tooltip) is followed the other way.
  let right = c.width - 1, left = 0, gap = 0;
  const maxGap = ih * (opts.fromLeft ? 0.6 : 0.45);
  if (opts.fromLeft && opts.widest) {
    // Runs of text split by wide gaps: keep the one with the most ink (a line of text, not a speck).
    let best = null, cur = null;
    for (let xx = 0; xx <= c.width; xx++) {
      const on = xx < c.width && colInk[xx] > 0;
      if (on) { if (!cur) cur = { l: xx, r: xx, ink: 0 }; cur.r = xx; cur.ink += colInk[xx]; gap = 0; continue; }
      if (cur && (++gap > maxGap || xx === c.width)) { if (!best || cur.ink > best.ink) best = cur; cur = null; gap = 0; }
    }
    if (best) { left = best.l; right = best.r; } else { left = 0; right = 0; }
  } else if (opts.fromLeft) {
    while (left < c.width - 1 && colInk[left] === 0) left++;
    right = left;
    for (let xx = left; xx < c.width; xx++) {
      if (colInk[xx]) { right = xx; gap = 0; } else if (++gap > maxGap) break;
    }
  } else {
    while (right > 0 && colInk[right] === 0) right--;
    left = right;
    for (let xx = right; xx >= 0; xx--) {
      if (colInk[xx]) { left = xx; gap = 0; } else if (++gap > maxGap) break;
    }
  }
  let inkCount = 0;
  for (let k = 0, i = 0; k < n; k++, i += 4) {
    const xx = k % c.width;
    const on = lum[k] > cut * 0.8 && xx >= left - 2 && xx <= right + 2;
    const v = on ? Math.max(0, Math.min(255, 255 - ((lum[k] - cut * 0.8) / Math.max(1, 255 - cut * 0.8)) * 400)) : 255;
    if (on && lum[k] > cut) inkCount++;
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  c.ink = inkCount;
  if (window.__stashDebug) (stashUi.strips ||= []).push(c.toDataURL('image/png'));
  return c;
}

const normName = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function textSim(a, b) {
  if (!a || !b) return 0;
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - dp[m][n] / Math.max(m, n);
}

// Items that share one full name (Weapon case, Folding car key...): the closest picture, and where the pictures
// are as good as the same, the one that can be sold and is worth most. cands: [{ it, d }].
function pickVersion(cands, fallback) {
  if (cands.length < 2) return cands[0]?.it || fallback;
  const low = Math.min(...cands.map(c => c.d));
  return cands.filter(c => c.d <= low + 0.006).sort((p, q) => !!p.it.noFlea - !!q.it.noFlea || (q.it.worth || 0) - (p.it.worth || 0))[0].it;
}

// ------------------------------------------------------------ the whole reading
async function readStashPictures(imgs) {
  if (stashUi.busy) { stashUi.pending.push(...imgs); return; }
  stashUi.busy = true;
  try {
    setStashStatus('Getting the item list ready...');
    await loadStashCatalog();
    stashUi.mode = stashUi.mode || app.mode;
    for (let n = 0; n < imgs.length; n++) {
      const tag = imgs.length > 1 ? ` (picture ${n + 1} of ${imgs.length})` : '';
      setStashStatus(`Finding the stash grid${tag}...`);
      await new Promise(r => setTimeout(r, 20));
      const a = analysePicture(imgs[n]);
      const found = findItems(a);
      if (!found.length) { setStashStatus("I couldn't find a stash grid in that picture. A screenshot with the stash open and not covered by menus works best."); continue; }
      const picture = stashUi.pictures.push({ img: imgs[n], canvas: a.canvas, grid: { gx: a.gx, gy: a.gy } }) - 1;
      // Fingerprints of every item with a size seen here, fetched once and kept by the app.
      const sizes = new Set();
      for (const f of found) { sizes.add(`${f.w}x${f.h}`); sizes.add(`${f.h}x${f.w}`); }
      const need = [...sizes].flatMap(k => stashUi.bySize.get(k) || []);
      await ensureSigs(need, (d, t) => setStashStatus(`Getting item pictures from tarkov.dev, first time only: ${d} of ${t}...`));
      const worker = await getStashWorker();
      for (let k = 0; k < found.length; k++) {
        setStashStatus(`Reading item ${k + 1} of ${found.length}${tag}...`);
        stashUi.rows.push(await identify(a, found[k], worker, picture));
      }
    }
    await priceStash();
    const unsure = stashUi.rows.filter(r => !r.sure).length;
    setStashStatus(`Found ${stashUi.rows.length} item${stashUi.rows.length === 1 ? '' : 's'}.${unsure ? ` ${unsure} marked "check" may be wrong: fix them in the list.` : ''} Items inside containers aren't counted.`);
  } catch (err) {
    setStashStatus(`Couldn't read the picture: ${err.message}`);
    console.error(err);
  } finally {
    stashUi.busy = false;
    renderStash();
    if (stashUi.pending.length) readStashPictures(stashUi.pending.splice(0));
  }
}

async function identify(a, f, worker, picture) {
  const { canvas } = a;
  const L = f.cell;
  const sig = makeSig(canvas, f.x, f.y, f.pw, f.ph, f.w, f.h);
  // Candidates: items of this size, or of the swapped size lying on their side.
  const scored = [];
  for (const it of stashUi.bySize.get(`${f.w}x${f.h}`) || []) {
    const s = stashUi.sigs.get(it.id);
    if (s) scored.push({ it, d: sigDist(sig, s), rotated: false });
  }
  if (f.w !== f.h) for (const it of stashUi.bySize.get(`${f.h}x${f.w}`) || []) {
    const s = stashUi.sigs.get(it.id);
    if (!s) continue;
    const d = Math.min(sigDist(sig, rotateSig(s, it.w, it.h, true)), sigDist(sig, rotateSig(s, it.w, it.h, false)));
    scored.push({ it, d, rotated: true });
  }
  // The short name in the top right corner.
  const nameH = Math.max(8, L * 0.27);
  let text = '';
  try {
    const strip = textStrip(canvas, f.x + 2, f.y + 1, f.pw - 4, nameH);
    if (strip.ink > 20) text = (await worker.recognize(strip)).data.text.trim();
  } catch { /* no text */ }
  const t = normName(text);
  for (const s of scored) {
    s.sim = t.length >= 2 ? textSim(normName(s.it.shortName), t) : 0;
    // A short name cut off by the tooltip over it ("PARAC" for Paracord) counts when only this item starts so.
    if (t.length >= 4 && normName(s.it.shortName).startsWith(t) && scored.filter(o => normName(o.it.shortName).startsWith(t)).length === 1) s.sim = Math.max(s.sim, 0.86);
    // The picture decides; a name read cleanly (most letters right) adds to it.
    s.score = -s.d * 10 + (s.sim >= 0.75 ? s.sim : 0);
  }
  scored.sort((p, q) => q.score - p.score);
  let best = scored[0];
  const byIcon = [...scored].sort((p, q) => p.d - q.d);
  const iconRank = best ? byIcon.indexOf(best) : -1;
  const margin = scored[1] ? best.score - scored[1].score : 1;
  const iconMargin = byIcon[1] ? byIcon[1].d - byIcon[0].d : 1;
  let sure = !!best && f.filled && f.framed >= 0.6 && ((best.sim >= 0.85 && iconRank <= 4) || (iconRank === 0 && iconMargin > 0.006 && best.d < 0.05));
  let why = !best ? 'No item of this size matched.' : !f.filled || f.framed < 0.6 ? "The item's outline wasn't clear." : sure ? '' : 'Picture and name only partly match.';
  // Some items look the same and carry the same name (different versions of one thing).
  // Two versions of one item by the same name: the one you can sell, unless the picture says otherwise.
  if (best) best = { ...best, it: pickVersion(scored.filter(s => s.it.name === best.it.name), best.it) };
  const twin = best && scored.find(s => s.it !== best.it && Math.abs(s.d - best.d) < 0.003 && Math.abs(s.sim - best.sim) < 0.1);
  if (twin) { sure = false; why = `Looks just like ${twin.it.name}.`; }
  // How many, for stacks of ammo and money: the number in the bottom right corner.
  let count = 1;
  if (best?.it.stack) {
    try {
      await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
      const strip = textStrip(canvas, f.x + f.pw * 0.25, f.y + f.ph - L * 0.3, f.pw * 0.75 - 2, L * 0.28);
      const digits = strip.ink > 10 ? (await worker.recognize(strip)).data.text.replace(/\D/g, '') : '';
      if (digits && Number(digits) > 0) count = Number(digits);
      else { sure = false; why = why || "Couldn't read how many are in the stack."; }
    } catch { /* keep 1 */ } finally { await worker.setParameters({ tessedit_char_whitelist: '' }); }
  }
  const crop = document.createElement('canvas');
  const cs = Math.min(1, 96 / Math.max(f.pw, f.ph));
  crop.width = Math.round(f.pw * cs); crop.height = Math.round(f.ph * cs);
  crop.getContext('2d').drawImage(canvas, f.x, f.y, f.pw, f.ph, 0, 0, crop.width, crop.height);
  return {
    key: stashUi.nextKey++, picture, rect: f, read: text, id: best?.it.id || null, count, sure, why,
    alternatives: scored.slice(0, 5).map(s => s.it.id), crop: crop.toDataURL('image/png'),
    debug: best ? { d: +best.d.toFixed(3), sim: +best.sim.toFixed(2), margin: +margin.toFixed(3), iconRank, iconMargin: +iconMargin.toFixed(4), ...(window.__stashDebug ? { ranks: Object.fromEntries(byIcon.slice(0, 400).map((x, k) => [x.it.id, [k, +x.d.toFixed(4)]])) } : {}) } : null,
  };
}

async function priceStash() {
  const items = stashUi.rows.filter(r => r.id).map(r => ({ id: r.id, count: r.count }));
  if (!items.length) { stashUi.total = 0; return; }
  const res = await api('/api/stash/value', { method: 'POST', body: JSON.stringify({ mode: app.mode, items }) });
  let k = 0;
  for (const r of stashUi.rows) if (r.id) r.price = res.results[k++];
  stashUi.total = res.total;
  stashUi.priceMode = res.mode;
  stashUi.pricesFrom = res.pricesFrom;
  stashUi.priceError = res.error;
}

// ------------------------------------------------------------ showing it
function renderStash() {
  const rows = stashUi.rows;
  const sum = $('#stash-summary');
  if (!rows.length) { sum.innerHTML = ''; $('#stash-table').innerHTML = ''; drawStashPreview(); return; }
  const unsure = rows.filter(r => !r.sure).length;
  const sellFlea = rows.filter(r => r.price?.sellTo === 'flea').reduce((a, r) => a + r.price.total, 0);
  sum.innerHTML = `<div class="stash-total">${rub(stashUi.total || 0)}</div>
    <div class="muted">${rows.length} item${rows.length === 1 ? '' : 's'} on your ${esc(MODE_LABEL[stashUi.priceMode] || '')} character${unsure ? `, <b>${unsure} to check</b>` : ''}. ${rub(sellFlea)} of it is best sold on the flea.${stashUi.priceError ? ` ${esc(stashUi.priceError)}` : ''}</div>`;
  const sorted = [...rows].sort((p, q) => (q.price?.total || 0) - (p.price?.total || 0));
  $('#stash-table').innerHTML = `<thead><tr><th></th><th>Item</th><th>How many</th><th>Sell to</th><th>Each</th><th>Total</th><th></th></tr></thead><tbody>${sorted.map(r => {
    const it = r.id ? stashUi.byId.get(r.id) : null;
    const p = r.price;
    const sell = !p ? '<span class="muted">–</span>' : p.sellTo === 'flea' ? '<span class="sell flea">Flea</span>' : p.sellTo === 'trader' ? `<span class="sell trader">${esc(p.trader)}</span>` : p.sellTo === 'keep' ? '<span class="muted">Money</span>' : '<span class="muted">No buyer</span>';
    return `<tr data-key="${r.key}" class="${r.sure ? '' : 'unsure'}">
      <td><img class="stash-crop" src="${r.crop}" alt=""></td>
      <td><input class="stash-name" list="stash-names" value="${esc(it?.name || '')}" placeholder="What is it?">${r.sure ? '' : `<div class="check-note">Check this one. ${esc(r.why || '')}</div>`}${p?.reason ? `<div class="muted small">${esc(p.reason)}</div>` : ''}</td>
      <td><input class="stash-count" type="number" min="1" value="${r.count}"></td>
      <td>${sell}</td>
      <td class="num">${p ? rub(p.each) : '–'}</td>
      <td class="num">${p ? rub(p.total) : '–'}</td>
      <td><button type="button" class="stash-remove" title="Not an item, leave it out">✕</button></td>
    </tr>`;
  }).join('')}</tbody>`;
  drawStashPreview();
}

// The picture with a box around each item found: green when sure, orange to check.
function drawStashPreview() {
  const cv = $('#stash-preview');
  const last = stashUi.pictures.length - 1;
  if (last < 0) { cv.hidden = true; return; }
  const pic = stashUi.pictures[last];
  const rows = stashUi.rows.filter(r => r.picture === last);
  const { gx, gy } = pic.grid;
  const x0 = Math.max(0, gx.lines[0] - 8), y0 = Math.max(0, gy.lines[0] - 8);
  const x1 = Math.min(pic.canvas.width, gx.lines[gx.lines.length - 1] + 8), y1 = Math.min(pic.canvas.height, gy.lines[gy.lines.length - 1] + 8);
  const scale = Math.min(1, 900 / (x1 - x0));
  cv.hidden = false;
  cv.width = Math.round((x1 - x0) * scale); cv.height = Math.round((y1 - y0) * scale);
  const ctx = cv.getContext('2d');
  ctx.drawImage(pic.canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, cv.width, cv.height);
  ctx.lineWidth = 2;
  for (const r of rows) {
    ctx.strokeStyle = r.sure ? '#56c26b' : '#f0a030';
    ctx.strokeRect((r.rect.x - x0) * scale + 1, (r.rect.y - y0) * scale + 1, r.rect.pw * scale - 2, r.rect.ph * scale - 2);
  }
}

$('#stash-table').addEventListener('change', async e => {
  const tr = e.target.closest('tr[data-key]');
  if (!tr) return;
  const r = stashUi.rows.find(x => x.key === Number(tr.dataset.key));
  if (!r) return;
  if (e.target.matches('.stash-name')) {
    const it = stashUi.catalog.find(x => x.name === e.target.value);
    if (!it) { e.target.setCustomValidity('Pick an item from the list'); e.target.reportValidity(); return; }
    e.target.setCustomValidity('');
    r.id = it.id; r.sure = true; r.why = '';
  }
  if (e.target.matches('.stash-count')) { r.count = Math.max(1, Math.round(Number(e.target.value) || 1)); }
  await priceStash().catch(err => setStashStatus(`Couldn't get prices: ${err.message}`));
  renderStash();
});
$('#stash-table').addEventListener('click', async e => {
  if (!e.target.matches('.stash-remove')) return;
  const key = Number(e.target.closest('tr').dataset.key);
  stashUi.rows = stashUi.rows.filter(r => r.key !== key);
  await priceStash().catch(() => {});
  renderStash();
});

// Prices follow the character; called after a switch of game mode.
async function onStashModeChanged() {
  if (!stashUi.rows.length) return;
  await priceStash().catch(() => {});
  renderStash();
}
