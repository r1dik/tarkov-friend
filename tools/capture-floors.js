'use strict';
// Captures the floor pictures of maps tarkov.dev has only pictures for (Labs, Labyrinth) as one big PNG per
// floor, over a magenta background, at a fixed scale, so they can be traced into the app's Drawing style
// offline (tools/trace-pictures.py). Runs in CI with real Chrome and live tarkov.dev data.
// Usage: TRACE_MAPS=the-lab,the-labyrinth node tools/capture-floors.js http://localhost:7399 /path/to/chrome outdir
// Each PNG's pixel (u, v) is game x = x0 + v / K, z = z0 + u / K, where K is pixels per metre (see index.json).
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const K = 10;            // pixels per metre in the output
const WIN = [60, 40];    // metres per screenshot (along z, along x)

(async () => {
  const [base, chrome, outDir] = process.argv.slice(2);
  fs.mkdirSync(outDir, { recursive: true });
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
  const index = [];
  for (const name of (process.env.TRACE_MAPS || 'the-lab,the-labyrinth').split(',')) {
    await page.select('#map-select', name);
    await new Promise(r => setTimeout(r, 1500));
    // CAPTURE_BOXES (JSON) limits a map to some floors and boxes: {"reserve": [{"floors": ["2nd Floor"], "box": [x0, z0, x1, z1]}]}.
    const limits = JSON.parse(process.env.CAPTURE_BOXES || '{}')[name] || null;
    const floors = await page.evaluate(limits => {
      const meta = metaFor(app.viewMap), box = rectOf(meta.bounds);
      const all = [{ floor: 'ground', tilePath: meta.tilePath }, ...floorsOf(meta).filter(l => l.tilePath).map(l => ({ floor: l.name, tilePath: l.tilePath }))];
      const out = (f, b) => ({ ...f, map: app.viewMap, box: b, tileSize: meta.tileSize || 256, maxZoom: meta.maxZoom });
      if (!limits) return all.map(f => out(f, { x0: box.x0 - 3, x1: box.x1 + 3, z0: box.z0 - 3, z1: box.z1 + 3 }));
      return limits.flatMap(l => all.filter(f => l.floors.includes(f.floor)).map(f => out(f, { x0: l.box[0], z0: l.box[1], x1: l.box[2], z1: l.box[3] })));
    }, limits);
    for (const f of floors) {
      const W = Math.ceil((f.box.z1 - f.box.z0) * K), H = Math.ceil((f.box.x1 - f.box.x0) * K);
      await page.evaluate((f, W, H) => {
        const map = mapView.map;
        map.getContainer().classList.add('tf-tracing');
        if (!map.getPane('tf-trace')) map.createPane('tf-trace').style.zIndex = 9000;
        window._trace?.remove();
        window._trace = L.tileLayer(f.tilePath, { pane: 'tf-trace', tileSize: f.tileSize, maxNativeZoom: f.maxZoom, maxZoom: map.getMaxZoom() }).addTo(map);
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const cx = cv.getContext('2d');
        cx.fillStyle = '#f0f'; cx.fillRect(0, 0, W, H);
        window._out = cv;
      }, f, W, H);
      let shots = 0;
      for (let x = f.box.x0; x < f.box.x1; x += WIN[1] * 0.85) for (let z = f.box.z0; z < f.box.z1; z += WIN[0] * 0.85) {
        const view = await page.evaluate((z0, x0, z1, x1) => new Promise(res => {
          const map = mapView.map;
          const bb = L.latLngBounds([z0, x0], [z1, x1]);
          // Whole zoom levels only, so tiles are drawn at their own size.
          const zoom = Math.min(map.getMaxZoom(), Math.floor(map.getBoundsZoom(bb, false, L.point(8, 8))));
          map.setView(bb.getCenter(), zoom, { animate: false });
          let done = false;
          const fin = () => {
            if (done) return; done = true;
            setTimeout(() => {
              const o = map.latLngToContainerPoint([z0, x0]), px = map.latLngToContainerPoint([z0, x0 + 1]), pz = map.latLngToContainerPoint([z0 + 1, x0]);
              res({ zoom, o: [o.x, o.y], ex: [px.x - o.x, px.y - o.y], ez: [pz.x - o.x, pz.y - o.y], x0, z0, x1, z1 });
            }, 400);
          };
          setTimeout(() => { if (!window._trace.isLoading()) fin(); else { window._trace.once('load', fin); setTimeout(fin, 15000); } }, 500);
        }), z, x, Math.min(z + WIN[0], f.box.z1), Math.min(x + WIN[1], f.box.x1));
        const rect = await page.$eval('#map', el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
        const png = await page.screenshot({ encoding: 'base64', type: 'png', clip: rect });
        await page.evaluate((png, v, f, K) => new Promise(res => {
          const img = new Image();
          img.onload = () => {
            // Screen = o + ex * (x - x0) + ez * (z - z0); output u = K (z - box.z0), v = K (x - box.x0).
            // Draw only this shot's window, so neighbouring shots don't overwrite each other's edges.
            const cx = window._out.getContext('2d');
            const det = v.ex[0] * v.ez[1] - v.ex[1] * v.ez[0];
            // Inverse of [[ex0, ez0], [ex1, ez1]]: game offsets (dx, dz) from screen offsets.
            const ia = v.ez[1] / det, ib = -v.ez[0] / det, ic = -v.ex[1] / det, id = v.ex[0] / det;
            // dx = ia*sx + ib*sy, dz = ic*sx + id*sy (sx, sy measured from o)
            // u = K (dz + v.z0 - f.box.z0), w = K (dx + v.x0 - f.box.x0)
            const a = K * ic, b = K * ia, c = K * id, d = K * ib;
            const e = K * (v.z0 - f.box.z0) - (a * v.o[0] + c * v.o[1]);
            const g = K * (v.x0 - f.box.x0) - (b * v.o[0] + d * v.o[1]);
            cx.save();
            cx.beginPath();
            cx.rect(K * (v.z0 - f.box.z0), K * (v.x0 - f.box.x0), K * (v.z1 - v.z0), K * (v.x1 - v.x0));
            cx.clip();
            cx.imageSmoothingQuality = 'high';
            cx.setTransform(a, b, c, d, e, g);
            cx.drawImage(img, 0, 0);
            cx.restore();
            res();
          };
          img.src = 'data:image/png;base64,' + png;
        }), png, view, f, K);
        if (!shots) console.log(`${f.map} ${f.floor}: zoom ${view.zoom}, ${Math.hypot(...view.ex).toFixed(2)} px per metre on screen`);
        shots++;
      }
      const data = await page.evaluate(() => window._out.toDataURL('image/png').split(',')[1]);
      const file = `${f.map}--${f.floor.replace(/[^a-z0-9]+/gi, '_')}${limits ? `--${Math.round(f.box.x0)}_${Math.round(f.box.z0)}` : ''}.png`;
      fs.writeFileSync(path.join(outDir, file), Buffer.from(data, 'base64'));
      // Artifacts may be out of reach, so the picture also goes to the log in pieces.
      if (process.env.CAPTURE_LOG) for (let i = 0, n = 0; i < data.length; i += 900000, n++) console.log(`CAP ${file} ${n} ${data.slice(i, i + 900000)}`);
      index.push({ file, map: f.map, floor: f.floor, K, x0: f.box.x0, z0: f.box.z0, x1: f.box.x1, z1: f.box.z1, width: W, height: H });
      console.log(`Captured ${f.map} ${f.floor}: ${shots} shots, ${W}x${H}`);
      await page.evaluate(() => { window._trace?.remove(); mapView.map.getContainer().classList.remove('tf-tracing'); });
    }
  }
  fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 1));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
