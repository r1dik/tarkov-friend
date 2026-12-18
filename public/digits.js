'use strict';
// Reads the two-digit station levels ("01", "02" ...) the game prints under the icons in the Hideout's
// bottom bar. The game's font draws zero with a slash, which the text reader keeps misreading, so this
// matches each digit against small pictures of the game's own digits instead. Plain JS so the page and
// the tests (Node) can both use it.
const hideoutDigits = (() => {
  // 6 x 10 grids, one character per cell, 0-9 = how much of the cell the digit covers. Made from the
  // game's level numbers at 4K (tools/make-digit-templates.js).
  const TEMPLATES = {
    0: { cells: '377662620066600367600628602518616218644117671117562246167782', aspect: 0.79 },
    1: { cells: '037511576511225511015511015511115511115510015400246522699776', aspect: 0.55 },
    2: { cells: '688882100028000008000019000075001750048200670000832222899998', aspect: 0.68 },
    3: { cells: '788899000282002820018510039992000038000009000019533356588860', aspect: 0.67 },
    4: { cells: '000171000691003661018161074061360061844484555586000061000061', aspect: 0.77 },
  };
  const GW = 6, GH = 10;

  // How white a pixel is, 0 to 1: the numbers are near-white; badges are coloured and the version text grey.
  function white(d, i) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 90) return 0;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    return Math.max(0, Math.min(1, (l - 110) / 100));
  }

  // Bright, uncoloured pixel groups inside the rectangle, merged into glyphs that overlap left to right.
  function glyphs(img, rx0, ry0, rx1, ry1) {
    const { width: W, data: d } = img;
    const w = rx1 - rx0, h = ry1 - ry0;
    if (w <= 0 || h <= 0) return { glyphs: [], lit: 0 };
    const mask = new Uint8Array(w * h), soft = new Float32Array(w * h);
    let count = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = white(d, ((ry0 + y) * W + rx0 + x) * 4);
      soft[y * w + x] = v;
      if (v >= 0.4) { mask[y * w + x] = 1; count++; }
    }
    const seen = new Uint8Array(w * h), parts = [];
    const stack = [];
    for (let s = 0; s < mask.length; s++) {
      if (!mask[s] || seen[s]) continue;
      let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const p = stack.pop(), x = p % w, y = (p - x) / w;
        n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
        }
      }
      if (n >= 3) parts.push({ x0, y0, x1, y1, n });
    }
    parts.sort((a, b) => a.x0 - b.x0);
    const merged = [];
    for (const p of parts) {
      const last = merged[merged.length - 1];
      if (last && p.x0 <= last.x1 + 1) { last.x1 = Math.max(last.x1, p.x1); last.y0 = Math.min(last.y0, p.y0); last.y1 = Math.max(last.y1, p.y1); last.n += p.n; }
      else merged.push({ ...p });
    }
    return { glyphs: merged.map(g => ({ ...g, x0: g.x0 + rx0, x1: g.x1 + rx0, y0: g.y0 + ry0, y1: g.y1 + ry0 })), lit: count, soft, rx0, ry0, w };
  }

  // How much of each grid cell the glyph covers.
  function grid(found, g) {
    const { soft, rx0, ry0, w } = found;
    const gw = g.x1 - g.x0 + 1, gh = g.y1 - g.y0 + 1;
    const sum = new Float32Array(GW * GH), area = new Float32Array(GW * GH);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const c = Math.min(GW - 1, Math.floor((x * GW) / gw)) + Math.min(GH - 1, Math.floor((y * GH) / gh)) * GW;
      area[c]++;
      sum[c] += soft[(g.y0 - ry0 + y) * w + (g.x0 - rx0 + x)];
    }
    return [...sum].map((s, i) => (area[i] ? s / area[i] : 0));
  }

  function classify(cells, aspect) {
    const scores = [];
    for (const [digit, t] of Object.entries(TEMPLATES)) {
      let d = 0;
      for (let i = 0; i < cells.length; i++) d += Math.abs(cells[i] - Number(t.cells[i]) / 9);
      d /= cells.length;
      d += Math.abs(aspect - t.aspect) * 0.3;
      scores.push({ digit: Number(digit), d });
    }
    scores.sort((a, b) => a.d - b.d);
    return { digit: scores[0].digit, dist: scores[0].d, margin: (scores[1]?.d ?? 1) - scores[0].d };
  }

  // box: the station name's box in picture pixels; cap: height of its capital letters.
  // Returns { seen: false } when nothing bright is where the level would be, { seen: true, level: null }
  // when something is there but can't be read for sure (often a badge covers it), or { seen: true, level }.
  function readLevel(img, box, cap) {
    const W = img.width, H = img.height;
    const rx0 = Math.max(0, Math.round(box.x0 - cap * 2.8)), rx1 = Math.min(W, Math.round(box.x0 - cap * 0.05));
    const ry0 = Math.max(0, Math.round(box.y0 + cap * 1.65)), ry1 = Math.min(H, Math.round(box.y0 + cap * 3.4));
    const found = glyphs(img, rx0, ry0, rx1, ry1);
    if (found.lit < cap * 2) return { seen: false };
    const tall = found.glyphs.filter(g => g.y1 - g.y0 + 1 >= cap * 0.72 && g.y1 - g.y0 + 1 <= cap * 1.25 && g.x1 - g.x0 + 1 <= cap * 1.1);
    for (let i = tall.length - 1; i >= 1; i--) {
      const a = tall[i - 1], b = tall[i];
      if (b.x0 - a.x1 > cap * 0.6 || Math.abs(a.y0 - b.y0) > cap * 0.25 || Math.abs(a.y1 - b.y1) > cap * 0.25) continue;
      const first = classify(grid(found, a), (a.x1 - a.x0 + 1) / (a.y1 - a.y0 + 1));
      const second = classify(grid(found, b), (b.x1 - b.x0 + 1) / (b.y1 - b.y0 + 1));
      const sure = r => r.dist < 0.32 && r.margin > 0.08;
      if (first.digit !== 0 || !sure(first) || !sure(second) || second.digit === 0) return { seen: true, level: null, first, second };
      return { seen: true, level: second.digit, first, second };
    }
    return { seen: true, level: null };
  }

  return { readLevel, glyphs, grid, classify, GW, GH };
})();

if (typeof module !== 'undefined') module.exports = { hideoutDigits };
