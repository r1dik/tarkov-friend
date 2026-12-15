'use strict';
// Traces the floors tarkov.dev only has pictures for into flat shapes the app draws in its Drawing style
// (Bryan, Dec 15: floors should look drawn everywhere, not switch to pictures).
// Runs in CI with real Chrome and live tarkov.dev data. For every building floor that would show a picture
// in the Drawing style, it shows that floor's picture alone over a magenta background, takes screenshots,
// marks every 0.4 m cell the picture covers, cleans the mask and turns it into outlines (game metres).
// Usage: node tools/trace-floors.js http://localhost:7399 /path/to/chrome [out.json]
// Prints TRACED_GZ_B64 <gzip+base64 JSON> and MAP_TRACE_<n>_JPG <base64> pictures for a look.
const puppeteer = require('puppeteer-core');
const zlib = require('zlib');
const fs = require('fs');

const CELL = 0.4;          // metres per mask cell
const WIN = [90, 62];      // metres shown per screenshot (x, z), before overlap
const MIN_PART = 6;        // m², smaller specks are dropped
const MIN_HOLE = 3;        // m², smaller holes are filled

(async () => {
  const [base, chrome, out] = process.argv.slice(2);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('page error: ' + e.message));
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof app !== 'undefined' && app.maps.length, { timeout: 60000 });
  await page.addStyleTag({ content: `
    .tf-tracing { background: #f0f !important; }
    .tf-tracing .leaflet-pane, .tf-tracing .leaflet-control-container { visibility: hidden !important; }
    .tf-tracing .leaflet-tf-trace-pane, .tf-tracing .leaflet-tf-trace-pane * { visibility: visible !important; }
    .tf-tracing .leaflet-tile { opacity: 1 !important; transition: none !important; }` });
  const maps = await page.evaluate(() => app.maps.map(m => m.normalizedName).filter(n => { const meta = metaFor(n); return meta && meta.svgPath && meta.tilePath; }));
  console.log(`Maps with both styles: ${maps.join(', ')}`);
  const entries = [];
  for (const name of maps) {
    await page.select('#map-select', name);
    await page.select('#map-style', 'svg');
    await page.waitForFunction(() => mapView.svgEls, { timeout: 30000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1200));
    const found = await page.evaluate(() => {
      const meta = metaFor(app.viewMap), ls = floorsOf(meta), list = [];
      if (!mapView.svgInner) return { error: 'no drawing' };
      for (const b of mapView.buildings) {
        const was = mapView.floorSel.get(b.key);
        for (const f of b.order.filter(i => i >= 0)) {
          setBuildingFloor(b.key, f);
          if (!mapView.floorTiles.length) continue;
          const whole = b.whole || coversMap(b);
          const mb = rectOf(meta.bounds);
          const box = whole ? mb : { x0: b.box.x0 - 4, x1: b.box.x1 + 4, z0: b.box.z0 - 4, z1: b.box.z1 + 4 };
          list.push({ map: app.viewMap, key: b.key, names: b.names || [], floor: ls[f].name, fi: f, whole, box, tilePath: ls[f].tilePath, tileSize: meta.tileSize || 256, maxZoom: meta.maxZoom });
        }
        setBuildingFloor(b.key, was);
      }
      return { list };
    });
    if (found.error) { console.log(`${name}: ${found.error}`); continue; }
    console.log(`${name}: ${found.list.length} pictured floors: ${found.list.map(e => `${e.key} ${e.floor} [${[e.box.x0, e.box.z0, e.box.x1, e.box.z1].map(Math.round)}]`).join(' | ') || 'none'}`);
    entries.push(...found.list);
  }

  const traced = [];
  let pic = 0;
  for (const e of entries) {
    if (await page.evaluate(() => metaFor(app.viewMap) && app.viewMap) !== e.map) {
      await page.select('#map-select', e.map);
      await page.select('#map-style', 'svg');
      await new Promise(r => setTimeout(r, 1500));
    }
    const nx = Math.ceil((e.box.x1 - e.box.x0) / CELL), nz = Math.ceil((e.box.z1 - e.box.z0) / CELL);
    await page.evaluate((e, nx, nz) => {
      const map = mapView.map;
      map.getContainer().classList.add('tf-tracing');
      if (!map.getPane('tf-trace')) map.createPane('tf-trace').style.zIndex = 9000;
      window._trace?.remove();
      window._trace = L.tileLayer(e.tilePath, { pane: 'tf-trace', tileSize: e.tileSize, maxNativeZoom: e.maxZoom, maxZoom: map.getMaxZoom() }).addTo(map);
      window._mask = { nx, nz, hit: new Uint8Array(nx * nz), seen: new Uint8Array(nx * nz) };
    }, e, nx, nz);
    const W = WIN[0], H = WIN[1];
    const xs = [], zs = [];
    for (let x = e.box.x0; ; x += W * 0.8) { xs.push(x); if (x + W >= e.box.x1) break; }
    for (let z = e.box.z0; ; z += H * 0.8) { zs.push(z); if (z + H >= e.box.z1) break; }
    let shots = 0;
    for (const x of xs) for (const z of zs) {
      await page.evaluate((z0, x0, z1, x1) => new Promise(res => {
        const map = mapView.map;
        map.fitBounds(L.latLngBounds([z0, x0], [z1, x1]), { animate: false, padding: [4, 4] });
        let done = false;
        const fin = () => { if (!done) { done = true; setTimeout(res, 350); } };
        setTimeout(() => { if (!window._trace.isLoading()) fin(); else { window._trace.once('load', fin); setTimeout(fin, 12000); } }, 400);
      }), z, x, z + H, x + W);
      const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
      const png = await page.screenshot({ encoding: 'base64', type: 'png', clip: rect });
      await page.evaluate((png, e, cell) => new Promise(res => {
        const img = new Image();
        img.onload = () => {
          const cv = document.createElement('canvas');
          cv.width = img.width; cv.height = img.height;
          const cx = cv.getContext('2d');
          cx.drawImage(img, 0, 0);
          const d = cx.getImageData(0, 0, img.width, img.height).data;
          const m = window._mask, map = mapView.map;
          const bg = (px, py) => { const i = (py * img.width + px) * 4; return d[i] > 170 && d[i + 1] < 90 && d[i + 2] > 170; };
          for (let j = 0; j < m.nz; j++) for (let i = 0; i < m.nx; i++) {
            const p = map.latLngToContainerPoint([e.box.z0 + (j + 0.5) * cell, e.box.x0 + (i + 0.5) * cell]);
            const px = Math.round(p.x), py = Math.round(p.y);
            if (px < 2 || py < 2 || px >= img.width - 2 || py >= img.height - 2) continue;
            let n = 0;
            for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (!bg(px + dx, py + dy)) n++;
            const k = j * m.nx + i;
            m.seen[k] = 1;
            if (n >= 3) m.hit[k] = 1;
          }
          res();
        };
        img.src = 'data:image/png;base64,' + png;
      }), png, e, CELL);
      shots++;
    }
    // Clean the mask and turn it into outlines (game metres).
    const res = await page.evaluate((e, cell, minPart, minHole) => {
      const { nx, nz, hit, seen } = window._mask;
      const at = (m, i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : m[j * nx + i]);
      const step = (m, grow) => {
        const o = new Uint8Array(nx * nz);
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
          const v = [at(m, i, j), at(m, i + 1, j), at(m, i - 1, j), at(m, i, j + 1), at(m, i, j - 1)];
          o[j * nx + i] = grow ? (v.some(Boolean) ? 1 : 0) : (v.every(Boolean) ? 1 : 0);
        }
        return o;
      };
      let m = step(step(hit, false), true);      // drop specks
      m = step(step(m, true), false);            // close cracks
      // Parts and holes.
      const label = (want) => {
        const lab = new Int32Array(nx * nz).fill(-1), sizes = [], edge = [];
        for (let s = 0; s < nx * nz; s++) {
          if (m[s] !== want || lab[s] >= 0) continue;
          const id = sizes.length; let n = 0, touches = false;
          const st = [s]; lab[s] = id;
          while (st.length) {
            const k = st.pop(); n++;
            const i = k % nx, j = (k / nx) | 0;
            if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) touches = true;
            for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const ii = i + a, jj = j + b;
              if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
              const kk = jj * nx + ii;
              if (m[kk] === want && lab[kk] < 0) { lab[kk] = id; st.push(kk); }
            }
          }
          sizes.push(n); edge.push(touches);
        }
        return { lab, sizes, edge };
      };
      const c2 = cell * cell;
      let L1 = label(1);
      for (let k = 0; k < nx * nz; k++) if (m[k] && L1.sizes[L1.lab[k]] * c2 < minPart) m[k] = 0;
      const L0 = label(0);
      for (let k = 0; k < nx * nz; k++) if (!m[k] && !L0.edge[L0.lab[k]] && L0.sizes[L0.lab[k]] * c2 < minHole) m[k] = 1;
      // Boundary edges, filled cell on the left; outer rings come out counter-clockwise (x right, z up).
      const out = new Map();
      const addE = (a, b) => { const key = a.join(','); (out.get(key) || out.set(key, []).get(key)).push(b); };
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        if (!at(m, i, j)) continue;
        if (!at(m, i, j - 1)) addE([i, j], [i + 1, j]);
        if (!at(m, i + 1, j)) addE([i + 1, j], [i + 1, j + 1]);
        if (!at(m, i, j + 1)) addE([i + 1, j + 1], [i, j + 1]);
        if (!at(m, i - 1, j)) addE([i, j + 1], [i, j]);
      }
      const rings = [];
      for (const [startKey] of out) {
        while (out.get(startKey)?.length) {
          const start = startKey.split(',').map(Number);
          const ring = [start];
          let cur = start, prev = null;
          for (let guard = 0; guard < 1e6; guard++) {
            const key = cur.join(',');
            const nexts = out.get(key);
            if (!nexts || !nexts.length) break;
            let pick = 0;
            if (nexts.length > 1 && prev) {
              const din = [cur[0] - prev[0], cur[1] - prev[1]];
              // Turn left first, so parts touching at a corner stay apart.
              pick = nexts.findIndex(n => (din[0] * (n[1] - cur[1]) - din[1] * (n[0] - cur[0])) > 0);
              if (pick < 0) pick = 0;
            }
            const nx2 = nexts.splice(pick, 1)[0];
            prev = cur; cur = nx2;
            if (cur[0] === start[0] && cur[1] === start[1]) break;
            ring.push(cur);
          }
          if (ring.length >= 4) rings.push(ring);
        }
      }
      // Simplify (Douglas-Peucker, closed) and convert to metres.
      const dp = (pts, tol) => {
        if (pts.length < 3) return pts;
        const [a, b] = [pts[0], pts[pts.length - 1]];
        let best = -1, bd = 0;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        for (let k = 1; k < pts.length - 1; k++) {
          const d = Math.abs(dx * (a[1] - pts[k][1]) - dy * (a[0] - pts[k][0])) / len;
          if (d > bd) { bd = d; best = k; }
        }
        if (bd <= tol) return [a, b];
        return [...dp(pts.slice(0, best + 1), tol).slice(0, -1), ...dp(pts.slice(best), tol)];
      };
      const area = r => { let s = 0; for (let k = 0; k < r.length; k++) { const p = r[k], q = r[(k + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
      const simp = r => {
        // Split at the point farthest from the first, simplify both halves.
        let far = 0, fd = 0;
        for (let k = 1; k < r.length; k++) { const d = (r[k][0] - r[0][0]) ** 2 + (r[k][1] - r[0][1]) ** 2; if (d > fd) { fd = d; far = k; } }
        const a = dp(r.slice(0, far + 1), 0.8), b = dp([...r.slice(far), r[0]], 0.8);
        return [...a.slice(0, -1), ...b.slice(0, -1)];
      };
      const toM = ([i, j]) => [Math.round((e.box.x0 + i * cell) * 10) / 10, Math.round((e.box.z0 + j * cell) * 10) / 10];
      const polys = [], holes = [];
      for (const r of rings) {
        const s = simp(r);
        if (s.length < 3) continue;
        const a = area(s) * cell * cell;
        (a > 0 ? polys : holes).push({ ring: s.map(toM), a: Math.abs(a) });
      }
      const inside = (pt, ring) => { let c = false; for (let k = 0, l = ring.length - 1; k < ring.length; l = k++) { const [xi, zi] = ring[k], [xj, zj] = ring[l]; if ((zi > pt[1]) !== (zj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
      const shapes = polys.sort((p, q) => q.a - p.a).map(p => ({ outer: p.ring, holes: [], a: p.a }));
      for (const h of holes) {
        const host = shapes.filter(s => inside(h.ring[0], s.outer)).sort((p, q) => p.a - q.a)[0];
        if (host) host.holes.push(h.ring);
      }
      let seenN = 0, hitN = 0;
      for (let k = 0; k < nx * nz; k++) { seenN += seen[k]; hitN += m[k]; }
      return { shapes: shapes.map(s => (s.holes.length ? [s.outer, ...s.holes] : [s.outer])), stats: { cells: nx * nz, seen: seenN, filled: hitN, parts: shapes.length, holes: holes.length, points: shapes.reduce((t, s) => t + s.outer.length + s.holes.reduce((u, h) => u + h.length, 0), 0) } };
    }, e, CELL, MIN_PART, MIN_HOLE);
    console.log(`Traced ${e.map} ${e.key} ${e.floor}: ${shots} shots, ${JSON.stringify(res.stats)}`);
    traced.push({ map: e.map, names: e.names, floor: e.floor, whole: e.whole, box: [e.box.x0, e.box.z0, e.box.x1, e.box.z1].map(v => Math.round(v * 10) / 10), shapes: res.shapes });
    // A look: the picture with the traced outlines over it.
    await page.evaluate((e, shapes) => {
      const map = mapView.map;
      window._look?.remove();
      window._look = L.layerGroup(shapes.map(s => L.polygon(s.map(r => r.map(([x, z]) => [z, x])), { pane: 'tf-trace', color: '#00e5ff', weight: 2, fillOpacity: 0 }))).addTo(map);
      map.fitBounds(L.latLngBounds([e.box.z0, e.box.x0], [e.box.z1, e.box.x1]), { animate: false });
    }, e, res.shapes);
    await new Promise(r => setTimeout(r, 2500));
    if (!e.whole || pic < 40) console.log(`MAP_TRACE_${pic++}_JPG ` + await page.screenshot({ encoding: 'base64', type: 'jpeg', quality: 60, clip: await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }) }));
    await page.evaluate(() => { window._look?.remove(); window._trace?.remove(); mapView.map.getContainer().classList.remove('tf-tracing'); });
  }
  const json = JSON.stringify(traced);
  if (out) fs.writeFileSync(out, json);
  console.log(`Traced ${traced.length} floors, ${json.length} bytes`);
  console.log('TRACED_GZ_B64 ' + zlib.gzipSync(json).toString('base64'));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
