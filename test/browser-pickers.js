'use strict';
// Clicks the real floor buttons with the mouse, as a player does, on the maps with floor pickers, in both
// map styles and at several window sizes (the user, Dec 23: Icebreaker's floor picker didn't change the deck).
// For every button: nothing covers it, a click marks it as picked, and the map then shows that floor
// (the drawn floor on screen changes, or its picture loads). On Icebreaker every deck is clicked in turn.
// Usage: node test/browser-pickers.js http://localhost:7399 /path/to/chrome
// PICKER_SHOTS=1 prints a small picture of the map after each Icebreaker click (PICKSHOT lines).
const puppeteer = require('puppeteer-core');

const MAPS = (process.env.PICKER_MAPS || 'icebreaker,the-lab,reserve,streets-of-tarkov,interchange,customs').split(',');
// Window sizes: a laptop, a 1080p monitor, a small window, a portrait second monitor and half a screen at 150% scaling.
const SIZES = (process.env.PICKER_SIZES || '1600x1000,1920x1080,1280x720,1080x1900,960x1000@1.5').split(',').map(t => { const [wh, s] = t.split('@'); const [w, h] = wh.split('x').map(Number); return [w, h, Number(s) || 1]; });
const STYLES = (process.env.PICKER_STYLES || 'svg,plain,tile').split(',');

(async () => {
  const [base, chrome] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const errors = [];
  const page = await browser.newPage();
  page.on('pageerror', e => errors.push(`page error: ${e.message}`));
  const ready = () => page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  const open = async (map, style) => {
    await page.select('#map-select', map);
    await new Promise(r => setTimeout(r, 1200));
    if (!(await page.$eval('#style-field', e => e.hidden))) await page.select('#map-style', style);
    await page.waitForFunction(() => mapView.buildings && (mapView.svgInner || mapView.drawnOnly || mapView.map), { timeout: 30000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 2000));
    // On Icebreaker every layer goes on, so the test also sees that only the picked deck's marks show.
    if (map === 'icebreaker') {
      await page.evaluate(() => { for (const k of LAYER_KEYS) { const el = document.getElementById(`layer-${k}`); if (el && !el.checked) { el.checked = true; el.dispatchEvent(new Event('change')); } } });
      await new Promise(r => setTimeout(r, 4000));
    }
  };
  // What the map shows: the picked floors, and a fingerprint of what is drawn on screen.
  const shown = () => page.evaluate(() => {
    const panes = ['tf-drawn', 'tf-drawn-top', 'tf-hand'].map(n => mapView.map?.getPane(n));
    const svgOn = mapView.svgInner ? [...mapView.svgInner.querySelectorAll('g[id]')].filter(g => !g.classList.contains('tf-hidden-layer')).map(g => g.id).join(',') : '';
    const tiles = (mapView.floorTiles || []).map(l => l._url).join(',');
    const paths = panes.map(p => p ? [...p.querySelectorAll('path')].map(e => e.getAttribute('d')).join('|') : '').join('#');
    const svgShapes = (mapView.svgEls || []).filter(e => !e.el.classList.contains('tf-hidden-layer')).length;
    const rooms = [...(mapView.map?.getPane('tf-rooms')?.querySelectorAll('*') || [])].map(e => e.textContent).join('|');
    let h = 0; for (const ch of paths + svgOn + tiles + svgShapes + rooms + (mapView.veils || []).length) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return { sel: Object.fromEntries(mapView.floorSel), drawn: (typeof drawnFloorsShown === 'function' ? drawnFloorsShown() : []).map(s => s.name), print: h };
  });

  let fresh = true;
  for (const [w, h, scale] of SIZES) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: scale });
    for (const style of STYLES) {
      // A fresh profile first, then one with settings saved by an older version.
      await page.goto(base, { waitUntil: 'domcontentloaded' });
      if (fresh) { await page.evaluate(() => localStorage.clear()); fresh = false; }
      else await page.evaluate(() => { localStorage.setItem('tf-map', 'icebreaker'); localStorage.setItem('tf-map-style', 'svg'); localStorage.setItem('tf-tab', 'map'); });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await ready();
      await page.evaluate(() => document.querySelector('[data-tab="map"]')?.click());
      for (const map of MAPS) {
        await open(map, style);
        // Every picker on screen: the corner one, and those beside buildings in view.
        const pickers = await page.evaluate(() => mapView.buildings.map(b => ({ key: b.key, whole: !!b.whole, order: b.order })));
        const tried = map === 'icebreaker' ? pickers : pickers.filter(p => p.whole).concat(pickers.filter(p => !p.whole).slice(0, 3));
        for (const p of tried) {
          if (!p.whole) {
            // Bring the building into view so its picker is on screen.
            await page.evaluate(key => { const b = mapView.buildings.find(x => x.key === key); mapView.map.fitBounds(L.latLngBounds([b.box.z0, b.box.x0], [b.box.z1, b.box.x1]).pad(1.5), { animate: false }); placeFloorPickers(); }, p.key);
            await new Promise(r => setTimeout(r, 600));
          }
          // Each floor in turn, then back to the first, so a picker that only works once is caught.
          const order = [...p.order.slice(1), p.order[0]];
          for (const fl of order) {
            const before = await shown();
            const where = await page.evaluate((key, fl) => {
              const btn = [...document.querySelectorAll('button[data-bld]')].find(b => b.dataset.bld === key && Number(b.dataset.fl) === fl);
              if (!btn) return { missing: true };
              const r = btn.getBoundingClientRect();
              const x = r.x + r.width / 2, y = r.y + r.height / 2;
              const top = document.elementFromPoint(x, y);
              return { x, y, inView: x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight, covered: !top || !(top === btn || btn.contains(top)), by: top ? `${top.tagName}.${top.className}` : 'nothing', label: btn.textContent };
            }, p.key, fl);
            const tag = `${map} ${style} ${w}x${h} picker "${p.key}" floor ${fl}`;
            if (where.missing) { errors.push(`${tag}: no button`); continue; }
            if (!where.inView) { errors.push(`${tag} (${where.label}): button off screen`); continue; }
            if (where.covered) { errors.push(`${tag} (${where.label}): button covered by ${where.by}`); continue; }
            await page.mouse.click(where.x, where.y);
            await new Promise(r => setTimeout(r, 700));
            const after = await shown();
            const on = await page.evaluate((key, fl) => [...document.querySelectorAll('button[data-bld].on')].some(b => b.dataset.bld === key && Number(b.dataset.fl) === fl), p.key, fl);
            if (after.sel[p.key] !== fl) errors.push(`${tag} (${where.label}): click didn't pick it (picked ${after.sel[p.key]})`);
            else if (!on) errors.push(`${tag} (${where.label}): picked but the button isn't marked`);
            else if (after.print === before.print && before.sel[p.key] !== fl) errors.push(`${tag} (${where.label}): picked but the map didn't change (shows ${after.drawn.join(', ')})`);
            // A map the app draws whole must show the drawing of the very floor that was picked.
            const want = await page.evaluate(fl => (mapView.drawnOnly ? (fl < 0 ? 'ground' : floorsOf(metaFor(app.viewMap))[fl]?.name) : null), fl);
            if (want && p.whole && !after.drawn.includes(want)) errors.push(`${tag} (${where.label}): picked ${want} but the map draws ${after.drawn.join(', ')}`);
            if (map === 'icebreaker') {
              const marks = await page.evaluate(() => { let full = 0, faded = 0; for (const { m } of mapView.placed) { const o = m.options.opacity ?? 1; if (o >= 1) full++; else if (o > 0) faded++; } return { full, faded, total: mapView.placed.length }; });
              if (marks.faded) errors.push(`${tag} (${where.label}): ${marks.faded} marks from other decks still show`);
              if (!marks.total) errors.push(`${tag}: no marks placed with every layer on`);
            }
            if (map === 'icebreaker') console.log(`ICEBREAKER ${style} ${w}x${h} ${where.label} -> sel ${after.sel[p.key]} drawn ${after.drawn.join(', ')} changed ${after.print !== before.print}`);
            if (map === 'icebreaker' && process.env.PICKER_SHOTS && w === 1600) {
              console.log(`PICKSHOT ${style}_${String(where.label).replace(/\W+/g, '_')} ${await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 45 })}`);
            }
          }
        }
      }
    }
  }
  await browser.close();
  if (errors.length) { console.error(`${errors.length} problem(s):\n` + [...new Set(errors)].slice(0, 80).join('\n')); process.exit(1); }
  console.log('Floor pickers: every button clicked and switched the floor.');
})().catch(e => { console.error(e); process.exit(1); });
