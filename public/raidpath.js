'use strict';
// Where he spawned and the way he went, from the raid's screenshots (the user, Dec 23): the first one marks the
// spawn, every later one adds to a dotted line, straight from one to the next. The app never presses the game's
// screenshot key; at the raid's start it says on the page that now is a good time to.

const SPAWN_WITHIN = 30e3;    // a first screenshot this soon after the start is called the spawn; later he may have moved
const REMIND_FOR = 60e3;
const PATH_OFF = 0.3;         // parts of the path on a floor that isn't shown
const pathKey = t => (t ? `${t.map}|${t.startMs}|${t.points.length}` : '');

// "40 s in", "4 min in", or null when the start isn't known.
function pathTime(t, at) {
  if (!t.liveAt) return null;
  const s = Math.round((at - t.liveAt) / 1000);
  return s < 0 ? 'before the start' : s < 60 ? `${s} s in` : `${Math.floor(s / 60)} min in`;
}
// The first screenshot's label. Only one from the raid's first moments is called the spawn.
function spawnLabel(t) {
  const at = t.points[0].at, when = pathTime(t, at);
  if (t.liveAt && at - t.liveAt <= SPAWN_WITHIN) return 'Spawn';
  return when ? `First screenshot, ${when}` : 'First screenshot';
}
// Screenshots taken at one spot, one after the other, are one stop.
function pathStops(points) {
  const out = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last && Math.hypot(p.x - last.p.x, p.z - last.p.z) < 1.5 && Math.abs(p.y - last.p.y) < 1.5) last.times.push(p.at);
    else out.push({ p, times: [p.at] });
  }
  return out;
}

function drawRaidPath(map) {
  mapView.path = null;
  const t = app.state.trail;
  if (!$('#layer-path').checked || !t?.map || !t.points.length || viewOf(t.map) !== app.viewMap) return;
  const g = L.layerGroup(), stops = pathStops(t.points);
  if (!map.getPane('tf-path')) map.createPane('tf-path').style.zIndex = 480; // over every drawn floor, under the markers
  const lines = [], dots = [];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1].p, b = stops[i].p, ends = [pos(a), pos(b)];
    const under = L.polyline(ends, { pane: 'tf-path', className: 'path-under', color: '#0b0c0d', weight: 9, dashArray: '0.1 11', interactive: false }).addTo(g);
    const line = L.polyline(ends, { pane: 'tf-path', className: 'path-line', color: '#5be36b', weight: 5, dashArray: '0.1 11', interactive: false }).addTo(g);
    lines.push({ parts: [under, line], a, b });
  }
  stops.forEach((s, i) => {
    const first = i === 0, label = first ? spawnLabel(t) : '';
    const when = s.times.map(at => pathTime(t, at)).filter(Boolean);
    const clock = new Date(s.times[0]).toLocaleTimeString();
    const icon = L.divIcon({ className: '', html: `<div class="path-stop${first ? ' first' : ''}"><i></i>${first ? `<span>${esc(label)}</span>` : ''}<b></b></div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
    const m = L.marker(pos(s.p), { icon, zIndexOffset: first ? 90 : 80, title: first ? label : (when[0] || clock) });
    const why = !first ? '' : label === 'Spawn' ? '<p>Where you were on your first screenshot of the raid.</p>'
      : '<p>Your first screenshot of the raid. You may have moved since you spawned.</p>';
    floorPopup(m, s.p, `<h4>${esc(first ? label : when[0] || 'Screenshot')}</h4>${why}<p class="muted">Screenshot at ${esc(clock)}${s.times.length > 1 ? `, and ${s.times.length - 1} more here` : ''}</p>`);
    m.addTo(g);
    dots.push({ m, p: s.p, first, last: i === stops.length - 1 });
  });
  g.addTo(map);
  mapView.layers.path = g;
  mapView.path = { lines, dots };
  dimRaidPath();
}

// Parts of the path on a floor that isn't shown are faint, and where he changed floors the stop says which
// floor he came to. Runs again with every floor pick.
function dimRaidPath() {
  if (!mapView.path) return;
  const meta = metaFor(app.viewMap), hasFloors = floorsOf(meta).length > 0;
  const ug = hasFloors ? undergroundView() : null;
  const shown = p => {
    if (!hasFloors) return true;
    if (!ug) return !offFloor(meta, p);
    const { b, f } = floorAt(meta, p);
    return !!b && b.key === ug.b.key && f === ug.sel;
  };
  for (const { parts, a, b } of mapView.path.lines) {
    const n = Number(shown(a)) + Number(shown(b));
    for (const l of parts) l.setStyle({ opacity: n === 2 ? 1 : n === 1 ? 0.6 : PATH_OFF });
  }
  let before = null;
  for (const { m, p, first, last } of mapView.path.dots) {
    const at = hasFloors ? floorAt(meta, p) : { b: null, f: -1 };
    // Going up, down or back to the ground floor; walking into a building's ground floor says nothing.
    const changed = before && at.b && at.f !== (before.b?.key === at.b.key ? before.f : -1);
    const tag = changed ? floorShort(meta, at.f, at.b) : '';
    before = at;
    const on = shown(p), el = m.getElement();
    m.setOpacity(on ? 1 : first || tag ? 0.65 : PATH_OFF);
    if (!el) continue;
    el.querySelector('b').textContent = tag;
    // His own arrow stands on the last stop.
    el.classList.toggle('under-me', last && !!mapView.layers.me);
  }
}

// ---------------------------------------------------------------- the reminder at the raid's start
let reminderClosed = null;   // the raid it was closed for
function shotReminderDue() {
  const s = app.state, r = s?.raid;
  if (!s?.reminder?.on || !r?.live || r.ended || !r.liveAt || reminderClosed === r.liveAt) return false;
  const since = Date.now() - r.liveAt;
  return since < REMIND_FOR && since > -REMIND_FOR && !s.trail?.points.length;
}
function renderShotReminder() {
  const box = $('#shot-reminder'), due = shotReminderDue();
  if (box.hidden === !due) { if (due) $('#shot-reminder-sound').hidden = !app.state.reminder.sound; return; }
  box.hidden = !due;
  if (due) $('#shot-reminder-sound').hidden = !app.state.reminder.sound;
}
$('#shot-reminder-close').addEventListener('click', () => { reminderClosed = app.state.raid?.liveAt; renderShotReminder(); });
$('#shot-reminder-sound').addEventListener('click', async () => { await saveSetting({ shotReminderSound: false }); fillSettings(); toast('Raid start sound is off. It can be turned back on in Settings.'); });

// Two soft notes. A browser lets a page make sound only after it has been clicked once since it was opened.
let ding = null;
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { try { ding ||= new AudioContext(); if (ding.state === 'suspended') ding.resume(); } catch { /* no sound here */ } }, { capture: true });
function playDing() {
  if (!ding || ding.state !== 'running') return false;
  [[660, 0], [880, 0.16]].forEach(([hz, after]) => {
    const o = ding.createOscillator(), v = ding.createGain(), at = ding.currentTime + after;
    o.frequency.value = hz;
    v.gain.setValueAtTime(0, at); v.gain.linearRampToValueAtTime(0.18, at + 0.02); v.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    o.connect(v).connect(ding.destination);
    o.start(at); o.stop(at + 0.55);
  });
  return true;
}

// Called with every update from the app: the state before and the state now.
function onRaidState(prev) {
  renderShotReminder();
  if (!prev?.raid?.live && shotReminderDue() && app.state.reminder.sound) playDing();
  if (pathKey(prev?.trail) !== pathKey(app.state.trail)) return true;   // the path changed: draw it
  return false;
}
setInterval(() => { if (!$('#shot-reminder').hidden) renderShotReminder(); }, 1000);
