/* The slider on the map for how close it zooms at a screenshot (the user, Dec 29: "can we have a slider instead on the
   map"; the list in Settings only counted after Save, and zooming by hand overruled it). What it says is what the next
   screenshot does. It works as it's dragged and is kept by the app, so a phone shows the same. */
'use strict';
// 0: no zoom, the map only moves to him. 1 to 17: closer and closer, a quarter of a zoom level (the map's smallest step)
// at a time, from 1000 metres across to 62. 8 is about 300.
const SHOT_ZOOM_MAX = 17;
const shotZoomMetres = v => 1000 * 2 ** (-(v - 1) / 4);
// On a map under 600 metres the same step shows as much less as the map is smaller, or most of the slider would show all
// of it. Icebreaker, a narrow ship, counts as 120 metres.
const shotZoomSpan = (v, mapMetres) => shotZoomMetres(v) * Math.min(1, Math.max(120, mapMetres) / 600);

if (typeof L !== 'undefined') {
  const zoomFor = (map, meta, v) => {
    const b = toBounds(meta.bounds), size = map.getSize(), at = (lat, lng) => map.project([lat, lng], 0), c = b.getCenter();
    const perMetre = at(c.lat, c.lng).distanceTo(at(c.lat, c.lng + 100)) / 100, side = Math.min(size.x, size.y) / perMetre;
    const want = Math.log2(side / shotZoomSpan(v, Math.min(b.getNorth() - b.getSouth(), b.getEast() - b.getWest())));
    const zoom = Math.min(Math.max(Math.round(want * 4) / 4, map.getMinZoom()), map.getMaxZoom());
    return { zoom, metres: side / 2 ** zoom };
  };
  // The zoom for a screenshot now. v comes with the screenshot, so a page that missed a change is right too.
  window.zoomOnMe = (map, meta, v) => (v ? zoomFor(map, meta, v).zoom : map.getZoom());

  let shown = null, dragging = false, saving = false, next = null;
  const value = () => shown ?? app.state?.shotZoom ?? 8;
  function label(box) {
    const v = value(), map = mapView.map, out = box.querySelector('output'), input = box.querySelector('input');
    box.hidden = app.state?.shotZoom == null; // switched off in Settings: a screenshot leaves the zoom alone anyway
    // In a narrow window the note over the map reaches over here: then it goes below the note.
    const note = $('#map-note').getBoundingClientRect(), above = box.previousElementSibling?.getBoundingClientRect();
const room = above?.width && note.width && note.left < above.left + box.offsetWidth + 8 && note.bottom + 8 > above.bottom + 10 ? `${Math.round(note.bottom + 8 - above.bottom)}px` : '';
    if (box.style.marginTop !== room) { box.style.marginTop = room; queueExtractNames(); } // the names keep clear of it
    if (Number(input.value) !== v) input.value = v;
    let text = 'off';
    if (v && map?.getSize().x) { const m = zoomFor(map, metaFor(app.viewMap), v).metres; text = `${Math.round(m / (m < 100 ? 5 : 10)) * (m < 100 ? 5 : 10)} m`; }
    out.textContent = text;
    input.setAttribute('aria-valuetext', v ? `${text} across` : 'off, the map only moves to you');
  }
  window.renderShotZoom = () => { const box = document.querySelector('#map .shot-zoom'); if (box) label(box); };
  // One save at a time; what he passed on the way there is skipped.
  async function save(v) {
    next = v;
    if (saving) return;
    saving = true;
    try {
      while (next != null) { const s = next; next = null; const r = await api('/api/settings', { method: 'POST', body: JSON.stringify({ shotZoom: s }) }); app.settings.shotZoom = r.settings.shotZoom; }
      app.state.shotZoom = app.settings.shotZoom;
      if (!dragging) shown = null;
    } catch (err) { next = null; shown = null; toast(`The screenshot zoom wasn't saved: ${err.message}`, 'warn'); }
    saving = false;
    renderShotZoom();
  }
  // The map shows it at once: around him if he's on this map, or else around its middle.
  function preview(v) {
    const map = mapView.map, p = app.state?.position, meta = metaFor(app.viewMap);
    if (!v || !map) return;
    const here = p && (!p.map || viewOf(p.map) === app.viewMap) && toBounds(meta.bounds).pad(0.1).contains(pos(p));
    map.setView(here ? pos(p) : map.getCenter(), zoomFor(map, meta, v).zoom, { animate: false });
  }
  window.addShotZoom = map => {
    const c = L.control({ position: 'topleft' });
    c.onAdd = () => {
      const box = L.DomUtil.create('div', 'shot-zoom');
      box.title = 'How close the map zooms in on you when you take a screenshot in a raid. All the way left: no zoom, the map only moves to you.';
      box.innerHTML = `<label><span>Screenshot zoom</span> <output></output><input type="range" min="0" max="${SHOT_ZOOM_MAX}" step="1"></label>`;
      const input = box.querySelector('input');
      L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
      input.addEventListener('pointerdown', () => { dragging = true; });
      for (const ev of ['pointerup', 'pointercancel', 'blur', 'change']) input.addEventListener(ev, () => { dragging = false; if (!saving) shown = null; label(box); });
      input.addEventListener('input', () => { shown = Number(input.value); save(shown); label(box); preview(shown); });
      input.addEventListener('keydown', e => e.stopPropagation()); // the arrows move the slider, not the map
      label(box);
      return box;
    };
    c.addTo(map);
    map.on('resize', window.renderShotZoom);
  };
  new MutationObserver(() => renderShotZoom()).observe(document.getElementById('map-note'), { attributes: true, childList: true });
}
if (typeof module === 'object') module.exports = { SHOT_ZOOM_MAX, shotZoomMetres, shotZoomSpan };
