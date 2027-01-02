'use strict';
// Extract and transit names off the map (the user, Dec 28: "draw a line to the extract and have the extract name be
// off the map, it kind of blocks the map"). The extract itself has a small sign in its color; its name stands in the
// empty space round the map with a line to it. Where there is no empty space (zoomed in, a small window) the name
// stands beside its sign, and one that finds no room waits: its sign stays, and pointing at it shows the name.

const CALL = {
  gap: 9,        // between two names
  edge: 6,       // from the window's edge
  off: 12,       // from the map's edge
  near: 13,      // from a sign to a name beside it
};
// Every length here is in pixels of the map window. items: [{ x, y, w, h, must, rank }], the sign, the name's size,
// whether it's on this raid's own list, and who goes first when there isn't room for all (a higher rank).
// map: where the map is drawn, { l, t, r, b }. blocked: boxes no name may cover (the zoom buttons, the raid's timer).
// marks: [{ x, y, r, cost }], what a name should rather not cover.
// Gives one { x, y, beside } per item, the name's top left corner from the window's, or null when it finds no room.
function layoutNames({ w: W, h: H, map, items, blocked = [], marks = [] }) {
  const { gap, edge, off, near } = CALL;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hit = (a, b, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
  // Where a name's line meets it: the nearest point of its box.
  const end = (s, b) => [clamp(s.x, b.x + 5, b.x + b.w - 5), clamp(s.y, b.y + Math.min(8, b.h / 2), b.y + b.h - Math.min(8, b.h / 2))];
  const side = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const cross = (a, b) => side(a[0], a[1], a[2], a[3], b[0], b[1]) * side(a[0], a[1], a[2], a[3], b[2], b[3]) < 0 && side(b[0], b[1], b[2], b[3], a[0], a[1]) * side(b[0], b[1], b[2], b[3], a[2], a[3]) < 0;
  // Does a line pass over a box? (cut the line down to the box, side by side)
  const through = (s, b, pad) => {
    let t0 = 0, t1 = 1;
    const dx = s[2] - s[0], dy = s[3] - s[1];
    for (const [p, q] of [[-dx, s[0] - b.x + pad], [dx, b.x + b.w + pad - s[0]], [-dy, s[1] - b.y + pad], [dy, b.y + b.h + pad - s[1]]]) {
      if (!p) { if (q < 0) return false; continue; }
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
    return true;
  };
  // The whole map on screen: the names belong round it, however long the line. Zoomed in, a long line helps nobody.
  const whole = map.l > -20 && map.t > -20 && map.r < W + 20 && map.b < H + 20;
  const seen = items.map(i => i.x >= 0 && i.y >= 0 && i.x <= W && i.y <= H);
  const outer = marks.filter(m => m.x < map.l || m.x > map.r || m.y < map.t || m.y > map.b);

  // Every place a name could stand, the cheapest first.
  const spots = items.map((it, n) => {
    if (!seen[n]) return [];
    const { w, h } = it, out = [], own = it.must ? 16 : 10; // its sign, bigger for this raid's own
    const add = (x, y, base, beside, under) => {
      const b = { x, y, w, h, beside };
      if (x < edge || y < edge || x + w > W - edge || y + h > H - edge || blocked.some(k => hit(b, k, 4))) return;
      if (it.x + own > x && it.x - own < x + w && it.y + own > y && it.y - own < y + h) return;
      const [ex, ey] = end(it, b);
      b.line = [it.x, it.y, ex, ey];
      b.cost = base + Math.hypot(ex - it.x, ey - it.y);
      for (const m of under) if (m.x + m.r > x && m.x - m.r < x + w && m.y + m.r > y && m.y - m.r < y + h) b.cost += m.cost;
      items.forEach((o, k) => { if (k !== n && seen[k] && o.x + 9 > x && o.x - 9 < x + w && o.y + 9 > y && o.y - 9 < y + h) b.cost += 400; });
      out.push(b);
    };
    // Left and right of the map: against its edge, and a second row farther out for when the first is full.
    for (let col = 0; col < 2; col++) for (let y = edge + ((it.y - h / 2 - edge) % 8 + 8) % 8; y + h <= H - edge; y += 8) { // one of them level with the sign
      add(map.l - off - w - col * 215, y, col * 120, false, outer);
      add(map.r + off + col * 215, y, col * 120, false, outer);
    }
    // Over and under it: rows from the map's edge outwards, each a name's height apart.
    for (let row = 0; row < 12; row++) for (let x = edge; x + w <= W - edge; x += 16) {
      if (map.t - off - h - row * 24 >= edge) add(x, map.t - off - h - row * 24, row * 6, false, outer);
      if (map.b + off + h + row * 24 <= H - edge) add(x, map.b + off + row * 24, row * 6, false, outer);
    }
    // Beside its sign. With the whole map on screen only when its line would run nearly all the way across; on a
    // phone it waits for a zoom instead, unless it's one of this raid's own.
    if (whole && !it.must && W < 700) return out.sort((a, b) => a.cost - b.cost);
    const besideCost = !whole ? 260 : W < 700 ? 1200 : Math.max(map.r - map.l, map.b - map.t) + (W < 1000 ? 400 : 1500);
    const my = marks.filter(m => Math.abs(m.x - it.x) < w + 60 && Math.abs(m.y - it.y) < h + 60);
    const d = near + own - 10, xs = [-w / 2, -w - d, d, -w * 0.8, -w * 0.2], ys = [-h - d, d, -h / 2, -h - d - 14, d + 14];
    for (const px of xs) for (const py of ys) {
      const x = clamp(it.x + px, edge, W - edge - w), y = clamp(it.y + py, edge, H - edge - h);
      add(x, y, besideCost + (px === -w / 2 ? 0 : 5) + (py > 0 ? 4 : 0), true, my);
    }
    // This raid's own under a floor picker or a button: anywhere near it that's free.
    if (it.must) for (let x = edge; x + w <= W - edge; x += 30) for (let y = edge; y + h <= H - edge; y += 24) add(x, y, besideCost + 200, true, my);
    return out.sort((a, b) => a.cost - b.cost);
  });

  const at = items.map(() => null);
  const none = n => 5000 + 3000 * (items[n].rank || 0) + (items[n].must ? 9000 : 0);   // a name with no room
  // What a spot costs next to the names already standing.
  const price = (n, b, stop) => {
    let c = b.cost;
    for (let k = 0; k < at.length; k++) if (at[k] && k !== n && hit(b, at[k], gap)) return Infinity;
    for (let k = 0; k < at.length && c < stop; k++) {
      const o = at[k];
      if (k === n || !o) continue;
      if (cross(b.line, o.line)) c += 350;
      if (through(b.line, o, 3)) c += 600;
      if (through(o.line, b, 3)) c += 600;
    }
    return c;
  };
  const put = n => {
    let best = null, cost = Infinity;
    for (const b of spots[n]) { if (b.cost >= cost) break; const c = price(n, b, cost); if (c < cost) { best = b; cost = c; } }
    at[n] = best;
    return best ? cost : none(n);
  };
  // The names that stand alone in the way of one with no room.
  const inWay = n => {
    const out = new Set();
    for (const s of spots[n]) {
      let one = -1;
      for (let k = 0; k < at.length; k++) if (at[k] && hit(s, at[k], gap)) { if (one >= 0) { one = -1; break; } one = k; }
      if (one >= 0) out.add(one);
    }
    return [...out];
  };
  // This raid's own first, then the ones nearest the map's edge, so their lines stay short and the inner ones go round.
  const rim = i => Math.min(Math.abs(i.x - map.l), Math.abs(i.x - map.r), Math.abs(i.y - map.t) * 1.5, Math.abs(i.y - map.b) * 1.5);
  const order = items.map((_, n) => n).filter(n => seen[n]).sort((a, b) => !!items[b].must - !!items[a].must || rim(items[a]) - rim(items[b]));
  for (const n of order) put(n);
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (const n of order) { const was = at[n]; at[n] = null; put(n); if (at[n] !== was) moved = true; }
    // Two whose lines cross, or one with no room and the one in its way: try them the other way round.
    for (const a of order) for (const b of at[a] ? order : inWay(a)) {
      if (a === b || !at[b]) continue;
      if (at[a] ? a > b || !(cross(at[a].line, at[b].line) || through(at[a].line, at[b], 3) || through(at[b].line, at[a], 3)) : items[b].must && !items[a].must) continue;
      const was = [at[a], at[b]], now = () => (at[a] ? price(a, at[a], Infinity) : none(a)) + (at[b] ? price(b, at[b], Infinity) : none(b));
      const before = now();
      let best = was, cost = before;
      for (const [p, q] of [[a, b], [b, a]]) {
        at[a] = at[b] = null; put(p); put(q);
        const c = now();
        if (c < cost - 1) { cost = c; best = [at[a], at[b]]; }
      }
      [at[a], at[b]] = best;
      if (best !== was) moved = true;
    }
    if (!moved) break;
  }
  // This raid's own always have their name, over another one if need be.
  for (const n of order) {
    if (at[n] || !items[n].must) continue;
    let best = null, cost = Infinity;
    for (const b of spots[n]) {
      let c = b.cost;
      at.forEach((o, k) => { if (o && k !== n && hit(b, o, 2)) c += (items[k].must ? 50 : 1) * Math.max(0, Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x) + 2) * Math.max(0, Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y) + 2); });
      if (c < cost) { cost = c; best = b; }
    }
    at[n] = best;
    if (best) at.forEach((o, k) => { if (o && k !== n && !items[k].must && hit(best, o, 2)) at[k] = null; });
  }
  return at.map(b => b && { x: b.x, y: b.y, w: b.w, h: b.h, beside: b.beside, line: b.line });
}
if (typeof module === 'object') module.exports = { layoutNames, CALL };

// ------------------------------------------------------------------------------------------------ on the page
// The sign on the extract: a way out. The name is in the same mark, moved from it by layoutNames.
const EX_SIGN = '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M8 4H4.5v10H8M7.5 9h7M11.5 5.8 14.7 9l-3.2 3.2"/></svg>';
const exDot = cls => `<i class="ex-dot ${cls}">${EX_SIGN}</i>`;
const exIcon = (cls, inner) => L.divIcon({ className: '', html: `<div class="exw">${exDot(cls)}<span class="ex ${cls}">${inner}</span></div>`, iconSize: [0, 0] });
// The line is a mark of its own under all the others, so it never hides one. 1 by 1 and stretched: that way it
// grows and shrinks with the map while zooming, in step with the name.
const EX_LINE = '<svg class="ex-line" width="1" height="1"><path class="under" d="M0 0 1 1"/><path d="M0 0 1 1"/></svg>';
function exCallout(group, m, cls) {
  const map = mapView.map;
  if (!map.getPane('tf-exlines')) { const p = map.createPane('tf-exlines'); p.style.zIndex = 585; p.style.pointerEvents = 'none'; }
  m.tfLine = L.marker(m.getLatLng(), { pane: 'tf-exlines', interactive: false, keyboard: false, icon: L.divIcon({ className: '', html: `<div class="${cls}">${EX_LINE}</div>`, iconSize: [0, 0] }) }).addTo(group);
  const hot = on => { for (const k of [m, m.tfLine]) k.getElement()?.classList.toggle('ex-hot', on || !!m.isPopupOpen?.()); };
  m.on('mouseover', () => hot(true)).on('mouseout popupclose', () => hot(false)).on('popupopen', () => hot(true));
  m.options.rank = /^(pmc|shared)/.test(cls) ? 1 : 0;
  (mapView.callouts ||= []).push(m);
}

// The map's four corners as it's drawn, in the window at a zoom and middle that may be still to come.
function mapFrame(at) {
  const b = toBounds(metaFor(app.viewMap).bounds), ps = [b.getNorthWest(), b.getNorthEast(), b.getSouthWest(), b.getSouthEast()].map(at);
  return { l: Math.min(...ps.map(p => p.x)), r: Math.max(...ps.map(p => p.x)), t: Math.min(...ps.map(p => p.y)), b: Math.max(...ps.map(p => p.y)) };
}
const viewKey = to => { const map = mapView.map, c = to?.center ?? map.getCenter(); return [to?.zoom ?? map.getZoom(), c.lat.toFixed(2), c.lng.toFixed(2)].join(); };
// zoom and center: where a zoom under way is heading, so the names travel with it instead of jumping after it.
function placeExtractNames(to, glide = false) {
  const map = mapView.map, list = (mapView.callouts || []).filter(m => m._map && m.getElement());
  if (!map || !list.length) return;
  const root = map.getContainer(), size = map.getSize(), zoom = to?.zoom ?? map.getZoom(), mid = map.project(to?.center ?? map.getCenter(), zoom);
  if (!size.x || !size.y) return;
  const at = ll => map.project(ll, zoom).subtract(mid).add(size.divideBy(2));
  root.classList.toggle('ex-glide', glide);
  const box = root.getBoundingClientRect();
  const live = list.filter(m => !m.getElement().classList.contains('tf-gone'));
  const items = live.map(m => { const el = m.getElement().querySelector('.ex'), p = at(m.getLatLng()); return { x: p.x, y: p.y, w: el.offsetWidth, h: el.offsetHeight, must: !!m.options.mine, rank: m.options.rank || 0 }; });
  const blocked = [...root.querySelectorAll('.leaflet-control'), ...document.querySelectorAll('#tab-map .map-note:not([hidden]), .map-options, #raid-timer:not([hidden])')].map(el => el.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }));
  const marks = [];
  for (const { m } of mapView.placed) {
    if (m.tfLine || m.options.opacity < 0.3) continue;
    const p = at(m.getLatLng());
    if (p.x > 0 && p.y > 0 && p.x < size.x && p.y < size.y) marks.push({ x: p.x, y: p.y, r: 9, cost: m.options.quest ? 90 : 25 });
  }
  // The same as last time (every new screenshot draws the marks again): the same places.
  const ask = { w: size.x, h: size.y, map: mapFrame(at), items, blocked, marks }, key = JSON.stringify(ask, (_, v) => (typeof v === 'number' ? Math.round(v) : v));
  const spots = mapView.names?.key === key ? mapView.names.spots : layoutNames(ask);
  live.forEach((m, n) => {
    const s = spots[n], it = items[n], el = m.getElement(), name = el.querySelector('.ex'), line = m.tfLine.getElement();
    el.classList.toggle('ex-hid', !s);
    // On a floor that isn't shown: the sign is as faint as the other marks there, the name off the map can still be read.
    const far = !!s && !s.beside && m.options.opacity < 0.3;
    el.classList.toggle('ex-far', far);
    el.classList.toggle('ex-out', !!s && !s.beside);
    if (!s) { name.style.transform = `translate(${-it.w / 2}px, ${-it.h - CALL.near}px)`; line.classList.add('ex-hid'); return; }
    name.style.transform = `translate(${Math.round(s.x - it.x)}px, ${Math.round(s.y - it.y)}px)`;
    // Never quite flat: a line with no width or height at all isn't drawn.
    const [dx, dy] = [s.line[2] - s.line[0], s.line[3] - s.line[1]].map(v => (Math.abs(v) < 0.5 ? 0.5 : v));
    line.classList.toggle('ex-hid', Math.hypot(dx, dy) < CALL.near + 6);
    line.style.opacity = far ? 0.4 : m.options.opacity ?? 1;
    for (const p of line.querySelectorAll('path')) p.style.transform = `scale(${dx}, ${dy})`;
  });
  for (const m of list) if (!live.includes(m)) m.tfLine.getElement()?.classList.add('ex-hid');
  mapView.names = { view: viewKey(to), key, spots, items, frame: mapFrame(at), size: { x: size.x, y: size.y } };
}
let exNamesQueued = false;
function queueExtractNames() {
  if (exNamesQueued) return;
  exNamesQueued = true;
  queueMicrotask(() => { exNamesQueued = false; placeExtractNames(); });
}
// After a drag the names stay as they are, on the map, as long as each is still wholly in view with its extract and
// clear of the raid's timer and the raid information in the corner.
function extractNamesFit() {
  const map = mapView.map, was = mapView.names, live = (mapView.callouts || []).filter(m => m._map && !m.getElement()?.classList.contains('tf-gone'));
  if (!was || was.items.length !== live.length || was.size.x !== map.getSize().x || was.size.y !== map.getSize().y) return false;
  const { x: W, y: H } = map.getSize(), timer = document.getElementById('raid-timer');
  const T = !timer.hidden && { l: timer.offsetLeft - timer.offsetWidth / 2, r: timer.offsetLeft + timer.offsetWidth / 2, b: timer.offsetTop + timer.offsetHeight };
  const info = document.getElementById('raid-info'), root = map.getContainer().getBoundingClientRect(), I = info && !info.hidden && info.getBoundingClientRect();
  return live.every((m, n) => {
    const p = map.latLngToContainerPoint(m.getLatLng()), it = was.items[n], s = was.spots[n], inside = p.x >= 0 && p.y >= 0 && p.x <= W && p.y <= H;
    if (!s) return !inside;
    const x = s.x + p.x - it.x, y = s.y + p.y - it.y;
    if (T && x < T.r + 4 && x + it.w > T.l - 4 && y < T.b + 4) return false; // dragged under the raid's timer
    if (I && x + it.w > I.left - root.left - 4 && x < I.right - root.left + 4 && y + it.h > I.top - root.top - 4 && y < I.bottom - root.top + 4) return false;
    return inside && x >= 0 && y >= 0 && x + it.w <= W && y + it.h <= H;
  });
}
function watchExtractNames(map) {
  let zooming = false;
  map.on('zoomanim', e => { if (e.noUpdate) return; zooming = true; placeExtractNames(e, true); });
  map.on('zoomend viewreset resize', () => { if (!zooming) placeExtractNames(); });
  map.on('moveend', () => { if (zooming) { zooming = false; placeExtractNames(undefined, true); } else if (mapView.names?.view !== viewKey() && !extractNamesFit()) placeExtractNames(undefined, true); });
}
// A map's first look leaves room for the names: beside it, or over and under it, whichever keeps the map larger.
function fitWithNames(map, bounds) {
  const { x: W, y: H } = map.getSize();
  if (W < 700) { map.fitBounds(bounds); return; }
  const zoom = Math.max(map.getBoundsZoom(bounds, false, L.point(2 * Math.min(190, W * 0.16), 0)), map.getBoundsZoom(bounds, false, L.point(0, 2 * Math.min(110, H * 0.12))));
  map.setView(bounds.getCenter(), zoom, { animate: false });
}
