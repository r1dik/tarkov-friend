'use strict';
// Runs in CI with real Chrome and live tarkov.dev data: draws in-raid inventory screens out of
// tarkov.dev's real item pictures (backpack, rig pockets, pockets and a body or crate being
// looted, each grid at its own offset, gear slots and text around them), then
//  - scans the whole screen and checks every item found against what was drawn, and
//  - checks single items the way the hotkey does: a box around the mouse, with and without the
//    name tooltip, and reports how long each took.
// The pictures are made up: they show the reader works the way it should, not that it matches
// the game pixel for pixel (lighting, frames, the tooltip's place and font can differ).
// Usage: node test/browser-loot.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Estimating resolution|Failed to load resource|Total count=|Bottom=|Really=|Image too small to scale|Line cannot be recognized/.test(m.text())) errors.push(m.text()); });
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks && app.tasks.length > 100, { timeout: 90000 });
  const tWarm = Date.now();
  await page.evaluate(async () => { showTab('loot'); await warmLoot(); });
  console.log(`Loot checker ready (item pictures for every size) in ${((Date.now() - tWarm) / 1000).toFixed(1)}s, first time only`);

  let failed = false;
  for (const [cell, W, H, seed] of [[63, 1920, 1080, 11], [84, 2560, 1440, 12], [63, 1920, 1080, 13], [126, 3840, 2160, 14]]) {
    const res = await page.evaluate(async (cell, W, H, seed) => {
      let s = seed * 7919;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const cat = stashUi.catalog.filter(it => !/ \(.*\)$/.test(it.name) || it.stack);
      const size = (w, h) => cat.filter(it => it.w === w && it.h === h);
      const pick = arr => arr[Math.floor(rnd() * arr.length)];
      const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d');
      x.fillStyle = '#0b0c0d'; x.fillRect(0, 0, W, H);
      // Gear slots and labels: framed boxes that aren't a grid.
      x.strokeStyle = '#3a3d3f'; x.fillStyle = '#9a9a9a'; x.font = `${Math.round(cell * 0.22)}px Arial`;
      const slots = [['HEADWEAR', 2, 2], ['EARPIECE', 2, 2], ['FACE COVER', 2, 2], ['BODY ARMOR', 3, 3], ['ON SLING', 5, 2], ['ON BACK', 5, 2], ['HOLSTER', 2, 2]];
      let gy = Math.round(cell * 1.2);
      for (const [name, w, h] of slots) {
        x.fillText(name, 40, gy - 6);
        x.strokeRect(40.5, gy + 0.5, w * cell * 0.95, h * cell * 0.75);
        gy += h * cell * 0.75 + cell * 0.55;
        if (gy > H - 2 * cell) break;
      }
      // Grids: [label, left, top, columns, rows]. Positions are not on one common grid.
      const gx0 = Math.round(W * 0.27), lootX = Math.round(W * 0.66);
      const grids = [
        ['POCKETS', gx0, Math.round(cell * 1.3), 1, 1], ['', gx0 + cell + 5, Math.round(cell * 1.3), 1, 1], ['', gx0 + 2 * cell + 10, Math.round(cell * 1.3), 1, 1], ['', gx0 + 3 * cell + 15, Math.round(cell * 1.3), 1, 1],
        ['TACTICAL RIG', gx0, Math.round(cell * 2.9), 1, 2], ['', gx0 + cell + 7, Math.round(cell * 2.9), 1, 2], ['', gx0 + 2 * cell + 14, Math.round(cell * 2.9), 1, 2], ['', gx0 + 3 * cell + 21, Math.round(cell * 2.9), 2, 2], ['', gx0 + 5 * cell + 28, Math.round(cell * 2.9), 2, 2],
        ['BACKPACK', gx0 + 3, Math.round(cell * 5.6), 5, 6],
        ['SCAV BODY: BACKPACK', lootX, Math.round(cell * 1.4), 6, 5], ['CRATE', lootX + 9, Math.round(cell * 7.4), 7, 4],
      ];
      const placed = [];
      let n = 0;
      for (const [label, sx, sy, cols, rows] of grids) {
        if (sx + cols * cell >= W || sy + rows * cell >= H) continue;
        if (label) { x.fillStyle = '#b5b5b5'; x.font = `${Math.round(cell * 0.2)}px Arial`; x.fillText(label, sx, sy - 6); }
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
          x.fillStyle = '#121416'; x.fillRect(sx + i * cell, sy + j * cell, cell, cell);
          for (let k = 0; k < 25; k++) { x.fillStyle = `rgba(255,255,255,${0.01 + rnd() * 0.02})`; x.fillRect(sx + i * cell + rnd() * cell, sy + j * cell + rnd() * cell, 2, 2); }
        }
        x.fillStyle = '#2c2f31';
        for (let i = 0; i <= cols; i++) x.fillRect(sx + i * cell, sy, 1, rows * cell + 1);
        for (let j = 0; j <= rows; j++) x.fillRect(sx, sy + j * cell, cols * cell + 1, 1);
        // Fill each grid about half full.
        const used = Array.from({ length: rows }, () => new Array(cols).fill(false));
        const tries = Math.max(1, Math.round(cols * rows * 0.35));
        for (let t = 0; t < tries; t++) {
          const sizes = [[1, 1], [1, 1], [1, 1], [1, 2], [2, 1], [2, 2], [1, 3], [3, 2], [1, 1]];
          const [w0, h0] = pick(sizes);
          const rot = w0 !== h0 && rnd() < 0.25;
          const w = rot ? h0 : w0, h = rot ? w0 : h0;
          if (w > cols || h > rows) continue;
          const stackable = w0 === 1 && h0 === 1 && rnd() < 0.2;
          const list = size(w0, h0).filter(it => !!it.stack === stackable);
          if (!list.length) continue;
          const it = pick(list);
          let spot = null;
          for (let k = 0; k < 20 && !spot; k++) {
            const i = Math.floor(rnd() * (cols - w + 1)), j = Math.floor(rnd() * (rows - h + 1));
            let free = true;
            for (let y = j; y < j + h && free; y++) for (let xx = i; xx < i + w; xx++) if (used[y][xx]) { free = false; break; }
            if (free) spot = [i, j];
          }
          if (!spot) continue;
          for (let y = spot[1]; y < spot[1] + h; y++) for (let xx = spot[0]; xx < spot[0] + w; xx++) used[y][xx] = true;
          placed.push({ id: it.id, name: it.name, shortName: it.shortName, x: sx + spot[0] * cell, y: sy + spot[1] * cell, w, h, rot, count: it.stack ? 10 + Math.floor(rnd() * 50) : 1, grid: label || 'rig/pocket', n: n++ });
        }
      }
      for (const p of placed) {
        let im;
        try { im = await load(`/api/stash/icon?id=${p.id}`); } catch { p.skip = true; continue; }
        const pw = p.w * cell, ph = p.h * cell;
        x.save();
        if (p.rot) { x.translate(p.x + pw, p.y); x.rotate(Math.PI / 2); x.drawImage(im, 0, 0, ph, pw); } else x.drawImage(im, p.x, p.y, pw, ph);
        x.restore();
        x.strokeStyle = '#5c5f61'; x.lineWidth = 1; x.strokeRect(p.x + 0.5, p.y + 0.5, pw - 1, ph - 1);
        if (p.rot) {
          x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(p.x + 2, p.y + 2, pw - 4, cell * 0.22);
          x.fillStyle = '#d0d0d0'; x.font = `${Math.round(cell * 0.18)}px Arial`; x.textAlign = 'right'; x.textBaseline = 'top';
          x.fillText(p.shortName, p.x + pw - 4, p.y + 3); x.textAlign = 'left';
        }
        if (p.count > 1) {
          x.fillStyle = '#e0e0e0'; x.font = `${Math.round(cell * 0.18)}px Arial`; x.textAlign = 'right'; x.textBaseline = 'bottom';
          x.fillText(String(p.count), p.x + pw - 4, p.y + ph - 3); x.textAlign = 'left'; x.textBaseline = 'alphabetic';
        }
      }
      for (let k = placed.length - 1; k >= 0; k--) if (placed[k].skip) placed.splice(k, 1);
      const scene = await load(c.toDataURL('image/jpeg', 0.9));

      // ---- whole screen
      const t0 = performance.now();
      await lootScan(scene, { size: `${W}x${H}` });
      const scanMs = performance.now() - t0;
      const S = lootUi.scan;
      const scan = { found: S.rows.length, grids: S.grids, ms: scanMs, findMs: S.findMs, right: 0, rightSure: 0, wrongSure: 0, missed: [], wrong: [], extra: 0, ranking: S.rows.slice(0, 5).map(r => `${r.price?.shortName} ${r.price?.perSlot}`) };
      for (const p of placed) {
        const g = S.rows.find(r => Math.abs(r.f.x - p.x) < cell / 3 && Math.abs(r.f.y - p.y) < cell / 3);
        if (!g) {
          const dr = S.dropped.find(r => Math.abs(r.f.x - p.x) < cell / 3 && Math.abs(r.f.y - p.y) < cell / 3);
          const near = S.boxes.filter(b => b.x < p.x + p.w * cell && b.x + b.w * cell > p.x && b.y < p.y + p.h * cell && b.y + b.h * cell > p.y).map(b => `${b.w}x${b.h}@${b.x},${b.y}`);
          const why = dr ? `box ${dr.f.w}x${dr.f.h} found, best match ${stashUi.byId.get(dr.id)?.shortName} too far off (${dr.d.toFixed(3)})` : `no box of its own at ${p.x},${p.y}; boxes over it: ${near.join(' ') || 'none'}`;
          scan.missed.push(`${p.shortName} ${p.w}x${p.h}${p.rot ? ' turned' : ''} in ${p.grid}: ${why}`);
          continue;
        }
        if (g.id === p.id) { scan.right++; if (g.sure) scan.rightSure++; } else { if (g.sure) scan.wrongSure++; scan.wrong.push(`${p.shortName} read as ${stashUi.byId.get(g.id)?.shortName}${g.sure ? ' (SURE)' : ''}`); }
      }
      scan.extra = S.rows.filter(r => !placed.some(p => Math.abs(r.f.x - p.x) < cell / 3 && Math.abs(r.f.y - p.y) < cell / 3)).length;

      // ---- single items under the mouse, the way the check hotkey sees them
      // The check hotkey takes the whole monitor the pointer is on, with the game's name tooltip
      // drawn next to the pointer when the pointer has rested on an item.
      const withPointer = (cx, cy, withTip, p) => {
        const k = document.createElement('canvas');
        k.width = W; k.height = H;
        const kx = k.getContext('2d');
        kx.drawImage(c, 0, 0);
        if (withTip === 'below') {
          kx.font = `${Math.round(cell * 0.21)}px Arial`;
          const tw = kx.measureText(p.name).width + 16, th = Math.round(cell * 0.36);
          const tx = cx + 14, ty = cy + 18;
          kx.fillStyle = 'rgba(16,17,18,.95)'; kx.fillRect(tx, ty, tw, th);
          kx.strokeStyle = '#4a4d50'; kx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
          kx.fillStyle = '#d8d8d8'; kx.textBaseline = 'middle'; kx.fillText(p.name, tx + 8, ty + th / 2);
        } else if (withTip) {
          // The way the game draws it (the user's 4K screenshot, Dec 18): black box with a thin grey
          // frame, its bottom left corner at the pointer, so it covers the item's short name.
          kx.font = `${Math.round(cell * 0.22)}px Arial`;
          const tw = kx.measureText(p.name).width + Math.round(cell * 0.56), th = Math.round(cell * 0.62);
          const tx = cx + 4, ty = cy - th - 2;
          kx.fillStyle = '#000'; kx.fillRect(tx, ty, tw, th);
          kx.strokeStyle = 'rgb(82,89,90)'; kx.lineWidth = Math.max(1, Math.round(cell / 126)); kx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
          kx.fillStyle = '#c8c8c8'; kx.textBaseline = 'middle'; kx.fillText(p.name, tx + Math.round(cell * 0.28), ty + th / 2);
        }
        // The box the helper grabs around the pointer: 6 cells left, 12 right, 5 up and down.
        const bx0 = Math.max(0, Math.floor(cx - 6 * cell)), bx1 = Math.min(W, Math.floor(cx + 12 * cell));
        const by0 = Math.max(0, Math.floor(cy - 5 * cell)), by1 = Math.min(H, Math.floor(cy + 5 * cell));
        const box = document.createElement('canvas');
        box.width = bx1 - bx0; box.height = by1 - by0;
        box.getContext('2d').drawImage(k, -bx0, -by0);
        return { url: box.toDataURL('image/jpeg', 0.9), cursor: { x: cx - bx0, y: cy - by0 } };
      };
      const hover = { tries: 0, right: 0, rightSure: 0, wrongSure: 0, none: 0, ms: [], notes: [] };
      for (const [k, p] of placed.filter((_, i) => i % 2 === 0).slice(0, 14).entries()) {
        const withTip = k % 4 === 0 ? 'game' : k % 4 === 2 ? 'below' : false;
        const cx = Math.round(p.x + p.w * cell * (0.3 + 0.4 * rnd())), cy = Math.round(p.y + p.h * cell * (0.3 + 0.4 * rnd()));
        const { url, cursor } = withPointer(cx, cy, withTip, p);
        const img = await load(url);
        const t1 = performance.now();
        await lootCheck(img, { cursor, screenSize: `${W}x${H}` });
        hover.ms.push(Math.round(performance.now() - t1));
        if (hover.tries < 3) hover.notes.push(`time ${JSON.stringify(lootUi.last.timing)}`);
        hover.tries++;
        const L = lootUi.last;
        if (L.none) { hover.none++; hover.notes.push(`none: ${p.shortName}${withTip ? ' (tooltip)' : ''} ${L.why}`); continue; }
        if (L.result.id === p.id) { hover.right++; if (L.sure) hover.rightSure++; else hover.notes.push(`right, unsure: ${p.shortName}${withTip ? ' (tooltip)' : ''} ${L.why}`); }
        else { if (L.sure) hover.wrongSure++; hover.notes.push(`${L.sure ? 'WRONG, sure' : 'wrong, flagged'}: ${p.shortName}${withTip ? ' (tooltip)' : ''} read as ${L.result.shortName} ${L.why}`); }
      }
      const shot = seed !== 12 ? c.toDataURL('image/jpeg', 0.9).split(',')[1] : null;
      return { placed: placed.length, scan, hover, shot };
    }, cell, W, H, seed);
    const { scan, hover } = res;
    console.log(`In-raid screen ${W}x${H} (cell ${cell}px): ${res.placed} items drawn in ${scan.grids} grids found`);
    console.log(`  SCAN: found ${scan.found} (${scan.extra} not real items), identified right ${scan.right}/${res.placed} (${scan.rightSure} marked sure), wrongly sure ${scan.wrongSure}; ${(scan.ms / 1000).toFixed(2)}s total, finding items ${(scan.findMs / 1000).toFixed(2)}s`);
    if (scan.missed.length) console.log(`    missed: ${scan.missed.join('; ')}`);
    if (scan.wrong.length) console.log(`    wrong: ${scan.wrong.join('; ')}`);
    console.log(`    top by price per slot: ${scan.ranking.join(', ')}`);
    const sorted = [...hover.ms].sort((p, q) => p - q);
    console.log(`  CHECK under mouse: right ${hover.right}/${hover.tries} (${hover.rightSure} sure), wrongly sure ${hover.wrongSure}, nothing found ${hover.none}; time median ${sorted[sorted.length >> 1]} ms, slowest ${sorted[sorted.length - 1]} ms`);
    for (const n of hover.notes.slice(0, 10)) console.log(`    ${n}`);
    if (res.shot) console.log(`LOOT_SCENE_JPG ${res.shot}`);
    if (scan.right < res.placed * 0.6 || scan.wrongSure > Math.max(1, res.placed * 0.1) || hover.right < hover.tries * 0.6 || hover.wrongSure > 1) failed = true;
  }
  // ---- a real game screenshot (the user's, 4K, Dec 18): Paracord in a special slot, with the game's
  // tooltip over its short name. It used to read as Army cap with a price.
  const fx = 'data:image/png;base64,' + require('fs').readFileSync(require('path').join(__dirname, 'fixtures', 'loot-tooltip-4k.png')).toString('base64');
  const real = await page.evaluate(async src => {
    const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
    const out = [];
    // The crop starts at 1850,560 of the 3840x2160 screen; pointers on the item near the tooltip and mid item.
    for (const cursor of [{ x: 290, y: 160 }, { x: 250, y: 180 }, { x: 285, y: 170 }]) {
      await lootCheck(img, { cursor, screenSize: '3840x2160' });
      const L = lootUi.last;
      out.push({ cursor, name: L.none ? null : L.result.name, sure: !!L.sure, why: L.why, ms: Math.round(L.ms), timing: L.timing });
    }
    return out;
  }, fx);
  for (const r of real) {
    const ok = r.name === 'Paracord' && r.sure;
    console.log(`  REAL 4K screenshot, pointer ${r.cursor.x},${r.cursor.y}: ${r.name || 'nothing'}${r.sure ? ' (sure)' : ' (unsure)'} in ${r.ms} ms ${JSON.stringify(r.timing)}${ok ? '' : ` FAIL ${r.why || ''}`}`);
    if (!ok) failed = true;
  }

  // ---- who pays the most, on the season character (its flea shut) and on PvP, checked against the item list itself
  const WANT = ['Physical Bitcoin', 'LEDX Skin Transilluminator', 'Graphics card', 'Paracord', '6B43 Zabralo-Sh body armor (EMR)', 'Kalashnikov AK-74N 5.45x39 assault rifle', '5.45x39mm BP gs'];
  const post = (p, b) => fetch(base + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
  const was = (await fetch(`${base}/api/settings`).then(r => r.json())).profiles;
  for (const mode of ['pvp-season', 'regular']) {
    await post('/api/settings', { profiles: { [mode]: { playerLevel: 30 } } });
    await page.evaluate(m => switchMode(m), mode);
    const out = await page.evaluate(async (names, mode) => {
      const items = names.map(n => stashUi.catalog.find(it => it.name === n)).filter(Boolean);
      const jaeger = stashUi.catalog.find(it => it.name === 'Crackers') || null;
      if (jaeger) items.push(jaeger);
      const picks = items.map(it => ({ id: it.id, count: it.stack ? 60 : 1 }));
      const res = await api('/api/loot/value', { method: 'POST', body: JSON.stringify({ mode, items: picks }) });
      lootUi.scan = { rows: res.results.map((price, k) => ({ id: picks[k].id, sure: true, count: picks[k].count, price, crop: `/api/stash/icon?id=${picks[k].id}` })).sort((p, q) => q.price.perSlot - p.price.perSlot), mode: res.mode, pricesFrom: res.pricesFrom, flea: res.flea, error: res.error };
      renderLootScan();
      lootUi.last = { at: Date.now(), crop: `/api/stash/icon?id=${picks[1].id}`, result: res.results[1], sure: true, why: 'Named from the tooltip.', alternatives: [], ms: 700, mode: res.mode, pricesFrom: res.pricesFrom, flea: res.flea };
      renderLootLast();
      const shown = [...document.querySelectorAll('#loot-scan tbody tr')].map(tr => ({ name: tr.children[1].textContent.trim(), buyer: tr.querySelector('.buyer').textContent.trim(), notes: [...tr.children[3].querySelectorAll('.small')].map(e => e.textContent) }));
      const raw = {};
      for (const it of items) raw[it.id] = (await api(`/api/flea/search?mode=${mode}&q=${encodeURIComponent(it.name)}`)).results.find(r => r.item.id === it.id)?.item;
      return { shown, results: res.results, raw, note: document.querySelector('#loot-scan .price-note')?.textContent || '', shut: !!res.flea?.shut };
    }, WANT, mode);
    console.log(`  BUYERS ${mode}${out.shut ? ' (flea shut)' : ''}: ${out.note}`);
    for (const r of out.shown) console.log(`    ${r.name}: ${r.buyer}${r.notes.length ? ` [${r.notes.join(' | ')}]` : ''}`);
    for (const r of out.results) {
      const top = Math.max(0, ...(out.raw[r.id]?.traderSell || []).map(o => o.priceRUB)), best = Math.max(top, r.sellTo === 'flea' ? r.each : 0);
      const ok = r.each === best || (r.later && r.later.each === best) || (r.sellTo === 'flea' && r.each >= top);
      if (!ok) { console.log(`FAIL ${r.name}: shows ${r.sellTo} ${r.trader || ''} at ${r.each}, but the most a trader pays is ${top}`); failed = true; }
      if (r.sellTo === 'trader' && !out.raw[r.id].traderSell.some(o => o.trader === r.trader && Math.round(o.priceRUB) === r.each)) { console.log(`FAIL ${r.name}: ${r.trader} doesn't pay ${r.each}`); failed = true; }
      if (out.shut && r.sellTo === 'flea') { console.log(`FAIL ${r.name}: sold on a flea that is shut`); failed = true; }
    }
    if (out.shown.length < 6 || out.shown.some(r => !/₽[\d,]+$|^Nobody/.test(r.buyer))) { console.log('FAIL not every row shows who pays the most'); failed = true; }
    await page.waitForFunction(() => [...document.querySelectorAll('#tab-loot img')].every(i => i.complete), { timeout: 20000 }).catch(() => {});
    for (const [name, w] of [['desk', 1600], ['phone', 390]]) {
      await page.setViewport({ width: w, height: 1000 });
      for (const part of ['last', 'scan']) console.log(`LOOT_BUYERS_${mode}_${name}_${part} ` + await (await page.evaluateHandle(p => document.querySelector(`#loot-${p}`).closest('.loot-panel'), part)).screenshot({ encoding: 'base64', type: 'jpeg', quality: 75 }));
    }
    await page.setViewport({ width: 1600, height: 1000 });
  }
  await post('/api/settings', { profiles: was });

  const panel = await page.$('#tab-loot');
  console.log('LOOT_PANEL_JPG ' + await panel.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60 }));
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (failed || errors.length) { console.log('FAIL loot checker'); process.exit(1); }
  console.log('ok   loot checker works in Chrome');
})().catch(e => { console.error(e); process.exit(1); });
