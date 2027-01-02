'use strict';
// Runs in CI with real Chrome and live tarkov.dev data: draws stash screenshots out of
// tarkov.dev's real item pictures (the same art the game uses), laid out on a stash grid the
// way the game draws it, then reads them with the app's stash reader and counts what it got right.
// These pictures are made up, so they show the reader works the way it should; a real game
// screenshot can still differ (lighting, item frames, the name font).
// Usage: node test/browser-stash.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Estimating resolution|Failed to load resource|Total count=|Bottom=|Really=/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks && app.tasks.length > 100, { timeout: 90000 });
  await page.evaluate(() => { showTab('flea'); $('#stash-toggle').click(); });
  await page.waitForFunction(() => stashUi.catalog && stashUi.catalog.length > 1000, { timeout: 90000 });

  let failed = false;
  for (const [cell, W, H, seed] of [[63, 1920, 1080, 1], [84, 2560, 1440, 2], [63, 1920, 1080, 3]]) {
    const t0 = Date.now();
    const res = await page.evaluate(async (cell, W, H, seed) => {
      // ---- make a stash picture
      let s = seed * 9973;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const pickFrom = (arr, n) => { const out = []; const used = new Set(); while (out.length < n && used.size < arr.length) { const k = Math.floor(rnd() * arr.length); if (!used.has(k)) { used.add(k); out.push(arr[k]); } } return out; };
      const cat = stashUi.catalog.filter(it => !/ \(.*\)$/.test(it.name) || it.stack);
      const size = (w, h) => cat.filter(it => it.w === w && it.h === h);
      const chosen = [
        ...pickFrom(size(1, 1).filter(it => !it.stack), 14), ...pickFrom(size(1, 2), 4), ...pickFrom(size(2, 1), 3),
        ...pickFrom(size(2, 2), 2), ...pickFrom(size(3, 2).concat(size(2, 3)), 2), ...pickFrom(size(1, 1).filter(it => it.stack), 4),
      ];
      const roubles = stashUi.byId.get('5449016a4bdc2d6f028b456f');
      if (roubles) chosen.push(roubles);
      const cols = 10, rows = 14;
      const used = Array.from({ length: rows }, () => new Array(cols).fill(false));
      const placed = [];
      for (const [n, it] of chosen.entries()) {
        const rot = it.w !== it.h && n % 7 === 3; // a few lying on their side
        const w = rot ? it.h : it.w, h = rot ? it.w : it.h;
        let spot = null;
        for (let j = 0; j + h <= rows && !spot; j++) for (let i = 0; i + w <= cols && !spot; i++) {
          if (rnd() < 0.25) continue; // leave some gaps
          let free = true;
          for (let y = j; y < j + h && free; y++) for (let x = i; x < i + w; x++) if (used[y][x]) { free = false; break; }
          if (free) spot = [i, j];
        }
        if (!spot) continue;
        for (let y = spot[1]; y < spot[1] + h; y++) for (let x = spot[0]; x < spot[0] + w; x++) used[y][x] = true;
        const count = it.stack ? (it.id === '5449016a4bdc2d6f028b456f' ? 48210 : 20 + Math.floor(rnd() * 40)) : 1;
        placed.push({ id: it.id, name: it.name, shortName: it.shortName, i: spot[0], j: spot[1], w, h, rot, count });
      }
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d');
      x.fillStyle = '#0a0b0c'; x.fillRect(0, 0, W, H);
      // Some other game UI on the left: gear slots and text, which isn't the stash.
      x.strokeStyle = '#3a3d3f';
      for (let k = 0; k < 9; k++) { x.strokeRect(60 + (k % 3) * cell * 2.3, 120 + Math.floor(k / 3) * cell * 2.1, cell * 2, cell * 1.6); }
      x.fillStyle = '#9a9a9a'; x.font = `${Math.round(cell * 0.25)}px Arial`; x.fillText('EQUIPMENT', 60, 90);
      const sx = Math.round(W * 0.52), sy = Math.round(H * 0.12);
      // Empty cells: dark with a faint texture; grid lines a little lighter.
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        x.fillStyle = '#121416'; x.fillRect(sx + i * cell, sy + j * cell, cell, cell);
        for (let k = 0; k < 30; k++) { x.fillStyle = `rgba(255,255,255,${0.01 + rnd() * 0.02})`; x.fillRect(sx + i * cell + rnd() * cell, sy + j * cell + rnd() * cell, 2, 2); }
      }
      x.fillStyle = '#2c2f31';
      for (let i = 0; i <= cols; i++) x.fillRect(sx + i * cell, sy, 1, rows * cell + 1);
      for (let j = 0; j <= rows; j++) x.fillRect(sx, sy + j * cell, cols * cell + 1, 1);
      const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
      for (const p of placed) {
        let im;
        try { im = await load(`/api/stash/icon?id=${p.id}`); } catch { p.skip = true; continue; }
        const px = sx + p.i * cell, py = sy + p.j * cell, pw = p.w * cell, ph = p.h * cell;
        x.save();
        if (p.rot) { x.translate(px + pw, py); x.rotate(Math.PI / 2); x.drawImage(im, 0, 0, ph, pw); }
        else x.drawImage(im, px, py, pw, ph);
        x.restore();
        x.strokeStyle = '#5c5f61'; x.lineWidth = 1; x.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
        if (p.rot) { // the game keeps the name upright on an item lying on its side
          x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(px + 2, py + 2, pw - 4, cell * 0.22);
          x.fillStyle = '#d0d0d0'; x.font = `${Math.round(cell * 0.18)}px Arial`; x.textAlign = 'right'; x.textBaseline = 'top';
          x.fillText(p.shortName, px + pw - 4, py + 3); x.textAlign = 'left';
        }
        if (p.count > 1) {
          x.fillStyle = '#e0e0e0'; x.font = `${Math.round(cell * 0.18)}px Arial`; x.textAlign = 'right'; x.textBaseline = 'bottom';
          x.fillText(String(p.count), px + pw - 4, py + ph - 3); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
        }
      }
      for (let k = placed.length - 1; k >= 0; k--) if (placed[k].skip) placed.splice(k, 1);
      const img = await load(c.toDataURL('image/jpeg', 0.9));
      // ---- read it
      stashUi.rows = []; stashUi.pictures = []; stashUi.strips = []; window.__stashDebug = true;
      const tRead = performance.now();
      await readStashPictures([img]);
      while (stashUi.busy) await new Promise(r => setTimeout(r, 200));
      const readMs = performance.now() - tRead;
      const got = stashUi.rows.map(r => ({ i: r.rect.i, j: r.rect.j, w: r.rect.w, h: r.rect.h, id: r.id, sure: r.sure, read: r.read, count: r.count, debug: r.debug, why: r.why, total: r.price?.total || 0 }));
      const gx = stashUi.pictures[0]?.grid.gx;
      const strips = (stashUi.strips || []).slice(0, 8);
      return { strips, placed, got, readMs, gridSize: gx ? gx.size : null, gridCols: gx ? gx.lines.length - 1 : 0, total: stashUi.total, status: $('#stash-status').textContent };
    }, cell, W, H, seed);
    const { placed, got } = res;
    let right = 0, rightSure = 0, wrongSure = 0, wrong = 0, countsRight = 0, counts = 0;
    const lines = [];
    for (const p of placed) {
      const g = got.find(q => q.i === p.i && q.j === p.j);
      if (!g) { lines.push(`  MISSED ${p.shortName} (${p.w}x${p.h} at ${p.i},${p.j})`); continue; }
      if (g.w !== p.w || g.h !== p.h) lines.push(`  SIZE ${p.shortName}: found ${g.w}x${g.h}, is ${p.w}x${p.h}`);
      const ok = g.id === p.id;
      if (ok) { right++; if (g.sure) rightSure++; } else { wrong++; if (g.sure) wrongSure++; }
      if (p.count > 1) { counts++; if (g.count === p.count) countsRight++; else lines.push(`  COUNT ${p.shortName}: read ${g.count}, is ${p.count}`); }
      const truth = g.debug?.ranks?.[p.id];
      const dbg = g.debug ? { d: g.debug.d, sim: g.debug.sim, iconRank: g.debug.iconRank, iconMargin: g.debug.iconMargin, rightItemRank: truth ? truth[0] : 'over 400', rightItemD: truth ? truth[1] : null } : null;
      if (!ok || !g.sure) lines.push(`  ${ok ? 'right, unsure' : g.sure ? 'WRONG, sure' : 'wrong, flagged'}: ${p.shortName}${p.rot ? ' (on its side)' : ''} read "${g.read}" ${JSON.stringify(dbg)} ${g.why}`);
    }
    const extra = got.filter(g => !placed.some(p => p.i === g.i && p.j === g.j)).length;
    console.log(`Stash ${W}x${H}, cell ${cell}px: grid found ${res.gridSize?.toFixed(2)}px x ${res.gridCols} columns; ${placed.length} items placed, ${got.length} found (${extra} not real items)`);
    console.log(`  identified right: ${right}/${placed.length} (${rightSure} of them marked sure); wrong: ${wrong} (${wrongSure} wrongly marked sure); stack counts right: ${countsRight}/${counts}; read in ${(res.readMs / 1000).toFixed(1)}s (${((Date.now() - t0) / 1000).toFixed(1)}s with drawing)`);
    console.log(`  total ₽${res.total}; status: ${res.status}`);
    console.log(lines.slice(0, 25).join('\n'));
    if (seed === 1) res.strips.forEach((u, k) => console.log(`STRIP_${k} ${u.split(',')[1]}`));
    console.log(`  names read: ${got.slice(0, 12).map(g => JSON.stringify(g.read)).join(' ')}`);
    if (right < placed.length * 0.6 || wrongSure > Math.max(1, placed.length * 0.1)) failed = true;
  }
  // The list can be fixed by hand: pick another item and the total follows.
  const fixed = await page.evaluate(async () => {
    const r = stashUi.rows[0];
    const before = stashUi.total;
    const input = document.querySelector(`#stash-table tr[data-key="${r.key}"] .stash-name`);
    input.value = 'LEDX Skin Transilluminator';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(res => setTimeout(res, 1500));
    return { before, after: stashUi.total, id: stashUi.rows[0].id };
  });
  console.log(`Fixing a row by hand: total ₽${fixed.before} -> ₽${fixed.after}, item ${fixed.id}`);
  if (fixed.id !== '5c0530ee86f774697952d952') errors.push('fixing a row by hand did not take');
  const shot = await page.$('#stash-panel');
  console.log('STASH_PANEL_JPG ' + await shot.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (failed || errors.length) { console.log('FAIL stash reading'); process.exit(1); }
  console.log('ok   stash reading works in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
