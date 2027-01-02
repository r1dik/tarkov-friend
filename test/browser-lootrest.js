'use strict';
// Runs in CI with real Chrome and tarkov.dev's own item pictures: the loot check that runs by itself when the mouse
// rests. Each item is checked as the app does it, first before the game has put up its name box, then with it, then
// as if it never came; and with the app's own price note for another item still on the screen beside it (the user,
// Dec 28: at 0.4 s it mistook a lot of items, at 1 s it was fine). Never may a wrong item come out as sure.
// OLD=1 only reports, for running it against an older version.
// Usage: node test/browser-lootrest.js http://localhost:7399 /path/to/chrome
const puppeteer = require('puppeteer-core');
const old = !!process.env.OLD;

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.tasks && app.tasks.length > 100, { timeout: 90000 });
  await page.evaluate(async () => { showTab('loot'); await warmLoot(); });
  let failed = false;
  const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed = true; };
  for (const [cell, W, H, seed] of [[126, 3840, 2160, 21], [84, 2560, 1440, 22]]) {
    const res = await page.evaluate(async (cell, W, H, seed) => {
      let s = seed * 7919;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      const pick = arr => arr[Math.floor(rnd() * arr.length)];
      const load = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
      // Items by themselves in name, so the picture can't mean a twin of theirs.
      const names = new Map();
      for (const it of stashUi.catalog) names.set(it.name, (names.get(it.name) || 0) + 1);
      const pool = stashUi.catalog.filter(it => it.w === 1 && it.h === 1 && names.get(it.name) === 1 && !it.stack && it.name.length > 6);
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d');
      x.fillStyle = '#0b0c0d'; x.fillRect(0, 0, W, H);
      const gx = Math.round(W * 0.3), gy = Math.round(H * 0.25), cols = 7, rows = 5, placed = [];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const px = gx + i * cell, py = gy + j * cell;
        x.fillStyle = '#121416'; x.fillRect(px, py, cell, cell);
        x.strokeStyle = '#2c2f31'; x.strokeRect(px + 0.5, py + 0.5, cell, cell);
        if (rnd() < 0.25) continue;
        const it = pick(pool);
        let im;
        try { im = await load(`/api/stash/icon?id=${it.id}`); } catch { continue; }
        // In the game an item's picture is a little darker or brighter than tarkov.dev's, over its cell's own shade.
        x.filter = `brightness(${0.8 + rnd() * 0.35})`; x.drawImage(im, px, py, cell, cell); x.filter = 'none';
        x.strokeStyle = '#5c5f61'; x.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
        placed.push({ it, x: px, y: py });
      }
      // The picture the helper takes around the pointer, with what's on the screen at that moment.
      const shot = async (cx, cy, { box, note }) => {
        const k = document.createElement('canvas');
        k.width = W; k.height = H;
        const kx = k.getContext('2d');
        kx.drawImage(c, 0, 0);
        kx.textBaseline = 'middle';
        if (note) { // the app's price note, as Windows draws it: Segoe UI 11 pt, beside where the mouse was
          kx.fillStyle = 'rgb(20,22,24)'; kx.fillRect(note.x + 24, note.y + 24, 230, 52);
          kx.fillStyle = 'rgb(235,235,230)'; kx.font = '15px "Segoe UI", Arial'; kx.fillText(note.name, note.x + 34, note.y + 38); kx.fillText('Therapist: ₽21,000', note.x + 34, note.y + 58);
        }
        if (box) { // the game's name box, its bottom left corner at the pointer
          kx.font = `${Math.round(cell * 0.22)}px Arial`;
          const tw = kx.measureText(box).width + Math.round(cell * 0.56), th = Math.round(cell * 0.62), tx = cx + 4, ty = cy - th - 2;
          kx.fillStyle = '#000'; kx.fillRect(tx, ty, tw, th);
          kx.strokeStyle = 'rgb(82,89,90)'; kx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, th - 1);
          kx.fillStyle = '#c8c8c8'; kx.fillText(box, tx + Math.round(cell * 0.28), ty + th / 2);
        }
        const bx = Math.max(0, Math.floor(cx - 6 * cell)), by = Math.max(0, Math.floor(cy - 5 * cell));
        const b = document.createElement('canvas');
        b.width = Math.min(W, Math.floor(cx + 12 * cell)) - bx; b.height = Math.min(H, Math.floor(cy + 5 * cell)) - by;
        b.getContext('2d').drawImage(k, -bx, -by);
        return { img: await load(b.toDataURL('image/png')), cursor: { x: cx - bx, y: cy - by } };
      };
      const real = window.api, asked = [], popups = [];
      window.api = (p, o) => {
        if (p === '/api/loot/again') { asked.push(JSON.parse(o.body)); return Promise.resolve({ again: true }); }
        if (p === '/api/loot/value') popups.push(JSON.parse(o.body).popupAt);
        return real(p, o);
      };
      const kinds = { early: {}, named: {}, never: {}, note: {}, noteEarly: {} };
      for (const k of Object.values(kinds)) Object.assign(k, { tries: 0, again: 0, sure: 0, unsure: 0, wrongSure: 0, nothing: 0, notes: [], ms: [] });
      let rest = 0;
      for (const [n, p] of placed.entries()) {
        const cx = Math.round(p.x + cell * (0.3 + 0.4 * rnd())), cy = Math.round(p.y + cell * (0.35 + 0.4 * rnd()));
        const other = placed[(n + 3) % placed.length].it;
        // The note stands where the last check left it: one or two cells to the right, at about this height.
        const note = { x: cx + Math.round(cell * (0.4 + rnd())), y: cy - Math.round(cell * 0.2), name: other.name };
        rest++;
        for (const [kind, screen, more] of [['early', {}, true], ['named', { box: p.it.name }, true], ['never', {}, false], ['noteEarly', { note }, true], ['note', { note }, false]]) {
          const K = kinds[kind], { img, cursor } = await shot(cx, cy, screen);
          lootUi.last = null; asked.length = 0;
          const t = performance.now();
          await lootCheck(img, { source: 'hover', purpose: 'loot-check', cursor, screenCursor: { x: cx, y: cy }, screenSize: `${W}x${H}`, rest, look: 1, rested: 410, more });
          K.ms.push(performance.now() - t);
          K.tries++;
          if (asked.length) { K.again++; if (kind === 'named') K.notes.push(`${p.it.name}: looked again`); }
          const r = lootUi.last;
          if (!r) { if (!asked.length) K.nothing++; continue; }
          const right = r.result?.name === p.it.name;
          if (r.sure && right) K.sure++;
          else if (r.sure) { K.wrongSure++; K.notes.push(`${p.it.name} read as ${r.result.name}${r.result.name === other.name ? ' (the price note)' : ''}`); }
          else K.unsure++;
        }
      }
      window.api = real;
      for (const k of Object.values(kinds)) { k.ms.sort((a, b) => a - b); k.ms = Math.round(k.ms[k.ms.length >> 1]); }
      return { kinds, items: placed.length };
    }, cell, W, H, seed);
    console.log(`${W}x${H}, ${res.items} items`);
    const say = { early: 'before the name box', named: 'with the name box', never: 'the name box never comes', noteEarly: "before the name box, the app's price note beside it", note: "no name box, the app's price note beside it" };
    for (const [k, v] of Object.entries(res.kinds)) {
      console.log(`  ${say[k]}: ${v.tries} checks, looks again ${v.again}, sure and right ${v.sure}, unsure ${v.unsure}, SURE AND WRONG ${v.wrongSure}, nothing ${v.nothing}; ${v.ms} ms`);
      for (const n of v.notes.slice(0, 4)) console.log(`    ${n}`);
    }
    if (old) continue;
    const { early, named, never, note, noteEarly } = res.kinds;
    check(early.again === early.tries && noteEarly.again === noteEarly.tries, 'with no name box yet it looks again and says nothing');
    // One or two may stay unsure: names a letter apart.
    check(named.wrongSure === 0 && named.sure + named.unsure === named.tries && named.unsure <= 2, `with the name box items are right the first time (${named.sure} of ${named.tries}, ${named.unsure} unsure)`);
    check(never.wrongSure === 0 && note.wrongSure === 0, 'with no name box at all, no wrong item is sure');
  }
  await browser.close();
  if (errors.length) console.log(`Page errors: ${errors.join(' / ')}`);
  if (!old && (failed || errors.length)) { console.log('FAIL loot check at rest'); process.exit(1); }
  console.log('ok   loot check at rest');
})().catch(e => { console.error(e); process.exit(1); });
